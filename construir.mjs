// Compila HTMLCAD a un ÚNICO archivo HTML a partir de ".\fuente".
// La compilación (con node_modules) va a la carpeta de trabajo, que git ignora.
// Uso:  node construir.mjs [--publicar] [--bloque-prueba=MB]
//   --publicar          copia además la versión web a .\docs, que es lo que sirve GitHub Pages.
//   --bloque-prueba=MB  incrusta un módulo inerte "prueba" de MB megas de datos aleatorios (incompresibles),
//                       para medir cuánto penaliza el peso al arranque (pruebas/medir-arranque.cjs).
// Variable opcional: HTMLCAD_TRABAJO (carpeta de trabajo; por defecto .\compilacion).
// Salida: <trabajo>\salida\HTMLCAD.html (o HTMLCAD-prueba-<MB>MB.html con --bloque-prueba) y, para publicar en una
// dirección https, <trabajo>\salida\web\ (el mismo HTML con manifiesto, iconos y copia para usar sin cobertura).
import { execSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FUENTE = path.join(AQUI, 'fuente');
const TRABAJO = process.env.HTMLCAD_TRABAJO || path.join(AQUI, 'compilacion');
const BUILD = path.join(TRABAJO, 'build');
const SALIDA = path.join(TRABAJO, 'salida');
const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1];
const mbPrueba = Number(arg('bloque-prueba') || 0);
const pkg = JSON.parse(fs.readFileSync(path.join(FUENTE, 'package.json'), 'utf8'));

// 1) copiar la fuente
console.log('1/4 Copiando la fuente…');
fs.mkdirSync(BUILD, { recursive: true });
for (const f of ['package.json', 'plantilla.html']) fs.copyFileSync(path.join(FUENTE, f), path.join(BUILD, f));
if (fs.existsSync(path.join(FUENTE, 'package-lock.json'))) fs.copyFileSync(path.join(FUENTE, 'package-lock.json'), path.join(BUILD, 'package-lock.json'));
fs.rmSync(path.join(BUILD, 'src'), { recursive: true, force: true });
fs.cpSync(path.join(FUENTE, 'src'), path.join(BUILD, 'src'), { recursive: true });

// 2) dependencias: exactamente las del package-lock (npm ci falla si no cuadra con package.json);
//    sin lock todavía, npm install lo crea y se devuelve a la fuente
console.log('2/4 Instalando dependencias…');
if (fs.existsSync(path.join(FUENTE, 'package-lock.json'))) execSync('npm ci --no-audit --no-fund', { cwd: BUILD, stdio: 'inherit' });
else {
  execSync('npm install --no-audit --no-fund', { cwd: BUILD, stdio: 'inherit' });
  fs.copyFileSync(path.join(BUILD, 'package-lock.json'), path.join(FUENTE, 'package-lock.json'));
}

// 3) empaquetar JS y CSS con esbuild
console.log('3/4 Empaquetando…');
const esbuild = await import(pathToFileURL(path.join(BUILD, 'node_modules', 'esbuild', 'lib', 'main.js')).href);
const comunes = { bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, legalComments: 'eof', charset: 'utf8', logLevel: 'warning' };
// el trabajador (lectura en segundo plano) se compila aparte y se incrusta como texto: import codigo from 'trabajador:codigo'
const trabajador = await esbuild.build({ ...comunes, entryPoints: [path.join(BUILD, 'src', 'app', 'trabajador.js')], outdir: path.join(BUILD, 'out-trab') });
const codigoTrabajador = trabajador.outputFiles.find((o) => o.path.endsWith('.js')).text;
const pluginTrabajador = {
  name: 'trabajador',
  setup(b) {
    b.onResolve({ filter: /^trabajador:codigo$/ }, () => ({ path: 'codigo', namespace: 'trabajador' }));
    b.onLoad({ filter: /.*/, namespace: 'trabajador' }, () => ({ contents: 'export default ' + JSON.stringify(codigoTrabajador), loader: 'js' }));
  },
};
const res = await esbuild.build({
  ...comunes, entryPoints: [path.join(BUILD, 'src', 'main.js')], outdir: path.join(BUILD, 'out'),
  plugins: [pluginTrabajador], define: { __VERSION__: JSON.stringify(pkg.version) },
});
const salida = (ext) => res.outputFiles.find((o) => o.path.endsWith(ext))?.text || '';
// dentro de <script>/<style> no puede aparecer el cierre de la etiqueta
const js = salida('.js').replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const css = salida('.css').replace(/<\/(style)/gi, '<\\/$1');

// 4) módulos inertes y ensamblado
console.log('4/4 Ensamblando el HTML…');
const bloque = (id, bytes) => `<script type="application/x-htmlcad-modulo" id="mod-${id}" data-tam="${bytes.length}">`
  + zlib.gzipSync(bytes, { level: 9 }).toString('base64') + '</script>';
const modulos = [];
if (mbPrueba > 0) modulos.push(bloque('prueba', randomBytes(Math.round(mbPrueba * 1048576))));
// lector de DWG: LibreDWG en WebAssembly (GPL-3.0) y su código de enlace; se descomprimen solo al abrir un DWG.
// Es una compilación propia de libredwg-web 0.9.11 con una función más para los puntos COGO (fuente/vendor/libredwg-web/LEEME.md)
const LDWG = path.join(FUENTE, 'vendor', 'libredwg-web');
modulos.push(bloque('libredwg-wasm', fs.readFileSync(path.join(LDWG, 'libredwg-web.wasm'))));
modulos.push(bloque('libredwg-js', fs.readFileSync(path.join(LDWG, 'libredwg-web.js'))));
// escritor de DWG: acadrust (MPL-2.0) en WebAssembly (fuente/vendor/escritor-dwg/LEEME.md). En la versión web va en un
// archivo aparte: no pesa al abrir la página, y la copia para usar sin cobertura lo descarga por detrás; el HTML único lo lleva dentro
const ESCRITOR = fs.readFileSync(path.join(FUENTE, 'vendor', 'escritor-dwg', 'escritor-dwg.wasm'));
const bloqueAparte = (id, bytes, archivo) => `<script type="application/x-htmlcad-modulo" id="mod-${id}" data-tam="${bytes.length}" data-archivo="${archivo}"></script>`;
// lector de GeoTIFF: geotiff.js (MIT) empaquetado como módulo ES; se descomprime solo al abrir un TIFF
const gt = await esbuild.build({
  stdin: { contents: "export { fromArrayBuffer } from 'geotiff';", resolveDir: BUILD, loader: 'js' },
  bundle: true, minify: true, format: 'esm', target: 'es2022', platform: 'browser', write: false, legalComments: 'eof', charset: 'utf8', logLevel: 'warning',
});
modulos.push(bloque('geotiff-js', Buffer.from(gt.outputFiles[0].text)));

const plantilla = fs.readFileSync(path.join(BUILD, 'plantilla.html'), 'utf8');
const trozosDe = (web, modulos) => ({ '<!--__WEB__-->': web, '/*__CSS__*/': css, '/*__JS__*/': js, '<!--__MODULOS__-->': modulos.join('\n') });
function ensamblar(web, modulos) {
  let r = plantilla.replaceAll('__VERSION__', pkg.version);
  for (const [marca, valor] of Object.entries(trozosDe(web, modulos))) {
    if (!r.includes(marca)) throw new Error('La plantilla no tiene la marca ' + marca);
    r = r.replace(marca, () => valor);
  }
  return r;
}
const html = ensamblar('', [...modulos, bloque('escritor-dwg', ESCRITOR)]);
fs.mkdirSync(SALIDA, { recursive: true });
const nombre = mbPrueba > 0 ? `HTMLCAD-prueba-${mbPrueba}MB.html` : 'HTMLCAD.html';
fs.writeFileSync(path.join(SALIDA, nombre), html);
const mb = (n) => (n / 1048576).toFixed(2) + ' MB';
console.log(`Hecho: ${path.join(SALIDA, nombre)}  (${mb(Buffer.byteLength(html))}; JS ${mb(Buffer.byteLength(js))}, CSS ${mb(Buffer.byteLength(css))})`);

// 5) versión web: mismo programa, instalable y con copia en el dispositivo. sw.js lleva la huella del contenido: al
//    cambiar cualquier archivo, el navegador guarda la versión nueva y la usa cuando se cierra la anterior.
if (!mbPrueba) {
  const WEB = path.join(SALIDA, 'web'), ORIGEN = path.join(FUENTE, 'web');
  fs.rmSync(WEB, { recursive: true, force: true });
  fs.mkdirSync(WEB, { recursive: true });
  // con su huella en el nombre, una página ya abierta no se junta con el de otra versión
  const aparte = `escritor-dwg-${createHash('sha256').update(ESCRITOR).digest('hex').slice(0, 8)}.bin`; // en gzip; sin la extensión .gz, para que ningún servidor lo descomprima por su cuenta
  const cabecera = fs.readFileSync(path.join(ORIGEN, 'cabecera.html'), 'utf8').trim();
  const archivos = {
    'index.html': Buffer.from(ensamblar(cabecera, [...modulos, bloqueAparte('escritor-dwg', ESCRITOR, aparte)])),
    [aparte]: zlib.gzipSync(ESCRITOR, { level: 9 }),
  };
  for (const f of ['manifest.webmanifest', 'icono-180.png', 'icono-192.png', 'icono-512.png']) archivos[f] = fs.readFileSync(path.join(ORIGEN, f));
  const huella = createHash('sha256');
  for (const [f, b] of Object.entries(archivos)) { huella.update(f).update(b); fs.writeFileSync(path.join(WEB, f), b); }
  const sw = fs.readFileSync(path.join(ORIGEN, 'sw.js'), 'utf8')
    .replace('__HUELLA__', `${pkg.version}-${huella.digest('hex').slice(0, 12)}`).replace('__ARCHIVOS__', JSON.stringify(Object.keys(archivos)));
  fs.writeFileSync(path.join(WEB, 'sw.js'), sw);
  console.log(`Versión web: ${WEB}`);
  if (process.argv.includes('--publicar')) {
    const DOCS = path.join(AQUI, 'docs');
    fs.rmSync(DOCS, { recursive: true, force: true });
    fs.cpSync(WEB, DOCS, { recursive: true });
    fs.writeFileSync(path.join(DOCS, '.nojekyll'), ''); // GitHub Pages: servir los archivos tal cual
    console.log(`Copiada a ${DOCS}`);
  }
}
