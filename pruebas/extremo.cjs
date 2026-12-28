// Prueba de extremo a extremo: abre el HTML compilado con file:// en un navegador Chromium, carga las muestras,
// comprueba capas y recuentos, identifica un punto, cambia a 3D, prueba los fondos (si hay red)
// y exporta a todos los formatos, volviendo a abrir lo exportado.
// Uso: node pruebas/extremo.cjs [--capturas carpeta] [--sin-red]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const { TRABAJO, NAVEGADOR, chromium } = require('./entorno.cjs');
const HTML = path.join(TRABAJO, 'salida', 'HTMLCAD.html');
const MUESTRAS = path.join(__dirname, 'muestras');
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const CAPT = arg('--capturas');
const SIN_RED = process.argv.includes('--sin-red');

let fallos = 0;
const ok = (cond, txt) => { console.log((cond ? '  ✔ ' : '  ✘ ') + txt); if (!cond) fallos++; };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-e2e-'));
  const descargas = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-desc-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: NAVEGADOR, headless: false, viewport: { width: 1400, height: 860 }, acceptDownloads: true,
    args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  // sin «Guardar como» nativo: se usa la descarga, que la prueba puede recoger
  await ctx.addInitScript(() => { delete window.showSaveFilePicker; window.showSaveFilePicker = undefined; });
  const page = ctx.pages()[0] || await ctx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errores.push('consola: ' + m.text()); });
  const foto = async (n) => { if (CAPT) await page.screenshot({ path: path.join(CAPT, n + '.png') }); };
  try {
    await page.goto(pathToFileURL(HTML).href);
    await page.waitForFunction(() => window.__htmlcad?.tListo);
    console.log('Arranque: ' + Math.round(await page.evaluate(() => window.__htmlcad.tListo)) + ' ms');

    // 1) abrir todas las muestras a la vez (los dos textos usan el cuadro de puntos)
    const archivos = ['puntos_PENZD.csv', 'puntos_PNEZD_ansi.txt', 'terreno.xml', 'terreno_R12.dxf', 'terreno.geojson', 'terreno.kml', 'terreno.gpx'].map((f) => path.join(MUESTRAS, f));
    await page.setInputFiles('#entrada', archivos);
    for (let k = 0; k < 2; k++) {
      await page.waitForSelector('dialog[open] #ipOk', { timeout: 20000 });
      await page.selectOption('dialog[open] #ipCrs [data-k="fam"]', 'etrs');
      await page.selectOption('dialog[open] #ipCrs [data-k="zona"]', '30');
      await foto('01-cuadro-puntos-' + (k + 1));
      await page.click('dialog[open] #ipOk');
    }
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 7, null, { timeout: 30000 });
    const res = await page.evaluate(() => window.__htmlcad.E.archivos.map((x) => ({ n: x.a.nombre, crs: x.a.crs, capas: x.a.capas.map((c) => [c.nombre, c.puntos.xyz.length / 3, c.lineas.length, c.poligonos.length, c.textos.length, c.tin ? c.tin.tri.length / 3 : 0]) })));
    const por = Object.fromEntries(res.map((r) => [r.n, r]));
    const suma = (n, k) => por[n].capas.reduce((s, c) => s + c[k], 0);
    ok(suma('puntos_PENZD.csv', 1) === 300 && por['puntos_PENZD.csv'].capas.length === 5, 'CSV PENZD: 300 puntos en 5 capas por código');
    ok(suma('puntos_PNEZD_ansi.txt', 1) === 300, 'TXT PNEZD (Windows-1252, decimal coma): 300 puntos');
    ok(por['puntos_PNEZD_ansi.txt'].capas.some((c) => c[0] === 'Árbol_grande'), 'TXT: la tilde de «Árbol_grande» se lee bien');
    ok(suma('terreno.xml', 1) === 300 && suma('terreno.xml', 5) === 600 && suma('terreno.xml', 2) === 1, 'LandXML: 300 puntos, 600 triángulos, 1 eje');
    ok(suma('terreno_R12.dxf', 1) === 300 && suma('terreno_R12.dxf', 4) === 300 && suma('terreno_R12.dxf', 5) === 600, 'DXF R12: 300 puntos, 300 textos, 600 caras');
    ok(suma('terreno.geojson', 1) === 50 && suma('terreno.geojson', 3) === 1, 'GeoJSON: 50 puntos, 1 polígono');
    ok(suma('terreno.kml', 1) === 50, 'KML: 50 puntos');
    ok(suma('terreno.gpx', 2) === 1 && suma('terreno.gpx', 1) === 20, 'GPX: 20 waypoints, 1 track');
    const vista = await page.evaluate(() => window.__htmlcad.E.vista);
    ok(vista.fam === 'etrs' && vista.zona === 30, 'Sistema de la vista automático: ETRS89 / UTM 30N');
    // coherencia entre formatos: el punto 1 del CSV, del LandXML y del GeoJSON (proyectado) caen en el mismo sitio
    const coherencia = await page.evaluate(() => {
      const H = window.__htmlcad, v = H.visor, out = {};
      for (const [k, c] of v.capas) {
        const ent = H.E.archivos.find((x) => x.id === +k.split(':')[0]);
        const at = c.capa.puntos.attr; if (!at) continue;
        const i = at.findIndex((a) => a && (String(a.punto) === '1'));
        if (i >= 0 && c.datos.puntos) out[ent.a.nombre] = [...c.datos.puntos.subarray(i * 3, i * 3 + 3)];
      }
      return out;
    });
    const ref = coherencia['puntos_PENZD.csv'];
    const dif = (a) => (a && ref ? Math.hypot(a[0] - ref[0], a[1] - ref[1]) : Infinity);
    ok(dif(coherencia['terreno.xml']) < 0.01, `LandXML y CSV coinciden en el punto 1 (${dif(coherencia['terreno.xml']).toFixed(4)} m)`);
    ok(dif(coherencia['terreno.geojson']) < 0.05, `GeoJSON (transformado) y CSV coinciden en el punto 1 (${dif(coherencia['terreno.geojson']).toFixed(4)} m)`);
    // en planta, la superficie bajo el cursor (rejilla de triángulos) y el enganche (rejilla de vértices) dan lo mismo
    // que el rayo de three.js y que recorrer todos los vértices
    const rej = await page.evaluate(() => {
      const v = window.__htmlcad.visor;
      const W = v.ancho, H = v.alto, P = v.matrizPantalla();
      let s = 5; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
      const mallas = [...v.capas].filter(([, c]) => c.grupo.visible && c.datos.tin);
      v.es3d = true; v.rayoTin(-1, -1); v.es3d = false; // crea el Raycaster
      let iguales = 0, conSup = 0, engIgual = 0;
      for (let k = 0; k < 150; k++) {
        const x = rnd() * W, y = rnd() * H;
        const a = v.rayoTin(x, y);
        v.rayo.setFromCamera({ x: x / W * 2 - 1, y: -(y / H) * 2 + 1 }, v.cam);
        let b = null; for (const [clave, { datos }] of mallas) { const h = v.rayo.intersectObject(datos.tin, false)[0]; if (h && (!b || h.distance < b.d)) b = { d: h.distance, clave, p: v.raiz.worldToLocal(h.point.clone()) }; }
        if (b) conSup++;
        if ((!a && !b) || (a && b && a.clave === b.clave && Math.abs(a.rel[2] - b.p.z) < 1e-3)) iguales++;
        // enganche: el vértice más cercano en pantalla recorriendo todas las capas
        const e = v.enganchar(x, y, 25);
        let dmin = 25, mejor = null;
        for (const { grupo, datos } of v.capas.values()) {
          if (!grupo.visible) continue;
          for (const arr of [datos.puntos, datos.segs, datos.contornos, datos.tin?.geometry.attributes.position.array]) if (arr) for (let i = 0; i < arr.length; i += 3) { const q = P(arr[i], arr[i + 1], arr[i + 2]); if (!q) continue; const d = Math.hypot(q[0] - x, q[1] - y); if (d < dmin) { dmin = d; mejor = [arr[i], arr[i + 1]]; } }
        }
        if ((!e && !mejor) || (e && mejor && Math.hypot(e.rel[0] - mejor[0], e.rel[1] - mejor[1]) < 1e-6)) engIgual++;
      }
      return { iguales, conSup, engIgual };
    });
    ok(rej.iguales === 150 && rej.conSup > 10, `Planta: la cota bajo el cursor coincide con el rayo en ${rej.iguales} de 150 puntos (${rej.conSup} sobre superficie)`);
    ok(rej.engIgual === 150, `Planta: el enganche con rejilla da el mismo vértice que recorrerlo todo en ${rej.engIgual} de 150 puntos`);
    await page.waitForTimeout(400);
    await foto('02-planta');

    // 2) identificar el punto 1 del CSV con un clic en su posición en pantalla
    const pos = await page.evaluate(() => {
      const v = window.__htmlcad.visor, P = v.matrizPantalla();
      for (const [k, c] of v.capas) if (k.startsWith('1:') && c.datos.puntos) { const p = c.datos.puntos; return P(p[0], p[1], p[2]); }
      return null;
    });
    const r = await page.locator('#lienzo canvas').first().boundingBox();
    await page.mouse.click(r.x + pos[0], r.y + pos[1]);
    await page.waitForSelector('#ficha:not([hidden])', { timeout: 5000 });
    const ficha = await page.textContent('#ficha');
    ok(/Punto/.test(ficha), 'Clic en un punto: se abre la ficha con sus datos');
    await page.click('#bTabla');
    await page.waitForSelector('#tabla tbody tr[data-i]');
    ok(await page.locator('#tabla tbody tr.marcada').count() === 1, 'La tabla marca la fila del elemento identificado');
    await foto('03-ficha-tabla');
    await page.click('#bTabla');

    // 3) panel de configuración (botón ⚙): en planta la exageración está desactivada; Esc y un clic fuera lo cierran
    const conf = () => page.evaluate(() => !document.querySelector('#config').hidden);
    await page.click('#bConfig');
    const enPanel = await page.evaluate(() => ['selExag', 'opGiro', 'opZoom', 'opRelleno', 'chkEtiq', 'selFondo'].every((id) => document.getElementById(id).closest('#config')) && !document.querySelector('#barra #opRelleno'));
    const exagPlanta = await page.evaluate(() => document.querySelector('#selExag').disabled);
    ok(await conf() && enPanel && exagPlanta, 'Configuración: el panel se abre con Z ×, Giro, Zoom, Relleno, Etiquetas y Fondo (Z × desactivado en planta)');
    await page.keyboard.press('Escape'); const trasEsc = await conf();
    await page.click('#bConfig'); await page.mouse.click(700, 500); const trasFuera = await conf();
    await page.click('#bConfig'); await page.click('#bConfig'); const trasBoton = await conf();
    ok(!trasEsc && !trasFuera && !trasBoton, 'Configuración: se cierra con Esc, con un clic fuera y con el mismo botón');
    // el clic sobre el dibujo que cierra el panel no identifica; el siguiente sí
    await page.evaluate(() => { const v = window.__htmlcad.visor, f = v.ev.clic; window.__clics = 0; v.ev.clic = (...a) => { window.__clics++; return f(...a); }; });
    await page.click('#bConfig'); await page.mouse.click(r.x + pos[0], r.y + pos[1]); await page.waitForTimeout(150);
    const clicsCierre = await page.evaluate(() => window.__clics), cerrado = !(await conf());
    await page.mouse.click(r.x + pos[0], r.y + pos[1]); await page.waitForTimeout(150);
    const clicsDespues = await page.evaluate(() => window.__clics);
    ok(cerrado && clicsCierre === 0 && clicsDespues === 1, `Configuración: el clic sobre el dibujo que cierra el panel no identifica (${clicsCierre}); el siguiente sí (${clicsDespues})`);

    // 3D con exageración
    await page.click('#bVista');
    await page.click('#bConfig');
    await page.selectOption('#selExag', '3');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await foto('04-3d');
    ok(await page.evaluate(() => window.__htmlcad.visor.es3d), 'Vista 3D activa');
    // velocidad del giro y del zoom: deslizadores al 50 % por defecto; el giro y el zoom son proporcionales
    const vel = async (k, v) => { await page.$eval('#op' + k, (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); }, v); };
    const caja = await page.locator('#lienzo canvas').first().boundingBox();
    const cx = caja.x + caja.width / 2, cy = caja.y + caja.height / 2;
    const giro = async () => {
      const a0 = await page.evaluate(() => window.__htmlcad.visor.ctl.getAzimuthalAngle());
      await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 60, cy, { steps: 6 }); await page.mouse.up();
      return (await page.evaluate(() => window.__htmlcad.visor.ctl.getAzimuthalAngle())) - a0;
    };
    const zoom = async () => {
      const d = () => page.evaluate(() => { const v = window.__htmlcad.visor; return v.cam.position.distanceTo(v.ctl.target); });
      const d0 = await d(); await page.mouse.move(cx, cy); await page.mouse.wheel(0, -100); await page.waitForTimeout(150);
      return Math.log(d0 / (await d()));
    };
    const defecto = await page.evaluate(() => [document.querySelector('#opGiro').value, document.querySelector('#opZoom').value, window.__htmlcad.visor.ctl.rotateSpeed, window.__htmlcad.visor.ctl.zoomSpeed]);
    ok(defecto.join() === '50,50,0.5,0.5', `Giro y Zoom al 50 % por defecto (${defecto.join(', ')})`);
    await vel('Giro', 100); const g100 = await giro();
    await vel('Giro', 50); const g50 = await giro();
    ok(Math.abs(g100) > 0.01 && Math.abs(g50 / g100 - 0.5) < 0.05, `Giro: el mismo arrastre gira ${(g100 * 180 / Math.PI).toFixed(1)}° al 100 % y ${(g50 * 180 / Math.PI).toFixed(1)}° al 50 %`);
    await vel('Zoom', 100); const z100 = await zoom();
    await vel('Zoom', 20); const z20 = await zoom();
    ok(z100 > 0 && Math.abs(z20 / z100 - 0.2) < 0.03, `Zoom: un paso de rueda acerca ${((1 - Math.exp(-z100)) * 100).toFixed(1)} % al 100 % y ${((1 - Math.exp(-z20)) * 100).toFixed(1)} % al 20 %`);
    await page.click('#bVista'); await page.click('#bVista'); // se rehacen los controles
    const kept = await page.evaluate(() => [window.__htmlcad.visor.ctl.rotateSpeed, window.__htmlcad.visor.ctl.zoomSpeed, localStorage.getItem('htmlcad.velGiro'), localStorage.getItem('htmlcad.velZoom')]);
    ok(kept.join() === '0.5,0.2,50,20', `Las velocidades se mantienen al cambiar de vista y se guardan (${kept.join(', ')})`);
    await vel('Giro', 50); await vel('Zoom', 50);
    await page.click('#bVista');

    // 4) fondos (requieren red)
    if (!SIN_RED) {
      for (const f of ['pnoa', 'osm']) {
        await page.click('#bConfig'); await page.selectOption('#selFondo', f); await page.keyboard.press('Escape');
        const t0 = Date.now();
        await page.waitForFunction(() => window.__htmlcad.visor.grupoFondo.children.length > 0, null, { timeout: 30000 }).catch(() => {});
        const hay = await page.evaluate(() => window.__htmlcad.visor.grupoFondo.children.length > 0);
        ok(hay, `Fondo ${f}: cargado (${Date.now() - t0} ms)`);
        await page.waitForTimeout(300);
        await foto('05-fondo-' + f);
      }
      await page.click('#bConfig'); await page.selectOption('#selFondo', ''); await page.keyboard.press('Escape');
    }

    // 5) exportar a todos los formatos y volver a abrir lo exportado
    const exportar = async (fmt, extra = async () => {}) => {
      await page.click('#bExportar');
      await page.waitForSelector('dialog[open] #exOk');
      await page.selectOption('dialog[open] #exFmt', fmt);
      await page.selectOption('dialog[open] #exQue', 'visibles');
      await extra();
      const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('dialog[open] #exOk')]);
      const dest = path.join(descargas, d.suggestedFilename());
      await d.saveAs(dest);
      return dest;
    };
    // solo el DXF y el LandXML visibles: ocultar el resto
    await page.evaluate(() => {
      const H = window.__htmlcad;
      for (const ent of H.E.archivos) if (!['terreno.xml', 'terreno_R12.dxf'].includes(ent.a.nombre)) ent.a.capas.forEach((c, i) => { c.visible = false; H.visor.visible(ent.id + ':' + i, false); });
    });
    const exp = {};
    exp.csv = await exportar('csv', async () => { await page.selectOption('dialog[open] #exSep', ','); await page.selectOption('dialog[open] #exExt', 'csv'); });
    exp.txt = await exportar('csv', async () => { await page.selectOption('dialog[open] #exSep', '\t'); });
    exp.txt3 = await exportar('csv', async () => { await page.selectOption('dialog[open] #exSep', ','); });
    exp.txt2 = await exportar('csv', async () => { await page.selectOption('dialog[open] #exSep', ','); await page.fill('dialog[open] #exNombre', 'con nombre.txt'); });
    exp.csv2 = await exportar('csv', async () => { await page.selectOption('dialog[open] #exSep', '\t'); await page.selectOption('dialog[open] #exExt', 'csv'); });
    const ext = (f) => path.extname(f);
    ok(ext(exp.csv) === '.csv' && ext(exp.txt) === '.txt' && ext(exp.txt3) === '.txt' && path.basename(exp.txt2) === 'con nombre.txt' && ext(exp.csv2) === '.csv',
      `Texto exportado con su extensión: .txt por defecto (tabulador → ${ext(exp.txt)}, coma → ${ext(exp.txt3)}), coma eligiendo .csv → ${ext(exp.csv)}, nombre «con nombre.txt» → ${path.basename(exp.txt2)}, tabulador eligiendo .csv → ${ext(exp.csv2)}`);
    exp.dxf = await exportar('dxf', async () => { await page.check('dialog[open] #exNum'); });
    exp.dxf2 = await exportar('dxf', async () => { await page.fill('dialog[open] #exNombre', 'plano.dxf'); });
    ok(path.basename(exp.dxf2) === 'plano.dxf', `Nombre que ya lleva la extensión: «plano.dxf» → ${path.basename(exp.dxf2)}`);
    exp.kmz = await exportar('kmz');
    exp.geojson = await exportar('geojson');
    // V0.7.3: puntos duplicados (los 300 del LandXML y los 300 POINT del DXF están en el mismo sitio), bloques y capa por código
    exp.dxf3 = await exportar('dxf', async () => { for (const id of ['#exUnir', '#exBlq', '#exCota', '#exCapCod']) await page.check('dialog[open] ' + id); await page.fill('dialog[open] #exNombre', 'bloques'); });
    const dxf3 = fs.readFileSync(exp.dxf3, 'latin1');
    const nIns = (dxf3.match(/\r\nINSERT\r\n/g) || []).length, nAtt = (dxf3.match(/\r\nATTRIB\r\n/g) || []).length;
    const aviso3 = await page.evaluate(() => window.__htmlcad.ultimaExportacion.avisos.join(' '));
    ok(nIns === 300 && nAtt === 900 && !/\r\nPOINT\r\n/.test(dxf3) && /\r\nBLOCK\r\n[\s\S]*\r\nATTDEF\r\n/.test(dxf3) && /300 puntos duplicados unidos/.test(aviso3),
      `DXF con duplicados quitados y puntos como bloque: ${nIns} INSERT, ${nAtt} ATTRIB («${aviso3}»)`);
    const csv = fs.readFileSync(exp.csv, 'utf8').trim().split(/\r?\n/);
    ok(csv.length === 600, `CSV exportado: ${csv.length} filas (300 puntos del LandXML + 300 POINT del DXF; sin vértices)`);
    const dxf = fs.readFileSync(exp.dxf, 'latin1');
    ok(/AC1009/.test(dxf) && (dxf.match(/\r\n3DFACE\r\n/g) || []).length === 1200, `DXF exportado: R12 con ${(dxf.match(/\r\n3DFACE\r\n/g) || []).length} 3DFACE (600 + 600)`);
    ok(!/\n {0,2}8\r\n[^\r\n]*[ ()][^\r\n]*\r\n/.test(dxf), 'DXF exportado: ningún nombre de capa con espacios ni paréntesis');
    ok(fs.statSync(exp.kmz).size > 1000 && fs.readFileSync(exp.kmz).subarray(0, 2).toString() === 'PK', 'KMZ exportado (ZIP)');
    const gj = JSON.parse(fs.readFileSync(exp.geojson, 'utf8'));
    ok(gj.features.length > 600, `GeoJSON exportado: ${gj.features.length} elementos`);
    // reabrir lo exportado
    await page.evaluate(() => { const H = window.__htmlcad; for (const x of [...H.E.archivos]) x.a.capas.forEach(() => {}); });
    const antes = await page.evaluate(() => window.__htmlcad.E.archivos.length);
    await page.setInputFiles('#entrada', [exp.dxf, exp.kmz, exp.geojson]);
    await page.waitForFunction((n) => window.__htmlcad.E.archivos.length === n + 3, antes, { timeout: 30000 });
    const re = await page.evaluate((n) => window.__htmlcad.E.archivos.slice(n).map((x) => ({ n: x.a.nombre, pts: x.a.capas.reduce((s, c) => s + c.puntos.xyz.length / 3, 0), tri: x.a.capas.reduce((s, c) => s + (c.tin ? c.tin.tri.length / 3 : 0), 0) })), antes);
    console.log('  reabiertos:', JSON.stringify(re));
    ok(re[0].tri === 1200, 'DXF exportado reabierto: 1200 triángulos');
    // reabrir el .txt (tabulador): mismos puntos que el CSV
    const n0 = await page.evaluate(() => window.__htmlcad.E.archivos.length);
    await page.setInputFiles('#entrada', [exp.txt]);
    await page.waitForSelector('dialog[open] #ipOk');
    await page.click('dialog[open] #ipOk');
    await page.waitForFunction((n) => window.__htmlcad.E.archivos.length === n + 1, n0, { timeout: 30000 });
    const nTxt = await page.evaluate((n) => window.__htmlcad.E.archivos[n].a.capas.reduce((s, c) => s + c.puntos.xyz.length / 3, 0), n0);
    ok(nTxt === 600, `TXT exportado (tabulador) reabierto: ${nTxt} puntos`);
    await foto('06-final');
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
