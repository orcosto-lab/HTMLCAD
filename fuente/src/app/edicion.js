// Edición de puntos con la hoja de NoteCAD: abrir un texto de puntos como documento editable (o crear uno con los
// puntos de otra capa), redibujar al editar y guardar.
import { decimales } from '../nucleo/crs.js';
import { aArchivo, actualizarArchivo, bytesDe, crearDocumento, documentoDeCapa, serializar } from '../nucleo/documento.js';
import { nuevoArchivo } from '../nucleo/modelo.js';
import { codificar, decodificar } from '../nucleo/texto.js';
import { $, asaDeAltura, avisar, guardarArchivo, miles } from '../ui/comun.js';
import { Hoja } from '../ui/hoja.js';
import { E, clave } from './estado.js';
import { aVista, visor } from './vista.js';
import { añadirArchivo, cambiarContenido } from './archivos.js';
import { pintarPanel } from './panel.js';
import { refrescarTabla, tabla } from './seleccion.js';
import { soltarElegido } from './modificar.js';

export let hoja = null;
const FILAS_MUCHAS = 20000; // con más filas, rehacer el documento entero espera a que se deje de teclear

const entDe = (doc) => E.archivos.find((x) => x.doc === doc);
function mostrarHoja(doc) {
  $('#tabla').hidden = true; $('#bTabla').classList.remove('activo');
  $('#hoja').hidden = false; hoja.abrir(doc); hoja.pintar(); pintarPanel();
  setTimeout(() => hoja.rej.focus({ preventScroll: true }), 0);
}
export function cerrarHoja() { $('#hoja').hidden = true; visor.quitarResalte(); pintarPanel(); }

/**
 * Con la hoja abierta, al elegir otro archivo la hoja pasa a él: si es un texto de puntos, se edita en la hoja;
 * si no, se cierra la hoja y se ve su tabla de atributos (que ya muestra lo elegido).
 */
export function cambiarHojaA(ent) {
  if (!hoja || $('#hoja').hidden || !ent || (ent.doc && hoja.doc === ent.doc)) return;
  if (ent.doc || ent.fuente) { editar(ent); return; }
  cerrarHoja();
  $('#tabla').hidden = false; $('#bTabla').classList.add('activo'); tabla.pintarFilas();
}

/** Documento de un archivo de texto (la primera vez lo vuelve a leer, para conservar el texto exacto), con sus capas al día. */
export async function documentoDe(ent) {
  if (!ent.doc) {
    const { file, op } = ent.fuente;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const dec = decodificar(bytes, op.codificacion);
    const bom = dec.cod === 'utf-8' && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
    ent.doc = crearDocumento({ texto: dec.texto, sep: op.sep, dec: op.dec, cabecera: op.cabecera, papeles: op.papeles, nombres: op.nombres, porCodigo: op.porCodigo, crs: ent.a.crs, cod: dec.cod, bom, nombre: file.name });
    reconstruirDoc(ent);
  } else alDia(ent);
  return ent.doc;
}
/** Edita los puntos de un archivo de texto en la hoja. */
export async function editar(ent) {
  await documentoDe(ent);
  if (!$('#hoja').hidden && hoja.doc === ent.doc) { cerrarHoja(); return; }
  mostrarHoja(ent.doc);
}

/** Crea un documento de puntos nuevo con los puntos de una capa de otro formato. */
export function editarComoPuntos(ent, i) {
  const capa = ent.a.capas[i];
  const base = (ent.a.nombre.replace(/\.[^.]*$/, '') + '_' + capa.nombre).replace(/[\\/:*?"<>|]+/g, '_');
  const doc = documentoDeCapa(capa, ent.a.crs, base + '.txt', decimales(ent.a.crs));
  doc.sucio = true;
  capa.visible = false; visor.visible(clave(ent.id, i), false);
  const nuevo = añadirArchivo(aArchivo(doc));
  nuevo.doc = doc;
  mostrarHoja(doc);
  avisar(`Documento nuevo «${doc.nombre}» con ${miles(capa.puntos.xyz.length / 3)} puntos. La capa original queda oculta y sin cambios.`, '', 7000);
}

/** Tras un cambio en la hoja: si solo cambiaron celdas (filas), se pone al día solo lo afectado; si no, se rehace todo. */
function programarDoc(doc, estructural, filas) {
  const ent = entDe(doc); if (!ent) return;
  soltarElegido(ent); // lo elegido en «Editar» puede haber cambiado de sitio
  // con un redibujo entero pendiente, las capas aún no tienen los cambios anteriores: no se pueden poner al día por partes
  if (!estructural && filas && !ent.tRedibujo && actualizarDoc(ent, filas)) return;
  clearTimeout(ent.tRedibujo);
  if (doc.filas.length < FILAS_MUCHAS) reconstruirDoc(ent); else ent.tRedibujo = setTimeout(() => reconstruirDoc(ent), 250);
}
/** Pone al día las capas de un documento tras cambiar las celdas de unas filas; false si hay que rehacerlo entero. */
function actualizarDoc(ent, filas) {
  const r = actualizarArchivo(ent.doc, ent.a, filas);
  if (!r) return false;
  const f = aVista(ent);
  for (const i of r.rehacer) visor.ponerCapa(clave(ent.id, i), ent.a.capas[i], f);
  const porCapa = new Map();
  for (const [i, p] of r.mover) { let l = porCapa.get(i); if (!l) porCapa.set(i, (l = [])); l.push(p); }
  for (const [i, l] of porCapa) if (!visor.actualizarPuntos(clave(ent.id, i), l)) { reconstruirDoc(ent); return true; }
  if (!refrescarTabla(ent)) pintarPanel();
  return true;
}
/** Si las capas de un documento esperan a rehacerse, las rehace ya. */
export function alDia(ent) { if (ent.tRedibujo) reconstruirDoc(ent); }
/** Antes de cambiar un documento desde fuera de la hoja: se acaba lo que se esté escribiendo en ella. */
export function confirmarHoja(doc) {
  if (!doc || hoja.doc !== doc) return;
  hoja.confirmarEdicion(false);
  if (hoja.modoTexto) hoja.ponerTexto(false);
}
/** Tras cambiar el documento desde fuera de la hoja; filas: las que cambiaron, si solo cambiaron celdas. */
export function trasCambiarDoc(doc, estructural, filas) {
  if (hoja.doc === doc) hoja.despues(estructural, true, filas); else programarDoc(doc, estructural, filas);
}
/** Vuelve a crear las capas de un documento. */
function reconstruirDoc(ent) {
  clearTimeout(ent.tRedibujo); ent.tRedibujo = 0;
  let a;
  try { a = aArchivo(ent.doc); } catch (e) { a = nuevoArchivo(ent.doc.nombre, 'Puntos (texto, editable)', ent.doc.crs, [], [e.message], {}, 'puntos'); }
  a.crs = ent.doc.crs;
  cambiarContenido(ent, a);
}
function resaltarFila(doc, r) {
  const ent = entDe(doc), ix = ent?.a.meta?.indice;
  if (!ix || r >= ix.capa.length || ix.capa[r] < 0) { visor.quitarResalte(); return; }
  const d = visor.capas.get(clave(ent.id, ix.capa[r]))?.datos; if (!d?.puntos) return;
  const k = ix.punto[r] * 3;
  visor.resaltar([d.puntos[k], d.puntos[k + 1], d.puntos[k + 2]], null);
}
const extension = (nombre) => (nombre.match(/\.([^.]+)$/) || [null, 'txt'])[1];
async function guardarDoc(doc) {
  const nombre = await guardarArchivo(bytesDe(doc), doc.nombre, 'text/plain', 'Texto delimitado', extension(doc.nombre));
  if (!nombre) return;
  doc.sucio = false; hoja.actualizar(); pintarPanel();
  avisar(`Guardado: ${nombre}`, '', 4000);
  window.__htmlcad.ultimoGuardado = { nombre, bytes: bytesDe(doc).length };
}
async function guardarDocComo(doc, o) {
  const bytes = codificar(serializar(doc.filas, o.sep, o.eol, doc.final, doc.dec, o.dec), o.cod, o.bom);
  const nombre = await guardarArchivo(bytes, o.nombre, 'text/plain', 'Texto delimitado', extension(o.nombre));
  if (!nombre) return;
  if (o.sep === doc.sep && o.dec === doc.dec) {
    Object.assign(doc, { eol: o.eol, cod: o.cod, bom: o.bom, sucio: false });
    if (doc.nombre !== o.nombre) { doc.nombre = o.nombre; reconstruirDoc(entDe(doc)); }
  }
  hoja.actualizar(); pintarPanel();
  avisar(`Guardado: ${nombre}`, '', 4000);
  window.__htmlcad.ultimoGuardado = { nombre, bytes: bytes.length };
}

export function iniciarEdicion() {
  hoja = new Hoja($('#hoja'), {
    cambio: (doc, estructural, filas) => programarDoc(doc, estructural, filas),
    seleccion: (doc, r) => resaltarFila(doc, r),
    avisar: (t, tipo) => avisar(t, tipo, 2600),
    guardar: (doc) => guardarDoc(doc),
    guardarComo: (doc, o) => guardarDocComo(doc, o),
    cerrar: () => cerrarHoja(),
  });
  // como la tabla: asa para la altura y botón para dejar solo la barra (en el móvil la hoja tapa el dibujo)
  const R = $('#hoja');
  R.insertAdjacentHTML('afterbegin', '<div class="tabla-asa" title="Arrastra para cambiar la altura de la hoja"></div>');
  R.querySelector('[data-a="cerrar"]').insertAdjacentHTML('beforebegin', '<button class="hoja-min" title="Minimizar la hoja">▁</button>');
  asaDeAltura(R, R.querySelector('.tabla-asa'), () => { R.classList.remove('alta'); hoja.programarPintado(); });
  R.querySelector('[data-a="ampliar"]')?.addEventListener('click', () => { R.style.height = ''; });
  R.querySelector('.hoja-min').addEventListener('click', () => {
    const si = !R.classList.contains('minimizada'), b = R.querySelector('.hoja-min');
    R.classList.toggle('minimizada', si);
    b.textContent = si ? '▔' : '▁'; b.title = si ? 'Restaurar la hoja' : 'Minimizar la hoja';
    if (!si) hoja.programarPintado();
  });
}
