// Prueba de extremo a extremo de lo de dibujar en el modo «Editar» sobre el HTML compilado, en un navegador Chromium: puntos, líneas,
// polilíneas 3D, perpendicular desde una línea, deshacer, borrar, copia automática y exportación.
// Uso: node pruebas/extremo-dibujo.cjs [--capturas carpeta]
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

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-dib-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: NAVEGADOR, headless: false, viewport: { width: 1400, height: 900 }, acceptDownloads: true,
    args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errores = [];
  const abrir = async () => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error') errores.push('consola: ' + m.text()); });
    await p.addInitScript(() => { window.showSaveFilePicker = undefined; });
    await p.goto(HTML);
    await p.waitForFunction(() => window.__htmlcad?.tListo);
    return p;
  };
  let page = await abrir();
  const H = (fn, a) => page.evaluate(fn, a);
  const foto = async (n) => { if (CAPT) await page.screenshot({ path: path.join(CAPT, n + '.png') }); };
  const dib = () => H(() => { const x = window.__htmlcad.E.archivos.find((e) => e.dibujo); return x && { el: x.dibujo.elementos, capas: x.a.capas.map((c) => c.nombre), crs: x.a.crs, sucio: x.dibujo.sucio }; });
  const modo = async (m) => { if (await en() !== m) await page.click(`#dibModos [data-modo="${m}"]`); }; // pulsar la activa la deja
  const en = () => H(() => window.__htmlcad.trazo.modo);
  const pausa = () => page.waitForTimeout(450); // más que un doble clic
  /** Píxel de la página de un punto absoluto de la vista. */
  const px = (x, y, z = null) => H(([X, Y, Z]) => {
    const v = window.__htmlcad.visor, r = document.querySelector('#lienzo').getBoundingClientRect(), s = v.matrizPantalla()(X - v.origen[0], Y - v.origen[1], Z == null ? 0 : Z - v.origen[2]);
    return [r.left + s[0], r.top + s[1]];
  }, [x, y, z]);
  const clic = async (x, y, z) => { const [a, b] = await px(x, y, z); await page.mouse.move(a, b); await page.waitForTimeout(40); await page.mouse.click(a, b); };
  const escribir = async (campos) => { for (const [id, v] of Object.entries(campos)) await page.fill('#' + id, String(v)); };
  try {
    // 1) sin archivos: coordenadas escritas
    await page.click('#bDibujar');
    ok(await page.isVisible('#dibujar') && !(await page.isVisible('#capas')), 'Editar ocupa el sitio del panel de capas');
    ok(await en() === 'sel' && /para seleccionarlos/.test(await page.textContent('#dibPaso')) && !(await page.isVisible('#dibNum')) && !(await page.isVisible('#dibE')) && !(await page.isVisible('#dibCancelar')), 'Se entra en «Seleccionar», sin cuadros');
    ok(await H(() => [...document.querySelectorAll('.dib-grupo')].map((g) => [...g.querySelectorAll('button')].every((b) => b.disabled)).join()) === 'false,true', 'Sin nada seleccionado, las herramientas de modificar están apagadas');
    await modo('punto');
    ok(await page.inputValue('#dibNum') === '1', 'Sin puntos abiertos, el primer número es el 1');
    await escribir({ dibCod: 'ARQ', dibE: '440100,5', dibN: '4470200.25', dibZ: '650,125' });
    await page.click('#dibAñadir');
    let d = await dib();
    ok(d.el.length === 1 && d.el[0].x === 440100.5 && d.el[0].y === 4470200.25 && d.el[0].z === 650.125 && d.el[0].n === '1' && d.el[0].c === 'ARQ', 'Punto por coordenadas, con coma o punto decimal');
    ok(await en() === 'sel' && !(await page.isVisible('#dibE')), 'Hecho el punto, la herramienta se desactiva y se vuelve a «Seleccionar»');
    ok(d.capas.join() === 'ARQ' && await page.inputValue('#dibNum') === '2', 'El código es la capa y el número sigue solo');
    ok(await H(() => { const v = window.__htmlcad.visor; return v.origen[0] > 440000 && v.origen[1] > 4470000; }), 'El origen del visor se lleva al sitio del dibujo');
    await modo('punto'); await page.click('#dibCancelar');
    ok(await en() === 'sel', '«Cancelar» deja la herramienta');
    await modo('punto'); await page.click('#dibModos [data-modo="punto"]');
    ok(await en() === 'sel', 'Y volver a pulsarla, también');
    await modo('punto'); await escribir({ dibE: '12a', dibN: '5' }); await page.click('#dibAñadir');
    ok((await dib()).el.length === 1 && /no es un número/.test(await page.textContent('#aviso')), 'Una coordenada mal escrita no crea nada y se avisa');
    await escribir({ dibE: '440110.5', dibN: '4470200.25', dibZ: '', dibNum: '1' }); await page.click('#dibAñadir');
    ok((await dib()).el.length === 1 && await page.inputValue('#dibE') === '440110.5', 'Un número repetido no crea el punto ni borra lo escrito');
    await escribir({ dibNum: 'B07' }); await page.click('#dibAñadir');
    d = await dib();
    ok(d.el[1].n === 'B07' && Number.isNaN(d.el[1].z) && await page.inputValue('#dibNum') === 'B08', 'Número con letras y ceros: B07 → B08; sin cota queda desconocida');

    // 2) polilínea 3D enganchada, con doble clic
    await H(() => { const v = window.__htmlcad.visor; v.ajustar(); });
    await modo('poli'); await escribir({ dibCod: 'BORD', dibZ: '' });
    await clic(440100.5, 4470200.25); await pausa();
    const libre = await px(440105, 4470202);
    await page.mouse.move(...libre); await page.waitForTimeout(40); await page.mouse.click(...libre); await pausa();
    ok(/^Editar \(Polilínea\): D: /.test(await page.textContent('#msg')), 'La barra de estado da la longitud del tramo');
    await foto('d1-polilinea');
    const [ax, ay] = await px(440110.5, 4470200.25);
    await page.mouse.move(ax, ay); await page.waitForTimeout(40); await page.mouse.dblclick(ax, ay);
    d = await dib();
    ok(await en() === 'sel' && await H(() => !window.__htmlcad.trazo.mod.sel), 'Tras el doble clic, «Seleccionar» sin nada elegido');
    const pol = d.el[2];
    ok(d.el.length === 3 && pol.t === 'l' && pol.xyz.length === 9, 'Polilínea de 3 vértices: el doble clic no repite el último');
    ok(pol.xyz[0] === 440100.5 && pol.xyz[2] === 650.125 && pol.xyz[6] === 440110.5, 'Los vértices enganchados son exactos');
    ok(pol.xyz[5] === 650.125 && pol.xyz[8] === 650.125, 'Sin cota propia, la del vértice anterior');

    // 3) perpendicular desde una línea: recta de 10 m con desnivel
    await modo('linea'); await escribir({ dibCod: 'EJE', dibE: '440100', dibN: '4470180', dibZ: '10' }); await page.click('#dibAñadir');
    await escribir({ dibE: '440110', dibN: '4470190', dibZ: '20' }); await page.click('#dibAñadir');
    await H(() => window.__htmlcad.visor.ajustar());
    ok(await H(() => document.querySelector('[data-modo="perp"]').disabled), 'Perpendicular está apagada mientras no se selecciona una línea');
    await clic(440102, 4470182); await modo('perp'); ok(await page.inputValue('#dibCod') === 'EJE', 'Lleva el código de dibujar, no el de la línea'); await escribir({ dibCod: 'PERP' });
    ok(/1\. Marca el arranque/.test(await page.textContent('#dibPaso')) && await page.isVisible('#dibDist'), 'Con la línea seleccionada, pide el arranque');
    await escribir({ dibDist: '99' }); await page.click('#dibAñadir');
    ok(/se sale de la línea/.test(await page.textContent('#aviso')), 'Una distancia mayor que la línea se rechaza');
    await escribir({ dibDist: String(Math.hypot(5, 5)) }); await page.press('#dibDist', 'Enter');
    ok(await page.textContent('#dibDistT') === 'Longitud' && await page.inputValue('#dibDist') === '', 'Marcado el arranque, pide la longitud');
    await escribir({ dibZ: '' });
    const [mx, my] = await px(440101, 4470189); await page.mouse.move(mx, my); await page.waitForTimeout(60);
    await foto('d2-perpendicular');
    await escribir({ dibDist: '3' }); await page.press('#dibDist', 'Enter');
    d = await dib();
    let p = d.el[4].xyz, r2 = 3 / Math.SQRT2;
    ok(cerca(p[0], 440105) && cerca(p[1], 4470185) && cerca(p[2], 15) && cerca(p[3], 440105 - r2) && cerca(p[4], 4470185 + r2) && cerca(p[5], 15), 'Perpendicular de 3 m desde la mitad, hacia el lado del cursor y con la cota de la línea');
    ok(await en() === 'sel' && await H(() => window.__htmlcad.trazo.mod.sel?.el.xyz[0]) === 440100, 'Creada, se vuelve a «Seleccionar» con la línea aún seleccionada');
    await modo('perp'); await pausa();
    // con clics: arranque a ojo y final enganchado al punto B07
    await clic(440107, 4470187); await pausa();
    await clic(440110.5, 4470200.25);
    p = (await dib()).el[5].xyz;
    const u = [p[3] - p[0], p[4] - p[1]];
    ok(cerca(u[0] + u[1], 0, 1e-6) && cerca((p[3] - 440110.5) * u[0] + (p[4] - 4470200.25) * u[1], 0, 1e-4), 'Con un punto enganchado, llega justo hasta su altura');
    // el botón Deshacer quita la perpendicular 
    await page.click('#dibDeshacer');
    ok((await dib()).el.length === 5, 'Deshacer quita la última perpendicular');
    await page.click('#dibRehacer');
    ok((await dib()).el.length === 6, 'Rehacer la devuelve');
    await clic(440102, 4470182); await modo('perp'); await pausa(); await clic(440104, 4470184); await page.mouse.move(700, 500); await page.keyboard.press('Escape');
    ok(/1\. Marca/.test(await page.textContent('#dibPaso')) && await en() === 'perp', 'Esc suelta el arranque sin salir');
    await page.keyboard.press('Escape'); ok(await en() === 'sel' && await H(() => !!window.__htmlcad.trazo.mod.sel), 'Otro Esc deja la herramienta, con la línea seleccionada'); await page.keyboard.press('Escape');

    // 4) borrar y teclado
    await H(() => document.activeElement.blur()); await clic(440100.5, 4470200.25);
    ok(await H(() => window.__htmlcad.trazo.mod.sel?.el.n) === '1' && !(await page.isVisible('#dibNum')), 'Un clic selecciona el punto, sin enseñar sus datos');
    await modo('borrar');
    ok((await dib()).el.length === 5 && !(await dib()).el.some((e) => e.n === '1'), 'Borrar quita el punto pulsado');
    await page.keyboard.press('Control+z');
    ok((await dib()).el.length === 6, 'Ctrl+Z lo recupera');
    await page.keyboard.press('Control+y');
    ok((await dib()).el.length === 5, 'Ctrl+Y lo vuelve a borrar');
    await page.keyboard.press('Control+z');

    // 5) exportar a DXF lo deja guardado
    ok(/•/.test(await page.evaluate(() => document.querySelector('#capas .arch-nombre').textContent)) && (await dib()).sucio, 'El dibujo sin exportar lleva la marca •');
    ok(await H(() => Object.keys(localStorage).filter((k) => k.startsWith('htmlcad.dibujo.')).length) === 1, 'Hay copia automática en el navegador');
    await foto('d3-resultado');

    // 6) recuperar tras cerrar sin exportar
    await page.waitForTimeout(400);
    const otra = await abrir(); await otra.waitForTimeout(300);
    ok(await otra.locator('dialog[open]').count() === 0, 'Otra pestaña no ofrece un dibujo que sigue abierto');
    await otra.close();
    await page.close({ runBeforeUnload: false });
    page = await abrir();
    await page.waitForSelector('#dcAbrir');
    ok(/2 puntos y 4 líneas/.test(await page.textContent('dialog')), 'Al volver ofrece el dibujo sin exportar');
    await foto('d4-recuperar');
    await page.click('#dcAbrir');
    d = await dib();
    ok(d.el.length === 6 && Number.isNaN(d.el[1].z) && d.el[0].x === 440100.5, 'Se recupera igual, con las cotas desconocidas');
    ok(await H(() => Object.keys(localStorage).filter((k) => k.startsWith('htmlcad.dibujo.')).length) === 1, 'Queda una sola copia');

    await page.click('#bExportar'); await page.waitForSelector('dialog[open]');
    await foto('d5-exportar');
    await page.locator('dialog[open] input[value="dxf"], dialog[open] option[value="dxf"]').first().evaluate((e) => { if (e.tagName === 'OPTION') { e.parentElement.value = 'dxf'; e.parentElement.dispatchEvent(new Event('change', { bubbles: true })); } else e.click(); });
    await page.uncheck('#exNum'); await page.uncheck('#exBlq');
    await Promise.all([page.waitForEvent('download'), page.click('dialog[open] .principal')]); await page.waitForFunction(() => window.__htmlcad.ultimaExportacion);
    ok((await dib()).sucio && /queda sin guardar: en este archivo no van los números de los puntos/.test(await page.textContent('#aviso')) && await H(() => Object.keys(localStorage).filter((k) => k.startsWith('htmlcad.dibujo.')).length) === 1, 'Un DXF sin los números de los puntos no lo da por guardado, lo dice y conserva la copia');
    await page.click('#bExportar'); await page.waitForSelector('dialog[open] #exNum'); await page.selectOption('dialog[open] #exFmt', 'dxf'); await page.check('#exNum');
    const [bajada] = await Promise.all([page.waitForEvent('download'), page.click('dialog[open] .principal')]);
    const f = path.join(dir, 'salida.dxf'); await bajada.saveAs(f);
    const dxf = fs.readFileSync(f, 'latin1');
    ok((dxf.match(/^\s*0\r?\nPOLYLINE\r?$/gm) || []).length === 4 && (dxf.match(/^\s*0\r?\nPOINT\r?$/gm) || []).length === 2 && /440110\.5/.test(dxf), 'El DXF lleva los 2 puntos y las 4 líneas');
    await page.waitForFunction(() => !window.__htmlcad.E.archivos.find((e) => e.dibujo).dibujo.sucio);
    ok(await H(() => Object.keys(localStorage).filter((k) => k.startsWith('htmlcad.dibujo.')).length) === 0, 'Exportado: sin marca y sin copia');

    // la capa elegida desaparece al borrar: la aplicación sigue
    await page.click('#bDibujar'); await modo('punto'); await escribir({ dibCod: 'SOLO', dibE: '440100', dibN: '4470195', dibZ: '5' }); await page.click('#dibAñadir');
    await page.click('#dibSalir'); await H(() => [...document.querySelectorAll('#capas li')].find((l) => /SOLO/.test(l.textContent)).querySelector('.capa-nombre').click());
    const elegidas = await H(() => window.__htmlcad.E.sel);
    await page.click('#bDibujar'); await page.click('#dibDeshacer');
    // (al recuperar el dibujo el historial empieza de cero: solo se deshace este punto)
    ok(elegidas && await H(() => window.__htmlcad.E.sel) === null && (await dib()).el.length === 6, 'Deshacer el único elemento de la capa elegida la deselecciona');
    // la cota mal escrita se avisa también al marcar con un clic
    await modo('punto'); await escribir({ dibZ: '650m' }); await clic(440103, 4470193);
    ok((await dib()).el.length === 6 && /La cota no es un número/.test(await page.textContent('#aviso')), 'Una cota mal escrita no se toma por vacía al marcar con un clic');
    // Intro sobre un botón del panel pulsa ese botón
    await modo('poli');
    for (const [x, y] of [[440100, 4470190], [440102, 4470190], [440102, 4470192]]) { await escribir({ dibE: x, dibN: y, dibZ: '1' }); await page.click('#dibAñadir'); }
    await page.focus('#dibCerrarL'); await page.keyboard.press('Enter');
    ok((await dib()).el[6]?.cerrada === true, 'Intro sobre «Cerrar línea» la cierra');
    // el último vértice marcado sobre el primero no se repite; con dos distintos no se cierra
    const cuadro = async (l) => { await modo('poli'); for (const [x, y] of l) { await escribir({ dibE: x, dibN: y, dibZ: '1' }); await page.click('#dibAñadir'); } await page.click('#dibCerrarL'); };
    await cuadro([[440100, 4470190], [440102, 4470190], [440100, 4470190]]);
    ok((await dib()).el.length === 7 && /3 vértices distintos/.test(await page.textContent('#aviso')) && await en() === 'poli', 'Con dos vértices distintos no se cierra, y se puede seguir');
    await escribir({ dibE: 440102, dibN: 4470193, dibZ: '1' }); await page.click('#dibAñadir'); await escribir({ dibE: 440100, dibN: 4470190, dibZ: '1' }); await page.click('#dibAñadir'); await page.click('#dibCerrarL');
    ok((await dib()).el[7]?.cerrada && (await dib()).el[7].xyz.length === 12, '«Cerrar línea» no repite el primer vértice si ya se marcó al final'); await page.click('#dibDeshacer');
    // la cota escrita para otra cosa no pasa a la perpendicular
    await clic(440102, 4470182); await modo('perp'); await escribir({ dibDist: '4' }); await page.press('#dibDist', 'Enter');
    ok(await page.inputValue('#dibZ') === '', 'Al marcar el arranque se vacía la cota escrita antes');
    // cambiar el sistema de la vista descarta lo que está a medias
    await H(() => { document.querySelector('#bSistema').click(); const s = document.querySelector('#vsCrs [data-k="fam"]'); s.value = 'etrs'; s.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#vsOk').click(); });
    ok(await H(() => !window.__htmlcad.trazo.enCurso), 'Al cambiar el sistema de la vista se descarta lo que está a medias');
    await page.waitForFunction(() => !document.querySelector('dialog')); // el cuadro anterior se quita un poco después de cerrarse
    await H(() => { document.querySelector('#bSistema').click(); document.querySelector('input[name="vm"][value="auto"]').click(); document.querySelector('#vsOk').click(); });
    await page.click('#dibSalir');

    // 7) con un archivo abierto: numeración, sistema, polígonos y 3D
    await page.setInputFiles('#entrada', path.join(MUESTRAS, 'terreno.xml'));
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 2);
    await H(() => { for (const x of [...document.querySelectorAll('#capas [data-acc="quitar"]')]) if (/Dibujo/.test(x.closest('.archivo').textContent)) x.click(); });
    await page.click('dialog[open] .principal'); // cerrar sin guardar
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length === 1);
    await H(() => window.__htmlcad.visor.ajustar());
    const max = await H(() => Math.max(...window.__htmlcad.E.archivos[0].a.capas.flatMap((c) => (c.puntos.attr || []).map((a) => +(a.punto ?? a.nombre ?? a.name ?? a.id) || 0))));
    await page.click('#bDibujar'); await modo('punto');
    ok(max > 1 && +(await page.inputValue('#dibNum')) === max + 1, `La numeración sigue a la del archivo abierto (${max} → ${max + 1})`);
    await page.click('#bMedir');
    ok(await page.isVisible('#medida') && !(await page.isVisible('#dibujar')) && await H(() => !window.__htmlcad.trazo.activo), 'Abrir Medir cierra Editar');
    await page.click('#bDibujar');
    ok(await page.isVisible('#dibujar') && !(await page.isVisible('#medida')) && await H(() => !window.__htmlcad.medida.activa), 'Y al revés');
    await page.click('#dibSalir');
    ok(await page.isVisible('#capas') && await page.textContent('#panelTitulo') === 'Capas', 'Al salir vuelve el panel de capas');
    await page.click('#bVista'); await page.click('#bDibujar'); await modo('punto');
    const q = await H(() => { const c = window.__htmlcad.E.archivos[0].a.capas.find((k) => k.puntos.xyz.length), i = 30; return [...c.puntos.xyz.slice(i, i + 3)]; });
    await clic(...q);
    d = await dib();
    await modo('punto');
    ok(d && d.el[0].x === q[0] && d.el[0].y === q[1] && d.el[0].z === q[2], 'En 3D, el punto enganchado da sus coordenadas exactas');
    // en perspectiva, el sitio señalado de una línea es el del terreno
    const pers = await H(() => {
      const v = window.__htmlcad.visor, P = v.matrizPantalla();
      for (const [k, { datos }] of v.capas) { if (!datos.segs) continue; const s = datos.segs, m = [0, 1, 2].map((i) => s[i] * 0.7 + s[i + 3] * 0.3), q = P(...m), h = v.identificar(q[0], q[1], 8, { tipos: ['linea'], claves: new Set([k]) }); return Math.hypot(...h.rel.map((c, i) => c - m[i])); }
      return NaN;
    });
    ok(pers < 0.05, `En 3D, el sitio señalado sobre una línea es el bueno (error ${pers.toFixed(4)} m)`);
    await H(() => { const c = window.__htmlcad.E.archivos[0].a.capas.find((k) => k.tin).tin.xyz; window.__q = [c[0], c[1], c[2]]; });
    const vt = await H(() => window.__q);
    await escribir({ dibE: vt[0], dibN: vt[1], dibZ: '' }); await page.click('#dibAñadir');
    const enTin = (await dib()).el[1];
    ok(cerca(enTin.z, vt[2], 0.01), `Escrito sin cota sobre una superficie, toma la de esta (${enTin.z})`);
    ok(JSON.stringify(d.crs) === JSON.stringify(await H(() => window.__htmlcad.E.vista)), 'El dibujo toma el sistema de la vista');
    await foto('d6-3d');
    // un punto nuevo en una capa oculta la vuelve a mostrar
    await H(() => { const c = document.querySelector('#capas'); [...c.querySelectorAll('.archivo')].find((x) => /Dibujo/.test(x.textContent)).querySelector('[data-acc="vis"]')?.click(); });
    await page.click('#bVista'); await modo('punto'); await clic(q[0] + 1, q[1] + 1); await modo('punto');
    ok(await H(() => window.__htmlcad.E.archivos.find((x) => x.dibujo).a.capas.every((c) => c.visible)), 'Un punto nuevo en una capa oculta la vuelve a mostrar');
    // el dibujo en su sistema y la vista en otro: se transforma al crear
    await H(() => { const h = window.__htmlcad; h.E.vistaAuto = false; h.E.vista = { fam: 'etrs', zona: 31 }; });
    await escribir({ dibE: '-65000', dibN: '4500000', dibZ: '7' }); await page.click('#dibAñadir');
    d = await dib();
    const tr = d.el[d.el.length - 1];
    ok(tr.x > 400000 && tr.x < 500000 && tr.y > 4400000 && tr.z === 7, `Con la vista en otro huso, el punto se guarda en el del dibujo (${tr.x.toFixed(1)})`);
    // polilínea cerrada y perpendicular desde ella
    await modo('poli'); await escribir({ dibZ: '1' });
    for (const [x, y] of [[-65000, 4500100], [-64990, 4500100], [-64990, 4500110]]) { await escribir({ dibE: x, dibN: y }); await page.click('#dibAñadir'); }
    await page.click('#dibCerrarL');
    d = await dib();
    ok(d.el[d.el.length - 1].cerrada && d.el[d.el.length - 1].xyz.length === 9, '«Cerrar línea» une el último vértice con el primero');
    // un arco y una línea que acaban en el mismo punto, con la vista en otro huso que el dibujo: se unen por ahí
    const poner = async (m, l) => { await modo(m); for (const [x, y] of l) { await escribir({ dibE: x, dibN: y, dibZ: '1' }); await page.click('#dibAñadir'); } };
    await poner('arco', [[-64950, 4500200], [-64960, 4500210], [-64970, 4500200]]); await poner('linea', [[-64970, 4500200], [-64970, 4500180]]);
    await H(() => { const v = window.__htmlcad.visor, [ox, oy] = v.origen; v.ajustarRect(-64975 - ox, 4500175 - oy, -64945 - ox, 4500215 - oy); }); await page.waitForTimeout(100);
    await clic(-64960, 4500210); await modo('unir'); await clic(-64970, 4500185); d = await dib(); const uu = d.el[d.el.length - 1];
    ok(/^Líneas unidas\. El arco/.test(await page.textContent('#aviso')) && !uu.arco && Math.abs(uu.xyz[0] - uu.xyz[uu.xyz.length - 3]) < 40, 'Con la vista en otro huso, un arco se une por el extremo que toca');
    ok(errores.length === 0, 'Sin errores en la consola' + (errores.length ? ': ' + errores.join(' | ') : ''));
  } catch (e) { console.error(e); await foto('d-error'); if (errores.length) console.error(errores); fallos++; }
  await ctx.close();
  console.log(fallos ? `\n${fallos} fallo(s)` : '\nTodo correcto');
  process.exit(fallos ? 1 : 0);
})();
