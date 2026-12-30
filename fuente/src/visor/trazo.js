// Trazar sobre el dibujo: puntos, líneas, polilíneas 3D, arcos, círculos y perpendiculares desde una línea, con enganche. Se entra
// en «Seleccionar»; cada herramienta hace una sola cosa y se vuelve a él. Aquí están los clics, lo que se va marcando y su dibujo provisional;
// lo que se crea se entrega por eventos (ver app/dibujo.js). Seleccionar y modificar están en visor/modificar.js.
// Todas las coordenadas son absolutas, en el sistema de la vista y en doble precisión.
import { arcoPor3, circulo as circuloDe, longitudArco, pieEnArco, pieEnArcoADistancia, verticesArco } from '../nucleo/arcos.js';
import { alturaSobre, extremoPerpendicular, longitudPlanta, pieADistancia, pieEnLinea } from '../nucleo/dibujo.js';
import { fmt } from '../nucleo/texto.js';
import { capturarPunto } from './medir.js';
import { Modificar, MODOS_MODIFICAR } from './modificar.js';

export const MODOS_DIBUJAR = { punto: 'Punto', linea: 'Línea', poli: 'Polilínea', arco: 'Arco', circ: 'Círculo' };
export const MODOS = { sel: 'Seleccionar', ...MODOS_DIBUJAR, ...MODOS_MODIFICAR };
// El segundo clic de un doble clic no marca otro punto. 900 ms es lo más que admite Windows entre los dos; en una
// perpendicular y en los vértices se puede pulsar dos veces en el mismo sitio (la línea y el arranque o el vértice)
const DOBLE = { px: 5, ms: 900, sel: 0, perp: 400, vert: 400 };
const COLOR = '#0b7a3e';
/** Medidas de lo que se está trazando ({ d, z, r }, ver tramoFinal) como texto. */
export const textoTramo = ({ d, z, r }, sep = '  ') => (r ? `R: ${fmt(r, 3)}` : `D: ${fmt(d, 3)}`) + (isFinite(z) ? `${sep}Z: ${fmt(z, 3)}` : '');
const enganchado = (p) => !!p && p.tipo !== 'libre' && p.tipo !== 'superficie';
const mismo = (a, b) => a.every((v, i) => v === b[i] || (Number.isNaN(v) && Number.isNaN(b[i])));

export class Trazo {
  /**
   * ev: { punto([x, y, z]) → false si no lo crea, linea(vértices, cerrada), arco([p, q, s]) y circulo(centro, radio) → false
   *       si no se puede, lineaEn(px, py) → { xyz, cerrada, x, y } | null,
   *       cotaEscrita() → número o NaN, largoEscrito() → número o NaN, cota(h), tol(), aviso(texto), cambio(),
   *       modificar: los de Modificar }
   */
  constructor(visor, ev) {
    this.visor = visor; this.ev = ev;
    this.activo = false; this.modo = 'sel'; this.enganche = true;
    this.v = [];          // vértices ya marcados de la línea en curso
    this.base = null;     // perpendicular: línea seleccionada { xyz, cerrada, tramo, desdeFinal, arco (si lo es, en la vista) }
    this.pie = null;      // perpendicular: arranque marcado sobre ella
    this.lado = 1;        // perpendicular: lado del cursor (1, izquierda de la línea)
    this.cursor = null; this.marca = null; this.tMover = 0; this.ultimoClic = null;
    this.turno = 0;       // cambia con cada cosa que hace el usuario: lo que acaba más tarde sabe si sigue en lo mismo
    this.mod = new Modificar(this, ev.modificar);
  }
  activar() { this.activo = true; this.modo = 'sel'; this.limpiar(); }
  desactivar() { this.turno++; this.limpiar(); this.activo = false; }
  /** Suelta todo. Sin nada seleccionado, una herramienta de modificar no tiene con qué seguir. */
  limpiar() { if (this.modo in MODOS_MODIFICAR) this.modo = 'sel'; this.v = []; this.base = null; this.pie = null; this.cursor = null; this.marca = null; this.ultimoClic = null; this.mod.limpiar(); this.visor.quitarResalte(); this.refrescar(); }
  /** Activa una herramienta. Las de dibujar sueltan lo seleccionado; las de modificar trabajan con ello. */
  ponerModo(m) {
    this.turno++;
    if (m in MODOS_MODIFICAR) { this.v = []; this.base = this.pie = this.cursor = this.marca = this.ultimoClic = null; this.mod.empezar(m); if (this.modo === 'perp') this.empezarPerpendicular(); return; }
    this.modo = m; this.limpiar();
  }
  /** Vuelve a «Seleccionar» al acabar un dibujo. El segundo clic de un doble clic sigue sin contar. */
  acabar() { const u = this.ultimoClic; this.ponerModo('sel'); this.ultimoClic = u; }
  refrescar() { this.ev.cambio(); this.visor.pintar(); }
  get enCurso() { return this.v.length > 0 || !!this.base || !!this.mod.sel; }
  /** ¿Seleccionando o modificando, en vez de dibujar? */
  get modificando() { return !(this.modo in MODOS_DIBUJAR); }

  capturar(px, py, libre) { return capturarPunto(this.visor, px, py, { enganche: this.enganche && !libre, tol: this.ev.tol(), cota: this.ev.cota }); }
  /** Coordenadas de lo capturado; si no tiene cota, la escrita o la del vértice anterior. */
  conCota([x, y, z]) {
    if (isFinite(z)) return [x, y, z];
    const e = this.ev.cotaEscrita();
    return [x, y, isFinite(e) ? e : this.v.length ? this.v[this.v.length - 1][2] : NaN];
  }

  clic(px, py, libre) {
    this.turno++;
    const u = this.ultimoClic, t = performance.now();
    if (u && t - u.t < u.ms && Math.hypot(px - u.px, py - u.py) < DOBLE.px) return;
    this.ultimoClic = { t, px, py, ms: DOBLE[this.modo] ?? DOBLE.ms }; // el plazo es el de la herramienta del primer clic
    if (this.modo === 'perp') { this.clicPerpendicular(px, py, libre); return; }
    if (this.modificando) { this.mod.clic(px, py, libre); return; }
    const p = this.capturar(px, py, libre), L = this.modo === 'circ' && this.v.length ? this.ev.largoEscrito() : NaN;
    if (isFinite(L)) this.crearCirculo(L); else if (p) this.marcar(this.conCota(p.abs)); else this.sinSitio();
  }
  sinSitio() { this.ev.aviso('En 3D solo se puede marcar enganchando a un punto o a un vértice, o sobre una superficie. Para marcar en cualquier sitio, pasa a planta.'); }
  /** Punto nuevo o vértice siguiente, venga de un clic o de coordenadas escritas; false si no se ha podido crear. */
  marcar(p) {
    if (this.modo === 'punto') { const hecho = this.ev.punto(p); if (hecho) this.acabar(); return hecho; }
    if (this.v.length && mismo(p, this.v[this.v.length - 1])) return true;
    if (this.modo === 'circ' && this.v.length) return this.crearCirculo(Math.hypot(p[0] - this.v[0][0], p[1] - this.v[0][1]));
    if (this.modo === 'arco' && this.v.length === 2) { if (this.ev.arco([...this.v, p]) === false) return false; this.acabar(); return true; }
    this.v.push(p);
    if (this.modo === 'linea' && this.v.length === 2) this.terminar(); else this.refrescar();
    return true;
  }
  crearCirculo(r) {
    if (!(r > 1e-6)) { this.ev.aviso('El círculo saldría con radio 0.'); return false; }
    this.ev.circulo(this.v[0], r);
    this.acabar(); return true;
  }
  /** Termina la línea en curso (cerrada: une el último vértice con el primero). */
  terminar(cerrada = false) {
    if (this.modo === 'arco' || this.modo === 'circ' || this.v.length < (cerrada ? 3 : 2)) return;
    const v = this.v; this.v = []; this.cursor = null;
    this.ev.linea(v, cerrada);
    this.acabar();
  }
  /** Quita el último vértice o el arranque marcados, o suelta lo elegido; false si no hay nada. */
  retroceder() {
    this.turno++;
    if (this.pie) this.pie = null;
    else if (this.modificando) return this.mod.retroceder();
    else if (this.v.length) this.v.pop();
    else return false;
    this.refrescar();
    return true;
  }

  // ---------- perpendicular desde una línea ----------
  clicPerpendicular(px, py, libre) {
    if (!this.pie) { const p = this.pieBajo(px, py, libre); if (p) this.arrancar(p); else this.sinSitio(); return; }
    const p = this.capturar(px, py, libre); if (!p) { this.sinSitio(); return; }
    const h = alturaSobre(this.pie, p.abs[0], p.abs[1]), L = this.ev.largoEscrito();
    this.lado = h < 0 ? -1 : 1;
    this.crearPerpendicular(isFinite(L) ? L : Math.abs(h));
  }
  /** La saca de la línea seleccionada (mod.sel). */
  empezarPerpendicular() {
    const { el, x, y } = this.mod.sel, { xyz, cerrada } = el;
    this.base = { xyz, cerrada, tramo: -1, desdeFinal: false, arco: null };
    if (el.centro) {
      const [cx, cy] = el.centro, dx = xyz[0] - cx, dy = xyz[1] - cy, a0 = Math.atan2(dy, dx);
      this.base.arco = { cx, cy, r: Math.hypot(dx, dy), a0, a1: a0 + el.arco.a1 - el.arco.a0 };
    }
    const p = this.pieEnBase(x ?? xyz[0], y ?? xyz[1]);
    if (!p) { this.ev.aviso('Esa línea es vertical: en planta no tiene perpendicular.'); this.mod.volver(); return; }
    // la distancia se cuenta desde el extremo más cercano a donde se pulsó al seleccionarla
    this.base.tramo = p.tramo; this.base.desdeFinal = !cerrada && p.s > this.largoBase / 2;
    this.refrescar();
  }
  // en un arco, el pie, la distancia y la perpendicular son los del arco, no los de sus tramos
  get largoBase() { const { arco, xyz, cerrada } = this.base; return arco ? longitudArco(arco) : longitudPlanta(xyz, cerrada); }
  pieEnBase(x, y) { const { arco, xyz, cerrada, tramo } = this.base; return arco ? pieEnArco(arco, xyz[2], cerrada, x, y) : pieEnLinea(xyz, cerrada, x, y, tramo); }
  /** Vuelve a resaltar lo seleccionado tras redibujar, que quita el resalte. */
  resaltarSel() { if (this.mod.sel) this.mod.resaltar(); }
  /** Punto de la línea elegida que corresponde al cursor: el pie del punto enganchado o el sitio de la línea que se señala. */
  pieBajo(px, py, libre) {
    const en = ([x, y]) => this.pieEnBase(x, y);
    const p = this.capturar(px, py, libre);
    if (enganchado(p)) return en(p.abs);
    const l = this.visor.es3d && this.ev.lineaEn(px, py); // en 3D lo que hay detrás de la línea no vale
    return l ? en([l.x, l.y]) : p && !this.visor.es3d ? en(p.abs) : null;
  }
  arrancar(p) { this.pie = p; this.cursor = null; this.refrescar(); }
  /** Arranque a una distancia del extremo marcado; false si se sale de la línea. */
  arrancarA(dist) {
    const { arco, xyz, cerrada, desdeFinal } = this.base, p = arco ? pieEnArcoADistancia(arco, xyz[2], dist, desdeFinal) : pieADistancia(xyz, cerrada, dist, desdeFinal);
    if (p) this.arrancar(p);
    return !!p;
  }
  /** Cambia el extremo desde el que se mide o, ya marcado el arranque, el lado al que sale. */
  cambiarSentido() { if (this.pie) this.lado = -this.lado; else if (this.base) this.base.desdeFinal = !this.base.desdeFinal; this.refrescar(); }
  crearPerpendicular(largo) {
    if (!(largo > 1e-6)) { this.ev.aviso('La perpendicular saldría con longitud 0.'); return; }
    const v = this.perpendicular(largo * this.lado), sel = this.mod.origen;
    this.ev.linea(v, false);
    this.mod.volver(sel); // la línea sigue seleccionada; el dibujo solo ha crecido por el final, así que está en su sitio
  }
  perpendicular(largo) {
    const p = this.pie, z = this.ev.cotaEscrita();
    return [[p.x, p.y, p.z], [...extremoPerpendicular(p, largo), isFinite(z) ? z : p.z]];
  }

  // ---------- cursor y dibujo provisional ----------
  mover(px, py, libre) {
    const ahora = performance.now(); if (ahora - this.tMover < 30) return; this.tMover = ahora;
    if (this.modificando && this.modo !== 'perp') { this.mod.mover(px, py, libre); this.visor.pintar(); return; }
    const p = this.capturar(px, py, libre);
    this.marca = enganchado(p) ? p.abs : null;
    if (this.modo !== 'perp') this.cursor = p && this.conCota(p.abs);
    else if (this.pie) { this.cursor = p && p.abs; if (p) this.lado = alturaSobre(this.pie, p.abs[0], p.abs[1]) < 0 ? -1 : 1; }
    else this.cursor = this.base && this.pieBajo(px, py, libre);
    if (this.enCurso) this.ev.cambio();
    this.visor.pintar();
  }
  /** Arco o círculo que saldría con el cursor donde está, o null. */
  curva() {
    const { v, cursor: c } = this;
    if (this.modo === 'arco') return v.length === 2 && c ? arcoPor3(...v, c) : null;
    if (this.modo !== 'circ' || !v.length) return null;
    const L = this.ev.largoEscrito(), r = isFinite(L) ? L : c ? Math.hypot(c[0] - v[0][0], c[1] - v[0][1]) : 0;
    return r > 0 ? circuloDe(v[0][0], v[0][1], r) : null;
  }
  /** Línea que se ve a medias: los vértices marcados y el cursor, o la perpendicular. */
  provisional() {
    if (this.modo !== 'perp') {
      const v = this.cursor && this.v.length ? [...this.v, this.cursor] : this.v, c = this.curva();
      if (!c) return v;
      const x = verticesArco(c, v[0][2]), o = []; for (let i = 0; i < x.length; i += 3) o.push([x[i], x[i + 1], x[i + 2]]);
      return o;
    }
    if (!this.pie) return [];
    const L = this.ev.largoEscrito(), h = isFinite(L) ? L * this.lado : this.cursor ? alturaSobre(this.pie, this.cursor[0], this.cursor[1]) : 0;
    return this.perpendicular(h);
  }
  /** Longitud en planta del último tramo provisional (o radio, r, de la curva) y cota de su final. */
  tramoFinal() {
    const c = this.curva(); if (c) return { r: c.r, z: this.v[0][2] };
    const v = this.provisional(), n = v.length;
    return n < 2 ? null : { d: Math.hypot(v[n - 1][0] - v[n - 2][0], v[n - 1][1] - v[n - 2][1]), z: v[n - 1][2] };
  }
  dibujar(ctx) {
    if (!this.activo) return;
    const o = this.visor.origen, P = this.visor.matrizPantalla(), pant = (p) => P(p[0] - o[0], p[1] - o[1], isFinite(p[2]) ? p[2] - o[2] : 0);
    const circulo = (s, r) => { ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, 7); ctx.fill(); ctx.stroke(); };
    const etiqueta = (q, txt) => {
      ctx.font = '12px system-ui, sans-serif';
      const w = ctx.measureText(txt).width + 10, x = q[0] + 12 + w > this.visor.ancho ? q[0] - 12 - w : q[0] + 12; // que no se salga por la derecha
      ctx.fillStyle = 'rgba(27,33,41,0.85)'; ctx.fillRect(x, q[1] + 8, w, 20);
      ctx.fillStyle = '#fff'; ctx.fillText(txt, x + 5, q[1] + 22);
    };
    ctx.save();
    ctx.strokeStyle = COLOR; ctx.fillStyle = '#fff'; ctx.lineWidth = 2;
    this.mod.dibujar(ctx, { pant, circulo, etiqueta });
    const v = this.provisional(), s = v.map(pant);
    if (s.length && s.every(Boolean)) {
      ctx.setLineDash([6, 4]); ctx.beginPath(); s.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke(); ctx.setLineDash([]);
      for (const p of this.pie ? s.slice(0, 1) : this.v.map(pant)) if (p) circulo(p, 4);
      const t = this.tramoFinal();
      if (t) etiqueta((this.cursor && !this.pie && pant(this.cursor)) || s[s.length - 1], textoTramo(t));
    }
    if (this.base && !this.pie) {
      // extremo desde el que se mide y arranque que se marcaría
      const { xyz, desdeFinal } = this.base, i = desdeFinal ? xyz.length - 3 : 0, e = pant([xyz[i], xyz[i + 1], xyz[i + 2]]);
      ctx.fillStyle = COLOR; if (e) { circulo(e, 4); ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillText('0', e[0] + 8, e[1] - 6); }
      const c = this.cursor && pant([this.cursor.x, this.cursor.y, this.cursor.z]);
      ctx.fillStyle = '#fff'; if (c) circulo(c, 5);
    }
    const m = this.marca && pant(this.marca);
    if (m) { ctx.strokeStyle = '#d6007a'; ctx.strokeRect(m[0] - 7, m[1] - 7, 14, 14); }
    ctx.restore();
  }
}
