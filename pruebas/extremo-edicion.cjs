// Prueba de extremo a extremo de la fase 2 (edición de puntos y medición) sobre el HTML compilado, en un navegador Chromium.
// Uso: node pruebas/extremo-edicion.cjs [--capturas carpeta]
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-e2e-'));
  const descargas = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-desc-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: NAVEGADOR, headless: false, viewport: { width: 1400, height: 900 }, acceptDownloads: true,
    args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  await ctx.addInitScript(() => { window.showSaveFilePicker = undefined; });
  const page = ctx.pages()[0] || await ctx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errores.push('consola: ' + m.text()); });
  const foto = async (n) => { if (CAPT) await page.screenshot({ path: path.join(CAPT, n + '.png') }); };
  const H = (fn, arg) => page.evaluate(fn, arg);
  /** Posición en pantalla (absoluta en la página) del punto i de la capa con clave k. */
  const enPantalla = async (k, i) => {
    const s = await H(([k, i]) => { const v = window.__htmlcad.visor, P = v.matrizPantalla(), p = v.capas.get(k).datos.puntos; return P(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); }, [k, i]);
    const r = await page.locator('#lienzo canvas').first().boundingBox();
    return [r.x + s[0], r.y + s[1]];
  };
  try {
    await page.goto(pathToFileURL(HTML).href);
    await page.waitForFunction(() => window.__htmlcad?.tListo);
    await page.setInputFiles('#entrada', [path.join(MUESTRAS, 'puntos_PENZD.csv'), path.join(MUESTRAS, 'terreno_R12.dxf')]);
    await page.waitForSelector('dialog[open] #ipOk');
    await page.selectOption('dialog[open] #ipCrs [data-k="fam"]', 'etrs');
    await page.selectOption('dialog[open] #ipCrs [data-k="zona"]', '30');
    await page.click('dialog[open] #ipOk');
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 2);

    // 1) abrir la hoja del CSV con «✎ Editar tabla» de la tabla (en el panel ya no hay lápices)
    ok(await page.locator('#capas [data-acc="editar"], #capas [data-acc="comoPuntos"]').count() === 0, 'El panel de capas ya no tiene lápices de edición');
    await page.click('#bTabla');
    await page.click('.archivo[data-id="1"] [data-acc="tablaArch"]');
    ok(await page.textContent('#tabla .tabla-editar') === '✎ Editar tabla' && await page.isVisible('#tabla .pestanas + .tabla-editar'), 'La tabla tiene el botón «✎ Editar tabla» junto a las pestañas');
    await page.click('#tabla .tabla-editar');
    await page.waitForSelector('#hoja:not([hidden]) .hoja-tabla td[data-r="0"][data-c="1"]');
    ok(await H(() => window.__htmlcad.hoja.doc.filas.length) === 300, 'La hoja abre el CSV con sus 300 filas');
    ok(await page.textContent('#hoja .he-val').then((t) => /Listo para Civil 3D \(PENZD/.test(t)), 'Estado: listo para Civil 3D (PENZD, coma)');
    await foto('11-hoja');

    // 2) editar el Este de la fila 1 con el teclado
    await page.click('#hoja td[data-r="0"][data-c="1"]');
    await page.keyboard.type('440200.5');
    await page.keyboard.press('Enter');
    const pos = () => H(() => { const H = window.__htmlcad, ent = H.E.archivos[0], ix = ent.a.meta.indice, c = ent.a.capas[ix.capa[0]]; return c.puntos.xyz[ix.punto[0] * 3]; });
    ok(await pos() === 440200.5, 'Escribir en la celda E de la fila 1 mueve el punto en la vista');
    ok(await page.$eval('.archivo[data-id="1"] .arch-nombre', (b) => b.textContent.includes('•')), 'El panel marca el archivo con cambios sin guardar (•)');
    await page.keyboard.press('Control+z');
    ok(await pos() === 440131.031, 'Ctrl+Z lo devuelve a su sitio');
    // por partes: un Este y un código cambiados en la hoja se dibujan igual que volviendo a dibujar las capas enteras
    const partes = await H(() => {
      const H = window.__htmlcad, v = H.visor, ent = H.E.archivos[0], d = H.hoja.doc, claves = ent.a.capas.map((_, i) => ent.id + ':' + i);
      const datos0 = claves.map((k) => v.capas.get(k).datos);
      H.hoja.aplicar([{ r: 2, c: 1, o: d.filas[2][1], n: '440150.25' }], 'prueba');
      const enSuSitio = claves.every((k, i) => v.capas.get(k).datos === datos0[i]);
      const cod = d.filas[3][4], otro = ent.a.capas.map((c) => c.nombre).find((n) => n !== cod);
      H.hoja.aplicar([{ r: 3, c: 4, o: cod, n: otro }], 'prueba');
      const foto = () => claves.map((k) => { const x = v.capas.get(k).datos; return JSON.stringify([[...x.puntos], [...x.cajas]]); });
      const antes = foto();
      ent.a.capas.forEach((c, i) => v.ponerCapa(claves[i], c, v.capas.get(claves[i]).datos.aVista));
      const iguales = foto().every((s, i) => s === antes[i]);
      H.hoja.deshacer(); H.hoja.deshacer();
      return { enSuSitio, iguales, otro, ok: ent.a.capas.find((c) => c.nombre === otro).filas.includes(3) === false };
    });
    // dos puestas al día en el mismo fotograma, una pequeña y otra grande: la grande sube el array entero
    const rangos = await H(() => {
      const v = window.__htmlcad.visor, k = [...v.capas.keys()].find((x) => v.capas.get(x).datos.puntos?.length), c = v.capas.get(k);
      const pos = c.grupo.children.find((o) => o.isPoints).geometry.attributes.position, n = c.datos.puntos.length / 3;
      v.actualizarPuntos(k, [0]);
      const tras1 = pos.updateRanges.length;
      v.actualizarPuntos(k, Array.from({ length: 1200 }, (_, i) => i % n));
      return { tras1, tras2: pos.updateRanges.length };
    });
    ok(rangos.tras1 === 1 && rangos.tras2 === 0, `Puesta al día pequeña y luego grande antes de pintar: sin rangos pendientes, se sube todo (${rangos.tras1} → ${rangos.tras2})`);
    ok(partes.enSuSitio && partes.iguales && partes.ok, `Por partes: el Este cambiado no rehace las capas y, con un código cambiado a «${partes.otro}», el dibujo es igual que rehecho entero (deshacer lo devuelve)`);

    // 3) cambio masivo de código desde el panel de códigos
    await page.click('#hoja [data-a="codigos"]');
    const inp = page.locator('#hoja .hc-lista input[data-viejo="TN"]');
    await inp.fill('TERRENO'); await inp.press('Enter');
    await page.waitForFunction(() => window.__htmlcad.E.archivos[0].a.capas.some((c) => c.nombre === 'TERRENO'));
    ok(await H(() => window.__htmlcad.E.archivos[0].a.capas.find((c) => c.nombre === 'TERRENO').puntos.xyz.length / 3) === 125, 'Código TN → TERRENO: los 125 puntos pasan a la capa TERRENO');
    await page.click('#hoja .hc-cerrar');

    // 4) clic en un punto de la vista → su fila en la hoja
    const k = await H(() => { const H = window.__htmlcad; const i = H.E.archivos[0].a.capas.findIndex((c) => c.nombre === 'POZO'); return '1:' + i; });
    const filaEsperada = await H((k) => { const H = window.__htmlcad, [id, i] = k.split(':').map(Number); return H.E.archivos.find((x) => x.id === id).a.capas[i].filas[3]; }, k);
    // se ocultan las capas del DXF para que el clic no caiga en su punto (está en el mismo sitio)
    await page.click('.archivo[data-id="2"] [data-acc="visArch"]');
    const [px, py] = await enPantalla(k, 3);
    await page.mouse.click(px, py);
    await page.waitForTimeout(200);
    ok(await H(() => window.__htmlcad.hoja.sel.r) === filaEsperada, `Clic en un punto: la hoja salta a su fila (${filaEsperada + 1})`);

    // 5) guardar: descarga con el mismo formato
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('#hoja [data-a="guardar"]')]);
    const dest = path.join(descargas, d.suggestedFilename()); await d.saveAs(dest);
    const original = fs.readFileSync(path.join(MUESTRAS, 'puntos_PENZD.csv'), 'utf8');
    const esperado = original.replace(/,TN(\r?\n)/g, ',TERRENO$1');
    ok(d.suggestedFilename() === 'puntos_PENZD.csv' && fs.readFileSync(dest, 'utf8') === esperado, 'Guardar descarga «puntos_PENZD.csv» idéntico al original salvo el código cambiado');
    ok(await H(() => !window.__htmlcad.E.archivos[0].doc.sucio), 'Tras guardar, el documento queda sin cambios pendientes');

    // 6) editar como puntos una capa del DXF
    await page.click('.archivo[data-id="2"] [data-acc="visArch"]');
    const li = page.locator('.archivo[data-id="2"] li', { hasText: 'POZO' }).first();
    await li.locator('.capa-nombre').click();
    if (await page.isHidden('#tabla')) await page.click('#bTabla');
    ok(/Editar como puntos/.test(await page.getAttribute('#tabla .tabla-editar', 'title')), 'Con una capa del DXF, «Editar» la pasa a puntos');
    await page.click('#tabla .tabla-editar');
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 3);
    const nuevo = await H(() => { const e = window.__htmlcad.E.archivos[2]; return { n: e.doc.nombre, filas: e.doc.filas.length, pap: e.doc.papeles.join(''), hoja: window.__htmlcad.hoja.doc === e.doc, orig: window.__htmlcad.E.archivos[1].a.capas.find((c) => c.nombre === 'POZO').visible }; });
    ok(nuevo.filas === 39 && nuevo.pap === 'PENZD' && nuevo.hoja && nuevo.orig === false, `Editar como puntos: «${nuevo.n}» con 39 filas PENZD en la hoja; la capa original queda oculta`);
    await foto('12-como-puntos');
    await page.click('#hoja [data-a="cerrar"]');

    // 7) medir: distancia entre dos puntos enganchados
    await page.click('#bMedir');
    const k2 = await H(() => '2:' + window.__htmlcad.E.archivos[1].a.capas.findIndex((c) => c.nombre === 'TN'));
    const filasMed = await H(() => { const m = document.querySelector('#medida'), o = [...m.querySelectorAll('.med-opc')]; return { f: o.map((d) => [...d.querySelectorAll('button, label')].map((e) => e.textContent.trim()).join('+')), ancho: m.scrollWidth <= m.clientWidth + 1, dentro: o.every((d) => d.scrollWidth <= d.clientWidth + 1) }; });
    ok(filasMed.f.join(' / ') === 'Enganchar / Nueva+Deshacer+Terminar / Guardar como capa' && filasMed.ancho && filasMed.dentro, `Botones de Medir en tres líneas, sin desplazamiento lateral (${filasMed.f.join(' / ')})`);
    // puntos que no queden debajo del panel de medición
    const libres = [];
    for (let i = 0; libres.length < 3 && i < 125; i++) {
      const q = await enPantalla(k2, i);
      if (await H(([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', q)) libres.push([i, q]);
    }
    const [[ia, a], [ib, b], [ic, c]] = libres;
    await page.mouse.click(a[0], a[1]); await page.mouse.click(b[0], b[1]);
    const m = await H((k) => {
      const H = window.__htmlcad, v = H.visor, p = v.capas.get(k[0]).datos.puntos, r = H.medida.resultado(), A = k[1] * 3, B = k[2] * 3;
      return { r, d: Math.hypot(p[B] - p[A], p[B + 1] - p[A + 1]), dz: p[B + 2] - p[A + 2], txt: document.querySelector('#medRes').textContent };
    }, [k2, ia, ib]);
    ok(Math.abs(m.r.horizontal - m.d) < 0.002 && Math.abs(m.r.desnivel - m.dz) < 0.002, `Distancia enganchada a dos puntos: ${m.r.horizontal.toFixed(3)} m, desnivel ${m.r.desnivel.toFixed(3)} m`);
    ok(/sobre el elipsoide/.test(m.txt) && m.r.elipsoide > m.r.horizontal, 'Muestra también la distancia sobre el elipsoide (mayor que en cuadrícula en este huso)');
    await foto('13-medir');
    await page.click('#medGuardar');
    // área con tres puntos y doble clic
    await page.click('#medModos [data-modo="area"]');
    await page.mouse.click(a[0], a[1]); await page.mouse.click(b[0], b[1]); await page.mouse.dblclick(c[0], c[1]);
    const ar = await H(() => ({ r: window.__htmlcad.medida.resultado(), t: window.__htmlcad.medida.terminada, n: window.__htmlcad.medida.v.length }));
    ok(ar.t && ar.n === 3 && ar.r.area > 0, `Área con doble clic: 3 vértices, ${ar.r.area.toFixed(2)} m²`);
    await page.click('#medGuardar');
    const med = await H(() => {
      const e = window.__htmlcad.E.archivos.find((x) => x.mediciones);
      return e && { nombre: e.a.nombre, capas: e.a.capas.map((c) => ({ n: c.nombre, l: c.lineas.length, p: c.poligonos.length, xyz: [...c.puntos.xyz], at: c.puntos.attr, lx: c.lineas[0]?.xyz ? [...c.lineas[0].xyz] : null, px: c.poligonos[0] ? [...c.poligonos[0].anillos[0]] : null })) };
    });
    ok(med && med.nombre === 'Mediciones' && med.capas.map((c) => `${c.n}:${c.l}/${c.p}`).join() === 'Linea01:1/0,Area01:0/1',
      `Cada medición va en su capa del archivo «Mediciones»: ${med && med.capas.map((c) => c.n).join(', ')} (una línea y un área)`);
    const vt = med.capas.flatMap((c) => c.at.map((a, k) => ({ ...a, capa: c.n, x: c.xyz[k * 3], y: c.xyz[k * 3 + 1], z: c.xyz[k * 3 + 2], g: (c.lx || c.px) })));
    ok(vt.map((v) => v.punto).join() === '1,2,3,4,5' && vt.map((v) => v.vertice).join() === '1,2,1,2,3' && vt.every((v) => v.codigo === v.capa),
      'Vértices guardados como puntos: numerados seguidos (1 a 5), con su orden en la medición y el nombre de la capa como código');
    ok(vt.every((v) => { const k = (+v.vertice - 1) * 3; return v.x === v.g[k] && v.y === v.g[k + 1] && v.z === v.g[k + 2] && isFinite(v.z); }),
      'Cada vértice tiene las mismas E, N y Z que la línea o el área medida (con cota, al estar enganchados)');
    // exportar solo las mediciones a TXT: un punto por vértice, con su capa como código
    await H(() => { const W = window.__htmlcad; for (const ent of W.E.archivos) if (!ent.mediciones) ent.a.capas.forEach((c, i) => { c.visible = false; W.visor.visible(ent.id + ':' + i, false); }); });
    await page.click('#bExportar'); await page.waitForSelector('dialog[open] #exOk');
    await page.selectOption('dialog[open] #exFmt', 'csv'); await page.selectOption('dialog[open] #exQue', 'visibles');
    await page.selectOption('dialog[open] #exSep', ','); await page.selectOption('dialog[open] #exOrden', 'PENZD');
    if (await page.isChecked('dialog[open] #exVert')) await page.uncheck('dialog[open] #exVert');
    await page.fill('dialog[open] #exNombre', 'mediciones');
    const [dm] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('dialog[open] #exOk')]);
    const destM = path.join(descargas, dm.suggestedFilename()); await dm.saveAs(destM);
    const lm = fs.readFileSync(destM, 'utf8').split(/\r?\n/).filter((x) => /^\d/.test(x));
    ok(lm.length === 5 && lm.map((x) => x.split(',')[0]).join() === '1,2,3,4,5' && lm.map((x) => x.split(',').pop()).join() === 'Linea01,Linea01,Area01,Area01,Area01',
      `Las mediciones se exportan a TXT sin «Incluir vértices»: ${lm.length} puntos (${lm[0]} …)`);
    await H(() => { const W = window.__htmlcad; for (const ent of W.E.archivos) ent.a.capas.forEach((c, i) => { c.visible = true; W.visor.visible(ent.id + ':' + i, true); }); });
    await foto('14-area');
    await page.keyboard.press('Escape');
    ok(await H(() => !window.__htmlcad.medida.activa), 'Esc sale de la medición');

    // V0.7.0: ángulo con tres clics (atrás, estación, adelante), con las coordenadas originales en doble precisión
    await page.click('#bMedir'); await page.click('#medModos [data-modo="ang"]');
    await page.selectOption('#medUnid', 'ambas');
    // posiciones en pantalla recalculadas (la vista puede haber cambiado desde la medición anterior)
    const [a2, b2, c2] = [await enPantalla(k2, ia), await enPantalla(k2, ib), await enPantalla(k2, ic)];
    await page.mouse.click(a2[0], a2[1]); await page.mouse.click(b2[0], b2[1]); await page.mouse.click(c2[0], c2[1]);
    const an = await H((k) => {
      const W = window.__htmlcad, { datos, capa } = W.visor.capas.get(k[0]), M = W.medida;
      const orig = k.slice(1).map((i) => { const x = capa.puntos.xyz[i * 3], y = capa.puntos.xyz[i * 3 + 1], q = datos.aVista ? datos.aVista(x, y) : [x, y]; return [q[0], q[1], capa.puntos.xyz[i * 3 + 2]]; });
      const [pa, pe, pc] = orig, u = [pa[0] - pe[0], pa[1] - pe[1]], w = [pc[0] - pe[0], pc[1] - pe[1]];
      let indep = -Math.atan2(u[0] * w[1] - u[1] * w[0], u[0] * w[0] + u[1] * w[1]); if (indep < 0) indep += 2 * Math.PI;
      const r = M.resultado();
      return { exactas: M.va.every((p, i) => p[0] === orig[i][0] && p[1] === orig[i][1] && p[2] === orig[i][2]), t: M.terminada, hz: r.hz, indep,
        txt: document.querySelector('#medRes').textContent, guardar: !document.querySelector('#medGuardar').disabled };
    }, [k2, ia, ib, ic]);
    ok(an.exactas, 'Al enganchar, el ángulo usa las coordenadas originales del archivo (doble precisión, idénticas bit a bit)');
    const difSeg = Math.abs(an.hz - an.indep) * 180 / Math.PI * 3600;
    ok(an.t && an.guardar && difSeg < 1e-6, `Ángulo con tres clics: ${(an.hz * 180 / Math.PI).toFixed(6)}°, igual a la fórmula independiente (${difSeg.toExponential(1)}″)`);
    ok(/A derechas/.test(an.txt) && /^Ángulo/.test(an.txt) && /″/.test(an.txt) && / g/.test(an.txt) && /Deflexión/.test(an.txt), 'El panel da el ángulo en sexagesimal y centesimal, con conjugado, deflexión y acimuts');
    await foto('14b-angulo');
    await page.selectOption('#medUnid', 'cen');
    const soloG = await H(() => document.querySelector('#medRes').textContent);
    ok(!/″/.test(soloG) && / g/.test(soloG), 'Con «Centesimal» solo salen gon');
    await page.click('#medGuardar');
    const capAng = await H(() => { const e = window.__htmlcad.E.archivos.find((x) => x.mediciones), c = e.a.capas.find((x) => x.nombre === 'Angulo01'); return c && { l: c.lineas.length, at: c.lineas[0].attr, v: c.puntos.attr.map((x) => x.vertice).join() }; });
    ok(capAng && capAng.l === 1 && /^\d+° \d\d′ \d\d\.\d{6}″$/.test(capAng.at.angulo) && /^\d+\.\d{10} g$/.test(capAng.at.angulo_g) && capAng.v === 'atras,estacion,adelante',
      `El ángulo se guarda en la capa «Angulo01» con todos sus decimales (${capAng && capAng.at.angulo} · ${capAng && capAng.at.angulo_g})`);
    // V0.7.1: la medición terminada se queda dibujada con su etiqueta hasta cerrar Medir
    await page.click('#medModos [data-modo="dist"]');
    await page.mouse.click(a2[0], a2[1]); await page.mouse.click(b2[0], b2[1]);
    await page.mouse.click(c2[0], c2[1]);
    const fijas = await H(() => { const M = window.__htmlcad.medida; return { h: M.hechas.map((x) => x.modo).join(), et: M.hechas.map((x) => M.etiqueta(x.modo, x.va).join(' | ')) }; });
    ok(fijas.h === 'ang,dist' && /^D: [\d.]+ m$/.test(fijas.et[1]) && /( g|″)$/.test(fijas.et[0]), `Mediciones terminadas que siguen en el dibujo: ${fijas.h} (${fijas.et.join(' ; ')})`);
    await page.click('#medModos [data-modo="area"]');
    await page.mouse.click(a2[0], a2[1]); await page.mouse.click(b2[0], b2[1]); await page.mouse.dblclick(c2[0], c2[1]);
    const etA = await H(() => { const M = window.__htmlcad.medida, r = M.resultado(); return { t: M.etiqueta('area', M.absolutos(false)), area: r.area, per: r.perimetro }; });
    ok(etA.t.length === 3 && etA.t[1] === 'P: ' + etA.per.toFixed(3).replace(/0+$/, '').replace(/\.$/, '') + ' m' && /^A: .* m²$/.test(etA.t[2]), `Etiqueta del área: ${etA.t.join(' | ')}`);
    await foto('14c-etiquetas');
    await page.selectOption('#medUnid', 'ambas');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    ok(await H(() => window.__htmlcad.medida.hechas.length === 0), 'Al cerrar Medir se borran las mediciones dibujadas');
    ok(await H(() => !window.__htmlcad.medida.activa), 'Esc sale de la medición de ángulos');

    // 8) tabla: todo un archivo al pulsar su nombre, y datos de altura de las líneas
    await page.click('#bTabla');
    await page.click('.archivo[data-id="2"] .arch-nombre');
    const t = await H(() => {
      const H = window.__htmlcad, a = H.E.archivos[1].a;
      return { titulo: document.querySelector('.tabla-titulo').textContent, pest: [...document.querySelectorAll('#tabla .pestanas button')].map((b) => b.textContent),
        filas: document.querySelectorAll('#tabla tbody tr[data-i]').length, total: a.capas.reduce((s, c) => s + c.puntos.xyz.length / 3, 0), sel: document.querySelector('.arch-nombre.sel')?.textContent };
    });
    ok(/todas las capas/.test(t.titulo) && t.sel === 'terreno_R12.dxf' && t.pest.join() === 'Puntos,Líneas,Textos,Superficies', `Pulsar el nombre del archivo muestra todas sus capas (${t.pest.join(', ')})`);
    const nPts = await H(() => { const c = document.querySelector('#tabla .tabla-cuerpo'); c.scrollTop = 1e9; c.dispatchEvent(new Event('scroll')); const f = document.querySelectorAll('#tabla tbody tr[data-i]'); return +f[f.length - 1].children[0].textContent; });
    ok(nPts === t.total, `La pestaña Puntos reúne los ${t.total} puntos de todas las capas del archivo`);
    // tabla de puntos de un TXT: # | Punto | E | N | Z | Código | Capa
    await page.click('.archivo[data-id="1"] .arch-nombre');
    const tp = await H(() => {
      const a = window.__htmlcad.E.archivos[0].a, c0 = a.capas.find((c) => c.puntos.xyz.length);
      return { cab: [...document.querySelectorAll('#tabla thead th')].map((x) => x.textContent), f: [...document.querySelector('#tabla tbody tr[data-i]').children].map((td) => td.textContent), at: c0.puntos.attr[0], capa: c0.nombre };
    });
    ok(tp.cab.join('|') === '#|Punto|E (X)|N (Y)|Z|Código|Capa' && tp.f[1] === tp.at.punto && tp.f[5] === tp.at.codigo && tp.f[6] === tp.capa, `Tabla de puntos del TXT: ${tp.cab.join(' | ')}`);
    await page.click('.archivo[data-id="2"] .arch-nombre');
    await page.click('#tabla .pestanas [data-tipo="linea"]');
    const lin = await H(() => {
      const H = window.__htmlcad, a = H.E.archivos[1].a;
      const cab = [...document.querySelectorAll('#tabla thead th')].map((x) => x.textContent);
      const filas = [...document.querySelectorAll('#tabla tbody tr[data-i]')].map((tr) => [...tr.children].map((td) => td.textContent));
      // cálculo independiente de la primera línea de cada capa con líneas
      const esperadas = [];
      for (const c of a.capas) for (const l of c.lineas) {
        const x = l.xyz, n = x.length / 3; let l3 = 0;
        const idx = [...Array(n).keys()]; if (l.cerrada) idx.push(0);
        for (let k = 1; k < idx.length; k++) { const p = idx[k - 1] * 3, q = idx[k] * 3; l3 += Math.sqrt((x[q] - x[p]) ** 2 + (x[q + 1] - x[p + 1]) ** 2 + (x[q + 2] - x[p + 2]) ** 2); }
        const zf = l.cerrada ? x[2] : x[x.length - 1];
        esperadas.push([c.nombre, l3.toFixed(3), x[2].toFixed(3), zf.toFixed(3), (zf - x[2]).toFixed(3)]);
      }
      return { cab, filas, esperadas };
    });
    const ix = (h) => lin.cab.indexOf(h);
    ok(['Capa', 'Longitud 2D', 'Longitud 3D', 'Z inicio', 'Z fin', 'Desnivel'].every((h) => ix(h) > 0), 'Líneas: columnas Capa, Longitud 2D, Longitud 3D, Z inicio, Z fin y Desnivel');
    const num = (v) => v.replace(/\s/g, '').replace(',', '.');
    const coinciden = lin.filas.length === lin.esperadas.length && lin.filas.every((f, k) => {
      const e = lin.esperadas[k];
      const igual = (h, v) => Math.abs(+num(f[ix(h)]) - +v) < 0.0006;
      return f[ix('Capa')] === e[0] && igual('Longitud 3D', e[1]) && igual('Z inicio', e[2]) && igual('Z fin', e[3]) && igual('Desnivel', e[4]);
    });
    ok(coinciden, `Longitud 3D, cotas y desnivel de las ${lin.filas.length} líneas coinciden con un cálculo independiente` + (coinciden ? '' : ': ' + JSON.stringify(lin.filas.slice(0, 2)) + ' / ' + JSON.stringify(lin.esperadas.slice(0, 2))));
    // pulsar una fila de otra capa del archivo abre su ficha
    const ultima = lin.filas.length - 1;
    await page.click(`#tabla tbody tr[data-i="${ultima}"]`);
    const ficha = await page.textContent('#ficha');
    ok(ficha.includes(lin.esperadas[ultima][0]) && ficha.includes('Círculo') && ficha.includes('Radio') && // esa fila es un CIRCLE
       await H(() => window.__htmlcad.E.tablaArch === 2), `Pulsar una fila abre la ficha del elemento de su capa (${lin.esperadas[ultima][0]}) sin salir de la tabla del archivo`);
    await foto('15-tabla-archivo');
    // V0.7.1: un TXT de puntos sin códigos no tiene capas: color y recuento en la línea del archivo
    const txt = path.join(descargas, 'poligonal.txt');
    fs.writeFileSync(txt, ['R2      440120.500    4474250.100   655.120', 'A1      440150.000    4474200.000   654.850', 'A2      440198.412    4474235.678   655.410', 'A3      440245.105    4474210.330   656.020',
      'A4      440280.890    4474165.915   655.890', 'A5      440230.440    4474120.450   654.980', 'A6      440185.110    4474150.220   654.710'].join('\r\n') + '\r\n');
    const nAntes = await H(() => window.__htmlcad.E.archivos.length);
    await page.setInputFiles('#entrada', [txt]);
    const dlg = await page.waitForSelector('dialog[open] #ipOk', { timeout: 5000 }).catch(() => null);
    if (dlg) await page.click('dialog[open] #ipOk');
    await page.waitForFunction((n) => window.__htmlcad.E.archivos.length === n + 1, nAntes);
    const sc = await H(() => { const e = window.__htmlcad.E.archivos.at(-1), d = document.querySelector(`#capas .archivo[data-id="${e.id}"]`); return { capas: e.a.capas.length, sin: d.classList.contains('sin-capas'), ul: !!d.querySelector('ul'), color: !!d.querySelector('.arch-cab input[type=color]'), cuenta: d.querySelector('.arch-cab .cuenta')?.textContent }; });
    ok(sc.capas === 1 && sc.sin && !sc.ul && sc.color && sc.cuenta === '7 pt', `TXT sin códigos: sin lista de capas; color y «${sc.cuenta}» en la línea del archivo (${JSON.stringify(sc)})`);
    // V0.7.5: en la hoja, el papel de una columna se elige pulsando su cabecera
    const idTxt = await H(() => window.__htmlcad.E.archivos.at(-1).id);
    if (await page.isHidden('#tabla') && await page.isHidden('#hoja')) await page.click('#bTabla');
    await page.click(`.archivo[data-id="${idTxt}"] [data-acc="tablaArch"]`);
    if (await page.isHidden('#tabla')) await page.click('#bTabla');
    await page.click('#tabla .tabla-editar');
    await page.waitForFunction(() => window.__htmlcad.hoja.doc?.nombre === 'poligonal.txt' && !document.querySelector('#hoja').hidden);
    ok(await H((id) => document.querySelector(`#capas .archivo[data-id="${id}"]`).classList.contains('sin-capas') && !document.querySelector(`#capas .archivo[data-id="${id}"] ul`), idTxt), 'Al editar el TXT sin códigos, el panel sigue sin lista de capas');
    const papel = () => H(() => window.__htmlcad.hoja.doc.papeles.slice(0, window.__htmlcad.hoja.doc.ncol).join(''));
    const papel0 = await papel();
    await page.click('#hoja thead th[data-c="0"]');
    ok(await page.isVisible('.hoja-menu:not([hidden])') && (await page.textContent('.hoja-menu')).includes('Columna A'), 'Pulsar la cabecera A abre el menú del papel de la columna');
    await page.locator('.hoja-menu .mi').filter({ hasText: /^Código/ }).click();
    ok((await papel())[0] === 'D', `La columna A pasa a ser el código (${papel0} → ${await papel()})`);
    const ents = await H(() => { const e = window.__htmlcad.E.archivos.find((x) => x.doc === window.__htmlcad.hoja.doc); return e.a.capas.map((c) => c.nombre); });
    ok(ents.length > 1, `Con la columna A como código, el archivo se reparte en capas por código (${ents.length})`);
    const iE = papel0.indexOf('E');
    await page.click(`#hoja thead th[data-c="${iE}"]`);
    await page.locator('.hoja-menu .mi').filter({ hasText: /^Atributo/ }).click();
    ok((await papel())[iE] === 'E', 'No se puede quitar el papel Este sin dárselo antes a otra columna');
    await page.click('#hoja [data-a="deshacer"]').catch(() => page.keyboard.press('Control+z'));
    // V0.7.5: con la hoja abierta, elegir otro archivo cambia la hoja (o, si no es de puntos, pasa a su tabla)
    await page.click('.archivo[data-id="1"] [data-acc="tablaArch"]');
    await page.waitForFunction(() => window.__htmlcad.hoja.doc?.nombre === 'puntos_PENZD.csv', null, { timeout: 5000 }).catch(() => {});
    ok(await H(() => window.__htmlcad.hoja.doc?.nombre) === 'puntos_PENZD.csv' && await page.isVisible('#hoja'), 'Con la hoja abierta, pulsar otro texto de puntos abre su hoja');
    await page.click('.archivo[data-id="2"] [data-acc="tablaArch"]');
    ok(await page.isHidden('#hoja') && await page.isVisible('#tabla') && await H(() => window.__htmlcad.E.tablaArch === 2), 'Con la hoja abierta, pulsar un DXF cierra la hoja y muestra su tabla');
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
