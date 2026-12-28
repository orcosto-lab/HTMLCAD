// Prueba de extremo a extremo de SIG y MDT en un navegador Chromium: abre MDT (ASC y GeoTIFF), ortofoto GeoTIFF, Shapefile con sus
// acompañantes, GML de Catastro y un ZIP; consulta la cota del MDT, genera curvas de nivel y exporta a LandXML,
// Shapefile, SVG y PNG, volviendo a abrir lo exportado. Con HTMLCAD_SIG (carpeta) usa además archivos reales
// (MDT05 del IGN, ortofoto PNOA y Catastro): mdt05.tif, orto_jpeg.tif, cp.gml, parcelas.shp (+ .dbf, .prj, .cpg).
// Uso: node pruebas/extremo-sig.cjs [--capturas carpeta]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const { TRABAJO, NAVEGADOR, chromium } = require('./entorno.cjs');
const HTML = path.join(TRABAJO, 'salida', 'HTMLCAD.html');
const MUESTRAS = path.join(__dirname, 'muestras');
const REALES = process.env.HTMLCAD_SIG || '';
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const CAPT = arg('--capturas');

let fallos = 0;
const ok = (cond, txt) => { console.log((cond ? '  ✔ ' : '  ✘ ') + txt); if (!cond) fallos++; };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-sig-'));
  const descargas = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-sigd-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: NAVEGADOR, headless: false, viewport: { width: 1400, height: 860 }, acceptDownloads: true,
    args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  await ctx.addInitScript(() => { delete window.showSaveFilePicker; window.showSaveFilePicker = undefined; });
  const page = ctx.pages()[0] || await ctx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errores.push('consola: ' + m.text()); });
  const foto = async (n) => { if (CAPT) await page.screenshot({ path: path.join(CAPT, n + '.png') }); };
  const H = (f, a) => page.evaluate(f, a);
  const nArch = () => H(() => window.__htmlcad.E.archivos.length);
  const abrirYEsperar = async (files) => {
    const n0 = await nArch();
    await page.setInputFiles('#entrada', files);
    await page.waitForFunction((n) => window.__htmlcad.E.archivos.length > n, n0, { timeout: 60000 });
    await page.waitForTimeout(300);
    return H(() => { const a = window.__htmlcad.E.archivos.at(-1).a; return { nombre: a.nombre, formato: a.formato, crs: a.crs, avisos: a.avisos, capas: a.capas.map((c) => ({ n: c.nombre, p: c.puntos.xyz.length / 3, l: c.lineas.length, g: c.poligonos.length, t: c.tin ? c.tin.tri.length / 3 : 0, img: !!c.imagen, malla: !!c.malla, attr: c.poligonos[0]?.attr || null })) }; });
  };
  const exportarComo = async (fmt, extra = async () => {}) => {
    await page.click('#bExportar');
    await page.waitForSelector('dialog[open] #exOk');
    await page.selectOption('dialog[open] #exFmt', fmt);
    await extra();
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('dialog[open] #exOk')]);
    const destino = path.join(descargas, d.suggestedFilename());
    await d.saveAs(destino);
    await page.waitForTimeout(200);
    return destino;
  };
  try {
    await page.goto(pathToFileURL(HTML).href);
    await page.waitForFunction(() => window.__htmlcad?.tListo);

    // 1) un acompañante solo: aviso, no se abre
    await page.setInputFiles('#entrada', [path.join(MUESTRAS, 'catastro_parcelas.dbf')]);
    await page.waitForTimeout(600);
    ok(await nArch() === 0 && /acompaña/.test(await page.textContent('#aviso')), 'Un .dbf solo no se abre y avisa de que acompaña a otro archivo');

    // 2) ortofoto GeoTIFF: imagen de fondo
    const orto = await abrirYEsperar([path.join(MUESTRAS, 'orto_rgb.tif')]);
    ok(orto.formato === 'GeoTIFF (ortofoto)' && orto.capas[0].img && orto.crs.fam === 'etrs', `Ortofoto GeoTIFF: capa de imagen en ${orto.crs.fam} ${orto.crs.zona}`);
    ok(await H(() => document.querySelector('#capas li .cuenta').textContent.includes('ortofoto')), 'El panel marca la capa como ortofoto');

    // 3) MDT en ASC (con su .prj al lado) y en GeoTIFF
    const asc = await abrirYEsperar([path.join(MUESTRAS, 'mdt.asc'), path.join(MUESTRAS, 'mdt.prj')]);
    ok(asc.formato === 'MDT ESRI ASCII Grid' && asc.capas[0].malla && asc.capas[0].t === 600 && asc.crs.zona === 30, `MDT ASC con .prj: ${asc.capas[0].t} triángulos, ETRS89 UTM ${asc.crs.zona}`);
    const tif = await abrirYEsperar([path.join(MUESTRAS, 'mdt.tif')]);
    ok(tif.formato === 'GeoTIFF (MDT)' && tif.capas[0].t === 600, 'MDT GeoTIFF Float32: misma superficie (600 triángulos)');

    // 4) Shapefile con sus acompañantes, y GML de Catastro
    const shp = await abrirYEsperar(['shp', 'dbf', 'prj', 'cpg', 'shx'].map((e) => path.join(MUESTRAS, 'catastro_parcelas.' + e)));
    ok(shp.formato === 'Shapefile' && shp.capas[0].g === 6 && shp.capas[0].attr?.nationalCa === '7060505VK4776A' && shp.crs.zona === 30, `Shapefile con .dbf/.prj/.cpg: ${shp.capas[0].g} parcelas con atributos y sistema`);
    // la carpeta entera de un Shapefile, con índices y metadatos de otros programas: se abre una vez y sin errores
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-shp-'));
    for (const e of ['shp', 'dbf', 'prj', 'cpg', 'shx']) fs.copyFileSync(path.join(MUESTRAS, 'catastro_parcelas.' + e), path.join(carpeta, 'catastro_parcelas.' + e));
    fs.writeFileSync(path.join(carpeta, 'catastro_parcelas.sbn'), Buffer.from([0, 0, 0x27, 0x0A, 0, 0, 0, 50]));
    fs.writeFileSync(path.join(carpeta, 'catastro_parcelas.sbx'), Buffer.from([0, 0, 0x27, 0x0A, 0, 0, 0, 50]));
    fs.writeFileSync(path.join(carpeta, 'catastro_parcelas.shp.xml'), '<?xml version="1.0"?><metadata/>');
    await page.evaluate(() => { document.querySelector('#aviso').textContent = ''; });
    const n0 = await nArch();
    await page.setInputFiles('#entrada', fs.readdirSync(carpeta).map((x) => path.join(carpeta, x)));
    await page.waitForFunction((n) => window.__htmlcad.E.archivos.length > n, n0, { timeout: 30000 });
    await page.waitForTimeout(800);
    const aviso = await page.textContent('#aviso');
    ok(await nArch() === n0 + 1 && !/no reconocido|no es un Shapefile/.test(aviso), `Carpeta de Shapefile con .sbn, .sbx y .shp.xml: un solo archivo abierto y sin errores${aviso ? ' (aviso: ' + aviso + ')' : ''}`);
    await H(() => { const W = window.__htmlcad, e = W.E.archivos.at(-1); e.a.formato = 'Shapefile (copia)'; });
    fs.rmSync(carpeta, { recursive: true, force: true });
    const gml = await abrirYEsperar([path.join(MUESTRAS, 'catastro_parcelas.gml')]);
    ok(gml.formato === 'GML (Catastro INSPIRE)' && gml.capas[0].n === 'Parcelas' && gml.capas[0].g === 4 && gml.capas[0].attr?.nationalCadastralReference === '7060505VK4776A', 'GML de Catastro: 4 parcelas con su referencia catastral');
    await foto('sig-01-abiertos');

    // 5) cota del MDT al tocarlo: la de la malla completa
    const ka = await H(() => { const W = window.__htmlcad, e = W.E.archivos.find((x) => x.a.nombre === 'mdt.asc'); return e.id + ':0'; });
    await H((k) => { const W = window.__htmlcad; for (const e of W.E.archivos) e.a.capas.forEach((c, i) => { const v = (e.id + ':' + i) === k; c.visible = v; W.visor.visible(e.id + ':' + i, v); }); W.visor.ajustarA([k]); }, ka);
    await page.waitForTimeout(400);
    const box = await page.$eval('#lienzo canvas', (c) => { const r = c.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await page.mouse.click(box[0], box[1]);
    await page.waitForSelector('#ficha:not([hidden])', { timeout: 5000 }).catch(() => {});
    const ficha = await page.textContent('#ficha').catch(() => '');
    const zf = +((/Cota en el punto\s*([\d.]+)/.exec(ficha) || [])[1]);
    const zm = await H(() => { const W = window.__htmlcad, f = document.querySelector('#ficha').textContent; const m = /\(vista\)\s*([\d.]+),\s*([\d.]+)/.exec(f); return m ? [+m[1], +m[2]] : null; });
    ok(/MDT/.test(ficha) && zf > 600 && zf < 615 && /Malla\s*21 × 16/.test(ficha), `Tocar el MDT da la cota de la malla (${zf} m) y su tamaño`);

    // 6) curvas de nivel; una equidistancia recordada que daría demasiadas curvas no se propone
    await H(() => localStorage.setItem('htmlcad.curvasEq', '0.01'));
    await page.click(`#capas li[data-k="${ka}"] [data-acc="curvas"]`);
    await page.waitForSelector('dialog[open] #cvOk');
    const eqPropuesta = +(await page.inputValue('#cvEq'));
    ok(eqPropuesta >= 0.1, `Con 0,01 m recordado y unos 10 m de desnivel, propone ${eqPropuesta} m`);
    await page.fill('#cvEq', '1'); await page.fill('#cvMa', '5');
    await page.click('#cvOk');
    await page.waitForFunction(() => window.__htmlcad.E.archivos.at(-1).a.formato === 'Curvas de nivel', null, { timeout: 20000 });
    const cv = await H(() => { const a = window.__htmlcad.E.archivos.at(-1).a; return { n: a.nombre, capas: a.capas.map((c) => [c.nombre, c.lineas.length, c.lineas[0]?.attr?.cota]) }; });
    ok(cv.capas.length === 2 && cv.capas[0][0] === 'Curvas maestras' && cv.capas.every((c) => c[1] > 0) && cv.capas[0][2] % 5 === 0, `Curvas de nivel cada 1 m: ${cv.capas.map((c) => `${c[0]} ${c[1]}`).join(', ')}`);
    await foto('sig-02-curvas');

    // 7) exportar: Shapefile (curvas + parcelas), LandXML (MDT + curvas), SVG y PNG
    await H(() => { const W = window.__htmlcad; for (const e of W.E.archivos) e.a.capas.forEach((c, i) => { const v = e.a.formato === 'Curvas de nivel' || e.a.formato === 'Shapefile' || e.a.nombre === 'mdt.asc' || e.a.formato === 'GeoTIFF (ortofoto)'; c.visible = v; W.visor.visible(e.id + ':' + i, v); }); W.visor.ajustar(); });
    await page.waitForTimeout(300);
    const fShp = await exportarComo('shp');
    const rShp = await abrirYEsperar([fShp]);
    const tipos = rShp.capas.map((c) => c.n).sort().join();
    ok(/_lineas/.test(tipos) && /_poligonos/.test(tipos) && rShp.crs.zona === 30 && rShp.capas.find((c) => /_poligonos/.test(c.n)).g === 6, `Shapefile exportado (ZIP) y vuelto a abrir: ${rShp.capas.map((c) => `${c.n} ${c.l || c.g}`).join(', ')}`);
    ok(await H(() => !/ortofoto/i.test(JSON.stringify(window.__htmlcad.ultimaExportacion))) && await H(() => window.__htmlcad.ultimaExportacion.avisos.some((t) => /superficies/.test(t))), 'El Shapefile no lleva la ortofoto y avisa de que la superficie no va');
    const fXml = await exportarComo('landxml');
    const rXml = await abrirYEsperar([fXml]);
    ok(rXml.formato === 'LandXML' && rXml.capas.some((c) => c.t === 600) && rXml.capas.some((c) => c.l > 0) && rXml.crs.zona === 30, `LandXML exportado y vuelto a abrir: ${rXml.capas.map((c) => `${c.n} (${c.t ? c.t + ' tri' : c.l + ' lín'})`).join(', ')}`);
    const fSvg = await exportarComo('svg', () => page.fill('dialog[open] #exEsc', '500'));
    const svg = fs.readFileSync(fSvg, 'utf8');
    ok(/^<\?xml/.test(svg) && /<svg [^>]*width="[\d.]+mm"/.test(svg) && (svg.match(/<polyline|<polygon|<path/g) || []).length > 10 && !/<image/.test(svg), `SVG de la vista a 1:500: ${(svg.match(/<polyline|<polygon|<path/g) || []).length} líneas y polígonos, sin la ortofoto`);
    const fPng = await exportarComo('png', () => page.selectOption('dialog[open] #exK', '2'));
    const png = fs.readFileSync(fPng);
    const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
    const vw = await H(() => window.__htmlcad.visor.ancho);
    ok(png.subarray(1, 4).toString() === 'PNG' && w === vw * 2 && h > 100, `PNG de la vista ×2: ${w} × ${h} píxeles`);

    // 8) curvas de una superficie de DXF (triángulos sueltos), calculadas en segundo plano
    const dxf = await abrirYEsperar([path.join(MUESTRAS, 'terreno_R12.dxf')]);
    const kd = await H(() => { const e = window.__htmlcad.E.archivos.at(-1); return e.id + ':' + e.a.capas.findIndex((c) => c.tin); });
    await page.click(`#capas li[data-k="${kd}"] [data-acc="curvas"]`);
    await page.waitForSelector('dialog[open] #cvOk');
    await page.fill('#cvEq', '1'); await page.click('#cvOk');
    await page.waitForFunction(() => window.__htmlcad.E.archivos.at(-1).a.formato === 'Curvas de nivel', null, { timeout: 20000 });
    const cd = await H(() => { const a = window.__htmlcad.E.archivos.at(-1).a; const ls = a.capas.flatMap((c) => c.lineas); return { n: ls.length, cortas: ls.filter((l) => l.xyz.length <= 6).length, trabajador: window.__htmlcad.enSegundoPlano?.() }; });
    ok(dxf.capas.some((c) => c.t > 0) && cd.n === 37 && cd.cortas === 0, `Curvas de la superficie del DXF: ${cd.n} curvas enteras (ninguna de un solo tramo)`);

    // 9) archivos reales (si están)
    if (REALES && fs.existsSync(REALES)) {
      const R = (f) => path.join(REALES, f);
      const t0 = Date.now();
      const mdt = await abrirYEsperar([R('mdt05.tif')]);
      ok(mdt.formato === 'GeoTIFF (MDT)' && mdt.capas[0].t === 199 * 199 * 2, `MDT05 del IGN (200 × 200, Int16): ${mdt.capas[0].t} triángulos en ${Date.now() - t0} ms`);
      const t1 = Date.now();
      const o = await abrirYEsperar([R('orto_jpeg.tif')]);
      ok(o.capas[0].img, `Ortofoto PNOA (2000 × 2000, JPEG YCbCr en teselas) en ${Date.now() - t1} ms`);
      const c = await abrirYEsperar([R('cp.gml')]);
      ok(c.capas[0].g === 57, `GML del Catastro real: ${c.capas[0].g} parcelas`);
      const s = await abrirYEsperar(['shp', 'dbf', 'prj', 'cpg'].map((e) => R('parcelas.' + e)));
      ok(s.capas[0].g === 57, `Shapefile de las mismas parcelas: ${s.capas[0].g}`);
      await H(() => window.__htmlcad.visor.ajustar());
      await page.waitForTimeout(500);
      await foto('sig-03-reales');
    }
    ok(!errores.length, 'Sin errores en la consola' + (errores.length ? ': ' + errores.join(' | ') : ''));
  } catch (e) {
    ok(false, 'Excepción: ' + (e.stack || e));
    await foto('sig-error');
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(descargas, { recursive: true, force: true });
  }
  console.log(fallos ? `\n${fallos} comprobación(es) fallida(s).` : '\nTodo correcto.');
  process.exit(fallos ? 1 : 0);
})();
