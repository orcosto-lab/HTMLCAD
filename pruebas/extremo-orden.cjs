// Prueba de extremo a extremo del orden de la lista de archivos del panel (V0.7.2) sobre el HTML compilado, en un navegador Chromium.
// Uso: node pruebas/extremo-orden.cjs [--capturas carpeta]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const { TRABAJO, NAVEGADOR, chromium } = require('./entorno.cjs');
const HTML = path.join(TRABAJO, 'salida', 'HTMLCAD.html');
const MUESTRAS = path.join(__dirname, 'muestras');
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const CAPT = arg('--capturas');

let fallos = 0;
const ok = (cond, txt) => { console.log((cond ? '  ✔ ' : '  ✘ ') + txt); if (!cond) fallos++; };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-e2e-'));
  // copias con nombres y fechas conocidos: el nombre «P10» debe ir detrás de «p2» (orden natural, sin mayúsculas).
  // Nombres sin acentos: Chrome en Linux no abre con setInputFiles una ruta con acentos (fallo de la prueba, no de HTMLCAD)
  const copias = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-orden-'));
  const datos = [
    ['P10 terreno.dxf', 'terreno_R12.dxf', '2024-05-01'],
    ['p2 terreno.geojson', 'terreno.geojson', '2026-01-15'],
    ['Arbol.gpx', 'terreno.gpx', '2020-03-10'],
    ['zona.kml', 'terreno.kml', '2025-07-20'],
  ];
  const rutas = datos.map(([nombre, origen, fecha]) => {
    const r = path.join(copias, nombre);
    fs.copyFileSync(path.join(MUESTRAS, origen), r);
    const t = new Date(fecha + 'T12:00:00Z'); fs.utimesSync(r, t, t);
    return r;
  });
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: NAVEGADOR, headless: false, viewport: { width: 1400, height: 900 },
    args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errores.push('consola: ' + m.text()); });
  const foto = async (n) => { if (CAPT) await page.screenshot({ path: path.join(CAPT, n + '.png') }); };
  const H = (fn, a) => page.evaluate(fn, a);
  const lista = () => page.$$eval('#capas .archivo .arch-nombre', (els) => els.map((e) => e.textContent.replace(/ •$/, '')));
  const ordenar = async (por, desc) => {
    await page.selectOption('#ordenPor', por);
    if ((await page.textContent('#ordenSentido') === '↓') !== desc) await page.click('#ordenSentido');
    return lista();
  };
  try {
    await page.goto(pathToFileURL(HTML).href);
    await page.waitForFunction(() => window.__htmlcad?.tListo);
    ok(await page.isHidden('#ordenArch'), 'Sin archivos no se ve el control de orden');
    await page.setInputFiles('#entrada', rutas[0]);
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 1);
    ok(await page.isHidden('#ordenArch'), 'Con un solo archivo tampoco');
    await page.setInputFiles('#entrada', rutas.slice(1));
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 4);
    ok(await page.isVisible('#ordenArch'), 'Con dos o más archivos se ve el control de orden');
    const llegada = datos.map((d) => d[0]);
    const nombresE = () => H(() => window.__htmlcad.E.archivos.map((x) => x.a.nombre));

    ok(igual(await lista(), llegada) && await page.textContent('#ordenSentido') === '↑', 'Por defecto: orden de llegada ascendente');
    ok(igual(await ordenar('llegada', true), [...llegada].reverse()), 'Llegada descendente: primero el último');
    ok(igual(await ordenar('nombre', false), ['Arbol.gpx', 'p2 terreno.geojson', 'P10 terreno.dxf', 'zona.kml']), 'Nombre ascendente: natural (p2 antes que P10), sin distinguir mayúsculas');
    ok(igual(await ordenar('nombre', true), ['zona.kml', 'P10 terreno.dxf', 'p2 terreno.geojson', 'Arbol.gpx']), 'Nombre descendente');
    ok(igual(await ordenar('fecha', false), ['Arbol.gpx', 'P10 terreno.dxf', 'zona.kml', 'p2 terreno.geojson']), 'Fecha del archivo ascendente');
    ok(igual(await ordenar('fecha', true), ['p2 terreno.geojson', 'zona.kml', 'P10 terreno.dxf', 'Arbol.gpx']), 'Fecha del archivo descendente');

    // recuentos calculados aquí, aparte del código del panel
    const tot = await H(() => window.__htmlcad.E.archivos.map((x) => {
      let p = 0, e = 0;
      for (const c of x.a.capas) { const q = c.puntos.xyz.length / 3; p += q; e += q + c.lineas.length + c.poligonos.length + c.textos.length + (c.tin ? c.tin.tri.length / 3 : 0); }
      return { n: x.a.nombre, p, e, f: x.a.formato };
    }));
    const esperado = (k, d) => tot.map((t, i) => ({ ...t, i })).sort((a, b) => (d ? -1 : 1) * (a[k] - b[k]) || a.i - b.i).map((t) => t.n);
    ok(new Set(tot.map((t) => t.p)).size > 1 && new Set(tot.map((t) => t.e)).size > 1, 'Las muestras tienen recuentos distintos (la prueba distingue)');
    ok(igual(await ordenar('puntos', false), esperado('p', false)), 'Nº de puntos ascendente');
    ok(igual(await ordenar('puntos', true), esperado('p', true)), 'Nº de puntos descendente');
    ok(igual(await ordenar('elementos', false), esperado('e', false)), 'Nº de elementos ascendente');
    ok(igual(await ordenar('elementos', true), esperado('e', true)), 'Nº de elementos descendente');
    const porFormato = [...tot].sort((a, b) => a.f.localeCompare(b.f, 'es') || a.n.localeCompare(b.n, 'es', { numeric: true, sensitivity: 'base' })).map((t) => t.n);
    ok(igual(await ordenar('formato', false), porFormato), 'Formato ascendente');
    ok(igual(await ordenar('formato', true), [...porFormato].reverse()), 'Formato descendente');
    ok(/más reciente|de más a menos|de la Z a la A|primero el último/.test(await page.getAttribute('#ordenSentido', 'title')), 'El botón explica el sentido');
    ok(igual(await nombresE(), llegada), 'Ordenar no cambia el orden interno (vista automática, dibujo y exportación)');

    // el orden se recuerda y se aplica a lo que llega después; lo que no tiene fecha va al final
    await ordenar('fecha', true);
    await page.reload();
    await page.waitForFunction(() => window.__htmlcad?.tListo);
    ok(await page.inputValue('#ordenPor') === 'fecha' && await page.textContent('#ordenSentido') === '↓', 'La elección se recuerda al volver a abrir');
    await page.setInputFiles('#entrada', rutas);
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 4);
    ok(igual(await lista(), ['p2 terreno.geojson', 'zona.kml', 'P10 terreno.dxf', 'Arbol.gpx']), 'Los archivos que llegan se colocan solos en su sitio');
    await H(() => { const E = window.__htmlcad.E; E.archivos[1].fecha = undefined; });
    await page.click('#ordenSentido');
    const sinFecha = await lista();
    ok(sinFecha[3] === 'p2 terreno.geojson' && igual(sinFecha.slice(0, 3), ['Arbol.gpx', 'P10 terreno.dxf', 'zona.kml']), 'Sin fecha (anotaciones, mediciones) va al final también en ascendente');

    // los botones del panel siguen yendo al archivo correcto con la lista reordenada
    await ordenar('nombre', true);
    await page.click('.archivo:first-child [data-acc="quitar"]');
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 3);
    ok(!(await nombresE()).includes('zona.kml') && igual(await lista(), ['P10 terreno.dxf', 'p2 terreno.geojson', 'Arbol.gpx']), 'Cerrar el primero de la lista cierra ese archivo');
    await foto('orden');

    // midiendo, el control no se ve
    await page.click('#bMedir').catch(() => {});
    if (await page.isVisible('#medida')) ok(await page.isHidden('#ordenArch'), 'Al medir no se ve el control de orden');
    ok(!errores.length, 'Sin errores en la consola' + (errores.length ? ': ' + errores.join(' | ') : ''));
  } catch (e) {
    console.error(e); fallos++;
  } finally {
    await ctx.close();
  }
  console.log(fallos ? `\n${fallos} fallo(s)` : '\nTodo correcto');
  process.exit(fallos ? 1 : 0);
})();
