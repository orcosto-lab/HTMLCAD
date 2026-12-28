// Puntos en texto delimitado (.txt .csv .dat .xyz .pnt …): número, coordenadas, cota y código en columnas.
// analizarPuntos() propone separador, decimal, cabecera y papel de cada columna; leerPuntos() aplica las opciones.
import { Capas, nombreCapa, nuevoArchivo } from '../nucleo/modelo.js';
import { detectarDecimal, detectarSeparador, lineas, numero, trocear } from '../nucleo/texto.js';

// Papeles de columna: P número, E este/x/longitud, N norte/y/latitud, Z cota, D código/descripción, A atributo, - ignorar
export const PAPELES = { P: 'Número / nombre', E: 'Este / X / Longitud', N: 'Norte / Y / Latitud', Z: 'Cota (Z)', D: 'Código', A: 'Atributo', '-': 'Ignorar' };

/** Propuesta de lectura: { sep, dec, cabecera, papeles[], nombres[], muestra[[...]], ncol } */
export function analizarPuntos(texto, forzado = {}) {
  const sep = forzado.sep ?? detectarSeparador(texto), dec = forzado.dec ?? detectarDecimal(texto, sep);
  const filas = lineas(texto).filter((l) => l.trim()).slice(0, 200).map((l) => trocear(l, sep).map((v) => v.trim()));
  const ncol = Math.max(0, ...filas.map((f) => f.length));
  const esNum = (v) => isFinite(numero(v, dec));
  // cabecera: la primera fila tiene texto donde las demás tienen números
  let cabecera = false;
  if (filas.length > 1) {
    const f0 = filas[0], resto = filas.slice(1, 30);
    for (let c = 0; c < f0.length; c++) {
      const numResto = resto.filter((f) => esNum(f[c])).length;
      if (!esNum(f0[c]) && f0[c] !== '' && numResto > resto.length * 0.8) { cabecera = true; break; }
    }
  }
  const datos = cabecera ? filas.slice(1) : filas;
  const col = (c) => datos.map((f) => numero(f[c], dec)).filter(isFinite);
  const papeles = Array(ncol).fill('A');
  const numericas = [];
  // columnas sin ningún valor (p. ej. un separador al final de cada línea): se ignoran y no cuentan
  const vacia = (c) => datos.every((f) => (f[c] ?? '') === '');
  for (let c = 0; c < ncol; c++) {
    if (vacia(c)) continue;
    const v = col(c);
    if (v.length >= datos.length * 0.8 && v.length) numericas.push({ c, v, min: Math.min(...v), max: Math.max(...v), enteros: v.every(Number.isInteger) });
    else papeles[c] = 'D';
  }
  // número de punto: primera columna numérica entera si hay al menos 4 numéricas, o si sus valores no parecen coordenadas
  let resto = numericas;
  if (numericas.length >= 4 || (numericas.length === 3 && numericas[0].enteros && numericas[0].c === 0 && numericas[0].max < 1e5)) {
    if (numericas[0].enteros) { papeles[numericas[0].c] = 'P'; resto = numericas.slice(1); }
  }
  if (resto.length >= 2) {
    let [a, b] = resto;
    const pareceN = (x) => x.min > 1e6, pareceE = (x) => x.min >= 1e5 && x.max <= 9e5;
    const geoLat = (x) => Math.abs(x.min) <= 90 && Math.abs(x.max) <= 90, geoLon = (x) => Math.abs(x.min) <= 180 && Math.abs(x.max) <= 180;
    let invertir = false;
    if (pareceN(a) && pareceE(b)) invertir = true;
    else if (geoLat(a) && geoLon(b) && !geoLat(b)) invertir = true;
    if (invertir) [a, b] = [b, a];
    papeles[a.c] = 'E'; papeles[b.c] = 'N';
    if (resto[2]) papeles[resto[2].c] = 'Z';
  }
  // nombre de punto con letras (TS0042, BL-67): una columna de texto antes de las coordenadas si después
  // hay otra de texto (el código), si sus valores no se repiten (los códigos sí), o si su cabecera lo dice
  if (!papeles.includes('P')) {
    const colsTexto = papeles.map((p, c) => (p === 'D' ? c : -1)).filter((c) => c >= 0);
    const cab = (c) => (cabecera ? String(filas[0][c] || '') : '');
    // primera palabra de la cabecera, completa: «Notas» o «Norte» no son «Nº»
    const esNombre = (s) => /^(nº|n°|no|n|num|núm|numero|número|punto|pto|pt|nombre|name|id)$/i.test((s.trim().split(/[\s_.\-:]+/)[0] || ''));
    const primeraNum = numericas.length ? numericas[0].c : ncol;
    let iP = colsTexto.find((c) => esNombre(cab(c)));
    // sin cabecera (con ella mandan los nombres de columna): texto delante de las coordenadas
    if (iP === undefined && !cabecera && colsTexto.length && colsTexto[0] < primeraNum) {
      const v = datos.map((f) => f[colsTexto[0]] || '').filter((x) => x !== '');
      const unicos = new Set(v).size;
      if (colsTexto.length >= 2 || (v.length >= 5 && unicos >= v.length * 0.9)) iP = colsTexto[0];
    }
    if (iP !== undefined) papeles[iP] = 'P';
    // con cabecera, el código es la columna de texto que se llama así
    const iD = colsTexto.find((c) => c !== iP && /c[oó]d|desc/i.test(cab(c)));
    if (iD !== undefined) for (const c of colsTexto) if (c !== iP && c !== iD) papeles[c] = 'A';
  }
  // códigos: solo la primera columna de texto; las demás quedan como atributos
  let hayD = false;
  for (let c = 0; c < ncol; c++) if (papeles[c] === 'D') { if (hayD) papeles[c] = 'A'; hayD = true; }
  // las columnas vacías se ignoran (una columna de atributo sin nada solo ensuciaría la tabla)
  for (let c = 0; c < ncol; c++) if (vacia(c) && !cabecera) papeles[c] = '-';
  const nombres = cabecera ? filas[0].map((v, i) => v || 'col' + (i + 1)) : Array.from({ length: ncol }, (_, i) => 'col' + (i + 1));
  return { sep, dec, cabecera, papeles, nombres, ncol, muestra: filas.slice(0, 12) };
}

/**
 * Convierte filas de texto (arrays de celdas) en capas de puntos. Lo usan la lectura y la hoja de edición.
 * op: { dec, cabecera, papeles, nombres, porCodigo }; base: nombre de la capa única.
 * Si conFilas, cada capa lleva `filas` (Int32Array: fila de origen de cada punto) y se devuelven también las filas sin
 * coordenadas numéricas (filasMalas). codigos: puntos de cada código.
 */
export function filasACapas(filasTexto, base, op, conFilas = false) {
  const cx = contextoFilas(op);
  const pts = [];
  const codigos = new Map(), filasMalas = [];
  let malas = 0;
  for (let k = op.cabecera ? 1 : 0; k < filasTexto.length; k++) {
    const p = filaAPunto(filasTexto[k], cx);
    if (p === null) continue;
    if (!p) { malas++; if (conFilas) filasMalas.push(k); continue; }
    if (cx.iD >= 0) codigos.set(p[3].codigo, (codigos.get(p[3].codigo) || 0) + 1);
    p.push(k); pts.push(p);
  }
  const porCodigo = porCodigoEfectivo(cx, codigos.size);
  const capas = new Capas();
  const filasDe = new Map();
  for (const [x, y, z, attr, k] of pts) {
    const nom = nombreCapaPunto(porCodigo, attr, base);
    capas.de(nom).punto(x, y, z, attr);
    if (conFilas) { let a = filasDe.get(nom); if (!a) filasDe.set(nom, (a = [])); a.push(k); }
  }
  const lista = capas.cerrar();
  if (conFilas) for (const c of lista) c.filas = Int32Array.from(filasDe.get(c.nombre) || []);
  return { capas: lista, avisos: avisosFilas(cx, malas, codigos.size), malas, codigos, filasMalas };
}

// ---------- una fila suelta (filasACapas y la edición por partes de la hoja) ----------
/** Columnas de cada papel; lanza un error si faltan el Este o el Norte. */
export function contextoFilas(op) {
  const iP = op.papeles.indexOf('P'), iE = op.papeles.indexOf('E'), iN = op.papeles.indexOf('N'), iZ = op.papeles.indexOf('Z'), iD = op.papeles.indexOf('D');
  if (iE < 0 || iN < 0) throw new Error('Indica qué columnas son el Este (X) y el Norte (Y).');
  const extra = op.papeles.map((p, i) => (p === 'A' ? i : -1)).filter((i) => i >= 0);
  return { op, iP, iE, iN, iZ, iD, extra };
}
const recortar = (v) => (v == null ? '' : String(v).trim());
/** Punto de una fila: null si está vacía, false si no tiene coordenadas numéricas, o [x, y, z, attr]. */
export function filaAPunto(f, cx) {
  if (!f || f.every((v) => v == null || String(v).trim() === '')) return null;
  const { op, iP, iE, iN, iZ, iD, extra } = cx;
  const x = numero(f[iE], op.dec), y = numero(f[iN], op.dec);
  if (!isFinite(x) || !isFinite(y)) return false;
  const z = iZ >= 0 ? numero(f[iZ], op.dec) : NaN;
  const attr = {};
  if (iP >= 0) attr.punto = recortar(f[iP]);
  if (iD >= 0) attr.codigo = recortar(f[iD]);
  for (const i of extra) { const v = recortar(f[i]); if (v !== '') attr[op.nombres?.[i] || 'col' + (i + 1)] = v; }
  return [x, y, z, attr];
}
/** ¿Una capa por código? Solo con columna de código y como mucho 500 códigos distintos. */
export const porCodigoEfectivo = (cx, ncodigos) => !!(cx.op.porCodigo && cx.iD >= 0 && ncodigos <= 500);
/** Nombre de la capa de un punto (con la misma regla que Capas.de para el nombre vacío). */
export const nombreCapaPunto = (porCodigo, attr, base) => nombreCapa(porCodigo ? (attr.codigo || '(sin código)') : base);
export function avisosFilas(cx, malas, ncodigos) {
  const avisos = [];
  if (malas) avisos.push(`${malas} línea${malas > 1 ? 's' : ''} sin coordenadas numéricas (se omiten).`);
  if (cx.op.porCodigo && cx.iD >= 0 && ncodigos > 500) avisos.push(`Hay ${ncodigos} códigos distintos: se cargan en una sola capa.`);
  return avisos;
}

/**
 * opciones: { sep, dec, cabecera, papeles, nombres, porCodigo (capas por código), crs }
 */
export function leerPuntos(texto, nombreArchivo, op) {
  const filas = lineas(texto).map((l) => trocear(l, op.sep));
  const { capas, avisos } = filasACapas(filas, nombreArchivo.replace(/\.[^.]*$/, ''), op);
  return nuevoArchivo(nombreArchivo, 'Puntos (texto)', op.crs, capas, avisos, { opciones: op }, 'puntos');
}
