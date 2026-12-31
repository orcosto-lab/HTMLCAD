// Cambios hechos en el modo «Editar»: un solo historial para el dibujo, los archivos abiertos y los textos de puntos
// (que se cambian en su documento, el de la hoja). Se cambia lo que hay en memoria; el archivo del disco no se toca.
import * as CRS from '../nucleo/crs.js';
import * as D from '../nucleo/dibujo.js';
import * as Doc from '../nucleo/documento.js';
import * as M from '../nucleo/modificar.js';
import { codigoDe, numeroDe } from '../nucleo/modelo.js';
import { avisar } from '../ui/comun.js';
import { datosPerdidos } from '../escritores/comun.js';
import { E, clave, sinGuardar } from './estado.js';
import { aVista, visor } from './vista.js';
import { pintarPanel } from './panel.js';
import { refrescarTabla } from './seleccion.js';
import { alDia, confirmarHoja, documentoDe, trasCambiarDoc } from './edicion.js';
import { dibujoExportado, redibujar } from './dibujo.js';

// paso: { ent, antes, despues } en el dibujo (sus listas de elementos); { ent, op } en un texto (el paso de su documento);
// { ent, cambios, v0, v1 } en los demás (v0 y v1: versión del archivo antes y después)
const HMAX = 300, hechos = [], deshechos = [];
let nVersion = 0;
export const hayDeshacer = () => hechos.length > 0;
export const hayRehacer = () => deshechos.length > 0;
function apuntar(p) { hechos.push(p); if (hechos.length > HMAX) hechos.shift(); deshechos.length = 0; }
/** Al cerrar un archivo, sus pasos ya no se pueden deshacer. */
export function olvidar(ent) { for (const l of [hechos, deshechos]) for (let i = l.length - 1; i >= 0; i--) if (l[i].ent === ent) l.splice(i, 1); }

/** Cambia los elementos del dibujo como un paso del historial. */
export function cambiarDibujo(ent, elementos) {
  apuntar({ ent, antes: ent.dibujo.elementos, despues: elementos });
  D.poner(ent.dibujo, elementos); redibujar(ent);
}

function ponerCambios(ent, cambios, atras, v) {
  const { mover, rehacer } = M.aplicarCambios(ent.a, cambios, atras), f = aVista(ent);
  for (const [ci, l] of mover) if (!visor.actualizarPuntos(clave(ent.id, ci), l)) rehacer.add(ci);
  for (const ci of rehacer) visor.ponerCapa(clave(ent.id, ci), ent.a.capas[ci], f);
  (ent.cambios ??= { v: 0, guardada: 0 }).v = v;
  if (!refrescarTabla(ent)) pintarPanel();
}

function paso(de, a, atras) {
  const p = de[de.length - 1]; if (!p) return false;
  if (p.op) {
    confirmarHoja(p.ent.doc);
    const d = p.ent.doc, H = atras ? d.H.u : d.H.r;
    de.pop();
    if (H[H.length - 1] !== p.op) { avisar(`«${d.nombre}» se ha cambiado después en su hoja: ese paso se deshace o se rehace desde la hoja.`, 'error', 7000); return false; }
    const nc = d.ncol, r = atras ? Doc.deshacer(d) : Doc.rehacer(d);
    trasCambiarDoc(d, r.estructural, d.ncol === nc ? r.cambios.map((x) => x.r) : null);
  } else {
    de.pop();
    if (p.cambios) ponerCambios(p.ent, p.cambios, atras, atras ? p.v0 : p.v1);
    else { D.poner(p.ent.dibujo, atras ? p.antes : p.despues); redibujar(p.ent); }
  }
  a.push(p);
  return true;
}
/** Deshace o rehace un paso; false si no se ha podido. */
export const deshacer = () => paso(hechos, deshechos, true);
export const rehacer = () => paso(deshechos, hechos, false);

/** Cómo están ahora unos archivos, para saber al acabar de exportar si han cambiado mientras tanto. */
export const versiones = (ents) => ents.map((ent) => ({ ent, v: ent.dibujo?.version ?? ent.cambios?.v }));
/** De los que tienen cambios sin guardar, los que con esta exportación los seguirían teniendo: { bien: [ent], avisos }. */
export function separarIncompletos(ents, o, vista) {
  const bien = [], avisos = [];
  for (const ent of ents) {
    const crs = CRS.esConocido(ent.a.crs) ? ent.a.crs : vista;
    const pierde = (op) => datosPerdidos(ent.a.capas, op, CRS.esConocido(crs) && CRS.esConocido(o.crs) && !CRS.iguales(crs, o.crs));
    const falta = sinGuardar(ent) ? pierde(o) : [];
    if (!falta.length) { bien.push(ent); continue; }
    avisos.push(`«${ent.a.nombre}» queda sin guardar: en este archivo no van ${[falta.slice(0, -1).join(', '), falta.at(-1)].filter(Boolean).join(' ni ')}.` + (pierde({ ...o, bloques: true }).length < falta.length ? ' «Puntos como bloque» lleva los de los puntos.' : ''));
  }
  return { bien, avisos };
}
/** Tras exportarlos enteros (lista: lo que dio versiones al empezar), ya no tienen cambios sin guardar. */
export function marcarExportados(lista) {
  for (const { ent, v } of lista) {
    if (v === undefined || !E.archivos.includes(ent)) continue;
    if (ent.dibujo) { if (ent.dibujo.version === v) dibujoExportado(ent.dibujo); } else ent.cambios.guardada = v;
  }
  pintarPanel();
}

// ---------- leer y sustituir elementos ----------
// ref: { ent, ci: capa, tipo: 'punto' | 'linea', i }. Un elemento es como los del dibujo: { t: 'p', n, x, y, z, c } o
// { t: 'l', xyz, cerrada, c, arco }, en las coordenadas del archivo.
export function leer({ ent, ci, tipo, i }) {
  const c = ent.a.capas[ci];
  if (tipo === 'punto') { const p = c.puntos, at = p.attr?.[i]; return { t: 'p', n: String(numeroDe(at)), x: p.xyz[i * 3], y: p.xyz[i * 3 + 1], z: p.xyz[i * 3 + 2], c: String(codigoDe(at, '')) }; }
  const l = c.lineas[i];
  return { t: 'l', xyz: l.xyz, cerrada: !!l.cerrada, c: String(codigoDe(l.attr, '')), arco: l.arco };
}

/** Celdas que cambian en la fila r del documento cuando su punto pasa de `antes` a `el`. */
function celdasDe(doc, crs, r, antes, el) {
  const ch = [], col = (papel, nombre) => { const c = doc.papeles.indexOf(papel); if (c < 0) throw new Error(`«${doc.nombre}» no tiene columna de ${nombre}.`); return c; };
  const poner = (papel, nombre, v) => {
    if (v.includes(doc.sep) || (v === '' && doc.sep === ' ')) throw new Error(`En «${doc.nombre}», que separa las columnas con ${doc.sep === ' ' ? 'espacios' : doc.sep === '\t' ? 'tabuladores' : `«${doc.sep}»`}, ${nombre} no puede ${v ? 'llevar ese signo' : 'quedar vacío'}.`);
    ch.push(Doc.cambio(doc, r, col(papel, nombre), v));
  };
  const num = (papel, nombre, v0, v) => {
    if (Object.is(v0, v)) return;
    // con los decimales que ya tenía la celda y, como poco, los del sistema (3 en metros)
    const vieja = Doc.valor(doc, r, col(papel, nombre)).trim(), k = vieja.indexOf(doc.dec);
    poner(papel, nombre, isFinite(v) ? v.toFixed(Math.max(CRS.decimales(crs), k < 0 ? 0 : vieja.length - k - 1)).replace('.', doc.dec) : '');
  };
  num('E', 'la E', antes.x, el.x); num('N', 'la N', antes.y, el.y); num('Z', 'la cota', antes.z, el.z);
  if (el.n !== antes.n) poner('P', 'el número', el.n);
  if (el.c !== antes.c) poner('D', 'el código', el.c);
  return ch;
}

let ocupado = false; // leyendo el documento de un texto
/**
 * Cambia elementos de un archivo como un paso del historial: lista = [{ ref, por: [elementos] }] (por vacío, se borra).
 * Si se ha hecho, devuelve la ref de lo que queda en lugar del primero (true si se ha borrado); si no se puede, avisa y da false.
 */
export async function sustituir(ent, lista) {
  if (ocupado) return false;
  if (ent.dibujo) {
    const { tipo } = lista[0].ref, por = new Map(lista.map(({ ref, por: l }) => [ent.a.meta.indice[ref.ci][ref.tipo][ref.i], l]));
    const n = [...por.keys()][0]; // el dibujo se numera seguido: el primero se corre lo que cambien los de antes
    const nuevo = [...por].reduce((s, [i, l]) => (i < n ? s + l.length - 1 : s), n);
    cambiarDibujo(ent, ent.dibujo.elementos.flatMap((e, i) => (por.has(i) ? por.get(i).map((x) => (x.t === 'l' ? { ...x, xyz: Array.from(x.xyz) } : x)) : [e])));
    if (!lista[0].por.length) return true;
    const ci = ent.a.meta.indice.findIndex((ix) => ix[tipo].includes(nuevo));
    return { ent, ci, tipo, i: ent.a.meta.indice[ci][tipo].indexOf(nuevo) };
  }
  if (ent.doc || ent.fuente) {
    ocupado = true;
    try {
      const [{ ref, por }] = lista, antes = leer(ref);
      confirmarHoja(ent.doc);
      const doc = await documentoDe(ent);
      if (!E.archivos.includes(ent)) return false;
      const ahora = leer(ref);
      const r = ent.a.capas[ref.ci]?.filas?.[ref.i], n = doc.H.u.length, u = doc.H.u[n - 1];
      if (r === undefined || ahora.x !== antes.x || ahora.y !== antes.y || ahora.n !== antes.n) throw new Error('El punto ya no está en su sitio: vuelve a elegirlo.');
      if (por.length) { const ch = celdasDe(doc, ent.a.crs, r, antes, por[0]); if (Doc.aplicar(doc, ch, 'Modificar en el dibujo')) trasCambiarDoc(doc, false, [r]); }
      else if (Doc.eliminarFilas(doc, r, r)) trasCambiarDoc(doc, true, null);
      const op = doc.H.u[doc.H.u.length - 1];
      if (op && op !== u) apuntar({ ent, op });
      if (!por.length) return true;
      alDia(ent); // el código puede haberlo pasado a otra capa
      const ix = ent.a.meta.indice;
      return { ent, ci: ix.capa[r], tipo: 'punto', i: ix.punto[r] };
    } catch (e) { avisar(e.message || String(e), 'error', 8000); return false; } finally { ocupado = false; }
  }
  const cambios = [], [{ ref: r0, por: p0 }] = lista;
  const corre = lista.reduce((s, { ref: q, por }) => (q.ci === r0.ci && q.tipo === r0.tipo && q.i < r0.i ? s + por.length - 1 : s), 0);
  for (const { ref, por } of lista) {
    const c = ent.a.capas[ref.ci], antes = leer(ref);
    if (ref.tipo === 'punto') {
      const attr = c.puntos.attr?.[ref.i] ?? null;
      cambios.push({ ci: ref.ci, lista: 'puntos', i: ref.i, quita: [{ xyz: [antes.x, antes.y, antes.z], attr }], pone: por.map((e) => ({ xyz: [e.x, e.y, e.z], attr: M.conDatos(attr, e, antes.z) })) },
        ...M.cambiosDelDibujo(ent.a, attr, antes, por[0] || null));
    } else {
      const l = c.lineas[ref.i];
      cambios.push({ ci: ref.ci, lista: 'lineas', i: ref.i, quita: [l], pone: por.map((e) => {
        let attr = M.conDatos(l.attr, { c: e.c, z: M.cotaUnica(e.xyz) }, M.cotaUnica(l.xyz));
        if (l.arco && !e.arco && attr?.radio != null) { attr = { ...attr }; delete attr.radio; } // ya no es un arco
        return { ...l, xyz: e.xyz === l.xyz ? l.xyz : Float64Array.from(e.xyz), cerrada: e.cerrada, arco: e.arco, attr };
      }) });
    }
  }
  cambios.sort((p, q) => q.i - p.i); // de atrás adelante, para que los índices de cada lista sigan valiendo
  const v0 = ent.cambios?.v ?? 0, v1 = ++nVersion;
  apuntar({ ent, cambios, v0, v1 });
  ponerCambios(ent, cambios, false, v1);
  return !p0.length || { ...r0, i: r0.i + corre };
}
