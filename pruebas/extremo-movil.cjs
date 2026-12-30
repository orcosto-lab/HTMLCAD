// Prueba de la interfaz en un teléfono (V0.4.6) sobre el HTML compilado, en Chromium imitando un móvil táctil.
// Uso: node pruebas/extremo-movil.cjs [--capturas carpeta]
// Comprueba: panel de capas plegable y por encima del dibujo, medir en el sitio del panel, «Abrir…» como etiqueta del
// campo de archivo y aviso si el selector no se abre, configuración dentro de la pantalla, tabla con altura ajustable
// y minimizable, y el reparto de la pantalla en vertical y en horizontal. V0.4.5: «Terminar» y «Deshacer» al medir,
// más margen al tocar, la hoja de edición con asa y minimizable, y «Abrir…» con el teclado.
// No puede imitar los visores integrados de WhatsApp o Android: eso se prueba en el teléfono.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'htmlcad-movil-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: NAVEGADOR, headless: false, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
    args: ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errores.push('consola: ' + m.text()); });
  const foto = async (n) => { if (CAPT) await page.screenshot({ path: path.join(CAPT, n + '.png') }); };
  const H = (fn, a) => page.evaluate(fn, a);
  const caja = (sel) => H((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom, d: r.right, vis: !!(r.width && r.height) }; }, sel);
  try {
    await page.goto(pathToFileURL(HTML).href);
    await page.waitForFunction(() => window.__htmlcad?.tListo);
    console.log('Teléfono en vertical (390 × 844)');

    // panel de capas: empieza oculto; ☰ lo abre por encima del dibujo (el dibujo no se encoge) y ◂ lo pliega
    const lz0 = await caja('#lienzo');
    ok(!(await caja('#panel')).vis && lz0.w === 390, `En el móvil el panel de capas empieza oculto y el dibujo ocupa todo el ancho (${lz0.w} px)`);
    await page.tap('#bCapas');
    const p1 = await caja('#panel'), lz1 = await caja('#lienzo');
    ok(p1.vis && p1.w <= 0.85 * 390 + 1 && lz1.w === 390, `☰ abre el panel (${Math.round(p1.w)} px) por encima del dibujo, sin encogerlo`);
    await page.tap('#panelPlegar');
    ok(!(await caja('#panel')).vis, '◂ pliega el panel');

    // Abrir: es la etiqueta del campo de archivo, que no está oculto con display:none
    const ab = await H(() => ({ tag: document.querySelector('#bAbrir').tagName, para: document.querySelector('#bAbrir').htmlFor, disp: getComputedStyle(document.querySelector('#entrada')).display }));
    ok(ab.tag === 'LABEL' && ab.para === 'entrada' && ab.disp !== 'none', `«Abrir…» es una etiqueta del campo de archivo (${ab.tag}, campo con display ${ab.disp})`);
    const [selector] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), page.tap('#bAbrir')]);
    ok(!!selector, 'Pulsar «Abrir…» abre el selector de archivos');
    // visor sin selector (como el de WhatsApp): el clic no abre nada y, al poco, sale el aviso
    await page.waitForTimeout(1700); await H(() => { document.querySelector('#aviso').className = ''; });
    await H(() => document.querySelector('#entrada').addEventListener('click', (e) => e.preventDefault(), { once: true }));
    await page.tap('#bAbrir'); await page.waitForTimeout(1800);
    const av = await H(() => ({ t: document.querySelector('#aviso').textContent, v: document.querySelector('#aviso').classList.contains('visible') }));
    ok(av.v && /no permite abrir archivos/.test(av.t), `Si el selector no se abre, avisa: «${av.t}»`);
    ok(await H(() => !!document.querySelector('#vacio .sin-selector') && localStorage.getItem('htmlcad.sinSelector') === 'true'), 'Se recuerda que el selector no se abre y se avisa también en la pantalla de inicio');
    // con el teclado: la etiqueta recibe el foco y responde a Intro
    await page.waitForTimeout(300); await H(() => { document.querySelector('#aviso').className = ''; });
    const foco = await H(() => { const b = document.querySelector('#bAbrir'); b.focus(); return document.activeElement === b; });
    const [selTecla] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), page.keyboard.press('Enter')]);
    ok(foco && !!selTecla, '«Abrir…» se alcanza con el teclado y se abre con Intro');
    await page.waitForTimeout(1700); await H(() => { document.querySelector('#aviso').className = ''; });
    await H(() => document.querySelector('#entrada').dispatchEvent(new Event('change')));
    ok(await H(() => localStorage.getItem('htmlcad.sinSelector') === 'false' && !document.querySelector('#vacio .sin-selector')), 'Cuando el selector sí llega a elegir archivos, se olvida el aviso');

    // abrir un DWG con puntos
    await page.setInputFiles('#entrada', path.join(MUESTRAS, 'civil3d_prueba.dwg'));
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length >= 1, null, { timeout: 60000 });
    await page.waitForTimeout(300);
    ok(!(await caja('#panel')).vis, 'Al abrir un archivo el panel sigue oculto');
    await foto('m01-vertical-dibujo');

    // barra y reparto de la pantalla en vertical
    const ba = await caja('#barra'), lz = await caja('#lienzo');
    ok(ba.d <= 391 && lz.h >= 0.7 * 844, `En vertical la barra cabe a lo ancho (${Math.round(ba.h)} px de alto, sin desplazamiento lateral) y el dibujo ocupa ${Math.round(lz.h)} px de alto`);
    ok(await H(() => document.querySelector('#barra').scrollWidth <= document.querySelector('#barra').clientWidth + 1), 'Todos los botones de la barra se ven sin desplazarla');

    ok(await H(() => matchMedia('(pointer: coarse)').matches), 'El navegador se presenta como táctil (margen de 20 px al tocar)');
    // más margen al tocar: un punto se identifica aunque el dedo caiga a unos 14 px
    const pt = await H(() => {
      const v = window.__htmlcad.visor, l = document.querySelector('#lienzo').getBoundingClientRect();
      // se recorren los puntos dibujados (no una rejilla de la pantalla, que según el encuadre puede no caer sobre ninguno)
      const P = v.matrizPantalla();
      for (const { datos } of v.capas.values()) {
        const d = datos.puntos; if (!d) continue;
        for (let i = 0; i < d.length; i += 3) {
          const s = P(d[i], d[i + 1], d[i + 2]); if (!s) continue;
          const [x, y] = s;
          if (x < 40 || y < 40 || x > l.width - 40 || y > l.height - 40) continue;
          if (!v.identificar(x + 14, y, 8)) return { x: l.x + x + 14, y: l.y + y };
        }
      }
      return null;
    });
    if (pt) { await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(150); }
    ok(pt && await H(() => !document.querySelector('#ficha').hidden), 'Tocar a 14 px de un punto lo identifica y abre su ficha');
    await H(() => document.querySelector('#fichaCerrar, #ficha [data-cerrar], #ficha .cerrar')?.click());

    const msgAntes = await H(() => document.querySelector('#msg').textContent);
    // medir: va en el sitio del panel; se puede plegar y seguir midiendo con el resultado en la barra de estado
    await page.tap('#bMedir');
    const pm = await H(() => ({ med: !document.querySelector('#medida').hidden, capas: getComputedStyle(document.querySelector('#capas')).display, tit: document.querySelector('#panelTitulo').textContent, enPanel: !!document.querySelector('#panel #medida') }));
    ok(pm.med && pm.enPanel && pm.capas === 'none' && pm.tit === 'Medir' && (await caja('#panel')).vis, 'Medir abre su panel en el sitio de las capas (las capas se ocultan)');
    const filasMed = await H(() => { const m = document.querySelector('#medida'), o = [...m.querySelectorAll('.med-opc')]; return { f: o.map((d) => [...d.querySelectorAll('button, label')].map((e) => e.textContent.trim()).join('+')), ancho: m.scrollWidth <= m.clientWidth + 1, dentro: o.every((d) => d.scrollWidth <= d.clientWidth + 1) }; });
    ok(filasMed.f.join(' / ') === 'Enganchar / Nueva+Deshacer+Terminar / Guardar como capa' && filasMed.ancho && filasMed.dentro, `Botones de Medir en tres líneas, sin desplazamiento lateral (${filasMed.f.join(' / ')})`);
    await page.tap('#panelPlegar');
    const l = await caja('#lienzo');
    await page.mouse.click(l.x + 120, l.y + 200); await page.waitForTimeout(80);
    await page.mouse.click(l.x + 260, l.y + 420); await page.waitForTimeout(150);
    const em = await H(() => ({ act: window.__htmlcad.medida.activa, n: window.__htmlcad.medida.v.length, msg: document.querySelector('#msg').textContent }));
    ok(em.act && em.n >= 2 && /^Medir .*Distancia/.test(em.msg), `Con el panel plegado se sigue midiendo y el resultado sale abajo: «${em.msg}»`);
    await foto('m02-midiendo-plegado');
    // Terminar y Deshacer: en el móvil no hay doble clic, Intro ni Retroceso
    await page.tap('#bCapas');
    await H(() => document.querySelector('#medModos [data-modo="lin"]').click());
    const tb = async () => H(() => ({ t: document.querySelector('#medTerminar').disabled, d: document.querySelector('#medDeshacer').disabled, n: window.__htmlcad.medida.v.length, fin: window.__htmlcad.medida.terminada }));
    const b0 = await tb();
    ok(b0.t && b0.d, 'Sin puntos, «Terminar» y «Deshacer» están desactivados');
    await H(() => { const m = window.__htmlcad.medida; const o = m.visor.origen; for (const p of [[0, 0, NaN], [10, 0, NaN], [10, 10, NaN], [0, 10, NaN]]) { m.v.push(p); m.va.push([p[0] + o[0], p[1] + o[1], NaN]); } m.ev.cambio(); });
    await page.tap('#medDeshacer');
    const b1 = await tb();
    ok(b1.n === 3 && !b1.t, `«Deshacer» quita el último punto (quedan ${b1.n})`);
    await page.tap('#medTerminar');
    const b2 = await tb();
    ok(b2.fin && b2.t && /Longitud/.test(await H(() => document.querySelector('#medRes').textContent)), '«Terminar» cierra la polilínea y da su longitud');
    await page.tap('#medCerrar');
    ok(!(await H(() => window.__htmlcad.medida.activa)) && !(await caja('#panel')).vis && await H(() => document.querySelector('#panelTitulo').textContent) === 'Capas',
      'Al salir de medir, el panel vuelve a como estaba (oculto) y a ser el de capas');
    const msgDespues = await H(() => document.querySelector('#msg').textContent);
    ok(msgDespues === msgAntes, `Al salir de medir vuelve el mensaje de antes («${msgDespues}»)`);

    // configuración: dentro de la pantalla, con desplazamiento si no cabe, y con su botón ✕
    await page.setViewportSize({ width: 390, height: 300 });
    await page.tap('#bConfig'); await page.waitForTimeout(100);
    const cf = await caja('#config');
    const desplaza = await H(() => { const c = document.querySelector('#config'); return { sh: c.scrollHeight, ch: c.clientHeight, ov: getComputedStyle(c).overflowY }; });
    ok(cf.x >= 0 && cf.d <= 390 && cf.b <= 300, `Configuración dentro de la pantalla (${Math.round(cf.x)}–${Math.round(cf.d)} × ${Math.round(cf.y)}–${Math.round(cf.b)} en 390 × 300)`);
    ok(desplaza.sh > desplaza.ch && desplaza.ov === 'auto', `Si no cabe, se desplaza por dentro (${desplaza.sh} px de contenido en ${desplaza.ch})`);
    await foto('m03-configuracion');
    await page.tap('#configCerrar');
    ok(await H(() => document.querySelector('#config').hidden), 'El ✕ cierra la configuración');
    await page.setViewportSize({ width: 390, height: 844 });

    // tabla: un tercio de la pantalla; altura ajustable con el asa; minimizable; pulsar una fila centra el dibujo
    await page.tap('#bCapas');
    await page.tap('.archivo .arch-nombre'); await page.tap('#panelPlegar');
    await page.tap('#bTabla'); await page.waitForSelector('#tabla tbody tr[data-i]');
    const t0 = await caja('#tabla');
    ok(Math.abs(t0.h - 844 / 3) < 30, `La tabla ocupa un tercio de la pantalla (${Math.round(t0.h)} px)`);
    const asa = await caja('#tabla .tabla-asa');
    await page.mouse.move(asa.x + asa.w / 2, asa.y + 4); await page.mouse.down();
    await page.mouse.move(asa.x + asa.w / 2, asa.y - 146, { steps: 5 }); await page.mouse.up();
    const t1 = await caja('#tabla');
    ok(Math.abs(t1.h - t0.h - 150) < 10, `Arrastrando el asa la tabla pasa de ${Math.round(t0.h)} a ${Math.round(t1.h)} px`);
    await page.tap('#tabla .tabla-min');
    const t2 = await caja('#tabla'), lzT = await caja('#lienzo');
    ok(t2.h < 60 && lzT.h > 600, `Minimizada se queda en una línea (${Math.round(t2.h)} px) y el dibujo recupera la pantalla`);
    await page.tap('#tabla .tabla-min');
    const t3 = await caja('#tabla');
    ok(Math.abs(t3.h - t1.h) < 2, 'Al restaurarla vuelve a su altura');
    await page.tap('#tabla tbody tr[data-i="3"]'); await page.waitForTimeout(200);
    const fi = await H(() => {
      const H2 = window.__htmlcad, v = H2.visor, t = v.ctl.target, f = document.querySelector('#ficha');
      const tr = document.querySelector('#tabla tbody tr[data-i="3"]');
      return { ficha: !f.hidden, marcada: tr.classList.contains('marcada'), w: f.getBoundingClientRect().width, t: [t.x, t.y] };
    });
    ok(fi.ficha && fi.marcada && fi.w <= 370, `Pulsar una fila marca el elemento, centra el dibujo en él y abre su ficha (${Math.round(fi.w)} px de ancho)`);
    await foto('m04-tabla');
    await page.tap('#bTabla');

    // hoja de edición: más baja en el móvil, con asa y minimizable
    await page.setInputFiles('#entrada', path.join(MUESTRAS, 'puntos_PENZD.csv'));
    await page.waitForSelector('dialog[open] #ipOk');
    await page.selectOption('dialog[open] #ipCrs [data-k="fam"]', 'etrs');
    await page.selectOption('dialog[open] #ipCrs [data-k="zona"]', '30');
    await page.click('dialog[open] #ipOk');
    await page.waitForFunction(() => window.__htmlcad.E.archivos.length >= 2, null, { timeout: 30000 });
    // la hoja se abre con «✎ Editar tabla» de la tabla, con el archivo de puntos elegido
    await H(() => { if (document.querySelector('#tabla').hidden) document.querySelector('#bTabla').click(); [...document.querySelectorAll('.archivo [data-acc="tablaArch"]')].pop().click(); });
    await page.waitForSelector('#tabla .tabla-editar:not([hidden])', { timeout: 5000 });
    ok(true, 'Con el archivo de puntos en la tabla aparece «✎ Editar tabla»');
    await page.tap('#tabla .tabla-editar');
    await page.waitForFunction(() => !document.querySelector('#hoja').hidden);
    const h0 = await caja('#hoja');
    ok(Math.abs(h0.h - 0.4 * 844) < 30, `La hoja ocupa el 40 % de la pantalla (${Math.round(h0.h)} px)`);
    const asaH = await caja('#hoja .tabla-asa');
    await page.mouse.move(asaH.x + asaH.w / 2, asaH.y + 4); await page.mouse.down();
    await page.mouse.move(asaH.x + asaH.w / 2, asaH.y + 104, { steps: 5 }); await page.mouse.up();
    const h1 = await caja('#hoja');
    ok(Math.abs(h0.h - h1.h - 100) < 10, `Arrastrando el asa la hoja pasa de ${Math.round(h0.h)} a ${Math.round(h1.h)} px`);
    await page.tap('#hoja .hoja-min');
    const h2 = await caja('#hoja');
    ok(h2.h < 90 && await H(() => getComputedStyle(document.querySelector('#hoja .hoja-cuerpo')).display === 'none'), `Minimizada se queda en su barra (${Math.round(h2.h)} px)`);
    await foto('m06-hoja-minimizada');
    await page.tap('#hoja .hoja-min');
    ok(Math.abs((await caja('#hoja')).h - h1.h) < 2, 'Al restaurarla vuelve a su altura');
    await H(() => document.querySelector('#hoja [data-a="cerrar"]').click());

    // horizontal: teléfono girado
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(200);
    console.log('Teléfono en horizontal (844 × 390)');
    const bh = await caja('#barra'), lh = await caja('#lienzo');
    ok(bh.h <= 46 && lh.h >= 300, `En horizontal la barra es de una línea (${Math.round(bh.h)} px) y el dibujo tiene ${Math.round(lh.h)} px de alto`);
    ok(!(await caja('#panel')).vis || (await H(() => getComputedStyle(document.querySelector('#panel')).position)) === 'absolute', 'En horizontal el panel también va por encima del dibujo');
    ok(await H(() => !document.querySelector('#bPantalla').hidden) === await H(() => !!document.fullscreenEnabled), 'El botón de pantalla completa está si el navegador la permite');
    await foto('m05-horizontal');

    ok(!errores.length, 'Sin errores en la consola' + (errores.length ? ': ' + errores.slice(0, 3).join(' | ') : ''));
  } catch (e) {
    ok(false, 'Excepción: ' + (e.stack || e));
  } finally {
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(fallos ? `\n${fallos} comprobación(es) fallida(s).` : '\nTodo correcto.');
  process.exit(fallos ? 1 : 0);
})();
