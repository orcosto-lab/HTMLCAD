// Diagnóstico del encuadre: a qué distancia del núcleo del dibujo está cada elemento, medida en tamaños
// del núcleo (percentiles 1–99 de los centros, como nucleo/encuadre.js). Lo que pase de LEJOS no se encuadra.
// Lista además los elementos más lejanos con su capa, tipo y handle, para buscarlos en AutoCAD.
// Uso: node pruebas/herramientas/dwg-distancias.mjs archivo.dwg|carpeta [...] [--lista N]
import fs from 'node:fs';
import path from 'node:path';
import { dwgDe, imp, recursosDwg } from './comun.mjs';

const args = process.argv.slice(2), i = args.indexOf('--lista');
const nLista = i >= 0 ? +args.splice(i, 2)[1] : 8;
const { leerDwg } = await imp('lectores/dwg.js');
const { cajasDeCapa, cajaRobusta, LEJOS } = await imp('nucleo/encuadre.js');
const rec = await recursosDwg();
for (const f of dwgDe(args)) {
  const a = await leerDwg(new Uint8Array(fs.readFileSync(f)), path.basename(f), rec);
  const L = a.capas.map((c) => cajasDeCapa(c));
  // qué es cada elemento, en el mismo orden que cajasDeCapa: puntos, líneas, polígonos, textos, superficie
  const quien = (c, k) => {
    const np = c.puntos.xyz.length / 3;
    if (k < np) return c.puntos.attr?.[k] || { tipo: 'punto' };
    k -= np; if (k < c.lineas.length) return c.lineas[k].attr || { tipo: 'línea' };
    k -= c.lineas.length; if (k < c.poligonos.length) return c.poligonos[k].attr || { tipo: 'polígono' };
    k -= c.poligonos.length; if (k < c.textos.length) return { tipo: 'texto', texto: c.textos[k].texto, ...(c.textos[k].attr || {}) };
    return { tipo: 'superficie' };
  };
  const cx = [], cy = [];
  for (const l of L) for (let j = 0; j < l.length; j += 6) if (l[j] <= l[j + 3]) { cx.push((l[j] + l[j + 3]) / 2); cy.push((l[j + 1] + l[j + 4]) / 2); }
  const sx = Float64Array.from(cx).sort(), sy = Float64Array.from(cy).sort(), q = (v, p) => v[Math.round(p * (v.length - 1))];
  const n0 = [q(sx, 0.01), q(sy, 0.01)], n1 = [q(sx, 0.99), q(sy, 0.99)], s = Math.max(n1[0] - n0[0], n1[1] - n0[1]);
  const d = [];
  L.forEach((l, li) => {
    for (let j = 0; j < l.length; j += 6) {
      if (!(l[j] <= l[j + 3])) continue;
      const dx = Math.max(0, n0[0] - l[j + 3], l[j] - n1[0]), dy = Math.max(0, n0[1] - l[j + 4], l[j + 1] - n1[1]);
      const k = Math.max(dx, dy) / s;
      if (k > 0.5) d.push({ k, capa: a.capas[li].nombre, ...quien(a.capas[li], j / 6), x: l[j], y: l[j + 1] });
    }
  });
  d.sort((x, y) => y.k - x.k);
  const tramos = [[0.5, 1], [1, 2], [2, 3], [3, 5], [5, 10], [10, 20], [20, Infinity]];
  const hist = tramos.map(([u, v]) => [`${u}–${v === Infinity ? '…' : v}`, d.filter((e) => e.k >= u && e.k < v).length]).filter(([, n]) => n);
  const r = cajaRobusta(L), fuera = r.fuera.reduce((x, y) => x + y, 0);
  console.log(`\n${path.basename(f)}: ${cx.length} elementos; núcleo ${n0.map(Math.round).join(', ')} → ${n1.map(Math.round).join(', ')} (tamaño ${Math.round(s)}); umbral ${LEJOS} tamaños; ${fuera} fuera del encuadre`);
  console.log('  elementos a más de 0,5 tamaños, por tramos: ' + (hist.length ? hist.map(([t, n]) => `${t}: ${n}`).join(' · ') : 'ninguno'));
  for (const e of d.slice(0, nLista)) console.log(`  ${e.k.toFixed(1)} · ${e.capa} · ${e.tipo || ''}${e.bloque ? ' ' + e.bloque : ''}${e.texto ? ' «' + e.texto + '»' : ''}${e.handle ? ' · handle ' + e.handle : ''} · en ${e.x.toFixed(2)}, ${e.y.toFixed(2)}`);
}
