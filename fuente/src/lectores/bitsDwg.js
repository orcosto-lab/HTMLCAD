// Lectura de los bits de un objeto propio de Civil 3D tal como los guarda el DWG (unknown_bits de LibreDWG).
// No depende del resto de HTMLCAD: lo usan los lectores de puntos COGO y de grupos (lectores/cogo.js) y de superficies (lectores/superficies.js).

const DOBLE = new DataView(new ArrayBuffer(8));

export class Bits {
  constructor(u8, n) { this.u8 = u8; this.n = n; }
  bit(i) { return (this.u8[i >> 3] >> (7 - (i & 7))) & 1; }
  num(i, k) { let v = 0; for (let j = 0; j < k; j++) v = v * 2 + this.bit(i + j); return v; }
  byte(i) { const k = i >> 3; return (((this.u8[k] << 8) | this.u8[k + 1]) >> (8 - (i & 7))) & 255; } // fuera del final, ceros
  /** Entero sin comprimir de n bytes, el menos significativo primero (RS: 2, RL: 4) */
  entero(i, n) { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 256 + this.byte(i + 8 * k); return v; }
  /** RD: double sin comprimir */
  RD(i) { for (let k = 0; k < 8; k++) DOBLE.setUint8(k, this.byte(i + 8 * k)); return DOBLE.getFloat64(0, true); }
  cod(i) { return this.num(i, 2); }
  /** BL (bit long): devuelve [valor, siguiente posición] */
  BL(i) {
    const c = this.cod(i);
    if (c === 0) return [this.entero(i + 2, 4), i + 34];
    if (c === 1) return [this.byte(i + 2), i + 10];
    if (c === 2) return [0, i + 2];
    return [null, i + 2];
  }
  /** BS (bit short) */
  BS(i) {
    const c = this.cod(i);
    if (c === 0) return [this.entero(i + 2, 2), i + 18];
    if (c === 1) return [this.byte(i + 2), i + 10];
    if (c === 2) return [0, i + 2];
    return [256, i + 2];
  }
  /** BD (bit double) */
  BD(i) {
    const c = this.cod(i);
    if (c === 0) return [this.RD(i + 2), i + 66];
    if (c === 1) return [1, i + 2];
    if (c === 2) return [0, i + 2];
    return [null, i + 2];
  }
}

// texto legible: no vacío, sin controles y con caracteres latinos (evita tomar bits cualesquiera por texto)
const imprimible = (s) => s.length > 0 && /^[\u0020-\u007e\u00a0-\u024f\u2010-\u20ac]+$/.test(s);
const UTF16 = new TextDecoder('utf-16le');

/** Decodificador de los textos de 8 bits (antes de DWG 2007). */
export const decodificador8 = (op) => new TextDecoder(op.codificacion || 'windows-1252');

/** Cadena en la posición i, sin pasar de `tope`: BS longitud + caracteres (UTF-16 si no hay `dec`, de 8 bits si lo hay): [texto, siguiente] o null. */
function cruda(b, i, dec, tope) {
  const [L, j] = b.BS(i), tam = dec ? 1 : 2, fin = j + 8 * tam * L;
  if (L > 32767 || fin > tope) return null; // antes de leer los caracteres: casi siempre son bits cualesquiera
  const by = new Uint8Array(tam * L);
  for (let k = 0; k < by.length; k++) by[k] = b.byte(j + 8 * k);
  return [(dec || UTF16).decode(by).replace(/\0+$/, ''), fin]; // antes de DWG 2007 la longitud cuenta el 0 final
}

/** Cadena legible en una posición que puede no serlo: [texto, siguiente] o null. Antes de DWG 2007 (con `dec`) puede estar vacía. */
export function cadena(b, i, dec) {
  const [L] = b.BS(i);
  if (L > 2048) return null;
  const r = cruda(b, i, dec, b.n);
  return r && (imprimible(r[0]) || (dec && L <= 1 && r[0] === '')) ? r : null;
}

/**
 * DWG 2007 y posteriores: todas las cadenas de un objeto, que van juntas cerca de su final, o null si no se encuentran.
 * Tras ellas van su tamaño en bits (RS; con el bit 0x8000, otro RS delante con la parte alta) y un bit a 1. Después solo
 * quedan las referencias a otros objetos, de tamaño variable: se busca hacia atrás y solo vale si las cadenas llenan
 * exactamente el hueco.
 */
export function flujoTextos(b) {
  for (let f = b.n - 1; f >= Math.max(34, b.n - 20000); f--) {
    if (!b.bit(f)) continue;
    let fin = f - 16, tam = b.entero(fin, 2);
    if (tam & 0x8000) { fin -= 16; tam = (tam & 0x7fff) + b.entero(fin, 2) * 32768; }
    if (tam < 16 || tam > fin) continue;
    const textos = [];
    let i = fin - tam;
    while (i < fin) { const r = cruda(b, i, null, fin); if (!r) break; textos.push(r[0]); i = r[1]; }
    // eslint-disable-next-line no-control-regex -- controles: son bits cualesquiera, no texto (el tabulador sí puede estar)
    if (i === fin && textos.some(Boolean) && !textos.some((t) => /[\u0000-\u0008\u000e-\u001f\ufffd]/.test(t))) return textos;
  }
  return null;
}

/**
 * Handles de los objetos a los que apunta otro (de handle `propio`): ocupan el final de sus bits, uno tras otro, cada uno con
 * 4 bits de tipo, 4 de longitud en bytes y el valor (absoluto o relativo a `propio`). No se sabe dónde empiezan: se devuelve
 * la primera serie que llega al final (menos de 8 bits de relleno) y cumple `vale`, o null.
 */
export function referencias(b, propio, vale) {
  for (let ini = Math.max(0, b.n - 1000); ini < b.n - 8; ini++) {
    const refs = [];
    let i = ini;
    while (i + 8 <= b.n) {
      const tipo = b.num(i, 4), n = b.num(i + 4, 4);
      if (tipo < 2 || n > 8 || i + 8 + 8 * n > b.n) { i = 0; break; }
      const v = b.num(i + 8, 8 * n);
      refs.push(tipo === 6 ? propio + 1 : tipo === 8 ? propio - 1 : tipo === 10 ? propio + v : tipo === 12 ? propio - v : v);
      i += 8 + 8 * n;
    }
    if (b.n - i < 8 && vale(refs)) return refs;
  }
  return null;
}
