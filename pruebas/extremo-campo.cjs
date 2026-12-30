// Prueba de extremo a extremo de los mapas de fondo, el GPS y las anotaciones de campo en un navegador Chromium. Los servicios de
// mapas se simulan (no hace falta conexión): se comprueba qué se pide a cada uno. El GPS y la brújula, también.
// Uso: node pruebas/extremo-campo.cjs [--capturas carpeta]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const zlib = require('zlib');

const { TRABAJO, NAVEGADOR, chromium } = require('./entorno.cjs');
const HTML = path.join(TRABAJO, 'salida', 'HTMLCAD.html');
const MUESTRAS = path.join(__dirname, 'muestras');
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const CAPT = arg('--capturas');

let fallos = 0;
const ok = (cond, txt) => { console.log((cond ? '  ✔ ' : '  ✘ ') + txt); if (!cond) fallos++; };

// PNG de 2 × 2 píxeles (gris) para simular las respuestas de los servicios de mapas y una foto
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNoaGhgYGBgYGBgYGAAABNYAoEr2m5fAAAAAElFTkSuQmCC', 'base64');
// posición simulada: centro del MDT de muestra (ETRS89 UTM 30: 440100, 4474075) y 60 m al este
const P1 = { longitude: -3.7060276051374483, latitude: 40.41514333193921, accuracy: 5 };
const P2 = { longitude: -3.7053204497000793, latitude: 40.41514764808502, accuracy: 4 };

/** Entradas de un ZIP (sin cifrado ni ZIP64). */
function leerZip(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const out = {};
  for (let i = 0; i < n; i++) {
    const m = buf.readUInt16LE(p + 10), tc = buf.readUInt32LE(p + 20), ln = buf.readUInt16LE(p + 28), lx = buf.readUInt16LE(p + 30), lc = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const nombre = buf.toString('utf8', p + 46, p + 46 + ln);
    const d0 = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), datos = buf.subarray(d0, d0 + tc);
    out[nombre] = m === 8 ? zlib.inflateRawSync(datos) : datos;
    p += 46 + ln + lx + lc;
  }
  return out;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-campo-'));
  const descargas = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-campod-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: NAVEGADOR, headless: false, viewport: { width: 1400, height: 860 }, acceptDownloads: true,
    args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    geolocation: P1, permissions: ['geolocation'],
  });
  await ctx.addInitScript(() => { delete window.showSaveFilePicker; window.showSaveFilePicker = undefined; });
  const pedidas = [];
  await ctx.route(/ign\.es|catastro\.meh\.es|cartocdn\.com|openstreetmap\.org|ejemplo\.test/, (r) => { pedidas.push(r.request().url()); r.fulfill({ status: 200, contentType: 'image/png', body: PNG, headers: { 'Access-Control-Allow-Origin': '*' } }); });
  const page = ctx.pages()[0] || await ctx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errores.push('consola: ' + m.text()); });
  const foto = async (n) => { if (CAPT) await page.screenshot({ path: path.join(CAPT, n + '.png') }); };
  const H = (f, a) => page.evaluate(f, a);
  const esperarPedida = async (re, n0) => { for (let t = 0; t < 60; t++) { const u = pedidas.slice(n0).find((x) => re.test(x)); if (u) return u; await page.waitForTimeout(100); } return null; };
  const campo = () => H(() => window.__htmlcad.E.archivos.filter((x) => x.campo).map((x) => ({ nombre: x.a.nombre, n: x.a.capas[0].puntos.xyz.length / 3, attr: x.a.capas[0].puntos.attr })));
  try {
    await page.goto(pathToFileURL(HTML).href);
    await page.waitForFunction(() => window.__htmlcad?.tListo);

    // 1) GPS sin archivos: la vista pasa al UTM de la posición y se ve dónde estás
    await page.click('#bGps');
    await page.waitForFunction(() => window.__htmlcad.gps.pos, null, { timeout: 15000 });
    await page.waitForTimeout(300);
    const v1 = await H(() => { const W = window.__htmlcad; return { vista: W.E.vista, origen: W.visor.origen, info: document.querySelector('#gpsInfo').textContent, clase: document.querySelector('#bGps').className, caja: W.visor.cajaPlanta() }; });
    ok(v1.vista.fam === 'etrs' && v1.vista.zona === 30 && /± 5 m/.test(v1.info) && /E 440100\b/.test(v1.info), `GPS sin archivos: vista en ETRS89 UTM 30 y la ficha da «${v1.info.slice(0, 60)}…»`);
    ok(/siguiendo/.test(v1.clase) && Math.abs((v1.caja[0] + v1.caja[2]) / 2 + v1.origen[0] - 440100) < 1, 'La vista se centra en la posición y la sigue (botón en azul)');

    // 2) brújula: el móvil tumbado mirando al este (alpha = 270) → abanico hacia la derecha
    await H(() => { for (const t of ['deviceorientationabsolute', 'deviceorientation']) { const e = new Event(t); Object.assign(e, { alpha: 270, beta: 0, gamma: 0, absolute: true }); dispatchEvent(e); } });
    await page.waitForTimeout(300);
    const br = await H(() => {
      const W = window.__htmlcad, s = W.visor.sup, k = s.width / s.clientWidth, c = s.getContext('2d');
      const P = W.visor.matrizPantalla(), o = W.visor.origen;
      const [x, y] = [440100.0 - o[0], 4474075 - o[1]], p = P(x, y, 0);
      const px = (dx) => c.getImageData(Math.round((p[0] + dx) * k), Math.round(p[1] * k), 1, 1).data;
      return { rumbo: W.gps.rumbo, info: document.querySelector('#gpsInfo').textContent, der: [...px(35)], izq: [...px(-35)] };
    });
    ok(Math.abs(br.rumbo - 90) < 0.01 && /Rumbo 90°/.test(br.info), `Brújula: rumbo ${br.rumbo?.toFixed(1)}° («${br.info.match(/Rumbo[^)]*\)/)?.[0]}»)`);
    ok(br.der[3] > 40 && br.der[2] > br.der[0] && br.izq[3] < 10, `El abanico apunta al este en el dibujo (a la derecha alfa ${br.der[3]}, a la izquierda ${br.izq[3]})`);
    await foto('campo-1-gps');

    // 3) al moverse, la vista le sigue; al arrastrar el dibujo deja de seguirle
    await ctx.setGeolocation(P2);
    await page.waitForFunction(() => window.__htmlcad.gps.pos.precision === 4, null, { timeout: 15000 });
    await page.waitForTimeout(200);
    const v2 = await H(() => { const W = window.__htmlcad, c = W.visor.cajaPlanta(); return (c[0] + c[2]) / 2 + W.visor.origen[0]; });
    ok(Math.abs(v2 - 440160) < 1, `Se mueve 60 m al este y la vista le sigue (centro E ${v2.toFixed(2)})`);
    const lz = await page.locator('#lienzo canvas').first().boundingBox();
    await page.mouse.move(lz.x + 300, lz.y + 300); await page.mouse.down(); await page.mouse.move(lz.x + 380, lz.y + 340, { steps: 5 }); await page.mouse.up();
    const c3 = await H(() => document.querySelector('#bGps').className);
    ok(!/siguiendo/.test(c3) && /activo/.test(c3), 'Al arrastrar el dibujo deja de seguir la posición (el GPS sigue encendido)');
    await page.click('#bGps');
    ok(/siguiendo/.test(await H(() => document.querySelector('#bGps').className)), 'Otro toque en «GPS» vuelve a seguirla');

    // 4) mapas de fondo
    await page.setInputFiles('#entrada', [path.join(MUESTRAS, 'mdt.asc'), path.join(MUESTRAS, 'mdt.prj')]);
    await page.waitForFunction(() => window.__htmlcad.E.archivos.some((x) => x.a.capas.some((c) => c.malla)), null, { timeout: 30000 });
    await page.waitForTimeout(500);
    const cota = await H(() => document.querySelector('#gpsInfo').textContent);
    ok(/Cota del MDT [\d.,]+ m/.test(cota), `Con el MDT abierto, la ficha del GPS da la cota del terreno (${cota.match(/Cota del MDT [\d.,]+ m/)?.[0]})`);
    await page.click('#bConfig');
    let n0 = pedidas.length;
    await page.selectOption('#selFondo', 'pnoa');
    const uPnoa = await esperarPedida(/pnoa-ma/, n0);
    ok(uPnoa && /CRS=EPSG:25830/.test(uPnoa) && /OI\.OrthoimageCoverage/.test(uPnoa), 'PNOA: se pide al IGN en EPSG:25830, el huso del dibujo');
    n0 = pedidas.length;
    await page.check('#chkCatastro');
    const uCat = await esperarPedida(/catastro/, n0);
    ok(uCat && /CP\.CadastralParcel/.test(uCat) && /TRANSPARENT=TRUE/.test(uCat) && /CRS=EPSG:25830/.test(uCat), 'Catastro: parcelas en transparente encima del fondo');
    await page.waitForTimeout(800);
    ok(await H(() => /Catastro/.test(window.__htmlcad.fondo.atribucion) && /IGN/.test(window.__htmlcad.fondo.atribucion)), 'La atribución cita al IGN y al Catastro');
    await page.selectOption('#selFondo', 'cartov');
    await page.waitForTimeout(500);
    ok(await H(() => /clave de CARTO/.test(window.__htmlcad.fondo.mensaje)), 'CARTO sin clave: pide la clave');
    await page.click('#bFondoAjustes');
    await page.fill('dialog[open] #faCarto', 'clave-de-prueba');
    await page.fill('dialog[open] #faUrl', 'http://sin-https/{z}/{x}/{y}.png');
    await page.click('dialog[open] #faOk');
    ok(/https/.test(await page.textContent('dialog[open] #faErr')), 'Una URL propia sin https ni {z}/{x}/{y} se rechaza');
    await page.fill('dialog[open] #faUrl', 'https://ejemplo.test/{z}/{x}/{y}.png');
    await page.fill('dialog[open] #faAt', '© Ejemplo');
    n0 = pedidas.length;
    await page.click('dialog[open] #faOk');
    const uCarto = await esperarPedida(/cartocdn/, n0);
    ok(uCarto && /key=clave-de-prueba/.test(uCarto), 'Con la clave, las teselas de CARTO se piden con ella');
    await page.click('#bConfig');
    n0 = pedidas.length;
    await page.selectOption('#selFondo', 'propio');
    const uProp = await esperarPedida(/ejemplo\.test\/\d+\/\d+\/\d+\.png/, n0);
    await page.waitForTimeout(500);
    ok(uProp && await H(() => /© Ejemplo/.test(window.__htmlcad.fondo.atribucion)), `URL propia: ${uProp?.replace(/^https:\/\//, '')} y su atribución`);
    await page.selectOption('#selFondo', '');
    await page.uncheck('#chkCatastro');
    await page.keyboard.press('Escape');
    await foto('campo-2-mapas');

    // 5) anotaciones: en la posición del GPS, con código, nota y foto
    const fotoArchivo = path.join(descargas, 'foto.png'); fs.writeFileSync(fotoArchivo, PNG);
    await page.click('#bNotas');
    await page.click('dialog[open] #naGps');
    await page.waitForSelector('dialog[open] #noOk');
    await page.fill('dialog[open] #noCod', 'ARBOL');
    await page.fill('dialog[open] #noTxt', 'Pino grande; junto al pozo');
    await page.setInputFiles('dialog[open] #noGal', fotoArchivo);
    await page.waitForSelector('dialog[open] #noFotos img');
    await page.click('dialog[open] #noOk');
    await page.waitForFunction(() => window.__htmlcad.E.archivos.some((x) => x.campo), null, { timeout: 10000 });
    let cp = await campo();
    const bot = await H(() => { const W = window.__htmlcad, ent = W.E.archivos.find((x) => x.campo), g = document.querySelector('#bGps'), n = document.querySelector('#bNotas'); return { gps: g.textContent, notas: n.textContent, fs: parseFloat(getComputedStyle(g).fontSize), simb: ent.a.capas[0].simbolo, tam: W.visor.capas.get(ent.id + ':0').grupo.children[0].material.size }; });
    ok(bot.gps === 'GPS' && bot.notas === 'Notas' && bot.fs >= 15, `Los botones dicen «${bot.gps}» y «${bot.notas}» (letra de ${bot.fs} px)`);
    ok(bot.simb === 'bandera' && bot.tam > 20, `Las anotaciones se dibujan con banderita (${bot.tam} px)`);
    await page.click('#bAcerca');
    const ac = await H(() => { const d = document.querySelector('dialog[open]'); return { h3: [...d.querySelectorAll('h3')].map((h) => h.textContent), dt: d.querySelectorAll('.ayuda dt').length, pasos: d.querySelectorAll('ol li').length }; });
    ok(ac.h3.includes('Botones') && ac.h3.includes('Activar el GPS en el móvil') && ac.dt >= 14 && ac.pasos >= 7, `«Acerca de» explica ${ac.dt} botones y da ${ac.pasos} pasos para el GPS en el móvil`);
    await page.click('dialog[open] [data-cerrar]');
    ok(cp.length === 1 && cp[0].n === 1 && cp[0].attr[0].codigo === 'ARBOL' && cp[0].attr[0].fotos === '1' && /GPS/.test(cp[0].attr[0].origen), `Anotación en el GPS: «${cp[0]?.nombre}» con ${JSON.stringify(cp[0]?.attr[0])}`);

    // 6) tocando el dibujo
    await page.click('#bNotas');
    await page.click('dialog[open] #naToque');
    await page.mouse.click(lz.x + 200, lz.y + 150);
    await page.waitForSelector('dialog[open] #noOk');
    const pos = await page.textContent('dialog[open] .nota');
    await page.fill('dialog[open] #noCod', 'POZO');
    await page.click('dialog[open] #noOk');
    await page.waitForFunction(() => window.__htmlcad.E.notas.length === 2, null, { timeout: 10000 });
    const n2 = await H(() => { const W = window.__htmlcad, n = W.E.notas[1], o = W.visor.origen, [x, y] = W.visor.pantallaAPlanta(200, 150); return { n, esperado: [x + o[0], y + o[1]] }; });
    ok(Math.abs(n2.n.x - n2.esperado[0]) < 0.01 && Math.abs(n2.n.y - n2.esperado[1]) < 0.01 && isFinite(n2.n.lon) && /Tocando el dibujo/.test(pos), `Anotación tocando el dibujo: E ${n2.n.x.toFixed(2)}, N ${n2.n.y.toFixed(2)} (${n2.n.lat.toFixed(6)}°, ${n2.n.lon.toFixed(6)}°)`);

    // 7) tocar la anotación: ficha con la foto y «Editar…»
    // apagar el GPS: si está siguiendo, un toque; si no, dos (con uno de más se enciende otra vez y recentra la vista a destiempo)
    while (await H(() => window.__htmlcad.gps.activo)) await page.click('#bGps');
    const s1 = await H(() => { const W = window.__htmlcad, ent = W.E.archivos.find((x) => x.campo), k = ent.id + ':0', d = W.visor.capas.get(k).datos.puntos; return W.visor.matrizPantalla()(d[0], d[1], d[2]); });
    await page.mouse.click(lz.x + s1[0], lz.y + s1[1]);
    await page.waitForSelector('#ficha:not([hidden]) .nota-fotos img', { timeout: 5000 });
    await page.click('#ficha [data-nota="editar"]');
    await page.waitForSelector('dialog[open] #noOk');
    ok(await page.locator('dialog[open] #noFotos img').count() === 1, 'La ficha de la anotación enseña su foto y deja editarla');
    await page.fill('dialog[open] #noTxt', 'Pino grande (revisado)');
    await page.click('dialog[open] #noOk');
    await page.waitForFunction(() => window.__htmlcad.E.notas[0].texto === 'Pino grande (revisado)', null, { timeout: 5000 });
    await foto('campo-3-notas');

    // 8) siguen ahí al recargar la página
    await page.reload();
    await page.waitForFunction(() => window.__htmlcad?.E.archivos.some((x) => x.campo), null, { timeout: 15000 });
    const tras = await H(async () => { const l = await window.__htmlcad.Notas.listar(); return l.map((n) => ({ c: n.codigo, t: n.texto, f: n.fotos.map((f) => f.datos.size) })); });
    ok(tras.length === 2 && tras[0].t === 'Pino grande (revisado)' && tras[0].f[0] === PNG.length && tras[1].c === 'POZO', `Tras recargar: ${JSON.stringify(tras)}`);

    // 9) exportar: ZIP con CSV, DXF, KMZ, KML y fotos
    await page.click('#bNotas');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }).catch(async (e) => { throw new Error('sin descarga; aviso: ' + await page.textContent('#aviso')); }), page.click('dialog[open] #naExp')]);
    const zip = path.join(descargas, dl.suggestedFilename()); await dl.saveAs(zip);
    const z = leerZip(fs.readFileSync(zip));
    const csv = z['anotaciones.csv'].toString('utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const f1 = csv[1].split(';');
    ok(Object.keys(z).sort().join() === 'anotaciones.csv,anotaciones.dxf,anotaciones.kml,anotaciones.kmz,fotos/N001_1.png', `ZIP «${dl.suggestedFilename()}»: ${Object.keys(z).join(', ')}`);
    ok(csv.length === 3 && f1[0] === 'N001' && f1[1] === 'ARBOL' && Math.abs(+f1[4] - 440160) < 0.05 && Math.abs(+f1[5] - 4474075) < 0.05 && /ETRS89/.test(f1[7]), `CSV: ${csv[1].slice(0, 110)}…`);
    const kmz = leerZip(z['anotaciones.kmz']), kml = kmz['doc.kml'].toString('utf8');
    ok(/<name>N001<\/name>/.test(kml) && /<img src="fotos\/N001_1\.png"/.test(kml) && kmz['fotos/N001_1.png']?.length === PNG.length && /ARBOL/.test(z['anotaciones.dxf'].toString('latin1')), 'KMZ con la foto dentro y a la vista en el punto; DXF con los códigos');

    // 10) borrar todas
    await page.click('#bNotas');
    await page.click('dialog[open] #naBorrar');
    await page.click('dialog[open] #cfOk');
    await page.waitForFunction(() => !window.__htmlcad.E.archivos.some((x) => x.campo), null, { timeout: 5000 });
    ok((await H(async () => (await window.__htmlcad.Notas.listar()).length)) === 0, 'Borrar todas: no queda ninguna, ni su archivo en el panel');

    ok(!errores.length, 'Sin errores en la consola' + (errores.length ? ': ' + errores.slice(0, 3).join(' | ') : ''));
  } catch (e) {
    console.error(e); fallos++;
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(descargas, { recursive: true, force: true });
  }
  console.log(fallos ? `\n${fallos} comprobación(es) fallida(s).` : '\nTodo correcto.');
  process.exit(fallos ? 1 : 0);
})();
