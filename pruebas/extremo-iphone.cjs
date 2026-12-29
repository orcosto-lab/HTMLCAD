// Prueba de lo propio de iPhone (V0.8.2) sobre la versión web compilada (salida/web), servida en local.
// Uso: node pruebas/extremo-iphone.cjs [--capturas carpeta]
// Comprueba: selector sin filtro ni aviso falso, guardar con el menú de compartir (simulado), almacenamiento permanente
// de las notas, letra de los campos, lectura de un DWG, y que se abre sin red y se actualiza sin mezclar versiones.
// Es Chrome con la identificación de un iPhone, no Safari: lo que dependa de iOS se prueba en un iPhone.
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const { TRABAJO, NAVEGADOR, chromium } = require('./entorno.cjs');
const MUESTRAS = path.join(__dirname, 'muestras');
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const CAPT = arg('--capturas');
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const TIPOS = { html: 'text/html; charset=utf-8', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json' };

let fallos = 0;
const ok = (cond, txt) => { console.log((cond ? '  ✔ ' : '  ✘ ') + txt); if (!cond) fallos++; };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-iphone-'));
  // copia de la versión web en una subcarpeta, como en GitHub Pages; se cambia más abajo para simular una actualización
  const raiz = path.join(dir, 'sitio', 'htmlcad-web');
  fs.cpSync(path.join(TRABAJO, 'salida', 'web'), raiz, { recursive: true });
  const servidor = http.createServer((q, r) => {
    const f = path.join(dir, 'sitio', decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': TIPOS[f.split('.').pop()] || 'application/octet-stream', 'cache-control': 'max-age=600' }); r.end(fs.readFileSync(f));
  });
  await new Promise((s) => servidor.listen(0, '127.0.0.1', s));
  const URL_WEB = `http://127.0.0.1:${servidor.address().port}/htmlcad-web/`;
  const ctx = await chromium.launchPersistentContext(path.join(dir, 'perfil'), {
    executablePath: NAVEGADOR, headless: false, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, userAgent: UA, acceptDownloads: true,
    args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  await ctx.addInitScript(() => {
    window.__comp = []; window.__persist = 0; window.__cancelar = false;
    navigator.canShare = (d) => !!d?.files?.length;
    navigator.share = async (d) => {
      if (!navigator.userActivation.isActive) throw new DOMException('sin toque', 'NotAllowedError');
      if (window.__cancelar) throw new DOMException('cancelado', 'AbortError');
      window.__comp.push({ nombre: d.files[0].name, tam: d.files[0].size });
    };
    if (navigator.storage) navigator.storage.persist = async () => { window.__persist++; return true; };
    delete window.showSaveFilePicker;
  });
  let page = ctx.pages()[0] || await ctx.newPage();
  const errores = [];
  const vigilar = (p) => { p.on('pageerror', (e) => errores.push('pageerror: ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') errores.push('consola: ' + m.text()); }); };
  vigilar(page);
  const H = (fn, a) => page.evaluate(fn, a);
  const foto = async (n) => { if (CAPT) await page.screenshot({ path: path.join(CAPT, n + '.png') }); };
  const listo = () => page.waitForFunction(() => window.__htmlcad?.tListo);
  try {
    await page.goto(URL_WEB); await listo();
    console.log('Versión web con la identificación de un iPhone');
    ok(await H(() => document.documentElement.classList.contains('ios') && !document.querySelector('#entrada').hasAttribute('accept')), 'El selector no filtra por extensión');
    await H(() => document.querySelector('#entrada').addEventListener('click', (e) => e.preventDefault(), { once: true }));
    await page.tap('#bAbrir'); await page.waitForTimeout(1800);
    ok(await H(() => !document.querySelector('#vacio .sin-selector') && !/no permite abrir/.test(document.querySelector('#aviso').textContent)), 'No sale el aviso de que el visor no abre archivos');

    await page.setInputFiles('#entrada', path.join(MUESTRAS, 'civil3d_prueba.dwg'));
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 1, null, { timeout: 60000 });
    ok(await H(() => /^DWG/.test(window.__htmlcad.E.archivos[0].a.formato) && window.__htmlcad.E.archivos[0].a.capas.length > 0), 'Abre un DWG');
    await foto('iphone-dwg');

    await page.tap('#bExportar');
    await page.waitForSelector('dialog');
    const letra = await H(() => [...document.querySelectorAll('dialog input:not([type=checkbox]):not([type=radio]), dialog select, #config select')].map((e) => parseFloat(getComputedStyle(e).fontSize)));
    ok(letra.length > 3 && letra.every((x) => x >= 16), `Campos con letra de 16 px o más (${letra.length} campos)`);
    ok(await H(() => { const d = document.querySelector('dialog'); return d.scrollWidth <= d.clientWidth; }), 'El cuadro de exportar cabe a lo ancho');
    await foto('iphone-exportar');
    await page.locator('dialog button.principal').tap();
    await page.waitForSelector('#coOk');
    await foto('iphone-guardar');
    await H(() => { window.__cancelar = true; });
    await page.tap('#coOk'); await page.waitForTimeout(200);
    ok(await H(() => !!document.querySelector('#coOk') && !document.querySelector('#coErr').textContent), 'Si se cancela el menú de compartir, el archivo sigue preparado');
    await H(() => { window.__cancelar = false; });
    await page.tap('#coOk'); await page.waitForFunction(() => !document.querySelector('dialog'));
    const comp = await H(() => ({ c: window.__comp, u: window.__htmlcad.ultimaExportacion }));
    ok(comp.c.length === 1 && comp.c[0].tam === comp.u?.bytes && comp.c[0].nombre === comp.u.nombre, `Exportar guarda con el menú de compartir (${comp.c[0]?.nombre}, ${comp.c[0]?.tam} bytes)`);

    // el escritor de DWG va en un archivo aparte: el HTML no lo lleva dentro
    ok(await H(() => !document.querySelector('#mod-escritor-dwg').textContent), 'El módulo que guarda en DWG no va dentro de la página web');
    const guardarDwg = async () => {
      const n = await H(() => window.__comp.length);
      await page.tap('#bExportar'); await page.waitForSelector('dialog');
      await page.selectOption('#exFmt', 'dwg'); await page.check('#exCogo');
      await foto('iphone-exportar-dwg');
      const cabe = await H(() => { const d = document.querySelector('dialog'); return d.scrollWidth <= d.clientWidth; });
      await page.locator('dialog button.principal').tap();
      await page.waitForSelector('#coOk', { timeout: 30000 }); await page.tap('#coOk');
      await page.waitForFunction((n) => window.__comp.length > n, n);
      return { cabe, ...await H(() => window.__comp.at(-1)) };
    };
    const gd = await guardarDwg();
    ok(gd.cabe && /\.dwg$/.test(gd.nombre) && gd.tam > 20000, `Guarda en DWG (${gd.nombre}, ${gd.tam} bytes)`);

    await page.setInputFiles('#entrada', path.join(MUESTRAS, 'puntos_PENZD.csv'));
    await page.waitForSelector('dialog .previa th select');
    const roles = await H(() => [...document.querySelectorAll('dialog .previa th select')].map((e) => Math.round(e.getBoundingClientRect().width)));
    await foto('iphone-puntos');
    ok(roles.length >= 5 && roles.every((w) => w >= 50), `Al abrir puntos se lee el papel de cada columna (${roles.join(', ')} px)`);
    await H(() => document.querySelector('dialog').close());

    await H(() => window.__htmlcad.Notas.guardar({ fecha: new Date().toISOString(), origen: 'dibujo', x: 1, y: 2, z: 3, codigo: 'IOS', texto: 'prueba', fotos: [] }));
    ok(await H(() => window.__persist > 0), 'Al guardar una nota se pide almacenamiento permanente');
    await page.tap('#bNotas'); await page.waitForSelector('dialog .menu-notas');
    ok(/Safari puede borrarlas/.test(await H(() => document.querySelector('dialog').textContent)), 'El menú de notas avisa de que Safari puede borrarlas');
    await H(() => document.querySelector('dialog').close());

    console.log('Sin cobertura');
    await page.waitForFunction(() => navigator.serviceWorker.ready.then((r) => r.active?.state === 'activated'), null, { timeout: 15000 });
    await new Promise((s) => { servidor.closeAllConnections(); servidor.close(s); });
    await page.close(); page = await ctx.newPage(); vigilar(page);
    await page.goto(URL_WEB); await listo();
    ok(await H(() => window.__htmlcad.version) === require('../fuente/package.json').version, 'Con el servidor apagado, se abre desde la copia del dispositivo');
    ok((await H(() => window.__htmlcad.Notas.listar())).some((n) => n.codigo === 'IOS'), 'La nota sigue guardada');
    await page.setInputFiles('#entrada', path.join(MUESTRAS, 'civil3d_prueba.dwg'));
    await page.waitForFunction(() => window.__htmlcad.E.archivos.some((x) => /dwg$/i.test(x.a.nombre)), null, { timeout: 60000 });
    ok(true, 'También sin red abre un DWG');
    ok((await guardarDwg()).tam > 20000, 'Y lo guarda en DWG');

    console.log('Actualización');
    const puerto = +new URL(URL_WEB).port;
    await new Promise((s) => servidor.listen(puerto, '127.0.0.1', s));
    for (const f of ['index.html', 'sw.js']) { const p = path.join(raiz, f); fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(f === 'sw.js' ? /'\d[^']*'/ : '<html lang="es"', f === 'sw.js' ? "'nueva'" : '<html lang="es" data-nueva')); }
    await page.close(); page = await ctx.newPage(); vigilar(page);
    await page.goto(URL_WEB); await listo();
    const nueva = () => H(() => 'nueva' in document.documentElement.dataset);
    ok(!await nueva(), 'La primera vez abre la versión que tenía');
    await page.waitForFunction(() => /versión nueva/.test(document.querySelector('#aviso').textContent), null, { timeout: 15000 });
    ok(true, 'Avisa de que hay una versión nueva, sin cambiarla con la página abierta');
    await page.close(); page = await ctx.newPage(); vigilar(page); await page.waitForTimeout(500);
    await page.goto(URL_WEB); await listo();
    ok(await nueva(), 'Al cerrar y volver a abrir usa la nueva');
    await page.waitForTimeout(300);
    ok((await H(() => caches.keys())).filter((k) => k.startsWith('htmlcad-web-')).length === 1, 'La copia de la versión anterior se borra');
    ok((await H(() => window.__htmlcad.Notas.listar())).some((n) => n.codigo === 'IOS'), 'Las notas se conservan al actualizar');

    console.log('HTML único');
    await page.goto(pathToFileURL(path.join(TRABAJO, 'salida', 'HTMLCAD.html')).href); await listo();
    ok(await H(() => !document.querySelector('link[rel=manifest]')), 'El HTML único no lleva nada de la versión web');
    ok(errores.filter((e) => !/ERR_CONNECTION_REFUSED|Failed to load resource/.test(e)).length === 0, 'Sin errores en la consola' + (errores.length ? ': ' + errores.join(' | ') : ''));
  } catch (e) { console.error(e); fallos++; } finally {
    await ctx.close(); servidor.close(); fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(fallos ? `\n${fallos} fallo(s)` : '\nTodo correcto');
  process.exit(fallos ? 1 : 0);
})();
