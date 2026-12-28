// Anotaciones de campo: puntos con código, nota y fotos, guardados en el propio navegador (IndexedDB),
// para que no se pierdan al cerrar la página. La posición va en WGS84 (lon, lat) cuando se conoce, y además
// en el sistema del dibujo en que se tomó (x, y, z), que es lo único que hay en un dibujo sin sistema.
//   { id, n, fecha, origen: 'gps' | 'dibujo', lon, lat, alt, precision, rumbo, x, y, z, crs, codigo, texto,
//     fotos: [{ nombre, tipo, datos: Blob }] }
import { Capa, nuevoArchivo } from '../nucleo/modelo.js';
import { esConocido } from '../nucleo/crs.js';

const BD = 'htmlcad', ALMACEN = 'notas';
let memoria = null; // sin IndexedDB (navegación privada estricta): solo mientras la página esté abierta

function abrirBd() {
  return new Promise((ok, ko) => {
    if (!globalThis.indexedDB) { ko(new Error('sin IndexedDB')); return; }
    const r = indexedDB.open(BD, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(ALMACEN)) r.result.createObjectStore(ALMACEN, { keyPath: 'id', autoIncrement: true }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}
async function operar(modo, fn) {
  const bd = await abrirBd();
  try {
    return await new Promise((ok, ko) => {
      const tx = bd.transaction(ALMACEN, modo), al = tx.objectStore(ALMACEN);
      let res;
      const r = fn(al);
      if (r) r.onsuccess = () => { res = r.result; };
      tx.oncomplete = () => ok(res);
      tx.onerror = () => ko(tx.error);
      tx.onabort = () => ko(tx.error || new Error('operación cancelada'));
    });
  } finally { bd.close(); }
}

export const Notas = {
  /** true si se guardan de verdad (IndexedDB); false si solo en memoria. */
  persistente: true,
  async listar() {
    if (memoria) return [...memoria.values()];
    try { return ((await operar('readonly', (al) => al.getAll())) || []).sort((a, b) => a.id - b.id); }
    catch (e) { console.warn('notas:', e); this.persistente = false; memoria = new Map(); return []; }
  },
  async guardar(nota) {
    if (!nota.n) { const l = await this.listar(); nota.n = l.reduce((m, x) => Math.max(m, x.n || 0), 0) + 1; }
    if (memoria) { if (!nota.id) nota.id = Math.max(0, ...memoria.keys()) + 1; memoria.set(nota.id, nota); return nota; }
    const id = await operar('readwrite', (al) => al.put(nota));
    nota.id = id;
    navigator.storage?.persist?.().catch(() => {}); // que el navegador no las borre por falta de uso o de espacio
    return nota;
  },
  async borrar(id) { if (memoria) memoria.delete(id); else await operar('readwrite', (al) => al.delete(id)); },
  async borrarTodas() { if (memoria) memoria.clear(); else await operar('readwrite', (al) => al.clear()); },
};

export const nombreNota = (n) => 'N' + String(n.n).padStart(3, '0');
export const fechaNota = (n) => { const d = new Date(n.fecha); return isNaN(d) ? '' : d.toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }); };

/**
 * Archivos del modelo para ver las notas: uno en WGS84 con las que tienen lon/lat y, si hay notas tomadas en un
 * dibujo sin sistema, otro con esas (en sus coordenadas). Cada archivo lleva `ids`: el id de la nota de cada punto.
 */
export function archivosDeNotas(notas) {
  const geo = notas.filter((n) => Number.isFinite(n.lon) && Number.isFinite(n.lat)), locales = notas.filter((n) => !(Number.isFinite(n.lon) && Number.isFinite(n.lat)) && Number.isFinite(n.x));
  const out = [];
  const hacer = (lista, nombre, crs, xyz) => {
    const c = new Capa('Anotaciones', '#e0115f');
    for (const n of lista) c.punto(...xyz(n), atributos(n));
    const capa = c.cerrar();
    capa.simbolo = 'bandera'; // el visor las dibuja con una banderita en vez del círculo de los puntos
    const a = nuevoArchivo(nombre, 'Anotaciones de campo', crs, [capa]);
    a.ids = lista.map((n) => n.id);
    out.push(a);
  };
  if (geo.length) hacer(geo, 'Anotaciones de campo', { fam: 'geo' }, (n) => [n.lon, n.lat, Number.isFinite(n.z) ? n.z : NaN]);
  if (locales.length) hacer(locales, 'Anotaciones de campo (sin sistema)', { fam: 'local' }, (n) => [n.x, n.y, Number.isFinite(n.z) ? n.z : NaN]);
  return out;
}
function atributos(n) {
  const a = { punto: nombreNota(n) };
  if (n.codigo) a.codigo = n.codigo;
  if (n.texto) a.nota = n.texto;
  a.fecha = fechaNota(n);
  a.origen = n.origen === 'gps' ? `GPS (± ${Math.round(n.precision)} m)` : 'tocando el dibujo';
  if (n.fotos?.length) a.fotos = String(n.fotos.length);
  return a;
}

/** Coordenadas de una nota en un sistema: [x, y, z] o null. deGeo: transformador de WGS84 a ese sistema. */
export function coordenadasEn(n, crs, deGeo) {
  if (Number.isFinite(n.lon) && deGeo && esConocido(crs)) { const p = deGeo(n.lon, n.lat); return [p[0], p[1], Number.isFinite(n.z) ? n.z : NaN]; }
  if (Number.isFinite(n.x)) return [n.x, n.y, Number.isFinite(n.z) ? n.z : NaN];
  return null;
}
