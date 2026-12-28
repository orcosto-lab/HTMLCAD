// Documento de puntos editable (procede de NoteCAD): las celdas se guardan como texto exacto y nunca se
// reformatea un número. Este módulo no toca el DOM: lo usan la hoja de edición y las pruebas en Node.
//
// doc = {
//   nombre, filas: [[texto|undefined]], sep, dec, eol, final (salto de línea al final), cod, bom,
//   cabecera (la fila 0 son nombres de columna), papeles: ['P','E','N','Z','D','A','-'], porCodigo, crs,
//   anchos: [px], H: { u: [], r: [] } (historial), sucio, version (sube con cada cambio)
// }
import { avisosFilas, contextoFilas, filaAPunto, filasACapas, nombreCapaPunto, PAPELES, porCodigoEfectivo } from '../lectores/puntos.js';
import { codigoDe, nuevoArchivo, numeroDe } from './modelo.js';
import { codificar, trocear } from './texto.js';

export { PAPELES };
const HMAX = 300;
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cacheNum = new Map();
/** Expresión de número con el decimal dado (sin exponentes, como NoteCAD). */
export function numRe(dec) {
  let r = cacheNum.get(dec);
  if (!r) { r = new RegExp('^[+-]?(\\d+(' + escRe(dec) + '\\d*)?|' + escRe(dec) + '\\d+)$'); cacheNum.set(dec, r); }
  return r;
}
export const numDe = (v, dec) => (dec === '.' ? parseFloat(v) : parseFloat(v.replace(dec, '.')));
export const filaVacia = (f) => f.every((v) => v == null || v === '');
export function letraCol(c) { let s = ''; c++; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; }

// ---------- texto ↔ filas ----------
export function parsear(texto, sep) {
  const eol = texto.includes('\r\n') ? '\r\n' : texto.includes('\n') ? '\n' : texto.includes('\r') ? '\r' : '\r\n';
  const ls = texto.split(/\r\n|\n|\r/);
  let final = false;
  if (ls.length > 1 && ls[ls.length - 1] === '') { ls.pop(); final = true; }
  return { filas: ls.map((l) => trocear(l, sep)), eol, final };
}
/** Texto de las filas; si decDe y decA difieren, convierte el decimal de las celdas numéricas. */
export function serializar(filas, sep, eol, final, decDe, decA) {
  const conv = decDe && decA && decDe !== decA, re = conv ? numRe(decDe) : null;
  let out = filas.map((f) => (conv ? f.map((v) => (v && re.test(v) ? v.replace(decDe, decA) : v)) : f).map((v) => v ?? '').join(sep)).join(eol);
  if (final && filas.length) out += eol;
  return out;
}

export function crearDocumento({ texto = null, filas = null, sep, dec, cabecera = false, papeles, nombres = [], porCodigo = true, crs = { fam: 'local' }, cod = 'utf-8', bom = false, nombre = 'puntos.txt', eol = '\r\n', final = true }) {
  let p = { filas, eol, final };
  if (texto != null) p = parsear(texto, sep);
  if (!p.filas.length) p.filas = [['']];
  const doc = { nombre, filas: p.filas, sep, dec, eol: p.eol, final: p.final, cod, bom, cabecera, papeles: [...papeles], nombres: [...nombres], porCodigo, crs, anchos: [], H: { u: [], r: [] }, sucio: false, version: 0, ncol: 0 };
  recalcular(doc);
  return doc;
}
export function bytesDe(doc) { return codificar(serializar(doc.filas, doc.sep, doc.eol, doc.final), doc.cod, doc.bom); }

/** Ajusta el número de columnas y la longitud de papeles, nombres y anchos. */
export function recalcular(doc) {
  if (!doc.filas.length) doc.filas.push(['']);
  let m = 1;
  for (const f of doc.filas) if (f.length > m) m = f.length;
  doc.ncol = m;
  while (doc.papeles.length < m) doc.papeles.push('A');
  while (doc.anchos.length < m) doc.anchos.push(90);
  if (doc.anchos.length > m) doc.anchos.length = m;
}

// ---------- celdas e historial ----------
export const celda = (doc, r, c) => doc.filas[r]?.[c];
export const valor = (doc, r, c) => doc.filas[r]?.[c] ?? '';
function fijar(doc, r, c, v) {
  const f = doc.filas[r];
  if (v === undefined) {
    if (c < f.length) { f[c] = undefined; while (f.length > 1 && f[f.length - 1] === undefined) f.pop(); if (f.length === 1 && f[0] === undefined) f[0] = ''; }
    return;
  }
  while (f.length < c) f.push(undefined);
  f[c] = v;
}
export const cambio = (doc, r, c, n) => ({ r, c, o: celda(doc, r, c), n });
function apuntar(doc, op) { doc.H.u.push(op); if (doc.H.u.length > HMAX) doc.H.u.shift(); doc.H.r.length = 0; doc.sucio = true; doc.version++; }
/** Aplica cambios de celdas ([{r,c,o,n}]) como un paso del historial. Devuelve cuántas celdas cambiaron. */
export function aplicar(doc, cambios, etiqueta) {
  cambios = cambios.filter((x) => x.o !== x.n);
  if (!cambios.length) return 0;
  for (const x of cambios) fijar(doc, x.r, x.c, x.n);
  apuntar(doc, { k: 'c', ch: cambios, etiqueta });
  recalcular(doc);
  return cambios.length;
}
const copiaFila = (f) => f.slice();
function foto(doc) { return { filas: doc.filas.map(copiaFila), anchos: doc.anchos.slice(), sep: doc.sep, dec: doc.dec, final: doc.final, papeles: doc.papeles.slice(), nombres: doc.nombres.slice(), cabecera: doc.cabecera, porCodigo: doc.porCodigo }; }
const CAMPOS = ['filas', 'anchos', 'sep', 'dec', 'final', 'papeles', 'nombres', 'cabecera', 'porCodigo'];
function intercambiar(doc, s) { const act = {}; for (const k of CAMPOS) { act[k] = doc[k]; doc[k] = s[k]; } return act; }
/** Paso estructural (filas, columnas, orden…): guarda una copia del estado anterior. fn() → false cancela. */
export function estructural(doc, etiqueta, fn) {
  const s = foto(doc);
  if (fn() === false) return false;
  apuntar(doc, { k: 's', s, etiqueta });
  recalcular(doc);
  return true;
}
/** Deshace el último paso; devuelve { etiqueta, estructural, cambios } o null. */
export function deshacer(doc) {
  const op = doc.H.u.pop(); if (!op) return null;
  if (op.k === 'c') for (let i = op.ch.length - 1; i >= 0; i--) { const x = op.ch[i]; fijar(doc, x.r, x.c, x.o); }
  else op.s = intercambiar(doc, op.s);
  doc.H.r.push(op); doc.sucio = true; doc.version++; recalcular(doc);
  return { etiqueta: op.etiqueta, estructural: op.k === 's', cambios: op.ch || [] };
}
export function rehacer(doc) {
  const op = doc.H.r.pop(); if (!op) return null;
  if (op.k === 'c') for (const x of op.ch) fijar(doc, x.r, x.c, x.n);
  else op.s = intercambiar(doc, op.s);
  doc.H.u.push(op); doc.sucio = true; doc.version++; recalcular(doc);
  return { etiqueta: op.etiqueta, estructural: op.k === 's', cambios: op.ch || [] };
}

// ---------- filas, columnas y orden ----------
export function insertarFilas(doc, idx, n) {
  return estructural(doc, n > 1 ? `Insertar ${n} filas` : 'Insertar fila', () => {
    const nuevas = Array.from({ length: n }, () => Array(doc.ncol).fill(''));
    doc.filas = doc.filas.slice(0, idx).concat(nuevas, doc.filas.slice(idx));
  });
}
export function eliminarFilas(doc, r1, r2) {
  const n = r2 - r1 + 1;
  return estructural(doc, n > 1 ? `Eliminar ${n} filas` : 'Eliminar fila', () => {
    doc.filas = doc.filas.slice(0, r1).concat(doc.filas.slice(r2 + 1));
    if (doc.cabecera && r1 === 0) doc.cabecera = false;
  });
}
export function insertarColumnas(doc, idx, n) {
  return estructural(doc, n > 1 ? `Insertar ${n} columnas` : 'Insertar columna', () => {
    for (const f of doc.filas) if (f.length >= idx && !(f.length === 1 && f[0] === '' && idx > 0)) f.splice(idx, 0, ...Array(n).fill(''));
    doc.anchos.splice(idx, 0, ...Array(n).fill(90));
    doc.papeles.splice(idx, 0, ...Array(n).fill('A'));
    doc.nombres.splice(idx, 0, ...Array(n).fill(''));
  });
}
export function eliminarColumnas(doc, c1, c2) {
  const n = c2 - c1 + 1;
  if (n >= doc.ncol) return false;
  return estructural(doc, n > 1 ? `Eliminar ${n} columnas` : 'Eliminar columna', () => {
    for (const f of doc.filas) { if (f.length > c1) f.splice(c1, n); if (!f.length) f.push(''); }
    doc.anchos.splice(c1, n); doc.papeles.splice(c1, n); doc.nombres.splice(c1, n);
  });
}
/** Ordena las filas por una columna (números como números; la cabecera se queda arriba). */
export function ordenar(doc, c, dir) {
  const re = numRe(doc.dec), col = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
  return estructural(doc, `Ordenar por la columna ${letraCol(c)}`, () => {
    const ini = doc.cabecera ? 1 : 0, cuerpo = doc.filas.slice(ini);
    const idx = cuerpo.map((_, i) => i), vals = cuerpo.map((f) => f[c] ?? ''), nums = vals.map((v) => (re.test(v) ? numDe(v, doc.dec) : null));
    idx.sort((a, b) => {
      const va = vals[a], vb = vals[b];
      if (va === '' && vb !== '') return 1; if (vb === '' && va !== '') return -1;
      const r = nums[a] !== null && nums[b] !== null ? nums[a] - nums[b] : col.compare(va, vb);
      return r * dir || a - b;
    });
    doc.filas = doc.filas.slice(0, ini).concat(idx.map((i) => cuerpo[i]));
  });
}
/** Vuelve a repartir el texto en celdas con otro separador de columnas. */
export function cambiarSeparador(doc, sep) {
  if (sep === doc.sep) return false;
  const viejo = doc.sep;
  return estructural(doc, 'Cambiar separador de columnas', () => {
    doc.filas = parsear(serializar(doc.filas, viejo, '\n', false), sep).filas;
    doc.sep = sep;
  });
}

// ---------- series (rellenar arrastrando) ----------
function tendencia(nums) {
  const n = nums.length; if (n === 1) return { a: nums[0], b: 1 };
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  nums.forEach((y, x) => { sx += x; sy += y; sxx += x * x; sxy += x * y; });
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  return { a: (sy - b * sx) / n, b };
}
function fmtNum(v, decs, relleno, dec) {
  let s;
  if (decs > 0) s = v.toFixed(decs); else if (Math.abs(v - Math.round(v)) < 1e-9) s = String(Math.round(v)); else s = String(+v.toFixed(6));
  s = s.replace('.', dec);
  if (relleno && !s.startsWith('-')) s = s.padStart(relleno, '0');
  return s;
}
/** Continúa una serie: números (recta de mínimos cuadrados), texto con número final (P1, P2…) o repetición. */
export function valoresSerie(src, n, dec) {
  const k0 = src.length, re = numRe(dec), out = [];
  if (src.every((v) => v !== '' && re.test(v))) {
    const nums = src.map((v) => numDe(v, dec));
    const decs = Math.max(...src.map((v) => { const i = v.indexOf(dec); return i < 0 ? 0 : v.length - i - 1; }));
    const relleno = src.every((v) => /^0\d+$/.test(v)) ? src[0].length : 0;
    const { a, b } = tendencia(nums);
    for (let k = 0; k < n; k++) out.push(fmtNum(k0 === 1 ? nums[0] + k + 1 : a + b * (k0 + k), decs, relleno, dec));
    return out;
  }
  const m = src.map((v) => v.match(/^(.*?)(\d+)$/));
  if (m.every((x) => x) && m.every((x) => x[1] === m[0][1])) {
    const pre = m[0][1], nums = m.map((x) => parseInt(x[2], 10)), relleno = m[0][2].startsWith('0') ? m[0][2].length : 0;
    const { a, b } = tendencia(nums);
    for (let k = 0; k < n; k++) { const v = Math.round(k0 === 1 ? nums[0] + k + 1 : a + b * (k0 + k)); out.push(pre + (v < 0 ? String(v) : String(v).padStart(relleno, '0'))); }
    return out;
  }
  for (let k = 0; k < n; k++) out.push(src[k % k0]);
  return out;
}

// ---------- renumerar ----------
/**
 * op: { col, modo: 'seq'|'fix', r1, r2, inicio, paso, conservar, colConservar }.
 * 'seq': numera de nuevo desde `inicio`. 'fix': conserva la primera aparición de cada número válido y da
 * números nuevos (a partir del mayor) a los repetidos y a los no válidos; quita ceros a la izquierda.
 */
export function renumerar(doc, op) {
  const { col: c, modo, conservar, colConservar: kc } = op;
  if (modo === 'seq' && !(Number.isInteger(op.inicio) && op.inicio >= 1 && Number.isInteger(op.paso) && op.paso >= 1)) return { err: 'El inicio y el incremento deben ser enteros mayores que 0.' };
  if (conservar && kc === c) return { err: 'El número original no puede guardarse en la misma columna que se renumera.' };
  const ini = doc.cabecera ? 1 : 0, r1 = Math.max(op.r1 ?? 0, ini), r2 = op.r2 ?? doc.filas.length - 1;
  let sig = op.inicio, usados = null, primera = null;
  if (modo === 'fix') {
    let mx = 0; usados = new Set(); primera = new Map();
    doc.filas.forEach((f, r) => {
      if (r < ini || filaVacia(f)) return;
      const v = f[c]; if (!v) return;
      if (/^\d+$/.test(v)) { const k = parseInt(v, 10); if (k > mx) mx = k; }
      if (/^[1-9]\d*$/.test(v) && !primera.has(v)) { primera.set(v, r); usados.add(v); }
    });
    sig = mx + 1;
  }
  const ch = [];
  let cnt = 0, primero = null, ultimo = null;
  for (let r = r1; r <= r2; r++) {
    const f = doc.filas[r]; if (!f || filaVacia(f)) continue;
    const viejo = f[c] ?? '';
    let nv;
    if (modo === 'seq') { nv = String(sig); sig += op.paso; }
    else if (/^[1-9]\d*$/.test(viejo)) { if (primera.get(viejo) === r) continue; nv = String(sig++); }
    else if (/^0+[1-9]\d*$/.test(viejo) && !usados.has(viejo.replace(/^0+/, ''))) { nv = viejo.replace(/^0+/, ''); usados.add(nv); }
    else nv = String(sig++);
    if (primero === null) primero = nv; ultimo = nv;
    if (nv !== viejo) { cnt++; ch.push(cambio(doc, r, c, nv)); if (conservar && viejo !== '') { const d = f[kc] ?? ''; ch.push(cambio(doc, r, kc, d ? d + ' ' + viejo : viejo)); } }
  }
  return { ch, cnt, primero, ultimo };
}

// ---------- validación ----------
const K = (r, c) => r * 4096 + c, deK = (k) => [Math.floor(k / 4096), k % 4096];
export const claveCelda = K;
const FORMATOS_CIVIL = ['PENZ', 'PENZD', 'PNEZ', 'PNEZD', 'ENZ', 'NEZ', 'PNE', 'PEN'];
/**
 * Problemas del documento. Siempre: celdas que contienen el separador de columnas. Con civil: lo que
 * Civil 3D rechazaría (número de punto entero positivo, único y sin ceros a la izquierda; E, N y Z
 * numéricas; filas vacías; filas con distinto número de columnas).
 * Devuelve { celdas: Map(K→texto), filas: Map(r→texto), orden: [[r,c]], formatoCivil }.
 */
export function validar(doc, civil) {
  const V = { celdas: new Map(), filas: new Map(), civil, ncol: doc.ncol, nfilas: doc.filas.length, numeros: new Map(), numFila: [], cache: null,
    get orden() { return (this.cache ??= ordenProblemas(this)); } };
  const x = contextoValidar(doc, civil);
  for (let r = 0; r < doc.filas.length; r++) { registrarNumero(x, V, r); problemasFila(x, V, r); }
  const orden5 = doc.papeles.slice(0, x.usadas).join('');
  V.formatoCivil = FORMATOS_CIVIL.includes(orden5) && doc.dec === '.' && (doc.sep === ',' || doc.sep === ' ') && !doc.cabecera ? orden5 : null;
  V.ordenPapeles = orden5;
  return V;
}

/**
 * Vuelve a validar solo las filas indicadas (tras cambiar celdas, sin mover filas ni columnas) y las que comparten
 * con ellas un número de punto. Cambia V en su sitio; da lo mismo que validar(doc, civil). false si no se puede.
 */
export function validarFilas(doc, civil, V, filas) {
  if (!V?.numeros || V.civil !== civil || V.ncol !== doc.ncol || V.nfilas !== doc.filas.length || filas.length > limitePorPartes(doc.filas.length)) return false;
  const x = contextoValidar(doc, civil), afectadas = new Set(filas), numeros = new Set();
  for (const r of afectadas) {
    const viejo = V.numFila[r];
    if (viejo !== undefined) { quitarNumero(V, viejo, r); numeros.add(viejo); }
    const nuevo = registrarNumero(x, V, r);
    if (nuevo !== undefined) numeros.add(nuevo);
  }
  // las filas con un número afectado pueden cambiar de «repetido» (o de la fila que se cita)
  for (const p of numeros) for (const r of V.numeros.get(p) || []) afectadas.add(r);
  for (const r of afectadas) {
    for (let c = 0; c <= x.ncol; c++) V.celdas.delete(K(r, c));
    V.filas.delete(r);
    problemasFila(x, V, r);
  }
  V.cache = null;
  return true;
}

function contextoValidar(doc, civil) {
  return {
    doc, civil, re: numRe(doc.dec), sep: doc.sep, ini: doc.cabecera ? 1 : 0, ncol: doc.ncol,
    iP: doc.papeles.indexOf('P'), coords: ['E', 'N', 'Z'].map((p) => [p, doc.papeles.indexOf(p)]).filter(([, i]) => i >= 0),
    usadas: doc.papeles.reduce((m, p, i) => (p !== '-' ? i + 1 : m), 0),
  };
}
const numeroValido = (p) => /^[1-9]\d*$/.test(p);
/** Apunta el número de punto de la fila r (si es válido y cuenta para buscar repetidos); lo devuelve. */
function registrarNumero(x, V, r) {
  if (V.numFila[r] !== undefined) V.numFila[r] = undefined;
  if (!x.civil || r < x.ini || x.iP < 0) return undefined;
  const f = x.doc.filas[r], p = f[x.iP] ?? '';
  if (!numeroValido(p) || filaVacia(f)) return undefined;
  const e = V.numeros.get(p); // filas con ese número, en orden
  if (!e) V.numeros.set(p, [r]);
  else { let k = e.length; while (k > 0 && e[k - 1] > r) k--; e.splice(k, 0, r); }
  V.numFila[r] = p;
  return p;
}
function quitarNumero(V, p, r) {
  const e = V.numeros.get(p), k = e ? e.indexOf(r) : -1;
  if (k >= 0) e.splice(k, 1);
  if (e && !e.length) V.numeros.delete(p);
}
/** Problemas de la fila r (con los números ya apuntados); en cada celda vale el primero que se encuentra. */
function problemasFila(x, V, r) {
  const f = x.doc.filas[r];
  const addC = (c, m) => { const k = K(r, c); if (!V.celdas.has(k)) V.celdas.set(k, m); };
  for (let c = 0; c < f.length; c++) { const v = f[c]; if (v && v.includes(x.sep)) addC(c, 'Contiene el separador de columnas: partirá la fila al guardar'); }
  if (!x.civil || r < x.ini) return;
  if (filaVacia(f)) { V.filas.set(r, 'Fila vacía: elimínala antes de importar'); return; }
  if (f.length !== x.usadas) V.filas.set(r, `Esta fila tiene ${f.length} columna${f.length === 1 ? '' : 's'}; el documento usa ${x.usadas}`);
  if (x.iP >= 0) {
    const p = f[x.iP] ?? ''; let m = null;
    if (p === '') m = 'Falta el número de punto';
    else if (/^0\d*$/.test(p)) m = /^0+$/.test(p) ? 'El número de punto no puede ser 0' : 'Número de punto con ceros a la izquierda';
    else if (!numeroValido(p)) m = 'El número de punto debe ser un entero positivo';
    else { const primera = V.numeros.get(p)[0]; if (primera < r) m = `Número de punto repetido (ya está en la fila ${primera + 1})`; }
    if (m) addC(x.iP, m);
  }
  for (const [p, c] of x.coords) { const v = f[c]; if (v == null || v === '') addC(c, `Falta la coordenada ${p}`); else if (!x.re.test(v)) addC(c, `${p} no es un número válido con decimal «${x.doc.dec}»`); }
}
/** Problemas en orden de fila y columna ([r, -1] para los de fila entera). */
function ordenProblemas(V) {
  const o = [];
  for (const k of V.celdas.keys()) o.push(deK(k));
  for (const r of V.filas.keys()) o.push([r, -1]);
  return o.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

// ---------- documento ↔ modelo ----------
/**
 * Archivo del modelo a partir del documento. Cada capa lleva `filas` (fila de cada punto) y el archivo
 * lleva meta.indice = { capa: Int32Array, punto: Int32Array } (por fila: capa y punto, o -1).
 */
const opDe = (doc) => ({ dec: doc.dec, cabecera: doc.cabecera, papeles: doc.papeles, nombres: doc.nombres, porCodigo: doc.porCodigo });
export function aArchivo(doc) {
  const base = doc.nombre.replace(/\.[^.]*$/, ''), op = opDe(doc);
  const { capas, avisos, malas, codigos, filasMalas } = filasACapas(doc.filas, base, op, true);
  const n = doc.filas.length, capa = new Int32Array(n).fill(-1), punto = new Int32Array(n).fill(-1);
  capas.forEach((c, i) => c.filas.forEach((r, k) => { capa[r] = i; punto[r] = k; }));
  // para editar por partes: filas sin coordenadas numéricas y puntos de cada código
  const mala = new Uint8Array(n);
  for (const r of filasMalas) mala[r] = 1;
  return nuevoArchivo(doc.nombre, 'Puntos (texto, editable)', doc.crs, capas, avisos, { indice: { capa, punto }, edicion: { base, mala, malas, codigos } }, 'puntos');
}

/** Más filas cambiadas que esto y sale más a cuenta rehacerlo todo que ponerlo al día por partes. */
export const limitePorPartes = (nfilas) => Math.max(2000, nfilas * 0.05);

/**
 * Pone al día el archivo de aArchivo tras cambiar celdas de las filas indicadas (sin mover filas ni columnas), en su
 * sitio y con el mismo resultado que volver a llamar a aArchivo. Devuelve qué hay que redibujar,
 * { mover: [[capa, punto]], rehacer: [capa] }, o null, sin haber cambiado nada, si hay que rehacerlo entero: capa
 * nueva o vacía, cambio en la cabecera, en el orden de las capas o en el reparto por códigos, o demasiadas filas.
 */
export function actualizarArchivo(doc, a, filas) {
  const ed = a.meta?.edicion, ix = a.meta?.indice;
  if (!ed || !ix || ix.capa.length !== doc.filas.length || (doc.cabecera && filas.includes(0))) return null;
  const unicas = [...new Set(filas)];
  if (unicas.length > limitePorPartes(doc.filas.length)) return null;
  let cx;
  try { cx = contextoFilas(opDe(doc)); } catch { return null; }
  // 1) qué cambia, sin tocar nada todavía
  const porCodigo = porCodigoEfectivo(cx, ed.codigos.size), dCod = new Map();
  const sumar = (cod, d) => { if (cx.iD >= 0) dCod.set(cod, (dCod.get(cod) || 0) + d); };
  let dMalas = 0;
  const nuevos = unicas.map((r) => {
    const i0 = ix.capa[r], p0 = ix.punto[r], p = filaAPunto(doc.filas[r], cx);
    dMalas += (p === false ? 1 : 0) - ed.mala[r];
    if (i0 >= 0) sumar(a.capas[i0].puntos.attr[p0].codigo, -1);
    if (p) sumar(p[3].codigo, 1);
    return { r, i0, p0, p: p || null, mala: p === false };
  });
  let ncod = ed.codigos.size;
  for (const [cod, d] of dCod) { const v0 = ed.codigos.get(cod) || 0; if (!v0 && v0 + d) ncod++; else if (v0 && !(v0 + d)) ncod--; }
  if (porCodigoEfectivo(cx, ncod) !== porCodigo) return null;
  const indiceCapa = new Map(a.capas.map((c, i) => [c.nombre, i])), quitar = new Map(), poner = new Map(), mover = [];
  const de = (m, i, vacio) => { let v = m.get(i); if (!v) m.set(i, (v = vacio())); return v; };
  for (const x of nuevos) {
    const i1 = x.p ? indiceCapa.get(nombreCapaPunto(porCodigo, x.p[3], ed.base)) : -1;
    if (i1 === undefined) return null; // haría falta una capa nueva
    if (x.i0 >= 0 && i1 === x.i0) mover.push(x); // sigue en su capa: se cambia en su sitio
    else {
      if (x.i0 >= 0) de(quitar, x.i0, () => new Set()).add(x.r);
      if (i1 >= 0) de(poner, i1, () => new Map()).set(x.r, x.p);
    }
  }
  const rehechas = [...new Set([...quitar.keys(), ...poner.keys()])], nuevasDe = new Map(), primera = new Map();
  for (const i of rehechas) {
    const f0 = a.capas[i].filas, q = quitar.get(i), pn = poner.get(i), nuevas = pn ? [...pn.keys()].sort((x, y) => x - y) : [];
    if (!(f0.length - (q ? q.size : 0) + nuevas.length)) return null; // la capa se queda vacía
    let j = 0; while (j < f0.length && q?.has(f0[j])) j++;
    primera.set(i, Math.min(j < f0.length ? f0[j] : Infinity, nuevas.length ? nuevas[0] : Infinity));
    nuevasDe.set(i, nuevas);
  }
  // las capas van en el orden en que aparece su primer punto
  const primeraDe = (i) => (primera.has(i) ? primera.get(i) : a.capas[i].filas[0]);
  for (let i = 1; i < a.capas.length; i++) if (!(primeraDe(i - 1) < primeraDe(i))) return null;

  // 2) se aplica
  ed.malas += dMalas;
  for (const x of nuevos) ed.mala[x.r] = x.mala ? 1 : 0;
  for (const [cod, d] of dCod) { const v = (ed.codigos.get(cod) || 0) + d; if (v) ed.codigos.set(cod, v); else ed.codigos.delete(cod); }
  for (const { i0, p0, p } of mover) {
    const c = a.capas[i0];
    c.puntos.xyz[p0 * 3] = p[0]; c.puntos.xyz[p0 * 3 + 1] = p[1]; c.puntos.xyz[p0 * 3 + 2] = p[2]; c.puntos.attr[p0] = p[3];
  }
  for (const [, q] of quitar) for (const r of q) { ix.capa[r] = -1; ix.punto[r] = -1; }
  // capas que ganan o pierden puntos: se rehacen sus listas mezclando, en orden de fila
  for (const i of rehechas) {
    const c = a.capas[i], f0 = c.filas, q = quitar.get(i), pn = poner.get(i), nuevas = nuevasDe.get(i);
    const n1 = f0.length - (q ? q.size : 0) + nuevas.length;
    const fl = new Int32Array(n1), xyz = new Float64Array(n1 * 3), attr = new Array(n1), x0 = c.puntos.xyz, at0 = c.puntos.attr;
    let j = 0, k = 0, o = 0;
    while (j < f0.length || k < nuevas.length) {
      if (k < nuevas.length && (j >= f0.length || nuevas[k] < f0[j])) {
        const r = nuevas[k++], p = pn.get(r);
        fl[o] = r; xyz[o * 3] = p[0]; xyz[o * 3 + 1] = p[1]; xyz[o * 3 + 2] = p[2]; attr[o++] = p[3];
      } else {
        const r = f0[j];
        if (!q?.has(r)) { fl[o] = r; xyz[o * 3] = x0[j * 3]; xyz[o * 3 + 1] = x0[j * 3 + 1]; xyz[o * 3 + 2] = x0[j * 3 + 2]; attr[o++] = at0[j]; }
        j++;
      }
    }
    c.filas = fl; c.puntos.xyz = xyz; c.puntos.attr = attr;
    for (let t = 0; t < n1; t++) { ix.capa[fl[t]] = i; ix.punto[fl[t]] = t; }
  }
  a.avisos = avisosFilas(cx, ed.malas, ed.codigos.size);
  return { mover: mover.filter((x) => !rehechas.includes(x.i0)).map((x) => [x.i0, x.p0]), rehacer: rehechas };
}

/** Documento PENZD (coma, decimal punto) con los puntos de una capa del modelo. */
export function documentoDeCapa(capa, crs, nombre, decimales = 3) {
  const a = capa.puntos.xyz, at = capa.puntos.attr || [];
  const f = (v) => (isFinite(v) ? v.toFixed(decimales) : '');
  const filas = [];
  const limpia = (s) => String(s ?? '').replace(/[,\r\n]/g, ' ').trim();
  for (let i = 0; i < a.length / 3; i++) {
    const t = at[i] || {};
    const num = numeroDe(t);
    filas.push([limpia(num === '' ? i + 1 : num), f(a[i * 3]), f(a[i * 3 + 1]), f(a[i * 3 + 2]), limpia(codigoDe(t, capa.nombre))]);
  }
  return crearDocumento({ filas, sep: ',', dec: '.', papeles: ['P', 'E', 'N', 'Z', 'D'], nombres: [], porCodigo: true, crs, nombre, eol: '\r\n', final: true });
}
