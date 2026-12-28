// SVG de la vista actual: puntos, líneas, polígonos y textos de las capas visibles, tal como se ven.
// La escala sale del tamaño del dibujo en el papel: en planta, 1 m del terreno mide 1000 / escala mm.
// Las superficies y las ortofotos no van (para eso está el PNG). Grosores y símbolos van en mm de papel,
// iguales a cualquier escala: línea de 0,25 mm, punto de 1,2 mm y texto sin altura propia de 2,5 mm.

import { escaparXml } from '../nucleo/texto.js';

const x = escaparXml;
const r = (v) => Math.round(v * 100) / 100;

/**
 * capas: [{ capa, aVista }] (aVista: función a la vista, o null); P: (xRel, yRel, zRel) → [px, py] o null;
 * origen: [ox, oy, oz]; ancho, alto: píxeles de la vista; op: { mmPorPx, relleno, nombre }.
 * Devuelve { bytes, cuenta, avisos }.
 */
export function escribirSvg(capas, P, origen, ancho, alto, op) {
  const [ox, oy, oz] = origen, avisos = [], cuenta = { puntos: 0, lineas: 0, poligonos: 0, textos: 0 };
  const mm = op.mmPorPx || 0.2645833; // 96 ppp si no hay escala
  const u = (v) => r(v / mm); // mm de papel → unidades del dibujo (píxeles de la vista)
  const fuera = (a) => a[2] < -50 || a[0] > ancho + 50 || a[3] < -50 || a[1] > alto + 50;
  const proyectar = (xyz, f) => {
    const o = [], caja = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < xyz.length; i += 3) {
      const p = f ? f(xyz[i], xyz[i + 1]) : [xyz[i], xyz[i + 1]];
      const s = P(p[0] - ox, p[1] - oy, xyz[i + 2] === xyz[i + 2] ? xyz[i + 2] - oz : 0);
      if (!s) continue;
      o.push(r(s[0]), r(s[1]));
      if (s[0] < caja[0]) caja[0] = s[0]; if (s[1] < caja[1]) caja[1] = s[1]; if (s[0] > caja[2]) caja[2] = s[0]; if (s[1] > caja[3]) caja[3] = s[1];
    }
    return { o, caja };
  };
  const L = [`<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${r(ancho * mm)}mm" height="${r(alto * mm)}mm" viewBox="0 0 ${ancho} ${alto}">`,
    `<title>${x(op.nombre || 'HTMLCAD')}</title>`,
    `<rect width="${ancho}" height="${alto}" fill="#ffffff"/>`];
  let tin = 0, img = 0;
  for (const { capa: c, aVista } of capas) {
    if (c.tin) tin++;
    if (c.imagen) img++;
    const g = [];
    for (const p of c.poligonos) {
      const partes = p.anillos.map((a) => proyectar(a, aVista)).filter((q) => q.o.length >= 6);
      if (!partes.length || partes.every((q) => fuera(q.caja))) continue;
      g.push(`<path d="${partes.map((q) => 'M' + q.o.join(' ') + 'Z').join('')}" fill-rule="evenodd"/>`);
      cuenta.poligonos++;
    }
    const lin = [];
    for (const l of c.lineas) {
      const q = proyectar(l.xyz, aVista);
      if (q.o.length < 4 || fuera(q.caja)) continue;
      lin.push(`<${l.cerrada ? 'polygon' : 'polyline'} points="${q.o.join(' ')}"/>`);
      cuenta.lineas++;
    }
    const pts = [];
    const X = c.puntos.xyz;
    for (let i = 0; i < X.length; i += 3) {
      const q = proyectar(X.subarray(i, i + 3), aVista);
      if (!q.o.length || fuera(q.caja)) continue;
      pts.push(`<circle cx="${q.o[0]}" cy="${q.o[1]}" r="${u(0.6)}"/>`);
      cuenta.puntos++;
    }
    const txt = [];
    for (const t of c.textos) {
      const q = proyectar([t.x, t.y, t.z], aVista);
      if (!q.o.length || fuera(q.caja)) continue;
      const px = t.altura > 0 && op.pxPorMetro ? t.altura * op.pxPorMetro : u(2.5);
      if (px * mm < 0.3) continue; // menos de 0,3 mm en el papel: ilegible
      const rot = t.rot ? ` transform="rotate(${r(-t.rot)} ${q.o[0]} ${q.o[1]})"` : '';
      txt.push(`<text x="${q.o[0]}" y="${q.o[1]}" font-size="${r(px)}"${rot}>${x(t.texto)}</text>`);
      cuenta.textos++;
    }
    if (!g.length && !lin.length && !pts.length && !txt.length) continue;
    L.push(`<g id="${x(c.nombre)}" stroke="${c.color}" fill="none" stroke-width="${u(0.25)}" stroke-linejoin="round" stroke-linecap="round">`);
    if (g.length) L.push(`<g fill="${c.color}" fill-opacity="${op.relleno ?? 0.22}">`, ...g, '</g>');
    L.push(...lin);
    if (pts.length) L.push(`<g fill="${c.color}" stroke="none">`, ...pts, '</g>');
    if (txt.length) L.push(`<g fill="${c.color}" stroke="none" font-family="Arial, Helvetica, sans-serif">`, ...txt, '</g>');
    L.push('</g>');
  }
  L.push('</svg>', '');
  if (tin) avisos.push(`Las superficies (${tin}) no van al SVG.`);
  if (img) avisos.push('La ortofoto no va al SVG (sí al PNG).');
  if (!cuenta.puntos && !cuenta.lineas && !cuenta.poligonos && !cuenta.textos) throw new Error('No hay nada dibujable a la vista: acerca el dibujo o muestra alguna capa.');
  return { bytes: new TextEncoder().encode(L.join('\n')), cuenta, avisos };
}
