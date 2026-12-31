// Arcos y círculos horizontales. En el modelo son una línea más (sus vértices, para verlos, medirlos y engancharse a ellos),
// con lo que son de verdad en `arco` = { cx, cy, r, a0, a1 }: centro, radio y ángulos en radianes, de a0 a a1 en sentido
// antihorario. Un círculo es una línea cerrada, de 0 a 2π. Lo que cambie los vértices por su cuenta tiene que quitar `arco`.
import { normalizar, PI2 as V } from './angulos.js';

const FLECHA = 0.001, PASO_MAX = Math.PI / 36, PASO_MIN = V / 1440; // separación entre el arco y sus tramos, y tramo mayor y menor

/** Vértices [x, y, z, …] de un arco (con sus dos extremos) o de un círculo (sin repetir el primero). */
export function verticesArco({ cx, cy, r, a0, a1 }, z = NaN, cerrada = false) {
  const paso = Math.max(PASO_MIN, Math.min(PASO_MAX, 2 * Math.acos(Math.max(-1, 1 - FLECHA / r))));
  const n = Math.max(2, Math.ceil((a1 - a0) / paso - 1e-9)), o = [];
  for (let i = 0; i < (cerrada ? n : n + 1); i++) { const a = a0 + (a1 - a0) * i / n; o.push(cx + r * Math.cos(a), cy + r * Math.sin(a), z); }
  return o;
}
export const circulo = (cx, cy, r) => ({ cx, cy, r, a0: 0, a1: V });
/** Arco que empieza en p, pasa por q y acaba en s, o null si están en línea recta (o casi: flecha menor de 0,1 mm). */
export function arcoPor3(p, q, s) {
  // respecto a p, para no perder decimales con coordenadas grandes
  const bx = q[0] - p[0], by = q[1] - p[1], ex = s[0] - p[0], ey = s[1] - p[1], d = 2 * (bx * ey - by * ex), cuerda = Math.hypot(ex, ey);
  if (Math.abs(d) / 2 <= 1e-4 * Math.max(cuerda, Math.hypot(bx, by))) return null;
  const b2 = bx * bx + by * by, e2 = ex * ex + ey * ey, ux = (ey * b2 - by * e2) / d, uy = (bx * e2 - ex * b2) / d;
  const ang = (x, y) => Math.atan2(y - uy, x - ux);
  let a0 = ang(0, 0), a1 = ang(ex, ey);
  if (d < 0) [a0, a1] = [a1, a0]; // en sentido horario: el mismo arco, recorrido al revés
  a0 = normalizar(a0);
  while (a1 <= a0) a1 += V;
  return { cx: p[0] + ux, cy: p[1] + uy, r: Math.hypot(ux, uy), a0, a1 };
}
export const correrArco = (a, dx, dy) => a && { ...a, cx: a.cx + dx, cy: a.cy + dy };
/** Arco leído de fuera, comprobado; null si no vale. */
export function leerArco(a) {
  const l = a && [a.cx, a.cy, a.r, a.a0, a.a1];
  return l && l.every((v) => typeof v === 'number' && isFinite(v)) && a.r > 0 && a.a1 > a.a0 ? { cx: a.cx, cy: a.cy, r: a.r, a0: a.a0, a1: a.a1 } : null;
}
/** ¿Da la vuelta entera? También un arco abierto de 0 a 360°, que en un CAD solo se puede escribir como círculo. */
export const esVuelta = ({ a0, a1 }) => a1 - a0 >= V - 1e-9;
/** Cómo se llama una línea en los textos. */
export const nombreLinea = (l) => (!l.arco ? 'Línea' : l.cerrada ? 'Círculo' : 'Arco');
export const longitudArco = ({ r, a0, a1 }) => r * (a1 - a0);
/** Pie de la perpendicular en el ángulo a0 + g, como los de pieEnLinea: la perpendicular a un arco es su radio. */
function pieEn({ cx, cy, r, a0 }, g, z) { const c = Math.cos(a0 + g), s = Math.sin(a0 + g); return { x: cx + r * c, y: cy + r * s, z, tramo: 0, s: r * g, normal: [-c, -s] }; }
/** Punto del arco más cercano en planta a (x, y); de un arco abierto, sin pasarse de sus extremos. */
export function pieEnArco(arco, z, cerrada, x, y) {
  const total = arco.a1 - arco.a0;
  let g = normalizar(Math.atan2(y - arco.cy, x - arco.cx) - arco.a0);
  if (!cerrada && g > total) g = g - total < V - g ? total : 0;
  return pieEn(arco, g, z);
}
/** Punto del arco a una distancia, medida sobre él, de su inicio (o de su final); null si se sale. */
export function pieEnArcoADistancia(arco, z, dist, desdeFinal = false) {
  const L = longitudArco(arco); if (!(dist >= 0) || dist > L + 0.001) return null; // 1 mm: ver pieADistancia
  const s = Math.min(L, dist); return pieEn(arco, (desdeFinal ? L - s : s) / arco.r, z);
}
