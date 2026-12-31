// Herramienta de medición: distancia, polilínea, área y ángulo, con enganche a puntos y vértices.
// Los cálculos se hacen con las coordenadas absolutas en doble precisión: al enganchar, las originales del archivo
// (no las del dibujo, que van en float32 y relativas al origen del visor). En un sistema proyectado se dan las medidas
// en cuadrícula y sobre el elipsoide (corregidas con el factor de escala de la proyección).
import * as A from '../nucleo/angulos.js';
import * as CRS from '../nucleo/crs.js';
import { fmt } from '../nucleo/texto.js';

export const MODOS = { dist: 'Distancia', lin: 'Polilínea', area: 'Área', ang: 'Ángulo' };
export const UNIDADES = { sex: 'Sexagesimal', cen: 'Centesimal', ambas: 'Ambas' };
/** Decimales al medir sobre el dibujo: 0,1″ y 0,0001 g (el cierre de poligonal usará la precisión completa). */
export const PRECISION = { sex: 1, cen: 4 };
/** Nombre de los tres puntos del ángulo, en orden de clic. */
export const PUNTOS_ANGULO = ['atras', 'estacion', 'adelante'];

/** Cálculos puros (coordenadas absolutas del sistema `crs`); los usan la interfaz y las pruebas. */
export function calcular(modo, v, crs) {
  const k = CRS.factorEscala(crs);
  const kLinea = (a, b) => (k ? (k(a[0], a[1]) + 4 * k((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) + k(b[0], b[1])) / 6 : 1);
  const tramo = (a, b) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]), dz = b[2] - a[2];
    return { d, e: d / kLinea(a, b), dz, d3: isFinite(dz) ? Math.hypot(d, dz) : NaN };
  };
  const r = { n: v.length, conElipsoide: !!k };
  if (modo === 'ang') {
    if (v.length < 3) return r;
    const [a, e, c] = v, hz = A.anguloDerechas(a, e, c);
    let def = hz - Math.PI; if (def <= -Math.PI) def += A.PI2; // giro del recorrido atrás → estación → adelante (+ a la derecha)
    Object.assign(r, {
      // el ángulo que se da es el menor de los dos (≤ 180°), sea cual sea el orden de los clics
      hz, angulo: Math.min(hz, A.PI2 - hz), conjugado: Math.max(hz, A.PI2 - hz), deflexion: def,
      acimutAtras: A.acimut(e, a), acimutAdelante: A.acimut(e, c), cenitalAtras: A.cenital(e, a), cenitalAdelante: A.cenital(e, c),
      dAtras: tramo(e, a).d, dAdelante: tramo(e, c).d,
    });
    return r;
  }
  if (modo === 'dist' || v.length === 2 && modo !== 'area') {
    if (v.length < 2) return r;
    const [a, b] = v, t = tramo(a, b), az = A.acimut(a, b);
    Object.assign(r, { horizontal: t.d, elipsoide: t.e, desnivel: t.dz, geometrica: t.d3, pendiente: t.d ? (t.dz / t.d) * 100 : NaN,
      acimut: az * A.RAD_SEX, acimutRad: az, cenital: A.cenital(a, b), k: kLinea(a, b) });
    return r;
  }
  let L = 0, Le = 0, L3 = 0;
  const cerrar = modo === 'area' && v.length > 2;
  const pares = v.slice(1).map((b, i) => [v[i], b]);
  if (cerrar) pares.push([v[v.length - 1], v[0]]);
  for (const [a, b] of pares) { const t = tramo(a, b); L += t.d; Le += t.e; L3 += t.d3; }
  Object.assign(r, { longitud: L, longitudElipsoide: Le, longitud3d: L3, tramos: pares.length });
  if (modo === 'lin') {
    // ángulo a derechas en cada vértice intermedio y acimut de cada tramo
    r.angulos = v.slice(1, -1).map((p, i) => A.anguloDerechas(v[i], p, v[i + 2]));
    r.acimuts = pares.map(([a, b]) => A.acimut(a, b));
  }
  if (modo === 'area' && v.length > 2) {
    let s = 0;
    for (let i = 0, j = v.length - 1; i < v.length; j = i++) s += (v[j][0] + v[i][0]) * (v[j][1] - v[i][1]);
    const Ar = Math.abs(s) / 2;
    const cx = v.reduce((t, p) => t + p[0], 0) / v.length, cy = v.reduce((t, p) => t + p[1], 0) / v.length;
    const kc = k ? k(cx, cy) : 1;
    Object.assign(r, { area: Ar, areaElipsoide: Ar / (kc * kc), perimetro: L, perimetroElipsoide: Le, interiores: A.angulosInteriores(v) });
  }
  return r;
}

const m = (v) => (isFinite(v) ? fmt(v, 3) + ' m' : '—');
const m2 = (v) => (isFinite(v) ? fmt(v, 3) + ' m²' + (v >= 10000 ? ` (${fmt(v / 10000, 4)} ha)` : '') : '—');

/**
 * Punto bajo el píxel: enganchado (con su coordenada original), sobre una superficie o en el plano (planta):
 * { rel, abs, tipo }, o null (en 3D, fuera de todo). enganche: buscar puntos y vértices a menos de tol píxeles;
 * cota(h): cota relativa que corregir a la de la superficie, o null. La usan Medir y Dibujar.
 */
export function capturarPunto(visor, px, py, { enganche, tol, cota }) {
  const o = visor.origen, abs = (rel, z) => [rel[0] + o[0], rel[1] + o[1], z];
  if (enganche) { const s = visor.enganchar(px, py, tol); if (s) return { rel: s.rel, abs: s.abs || abs(s.rel, s.rel[2] + o[2]), tipo: s.tipo }; }
  const h = visor.rayoTin(px, py);
  if (h) { const z = cota?.(h), rel = z == null ? h.rel : [h.rel[0], h.rel[1], z]; return { rel, abs: abs(rel, rel[2] + o[2]), tipo: 'superficie' }; }
  if (!visor.es3d) { const [x, y] = visor.pantallaAPlanta(px, py), rel = [x, y, NaN]; return { rel, abs: abs(rel, NaN), tipo: 'libre' }; }
  return null;
}

/** ¿Lo capturado es un punto o un vértice, y no un sitio cualquiera? */
export const enganchado = (p) => !!p && p.tipo !== 'libre' && p.tipo !== 'superficie';

export class Medida {
  /** ev: { crs: () => sistema de la vista, cambio: () => {}, unidad: () => 'sex' | 'cen' | 'ambas' } */
  constructor(visor, ev) {
    this.visor = visor; this.ev = ev;
    this.activa = false; this.modo = 'dist'; this.enganche = true;
    // v: vértices en coordenadas del dibujo (para pintar); va: los mismos en absolutas y doble precisión (para calcular)
    this.v = []; this.va = []; this.cursor = null; this.cursorAbs = null; this.marca = null; this.terminada = false;
    // mediciones terminadas: se quedan dibujadas con su etiqueta (como las cotas de AutoCAD) hasta cerrar Medir
    this.hechas = [];
    this.tMover = 0;
  }
  activar(modo) { this.activa = true; this.hechas = []; if (modo) this.modo = modo; this.nueva(); }
  desactivar() { this.activa = false; this.v = []; this.va = []; this.hechas = []; this.cursor = null; this.cursorAbs = null; this.marca = null; this.visor.pintar(); }
  /** Empieza otra medición: la terminada se queda en el dibujo; la que estaba a medias se descarta. */
  nueva() { this.archivar(); this.v = []; this.va = []; this.terminada = false; this.cursor = null; this.cursorAbs = null; this.ev.cambio(); this.visor.pintar(); }
  archivar() { if (this.terminada && this.va.length >= 2) this.hechas.push({ modo: this.modo, va: this.va.map((p) => [...p]) }); }
  ponerModo(modo) { this.nueva(); this.modo = modo; this.ev.cambio(); }
  get unidad() { return this.ev.unidad?.() || 'ambas'; }

  capturar(px, py, libre) { return capturarPunto(this.visor, px, py, { enganche: this.enganche && !libre, tol: this.ev.tol?.() ?? 10, cota: this.ev.cota }); }
  clic(px, py, libre) {
    const p = this.capturar(px, py, libre); if (!p) return;
    if (this.terminada) { this.archivar(); this.v = []; this.va = []; this.terminada = false; }
    this.v.push(p.rel); this.va.push(p.abs);
    if ((this.modo === 'dist' && this.v.length === 2) || (this.modo === 'ang' && this.v.length === 3)) this.terminada = true;
    this.ev.cambio(); this.visor.pintar();
  }
  mover(px, py, libre) {
    const ahora = performance.now(); if (ahora - this.tMover < 30) return; this.tMover = ahora;
    const p = this.capturar(px, py, libre);
    this.cursor = p ? p.rel : null; this.cursorAbs = p ? p.abs : null;
    this.marca = enganchado(p) ? p : null;
    this.visor.pintar();
    if (!this.terminada && this.v.length) this.ev.cambio();
  }
  /** Doble clic: termina la polilínea o el área (el doble clic añade dos veces el mismo punto). */
  doble() {
    const v = this.va;
    while (v.length >= 2 && Math.hypot(v[v.length - 1][0] - v[v.length - 2][0], v[v.length - 1][1] - v[v.length - 2][1]) < 1e-9) { v.pop(); this.v.pop(); }
    if (v.length >= 2 && this.modo !== 'ang') this.terminada = true;
    this.ev.cambio(); this.visor.pintar();
  }
  terminar() { if (this.v.length >= 2 && this.modo !== 'ang') { this.terminada = true; this.ev.cambio(); this.visor.pintar(); } }
  retroceder() { if (this.terminada) this.terminada = false; this.v.pop(); this.va.pop(); this.ev.cambio(); this.visor.pintar(); }

  /** Vértices en coordenadas absolutas de la vista, en doble precisión (con el cursor si la medición sigue abierta). */
  absolutos(conCursor) {
    const l = this.va.map((p) => [...p]);
    if (conCursor && !this.terminada && this.cursorAbs && l.length) l.push([...this.cursorAbs]);
    return l;
  }
  resultado() { return calcular(this.modo, this.absolutos(true), this.ev.crs()); }
  /** Ángulo escrito en la unidad elegida (en «Ambas», una unidad por línea). */
  angulo(rad) { return A.formatear(rad, this.unidad, PRECISION).replace(' · ', '\n'); }

  /** Filas [etiqueta, valor] para el panel. */
  filas() {
    const crs = this.ev.crs();
    if (crs.fam === 'geo') return [['', 'La vista está en geográficas: elige un sistema proyectado para medir.']];
    const r = this.resultado(), el = r.conElipsoide, F = (a) => this.angulo(a), norte = el ? ' (norte de cuadrícula)' : '';
    if (this.modo === 'ang') return this.filasAngulo(r, F, norte);
    if (r.n < 2) return [['', this.modo === 'dist' ? 'Haz clic en el primer punto.' : 'Haz clic en los vértices; doble clic o Intro para terminar.']];
    if (this.modo === 'dist' || (this.modo === 'lin' && r.n === 2)) {
      const f = [[el ? 'Distancia en cuadrícula' : 'Distancia horizontal', m(r.horizontal)]];
      if (el) f.push(['Distancia sobre el elipsoide', m(r.elipsoide)], ['Factor de escala', fmt(r.k, 8)]);
      f.push(['Desnivel', m(r.desnivel)], ['Distancia geométrica (3D)', m(r.geometrica)], ['Pendiente', isFinite(r.pendiente) ? fmt(r.pendiente, 2) + ' %' : '—'],
        ['Acimut' + norte, F(r.acimutRad)]);
      if (isFinite(r.cenital)) f.push(['Ángulo cenital', F(r.cenital)]);
      return f;
    }
    if (this.modo === 'lin') {
      const f = [['Tramos', String(r.tramos)], [el ? 'Longitud en cuadrícula' : 'Longitud', m(r.longitud)]];
      if (el) f.push(['Longitud sobre el elipsoide', m(r.longitudElipsoide)]);
      f.push(['Longitud 3D', m(r.longitud3d)]);
      r.acimuts.forEach((a, i) => f.push([`Acimut V${i + 1} → V${i + 2}` + (i ? '' : norte), F(a)]));
      r.angulos.forEach((a, i) => f.push([`Ángulo a derechas en V${i + 2}`, F(a)]));
      return f;
    }
    if (r.n < 3) return [['', 'Hace falta un tercer vértice.']];
    const f = [[el ? 'Área en cuadrícula' : 'Área', m2(r.area)]];
    if (el) f.push(['Área sobre el elipsoide', m2(r.areaElipsoide)]);
    f.push([el ? 'Perímetro en cuadrícula' : 'Perímetro', m(r.perimetro)]);
    if (el) f.push(['Perímetro sobre el elipsoide', m(r.perimetroElipsoide)]);
    const ai = r.interiores;
    if (ai) {
      ai.angulos.forEach((a, i) => f.push([`Ángulo interior en V${i + 1}`, F(a)]));
      const u = this.unidad, err = u === 'ambas' ? A.enSegundos(ai.error) + '\n' + A.enSegundos(ai.error, 'cen') : A.enSegundos(ai.error, u);
      f.push(['Suma de ángulos interiores', F(ai.suma)], [`Suma teórica (n − 2) · ${u === 'cen' ? '200 g' : '180°'}`, F(ai.teorica)],
        ['Diferencia (comprobación de cálculo)', err]);
    }
    return f;
  }
  filasAngulo(r, F, norte) {
    const n = this.va.length;
    if (!isFinite(r.hz)) return [['', ['Haz clic en el punto de atrás.', 'Haz clic en la estación (vértice del ángulo).', 'Haz clic en el punto de adelante.'][Math.min(n, 2)]]];
    const f = [['Ángulo', F(r.angulo)], ['Conjugado (360° − ángulo)', F(r.conjugado)], ['A derechas (de atrás a adelante)', F(r.hz)],
      [Math.abs(r.deflexion) < 1e-15 ? 'Deflexión' : r.deflexion > 0 ? 'Deflexión a la derecha' : 'Deflexión a la izquierda', F(Math.abs(r.deflexion))],
      ['Acimut a atrás' + norte, F(r.acimutAtras)], ['Acimut a adelante' + norte, F(r.acimutAdelante)],
      ['Distancia a atrás', m(r.dAtras)], ['Distancia a adelante', m(r.dAdelante)]];
    if (isFinite(r.cenitalAtras)) f.push(['Cenital a atrás', F(r.cenitalAtras)]);
    if (isFinite(r.cenitalAdelante)) f.push(['Cenital a adelante', F(r.cenitalAdelante)]);
    return f;
  }

  /** Texto de la etiqueta de una medición: Línea D; Polilínea D (último tramo) y P; Área D, P y A; Ángulo, el ángulo. */
  etiqueta(modo, va) {
    const n = va.length;
    if (modo === 'ang') return n === 3 ? A.formatear(calcular('ang', va, { fam: 'local' }).angulo, this.unidad, PRECISION).split(' · ') : [];
    if (n < 2) return [];
    const a = va[n - 2], b = va[n - 1], D = 'D: ' + m(Math.hypot(b[0] - a[0], b[1] - a[1]));
    if (modo === 'dist') return [D];
    const r = calcular('area', va, { fam: 'local' }); // longitud: suma de tramos, cerrando el polígono si es un área de 3 o más
    let L = 0;
    for (let i = 1; i < n; i++) L += Math.hypot(va[i][0] - va[i - 1][0], va[i][1] - va[i - 1][1]);
    const t = [D, 'P: ' + m(modo === 'area' && n > 2 ? r.perimetro : L)];
    if (modo === 'area' && n > 2) t.push('A: ' + m2(r.area));
    return t;
  }

  /** Dibujo en la capa 2D del visor: las mediciones hechas y la que está en curso. */
  dibujar(ctx) {
    if (!this.activa) return;
    const o = this.visor.origen, rel = (p) => [p[0] - o[0], p[1] - o[1], isFinite(p[2]) ? p[2] - o[2] : NaN];
    ctx.save();
    for (const h of this.hechas) this.dibujarUna(ctx, h.modo, h.va.map(rel), h.va, true, h.va.length);
    const pts = [...this.v], abs = [...this.va];
    if (!this.terminada && this.cursor && pts.length) { pts.push(this.cursor); abs.push(this.cursorAbs); }
    this.dibujarUna(ctx, this.modo, pts, abs, this.terminada, this.v.length);
    if (this.marca && !this.terminada) {
      const P = this.visor.matrizPantalla(), m3 = this.marca.rel, q = P(m3[0], m3[1], isFinite(m3[2]) ? m3[2] : 0);
      if (q) { ctx.strokeStyle = '#d6007a'; ctx.lineWidth = 2; ctx.strokeRect(q[0] - 7, q[1] - 7, 14, 14); }
    }
    ctx.restore();
  }
  /** Una medición: pts en coordenadas del dibujo, abs las mismas en absolutas; fijos = vértices ya marcados. */
  dibujarUna(ctx, modo, pts, abs, terminada, fijos) {
    const P = this.visor.matrizPantalla(), z = (p) => (isFinite(p[2]) ? p[2] : 0);
    const s = pts.map((p) => P(p[0], p[1], z(p)));
    if (s.some((p) => !p) || s.length < 1) return;
    if (s.length >= 2) {
      ctx.beginPath(); s.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      if (modo === 'area' && s.length > 2) { ctx.closePath(); ctx.fillStyle = 'rgba(255,106,0,0.15)'; ctx.fill(); }
      ctx.strokeStyle = '#ff6a00'; ctx.lineWidth = 2; ctx.setLineDash(terminada ? [] : [6, 4]); ctx.stroke(); ctx.setLineDash([]);
    }
    // ángulo: sector en la estación, por el lado del ángulo menor
    if (modo === 'ang' && s.length === 3) {
      const [a, e, c] = s, ra = Math.atan2(a[1] - e[1], a[0] - e[0]), rc = Math.atan2(c[1] - e[1], c[0] - e[0]);
      const barrido = A.normalizar(rc - ra), rad = Math.max(12, Math.min(40, Math.hypot(a[0] - e[0], a[1] - e[1]) / 2, Math.hypot(c[0] - e[0], c[1] - e[1]) / 2));
      ctx.beginPath(); ctx.moveTo(e[0], e[1]); ctx.arc(e[0], e[1], rad, ra, rc, barrido > Math.PI); ctx.closePath();
      ctx.fillStyle = 'rgba(255,106,0,0.25)'; ctx.fill(); ctx.strokeStyle = '#ff6a00'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#ff6a00'; ctx.lineWidth = 2;
    for (const p of s.slice(0, fijos)) { ctx.beginPath(); ctx.arc(p[0], p[1], 4, 0, 7); ctx.fill(); ctx.stroke(); }
    // etiqueta: en la estación para el ángulo; junto al último punto (o el cursor) para lo demás
    const t = this.etiqueta(modo, abs);
    if (!t.length) return;
    const q = modo === 'ang' ? s[1] : s[s.length - 1];
    ctx.font = '12px system-ui, sans-serif';
    const w = Math.max(...t.map((x) => ctx.measureText(x).width));
    ctx.fillStyle = 'rgba(27,33,41,0.85)'; ctx.fillRect(q[0] + 12, q[1] + 8, w + 10, 16 * t.length + 4);
    ctx.fillStyle = '#fff'; t.forEach((x, i) => ctx.fillText(x, q[0] + 17, q[1] + 22 + 16 * i));
  }
}
