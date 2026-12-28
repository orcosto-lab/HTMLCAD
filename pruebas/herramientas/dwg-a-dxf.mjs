// Convierte un DWG en el DXF de texto que genera LibreDWG, el mismo que lee HTMLCAD, para inspeccionarlo.
// Uso: node pruebas/herramientas/dwg-a-dxf.mjs entrada.dwg salida.dxf
import fs from 'node:fs';
import { recursosDwg } from './comun.mjs';

const [entrada, salida] = process.argv.slice(2);
if (!entrada || !salida) { console.error('Uso: node pruebas/herramientas/dwg-a-dxf.mjs entrada.dwg salida.dxf'); process.exit(1); }
const { crear, wasm } = await recursosDwg();
const M = await crear({ wasmBinary: wasm, print() {}, printErr() {} });
const t = performance.now();
M.FS.writeFile('in.dwg', fs.readFileSync(entrada));
M.dwg_write_dxf('in.dwg', 'out.dxf');
const dxf = M.FS.readFile('out.dxf');
fs.writeFileSync(salida, dxf);
console.log(`${salida}: ${(dxf.length / 1e6).toFixed(1)} MB en ${Math.round(performance.now() - t)} ms`);
