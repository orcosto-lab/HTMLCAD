// GPS sobre el dibujo: botón ◎ (encender y seguir, dejar de seguir, apagar), ficha con la posición, la cota del MDT
// y el rumbo, y el dibujo del punto con su círculo de precisión y el abanico de la dirección.
import { Gps, rumboEnPlano } from '../campo/gps.js';
import * as CRS from '../nucleo/crs.js';
import { fmt } from '../nucleo/texto.js';
import { $, avisar } from '../ui/comun.js';
import { E } from './estado.js';
import { cotaBajo, fondo, visor } from './vista.js';
import { revisarTrazo } from './dibujo.js';
import { pintarBarra } from './barra.js';

export let gps = null;
export const seguimiento = {
  seguir: false,    // la vista se centra en cada posición nueva
  t: 0,             // hora de la última posición tratada
  avisoSis: false,  // ya se avisó de que el dibujo no tiene sistema
  pintado: 0,       // repintado pendiente (requestAnimationFrame)
};

/** Posición del GPS en la vista: { x, y, z, rel, plano (rumbo en el plano, o null) } o null. */
export function gpsVista() {
  if (!gps.pos || !CRS.esConocido(E.vista)) return null;
  const f = CRS.deGeo(E.vista), [x, y] = f(gps.pos.lon, gps.pos.lat), o = visor.origen;
  if (!isFinite(x) || !isFinite(y)) return null;
  const z = cotaBajo(x, y);
  return { x, y, z, rel: [x - o[0], y - o[1], (isFinite(z) ? z : o[2]) - o[2]], plano: gps.rumbo == null ? null : rumboEnPlano(f, gps.pos.lon, gps.pos.lat, gps.rumbo) };
}
export function pintarBotonGps() {
  const b = $('#bGps');
  b.classList.toggle('activo', gps.activo && !seguimiento.seguir); b.classList.toggle('siguiendo', gps.activo && seguimiento.seguir);
  b.setAttribute('aria-pressed', String(gps.activo));
}
function gpsCambio() {
  pintarBotonGps();
  if (!gps.activo) { $('#gpsInfo').hidden = true; visor.pintar(); return; }
  const p = gps.pos;
  if (p && p.t !== seguimiento.t) {
    const primera = !seguimiento.t; seguimiento.t = p.t;
    // sin archivos ni sistema: la vista pasa al UTM de donde estás (sirve para ver el mapa y anotar)
    if (!E.archivos.length && !CRS.esConocido(E.vista)) {
      E.vista = CRS.utmPara(p.lon, p.lat);
      const [x, y] = CRS.deGeo(E.vista)(p.lon, p.lat);
      visor.origen = [Math.round(x), Math.round(y), 0];
      visor.ajustarRect(-150, -150, 150, 150);
      revisarTrazo(); fondo.reiniciar(); pintarBarra();
    } else if (!CRS.esConocido(E.vista) && !seguimiento.avisoSis) {
      seguimiento.avisoSis = true;
      avisar('El dibujo no tiene sistema de coordenadas: elígelo con «Sistema» para ver tu posición sobre él.', 'error', 9000);
    }
    const g = gpsVista();
    if (g && (seguimiento.seguir || primera)) visor.centrar(g.rel[0], g.rel[1], visor.es3d ? g.rel[2] : 0);
  }
  pintarGpsInfo();
  if (!seguimiento.pintado) seguimiento.pintado = requestAnimationFrame(() => { seguimiento.pintado = 0; visor.pintar(); });
}
export function pintarGpsInfo() {
  const p = gps.pos, el = $('#gpsInfo');
  el.hidden = false;
  const poner = (h) => { if (el.innerHTML !== h) el.innerHTML = h; };
  if (!p) { poner('<b>GPS</b> · esperando la posición…'); return; }
  const g = gpsVista(), geo = E.vista.fam === 'geo';
  const l = [`<b>GPS</b> ± ${fmt(p.precision, p.precision < 10 ? 1 : 0)} m`];
  if (g && !geo) l.push(`E ${fmt(g.x, 2)} · N ${fmt(g.y, 2)}`);
  l.push(`${fmt(p.lat, 7)}°, ${fmt(p.lon, 7)}°`);
  if (g && isFinite(g.z)) l.push(`Cota del MDT ${fmt(g.z, 2)} m`);
  if (p.alt != null && isFinite(p.alt)) l.push(`Altitud GPS ${fmt(p.alt, 1)} m <small>(elipsoidal)</small>`);
  if (gps.rumbo != null) l.push(`Rumbo ${Math.round(gps.rumbo)}° <small>(${gps.fuenteRumbo})</small>`);
  poner(l.join('<br>'));
}
/** Dibujo del GPS en la capa 2D: círculo de precisión, abanico de la dirección y punto. */
export function dibujarGps(ctx, P) {
  pintarGpsInfo(); // la cota del MDT o el sistema pueden haber cambiado sin que cambie la posición
  const g = gpsVista(); if (!g) return;
  const s = P(...g.rel); if (!s) return;
  const ppm = visor.es3d ? visor.pxPorMetro(...g.rel) : 1 / visor.escalaPlanta();
  const r = gps.pos.precision * ppm;
  ctx.save();
  if (r > 9) {
    ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(26,115,232,0.13)'; ctx.fill(); ctx.strokeStyle = 'rgba(26,115,232,0.45)'; ctx.lineWidth = 1; ctx.stroke();
  }
  if (g.plano != null) {
    // dirección en pantalla: se proyecta un punto 10 m por delante (vale en planta y en 3D)
    const a = g.plano * Math.PI / 180, s2 = P(g.rel[0] + 10 * Math.sin(a), g.rel[1] + 10 * Math.cos(a), g.rel[2]);
    if (s2 && Math.hypot(s2[0] - s[0], s2[1] - s[1]) > 0.5) {
      const ang = Math.atan2(s2[1] - s[1], s2[0] - s[0]), h = gps.abanico * Math.PI / 180, R2 = 64;
      const gr = ctx.createRadialGradient(s[0], s[1], 4, s[0], s[1], R2);
      gr.addColorStop(0, 'rgba(26,115,232,0.55)'); gr.addColorStop(1, 'rgba(26,115,232,0)');
      ctx.beginPath(); ctx.moveTo(s[0], s[1]); ctx.arc(s[0], s[1], R2, ang - h, ang + h); ctx.closePath();
      ctx.fillStyle = gr; ctx.fill();
    }
  }
  ctx.beginPath(); ctx.arc(s[0], s[1], 8, 0, 2 * Math.PI); ctx.fillStyle = '#fff'; ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 4; ctx.fill();
  ctx.shadowBlur = 0; ctx.beginPath(); ctx.arc(s[0], s[1], 5.5, 0, 2 * Math.PI); ctx.fillStyle = Date.now() - gps.pos.t > 30000 ? '#8a96a8' : '#1a73e8'; ctx.fill();
  ctx.restore();
}

/** Enciende el GPS siguiendo la posición (false si el navegador no la da en esta página). */
export async function encenderGps() {
  if (!isSecureContext) { avisar('El navegador solo da la posición en páginas seguras: abre el HTML desde el archivo (file://) o una dirección https.', 'error', 9000); return false; }
  seguimiento.seguir = true; seguimiento.t = 0; pintarBotonGps(); pintarGpsInfo();
  await gps.encender();
  pintarBotonGps();
  return true;
}

export function iniciarGps() {
  gps = new Gps({ alCambiar: () => gpsCambio(), alError: (m) => avisar(m, 'error', 9000) });
  $('#bGps').onclick = async () => {
    if (!gps.activo) { await encenderGps(); return; }
    if (!seguimiento.seguir) {
      seguimiento.seguir = true; const g = gpsVista(); if (g) visor.centrar(g.rel[0], g.rel[1], visor.es3d ? g.rel[2] : 0);
    } else { seguimiento.seguir = false; gps.apagar(); }
    pintarBotonGps();
  };
  // al arrastrar la vista se deja de seguir la posición (como en los mapas del móvil)
  let ini = null;
  $('#lienzo').addEventListener('pointerdown', (e) => { ini = [e.clientX, e.clientY]; });
  $('#lienzo').addEventListener('pointermove', (e) => {
    if (!ini || !e.buttons || !seguimiento.seguir) return;
    if (Math.hypot(e.clientX - ini[0], e.clientY - ini[1]) > 12) { seguimiento.seguir = false; pintarBotonGps(); }
  });
  addEventListener('pointerup', () => { ini = null; });
}
