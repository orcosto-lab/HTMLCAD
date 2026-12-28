// Mide el arranque de HTMLCAD abierto con doble clic (file://) y lo que cuesta descomprimir un módulo inerte.
// Compara el HTML sin módulos con las variantes de prueba (node construir.mjs --bloque-prueba=MB).
// Uso: node pruebas/medir-arranque.cjs [repeticiones]
// Variables opcionales: ver entorno.cjs.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const { TRABAJO, NAVEGADOR, chromium } = require('./entorno.cjs');
const REP = Number(process.argv[2] || 3);

const salida = path.join(TRABAJO, 'salida');
const archivos = fs.readdirSync(salida).filter((f) => /^HTMLCAD(-prueba-\d+MB)?\.html$/.test(f))
  .sort((a, b) => (+(a.match(/(\d+)MB/) || [0, 0])[1]) - (+(b.match(/(\d+)MB/) || [0, 0])[1]));
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const ms = (v) => (v == null ? '—' : Math.round(v) + ' ms');

(async () => {
  const filas = [];
  for (const f of archivos) {
    const ruta = path.join(salida, f), mb = fs.statSync(ruta).size / 1048576;
    const r = { listo: [], dcl: [], load: [], modulo: [] };
    for (let i = 0; i < REP; i++) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-med-'));
      const ctx = await chromium.launchPersistentContext(dir, {
        executablePath: NAVEGADOR, headless: false, viewport: { width: 1300, height: 800 },
        args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
      });
      try {
        const page = ctx.pages()[0] || await ctx.newPage();
        const errores = [];
        page.on('pageerror', (e) => errores.push(e.message));
        await page.goto(pathToFileURL(ruta).href, { waitUntil: 'load', timeout: 180000 });
        await page.waitForFunction(() => window.__htmlcad && window.__htmlcad.tListo, null, { timeout: 60000 });
        const t = await page.evaluate(async () => {
          const nav = performance.getEntriesByType('navigation')[0];
          const h = window.__htmlcad, mods = h.listarModulos();
          let modulo = null, bytes = null;
          if (mods.length) { const t0 = performance.now(); const b = await h.cargarModulo(mods[0].id); modulo = performance.now() - t0; bytes = b.length; }
          return { listo: h.tListo, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, modulo, bytes, esperado: mods[0]?.tam ?? null };
        });
        if (errores.length) throw new Error('Errores en la página: ' + errores.join(' | '));
        if (t.bytes !== t.esperado) throw new Error(`El módulo descomprimido mide ${t.bytes} B y debía medir ${t.esperado} B`);
        for (const k of ['listo', 'dcl', 'load']) r[k].push(t[k]);
        if (t.modulo != null) r.modulo.push(t.modulo);
      } finally {
        await ctx.close();
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    filas.push({ f, mb, listo: med(r.listo), dcl: med(r.dcl), load: med(r.load), modulo: r.modulo.length ? med(r.modulo) : null });
    console.log(`${f}: ${mb.toFixed(1)} MB · primer fotograma ${ms(med(r.listo))} · DOMContentLoaded ${ms(med(r.dcl))} · load ${ms(med(r.load))} · descomprimir módulo ${r.modulo.length ? ms(med(r.modulo)) : '—'}  [${r.listo.map(Math.round).join('/')}]`);
  }
  console.log('\n| Archivo | Tamaño | Primer fotograma | DOMContentLoaded | load | Descomprimir módulo |\n| --- | --- | --- | --- | --- | --- |');
  for (const x of filas) console.log(`| ${x.f} | ${x.mb.toFixed(1)} MB | ${ms(x.listo)} | ${ms(x.dcl)} | ${ms(x.load)} | ${ms(x.modulo)} |`);
  console.log(`\nMedianas de ${REP} aperturas, cada una con un perfil de navegador nuevo (sin caché). Brave sin ventana, WebGL por software (SwiftShader).`);
})().catch((e) => { console.error(e); process.exit(1); });
