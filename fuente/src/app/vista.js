// El visor 3D y el mapa de fondo, y lo que relaciona las coordenadas de cada archivo con las de la vista:
// transformación, cotas de los MDT, coordenadas bajo el cursor y la capa 2D (textos, etiquetas, escala, atribución).
import * as CRS from '../nucleo/crs.js';
import { numeroDe } from '../nucleo/modelo.js';
import { fmt } from '../nucleo/texto.js';
import { cotaEnMalla } from '../lectores/raster.js';
import { $ } from '../ui/comun.js';
import { Fondo } from '../visor/fondo.js';
import { Visor } from '../visor/escena.js';
import { E, deClave } from './estado.js';
import { identificar } from './seleccion.js';
import { medida } from './medicion.js';
import { arrastrableDibujo, clicDibujo, trazo } from './dibujo.js';
import { teclas } from './teclado.js';
import { dibujarGps, gps } from './gps.js';
import { clicNota, notasUi } from './notas.js';

export let visor = null;
export let fondo = null;

export function iniciarVista() {
  visor = new Visor($('#lienzo'), {
    vista: () => fondo && fondo.actualizar(),
    clic: (x, y) => (notasUi.apuntando ? clicNota(x, y) : trazo.activo ? clicDibujo(x, y, teclas.mayus) : medida.activa ? medida.clic(x, y, teclas.mayus) : identificar(x, y)),
    movimiento: (x, y) => { coordenadas(x, y); if (trazo.activo) trazo.mover(x, y, teclas.mayus); else if (medida.activa) medida.mover(x, y, teclas.mayus); },
    arrastrable: (x, y) => trazo.activo && !notasUi.apuntando && arrastrableDibujo(x, y),
    arrastrar: (x, y) => trazo.mod.arrastrar(x, y),
    soltar: (x, y) => trazo.mod.soltar(x, y, teclas.mayus),
    doble: () => { if (trazo.activo) { trazo.terminar(); return true; } if (!medida.activa) return false; medida.doble(); return true; },
    superponer: (ctx) => { if (fondo) superponer(ctx); medida.dibujar(ctx); trazo.dibujar(ctx); },
  });
  fondo = new Fondo(visor, { crs: () => E.vista, origen: () => visor.origen, estado: () => visor.pintar() });
}

/** Transformación de las coordenadas de un archivo al sistema de la vista (o null si no hace falta). */
export function aVista(ent) {
  const c = ent.a.crs;
  if (!CRS.esConocido(c) || !CRS.esConocido(E.vista) || CRS.iguales(c, E.vista)) return null;
  return CRS.transformador(c, E.vista);
}

/** La inversa: de la vista al sistema de un archivo, como función de un punto [x, y, z]. */
export function deVista(ent) {
  const f = aVista(ent) && CRS.transformador(E.vista, ent.a.crs);
  return f ? (p) => [...f(p[0], p[1]), p[2]] : (p) => p;
}

/** Copia de las coordenadas [x, y, …] de un archivo (de `paso` en `paso` números) en el sistema de la vista. */
export function xyzEnVista(ent, xyz, paso = 3) {
  const f = aVista(ent), o = Float64Array.from(xyz);
  if (f) for (let i = 0; i < o.length; i += paso) [o[i], o[i + 1]] = f(o[i], o[i + 1]);
  return o;
}

/** Cota de la malla completa de un MDT bajo un punto de la vista (relativo al origen), o NaN. */
export function cotaMalla(k, rel) {
  const r = deClave(k), m = r?.capa?.malla;
  if (!m || !rel) return NaN;
  const [x, y] = deVista(r.ent)([rel[0] + visor.origen[0], rel[1] + visor.origen[1]]);
  return cotaEnMalla(m, x, y);
}

/** Al marcar sobre un MDT, la cota (relativa) de la malla completa, porque la dibujada puede estar aligerada; o null. */
export function cotaCorregida(h) { const z = cotaMalla(h.clave, h.rel); return isFinite(z) ? z - visor.origen[2] : null; }

/** Cota de los MDT visibles bajo un punto de la vista (absoluto), o NaN. */
export function cotaBajo(x, y) {
  for (const ent of E.archivos) {
    for (const c of ent.a.capas) {
      if (!c.malla || !c.visible) continue;
      const [px, py] = deVista(ent)([x, y]);
      const z = cotaEnMalla(c.malla, px, py);
      if (isFinite(z)) return z;
    }
  }
  return NaN;
}

// ---------- coordenadas bajo el cursor ----------
const cursor = { t: 0 }; // última actualización (como mucho una cada 60 ms)
function coordenadas(px, py) {
  const ahora = performance.now();
  if (ahora - cursor.t < 60) return;
  cursor.t = ahora;
  if (!E.archivos.length) { $('#coord').textContent = ''; return; }
  const o = visor.origen;
  let x, y, z = NaN;
  const h = visor.rayoTin(px, py, 300000);
  if (h) { x = h.rel[0]; y = h.rel[1]; z = h.rel[2]; }
  else if (!visor.es3d) [x, y] = visor.pantallaAPlanta(px, py);
  else { $('#coord').textContent = ''; return; }
  x += o[0]; y += o[1];
  const geo = E.vista.fam === 'geo';
  let t = `${geo ? 'Lon' : 'E'} ${fmt(x, geo ? 7 : 2)}  ${geo ? 'Lat' : 'N'} ${fmt(y, geo ? 7 : 2)}` + (isFinite(z) ? `  Z ${fmt(z + o[2], 2)}` : '');
  const g = CRS.aGeo(E.vista);
  if (g && !geo) { const [lo, la] = g(x, y); if (isFinite(lo) && isFinite(la)) t += `  ·  ${fmt(la, 6)}°, ${fmt(lo, 6)}°`; }
  $('#coord').textContent = t;
}

// ---------- capa 2D: textos, etiquetas, escala, GPS y atribución ----------
function superponer(ctx) {
  const W = visor.ancho, H = visor.alto, P = visor.matrizPantalla();
  const mpp = visor.es3d ? 0 : visor.escalaPlanta();
  let n = 0;
  ctx.textBaseline = 'alphabetic';
  for (const { grupo, datos, capa } of visor.capas.values()) {
    if (!grupo.visible || !datos.textos.length) continue;
    ctx.fillStyle = capa.color;
    for (const d of datos.textos) {
      if (n > 5000) break;
      const s = P(d.x, d.y, d.z);
      if (!s || s[0] < -300 || s[0] > W + 300 || s[1] < -60 || s[1] > H + 60) continue;
      let px = d.t.altura > 0 ? d.t.altura * (visor.es3d ? visor.pxPorMetro(d.x, d.y, d.z) : 1 / mpp) : 11;
      if (px < 3.5) continue;
      px = Math.min(px, 300);
      ctx.save(); ctx.translate(s[0], s[1]);
      if (!visor.es3d && d.t.rot) ctx.rotate(-d.t.rot * Math.PI / 180);
      ctx.font = `${px}px system-ui, sans-serif`;
      d.lineas.forEach((l, j) => ctx.fillText(l, 0, j * px * 1.25));
      ctx.restore(); n++;
    }
  }
  if (E.etiquetas) {
    ctx.font = '11px system-ui, sans-serif'; ctx.fillStyle = '#1b2129';
    let m = 0;
    for (const { grupo, datos, capa } of visor.capas.values()) {
      if (!grupo.visible || !datos.puntos || !capa.puntos.attr) continue;
      const p = datos.puntos, at = capa.puntos.attr;
      for (let i = 0; i < p.length && m < 3000; i += 3) {
        const s = P(p[i], p[i + 1], p[i + 2]);
        if (!s || s[0] < 0 || s[0] > W || s[1] < 0 || s[1] > H) continue;
        const a = at[i / 3], num = numeroDe(a), t = num !== '' ? num : (a?.bloque ?? '');
        if (t !== '') { ctx.fillText(String(t), s[0] + 5, s[1] - 4); m++; }
      }
    }
  }
  // barra de escala (planta)
  if (!visor.es3d && E.archivos.length) {
    const objetivo = 110 * mpp, pot = 10 ** Math.floor(Math.log10(objetivo));
    const largo = [1, 2, 5, 10].map((f) => f * pot).filter((v) => v <= objetivo).pop() || pot;
    const px = largo / mpp, x0 = 14, y0 = H - 16;
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(x0 - 6, y0 - 18, px + 60, 26);
    ctx.strokeStyle = '#1b2129'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, y0 - 5); ctx.lineTo(x0, y0); ctx.lineTo(x0 + px, y0); ctx.lineTo(x0 + px, y0 - 5); ctx.stroke();
    ctx.fillStyle = '#1b2129'; ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(largo >= 1000 ? fmt(largo / 1000, 3) + ' km' : fmt(largo, 3) + ' m', x0 + px + 6, y0);
  }
  if (gps.activo) dibujarGps(ctx, P);
  // fondo: atribución y estado
  if (fondo.activo) {
    const at = fondo.atribucion; ctx.font = '11px system-ui, sans-serif';
    const w = ctx.measureText(at).width;
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(W - w - 12, H - 18, w + 12, 18);
    ctx.fillStyle = '#444'; ctx.fillText(at, W - w - 6, H - 5);
    const m = fondo.cargando ? 'Cargando el mapa de fondo…' : fondo.mensaje;
    if (m) {
      ctx.font = '12px system-ui, sans-serif'; const w2 = ctx.measureText(m).width;
      ctx.fillStyle = fondo.cargando ? 'rgba(255,255,255,0.9)' : 'rgba(253,236,234,0.95)'; ctx.fillRect(W / 2 - w2 / 2 - 10, 8, w2 + 20, 24);
      ctx.fillStyle = fondo.cargando ? '#444' : '#b42318'; ctx.fillText(m, W / 2 - w2 / 2, 25);
    }
  }
}
