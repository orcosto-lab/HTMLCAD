// Puntos COGO y grupos de puntos de Civil 3D guardados en un DWG.
// Cada entidad AECC_COGO_POINT solo guarda su dibujo (proxy); el número, las coordenadas y la descripción
// de todos los puntos están juntos en un objeto AECC_POINT_NODE. Formato deducido por análisis de archivos
// y verificado contra Civil 3D 2021 (ver pruebas/civil3d/FORMATO_COGO.md):
//   ... BL nPuntos, nPuntos × { BL 1, BD este, BD norte, BD cota, BL número, BS marca },
//   BL n, n × BL número (con estilo propio), BL n, n × BL número (con etiqueta propia),
//   BL n, n × { BL número, BL identificador del texto } de los formatos de descripción, y otra igual de los nombres,
//   BL n, n × { BL identificador, BL número } (otra vez los nombres), BL n, n × { BL número, BL identificador } de las
//   descripciones, ... En 2007 y posteriores, los textos van al final del objeto, en el mismo orden; antes, tras su identificador.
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
  const suyos = flujo?.slice(1, propios.length + 1); // detrás pueden ir los textos de las propiedades de usuario
  if (suyos?.length === propios.length && coherentes(propios, suyos)) return repartir(suyos);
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

// principio de la marca que sigue a cada punto (vista igual en todos los DWG analizados, 2004 y 2018)
const MARCA_PUNTO = 0b0000100000000001, BITS_MARCA = 18;
const SIN_COTA = -1e19; // Civil 3D guarda -1e20 en un punto sin cota

/** Lee nP registros de punto desde la posición i; null si alguno no cuadra (marca, números repetidos, valores no finitos). */
function registros(b, i, nP) {
  const puntos = [], porNumero = new Map();
  for (let k = 0; k < nP; k++) {
    let uno, x, y, z, num;
    [uno, i] = b.BL(i); [x, i] = b.BD(i); [y, i] = b.BD(i); [z, i] = b.BD(i); [num, i] = b.BL(i);
    if (uno !== 1 || ![x, y, z, num].every(Number.isFinite) || i + BITS_MARCA > b.n || b.num(i, 16) !== MARCA_PUNTO || porNumero.has(num)) return null;
    i += BITS_MARCA;
    const p = { numero: num, x, y, z: z > SIN_COTA ? z : NaN, descripcion: '', nombre: '' };
    puntos.push(p); porNumero.set(num, p);
  }
  return { puntos, porNumero, fin: i };
}

/**
 * Listas que siguen a los puntos, hasta la de descripciones: { nums, ids, textos (undefined los internos), formatos, nombres:
 * cuántas de las primeras entradas son de cada uno (los nombres van dos veces) }. null si algo no cuadra; con `textos` null
 * si solo falta saber qué texto es de cada punto.
 */
function tablas(b, i, porNumero, dec) {
  const nums = [], ids = [], tam = [];
  let enLinea = [];
  const contar = () => { const [n, j] = b.BL(i); i = j; return n !== null && n <= porNumero.size ? n : -1; };
  const numero = () => { const [n, j] = b.BL(i); i = j; return porNumero.has(n) ? n : null; };
  const identificador = () => {
    const [id, j] = b.BL(i); i = j;
    if (id === null || !dec) return id;
    const c = cadena(b, i, dec);
    if (!c) return null;
    enLinea.push(c[0]); i = c[1];
    return id;
  };
  for (let l = 0; l < 2; l++) { const n = contar(); if (n < 0) return null; for (let k = 0; k < n; k++) if (numero() === null) return null; }
  for (const alReves of [false, false, true, false]) {
    const n = contar();
    if (n < 0) return null;
    for (let k = 0; k < n; k++) {
      let num, id;
      if (alReves) { id = identificador(); num = numero(); } else { num = numero(); id = identificador(); }
      if (num === null || id === null) return null;
      nums.push(num); ids.push(id);
    }
    tam.push(n);
  }
  if (!dec) enLinea = textosDeTabla(b, i, ids);
  else if (!coherentes(ids, enLinea)) enLinea = null;
  return { nums, ids, textos: enLinea, formatos: tam[0], nombres: tam[1] };
}

/**
 * Decodifica un AECC_POINT_NODE.
 * El recuento de puntos es un BL en la cabecera (bit 37 en DWG 2004, 35 en 2018): se prueba cada posición posible
 * y solo se acepta si todos los registros llevan su marca. nCogo (puntos dibujados) solo da preferencia.
 * @param {Uint8Array} u8 bits del objeto (unknown_bits) @param {number} numbits
 * @param {number} nCogo número de entidades AECC_COGO_POINT del dibujo
 * @param {{utf16?: boolean, codificacion?: string}} op
 * @returns {{puntos: {numero, x, y, z (NaN: sin cota), descripcion, nombre}[], avisos: string[]} | null}
 */
export function leerNodoPuntos(u8, numbits, nCogo, op = {}) {
  const b = new Bits(u8, numbits), avisos = [];
  const cand = [];
  for (let k = 16; k < 80; k++) { const [v] = b.BL(k); if (b.cod(k) !== 2 && v > 0 && v < 1e7) cand.push([k, v]); }
  cand.sort((p, q) => (q[1] === nCogo) - (p[1] === nCogo)); // primero los que coinciden con los puntos dibujados
  let r = null;
  for (const [k, v] of cand) { r = registros(b, b.BL(k)[1], v); if (r) break; }
  if (!r) return null;
  const { puntos, porNumero } = r;
  const t = tablas(b, r.fin, porNumero, op.utf16 ? null : decodificador8(op));
  if (t?.textos) {
    const sinTexto = [], internos = new Set();
    for (let k = t.formatos; k < t.formatos + t.nombres; k++) porNumero.get(t.nums[k]).nombre = t.textos[k] || '';
    for (let k = t.formatos + 2 * t.nombres; k < t.nums.length; k++) {
      const n = t.nums[k];
      let d = t.textos[k];
      if (!d && !propio(t.ids[k])) { d = INTERNOS.get(t.ids[k]); if (d) internos.add(n); else sinTexto.push(n); }
      porNumero.get(n).descripcion = d || '';
    }
    if (internos.size) avisos.push(`${internos.size} punto${internos.size > 1 ? 's' : ''} COGO con la descripción «${[...new Set([...internos].map((n) => porNumero.get(n).descripcion))].join('», «')}» deducida: Civil 3D guarda ese texto solo como un número interno.`);
    if (sinTexto.length) avisos.push(`${sinTexto.length} punto${sinTexto.length > 1 ? 's' : ''} COGO sin descripción aquí, aunque en Civil 3D la tiene${sinTexto.length > 1 ? 'n' : ''}: es un texto interno de Civil 3D que el dibujo no guarda (${lista(sinTexto)}).`);
  } else avisos.push('No se han podido leer las descripciones de los puntos COGO.');
  return { puntos, avisos };
}

/** Números de punto para un aviso: los primeros y cuántos más. */
export const lista = (nums, max = 10) => nums.slice(0, max).join(', ') + (nums.length > max ? ` y ${nums.length - max} más` : '');

const MAX_PUNTO = 2 ** 24; // un número de punto; en bits cualesquiera casi nunca salen varios así seguidos
/** Los n números distintos que hay desde la posición j, o null. */
function numerosEn(b, j, n) {
  const m = new Set();
  for (let k = 0; k < n; k++) { const v = b.entero(j + 32 * k, 4); if (v < 1 || v > MAX_PUNTO || m.has(v)) return null; m.add(v); }
  return [...m];
}

/**
 * Lista de números de un grupo cuyo recuento está en la posición i, si la sigue lo que debe: 2 bits a 0, BD 0 y la extensión de
 * sus puntos (mínimos y máximos; 1e20 y -1e20 si no tiene ninguno, y -1e20 en la cota de los que no la tienen). null si no.
 * dudosa: no se sabe si ahí hay una lista; con ceros en la extensión pueden ser bits cualesquiera.
 */
function listaEn(b, i, dudosa) {
  const [n, j] = b.BL(i);
  let k = j + 32 * n;
  if (n === null || k + 16 > b.n || b.num(k, 4) !== 0b0010) return null;
  k += 4;
  const v = [];
  while (v.length < 6) { const [d, s] = b.BD(k); if (d === null || s > b.n || !Number.isFinite(d)) return null; v.push(d); k = s; }
  if (n === 0) return v.every((d, q) => d === (q < 3 ? 1e20 : -1e20)) ? [] : null;
  const planta = [v[0], v[1], v[3], v[4]], total = v[0] === 1e20 && v[3] === -1e20; // el grupo de todos los puntos no lleva extensión
  if (!total && (v[0] > v[3] || v[1] > v[4] || planta.some((d) => Math.abs(d) > 1e9 || (dudosa && Math.abs(d) < 1e-3)))) return null;
  return numerosEn(b, j, n);
}

const CABECERA = 0b001011111000000100; // BS 0x04BE, la versión con que empiezan los objetos de Civil 3D

/** Números de los puntos de un grupo por su sitio exacto, también si no tiene ninguno o solo uno; null si no se encuentra. */
function listaExacta(b) {
  // forma habitual en 2007 y posteriores: BS versión, BL identificador, dos BL 0, un BL 0 en un octeto, 5 bits, 100000 y BL orden
  if (b.num(0, 18) === CABECERA) {
    const i = b.BL(18)[1];
    if (b.num(i, 14) === 0b10100100000000 && b.num(i + 19, 6) === 0b100000) { const r = listaEn(b, b.BL(i + 25)[1], false); if (r) return r; }
  }
  // con ajustes propios del grupo, o con los textos entre los datos (antes de 2007), la cabecera no tiene un tamaño fijo
  for (let i = 18; i < Math.min(b.n - 100, 2000); i++) { const r = listaEn(b, i, true); if (r) return r; }
  return null;
}

/**
 * Números de los puntos de un AECC_POINT_PG: BL recuento y un RL (32 bits) por punto, tras una cabecera de tamaño variable.
 * Se busca por lo que la sigue (listaExacta) y, si no aparece, se toma la lista más larga de números distintos que
 * cuadra con su recuento: las demás son trozos suyos o casualidades. En ese caso no se reconocen los grupos vacíos o de un solo
 * punto, ni los que han perdido más de la mitad. Los puntos que ya no están en el dibujo no se devuelven. null si no se encuentra.
 * @param {Set<number>} numeros los de todos los puntos del dibujo
 */
export function leerMiembrosGrupo(u8, numbits, numeros) {
  const b = new Bits(u8, numbits);
  const exactos = listaExacta(b), estan = exactos?.filter((v) => numeros.has(v));
  if (exactos && (!exactos.length || estan.length)) return estan;
  let mejor = [];
  for (let i = 40; i < numbits - 66; i++) {
    const [n, j] = b.BL(i);
    if (!(n > 1) || n <= mejor.length || j + 32 * n > numbits) continue;
    mejor = numerosEn(b, j, n) ?? mejor;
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

/**
 * Patrones de descripción de la consulta de un grupo («CP*», «BORDILLO»…), o null si es de otra clase (números, cotas,
 * exclusiones, a medida, distinguiendo mayúsculas) o el DWG es anterior a 2007. En su flujo de textos van el título, uno vacío,
 * los valores y los nodos. En sus datos: BS versión, BL identificador, dos BL 0, 5 bits (01000), BL cuántos valores, 7 bits a 0
 * y los nodos, que empiezan por 3 bits y un octeto: 3 y 0x50, descripción original; 4 y 0x50, descripción completa.
 * completa: si se admite la completa, que solo es igual a la otra si el dibujo no tiene claves de descripción.
 */
export function patronesDeConsulta(u8, numbits, op = {}, completa = false) {
  const b = new Bits(u8, numbits);
  if (!op.utf16 || b.num(0, 18) !== CABECERA) return null;
  const i = b.BL(18)[1], j = b.BL(i + 9)[1], campo = b.num(j + 7, 3);
  if (b.num(i, 9) !== 0b101001000 || b.num(j, 7) !== 0 || b.num(j + 10, 8) !== 0x50 || !(campo === 3 || (completa && campo === 4))) return null;
  const t = flujoTextos(b), ini = t?.findIndex((s) => s.startsWith('AeccQueryNode')) ?? -1;
  if (ini < 3 || t.slice(ini).some((s) => /^AeccQueryNode/.test(s) && !/^AeccQueryNode(PARENS|OR|EQ|ATTRID|CONST)$/.test(s))) return null;
  return t.slice(2, ini);
}

/**
 * Handle de la consulta de un grupo, entre los de todas las consultas, o null. Las últimas referencias de un grupo son: consulta,
 * AECC_POINT_NODE, AECC_POINT_GROUP_NODE, ajustes y dos vacías. nodos: handles de los AECC_POINT_NODE; con ellos no se confunde
 * con la de otro grupo aunque haya muchas seguidas.
 */
export function consultaDeGrupo(u8, numbits, handle, consultas, nodos = null) {
  const b = new Bits(u8, numbits), es = (h) => consultas.has(h);
  const exacta = nodos && referencias(b, handle, (r) => r.length >= 6 && es(r.at(-6)) && nodos.has(r.at(-5)));
  return exacta ? exacta.at(-6) : referencias(b, handle, (refs) => refs.filter(es).length === 1)?.find(es) ?? null;
}

/** Número de punto que guarda cada entidad AECC_COGO_POINT (BL en el bit 18 de sus bits propios). */
export function numeroDeEntidad(u8, numbits) {
  const b = new Bits(u8, numbits);
  if (numbits < 28) return null;
  const [n] = b.BL(18);
  return Number.isFinite(n) ? n : null;
}
