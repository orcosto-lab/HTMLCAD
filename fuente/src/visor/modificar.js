// Seleccionar un punto o una línea del dibujo y modificarlos: mover, vértices, datos, unir, partir, cerrar y borrar, y sacar
// de una línea una perpendicular (que está en trazo.js). Primero
// se selecciona; la herramienta trabaja con lo seleccionado y, al acabar, se vuelve a «Seleccionar» con ello aún elegido.
// Aquí están los clics, el arrastre y el dibujo provisional; los cambios los hace app/modificar.js. Va dentro de Trazo
// (visor/trazo.js), que le da el enganche. Coordenadas absolutas, en el sistema de la vista y en doble precisión.
import { longitudPlanta, pieEnLinea } from '../nucleo/dibujo.js';
import { fmt } from '../nucleo/texto.js';
import { enganchado } from './medir.js';

export const MODOS_MODIFICAR = { mover: 'Mover', vert: 'Vértices', datos: 'Datos', perp: 'Perpendicular', unir: 'Unir', partir: 'Partir', cerrar: 'Cerrar', borrar: 'Borrar' };
const LINEA = ['linea'], TODO = ['punto', 'linea'], DE_LINEA = new Set(['vert', 'perp', 'unir', 'partir', 'cerrar']);
export const COLOR = '#0b7a3e';
/** Medidas de lo que se está trazando o moviendo ({ d, z, r }: distancia o radio, y cota) como texto. */
export const textoTramo = ({ d, z, r }, sep = '  ') => (r ? `R: ${fmt(r, 3)}` : `D: ${fmt(d, 3)}`) + (isFinite(z) ? `${sep}Z: ${fmt(z, 3)}` : '');
const mismaRef = (a, b) => a.ent === b.ent && a.ci === b.ci && a.i === b.i && a.tipo === b.tipo;

export class Modificar {
  /**
   * trazo: el Trazo que la contiene. ev: { elegir(px, py, tipos, aviso) → { ref, el, x, y, z, suelta, soloPerp: no se modifica, solo se le sacan perpendiculares } | null (aviso: 'siempre',
   *   'algo' (solo si hay algo que no se puede elegir) o 'nunca'),
   *   propios(ref) → vértices [x, y, …] del dibujo del punto, para no engancharlo a ellos,
   *   cota() → cota escrita distinta de la que tenía, o undefined; cotaValida() → false, y avisa, si no es un número,
   *   mover(sel, destino), vertice(sel, k, p, nuevo), unir(sel, otra), partir(sel, { k: vértice | tramo, p: su pie; sitio: el punto señalado }), cerrar(sel), borrar(sel),
   *   aviso(texto) }. sel = { ref, el (elemento en coordenadas de la vista), suelta: { ref, el } (lo señalado dentro de un
   *   bloque, si se ha elegido el bloque), bloque (con una herramienta que cambia lo señalado, la selección del bloque), base y propios (mover: por dónde se coge), k (vértice cogido) }
   */
  constructor(trazo, ev) { this.trazo = trazo; this.ev = ev; this.sel = null; this.cursor = null; this.arrastre = false; }
  get visor() { return this.trazo.visor; }
  get modo() { return this.trazo.modo; }
  /** Punto de partida de lo que se está moviendo, o null. */
  get cogido() { const s = this.sel; return s?.base || (s?.k != null ? this.vertice(s.k) : null); }
  vertice(k) { const x = this.sel.el.xyz; return [x[k * 3], x[k * 3 + 1], x[k * 3 + 2]]; }
  limpiar() { this.sel = null; this.cursor = null; this.arrastre = false; }
  /** Elige (o suelta, con null) un elemento y lo resalta. */
  poner(sel) { this.sel = sel; this.cursor = null; this.trazo.marca = null; this.resaltar(); this.trazo.refrescar(); }
  resaltar() {
    if (!this.sel) { this.visor.quitarResalte(); return; }
    const { el, suelta } = this.sel, o = this.visor.origen;
    if (el.t === 'p') {
      const p = [el.x - o[0], el.y - o[1], isFinite(el.z) ? el.z - o[2] : 0];
      // de un bloque, también la línea señalada: es la que cambian las herramientas de líneas
      if (suelta?.el.t === 'l') this.visor.resaltarLinea(suelta.el.xyz, suelta.el.cerrada, p); else this.visor.resaltar(p, null);
    } else this.visor.resaltarLinea(el.xyz, el.cerrada);
  }

  // ---------- herramientas ----------
  /** Lo seleccionado, sin nada cogido; si se está cambiando algo de un bloque, el bloque. */
  get origen() { const s = this.sel; return s && (s.bloque || { ref: s.ref, el: s.el, suelta: s.suelta, x: s.x, y: s.y, soloPerp: s.soloPerp }); }
  /** Con qué trabajaría una herramienta: lo seleccionado o, si es un bloque y no vale para ella, lo señalado dentro de él; o null. */
  objeto(m) {
    const s = this.origen; if (!s) return null;
    const u = s.suelta && { ...s.suelta, bloque: s }, x = DE_LINEA.has(m) ? (s.el.t === 'l' ? s : u?.el.t === 'l' ? u : null) : m === 'datos' && u?.el.t === 'p' ? u : s;
    if (s.soloPerp) return m === 'perp' ? s : null;
    // un arco no tiene vértices que mover ni se cierra; al partirlo o unirlo pasa a ser una polilínea
    return (m === 'unir' && x?.el.cerrada) || (x?.el.arco && (m === 'vert' || m === 'cerrar')) ? null : x;
  }
  /** Empieza una herramienta con lo seleccionado; cerrar y borrar se hacen ya. */
  empezar(m) {
    const s = this.objeto(m); if (!s) { this.volver(); return; }
    this.arrastre = false; this.trazo.modo = m === 'cerrar' || m === 'borrar' ? 'sel' : m;
    // un punto se coge por su sitio; una línea, por donde se señale después
    this.poner(m === 'mover' && s.el.t === 'p' ? { ...s, propios: this.ev.propios(s.ref), base: [s.el.x, s.el.y, s.el.z] } : s);
    if (m === 'cerrar') this.ev.cerrar(s); else if (m === 'borrar') this.ev.borrar(s);
  }
  /** Vuelve a «Seleccionar», con sel o, si no se da, con lo que hubiera seleccionado. */
  volver(sel = this.origen) { this.arrastre = false; this.trazo.base = this.trazo.pie = null; this.trazo.modo = 'sel'; this.poner(sel); }
  /** Suelta lo cogido y sigue con la herramienta. */
  soltarCogido() { this.arrastre = false; this.poner(this.sel.el.t === 'p' ? this.sel : { ...this.sel, base: null, k: null }); }
  /** Esc y Retroceso, paso a paso: suelta lo cogido, deja la herramienta y suelta lo seleccionado; false si no hay nada. */
  retroceder() {
    this.trazo.ultimoClic = null; // un toque en el mismo sitio ya no es un doble clic
    if (this.modo !== 'sel') { if (this.cogido && this.sel.el.t === 'l') this.soltarCogido(); else this.volver(); return true; }
    if (!this.sel) return false;
    this.poner(null);
    return true;
  }

  // ---------- sitios de la línea seleccionada ----------
  /** Vértice a menos de la tolerancia del píxel, o -1. */
  verticeEn(px, py) {
    const P = this.visor.pantallaAbs(), x = this.sel.el.xyz;
    let k = -1, dmin = this.trazo.ev.tol();
    for (let i = 0; i < x.length / 3; i++) {
      const s = P([x[i * 3], x[i * 3 + 1], x[i * 3 + 2]]), d = s ? Math.hypot(s[0] - px, s[1] - py) : Infinity;
      if (d < dmin) { dmin = d; k = i; }
    }
    return k;
  }
  /** Sitio { x, y, z } de la línea que se señala, aunque haya otra encima, o null si se señala fuera de ella. */
  sitioEn(px, py) {
    const e = this.ev.elegir(px, py, LINEA, 'nunca');
    if (e && mismaRef(e.ref, this.sel.ref)) return e;
    if (this.visor.es3d) return null;
    const p = this.pieDe(this.trazo.capturar(px, py, true)?.abs);
    return p && this.cerca([p.x, p.y, p.z], px, py) ? p : null;
  }
  pieDe(p) { const { xyz, cerrada } = this.sel.el; return p ? pieEnLinea(xyz, cerrada, p[0], p[1]) : null; }
  /** ¿Está el punto p (o null) a menos de la tolerancia del píxel? */
  cerca(p, px, py) { const s = p && this.visor.pantallaAbs()(p); return !!s && Math.hypot(s[0] - px, s[1] - py) < this.trazo.ev.tol(); }
  fuera() { this.ev.aviso('Ahí no está la línea seleccionada, que es la resaltada.'); }

  // ---------- clics ----------
  clic(px, py, libre) {
    const m = this.modo;
    // si se señala algo que no se puede elegir se dice, salvo que se esté soltando lo que había
    if (m === 'sel') this.poner(this.ev.elegir(px, py, TODO, this.sel ? 'nunca' : 'algo'));
    else if (this.cogido && !libre && this.repetido(px, py)) return;
    else if (this.cogido) { const d = this.destino(px, py, libre); if (d) this.soltarEn(d); else this.trazo.sinSitio(); }
    else if (m === 'mover') this.coger(px, py, libre);
    else if (m === 'vert') this.clicVertice(px, py);
    else if (m === 'partir') this.partir(px, py, libre);
    else if (m === 'unir') { const e = this.ev.elegir(px, py, LINEA, 'siempre'); if (e) this.ev.unir(this.sel, e); }
  }
  /** ¿Se señala el sitio en que ya está lo cogido? */
  junto(px, py) { return this.cerca(this.cogido, px, py); }
  /** ¿Se vuelve a pulsar lo cogido, sin engancharse a otra cosa? No es un destino: lo movería lo que se desvíe el dedo. */
  repetido(px, py) { const p = this.junto(px, py) && this.trazo.capturar(px, py, false); return !!p && (!enganchado(p) || this.propio(p.abs)); }
  /** Centro [x, y, z] del arco o círculo seleccionado, o null. */
  centro() { const { el } = this.sel; return el.centro ? [...el.centro, el.xyz[2]] : null; }
  /** Coge la línea seleccionada por el vértice o el sitio que se señala; fuera de ella, también vale como punto base. */
  coger(px, py, libre) {
    const cen = this.centro();
    if (this.cerca(cen, px, py)) { this.poner({ ...this.sel, base: cen }); return; }
    const k = this.verticeEn(px, py), e = k < 0 && this.sitioEn(px, py), c = k < 0 && !e && this.trazo.capturar(px, py, libre);
    if (k < 0 && !e && !c) { this.trazo.sinSitio(); return; }
    this.poner({ ...this.sel, base: k >= 0 ? this.vertice(k) : e ? [e.x, e.y, e.z] : [c.abs[0], c.abs[1], this.pieDe(c.abs)?.z ?? this.sel.el.xyz[2]] });
  }
  /** Un vértice lo coge; un sitio entre dos pone uno nuevo, ya cogido. */
  clicVertice(px, py) {
    const k = this.verticeEn(px, py);
    if (k >= 0) { this.poner({ ...this.sel, k }); return; }
    const e = this.sitioEn(px, py); if (!e) { this.fuera(); return; }
    const p = this.pieDe([e.x, e.y]);
    if (p) this.ev.vertice(this.sel, p.tramo + 1, [p.x, p.y, p.z], true); else this.ev.aviso('Esa línea es vertical: en planta no se puede marcar un vértice nuevo.');
  }
  partir(px, py, libre) {
    const s = this.sel, { xyz, cerrada } = s.el, k = this.verticeEn(px, py);
    if (k >= 0) { this.ev.partir(s, { k, sitio: this.vertice(k) }); return; }
    const e = this.sitioEn(px, py); if (!e) { this.fuera(); return; }
    // enganchado a algo (p. ej., un punto junto a la línea), por su pie
    const c = this.trazo.capturar(px, py, libre), sitio = enganchado(c) ? c.abs : [e.x, e.y, e.z], p = this.pieDe(sitio);
    if (!p) { this.ev.aviso('Esa línea es vertical: solo se puede partir por un vértice.'); return; }
    const L = longitudPlanta(xyz, cerrada);
    if (!cerrada && (p.s < 1e-6 || L - p.s < 1e-6)) { this.ev.aviso('Ahí la línea ya acaba: marca un sitio entre sus extremos.'); return; }
    // el pie puede caer justo en un vértice (por fuera de una esquina)
    const n = xyz.length / 3, v = [p.tramo, (p.tramo + 1) % n].find((i) => Math.hypot(xyz[i * 3] - p.x, xyz[i * 3 + 1] - p.y) < 1e-6);
    this.ev.partir(s, v !== undefined ? { k: v, sitio } : { tramo: p.tramo, p: [p.x, p.y, p.z], sitio });
  }

  // ---------- destino ----------
  /**
   * Sitio al que iría lo cogido. Un punto o un vértice toman la cota de aquello a lo que se enganchan; sobre una
   * superficie o en un sitio cualquiera conservan la suya. Una línea entera la conserva siempre. Manda la cota escrita.
   */
  destino(px, py, libre, p = this.trazo.capturar(px, py, libre)) {
    const b = this.cogido;
    if (enganchado(p) && this.propio(p.abs)) p = this.trazo.capturar(px, py, true); // no se engancha a sí mismo
    if (!p) return null;
    const z = this.ev.cota(), entera = this.sel.el.t === 'l' && this.sel.k == null;
    return [p.abs[0], p.abs[1], z !== undefined ? z : !entera && enganchado(p) && isFinite(p.abs[2]) ? p.abs[2] : b[2]];
  }
  propio([x, y]) {
    const { el, k } = this.sel, b = this.cogido;
    if (x === b[0] && y === b[1]) return true;
    const [v, n] = k != null ? [[], 2] : el.t === 'p' ? [this.sel.propios, 2] : [el.xyz, 3];
    for (let i = 0; i < v.length; i += n) if (v[i] === x && v[i + 1] === y) return true;
    return false;
  }
  soltarEn(d) {
    const s = this.sel;
    if (s.k != null) this.ev.vertice(s, s.k, d, false); else this.ev.mover(s, d);
  }

  // ---------- arrastre con el ratón (en planta) ----------
  /** ¿Se puede arrastrar lo que hay en el píxel? Solo con «Mover» o «Vértices», para no mover nada al desplazar la vista. */
  arrastrable(px, py) {
    if (this.visor.es3d || !this.sel || (this.modo !== 'mover' && this.modo !== 'vert')) return false;
    if (this.sel.el.t === 'p') return this.junto(px, py);
    if (this.cogido) return false;
    return (this.modo === 'mover' && this.cerca(this.centro(), px, py)) || this.verticeEn(px, py) >= 0 || (this.modo === 'mover' && !!this.sitioEn(px, py));
  }
  arrastrar(px, py) {
    if (this.sel.el.t === 'l') { if (this.modo === 'mover') this.coger(px, py); else this.clicVertice(px, py); }
    this.arrastre = !!this.cogido;
  }
  /** Fin del arrastre; sin sitio (se interrumpió) se queda como estaba. */
  soltar(px, py, libre) {
    if (!this.arrastre) return;
    this.arrastre = false;
    const d = px == null || !this.ev.cotaValida() ? null : this.destino(px, py, libre);
    if (d) this.soltarEn(d); else this.soltarCogido();
  }

  // ---------- cursor y dibujo provisional ----------
  /** El cursor se mueve; false si no hay nada que volver a pintar. */
  mover(px, py, libre) {
    const habia = !!(this.trazo.marca || this.cursor);
    this.trazo.marca = this.cursor = null;
    if (!this.cogido) return habia;
    const p = this.trazo.capturar(px, py, libre);
    this.trazo.marca = enganchado(p) && !this.propio(p.abs) ? p.abs : null;
    this.cursor = this.destino(px, py, libre, p);
    this.trazo.ev.cambio();
    return true;
  }
  /** Desplazamiento que se ve: { d: en planta, z: cota que queda }, o null. */
  desplazamiento() { const b = this.cogido, c = this.cursor; return b && c ? { d: Math.hypot(c[0] - b[0], c[1] - b[1]), z: c[2] } : null; }
  dibujar(ctx, { pant, circulo, etiqueta }) {
    const s = this.sel; if (!s) return;
    const b = this.cogido, c = this.cursor, x = s.el.xyz, n = x ? x.length / 3 : 0, V = (k) => [x[k * 3], x[k * 3 + 1], x[k * 3 + 2]];
    const trazar = (l) => { ctx.beginPath(); let antes = false; for (const p of l) { const q = pant(p); if (q) { if (antes) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); } antes = !!q; } ctx.stroke(); };
    // lo seleccionado, bien visible también al sol: el resalte del visor es una línea de 1 px
    ctx.save(); ctx.strokeStyle = 'rgba(255,106,0,0.55)'; ctx.lineWidth = 6; ctx.lineJoin = 'round';
    if (x && n <= 20000) { const l = Array.from({ length: n }, (_, k) => V(k)); if (s.el.cerrada) l.push(l[0]); trazar(l); }
    else if (!x) { const q = pant([s.el.x, s.el.y, s.el.z]); if (q) { ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(q[0], q[1], 11, 0, 7); ctx.stroke(); } }
    const cen = this.centro(), qc = cen && pant(cen);
    if (qc) { ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(qc[0] - 6, qc[1]); ctx.lineTo(qc[0] + 6, qc[1]); ctx.moveTo(qc[0], qc[1] - 6); ctx.lineTo(qc[0], qc[1] + 6); ctx.stroke(); }
    ctx.restore();
    if (this.modo === 'vert') {
      // los vértices de la línea elegida, para verlos y cogerlos (hasta 3000 en pantalla)
      ctx.lineWidth = 1.5;
      for (let k = 0, m = 0; k < n && m < 3000; k++) {
        const q = pant(V(k)); if (!q || q[0] < 0 || q[1] < 0 || q[0] > this.visor.ancho || q[1] > this.visor.alto) continue;
        ctx.fillStyle = k === s.k ? COLOR : '#fff'; ctx.fillRect(q[0] - 4, q[1] - 4, 8, 8); ctx.strokeRect(q[0] - 4, q[1] - 4, 8, 8); m++;
      }
      ctx.lineWidth = 2; ctx.fillStyle = '#fff';
    }
    if (!b) return;
    // por dónde está cogido: con el dedo no hay cursor que lo diga
    const g = pant(b); if (g) { ctx.fillStyle = COLOR; circulo(g, 5); ctx.fillStyle = '#fff'; }
    if (!c) return;
    // en discontinua, cómo quedaría: la línea entera o los tramos del vértice
    const d = [c[0] - b[0], c[1] - b[1]];
    let l = [];
    if (s.k != null) l = [s.k > 0 ? V(s.k - 1) : s.el.cerrada ? V(n - 1) : null, c, s.k < n - 1 ? V(s.k + 1) : s.el.cerrada ? V(0) : null].filter(Boolean);
    else if (x) { for (let k = 0; k < n; k++) { const v = V(k); l.push([v[0] + d[0], v[1] + d[1], v[2]]); } if (s.el.cerrada) l.push(l[0]); }
    ctx.setLineDash([6, 4]); trazar(l); ctx.setLineDash([]);
    const q = pant(c); if (!q) return;
    circulo(q, 5);
    const t = this.desplazamiento();
    etiqueta(q, `D: ${fmt(t.d, 3)}` + (isFinite(t.z) ? `  Z: ${fmt(t.z, 3)}` : ''));
  }
}
