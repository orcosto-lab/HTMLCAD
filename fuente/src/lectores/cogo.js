// Puntos COGO y grupos de puntos de Civil 3D guardados en un DWG.
// Cada entidad AECC_COGO_POINT solo guarda su dibujo (proxy); el número, las coordenadas y la descripción
// de todos los puntos están juntos en un objeto AECC_POINT_NODE. Formato deducido por análisis de archivos
// y verificado contra Civil 3D 2021 (ver pruebas/civil3d/FORMATO_COGO.md):
//   ... BL nPuntos, 10 bits, nPuntos × { BD este, BD norte, BD cota, BL número, 28 bits },
//   BL nDescripciones, nDescripciones × { BL número, BL identificador del texto [, texto antes de DWG 2007] }, ...
//   En 2007 y posteriores, los textos van al final del objeto, en el mismo orden.
// Cada grupo es un AECC_POINT_PG (sus números de punto); su nombre está en su consulta (AECC_QUERY_STATEMENT),
// a la que apunta.
// Los bits llegan tal cual los deja LibreDWG (unknown_bits: el objeto tras sus datos comunes), con la función
// dwg_object_get_unknown_bits de la compilación propia del WASM (fuente/vendor/libredwg-web).
// lectores/dwg.js los decodifica y lectores/dxf.js (puntoDeProxy) los usa en lugar de reconstruir el punto.
// Este archivo y bitsDwg.js no dependen del resto de HTMLCAD: sirven tal cual en otro programa.

import { Bits, cadena, decodificador8, flujoTextos, referencias } from './bitsDwg.js';

/** ¿Los puntos con el mismo identificador tienen el mismo texto? */
const coherentes = (ids, textos) => { const m = new Map(); return ids.every((id, k) => (m.has(id) ? m.get(id) === textos[k] : (m.set(id, textos[k]), true))); };

// Un identificador con el bit alto (2^31) tiene su texto en el dibujo. Sin él es un texto interno de Civil 3D: el dibujo
// solo guarda su número. (Los puntos sin descripción no están en la tabla.)
const propio = (id) => id >= 0x80000000;
// Textos internos conocidos (comprobado con Civil 3D 2021 en un dibujo de 36 puntos).
const INTERNOS = new Map([[0x0200D21C, 'P']]);

/**
 * DWG 2007 y posteriores: textos de los identificadores `ids`, en su orden, o null si no está claro a qué punto va cada
 * uno: mejor sin descripciones que con descripciones cambiadas. Los identificadores internos quedan sin texto (undefined).
 */
function textosDeTabla(b, desde, ids) {
  const propios = ids.filter(propio);
  if (!propios.length) return ids.map(() => undefined);
  const repartir = (t) => { let k = 0; return t && ids.map((id) => (propio(id) ? t[k++] : undefined)); };
  const flujo = flujoTextos(b);
  // la primera cadena del objeto es otro dato (vacía en los dibujos vistos)
  if (flujo?.length === propios.length + 1 && coherentes(propios, flujo.slice(1))) return repartir(flujo.slice(1));
  return repartir(buscarTextos(b, desde, propios));
}

/** Si no se localiza el sitio exacto de las cadenas: busca tras la tabla tantos textos seguidos y legibles como identificadores. */
function buscarTextos(b, desde, ids) {
  for (let p = desde; p < b.n - 2;) {
    const t = [];
    let i = p;
    while (t.length < ids.length) { const r = cadena(b, i); if (!r) break; t.push(r[0]); i = r[1]; }
    if (t.length === ids.length && coherentes(ids, t)) return cadena(b, i) ? null : t; // si sigue otro texto, no se sabe dónde empiezan
    p = t.length > 8 && t.length < ids.length ? i : p + 1; // tras una serie larga que no cuadra, por su final (dentro solo hay trozos de ella)
  }
  return null;
}

// marca fija al principio de los 28 bits que siguen a cada punto (vista igual en todos los DWG analizados, 2004 y 2018)
const MARCA_PUNTO = 0b0000100000000001;

/** Lee nP registros de punto desde la posición i; null si alguno no cuadra (marca, números repetidos, valores no finitos). */
function registros(b, i, nP) {
  const puntos = [], porNumero = new Map();
  for (let k = 0; k < nP; k++) {
    let x, y, z, num;
    [x, i] = b.BD(i); [y, i] = b.BD(i); [z, i] = b.BD(i); [num, i] = b.BL(i);
    if (![x, y, z, num].every(Number.isFinite) || i + 28 > b.n || b.num(i, 16) !== MARCA_PUNTO || porNumero.has(num)) return null;
    i += 28;
    const p = { numero: num, x, y, z, descripcion: '' };
    puntos.push(p); porNumero.set(num, p);
  }
  return { puntos, porNumero, fin: i };
}

/**
 * Decodifica un AECC_POINT_NODE.
 * El recuento de puntos es un BL en la cabecera (bit 37 en DWG 2004, 35 en 2018): se prueba cada posición posible
 * y solo se acepta si todos los registros llevan su marca. nCogo (puntos dibujados) solo da preferencia.
 * @param {Uint8Array} u8 bits del objeto (unknown_bits) @param {number} numbits
 * @param {number} nCogo número de entidades AECC_COGO_POINT del dibujo
 * @param {{utf16?: boolean, codificacion?: string}} op
 * @returns {{puntos: {numero, x, y, z, descripcion}[], avisos: string[]} | null}
 */
export function leerNodoPuntos(u8, numbits, nCogo, op = {}) {
  const b = new Bits(u8, numbits), avisos = [];
  const cand = [];
  for (let k = 16; k < 80; k++) { const [v] = b.BL(k); if (b.cod(k) !== 2 && v > 0 && v < 1e7) cand.push([k, v]); }
  cand.sort((p, q) => (q[1] === nCogo) - (p[1] === nCogo)); // primero los que coinciden con los puntos dibujados
  let r = null;
  for (const [k, v] of cand) { r = registros(b, b.BL(k)[1] + 10, v); if (r) break; }
  if (!r) return null;
  const { puntos, porNumero } = r;
  const [nd, j0] = b.BL(r.fin); // tabla de descripciones
  if (nd && nd <= puntos.length) {
    const dec = op.utf16 ? null : decodificador8(op);
    const nums = [], ids = [];
    let textos = [], j = j0;
    while (nums.length < nd) {
      const [n, j2] = b.BL(j), [id, j3] = b.BL(j2); j = j3;
      if (!porNumero.has(n) || id === null) break;
      if (dec) { const c = cadena(b, j, dec); if (!c) break; textos.push(c[0]); j = c[1]; }
      nums.push(n); ids.push(id);
    }
    if (nums.length < nd) textos = null;
    else if (!dec) textos = textosDeTabla(b, j, ids);
    else if (!coherentes(ids, textos)) textos = null;
    if (textos) {
      const sinTexto = [], internos = new Set();
      nums.forEach((n, k) => {
        let t = textos[k];
        if (!t && !propio(ids[k])) { t = INTERNOS.get(ids[k]); if (t) internos.add(n); else sinTexto.push(n); }
        porNumero.get(n).descripcion = t || '';
      });
      if (internos.size) avisos.push(`${internos.size} punto${internos.size > 1 ? 's' : ''} COGO con la descripción «${[...new Set([...internos].map((n) => porNumero.get(n).descripcion))].join('», «')}» deducida: Civil 3D guarda ese texto solo como un número interno.`);
      if (sinTexto.length) avisos.push(`${sinTexto.length} punto${sinTexto.length > 1 ? 's' : ''} COGO sin descripción aquí, aunque en Civil 3D la tiene${sinTexto.length > 1 ? 'n' : ''}: es un texto interno de Civil 3D que el dibujo no guarda (${lista(sinTexto)}).`);
    } else avisos.push('No se han podido leer las descripciones de los puntos COGO.');
  }
  return { puntos, avisos };
}

/** Números de punto para un aviso: los primeros y cuántos más. */
export const lista = (nums, max = 10) => nums.slice(0, max).join(', ') + (nums.length > max ? ` y ${nums.length - max} más` : '');

/**
 * Números de los puntos de un AECC_POINT_PG: BL recuento y un RL (32 bits) por punto, tras una cabecera de tamaño variable.
 * Se toma la lista más larga de números distintos que cuadra con su recuento: las demás son trozos suyos o casualidades.
 * Los puntos que ya no están en el dibujo no se devuelven. null si no se encuentra, si falta más de la mitad (no se puede dar
 * por buena) o si el grupo está vacío o tiene un solo punto (no se distingue de otros datos).
 * @param {Set<number>} numeros los de todos los puntos del dibujo
 */
export function leerMiembrosGrupo(u8, numbits, numeros) {
  const b = new Bits(u8, numbits), MAX = 2 ** 24; // un número de punto; en bits cualesquiera casi nunca salen varios así seguidos
  let mejor = [];
  for (let i = 40; i < numbits - 66; i++) {
    const [n, j] = b.BL(i);
    if (!(n > 1) || n <= mejor.length || j + 32 * n > numbits) continue;
    const m = new Set();
    for (let k = 0; k < n; k++) { const v = b.entero(j + 32 * k, 4); if (v < 1 || v > MAX || m.has(v)) break; m.add(v); }
    if (m.size === n) mejor = [...m];
  }
  const quedan = mejor.filter((v) => numeros.has(v));
  return quedan.length > 1 && quedan.length >= mejor.length / 2 ? quedan : null;
}

/** Primer texto del objeto que cumple `re` (resultado de exec), o null: en su flujo o, antes de DWG 2007, entre sus primeros bits. */
function buscarTexto(u8, numbits, op, re) {
  const b = new Bits(u8, numbits);
  if (op.utf16) { for (const t of flujoTextos(b) || []) { const m = re.exec(t); if (m) return m; } return null; }
  const dec = decodificador8(op);
  for (let i = 30; i < Math.min(numbits, 1000); i++) { const m = re.exec(cadena(b, i, dec)?.[0] || ''); if (m) return m; }
  return null;
}

/** ¿Es el grupo que Civil 3D crea en todo dibujo con todos los puntos? */
export const esGrupoTotal = (u8, numbits, op = {}) => !!buscarTexto(u8, numbits, op, /^AeccImpAllPointsPG$/);

/** Nombre del grupo en su AECC_QUERY_STATEMENT, cuyo primer texto es «Consulta de grupo de puntos - NOMBRE» (según el idioma de Civil 3D). */
export const nombreDeConsulta = (u8, numbits, op = {}) => buscarTexto(u8, numbits, op, /^\p{L}[\p{L}\p{M} .'’-]{5,}? - (.+)$/u)?.[1] ?? null;

/** Handle de la consulta de un grupo, entre los de todas las consultas, o null. */
export function consultaDeGrupo(u8, numbits, handle, consultas) {
  const es = (h) => consultas.has(h);
  return referencias(new Bits(u8, numbits), handle, (refs) => refs.filter(es).length === 1)?.find(es) ?? null;
}

/** Número de punto que guarda cada entidad AECC_COGO_POINT (BL en el bit 18 de sus bits propios). */
export function numeroDeEntidad(u8, numbits) {
  const b = new Bits(u8, numbits);
  if (numbits < 28) return null;
  const [n] = b.BL(18);
  return Number.isFinite(n) ? n : null;
}
