// Dibujo hecho en HTMLCAD: puntos y líneas 3D creados a mano, y la geometría que hace falta para
// trazarlos. No toca el DOM: lo usan el panel «Editar» y las pruebas en Node.
//
// dibujo = {
//   nombre, crs,
//   elementos: [{ t: 'p', n: número, x, y, z, c: código } | { t: 'l', xyz: [x, y, z, …], cerrada, c: código, arco (si lo es: ver arcos.js) }],
//   sucio, version (sube con cada cambio)
// }
// Un elemento no se cambia nunca en su sitio: se sustituye por otro. Así el historial (app/cambios.js) solo guarda listas.
// Una cota desconocida es NaN. Cada código es una capa; lo que no tiene código va a la capa «Dibujo».
import { leerArco } from './arcos.js';
import { Capas, nuevoArchivo, numeroDe } from './modelo.js';

export const SIN_CODIGO = 'Dibujo';

export const crearDibujo = (crs, elementos = []) => ({ nombre: 'Dibujo', crs, elementos, sucio: false, version: 0 });

/** Cambia la lista de elementos. */
export function poner(d, elementos) { d.elementos = elementos; d.sucio = elementos.length > 0; d.version++; }

// ---------- dibujo → modelo ----------
/** Archivo del modelo. meta.indice[capa] = { punto: [], linea: [] }: el elemento del dibujo de cada punto y línea. */
export function archivoDeDibujo(d) {
  const capas = new Capas(), indice = new Map();
  d.elementos.forEach((e, i) => {
    const capa = capas.de(e.c || SIN_CODIGO), cod = e.c ? { codigo: e.c } : null;
    let ix = indice.get(capa.nombre); if (!ix) indice.set(capa.nombre, (ix = { punto: [], linea: [] }));
    if (e.t === 'p') { capa.punto(e.x, e.y, e.z, e.n ? { punto: e.n, ...cod } : cod); ix.punto.push(i); }
    else { capa.linea(e.xyz, e.cerrada, cod, e.arco); ix.linea.push(i); }
  });
  const cerradas = capas.cerrar();
  return nuevoArchivo(d.nombre, 'Dibujo de HTMLCAD', d.crs, cerradas, [], { indice: cerradas.map((c) => indice.get(c.nombre)) });
}

// ---------- números ----------
/** Lee un número escrito a mano, con coma o punto decimal: NaN si está vacío, null si no es un número. */
export function leerNumero(texto) {
  const s = String(texto ?? '').trim();
  if (!s) return NaN;
  return /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(s) ? parseFloat(s.replace(',', '.')) : null;
}
/** Mayor número entero de los puntos de unos archivos (0 si no hay). */
export function mayorNumero(archivos) {
  let m = 0;
  for (const a of archivos) for (const c of a.capas) for (const at of c.puntos.attr || []) {
    const n = String(numeroDe(at));
    if (/^\d{1,9}$/.test(n) && +n > m) m = +n;
  }
  return m;
}
/** Número que toca al próximo punto: el que sigue al último del dibujo o, si aún no hay, a `desde`. */
export function siguienteNumero(d, desde = 0) {
  const usados = new Set();
  let ultimo = String(desde);
  for (const e of d?.elementos || []) if (e.t === 'p' && e.n) { usados.add(e.n); if (/\d$/.test(e.n)) ultimo = e.n; }
  const [, pre, cifras] = ultimo.match(/^(.*?)(\d{1,15})$/);
  let k = +cifras, n;
  do n = pre + String(++k).padStart(cifras.length, '0'); while (usados.has(n));
  return n;
}

// ---------- geometría en planta ----------
/** Tramos con longitud en planta de una línea: [i, j, longitud, distancia al inicio]. */
function tramos(xyz, cerrada) {
  const n = xyz.length / 3, l = [];
  let s = 0;
  for (let i = 0; i < (cerrada ? n : n - 1); i++) {
    const j = (i + 1) % n, L = Math.hypot(xyz[j * 3] - xyz[i * 3], xyz[j * 3 + 1] - xyz[i * 3 + 1]);
    if (L > 0) { l.push([i, j, L, s]); s += L; }
  }
  return l;
}
export const longitudPlanta = (xyz, cerrada) => { const t = tramos(xyz, cerrada).pop(); return t ? t[3] + t[2] : 0; };

/** Punto a la fracción t de un tramo, con la cota de la línea ahí y la normal (hacia la izquierda del tramo). */
function pie(xyz, [i, j, L, s], t) {
  const v = (k) => (t === 0 ? xyz[i * 3 + k] : t === 1 ? xyz[j * 3 + k] : xyz[i * 3 + k] + t * (xyz[j * 3 + k] - xyz[i * 3 + k]));
  return { x: v(0), y: v(1), z: v(2), tramo: i, s: s + t * L, normal: [-(xyz[j * 3 + 1] - xyz[i * 3 + 1]) / L, (xyz[j * 3] - xyz[i * 3]) / L] };
}
/**
 * Punto de la línea más cercano en planta a (x, y): { x, y, z, tramo, s: distancia al inicio, normal }, o null si la línea
 * no tiene longitud en planta. En un vértice, que es de dos tramos, manda el tramo `preferido`.
 */
export function pieEnLinea(xyz, cerrada, x, y, preferido = -1) {
  let mejor = null, dmin = Infinity, suyo = null, dSuyo = Infinity;
  for (const tr of tramos(xyz, cerrada)) {
    const [i, j, L] = tr, dx = xyz[j * 3] - xyz[i * 3], dy = xyz[j * 3 + 1] - xyz[i * 3 + 1];
    const t = Math.max(0, Math.min(1, ((x - xyz[i * 3]) * dx + (y - xyz[i * 3 + 1]) * dy) / (L * L))), p = pie(xyz, tr, t);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < dmin) { dmin = d; mejor = p; }
    if (i === preferido) { dSuyo = d; suyo = p; }
  }
  return dSuyo - dmin < 1e-6 ? suyo : mejor; // con tolerancia: el mismo vértice, calculado desde cada tramo, difiere en el redondeo
}
/** Punto de la línea a una distancia en planta de su inicio (o de su final); null si se sale de ella. */
export function pieADistancia(xyz, cerrada, dist, desdeFinal = false) {
  const l = tramos(xyz, cerrada), total = longitudPlanta(xyz, cerrada);
  // un milímetro de más es redondeo de quien escribe la longitud total con 3 decimales
  if (!l.length || !(dist >= 0) || dist > total + 0.001) return null;
  const s = Math.max(0, Math.min(total, desdeFinal ? total - dist : dist));
  const tr = l.find(([, , L, s0]) => s <= s0 + L) || l[l.length - 1];
  return pie(xyz, tr, Math.max(0, Math.min(1, (s - tr[3]) / tr[2])));
}
/** Distancia con signo de (x, y) al pie, medida sobre la perpendicular (positiva a la izquierda de la línea). */
export const alturaSobre = (p, x, y) => (x - p.x) * p.normal[0] + (y - p.y) * p.normal[1];
/** Extremo [x, y] de la perpendicular de longitud `largo` (con signo) que sale del pie. */
export const extremoPerpendicular = (p, largo) => [p.x + p.normal[0] * largo, p.y + p.normal[1] * largo];

// ---------- copia en el navegador ----------
/** Datos para guardar el dibujo (sin historial), y al revés. leerDibujo da null si no son de un dibujo. */
export const datosDeDibujo = (d) => ({ v: 1, crs: d.crs, elementos: d.elementos });
export function leerDibujo(o) {
  if (o?.v !== 1 || !o.crs?.fam || !Array.isArray(o.elementos)) return null;
  const num = (v) => (typeof v === 'number' ? v : NaN), texto = (v) => (typeof v === 'string' ? v : ''); // en JSON, NaN es null
  const elementos = [];
  for (const e of o.elementos) {
    if (e?.t === 'p' && isFinite(num(e.x)) && isFinite(num(e.y))) elementos.push({ t: 'p', n: texto(e.n), x: e.x, y: e.y, z: num(e.z), c: texto(e.c) });
    else if (e?.t === 'l' && Array.isArray(e.xyz) && e.xyz.length >= 6 && e.xyz.length % 3 === 0) {
      const xyz = e.xyz.map(num);
      const arco = leerArco(e.arco);
      if (xyz.every((v, i) => i % 3 === 2 || isFinite(v))) elementos.push({ t: 'l', xyz, cerrada: !!e.cerrada, c: texto(e.c), ...(arco && { arco }) });
    }
  }
  if (!elementos.length) return null;
  const d = crearDibujo(o.crs, elementos);
  d.sucio = true;
  return d;
}
