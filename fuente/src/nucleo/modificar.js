// Modificar puntos y líneas: operaciones sobre los vértices de una línea y sobre los datos de un punto, y la forma de
// apuntar un cambio en un archivo abierto para poder deshacerlo. No toca el DOM: lo usan «Editar» y las pruebas en Node.
//
// línea = { xyz: [x, y, z, …] (array normal o tipado), cerrada, arco }. Ninguna función cambia la que recibe: dan otra, que
// deja de ser un arco (ver arcos.js), porque cambia sus vértices.
import { correrArco } from './arcos.js';
import { leerNumero } from './dibujo.js';
import { CAMPOS_CODIGO, CAMPOS_NUMERO, codigoDe, numeroDe } from './modelo.js';

const vert = (xyz, k) => [xyz[k * 3], xyz[k * 3 + 1], xyz[k * 3 + 2]];
export const nVertices = (l) => l.xyz.length / 3;
const minimo = (l) => (l.cerrada ? 3 : 2);
const aplanar = (vs) => { const o = new Float64Array(vs.length * 3); vs.forEach((v, i) => o.set(v, i * 3)); return o; };
const lista = (xyz) => Array.from({ length: xyz.length / 3 }, (_, k) => vert(xyz, k));
/** ¿Son el mismo vértice? En planta y, si los dos tienen cota, también en cota. */
const coinciden = (a, b, tol, tolZ) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol && !(Math.abs(a[2] - b[2]) > tolZ);

// ---------- vértices ----------
export function ponerVertice(l, k, p) { const xyz = Float64Array.from(l.xyz); xyz.set(p, k * 3); return { ...l, xyz, arco: undefined }; }
/** Pone p como vértice k (los siguientes se corren uno). */
export function insertarVertice(l, k, p) { const v = lista(l.xyz); v.splice(k, 0, p); return { ...l, xyz: aplanar(v), arco: undefined }; }
/** null si la línea se quedaría sin los vértices que necesita. */
export function quitarVertice(l, k) {
  if (nVertices(l) <= minimo(l)) return null;
  const v = lista(l.xyz); v.splice(k, 1);
  return { ...l, xyz: aplanar(v), arco: undefined };
}
/** Parte la línea por su vértice k: las líneas que quedan (una, abierta, si era cerrada), o null si k es un extremo. */
export function partir(l, k) {
  const v = lista(l.xyz);
  l = { ...l, arco: undefined };
  if (l.cerrada) return [{ ...l, cerrada: false, xyz: aplanar([...v.slice(k), ...v.slice(0, k + 1)]) }];
  if (k <= 0 || k >= v.length - 1) return null;
  return [{ ...l, xyz: aplanar(v.slice(0, k + 1)) }, { ...l, xyz: aplanar(v.slice(k)) }];
}
/**
 * Une dos líneas abiertas por sus extremos más cercanos, en el sentido de la primera y con sus atributos. Si los extremos
 * coinciden (tol en planta, tolZ en cota) queda un solo vértice; si no, un tramo nuevo. Da { linea, hueco: distancia en planta entre los extremos, juntos: queda un solo
 * vértice, extremos: cuáles se han unido }. Con extremos se eligen de antemano (los que dio la misma unión en otras coordenadas).
 */
export function unir(a, b, tol = 0.001, tolZ = 0.001, extremos = null) {
  let va = lista(a.xyz), vb = lista(b.xyz);
  const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]), fa = va[va.length - 1], ia = va[0], fb = vb[vb.length - 1], ib = vb[0];
  const casos = [d(fa, ib), d(fa, fb), d(ia, fb), d(ia, ib)], c = extremos ?? casos.indexOf(Math.min(...casos)), hueco = casos[c];
  if (c === 1 || c === 3) vb.reverse();
  if (c >= 2) [va, vb] = [vb, va]; // la segunda va delante
  const u = va[va.length - 1], p = vb[0], juntos = coinciden(u, p, tol, tolZ);
  if (juntos) {
    const de1 = c < 2 ? u : p, otro = c < 2 ? p : u; // queda el vértice de la primera línea, con cota si alguno la tiene
    va = [...va.slice(0, -1), [de1[0], de1[1], isFinite(de1[2]) ? de1[2] : otro[2]]]; vb = vb.slice(1);
  }
  return { linea: { ...a, arco: undefined, cerrada: false, xyz: aplanar([...va, ...vb]) }, hueco, juntos, extremos: c };
}
/** Cierra una línea abierta (sin repetir el vértice si ya acababa donde empieza) o abre una cerrada; null si no llega a 3 vértices. */
export function cambiarCierre(l, tol = 0.001, tolZ = 0.001) {
  l = { ...l, arco: undefined };
  if (l.cerrada) return { ...l, cerrada: false };
  let v = lista(l.xyz);
  if (v.length > 3 && coinciden(v[0], v[v.length - 1], tol, tolZ)) v = v.slice(0, -1);
  return v.length < 3 ? null : { ...l, cerrada: true, xyz: aplanar(v) };
}

// ---------- datos de los puntos y las líneas ----------
const conDato = (attr, campos, v) => ({ ...attr, [campos.find((k) => attr?.[k] != null) ?? campos[0]]: v });
/** Cota de una línea si es la misma en todos sus vértices; si no, undefined. */
export const cotaUnica = (xyz) => (xyz.every((v, i) => i % 3 !== 2 || Object.is(v, xyz[2])) ? xyz[2] : undefined);
/** Atributos con otro número, código o cota (los que no vengan o no cambien se quedan igual). */
export function conDatos(attr, { n, c, z }, z0) {
  let a = attr;
  if (n !== undefined && n !== String(numeroDe(attr))) a = conDato(a, CAMPOS_NUMERO, n);
  if (c !== undefined && c !== String(codigoDe(attr, ''))) a = conDato(a, CAMPOS_CODIGO, c);
  // la cota que algunos puntos llevan repetida como atributo (puntos COGO, bloques y curvas de nivel)
  if (z !== undefined && !Object.is(z, z0)) for (const k of ['cota', 'COTA']) if (attr?.[k] != null) a = { ...a, [k]: typeof attr[k] === 'number' ? z : isFinite(z) ? z.toFixed(3) : '' };
  return a;
}

/** Texto del dibujo de un punto (su número, su código o su cota) puesto al día. */
function textoNuevo(t, antes, el) {
  if (antes.n && t === antes.n) return el.n;
  if (antes.c && t === antes.c) return el.c;
  const v = leerNumero(t), dec = (t.split(/[.,]/)[1] || '').length;
  return dec && Number.isFinite(v) && isFinite(antes.z) && isFinite(el.z) && Math.abs(v - antes.z) <= 0.5 * 10 ** -dec + 1e-9 ? el.z.toFixed(dec).replace('.', t.includes(',') ? ',' : '.') : t;
}
// Un punto puede traer aparte el dibujo con que se ve: el aspa y los textos de los puntos COGO y de MDT (tienen `clase` y su
// mismo handle) y todo lo que lleva dentro una inserción de bloque (`bloque`: su número). En los atributos de los puntos, el
// número de bloque va con un símbolo, que no sale en las tablas ni al exportar y se copia con ellos.
const PUNTO_DE = Symbol('punto del bloque'), DENTRO_DE = Symbol('dentro del bloque');
function enlazarBloques(a) {
  const b = a.meta?.bloques; if (!b) return;
  b.puntos.forEach((at, k) => { at[PUNTO_DE] = k + 1; });
  for (const [at, k] of b.dentro) at[DENTRO_DE] = k;
  delete a.meta.bloques;
}
/** Función (elemento) → si es del dibujo del punto con estos atributos; null si ese punto no tiene dibujo aparte. */
function suyos(a, attr) {
  enlazarBloques(a);
  const k = attr?.[PUNTO_DE];
  if (k) return (x) => x.bloque === k || x.attr?.[DENTRO_DE] === k;
  return attr?.origen && attr.handle ? (x) => !!x.attr?.clase && x.attr.handle === attr.handle : null;
}
/** Vértices [x, y, …] del dibujo de un punto, para no engancharlo a sí mismo. */
export function verticesDelDibujo(a, attr) {
  const mio = suyos(a, attr), o = [];
  if (mio) for (const c of a.capas) {
    const poner = (xyz) => { for (let i = 0; i < xyz.length; i += 3) o.push(xyz[i], xyz[i + 1]); };
    for (const l of c.lineas) if (mio(l)) poner(l.xyz);
    for (const p of c.poligonos) if (mio(p)) p.anillos.forEach(poner);
    c.puntos.attr?.forEach((at, i) => { if (at?.[DENTRO_DE] && mio({ attr: at })) poner(c.puntos.xyz.subarray(i * 3, i * 3 + 3)); });
  }
  return o;
}
/** Cambios que hacen falta en el dibujo de un punto cuando pasa de `antes` a `el` (null: se borra), los dos { n, c, x, y, z }. */
export function cambiosDelDibujo(a, attr, antes, el) {
  const mio = suyos(a, attr); if (!mio) return [];
  const o = [], d = el && [el.x - antes.x, el.y - antes.y, isFinite(el.z) && isFinite(antes.z) ? el.z - antes.z : 0];
  const correr = (xyz) => xyz.map((v, k) => v + d[k % 3]);
  // los seguidos, en un solo cambio
  const buscar = (ci, l, n, de, nuevo) => {
    let u = null;
    for (let i = 0; i < n; i++) {
      const x = de(i); if (!x || !mio(x)) { u = null; continue; }
      if (!u) o.push((u = { ci, lista: l, i, quita: [], pone: [] }));
      u.quita.push(x); if (el) u.pone.push(nuevo(x));
    }
  };
  a.capas.forEach((c, ci) => {
    buscar(ci, 'lineas', c.lineas.length, (i) => c.lineas[i], (x) => ({ ...x, xyz: correr(x.xyz), ...(x.arco && { arco: correrArco(x.arco, d[0], d[1]) }) }));
    buscar(ci, 'poligonos', c.poligonos.length, (i) => c.poligonos[i], (x) => ({ ...x, anillos: x.anillos.map(correr) }));
    buscar(ci, 'textos', c.textos.length, (i) => c.textos[i], (x) => ({ ...x, x: x.x + d[0], y: x.y + d[1], z: x.z + d[2], texto: textoNuevo(String(x.texto), antes, el) }));
    const { attr: at, xyz } = c.puntos;
    if (attr[PUNTO_DE] && at) buscar(ci, 'puntos', at.length, (i) => (at[i]?.[DENTRO_DE] ? { xyz: [...xyz.subarray(i * 3, i * 3 + 3)], attr: at[i] } : null), (x) => ({ ...x, xyz: correr(x.xyz) }));
  });
  return o;
}
/** Punto { ci, i, bloque } del que es dibujo un elemento (línea, o { attr } de un punto de dentro de un bloque), o null. */
export function puntoDeDibujo(a, x) {
  enlazarBloques(a);
  const k = x.bloque ?? x.attr?.[DENTRO_DE], h = x.attr?.clase && x.attr.handle;
  if (!k && !h) return null;
  for (let ci = 0; ci < a.capas.length; ci++) {
    const at = a.capas[ci].puntos.attr, i = at ? at.findIndex((q) => (k ? q?.[PUNTO_DE] === k : q?.origen && q.handle === h)) : -1;
    if (i >= 0) return { ci, i, bloque: !!k };
  }
  return null;
}

// ---------- cambios en un archivo del modelo ----------
/**
 * Aplica (o, con atras, deshace) una lista de cambios [{ ci: capa, lista: 'puntos' | 'lineas' | 'poligonos' | 'textos', i, quita, pone }]:
 * en la posición i, los elementos `quita` pasan a ser `pone` (en cada lista, de atrás adelante: así valen los índices al quitar). Un punto es { xyz: [x, y, z], attr }.
 * Devuelve qué hay que redibujar: { mover: Map(capa → [puntos]), rehacer: Set(capas) }.
 */
export function aplicarCambios(a, cambios, atras = false) {
  const mover = new Map(), rehacer = new Set();
  for (const { ci, lista: l, i, quita, pone } of atras ? [...cambios].reverse() : cambios) {
    const c = a.capas[ci], fuera = atras ? pone : quita, dentro = atras ? quita : pone;
    if (l !== 'puntos') { c[l] = [...c[l].slice(0, i), ...dentro, ...c[l].slice(i + fuera.length)]; rehacer.add(ci); continue; }
    const p = c.puntos, n = p.xyz.length / 3;
    if (!p.attr && dentro.some((q) => q.attr)) p.attr = new Array(n).fill(null);
    if (fuera.length === dentro.length) {
      dentro.forEach((q, k) => { p.xyz.set(q.xyz, (i + k) * 3); if (p.attr) p.attr[i + k] = q.attr; });
      mover.set(ci, [...(mover.get(ci) || []), ...dentro.map((_, k) => i + k)]);
      continue;
    }
    const xyz = new Float64Array((n - fuera.length + dentro.length) * 3);
    xyz.set(p.xyz.subarray(0, i * 3)); dentro.forEach((q, k) => xyz.set(q.xyz, (i + k) * 3)); xyz.set(p.xyz.subarray((i + fuera.length) * 3), (i + dentro.length) * 3);
    c.puntos = { ...p, xyz, attr: p.attr && [...p.attr.slice(0, i), ...dentro.map((q) => q.attr), ...p.attr.slice(i + fuera.length)] };
    rehacer.add(ci);
  }
  for (const ci of rehacer) mover.delete(ci);
  return { mover, rehacer };
}
