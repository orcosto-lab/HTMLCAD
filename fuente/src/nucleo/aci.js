// Colores de AutoCAD (ACI 1-255) aproximados al estándar: 1-9 fijos, 10-249 por tono/saturación, 250-255 grises.

const FIJOS = { 1: [255, 0, 0], 2: [255, 255, 0], 3: [0, 255, 0], 4: [0, 255, 255], 5: [0, 0, 255], 6: [255, 0, 255], 7: [255, 255, 255], 8: [128, 128, 128], 9: [192, 192, 192] };
const GRISES = [51, 91, 132, 173, 214, 255];

function hsv(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)].map((x) => Math.round(x * 255));
}

export const ACI = (() => {
  const t = [[0, 0, 0]];
  for (let i = 1; i < 256; i++) {
    if (FIJOS[i]) t.push(FIJOS[i]);
    else if (i >= 250) t.push([GRISES[i - 250], GRISES[i - 250], GRISES[i - 250]]);
    else {
      const h = Math.floor((i - 10) / 10) * 15, k = (i - 10) % 10;
      const v = [1, 1, 0.8, 0.8, 0.6, 0.6, 0.5, 0.5, 0.3, 0.3][k], s = k % 2 ? 0.5 : 1;
      t.push(hsv(h, s, v));
    }
  }
  return t;
})();

const hex = (r) => '#' + r.map((v) => v.toString(16).padStart(2, '0')).join('');

/** Color ACI → '#rrggbb'. El 7 (blanco/negro) se da oscuro porque el fondo del visor es claro. */
export function aciAHex(i) {
  i = Math.abs(i | 0);
  if (i === 7 || i < 1 || i > 255) return '#1b2129';
  return hex(ACI[i]);
}
/** Color verdadero de DXF (código 420, 0xRRGGBB) → '#rrggbb'. */
export const verdaderoAHex = (v) => '#' + (v & 0xffffff).toString(16).padStart(6, '0');

/** '#rrggbb' → ACI más cercano (1-255, sin el 7 salvo para el negro/blanco). */
export function hexAAci(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
  if (!m) return 7;
  const n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (Math.max(r, g, b) < 60 || Math.min(r, g, b) > 235) return 7;
  let mejor = 7, d = Infinity;
  for (let i = 1; i < 256; i++) {
    if (i === 7) continue;
    const c = ACI[i], e = (c[0] - r) ** 2 * 0.3 + (c[1] - g) ** 2 * 0.59 + (c[2] - b) ** 2 * 0.11;
    if (e < d) { d = e; mejor = i; }
  }
  return mejor;
}
