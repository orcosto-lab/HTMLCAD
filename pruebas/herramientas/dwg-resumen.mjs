// Lee DWG con el lector de HTMLCAD y resume lo que sale: versión, tiempos, capas con sus recuentos,
// algunos textos (útil para ver las etiquetas de los objetos proxy de Civil 3D) y avisos.
// Uso: node pruebas/herramientas/dwg-resumen.mjs archivo.dwg|carpeta [...] [--textos N]
import fs from 'node:fs';
import path from 'node:path';
import { dwgDe, imp, recursosDwg } from './comun.mjs';

const args = process.argv.slice(2), i = args.indexOf('--textos');
const nTextos = i >= 0 ? +args.splice(i, 2)[1] : 3;
const { leerDwg } = await imp('lectores/dwg.js');
const { recuento } = await imp('nucleo/modelo.js');
const rec = await recursosDwg();
for (const f of dwgDe(args)) {
  const u8 = new Uint8Array(fs.readFileSync(f)), t = performance.now();
  let a;
  try { a = await leerDwg(u8, path.basename(f), rec); } catch (e) { console.log(`\n${path.basename(f)}: ERROR ${e.message}`); continue; }
  console.log(`\n${path.basename(f)}: ${a.formato}, ${(u8.length / 1e6).toFixed(1)} MB, ${Math.round(performance.now() - t)} ms, ${a.capas.length} capas, unidades ${a.meta?.unidades || '?'}`);
  for (const c of a.capas) {
    const r = recuento(c);
    const partes = Object.entries(r).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(', ');
    const tx = c.textos.slice(0, nTextos).map((t) => `«${t.texto}» en ${t.x.toFixed(2)}, ${t.y.toFixed(2)} (h ${+t.altura.toFixed(3)})`).join(' | ');
    console.log(`  ${c.nombre}: ${partes}${tx ? '\n      ' + tx : ''}`);
  }
  for (const av of a.avisos) console.log('  ⚠ ' + av);
}
