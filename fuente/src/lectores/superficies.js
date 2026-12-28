// Superficies TIN de Civil 3D guardadas en un DWG (AECC_TIN_SURFACE), con sus propios datos: salen con cualquier estilo,
// también si solo dibuja curvas, el borde o nada. Formato deducido por análisis de archivos y comprobado con los triángulos
// dibujados de tres DWG, 2004 y 2018 (ver pruebas/civil3d/FORMATO_SUPERFICIES.md):
//   … nombre y descripción (antes de DWG 2007), 135 bits,
//   vértices de 256 bits: int32 marca, int32 un triángulo que lo toca, double x, y, z (los 4 primeros, esquinas auxiliares),
//   BL nTriángulos, triángulos de 256 bits: 3 int32 vértices, 3 int32 triángulos vecinos, int32 marca, int32 -1.
// Este archivo y bitsDwg.js no dependen del resto de HTMLCAD: sirven tal cual en otro programa.

import { Bits, cadena, decodificador8, flujoTextos } from './bitsDwg.js';

const REG = 256; // bits de cada vértice y de cada triángulo
const ESQUINA = 0x40; // byte bajo de la marca de los 4 vértices auxiliares
const NO_VISIBLE = 1; // marca de triángulo; 8, 16 y 32: los lados 1-2, 2-3 y 3-1 son de una línea de rotura

const posible = (v) => Math.abs(v) < 1e9; // también descarta NaN

/** Posición del primer vértice: los 4 auxiliares son las esquinas de un rectángulo (dos cotas: la de abajo y la de arriba). */
function buscarVertices(b) {
  const fin = Math.min(b.n - 4 * REG, 4e6);
  for (let p = 40; p < fin; p++) {
    if (b.byte(p) !== ESQUINA || [1, 2, 3].some((k) => b.byte(p + k * REG) !== ESQUINA)) continue;
    const [q0, q1, q2, q3] = [0, 1, 2, 3].map((k) => vertice(b, p + k * REG));
    if (![q0, q1, q2, q3].every((q) => q.every(posible))) continue;
    if (q0[0] === q3[0] && q1[0] === q2[0] && q0[1] === q1[1] && q2[1] === q3[1] && q0[0] < q1[0] && q0[1] < q2[1]) return p;
  }
  return -1;
}

const vertice = (b, p) => [b.RD(p + 64), b.RD(p + 128), b.RD(p + 192)];

/** ¿Son los nT registros desde p triángulos entre nV vértices? Da sus vértices y marcas, o null. */
function leerTriangulos(b, p, nT, nV) {
  const tri = new Uint32Array(nT * 3), marcas = new Uint32Array(nT);
  for (let k = 0; k < nT; k++, p += REG) {
    const v = [0, 32, 64].map((d) => b.entero(p + d, 4));
    if (v.some((x) => x >= nV) || v[0] === v[1] || v[1] === v[2] || v[0] === v[2] || b.entero(p + 224, 4) !== 0xffffffff) return null;
    tri.set(v, k * 3);
    marcas[k] = b.entero(p + 192, 4);
  }
  return { tri, marcas };
}

/** Nombre de la superficie, o null. Va seguido de su descripción. */
function nombreDe(b, vertices, op) {
  if (op.utf16) return flujoTextos(b)?.at(-3) || null; // … nombre, descripción, otro dato vacío
  const dec = decodificador8(op);
  for (let p = vertices - 145; p >= 40; p--) {
    const nombre = cadena(b, p, dec);
    if (nombre?.[0] && cadena(b, nombre[1], dec)?.[1] === vertices - 135) return nombre[0];
  }
  return null;
}

/**
 * Lee un AECC_TIN_SURFACE: { nombre (o null), xyz, tri }, con los triángulos visibles y solo los vértices que usan,
 * o null si el formato no se reconoce o no hay ninguno visible.
 * @param {Uint8Array} u8 bits del objeto (unknown_bits) @param {number} numbits
 * @param {{utf16?: boolean, codificacion?: string}} op
 */
export function leerSuperficie(u8, numbits, op = {}) {
  const b = new Bits(u8, numbits), ini = buscarVertices(b);
  if (ini < 0) return null;
  // el dibujo no dice cuántos vértices hay: acaban donde empieza una tabla de triángulos válida
  let r = null;
  for (let nV = 4, p = ini + nV * REG; ; nV++, p += REG) {
    const [nT, q] = b.BL(p);
    if (nT > 0 && q + nT * REG <= numbits) r = leerTriangulos(b, q, nT, nV);
    if (r) break;
    if (p + REG > numbits || !vertice(b, p).every(posible)) return null;
  }
  const xyz = [], tri = [], nuevo = new Map();
  for (let k = 0; k < r.marcas.length; k++) {
    const v = r.tri.subarray(k * 3, k * 3 + 3);
    if (r.marcas[k] & NO_VISIBLE || v.some((x) => x < 4)) continue;
    for (const x of v) {
      if (!nuevo.has(x)) { nuevo.set(x, nuevo.size); xyz.push(...vertice(b, ini + x * REG)); }
      tri.push(nuevo.get(x));
    }
  }
  return tri.length ? { nombre: nombreDe(b, ini, op), xyz, tri } : null;
}
