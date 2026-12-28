// Utilidades compartidas por las herramientas de diagnóstico (Node, sin navegador).
// El WASM de LibreDWG es la compilación propia guardada en fuente/vendor/libredwg-web.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const SRC = path.join(AQUI, '..', '..', 'fuente', 'src');
export const imp = (p) => import(pathToFileURL(path.join(SRC, p)).href);
export const WASM = path.join(AQUI, '..', '..', 'fuente', 'vendor', 'libredwg-web');

/** Recursos del motor de DWG tal como los recibe leerDwg en Node: { crear, wasm }. */
export async function recursosDwg() {
  if (!fs.existsSync(path.join(WASM, 'libredwg-web.wasm'))) throw new Error(`No está el WASM de LibreDWG en ${WASM}: falta la compilación propia de LibreDWG.`);
  return { crear: (await import(pathToFileURL(path.join(WASM, 'libredwg-web.js')).href)).default, wasm: fs.readFileSync(path.join(WASM, 'libredwg-web.wasm')) };
}

/** Archivos .dwg de los argumentos: cada argumento puede ser un archivo o una carpeta. */
export function dwgDe(args) {
  const out = [];
  for (const a of args) {
    if (fs.statSync(a).isDirectory()) out.push(...fs.readdirSync(a).filter((f) => /\.dwg$/i.test(f)).map((f) => path.join(a, f)));
    else out.push(a);
  }
  if (!out.length) { console.error('Indica uno o varios archivos .dwg o carpetas.'); process.exit(1); }
  return out;
}
