// Codificación y troceado de texto (procede de NoteCAD).

// decodificadores reutilizables (en un DXF binario se decodifican cientos de miles de cadenas)
const UTF8_ESTRICTO = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }), UTF8 = new TextDecoder('utf-8', { ignoreBOM: true });
const W1252 = new TextDecoder('windows-1252');

/**
 * Decodifica bytes: UTF-8 si es válido (con o sin BOM); si no, Windows-1252. Es la regla de todos los lectores.
 * forzada: codificación elegida por el usuario o declarada por el archivo (también las de MS-DOS 437 y 850).
 */
export function decodificar(bytes, forzada) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const sinBom = u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF ? u8.subarray(3) : u8;
  if (forzada && forzada !== 'utf-8') return { texto: (decodificador(forzada) || W1252).decode(u8), cod: forzada };
  try { return { texto: UTF8_ESTRICTO.decode(sinBom), cod: 'utf-8' }; }
  catch {
    if (forzada === 'utf-8') return { texto: UTF8.decode(sinBom), cod: 'utf-8' };
    return { texto: W1252.decode(u8), cod: 'windows-1252' };
  }
}
/** true si los bytes son UTF-8 válido. */
export function esUtf8(u8) { try { UTF8_ESTRICTO.decode(u8); return true; } catch { return false; } }

/**
 * Quita del final de una muestra de bytes un carácter UTF-8 cortado a medias (al leer solo el principio
 * de un archivo), para que la muestra no deje de ser UTF-8 válido por el corte.
 */
export function recortarUtf8(u8) {
  const n = u8.length;
  for (let k = 1; k <= Math.min(3, n); k++) {
    const b = u8[n - k];
    if ((b & 0xC0) === 0x80) continue; // byte de continuación: seguir hacia atrás
    const largo = b >= 0xF0 ? 4 : b >= 0xE0 ? 3 : b >= 0xC0 ? 2 : 1;
    return largo > k ? u8.subarray(0, n - k) : u8;
  }
  return u8;
}

// Páginas de códigos de MS-DOS que TextDecoder no conoce: la mitad alta (0x80-0xFF) de cada una.
const DOS = {
  ibm437: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00A0',
  ibm850: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00AD±‗¾¶§÷¸°¨·¹³²■\u00A0',
};
/**
 * Decodificador para una codificación: el de TextDecoder o, para las páginas de MS-DOS 437 y 850, uno propio.
 * Devuelve null si la codificación no se conoce.
 */
export function decodificador(cod) {
  const t = DOS[cod];
  if (t) return { encoding: cod, decode: (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return s.replace(/[\x80-\xFF]/g, (c) => t[c.charCodeAt(0) - 0x80]); } };
  try { return new TextDecoder(cod); } catch { return null; }
}

let inversa1252 = null;
/** Codifica texto en UTF-8 o Windows-1252 (los caracteres que no caben pasan a «?»). */
export function codificar(texto, cod = 'utf-8', bom = false) {
  if (cod === 'utf-8') {
    const b = new TextEncoder().encode(texto);
    if (!bom) return b;
    const o = new Uint8Array(b.length + 3); o.set([0xEF, 0xBB, 0xBF]); o.set(b, 3); return o;
  }
  if (!inversa1252) {
    inversa1252 = new Map();
    const d = new TextDecoder('windows-1252');
    for (let i = 0x80; i < 0xA0; i++) inversa1252.set(d.decode(new Uint8Array([i])).charCodeAt(0), i);
  }
  const o = new Uint8Array(texto.length);
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    o[i] = (c < 0x80 || (c >= 0xA0 && c <= 0xFF)) ? c : (inversa1252.get(c) ?? 0x3F);
  }
  return o;
}

export function trocear(linea, sep) {
  if (linea === '') return [''];
  if (sep === ' ') { const t = linea.trim(); return t === '' ? [''] : t.split(/ +/); }
  return linea.split(sep);
}

export const lineas = (texto) => texto.split(/\r\n|\n|\r/);

/** Separador de columnas más probable entre , ; tabulador | y espacio. */
export function detectarSeparador(texto) {
  const ls = lineas(texto).filter((l) => l.trim()).slice(0, 100);
  let mejor = ',', puntos = 0;
  for (const s of [',', ';', '\t', '|', ' ']) {
    const n = ls.map((l) => trocear(l, s).length);
    if (!n.length) break;
    const frec = new Map();
    n.forEach((c) => frec.set(c, (frec.get(c) || 0) + 1));
    let moda = 0, mf = 0;
    frec.forEach((f, c) => { if (f > mf) { mf = f; moda = c; } });
    if (moda < 2) continue;
    const p = (mf / n.length) * 100 + moda * (s === ' ' ? 0.3 : 1);
    if (p > puntos) { puntos = p; mejor = s; }
  }
  return mejor;
}

/** Separador decimal más probable ('.' o ','). */
export function detectarDecimal(texto, sep) {
  if (sep === ',') return '.';
  let punto = 0, coma = 0;
  lineas(texto).slice(0, 100).forEach((l) => trocear(l, sep).forEach((v) => {
    if (/^[+-]?\d+\.\d+$/.test(v)) punto++; else if (/^[+-]?\d+,\d+$/.test(v)) coma++;
  }));
  return coma > punto ? ',' : '.';
}

/** Número con el decimal indicado, o NaN. */
export function numero(v, dec = '.') {
  if (v == null) return NaN;
  let s = String(v).trim();
  if (dec === ',') s = s.replace(',', '.');
  return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s) ? parseFloat(s) : NaN;
}

/** Número con hasta `d` decimales, sin ceros sobrantes ni «-0». */
export function fmt(v, d = 3) {
  if (!isFinite(v)) return '';
  let s = v.toFixed(d);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

/** Un texto sin saltos de línea. */
export const enUnaLinea = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ');

/** Texto listo para XML: sin los caracteres de control que XML 1.0 no admite y con & < > " ' escapados. */
// eslint-disable-next-line no-control-regex -- quitar los caracteres de control, que XML no admite
export const escaparXml = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
