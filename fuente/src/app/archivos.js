// Abrir y cerrar archivos: lectura (con sus acompañantes: .dbf, .prj, .tfw…), sistema automático de la vista y
// colocación en el visor (origen local, para que float32 no pierda precisión con coordenadas UTM).
import { leerArchivo, enSegundoPlano } from './lector.js';
import { agruparAcompañantes, detectar, EXTENSIONES } from '../lectores/index.js';
import * as CRS from '../nucleo/crs.js';
import { recuento } from '../nucleo/modelo.js';
import { cajaRobusta, cajasDeCapa } from '../nucleo/encuadre.js';
import { $, avisar, confirmar, esc, fmtTam, guardarPref, leerPref, miles } from '../ui/comun.js';
import { esIos } from '../ui/plataforma.js';
import { pedirOpcionesPuntos } from '../ui/importar.js';
import { E, clave, deClave, estado, sinGuardar } from './estado.js';
import { aVista, fondo, visor } from './vista.js';
import { pintarPanel } from './panel.js';
import { pintarBarra } from './barra.js';
import { cerrarFicha, elegirArchivo, elegirCapa } from './seleccion.js';
import { cerrarHoja, hoja } from './edicion.js';
import { gps } from './gps.js';
import { olvidar } from './cambios.js';
import { archivoAñadido, dibujoCerrado, revisarTrazo, trazo } from './dibujo.js';
import { soltarElegido } from './modificar.js';

/** Caja de los datos sin los elementos sueltos lejanos (ver nucleo/encuadre.js): [xmin, ymin, zmin, xmax, ymax, zmax] */
function caja(capas) {
  return cajaRobusta(capas.map((c) => cajasDeCapa(c))).caja || [Infinity, Infinity, 0, -Infinity, -Infinity, 0];
}

/** Sistema automático de la vista: el primer sistema proyectado; si solo hay geográficas, su huso UTM. */
export function vistaAutomatica() {
  const proy = E.archivos.find((x) => CRS.esProyectado(x.a.crs));
  if (proy) return proy.a.crs;
  const geo = E.archivos.find((x) => x.a.crs.fam === 'geo');
  if (geo) { const b = caja(geo.a.capas); return CRS.utmPara((b[0] + b[3]) / 2, (b[1] + b[4]) / 2); }
  if (gps.pos) return CRS.utmPara(gps.pos.lon, gps.pos.lat); // sin archivos, pero con GPS: el huso donde estás
  return { fam: 'local' };
}

/** Caja de un archivo en el sistema de la vista: [xmin, ymin, zmin, xmax, ymax, zmax] */
function cajaVista(ent) {
  const b = caja(ent.a.capas), f = aVista(ent);
  if (!isFinite(b[0])) return null;
  if (!f) return b;
  const esq = [[b[0], b[1]], [b[3], b[1]], [b[0], b[4]], [b[3], b[4]], [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2]].map(([x, y]) => f(x, y));
  return [Math.min(...esq.map((p) => p[0])), Math.min(...esq.map((p) => p[1])), b[2], Math.max(...esq.map((p) => p[0])), Math.max(...esq.map((p) => p[1])), b[5]];
}

/** Vuelve a dibujar todo (al cambiar el sistema de la vista o el origen). */
export function reconstruir(ajustar = true) {
  revisarTrazo();
  visor.limpiar();
  const cajas = E.archivos.map(cajaVista).filter(Boolean);
  if (cajas.length) {
    const x = (Math.min(...cajas.map((b) => b[0])) + Math.max(...cajas.map((b) => b[3]))) / 2;
    const y = (Math.min(...cajas.map((b) => b[1])) + Math.max(...cajas.map((b) => b[4]))) / 2;
    const z = Math.min(...cajas.map((b) => b[2]));
    const antes = visor.origen;
    visor.origen = [Math.round(x), Math.round(y), isFinite(z) ? Math.round(z) : 0];
    // sin reencuadrar: lo que se veía se sigue viendo (el origen nuevo desplaza las coordenadas relativas)
    if (!ajustar) visor.trasladar(antes[0] - visor.origen[0], antes[1] - visor.origen[1], antes[2] - visor.origen[2]);
  }
  for (const ent of E.archivos) dibujarArchivo(ent);
  trazo?.resaltarSel();
  fondo.reiniciar();
  if (ajustar) visor.ajustar();
  pintarPanel(); pintarBarra();
}
/** Pone en el visor las capas de un archivo, en el sistema de la vista. */
export function dibujarArchivo(ent) {
  const f = aVista(ent);
  ent.a.capas.forEach((c, i) => visor.ponerCapa(clave(ent.id, i), c, f));
}
/** Cambia el contenido de un archivo por otro nuevo; conserva, por su nombre, la visibilidad y el color de las capas y cuál está elegida. */
export function cambiarContenido(ent, a) {
  soltarElegido(ent);
  const antes = new Map(ent.a.capas.map((c) => [c.nombre, c])), sel = E.sel && deClave(E.sel), elegida = sel?.ent === ent ? sel.capa.nombre : null;
  ent.a.capas.forEach((_, i) => visor.quitarCapa(clave(ent.id, i)));
  for (const c of a.capas) { const v = antes.get(c.nombre); if (v) { c.visible = v.visible; c.color = v.color; } }
  ent.a = a;
  dibujarArchivo(ent);
  if (elegida !== null) { const i = a.capas.findIndex((c) => c.nombre === elegida); elegirCapa(i >= 0 ? clave(ent.id, i) : null); }
  if (E.tablaArch === ent.id) elegirArchivo(ent.id);
  pintarPanel();
}
/** Con la vista automática, la recalcula; true si ha cambiado. */
export function revisarVista() {
  if (!E.vistaAuto) return false;
  const v = vistaAutomatica();
  if (CRS.iguales(v, E.vista)) return false;
  E.vista = v;
  return true;
}

export function añadirArchivo(a, ajustar = true) {
  const ent = { id: E.sig++, a };
  E.archivos.push(ent);
  archivoAñadido(ent);
  if (revisarVista() || E.archivos.length === 1) { reconstruir(ajustar); return ent; }
  // ¿está muy lejos del origen actual? (precisión de float32): entonces se recoloca todo
  const b = cajaVista(ent);
  if (b && Math.max(Math.abs((b[0] + b[3]) / 2 - visor.origen[0]), Math.abs((b[1] + b[4]) / 2 - visor.origen[1])) > 200000) { reconstruir(ajustar); return ent; }
  dibujarArchivo(ent);
  if (ajustar) visor.ajustar(); else visor.pintar();
  pintarPanel(); pintarBarra();
  return ent;
}
export async function quitarArchivo(id) {
  const ent = E.archivos.find((x) => x.id === id); if (!ent) return;
  if (sinGuardar(ent) && !await confirmar(`«${ent.a.nombre}» tiene cambios sin guardar. ¿Cerrarlo sin guardar?`, 'Cerrar sin guardar')) return;
  if (ent.doc && hoja.doc === ent.doc) cerrarHoja();
  ent.a.capas.forEach((_, i) => visor.quitarCapa(clave(id, i)));
  E.archivos = E.archivos.filter((x) => x !== ent);
  olvidar(ent); soltarElegido(ent);
  if (ent.dibujo) dibujoCerrado();
  if (E.tablaArch === id) elegirArchivo(null);
  if (E.sel && deClave(E.sel) === null) elegirCapa(null);
  cerrarFicha();
  if (revisarVista()) reconstruir(false); else { pintarPanel(); pintarBarra(); }
}

/** Abre una lista de archivos (del selector o arrastrados). */
export async function abrir(files) {
  files = [...files];
  if (!files.length) return;
  let opcionesComunes = null;
  const textos = files.filter((f) => detectar(f.name, new Uint8Array(0)).tipo === 'puntos').length;
  let textosVistos = 0;
  // archivos que acompañan a otro con el mismo nombre (.dbf y .prj de un .shp, .prj de un .asc, .tfw de un .tif…)
  const entradas = files.map((file) => ({ nombre: file.name, file, leer: async () => new Uint8Array(await file.arrayBuffer()) }));
  const g = await agruparAcompañantes(entradas);
  const usados = new Set([...g.usados].map((x) => x.file)), extras = new Map([...g.extras].map(([x, ex]) => [x.file, ex]));
  for (const file of files) {
    if (usados.has(file)) continue;
    try {
      const cab = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
      const d = detectar(file.name, cab);
      if (d.tipo === 'auxiliar') { if (files.length === 1) avisar(`«${file.name}» es un archivo auxiliar (índice, metadatos o pirámides de otro programa): no tiene datos que mostrar.`, 'error', 8000); continue; }
      if (d.tipo === 'acompañante') { avisar(`«${file.name}» acompaña a otro archivo con el mismo nombre (.shp, .asc o .tif): ábrelos juntos.`, 'error', 8000); continue; }
      if (d.tipo === 'pendiente') { avisar(`«${file.name}»: ${d.pendiente} todavía no se puede abrir.`, 'error'); continue; }
      if (d.tipo === 'desconocido') { avisar(`«${file.name}»: formato no reconocido. Formatos: ${EXTENSIONES.join(' ')}`, 'error', 8000); continue; }
      let op = extras.has(file) ? { extra: extras.get(file) } : undefined;
      if (d.tipo === 'puntos') {
        textosVistos++;
        if (opcionesComunes) op = opcionesComunes;
        else {
          const muestra = new Uint8Array(await file.slice(0, 262144).arrayBuffer());
          const r = await pedirOpcionesPuntos(file.name, muestra, textos - textosVistos);
          if (!r) continue;
          op = r.opciones;
          guardarPref('crsPuntos', op.crs);
          if (r.paraTodos) opcionesComunes = op;
        }
      }
      estado(`Leyendo ${file.name} (${fmtTam(file.size)})…`);
      const t0 = performance.now();
      const a = await leerArchivo(d.tipo, file, op);
      const n = a.capas.reduce((s, c) => { const r = recuento(c); return s + r.puntos + r.lineas + r.poligonos + r.textos + r.triangulos; }, 0);
      if (!a.capas.length) { avisar(`«${file.name}» no contiene geometría que mostrar.`, 'error'); estado(''); continue; }
      const ent = añadirArchivo(a);
      ent.fecha = file.lastModified; // fecha del archivo en el disco, para ordenar el panel
      if (d.tipo === 'puntos') ent.fuente = { file, op }; // para que salga su ✎
      pintarPanel();
      estado(`${file.name}: ${a.capas.length} capa${a.capas.length > 1 ? 's' : ''}, ${miles(n)} elementos (${Math.round(performance.now() - t0)} ms${enSegundoPlano() ? '' : ', sin trabajador'}).` + (a.avisos.length ? ` ${a.avisos.length} aviso${a.avisos.length > 1 ? 's' : ''}: pulsa ⚠ en el panel.` : ''));
    } catch (e) {
      console.error(e);
      avisar(`No se pudo leer «${file.name}»: ${e.message || e}`, 'error', 9000);
      estado('');
    }
  }
}

// «Abrir…» es la etiqueta del campo de archivo (más compatible que pulsarlo por código). Algunos visores integrados
// (el de WhatsApp, el visor HTML de Android) no tienen selector de archivos: si no llega a abrirse, se avisa.
const AVISO_SIN_SELECTOR = 'Este visor no permite abrir archivos. Abre el HTML con Brave, Chrome u otro navegador.';

function avisoSinSelector() {
  if (!$('#vacio .sin-selector')) $('#vacio').insertAdjacentHTML('beforeend', `<small class="error sin-selector">${esc(AVISO_SIN_SELECTOR)}</small>`);
}

export function iniciarArchivos() {
  // en iOS el menú del selector sale encima de la página sin quitarle el foco: el aviso saldría aunque funcione
  if (!esIos) $('#bAbrir').addEventListener('click', () => {
    let abierto = false;
    const marca = () => { abierto = true; };
    addEventListener('blur', marca); document.addEventListener('visibilitychange', marca); $('#entrada').addEventListener('change', marca);
    setTimeout(() => {
      removeEventListener('blur', marca); document.removeEventListener('visibilitychange', marca); $('#entrada').removeEventListener('change', marca);
      // se recuerda: en las visitas siguientes el aviso sale ya en la pantalla de inicio (hasta que se elija un archivo)
      if (!abierto && document.visibilityState === 'visible' && document.hasFocus()) { guardarPref('sinSelector', true); avisar(AVISO_SIN_SELECTOR, 'error', 9000); avisoSinSelector(); }
    }, 1500);
  });
  // una etiqueta no responde al teclado por sí sola: Intro o Espacio la pulsan
  $('#bAbrir').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); $('#bAbrir').click(); } });
  if (!esIos && leerPref('sinSelector', false)) avisoSinSelector();
  // en iOS el filtro por extensión deja en gris DWG, DXF y otros: sin filtro, y el formato se comprueba al abrir
  if (!esIos) $('#entrada').accept = EXTENSIONES.join(',');
  $('#entrada').onchange = (e) => {
    const f = [...e.target.files]; e.target.value = '';
    if (leerPref('sinSelector', false)) { guardarPref('sinSelector', false); $('#vacio .sin-selector')?.remove(); } // el selector sí funciona
    abrir(f);
  };
  // arrastrar y soltar
  addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('arrastrando'); });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('arrastrando'); });
  addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('arrastrando'); abrir(e.dataTransfer.files); });
  // aviso al cerrar la página con puntos editados o un dibujo sin guardar
  addEventListener('beforeunload', (e) => { if (E.archivos.some(sinGuardar)) { e.preventDefault(); e.returnValue = ''; } });
}
