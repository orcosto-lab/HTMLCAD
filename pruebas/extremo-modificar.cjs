// Prueba de extremo a extremo de lo de modificar en el modo «Editar» sobre el HTML compilado: seleccionar, mover, vértices,
// datos, unir, partir, cerrar y borrar, en el dibujo, en un DXF y en un texto de puntos, con un solo historial.
// Uso: node pruebas/extremo-modificar.cjs [--capturas carpeta]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const { TRABAJO, NAVEGADOR, chromium } = require('./entorno.cjs');
const HTML = pathToFileURL(path.join(TRABAJO, 'salida', 'HTMLCAD.html')).href;
const MUESTRAS = path.join(__dirname, 'muestras');
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const CAPT = arg('--capturas');

let fallos = 0;
const ok = (cond, txt) => { console.log((cond ? '  ✔ ' : '  ✘ ') + txt); if (!cond) fallos++; };
const cerca = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const iguales = (a, b, tol = 1e-6) => a.length === b.length && a.every((v, i) => (Number.isNaN(b[i]) ? Number.isNaN(v) : cerca(v, b[i], tol)));

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-mod-'));
  const args = ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const nav = await chromium.launch({ executablePath: NAVEGADOR, headless: false, args });
  const errores = [];
  const abrir = async (op) => {
    const ctx = await nav.newContext(op), p = await ctx.newPage();
    p.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error') errores.push('consola: ' + m.text()); });
    await p.addInitScript(() => { window.showSaveFilePicker = undefined; });
    await p.goto(HTML);
    await p.waitForFunction(() => window.__htmlcad?.tListo);
    return p;
  };
  let page = await abrir({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  const H = (fn, a) => page.evaluate(fn, a);
  const foto = async (n) => { if (CAPT) await page.screenshot({ path: path.join(CAPT, n + '.png') }); };
  const el = () => H(() => window.__htmlcad.E.archivos.find((e) => e.dibujo).dibujo.elementos);
  const en = () => H(() => window.__htmlcad.trazo.modo);
  const modo = async (m) => { if (await en() !== m) await page.click(`#dibModos [data-modo="${m}"]`); }; // pulsar la activa la deja
  const elegido = () => H(() => { const s = window.__htmlcad.trazo.mod.sel; return s && { t: s.el.t, n: s.el.n, k: s.k, base: !!s.base, xyz: s.el.xyz && [...s.el.xyz] }; });
  const activas = () => H(() => [...document.querySelectorAll('.dib-grupo')][1] && [...[...document.querySelectorAll('.dib-grupo')][1].querySelectorAll('button')].filter((b) => !b.disabled).map((b) => b.textContent).join());
  const pausa = () => page.waitForTimeout(950); // más que un doble clic
  const aviso = () => page.textContent('#aviso');
  const px = (x, y, z = null) => H(([X, Y, Z]) => {
    const v = window.__htmlcad.visor, r = document.querySelector('#lienzo').getBoundingClientRect(), s = v.matrizPantalla()(X - v.origen[0], Y - v.origen[1], Z == null ? 0 : Z - v.origen[2]);
    return [r.left + s[0], r.top + s[1]];
  }, [x, y, z]);
  const clic = async (x, y, z) => { const [a, b] = await px(x, y, z); await page.mouse.move(a, b); await page.waitForTimeout(40); await page.mouse.click(a, b); await page.waitForTimeout(60); };
  const arrastrar = async (de, a) => { const p = await px(...de), q = await px(...a); await page.mouse.move(...p); await page.mouse.down(); await page.mouse.move((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, { steps: 3 }); await page.waitForTimeout(40); await page.mouse.move(...q); await page.waitForTimeout(40); await page.mouse.up(); await page.waitForTimeout(60); };
  const escribir = async (campos) => { for (const [id, v] of Object.entries(campos)) await page.fill('#' + id, String(v)); };
  const crear = async (m, cod, vs) => { for (const v of vs) { await modo(m); await escribir({ dibCod: cod, dibE: v[0], dibN: v[1], dibZ: v[2] ?? '' }); await page.click('#dibAñadir'); } if (m === 'poli') await page.click('#dibTerminar'); };
  /** Selecciona lo que hay en un sitio y pulsa una herramienta. */
  const usar = async (m, ...p) => { if (await en() !== 'sel') await page.click('#dibCancelar'); await clic(...p); await modo(m); await page.waitForTimeout(60); };
  const camara = () => H(() => window.__htmlcad.visor.cajaPlanta().join());
  /** Cierra todos los archivos, sin que pregunte por los cambios. */
  const vaciar = async () => {
    await H(() => window.__htmlcad.E.archivos.forEach((x) => { x.cambios = undefined; if (x.dibujo) x.dibujo.sucio = false; if (x.doc) x.doc.sucio = false; }));
    for (let i = 0; i < 9 && await H(() => window.__htmlcad.E.archivos.length); i++) { await H(() => document.querySelector('#capas [data-acc="quitar"]').click()); await page.waitForTimeout(30); }
  };
  try {
    // 1) el panel y lo dibujado
    await page.click('#bDibujar');
    ok(await page.textContent('#bDibujar') === 'Editar' && await page.textContent('#panelTitulo') === 'Editar' && (await page.locator('.dib-grupo b').allTextContents()).join() === 'Dibujar,Modificar', '«Editar» abre el panel con los grupos Dibujar y Modificar');
    const X = 440000, Y = 4470000;
    await crear('punto', 'ARQ', [[X, Y, 100], [X + 40, Y + 30, 105]]);
    await crear('linea', 'EJE', [[X + 5, Y + 5, 10], [X + 15, Y + 5, 20]]);
    await crear('poli', 'BORD', [[X + 20, Y + 5, 1], [X + 30, Y + 5, 2], [X + 30, Y + 15, 3], [X + 20, Y + 15, 4]]);
    await H(() => window.__htmlcad.visor.ajustar());

    // 2) mover
    const cam = await camara();
    ok(await activas() === '', 'Sin nada seleccionado no se puede modificar');
    await clic(X, Y);
    ok((await elegido())?.t === 'p' && await activas() === 'Mover,Datos,Borrar' && !(await page.isVisible('#dibZ')) && !(await page.isVisible('#dibNum')), 'Seleccionado un punto, se encienden solo las herramientas que valen, sin enseñar sus datos');
    await clic(X + 37, Y + 10);
    ok(await elegido() === null, 'Pulsar en vacío lo suelta');
    await clic(X + 10, Y + 5);
    ok((await elegido())?.t === 'l' && await activas() === 'Mover,Vértices,Datos,Perpendicular,Unir,Partir,Cerrar,Borrar', 'Con una línea valen todas');
    await foto('m0-seleccionar');
    await modo('punto');
    ok(await elegido() === null, 'Pulsar una herramienta de dibujar anula la selección');
    await page.click('#dibCancelar'); await arrastrar([X, Y], [X + 0.5, Y]);
    ok((await el())[0].x === X && await camara() !== cam, 'Seleccionando, arrastrar sobre un punto desplaza la vista y no lo mueve');
    await arrastrar([X + 0.5, Y], [X, Y]); await H(() => window.__htmlcad.visor.ajustar());
    await usar('mover', X, Y);
    ok(await page.inputValue('#dibE') === '440000.000' && await page.inputValue('#dibZ') === '100.000', 'Mover: al coger un punto salen sus coordenadas');
    { const [a, b] = await px(X, Y); await page.mouse.click(a + 6, b + 4); await page.waitForTimeout(60); }
    ok((await el())[0].x === X && await en() === 'mover', 'Volver a pulsar el punto cogido no lo mueve'); await pausa();
    await clic(X + 40, Y + 30);
    ok(await en() === 'sel' && (await elegido())?.n === '1', 'Al acabar se vuelve a «Seleccionar» y el punto sigue seleccionado');
    ok(iguales(Object.values((({ x, y, z }) => ({ x, y, z }))((await el())[0])), [X + 40, Y + 30, 105]), 'Clic y destino: enganchado a otro punto, toma su sitio y su cota');
    ok(/Punto movido 50 m\. Cota: 100 → 105\./.test(await aviso()), `Y dice cuánto y cómo cambia la cota: ${await aviso()}`);
    await page.click('#dibDeshacer');
    ok((await el())[0].x === X && (await el())[0].z === 100, 'Deshacer lo devuelve');
    await usar('mover', X, Y); const cam2 = await camara(); await arrastrar([X, Y], [X + 3, Y + 2]);
    let e = (await el())[0];
    ok(cerca(e.x, X + 3, 0.1) && cerca(e.y, Y + 2, 0.1) && e.z === 100 && await camara() === cam2, 'Arrastrar con el ratón mueve el punto, conserva su cota y no mueve la vista');
    await modo('mover'); await escribir({ dibN: '4470001,5' }); await page.press('#dibN', 'Enter'); await page.waitForTimeout(60);
    const e1 = (await el())[0];
    ok(e1.x === e.x && e1.y === Y + 1.5 && e1.z === 100, 'Con coordenadas escritas; la que no se toca conserva todos sus decimales');
    await usar('mover', X + 10, Y + 5); ok(!(await elegido()).base, 'Una línea se coge después, por donde se señale');
    await clic(X + 10, Y + 5); ok((await elegido()).base, 'Y queda cogida');
    const esc = []; for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); esc.push(await en() + ':' + JSON.stringify(((s) => s && s.base)(await elegido()))); }
    ok(esc.join() === 'mover:false,sel:false,sel:null' && await page.isVisible('#dibujar'), `Esc, paso a paso: lo cogido, la herramienta y la selección (${esc})`);
    await usar('mover', X + 10, Y + 5); await clic(X + 5, Y + 5); await pausa(); await clic(X + 20, Y + 5);
    e = (await el())[2];
    ok(iguales(e.xyz, [X + 20, Y + 5, 10, X + 30, Y + 5, 20]), 'Una línea cogida por su extremo se lleva a otro vértice y conserva sus cotas');
    await foto('m1-mover');
    await page.keyboard.press('Control+z');
    ok(iguales((await el())[2].xyz, [X + 5, Y + 5, 10, X + 15, Y + 5, 20]), 'Ctrl+Z la devuelve');
    ok(await elegido() === null, 'Y suelta la selección'); const lejos = await camara(); await arrastrar([X + 37, Y + 10], [X + 35, Y + 12]);
    ok(await camara() !== lejos, 'Arrastrar donde no hay nada mueve la vista');
    await H(() => window.__htmlcad.visor.ajustar());

    // 3) vértices
    await usar('vert', X + 25, Y + 5);
    ok(/Pulsa un vértice/.test(await page.textContent('#dibPaso')), 'Vértices: con la línea ya seleccionada');
    await clic(X + 25, Y + 5);
    e = (await el())[3];
    ok(e.xyz.length === 15 && cerca(e.xyz[3], X + 25, 0.1) && e.xyz[4] === Y + 5 && cerca(e.xyz[5], 1.5, 0.01) && /llévalo/.test(await aviso()), 'Un clic entre dos vértices pone uno nuevo, con la cota de la línea');
    await foto('m2-vertices');
    await escribir({ dibE: X + 25, dibN: Y + 2, dibZ: '7' }); await page.click('#dibAñadir'); await page.waitForTimeout(60);
    ok(iguales((await el())[3].xyz.slice(3, 6), [X + 25, Y + 2, 7]), 'Y se lleva a su sitio con coordenadas y cota');
    await modo('vert'); await arrastrar([X + 30, Y + 5], [X + 15, Y + 5]);
    e = (await el())[3];
    ok(iguales(e.xyz.slice(6, 9), [X + 15, Y + 5, 20]), 'Arrastrar un vértice hasta otro lo deja exacto, con su cota');
    await modo('vert'); await clic(X + 38, Y + 3); ok(/no está la línea seleccionada/.test(await aviso()), 'Fuera de la línea se avisa'); await clic(X + 25, Y + 2); await page.click('#dibQuitarV'); await page.waitForTimeout(60);
    ok((await el())[3].xyz.length === 12, '«Quitar vértice» lo quita');
    for (let i = 0; i < 4; i++) await page.click('#dibDeshacer');
    ok(iguales((await el())[3].xyz, [X + 20, Y + 5, 1, X + 30, Y + 5, 2, X + 30, Y + 15, 3, X + 20, Y + 15, 4]), 'Cuatro pasos de deshacer la dejan como estaba');

    // 4) datos
    await usar('datos', X + 40, Y + 30);
    ok(await page.inputValue('#dibNum') === '2' && await page.inputValue('#dibCod') === 'ARQ' && await page.inputValue('#dibZ') === '105.000', 'Datos: salen el número, el código y la cota');
    await foto('m3-datos');
    await escribir({ dibNum: '1' }); await page.click('#dibAñadir');
    ok((await el())[1].n === '2' && /ya tiene un punto 1/.test(await aviso()), 'Un número repetido se rechaza');
    await escribir({ dibNum: '50', dibCod: 'POZO', dibZ: '99,5' }); await page.press('#dibCod', 'Enter'); await page.waitForTimeout(60);
    e = (await el())[1];
    ok(e.n === '50' && e.c === 'POZO' && e.z === 99.5 && e.x === X + 40, 'Se cambian los tres');
    ok(await H(() => window.__htmlcad.E.archivos[0].a.capas.map((c) => c.nombre).join()) === 'ARQ,POZO,EJE,BORD', 'Y el punto pasa a la capa de su código');
    ok((await elegido())?.n === '50', 'Sin dejar de estar seleccionado');
    await usar('datos', X + 25, Y + 5); await escribir({ dibZ: '12' }); await page.click('#dibAñadir'); await page.waitForTimeout(60);
    e = (await el())[3];
    ok([2, 5, 8, 11].every((i) => e.xyz[i] === 12), 'La cota de una línea se pone a todos sus vértices');
    await page.click('#dibDeshacer');
    await modo('punto');
    ok(await page.inputValue('#dibCod') === 'BORD' && await page.inputValue('#dibNum') === '51', 'Al volver a dibujar están el código que había y el número que toca');

    // 5) unir, partir y cerrar
    await page.click('#dibCancelar'); await usar('unir', X + 10, Y + 5); await clic(X + 25, Y + 5);
    e = await el();
    ok(e.length === 3 && iguales(e[2].xyz, [X + 5, Y + 5, 10, X + 15, Y + 5, 20, X + 20, Y + 5, 1, X + 30, Y + 5, 2, X + 30, Y + 15, 3, X + 20, Y + 15, 4]) && /tramo nuevo de 5 m/.test(await aviso()), 'Unir: por los extremos cercanos, y avisa del tramo nuevo');
    ok((await elegido())?.xyz.length === 18, 'La línea unida queda seleccionada');
    await modo('partir'); await clic(X + 20, Y + 5);
    e = await el();
    ok(e.length === 4 && e[2].xyz.length === 9 && e[3].xyz.length === 12 && iguales(e[3].xyz.slice(0, 3), [X + 20, Y + 5, 1]), 'Partir por un vértice');
    ok((await elegido())?.xyz.length === 9, 'Queda seleccionada la primera parte');
    await modo('partir'); await clic(X + 10, Y + 5);
    e = await el();
    ok(e.length === 5 && cerca(e[2].xyz[3], X + 10, 0.1) && cerca(e[2].xyz[5], 15, 0.1), 'Y por un sitio cualquiera, con su cota');
    await usar('cerrar', X + 25, Y + 5);
    ok((await el())[4].cerrada && /Abrir/.test(await activas()) && !/Unir/.test(await activas()), 'Cerrar una línea, al pulsar el botón, que pasa a «Abrir»');
    await page.click('#dibCancelar', { timeout: 100 }).catch(() => {}); await clic(X + 20, Y + 10); await modo('cerrar');
    ok(!(await el())[4].cerrada, 'Y abrirla, también pulsando el tramo que la cierra');
    await clic(X + 25, Y + 5); await page.keyboard.press('Delete'); await page.waitForTimeout(60);
    ok((await el()).length === 4 && await elegido() === null, 'Borrar una línea con Supr');
    await page.click('#dibSalir');

    // 6) archivos abiertos: un DXF y un texto de puntos
    await page.setInputFiles('#entrada', [path.join(MUESTRAS, 'puntos_PENZD.csv'), path.join(MUESTRAS, 'terreno_R12.dxf')]);
    await page.waitForSelector('dialog[open] #ipOk');
    await page.click('dialog[open] #ipOk');
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 3);
    await H(() => { for (const x of window.__htmlcad.E.archivos) if (!/DXF/i.test(x.a.formato)) x.a.capas.forEach((c, i) => window.__htmlcad.visor.visible(x.id + ':' + i, false)); });
    const dxf = () => H(() => { const x = window.__htmlcad.E.archivos.find((q) => /DXF/i.test(q.a.formato)); return { nombre: x.a.nombre, cambios: x.cambios, capas: x.a.capas.map((c) => ({ p: [...c.puntos.xyz.slice(0, 30)], n: c.puntos.xyz.length / 3, l: c.lineas.length, l0: c.lineas[0] && [...c.lineas[0].xyz].slice(0, 9) })) }; });
    const marca = (re) => H((r) => /•/.test([...document.querySelectorAll('#capas .arch-nombre')].find((x) => new RegExp(r).test(x.textContent)).textContent), re);
    const d0 = await dxf(), ip = d0.capas.findIndex((c) => c.n > 5), il = d0.capas.findIndex((c) => c.l);
    ok(ip >= 0 && il >= 0 && !(await marca('R12')), 'El DXF tiene puntos y líneas, y sin cambios no lleva marca');
    const acercar = (x, y) => H(([a, b]) => { const v = window.__htmlcad.visor; v.ajustarRect(a - v.origen[0] - 6, b - v.origen[1] - 6, a - v.origen[0] + 6, b - v.origen[1] + 6); }, [x, y]);
    const [qx, qy, qz] = d0.capas[ip].p.slice(3, 6);
    await page.click('#bDibujar'); await acercar(qx, qy); await usar('mover', qx, qy); await escribir({ dibE: qx + 1, dibN: qy + 2 }); await page.click('#dibAñadir'); await page.waitForTimeout(60);
    let d = await dxf();
    ok(iguales(d.capas[ip].p.slice(3, 6), [qx + 1, qy + 2, qz], 1e-3) && await marca('R12'), 'Se mueve un punto del DXF abierto y queda la marca de cambios');
    const pintado = await H(([i]) => { const h = window.__htmlcad, x = h.E.archivos.find((q) => /DXF/i.test(q.a.formato)); const p = h.visor.capas.get(x.id + ':' + i).datos.puntos; return [p[3] + h.visor.origen[0], p[4] + h.visor.origen[1]]; }, [ip]);
    ok(iguales(pintado, [qx + 1, qy + 2], 0.01), 'Y se ve en su sitio nuevo');
    const n0 = d.capas[ip].n;
    await modo('borrar'); await page.waitForTimeout(60);
    d = await dxf(); ok(d.capas[ip].n === n0 - 1 && /de «terreno_R12\.dxf»/.test(await aviso()), 'Se borra un punto del DXF y el aviso dice de qué archivo');
    await page.click('#dibDeshacer'); await page.click('#dibDeshacer');
    d = await dxf(); ok(JSON.stringify(d.capas) === JSON.stringify(d0.capas) && !(await marca('R12')), 'Deshecho todo queda idéntico y sin marca');
    // una línea del DXF
    const [ax, ay, az, bx, by] = d0.capas[il].l0;
    await H((i) => { const h = window.__htmlcad, x = h.E.archivos.find((q) => /DXF/i.test(q.a.formato)); x.a.capas.forEach((_, k) => h.visor.visible(x.id + ':' + k, k === i)); }, il);
    await acercar((ax + bx) / 2, (ay + by) / 2); await usar('partir', (ax + bx) / 2, (ay + by) / 2); await clic((ax + bx) / 2, (ay + by) / 2);
    d = await dxf(); ok(d.capas[il].l === d0.capas[il].l + (await H((i) => (window.__htmlcad.E.archivos.find((q) => /DXF/i.test(q.a.formato)).a.capas[i].lineas[0].cerrada ? 0 : 1), il)) || /cerrada/.test(await aviso()), `Se parte una línea del DXF (${await aviso()})`);
    ok(isFinite(az), 'La línea tiene cota');
    // exportar todo lo visible quita la marca
    await H(() => { const h = window.__htmlcad; for (const x of h.E.archivos) x.a.capas.forEach((c, i) => h.visor.visible(x.id + ':' + i, c.visible)); });
    ok(await marca('R12'), 'Con un cambio, vuelve la marca');
    await page.click('#dibSalir'); await page.click('#bExportar'); await page.waitForSelector('dialog[open]');
    await page.locator('dialog[open] input[value="dxf"], dialog[open] option[value="dxf"]').first().evaluate((q) => { if (q.tagName === 'OPTION') { q.parentElement.value = 'dxf'; q.parentElement.dispatchEvent(new Event('change', { bubbles: true })); } else q.click(); });
    await Promise.all([page.waitForEvent('download'), page.click('dialog[open] .principal')]);
    await page.waitForFunction(() => !document.querySelector('dialog'));
    ok(!(await marca('R12')) && await marca('Dibujo') && /«Dibujo» queda sin guardar.*números de los puntos.*«Puntos como bloque» lleva los de los puntos/.test(await aviso()), 'Sin los números de los puntos, el DXF modificado queda guardado y el dibujo no');
    await page.click('#bExportar'); await page.waitForSelector('dialog[open] #exBlq'); await page.selectOption('dialog[open] #exFmt', 'dxf'); await page.check('#exBlq');
    await Promise.all([page.waitForEvent('download'), page.click('dialog[open] .principal')]); await page.waitForFunction(() => !document.querySelector('dialog'));
    ok(!(await marca('R12')) && !(await marca('Dibujo')), 'Exportar todas las capas deja guardado lo modificado');
    // el texto de puntos: se cambian sus celdas
    const csv = () => H(() => { const x = window.__htmlcad.E.archivos.find((q) => /\.csv$/.test(q.a.nombre)); return { doc: x.doc && x.doc.filas.slice(0, 3).map((f) => f.join()), n: x.doc?.filas.length, sucio: x.doc?.sucio, p: [...x.a.capas[0].puntos.xyz.slice(0, 3)], at: x.a.capas[0].puntos.attr[0], capas: x.a.capas.length }; });
    const c0 = await csv();
    await H(() => { const h = window.__htmlcad; for (const x of h.E.archivos) x.a.capas.forEach((_, i) => h.visor.visible(x.id + ':' + i, /\.csv$/.test(x.a.nombre))); });
    await page.click('#bDibujar'); await acercar(c0.p[0], c0.p[1]); await usar('mover', ...c0.p);
    ok(!c0.doc, 'El texto aún no se ha abierto en la hoja');
    await escribir({ dibE: (c0.p[0] + 1.25).toFixed(3) }); await page.click('#dibAñadir'); await page.waitForTimeout(300);
    let c = await csv();
    ok(c.doc && c.sucio && c.doc[0].split(',')[1] === (c0.p[0] + 1.25).toFixed(3) && c.doc[0].split(',')[2] === c0.p[1].toFixed(3) && cerca(c.p[0], c0.p[0] + 1.25), `Mover un punto del texto cambia solo su celda E (${c.doc?.[0]})`);
    ok(await elegido() && await en() === 'sel', 'El punto del texto sigue seleccionado');
    await modo('datos'); await escribir({ dibCod: 'A,B' }); await page.click('#dibAñadir'); await page.waitForTimeout(100);
    ok(/no puede llevar ese signo/.test(await aviso()) && (await csv()).doc[0] === c.doc[0], 'Un código con el separador del texto se rechaza');
    await escribir({ dibCod: 'NUEVO' }); await page.click('#dibAñadir'); await page.waitForTimeout(100);
    ok(/NUEVO/.test((await csv()).doc[0]) && (await csv()).capas === c.capas + 1, 'El código se cambia en el texto y el punto pasa a su capa');
    await H(() => { const h = window.__htmlcad; for (const x of h.E.archivos) x.a.capas.forEach((_, i) => h.visor.visible(x.id + ':' + i, /\.csv$/.test(x.a.nombre))); });
    ok((await elegido())?.t === 'p', 'También tras pasar a otra capa'); await modo('borrar'); await page.waitForTimeout(100);
    ok((await csv()).n === c.n - 1, 'Borrarlo quita su fila');
    for (let i = 0; i < 3; i++) { await page.click('#dibDeshacer'); await page.waitForTimeout(60); }
    c = await csv();
    ok(c.n === 300 && iguales(c.p, c0.p), 'Tres pasos de deshacer devuelven el texto');
    // cambiado después en la hoja: no se pisa
    await page.click('#dibRehacer'); await page.waitForTimeout(60);
    await H(() => { const h = window.__htmlcad, x = h.E.archivos.find((q) => /\.csv$/.test(q.a.nombre)); h.hoja.abrir(x.doc); h.hoja.aplicar([{ r: 5, c: 4, o: x.doc.filas[5][4], n: 'HOJA' }], 'Editar celda'); });
    await page.click('#dibDeshacer');
    ok(/desde la hoja/.test(await aviso()) && await H(() => window.__htmlcad.hoja.doc.filas[5][4]) === 'HOJA', 'Si la hoja ha cambiado después, el paso no se deshace desde aquí y se dice');
    // empezar otra cosa mientras se vuelve a leer el texto
    await usar('mover', ...(await csv()).p);
    await H(() => { const t = window.__htmlcad.trazo; t.mod.soltarEn([t.mod.cogido[0] + 1, t.mod.cogido[1], t.mod.cogido[2]]); t.ponerModo('poli'); }); await page.waitForTimeout(200);
    ok(await en() === 'poli', 'Acabar un cambio no quita la herramienta que se haya empezado mientras'); await page.click('#dibDeshacer'); await page.click('#dibCancelar');
    // con una herramienta activa y sin selección (otro sistema de la vista)
    await usar('mover', ...(await csv()).p); await H(() => window.__htmlcad.trazo.limpiar());
    ok(await en() === 'sel', 'Al descartarse la selección se deja la herramienta');
    // cerrar un archivo olvida sus pasos y lo elegido
    await usar('datos', ...(await csv()).p);
    await H(() => [...document.querySelectorAll('#capas [data-acc="quitar"]')].find((x) => /csv/.test(x.closest('.archivo').textContent)).click());
    await page.click('dialog[open] .principal'); await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 2);
    ok(await H(() => !window.__htmlcad.trazo.mod.sel && window.__htmlcad.trazo.modo === 'sel'), 'Al cerrar el archivo se suelta lo que se había elegido en él');

    // 6b) arcos y círculos
    await vaciar();
    const ultimo = async () => { const l = await el(); return l[l.length - 1]; };
    await modo('arco'); await escribir({ dibCod: 'ACERA' });
    for (const [x, y] of [[X + 10, Y], [X, Y + 10]]) { await escribir({ dibE: x, dibN: y, dibZ: '5' }); await page.click('#dibAñadir'); }
    await escribir({ dibE: X - 10, dibN: Y + 20, dibZ: '' }); await page.click('#dibAñadir');
    ok(await en() === 'arco' && /en línea recta/.test(await aviso()), 'Arco: tres puntos en línea recta no valen, y se dice');
    await escribir({ dibE: X - 10, dibN: Y }); await page.click('#dibAñadir');
    let ac = await ultimo();
    ok(await en() === 'sel' && cerca(ac.arco.cx, X) && cerca(ac.arco.cy, Y) && cerca(ac.arco.r, 10) && !ac.cerrada && ac.xyz.every((v, i) => i % 3 !== 2 || v === 5), 'Arco por 3 puntos, horizontal');
    await H(() => window.__htmlcad.visor.ajustar());
    await modo('circ'); await escribir({ dibCod: 'POZO', dibZ: '6' }); await clic(X, Y + 5);
    ok(await page.textContent('#dibDistT') === 'Radio' && !(await page.isVisible('#dibE')), 'Círculo: marcado el centro, pide el radio');
    { const [a, b] = await px(X + 2, Y + 5); await page.mouse.move(a, b); await page.waitForTimeout(60); } await foto('a1-circulo');
    ok(/R: /.test(await page.textContent('#msg')), 'La barra de estado da el radio');
    await escribir({ dibDist: '1,5' }); await page.press('#dibDist', 'Enter');
    ac = await ultimo(); ok(ac.cerrada && ac.arco.r === 1.5 && cerca(ac.arco.cy, Y + 5, 0.1) && ac.xyz[2] === 6, 'Con el radio escrito');
    await clic(ac.arco.cx + 1.5, ac.arco.cy);
    ok(await activas() === 'Mover,Datos,Perpendicular,Partir,Borrar' && /Círculo seleccionado/.test(await page.textContent('#dibPaso')), 'De un círculo no se mueven vértices, ni se une ni se cierra'); await foto('a2-seleccion');
    await modo('mover'); await clic(ac.arco.cx, ac.arco.cy); await escribir({ dibE: X, dibN: Y + 3, dibZ: '8' }); await page.click('#dibAñadir'); await page.waitForTimeout(60);
    ac = await ultimo(); ok(cerca(ac.arco.cx, X) && cerca(ac.arco.cy, Y + 3) && ac.arco.r === 1.5 && ac.xyz[2] === 8 && cerca(ac.xyz[0], X + 1.5) && /Círculo movido/.test(await aviso()), 'Se mueve cogido por su centro, con coordenadas, y sigue siendo un círculo');
    await modo('datos'); await escribir({ dibZ: '9' }); await page.click('#dibAñadir'); await page.waitForTimeout(60);
    ac = await ultimo(); ok(ac.arco && ac.xyz.every((v, i) => i % 3 !== 2 || v === 9), 'Cambiar su cota tampoco lo deshace');
    // la perpendicular a un arco es su radio
    await page.keyboard.press('Escape'); await clic(X + 10 * Math.cos(1), Y + 10 * Math.sin(1)); ok(/^Arco selec/.test(await page.textContent('#dibPaso')), 'Se selecciona el arco');
    await modo('perp'); await clic(X + 10 * Math.cos(0.77), Y + 10 * Math.sin(0.77)); await page.mouse.move(...await px(X + 13 * Math.cos(0.77), Y + 13 * Math.sin(0.77))); await escribir({ dibDist: '2' }); await page.press('#dibDist', 'Enter');
    const pr = (await ultimo()).xyz, al = (i) => Math.atan2(pr[i + 1] - Y, pr[i] - X);
    ok(cerca(Math.hypot(pr[0] - X, pr[1] - Y), 10) && cerca(Math.hypot(pr[3] - X, pr[4] - Y), 12) && cerca(al(0), al(3), 1e-8), 'La perpendicular a un arco sale según su radio');
    ok(/Arco/.test(await page.textContent('#dibPaso')) && (await elegido()).t === 'l', 'Y el arco sigue seleccionado');
    // exportar y volver a abrir
    await page.click('#dibSalir'); await page.click('#bExportar'); await page.waitForSelector('dialog[open]');
    await page.locator('dialog[open] input[value="dxf"], dialog[open] option[value="dxf"]').first().evaluate((q) => { if (q.tagName === 'OPTION') { q.parentElement.value = 'dxf'; q.parentElement.dispatchEvent(new Event('change', { bubbles: true })); } else q.click(); });
    const [baj] = await Promise.all([page.waitForEvent('download'), page.click('dialog[open] .principal')]); const farc = path.join(dir, 'arcos.dxf'); await baj.saveAs(farc); await page.waitForFunction(() => !document.querySelector('dialog'));
    ok(/\r\nARC\r\n/.test(fs.readFileSync(farc, 'latin1')) && /\r\nCIRCLE\r\n/.test(fs.readFileSync(farc, 'latin1')), 'El DXF lleva un ARC y un CIRCLE');
    await vaciar(); await page.setInputFiles('#entrada', farc); await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 1);
    const cir = () => H(() => window.__htmlcad.E.archivos[0].a.capas.find((c) => c.nombre === 'POZO').lineas.map((l) => ({ c: l.cerrada, a: l.arco, n: l.xyz.length })));
    await clic(X + 1.5, Y + 3); ok(/Círculo/.test(await page.textContent('#ficha')) && /Radio/.test(await page.textContent('#ficha')), 'Abierto de nuevo, su ficha da el centro y el radio'); await page.keyboard.press('Escape');
    await page.click('#bDibujar'); await usar('mover', X + 1.5, Y + 3); await clic(X + 1.5, Y + 3); await escribir({ dibE: X + 4.5 }); await page.click('#dibAñadir'); await page.waitForTimeout(80);
    ok(cerca((await cir())[0].a.cx, X + 3, 1e-5) && cerca((await cir())[0].a.r, 1.5), 'Y en ese DXF se mueve sin dejar de ser un círculo');
    await modo('partir'); await clic(X + 4.5, Y + 3); ok(!(await cir())[0].a && !(await cir())[0].c && /Círculo partido/.test(await aviso()), 'Partido, queda en polilínea y se dice');
    await page.click('#dibDeshacer'); ok((await cir())[0].a && (await cir())[0].c, 'Deshacer lo devuelve entero');
    // el contorno de un polígono: solo perpendicular
    await vaciar(); fs.writeFileSync(path.join(dir, 'pol.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-3.70, 40.40], [-3.699, 40.40], [-3.699, 40.401], [-3.70, 40.401], [-3.70, 40.40]]] } }] }));
    await page.setInputFiles('#entrada', path.join(dir, 'pol.geojson')); await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 1); await H(() => window.__htmlcad.visor.ajustar()); await page.waitForTimeout(100);
    const cont = await H(() => { const v = window.__htmlcad.visor, d = [...v.capas.values()][0].datos.contornos, r = document.querySelector('#lienzo').getBoundingClientRect(), s = v.matrizPantalla()((d[0] + d[3]) / 2, (d[1] + d[4]) / 2, 0), c = v.matrizPantalla()((d[0] + d[3] + d[6] + d[9]) / 4, (d[1] + d[4] + d[7] + d[10]) / 4, 0); return [s, c].map((q) => [q[0] + r.left, q[1] + r.top]); });
    await page.mouse.click(...cont[0]); await page.waitForTimeout(60);
    ok(await activas() === 'Perpendicular', 'Del contorno de un polígono solo se sacan perpendiculares');
    await page.mouse.click(...cont[0]); await page.waitForTimeout(60); ok(await activas() === 'Perpendicular', 'Y se puede pasar de uno a otro sin soltar antes');
    await page.mouse.click((cont[0][0] + cont[1][0]) / 2, (cont[0][1] + cont[1][1]) / 2 + 40); await page.waitForTimeout(60); ok(await elegido() === null, 'Pulsar en su relleno es pulsar en vacío');

    // 7) un DXF con bloques exportado por HTMLCAD: el símbolo y sus textos van con el punto
    await vaciar();
    const ent = (...l) => l.map(([k, v]) => `${k}\n${v}`).join('\n') + '\n';
    const at = (x, t, tag) => [[0, 'ATTRIB'], [8, 'PTS'], [10, x + 1], [20, 1], [30, 7], [40, 0.5], [1, t], [2, tag]];
    const bloque = path.join(dir, 'bloques.dxf');
    fs.writeFileSync(bloque, ent([0, 'SECTION'], [2, 'BLOCKS'], [0, 'BLOCK'], [8, '0'], [2, 'PUNTO'], [70, 2], [10, 0], [20, 0], [30, 0], [0, 'LINE'], [8, '0'], [10, -1], [20, 0], [30, 0], [11, 1], [21, 0], [31, 0], [0, '3DFACE'], [8, '0'], [10, 0], [20, 0], [30, 0], [11, 0.2], [21, 0], [31, 0], [12, 0.2], [22, 0.2], [32, 0], [13, 0.2], [23, 0.2], [33, 0], [0, 'ENDBLK'], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES'],
      ...[100, 110].flatMap((x) => [[0, 'INSERT'], [8, 'PTS'], [66, 1], [2, 'PUNTO'], [10, x], [20, 0], [30, 7], ...at(x, String(x), 'NUMERO'), ...at(x, '7.00', 'COTA'), [0, 'SEQEND']]), [0, 'ENDSEC'], [0, 'EOF']));
    await page.setInputFiles('#entrada', bloque);
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 1);
    const blo = () => H(() => { const c = window.__htmlcad.E.archivos[0].a.capas.find((q) => q.nombre === 'PTS'); return { p: [...c.puntos.xyz], at: c.puntos.attr.map((q) => q.NUMERO), l: c.lineas.map((l) => [...l.xyz]), t: c.textos.map((t) => [t.texto, t.x]), cara: c.tin && [...c.tin.xyz].filter((_, i) => i % 9 < 3) }; });
    await usar('mover', 100, 0); await escribir({ dibN: '3', dibZ: '8' }); await page.click('#dibAñadir'); await page.waitForTimeout(100);
    let b = await blo();
    ok(iguales(b.p, [100, 3, 8, 110, 0, 7]) && iguales(b.l[0], [99, 3, 8, 101, 3, 8]) && iguales(b.l[1], [109, 0, 7, 111, 0, 7]) && b.t[1][0] === '8.00' && b.t[3][0] === '7.00' && iguales(b.cara, [100, 3, 8, 110, 0, 7]) && /Bloque «PUNTO»/.test(await aviso()), 'Un bloque se mueve entero, con sus caras 3D, y su texto de cota se pone al día');
    await pausa(); await H(() => window.__htmlcad.visor.ajustar()); await modo('mover'); await arrastrar([100, 3], [100.93, 3]); // cerca de un brazo de su propio símbolo
    b = await blo(); ok(b.p[2] === 8 && b.p[0] !== 101 && cerca(b.p[0], 100.93, 0.1), 'No se engancha a su propio símbolo');
    await clic(109.3, 0); // el símbolo, no el punto
    ok((await elegido())?.t === 'p' && /Vértices/.test(await activas()), 'Pulsar el símbolo selecciona su bloque, y las herramientas de líneas valen para la suya');
    await modo('vert'); ok((await elegido())?.t === 'l', 'Con ellas se cambia suelta'); await page.click('#dibCancelar');
    ok((await elegido())?.t === 'p', 'Al dejarlas vuelve a estar seleccionado el bloque entero'); await page.click('#bDibujar'); await page.click('#bDibujar'); await usar('borrar', 109.3, 0);
    b = await blo(); ok(b.p.length === 3 && b.l.length === 1 && b.t.length === 2 && b.cara.length === 3, 'Borrar pulsando su símbolo lo quita entero');
    await page.click('#dibDeshacer'); await page.click('#dibDeshacer'); await page.click('#dibDeshacer');
    b = await blo(); ok(iguales(b.p, [100, 0, 7, 110, 0, 7]) && b.l.length === 2 && b.t.length === 4, 'Y deshacer lo devuelve');
    // una cota mal escrita no se toma por «sin cota» al arrastrar
    await usar('mover', 100, 0); await escribir({ dibZ: '650m' }); await arrastrar([100, 0], [104, 2]); await page.waitForTimeout(100);
    ok(iguales((await blo()).p.slice(0, 3), [100, 0, 7]) && /La cota no es un número/.test(await aviso()) && await en() === 'mover', 'Arrastrar con una cota mal escrita se rechaza, y el punto se queda como estaba'); await page.click('#dibCancelar');
    // arrastre interrumpido: se suelta el izquierdo con el derecho aún pulsado
    await usar('mover', 100, 0); const q0 = await px(100, 0), q1 = await px(103, 2);
    await page.mouse.move(...q0); await page.mouse.down(); await page.mouse.move(...q1, { steps: 4 }); await page.mouse.down({ button: 'right' }); await page.mouse.up(); await page.mouse.move(q1[0] + 40, q1[1]); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(80);
    ok(await H(() => window.__htmlcad.visor.ctl.enabled && !window.__htmlcad.trazo.mod.arrastre && window.__htmlcad.trazo.modo === 'sel'), 'Soltar con otro botón pulsado también acaba el arrastre');
    // número escrito a mano
    await modo('punto'); await escribir({ dibNum: '500' }); await usar('datos', 110, 0); ok(await page.inputValue('#dibNum') === '110', 'Datos enseña el número del bloque'); await modo('punto');
    ok(await page.inputValue('#dibNum') === '500', 'El número escrito para dibujar se conserva al cambiar de herramienta');
    // un archivo que se abre con «Editar» abierto cuenta para el número que toca
    fs.writeFileSync(path.join(dir, 'mas.csv'), 'P,E,N,Z,D\n300,104,-9,1,ARQ\n'); await escribir({ dibNum: '' });
    await page.setInputFiles('#entrada', path.join(dir, 'mas.csv')); await page.waitForSelector('dialog[open] #ipOk'); await page.click('dialog[open] #ipOk'); await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 2);
    ok(await page.inputValue('#dibNum') === '301', 'Con «Editar» abierto, el número siguiente cuenta con el archivo que se acaba de abrir');
    // y si se abre con un punto en «Datos», su número no cambia
    fs.writeFileSync(path.join(dir, 'mas2.csv'), 'P,E,N,Z,D\n400,106,-9,1,ARQ\n'); await H(() => window.__htmlcad.visor.ajustarRect(98 - window.__htmlcad.visor.origen[0], -15 - window.__htmlcad.visor.origen[1], 110 - window.__htmlcad.visor.origen[0], -4 - window.__htmlcad.visor.origen[1]));
    await usar('datos', 104, -9); const nd = await page.inputValue('#dibNum');
    await page.setInputFiles('#entrada', path.join(dir, 'mas2.csv')); await page.waitForSelector('dialog[open] #ipOk'); await page.click('dialog[open] #ipOk'); await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 3);
    const nd2 = await page.inputValue('#dibNum'); await page.click('#dibCancelar'); await modo('punto');
    ok(nd === '300' && nd2 === '300' && await page.inputValue('#dibNum') === '401', `Abrir un archivo con «Datos» abierto no cambia el número del punto, y al soltarlo se propone el que toca (${nd}, ${nd2})`); await page.click('#dibCancelar');
    await H(() => [...document.querySelectorAll('#capas .archivo')].find((q) => /mas2\.csv/.test(q.textContent)).querySelector('[data-acc="quitar"]').click()); await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 2);
    await H(() => { const x = window.__htmlcad.E.archivos[1]; [...document.querySelectorAll('#capas .archivo')].find((q) => /mas\.csv/.test(q.textContent)).querySelector('[data-acc="quitar"]').click(); return x.id; }); await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 1);
    // un texto sin columna de cota: se mueve enganchado a algo con cota
    fs.writeFileSync(path.join(dir, 'sincota.csv'), 'P,E,N\n1,104,-4\n2,106,-4\n');
    await page.setInputFiles('#entrada', path.join(dir, 'sincota.csv')); await page.waitForSelector('dialog[open] #ipOk'); await page.click('dialog[open] #ipOk');
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 2);
    ok(await H(() => window.__htmlcad.E.archivos[1].a.capas[0].puntos.xyz.length) === 6, 'Se abre un texto sin cotas');
    await H(() => window.__htmlcad.visor.ajustar()); await usar('mover', 104, -4); await pausa(); await clic(110, 0); await page.waitForTimeout(300);
    ok(iguales(await H(() => [...window.__htmlcad.E.archivos[1].a.capas[0].puntos.xyz.slice(0, 3)]), [110, 0, NaN]), `Sin columna de cota, se mueve y sigue sin cota (${await aviso()})`);
    // una línea a la que se escribe una cota que no puede tener
    await crear('linea', 'OC', [[103, -8], [107, -8]]); await H(() => window.__htmlcad.visor.ajustar());
    await usar('mover', 105, -8); await clic(103, -8); await escribir({ dibN: '-9', dibZ: '5' }); await page.click('#dibAñadir');
    ok((await el())[0].xyz[1] === -8 && /hace falta la de partida/.test(await aviso()), 'Una línea sin cota no se mueve con una cota escrita, y se dice por qué');
    // cambiar el código a una capa oculta la enseña
    await crear('punto', 'VIS', [[104, -7, 1]]);
    await H(() => { const x = window.__htmlcad.E.archivos.find((q) => q.dibujo), i = x.a.capas.findIndex((c) => c.nombre === 'OC'); x.a.capas[i].visible = false; window.__htmlcad.visor.visible(x.id + ':' + i, false); });
    await usar('datos', 104, -7); await escribir({ dibCod: 'OC' }); await page.click('#dibAñadir'); await page.waitForTimeout(80);
    ok(await H(() => window.__htmlcad.E.archivos.find((q) => q.dibujo).a.capas.find((c) => c.nombre === 'OC').visible), 'Pasar un punto a una capa oculta la vuelve a mostrar');

    // 8) un punto COGO de un DWG: su aspa y sus textos van con él
    await vaciar();
    await page.setInputFiles('#entrada', path.join(MUESTRAS, 'civil3d_prueba.dwg'));
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 1, null, { timeout: 60000 });
    const cogo = () => H(() => {
      const a = window.__htmlcad.E.archivos[0].a; let r = null;
      for (const c of a.capas) (c.puntos.attr || []).forEach((t, i) => { if (!r && t?.origen && t.handle && a.capas.some((q) => q.textos.some((x) => x.attr?.clase && x.attr.handle === t.handle))) r = { h: t.handle, p: [...c.puntos.xyz.slice(i * 3, i * 3 + 3)], n: t.punto }; });
      const suyo = (x) => x.attr?.clase && x.attr.handle === r.h;
      return { ...r, textos: a.capas.flatMap((c) => c.textos.filter(suyo).map((x) => [x.texto, x.x, x.y])), lineas: a.capas.flatMap((c) => c.lineas.filter(suyo).map((l) => [...l.xyz])) };
    });
    const g0 = await cogo();
    await H(([x, y]) => { const v = window.__htmlcad.visor; v.ajustarRect(x - v.origen[0] - 3, y - v.origen[1] - 3, x - v.origen[0] + 3, y - v.origen[1] + 3); }, g0.p);
    await usar('mover', g0.p[0], g0.p[1]); await escribir({ dibE: (g0.p[0] + 1).toFixed(3) }); await page.click('#dibAñadir'); await page.waitForTimeout(100);
    const g1 = await cogo(), dx = g1.p[0] - g0.p[0];
    ok(cerca(dx, 1, 1e-3) && g0.lineas.length && g1.lineas.every((l, i) => cerca(l[0] - g0.lineas[i][0], dx)) && g1.textos.every((t, i) => cerca(t[1] - g0.textos[i][1], dx)), `Mover un punto COGO mueve también su aspa y sus textos (${g0.lineas.length} líneas, ${g0.textos.length} textos)`);
    await usar('datos', g1.p[0], g1.p[1]); await escribir({ dibNum: '9876' }); await page.click('#dibAñadir'); await page.waitForTimeout(100);
    ok((await cogo()).n === '9876' && (await cogo()).textos.some((t) => t[0] === '9876'), 'Y cambiar su número cambia el texto que lo enseña');
    await page.click('#dibDeshacer'); await page.click('#dibDeshacer');
    ok(JSON.stringify(await cogo()) === JSON.stringify(g0), 'Deshecho, queda igual que estaba');

    // 9) un archivo en geográficas con la vista en UTM
    await H(() => document.querySelector('#capas [data-acc="quitar"]').click());
    await page.setInputFiles('#entrada', path.join(MUESTRAS, 'terreno.geojson'));
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 1 && window.__htmlcad.E.vista.fam !== 'geo' && /json/i.test(window.__htmlcad.E.archivos[0].a.nombre));
    const geo = () => H(() => { const h = window.__htmlcad, x = h.E.archivos[0], i = x.a.capas.findIndex((c) => c.puntos.xyz.length), p = h.visor.capas.get(x.id + ':' + i).datos.puntos, o = h.visor.origen; return { f: [...x.a.capas[i].puntos.xyz.slice(0, 6)], v: [p[0] + o[0], p[1] + o[1]] }; });
    const j0 = await geo();
    await H(([x, y]) => { const v = window.__htmlcad.visor; v.ajustarRect(x - v.origen[0] - 3, y - v.origen[1] - 3, x - v.origen[0] + 3, y - v.origen[1] + 3); }, j0.v);
    await usar('mover', ...j0.v); const e0 = +(await page.inputValue('#dibE')); await escribir({ dibE: (e0 + 2).toFixed(3) }); await page.click('#dibAñadir'); await page.waitForTimeout(100);
    const j1 = await geo();
    ok(cerca(j1.v[0] - j0.v[0], 2, 0.05) && cerca(j1.v[1], j0.v[1], 0.05) && Math.abs(j1.f[0] - j0.f[0]) < 1e-4 && j1.f[0] !== j0.f[0] && iguales(j1.f.slice(3), j0.f.slice(3), 0), 'En un archivo en geográficas se mueve en la vista y se guarda en grados; los demás no se tocan');
    ok(!errores.length, 'Sin errores en la consola' + (errores.length ? ': ' + errores.join(' | ') : ''));

    // 10) móvil: tocar y tocar el destino
    page = await abrir({ viewport: { width: 412, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await page.tap('#bDibujar'); await crear('punto', 'A', [[X, Y, 5], [X + 20, Y + 20, 6]]); await crear('linea', 'L', [[X, Y + 20, 1], [X + 10, Y + 20, 2]]);
    await H(() => window.__htmlcad.visor.ajustar());
    const tocar = async (x, y) => { const [a, b] = await px(x, y); await page.touchscreen.tap(a, b); await page.waitForTimeout(80); };
    const alto = () => H(() => { const p = document.querySelector('#panel').getBoundingClientRect(), l = document.querySelector('#lienzo').getBoundingClientRect(); return { p: p.height, w: p.width, libre: p.top - l.top, l: l.height }; });
    const h0 = await alto(); await foto('m4-movil');
    ok(h0.w > 400 && h0.p < 0.25 * h0.l, `Móvil: «Editar» va en una franja abajo y deja ver el dibujo (${Math.round(h0.p)} de ${Math.round(h0.l)} px)`);
    await tocar(X, Y + 20); const h1 = await alto(); await foto('m5-movil');
    ok((await elegido())?.t && h1.p < 0.35 * h1.l, `Un toque selecciona (franja de ${Math.round(h1.p)} px)`);
    await page.tap('[data-modo="vert"]').catch(() => {}); await tocar(X + 10, Y + 20);
    ok((await elegido())?.k === 1, 'Vértices: un toque lo coge'); const h2 = await alto(); await foto('m6-movil');
    ok(h2.p < 0.35 * h2.l, `Con la herramienta activa la franja enseña solo lo suyo (${Math.round(h2.p)} px)`);
    await tocar(X + 20, Y + 20);
    ok(iguales((await el())[2].xyz.slice(3), [X + 20, Y + 20, 6]) && await en() === 'sel', 'Y otro toque lo lleva a su destino, enganchado');
    await page.tap('[data-modo="punto"]'); const h3 = await alto(); await foto('m7-movil');
    ok(h3.p < 0.4 * h3.l, `Dibujar un punto: ${Math.round(h3.p)} px`);
    await tocar(X + 10, Y + 8);
    ok((await el()).length === 4 && await en() === 'sel', 'Un toque pone el punto y se vuelve a «Seleccionar»');
    await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(150); const h4 = await alto(); await foto('m8-movil');
    ok(h4.w <= 240, `En horizontal, a la izquierda y más estrecho (${Math.round(h4.w)} px)`);
    ok(!errores.length, 'Sin errores en la consola' + (errores.length ? ': ' + errores.join(' | ') : ''));
  } catch (e) { console.error(String(e).slice(0, 400), e.stack?.match(/extremo-mod\S+/)?.[0]); await foto('m-error'); if (errores.length) console.error(errores); fallos++; }
  await nav.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fallos ? `\n${fallos} fallo(s)` : '\nTodo correcto');
  process.exit(fallos ? 1 : 0);
})();
