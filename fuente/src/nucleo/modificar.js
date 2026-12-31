// Modificar puntos y líneas: operaciones sobre los vértices de una línea y sobre los datos de un punto, y la forma de
// apuntar un cambio en un archivo abierto para poder deshacerlo. No toca el DOM: lo usan «Editar» y las pruebas en Node.
//
// línea = { xyz: [x, y, z, …] (array normal o tipado), cerrada, arco }. Ninguna función cambia la que recibe: dan otra, que
// deja de ser un arco (ver arcos.js), porque cambia sus vértices.
import { correrArco, longitudArco, pieEnArco, verticesArco } from './arcos.js';
import { leerNumero } from './dibujo.js';
import { CAMPOS_CODIGO, CAMPOS_NUMERO, codigoDe, numeroDe } from './modelo.js';

const vert = (xyz, k) => [xyz[k * 3], xyz[k * 3 + 1], xyz[k * 3 + 2]];
export const nVertices = (l) => l.xyz.length / 3;
const minimo = (l) => (l.cerrada ? 3 : 2);
const aplanar = (vs) => { const o = new Float64Array(vs.length * 3); vs.forEach((v, i) => o.set(v, i * 3)); return o; };
const lista = (xyz) => Array.from({ length: xyz.length / 3 }, (_, k) => vert(xyz, k));
/** ¿Son el mismo vértice? En planta y, si los dos tienen cota, también en cota. */
export const coinciden = (a, b, tol, tolZ) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol && !(Math.abs(a[2] - b[2]) > tolZ);

// ---------- vértices ----------
/** La línea con otros vértices: única forma de cambiarlos aquí, para que no quede como arco lo que ya no lo es. */
const conVertices = (l, xyz, cerrada = l.cerrada) => ({ ...l, xyz, cerrada, arco: undefined });
/** Un arco, como polilínea separada de él lo mismo que las que se dibujan aquí: los leídos de un archivo traen tramos más largos. */
const sinArco = (l) => (l.arco ? conVertices(l, Float64Array.from(verticesArco(l.arco, l.xyz[2], l.cerrada))) : l);
export function ponerVertice(l, k, p) { const xyz = Float64Array.from(l.xyz); xyz.set(p, k * 3); return conVertices(l, xyz); }
/** Pone p como vértice k (los siguientes se corren uno). */
export function insertarVertice(l, k, p) { const v = lista(l.xyz); v.splice(k, 0, p); return conVertices(l, aplanar(v)); }
/** null si la línea se quedaría sin los vértices que necesita. */
export function quitarVertice(l, k) {
  if (nVertices(l) <= minimo(l)) return null;
  const v = lista(l.xyz); v.splice(k, 1);
  return conVertices(l, aplanar(v));
}
/** Parte la línea por su vértice k: las líneas que quedan (una, abierta, si era cerrada), o null si k es un extremo. */
export function partir(l, k) {
  const v = lista(l.xyz);
  if (l.cerrada) return [conVertices(l, aplanar([...v.slice(k), ...v.slice(0, k + 1)]), false)];
  if (k <= 0 || k >= v.length - 1) return null;
  return [conVertices(l, aplanar(v.slice(0, k + 1))), conVertices(l, aplanar(v.slice(k)))];
}
/** Parte un arco o un círculo por el punto de él más cercano a (x, y): polilíneas, como partir, que acaban justo en el arco. */
export function partirArco(l, x, y) {
  const { arco, cerrada } = l, z = l.xyz[2], p = pieEnArco(arco, z, cerrada, x, y), a = arco.a0 + p.s / arco.r;
  const trozo = (a0, a1) => conVertices(l, Float64Array.from(verticesArco({ ...arco, a0, a1 }, z)), false);
  if (cerrada) return [trozo(a, a + arco.a1 - arco.a0)];
  return p.s < 1e-6 || longitudArco(arco) - p.s < 1e-6 ? null : [trozo(arco.a0, a), trozo(a, arco.a1)];
}
/** Extremos más cercanos de dos líneas abiertas: { extremos: cuáles (para unir), hueco: su distancia en planta, juntos: si coinciden }. */
export function extremosDeUnion(a, b, tol = 0.001, tolZ = 0.001) {
  const [ia, ib] = [a, b].map((l) => vert(l.xyz, 0)), [fa, fb] = [a, b].map((l) => vert(l.xyz, nVertices(l) - 1));
  const pares = [[fa, ib], [fa, fb], [ia, fb], [ia, ib]], ds = pares.map(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1])), extremos = ds.indexOf(Math.min(...ds));
  return { extremos, hueco: ds[extremos], juntos: coinciden(...pares[extremos], tol, tolZ) };
}
/**
 * Une dos líneas abiertas por sus extremos más cercanos, en el sentido de la primera y con sus atributos. Si los extremos
 * coinciden (tol en planta, tolZ en cota) queda un solo vértice; si no, un tramo nuevo. Los extremos se pueden dar elegidos (extremosDeUnion, en las coordenadas de la vista).
 */
export function unir(a, b, tol = 0.001, tolZ = 0.001, extremos = extremosDeUnion(a, b).extremos) {
  let va = lista(sinArco(a).xyz), vb = lista(sinArco(b).xyz);
  const c = extremos;
  if (c === 1 || c === 3) vb.reverse();
  if (c >= 2) [va, vb] = [vb, va]; // la segunda va delante
  const u = va[va.length - 1], p = vb[0];
  if (coinciden(u, p, tol, tolZ)) {
    const de1 = c < 2 ? u : p, otro = c < 2 ? p : u; // queda el vértice de la primera línea, con cota si alguno la tiene
    va = [...va.slice(0, -1), [de1[0], de1[1], isFinite(de1[2]) ? de1[2] : otro[2]]]; vb = vb.slice(1);
  }
  return conVertices(a, aplanar([...va, ...vb]), false);
}
/** Cierra una línea abierta (sin repetir el vértice si ya acababa donde empieza) o abre una cerrada; null si no llega a 3 vértices. */
export function cambiarCierre(l, tol = 0.001, tolZ = 0.001) {
  if (l.cerrada) return conVertices(l, l.xyz, false);
  let v = lista(l.xyz);
  if (v.length > 3 && coinciden(v[0], v[v.length - 1], tol, tolZ)) v = v.slice(0, -1);
  return v.length < 3 ? null : conVertices(l, aplanar(v), true);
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
/** Trozos de una superficie que son caras de la inserción de bloque de este punto. */
const carasDe = (tin, attr) => tin?.bloques?.filter((b) => b.bloque === attr?.[PUNTO_DE]) ?? [];
/** Uno de esos trozos con sus coordenadas y sus triángulos (contados desde su primer vértice), para apuntarlo en un cambio. */
const trozoDe = (tin, b) => ({ ...b, xyz: tin.xyz.slice(b.v[0] * 3, b.v[1] * 3), tri: tin.tri.slice(b.t[0] * 3, b.t[1] * 3).map((v) => v - b.v[0]) });
/** Superficie con el trozo `quita` cambiado por `pone`, en el mismo sitio; uno de los dos puede faltar. Es null si no queda nada. */
function cambiarTrozo(tin, quita, pone) {
  if (quita && pone) { tin.xyz.set(pone.xyz, pone.v[0] * 3); return { ...tin }; } // se ha movido: lo demás no cambia
  const { xyz, tri, bloques } = tin ?? { xyz: new Float64Array(0), tri: new Uint32Array(0), bloques: [] };
  const { v: [v0], t: [t0] } = quita ?? pone, largo = (p, k) => (p ? p[k][1] - p[k][0] : 0);
  const fv = v0 + largo(quita, 'v'), ft = t0 + largo(quita, 't'), dv = largo(pone, 'v') - largo(quita, 'v'), dt = largo(pone, 't') - largo(quita, 't');
  const junta = (T, l, p0, medio, p1) => { const o = new T(p0 * 3 + medio.length + l.length - p1 * 3); o.set(l.subarray(0, p0 * 3)); o.set(medio, p0 * 3); o.set(l.subarray(p1 * 3), p0 * 3 + medio.length); return o; };
  const corre = (v) => (v >= fv ? v + dv : v); // los vértices de detrás se corren lo que cambie el trozo
  const nuevos = junta(Uint32Array, dv ? tri.map(corre) : tri, t0, pone ? pone.tri.map((v) => v + v0) : [], ft);
  if (!nuevos.length) return null;
  const otros = bloques.filter((b) => !(quita && b.v[0] === v0 && b.t[0] === t0)).map((b) => (b.t[0] >= ft ? { ...b, v: b.v.map((v) => v + dv), t: b.t.map((v) => v + dt) } : b));
  if (pone) otros.push({ bloque: pone.bloque, v: pone.v, t: pone.t });
  return { xyz: junta(Float64Array, xyz, v0, pone ? pone.xyz : [], fv), tri: nuevos, bloques: otros.sort((p, q) => p.t[0] - q.t[0]) };
}
/** Vértices [x, y, …] del dibujo de un punto, para no engancharlo a sí mismo. */
export function verticesDelDibujo(a, attr) {
  const mio = suyos(a, attr), o = [];
  if (mio) for (const c of a.capas) {
    const poner = (xyz) => { for (let i = 0; i < xyz.length; i += 3) o.push(xyz[i], xyz[i + 1]); };
    for (const l of c.lineas) if (mio(l)) poner(l.xyz);
    for (const p of c.poligonos) if (mio(p)) p.anillos.forEach(poner);
    for (const { v } of carasDe(c.tin, attr)) poner(c.tin.xyz.subarray(v[0] * 3, v[1] * 3));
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
    // de atrás adelante; se apunta solo el trozo, que la superficie puede ser enorme
    for (const b of carasDe(c.tin, attr).reverse()) { const q = trozoDe(c.tin, b); o.push({ ci, lista: 'tin', i: b.v[0], quita: [q], pone: el ? [{ ...q, xyz: correr(q.xyz) }] : [] }); }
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
 * Aplica (o, con atras, deshace) una lista de cambios [{ ci: capa, lista: 'puntos' | 'lineas' | 'poligonos' | 'textos' | 'tin', i, quita, pone }]:
 * en la posición i, los elementos `quita` pasan a ser `pone` (en cada lista, de atrás adelante: así valen los índices al quitar). Un punto es { xyz: [x, y, z], attr };
 * en 'tin', un trozo de la superficie (ver trozoDe). Si de unas líneas solo cambian los atributos, no hay nada que redibujar.
 * Devuelve qué hay que redibujar: { mover: Map(capa → [puntos]), rehacer: Set(capas) }.
 */
export function aplicarCambios(a, cambios, atras = false) {
  const mover = new Map(), rehacer = new Set();
  for (const { ci, lista: l, i, quita, pone } of atras ? [...cambios].reverse() : cambios) {
    const c = a.capas[ci], fuera = atras ? pone : quita, dentro = atras ? quita : pone;
    if (l === 'tin') { c.tin = cambiarTrozo(c.tin, fuera[0], dentro[0]); rehacer.add(ci); continue; }
    if (l !== 'puntos') {
      c[l] = [...c[l].slice(0, i), ...dentro, ...c[l].slice(i + fuera.length)];
      if (l !== 'lineas' || fuera.length !== dentro.length || dentro.some((x, k) => x.xyz !== fuera[k].xyz || x.cerrada !== fuera[k].cerrada)) rehacer.add(ci);
      continue;
    }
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
