// Abre cada DWG por separado en el HTML compilado (navegador sin ventana), lo encuadra como al abrirlo y guarda
// una captura. Informa del formato, la caja del encuadre, los percentiles de las coordenadas y los avisos.
// Sirve para ver cómo se muestra un DWG sin abrirlo a mano.
// Uso: node pruebas/herramientas/capturar-dwg.cjs archivo.dwg|carpeta [...] [--capturas carpeta]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const { TRABAJO, NAVEGADOR, chromium } = require('../entorno.cjs');
const HTML = path.join(TRABAJO, 'salida', 'HTMLCAD.html');

const args = process.argv.slice(2), ic = args.indexOf('--capturas');
const CAPT = ic >= 0 ? args.splice(ic, 2)[1] : null;
const archivos = [];
for (const a of args) {
  if (fs.statSync(a).isDirectory()) archivos.push(...fs.readdirSync(a).filter((f) => /\.dwg$/i.test(f)).map((f) => path.join(a, f)));
  else archivos.push(a);
}
if (!archivos.length) { console.error('Uso: node pruebas/herramientas/capturar-dwg.cjs archivo.dwg|carpeta [...] [--capturas carpeta]'); process.exit(1); }
if (CAPT) fs.mkdirSync(CAPT, { recursive: true });

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-captura-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: NAVEGADOR, headless: false, viewport: { width: 1400, height: 900 },
    args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  try {
    for (const [n, f] of archivos.entries()) {
      const errores = [], alError = (m) => { if (m.type() === 'error') errores.push(m.text()); };
      page.on('console', alError);
      await page.goto(pathToFileURL(HTML).href);
      await page.waitForFunction(() => window.__htmlcad?.tListo);
      const t0 = Date.now();
      await page.setInputFiles('#entrada', f);
      await page.waitForFunction(() => window.__htmlcad.E.archivos.length >= 1 || document.querySelector('#aviso.error'), null, { timeout: 300000 }).catch(() => {});
      const ms = Date.now() - t0;
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const H = window.__htmlcad, e = H.E.archivos[0];
        if (!e) return null;
        const xs = [], ys = [];
        const add = (a) => { for (let i = 0; i + 1 < a.length; i += 3) { xs.push(a[i]); ys.push(a[i + 1]); } };
        for (const c of e.a.capas) { add(c.puntos.xyz); c.lineas.forEach((l) => add(l.xyz)); c.poligonos.forEach((p) => p.anillos.forEach(add)); c.textos.forEach((t) => add([t.x, t.y, 0])); if (c.tin) add(c.tin.xyz); }
        const q = (v, ps) => { const s = Float64Array.from(v.filter(Number.isFinite)).sort(); return ps.map((p) => s.length ? Math.round(s[Math.round(p * (s.length - 1))]) : null); };
        const b = H.visor.caja();
        return {
          formato: e.a.formato, unidades: e.a.meta?.unidades, capas: e.a.capas.length, vertices: xs.length,
          px: q(xs, [0, 0.01, 0.5, 0.99, 1]), py: q(ys, [0, 0.01, 0.5, 0.99, 1]),
          encuadre: b.isEmpty() ? null : [Math.round(b.max.x - b.min.x), Math.round(b.max.y - b.min.y)],
          avisos: e.a.avisos, msg: document.querySelector('#msg')?.textContent || '',
        };
      });
      const nombre = `${String(n + 1).padStart(2, '0')}-${path.basename(f, path.extname(f)).replace(/[^\w.-]+/g, '_').slice(0, 40)}.png`;
      if (CAPT) await page.screenshot({ path: path.join(CAPT, nombre) });
      console.log(`\n${path.basename(f)} (${ms} ms)${CAPT ? ' → ' + nombre : ''}`);
      if (!r) { console.log('  no se abrió: ' + (await page.evaluate(() => document.querySelector('#aviso')?.textContent || ''))); }
      else {
        console.log(`  ${r.formato}, unidades ${r.unidades || '?'}, ${r.capas} capas, ${r.vertices} vértices`);
        console.log(`  X percentiles 0/1/50/99/100: ${r.px.join(' / ')}`);
        console.log(`  Y percentiles 0/1/50/99/100: ${r.py.join(' / ')}`);
        console.log(`  encuadre (unidades del dibujo): ${r.encuadre ? r.encuadre.join(' × ') : 'vacío'}`);
        for (const a of r.avisos) console.log('  ⚠ ' + a);
      }
      if (errores.length) console.log('  errores de consola: ' + errores.join(' | '));
      page.off('console', alError);
    }
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();
