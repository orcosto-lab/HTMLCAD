// Prueba de extremo a extremo de la lectura de DWG (fase 3) sobre el HTML compilado, en un navegador Chromium.
// Uso: node pruebas/extremo-dwg.cjs [--capturas carpeta]
// DWG reales opcionales (no se copian al proyecto): variable HTMLCAD_DWG=carpeta1;carpeta2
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

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-dwg-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: NAVEGADOR, headless: false, viewport: { width: 1400, height: 900 },
    args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  await ctx.addInitScript(() => { window.showSaveFilePicker = undefined; }); // guardar como descarga
  const page = ctx.pages()[0] || await ctx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errores.push('consola: ' + m.text()); });
  const foto = async (n) => { if (CAPT) await page.screenshot({ path: path.join(CAPT, n + '.png') }); };
  const H = (fn, a) => page.evaluate(fn, a);
  const abrirYEsperar = async (archivo, n, ms = 300000) => {
    const t0 = Date.now();
    await page.setInputFiles('#entrada', archivo);
    await page.waitForFunction((n) => window.__htmlcad.E.archivos.length >= n || document.querySelector('.aviso.error, #aviso.error'), n, { timeout: ms });
    return Date.now() - t0;
  };
  try {
    await page.goto(pathToFileURL(HTML).href);
    await page.waitForFunction(() => window.__htmlcad?.tListo);
    ok(await H(() => window.__htmlcad.listarModulos().map((m) => m.id).join()) === 'libredwg-wasm,libredwg-js,geotiff-js,escritor-dwg', 'El HTML lleva los lectores de DWG y de GeoTIFF como módulos inertes');

    const ms = await abrirYEsperar(path.join(MUESTRAS, 'civil3d_prueba.dwg'), 1, 60000);
    const a = await H(() => { const e = window.__htmlcad.E.archivos[0]; return e && { f: e.a.formato, capas: e.a.capas.map((c) => c.nombre), msg: document.querySelector('#msg').textContent }; });
    ok(a && a.f === 'DWG 2004' && a.capas.includes('C-EJE') && a.capas.includes('SOMBREADO'), `DWG de Civil 3D abierto en ${ms} ms: ${a && a.f}, capas ${a && a.capas.join(', ')}`);
    ok(a && !/sin trabajador/.test(a.msg), 'Leído en segundo plano (trabajador): ' + (a && a.msg));
    // puntos COGO leídos del AECC_POINT_NODE con el WASM propio (también en el trabajador del navegador) y su tabla
    await page.click('#bTabla');
    await page.click('.archivo[data-id="1"] .arch-nombre');
    const cg = await H(() => {
      const c = window.__htmlcad.E.archivos[0].a.capas.find((x) => x.nombre === 'Puntos COGO');
      return c && { nodo: window.__htmlcad.E.archivos[0].a.avisos.some((t) => /^25 puntos COGO .* leídos del dibujo/.test(t)), n: c.puntos.xyz.length / 3, p1: [...c.puntos.xyz.slice(0, 3)], cab: [...document.querySelectorAll('#tabla thead th')].map((x) => x.textContent).join('|') };
    });
    ok(cg && cg.nodo && cg.n === 25 && cg.p1.join() === '440000,4474000,600' && /^#\|Punto\|E \(X\)\|N \(Y\)\|Z\|Código\|/.test(cg.cab),
      `Capa «Puntos COGO» con ${cg && cg.n} puntos leídos de sus datos propios (punto 1 en ${cg && cg.p1.join(', ')}); tabla: ${cg && cg.cab.replace(/\|/g, ' | ')}`);
    await page.click('#bTabla');
    await H(() => window.__htmlcad.visor.ajustarA([...window.__htmlcad.visor.capas.keys()].filter((k) => k.startsWith('1:'))));
    await foto('21-dwg-civil3d');
    // deslizador del relleno: 0 = sin relleno; 60 = más opaco
    const rellenos = () => H(() => { const r = []; for (const { grupo } of window.__htmlcad.visor.capas.values()) grupo.traverse((o) => { if (o.userData.relleno) r.push([o.visible, o.material.opacity]); }); return r; });
    const r22 = await rellenos();
    await page.click('#bConfig');
    await page.fill('#opRelleno', '0'); await page.dispatchEvent('#opRelleno', 'input');
    const r0 = await rellenos();
    await foto('23-dwg-sin-relleno');
    await page.fill('#opRelleno', '60'); await page.dispatchEvent('#opRelleno', 'input');
    const r60 = await rellenos();
    ok(r22.length > 0 && r22.every(([v, o]) => v && Math.abs(o - 0.22) < 1e-9) && r0.every(([v]) => !v) && r60.every(([v, o]) => v && Math.abs(o - 0.6) < 1e-9),
      `Sombreados con relleno; el deslizador lo quita en 0 % y lo pone opaco al 60 % (${r22.length} rellenos)`);
    await foto('24-dwg-relleno-60');
    await page.fill('#opRelleno', '22'); await page.dispatchEvent('#opRelleno', 'input');
    await page.keyboard.press('Escape');

    // guardar en DWG: los COGO vuelven a salir como COGO; se abre lo descargado
    await page.click('#bExportar');
    await page.selectOption('#exFmt', 'dwg');
    const op1 = await H(() => [document.querySelector('#exCogoL').hidden, document.querySelector('#exNum').closest('label').hidden, document.querySelector('#exCogoE').hidden]);
    await page.check('#exCogo');
    const op2 = await H(() => [document.querySelector('#exCogoE').hidden, document.querySelector('#exNum').closest('label').hidden, document.querySelector('#exBlq').closest('label').hidden, ...['#exCgNom', '#exCgAlt', '#exCgAspa', '#exCgDes', '#exCgHue'].map((q) => document.querySelector(q).value), document.querySelector('#exCgCota').checked]);
    const gr = await H(() => ['#exGruCod', '#exGruOri'].map((q) => { const x = document.querySelector(q); return [x.checked, x.closest('label').hidden].join(); }));
    ok(gr.join('/') === 'true,false/true,false', `Con puntos COGO salen las dos casillas de los grupos de puntos, marcadas (${gr.join('/')})`);
    await foto('27-exportar-dwg');
    ok(op1.join() === 'false,false,true' && op2.join() === 'false,true,true,Topografia,0.3,0.3,0.05,0.01,true', `Exportar a DWG: con puntos COGO sale su estilo en vez de los textos y el bloque (${op2.join()})`);
    const [desc] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('dialog[open] #exOk')]);
    const guardado = path.join(dir, 'guardado.dwg');
    await desc.saveAs(guardado);
    const antes = await H(() => window.__htmlcad.E.archivos[0].a.capas.find((c) => c.nombre === 'Puntos COGO').puntos.attr.map((p) => p.punto + p.codigo).join());
    await abrirYEsperar(guardado, 2, 60000);
    const vuelta = await H(() => { const a = window.__htmlcad.E.archivos[1].a; return { f: a.formato, p: a.capas.find((c) => c.nombre === 'Puntos COGO')?.puntos.attr.map((p) => p.punto + p.codigo).join(), capas: a.capas.map((c) => c.nombre), g: a.meta.grupos?.map((q) => q.nombre + q.numeros.length).join() }; });
    ok(desc.suggestedFilename() === 'civil3d_prueba.dwg' && vuelta.f === 'DWG 2018' && vuelta.p === antes && vuelta.capas.includes('C-EJE') && vuelta.g === 'TERRENO_PRUEBA_puntos25', `DWG guardado y vuelto a abrir: ${vuelta.f}, los mismos 25 puntos COGO, su grupo y las capas ${vuelta.capas.join(', ')}`);
    await foto('28-dwg-guardado');

    // plegar y desplegar la lista de capas de un archivo (no cambia lo que se ve)
    const lista = () => H(() => { const d = document.querySelector('.archivo'); return { oculta: d.querySelector('ul').hidden, flecha: d.querySelector('[data-acc=plegar]').textContent, vis: window.__htmlcad.E.archivos[0].a.capas.every((c) => c.visible) }; });
    await page.click('.archivo [data-acc=plegar]'); const l1 = await lista();
    await foto('25-dwg-plegado');
    await page.click('.archivo [data-acc=plegar]'); const l2 = await lista();
    ok(l1.oculta && l1.flecha === '▸' && l1.vis && !l2.oculta && l2.flecha === '▾' && l2.vis, 'El botón ▾/▸ pliega y despliega las capas del archivo sin ocultarlas en el dibujo');

    // un dibujo sin sistema que dice estar en milímetros: hay que confirmar las unidades
    const enMm = path.join(dir, 'mm.dxf');
    fs.writeFileSync(enMm, ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', ...[0, 0.8].flatMap((x) => ['0', 'POINT', '8', 'P', '10', String(500 + x), '20', '700', '30', '5']), '0', 'ENDSEC', '0', 'EOF'].join('\r\n'));
    await H(() => { for (const e of window.__htmlcad.E.archivos) for (const c of e.a.capas) c.visible = false; });
    const nAntes = await H(() => window.__htmlcad.E.archivos.length);
    await abrirYEsperar(enMm, nAntes + 1, 60000);
    await H(() => { window.__htmlcad.E.sel = null; window.__htmlcad.E.vista = null; });
    const sacar = async (u) => {
      await page.click('#bExportar'); await page.selectOption('#exFmt', 'dxf'); await page.check('#exUnir');
      await page.selectOption('dialog[open] #exCrs select', 'local').catch(() => {});
      await page.click('dialog[open] #exOk');
      const err = await page.textContent('#exErr');
      await page.selectOption('#exUnid', u);
      if (u === 'metros') await foto('29-exportar-unidades');
      const [q] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('dialog[open] #exOk')]);
      const sal = path.join(dir, u + '.dxf'); await q.saveAs(sal);
      return [err, (fs.readFileSync(sal, 'latin1').match(/\r\nPOINT\r\n/g) || []).length];
    };
    const [m1, m2] = [await sacar('metros'), await sacar('archivo')];
    ok(/^Elige en qué unidades/.test(m1[0]) && m1[1] === 2 && m2[1] === 1, `Dibujo que dice estar en milímetros: pide las unidades («${m1[0]}»); a 0,8 quedan ${m1[1]} puntos en metros y ${m2[1]} en milímetros`);
    // cada formato sale por la ventana, sin errores (el aviso de «sin sistema» no cuenta: se le pone uno a la vista)
    await H(() => { window.__htmlcad.E.vista = { fam: 'etrs', zona: 30 }; });
    const salidas = [];
    for (const f of ['csv', 'dxf', 'dwg', 'kmz', 'kml', 'geojson', 'landxml', 'shp']) {
      await page.click('#bExportar'); await page.selectOption('#exFmt', f);
      const [q] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), page.click('dialog[open] #exOk')]);
      salidas.push(q ? q.suggestedFilename() : `${f}: ${await page.textContent('#aviso')}`);
    }
    ok(salidas.every((q) => /^htmlcad\.\w+$/.test(q)), `Se exporta en todos los formatos: ${salidas.join(', ')}`);
    for (const d of (process.env.HTMLCAD_DWG || '').split(';').filter(Boolean)) {
      for (const f of fs.readdirSync(d).filter((x) => /\.dwg$/i.test(x))) {
        const n = await H(() => window.__htmlcad.E.archivos.length);
        const t = await abrirYEsperar(path.join(d, f), n + 1);
        const r = await H((n) => { const e = window.__htmlcad.E.archivos[n]; return e && { f: e.a.formato, n: e.a.capas.reduce((s, c) => s + c.puntos.xyz.length / 3 + c.lineas.length + c.poligonos.length + c.textos.length, 0) }; }, n);
        ok(r && r.n > 0, `${f}: ${r ? r.f + ', ' + r.n + ' elementos' : 'no se abrió'} (${t} ms)`);
        // encuadre del archivo: sin los elementos sueltos, ningún plano real mide más de 5 km
        const e = await H((n) => { const H = window.__htmlcad, ent = H.E.archivos[n], k = ent.a.capas.map((_, i) => ent.id + ':' + i);
          H.visor.ajustarA(k); const b = H.visor.caja(k); const av = ent.a.avisos.find((t) => /muy lejos/.test(t));
          return { ancho: b.max.x - b.min.x, alto: b.max.y - b.min.y, sueltos: av ? +av.split(' ')[0] : 0 }; }, n);
        const mm = /mil[ií]metros/.test(await H((n) => window.__htmlcad.E.archivos[n].a.meta?.unidades || '', n)) ? 1000 : 1;
        ok(Math.max(e.ancho, e.alto) / mm < 5000, `  encuadre de ${Math.round(e.ancho / mm)} × ${Math.round(e.alto / mm)} m${e.sueltos ? `, ${e.sueltos} elementos sueltos fuera` : ''}`);
        if (e.sueltos) await foto('26-dwg-' + f.replace(/\W+/g, '_').slice(0, 30));
        await H((n) => { const H = window.__htmlcad, ent = H.E.archivos[n]; ent.a.capas.forEach((c, i) => { c.visible = false; H.visor.visible(ent.id + ':' + i, false); }); }, n);
        await H((n) => window.__htmlcad.E.archivos.slice(n).forEach(() => {}), n);
      }
    }
    await foto('22-dwg-final');
    ok(errores.length === 0, 'Sin errores en la consola' + (errores.length ? ': ' + errores.join(' | ') : ''));
  } catch (e) {
    console.error(e); fallos++;
    await foto('99-error').catch(() => {});
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(fallos ? `\n${fallos} comprobación(es) fallida(s).` : '\nTodo correcto.');
  process.exit(fallos ? 1 : 0);
})();
