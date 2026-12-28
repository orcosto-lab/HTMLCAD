// Hoja de edición de puntos (procede de NoteCAD V1_10): casillero de texto exacto con selección, edición,
// portapapeles, rellenar series, filas y columnas, ordenar, buscar y reemplazar, códigos, renumerar,
// comprobación para Civil 3D, vista de texto y deshacer/rehacer. El documento está en nucleo/documento.js.
import * as Doc from '../nucleo/documento.js';
import { PAPELES } from '../lectores/puntos.js';
import { dialogo, esc, miles } from './comun.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const nombreSep = (s) => ({ ',': 'coma', ';': 'punto y coma', '\t': 'tabulador', ' ': 'espacio', '|': 'barra' }[s] || '«' + s + '»');
const lineasTexto = (t) => { const l = t.split(/\r\n|\n|\r/); if (l.length > 1 && l[l.length - 1] === '') l.pop(); return l; };
const mctx = document.createElement('canvas').getContext('2d');

export class Hoja {
  /**
   * ev: { cambio(doc, estructural), seleccion(doc, r), avisar(texto, tipo), guardar(doc), guardarComo(doc, op) → promesa, cerrar() }
   */
  constructor(raiz, ev) {
    this.raiz = raiz; this.ev = ev; this.doc = null;
    this.sel = { r: 0, c: 0, r2: 0, c2: 0 };
    this.RH = 24; this.HH = 25; this.RHW = 46;
    this.editando = null; this.arrastre = null; this.barraSucia = false;
    this.modoTexto = false; this.civil = true; this.validacion = null; this.verCodigos = false;
    this.buscarRango = null;
    raiz.innerHTML = `
      <div class="hoja-barra">
        <span class="hoja-nombre"></span>
        <button data-a="guardar" title="Guardar con el mismo formato (Ctrl+S)">Guardar</button>
        <button data-a="guardarComo" title="Guardar con otro nombre, separador, decimal o codificación (Ctrl+Mayús+S)">Guardar como…</button>
        <span class="sep"></span>
        <button data-a="deshacer" title="Deshacer (Ctrl+Z)">↶</button><button data-a="rehacer" title="Rehacer (Ctrl+Y)">↷</button>
        <button data-a="menu" title="Filas, columnas, ordenar… (también con el botón derecho)">Editar ▾</button>
        <button data-a="buscar" title="Buscar y reemplazar (Ctrl+F / Ctrl+H)">Buscar</button>
        <button data-a="codigos" title="Lista de códigos y cambio masivo">Códigos</button>
        <button data-a="renumerar" title="Renumerar la columna de número de punto">Renumerar</button>
        <button data-a="formato" title="Separadores, decimal, codificación, cabecera y papel de cada columna">Formato…</button>
        <span class="sep"></span>
        <label class="chk" title="Marca lo que Civil 3D rechazaría al importar los puntos (F8: ir al siguiente problema)"><input type="checkbox" data-a="civil" checked> Civil 3D</label>
        <button data-a="texto" title="Alternar entre casillero y texto plano">Ver texto</button>
        <span class="hueco"></span>
        <button data-a="ampliar" title="Más o menos altura para la hoja">⤢</button>
        <button data-a="cerrar" title="Cerrar la hoja (los cambios se mantienen hasta cerrar el archivo)">✕</button>
      </div>
      <div class="hoja-celda"><span class="hoja-ref"></span><input class="hoja-entrada" spellcheck="false" autocomplete="off"></div>
      <div class="hoja-cuerpo">
        <div class="hoja-rejilla" tabindex="0">
          <div class="hoja-int">
            <table class="hoja-tabla"><colgroup></colgroup><thead><tr></tr></thead><tbody></tbody></table>
            <input class="hoja-editor" spellcheck="false" autocomplete="off">
            <div class="hoja-tirador" title="Doble clic: rellenar la serie hasta el final de los datos · Arrastrar: rellenar hasta donde sueltes"></div>
            <div class="hoja-previa"></div>
          </div>
        </div>
        <textarea class="hoja-texto" spellcheck="false" hidden></textarea>
        <div class="hoja-buscar" hidden>
          <input class="hb-q" placeholder="Buscar" spellcheck="false"><input class="hb-r" placeholder="Reemplazar por" spellcheck="false">
          <div class="rejilla"><select class="hb-col"></select>
            <label class="chk"><input type="checkbox" class="hb-may"> Mayúsculas</label><label class="chk"><input type="checkbox" class="hb-ent"> Celda entera</label>
            <label class="chk"><input type="checkbox" class="hb-rx"> Expresión regular</label><label class="chk"><input type="checkbox" class="hb-sel"> Solo la selección <span class="hb-selinfo"></span></label></div>
          <div class="rejilla"><button class="hb-ant">◂ Anterior</button><button class="hb-sig">Siguiente ▸</button><button class="hb-rep">Reemplazar</button><button class="hb-todo">Reemplazar todo</button><button class="hb-cerrar mini" title="Cerrar (Esc)">✕</button></div>
          <div class="nota hb-msg"></div>
        </div>
        <aside class="hoja-codigos" hidden>
          <div class="rejilla"><select class="hc-col"></select><select class="hc-orden"><option value="n">Por frecuencia</option><option value="a">Alfabético</option></select><button class="hc-cerrar mini">✕</button></div>
          <div class="nota">Edita un código y pulsa Intro: cambia en todas sus filas (se puede deshacer).</div>
          <div class="hc-lista"></div><div class="nota hc-suma"></div>
        </aside>
      </div>
      <div class="hoja-estado"><span class="he-info"></span><span class="he-fmt"></span><span class="he-val"></span><span class="he-sel"></span></div>`;
    const q = (s) => raiz.querySelector(s);
    this.rej = q('.hoja-rejilla'); this.int = q('.hoja-int'); this.tabla = q('.hoja-tabla');
    this.cg = q('colgroup'); this.hrow = q('thead tr'); this.tb = q('tbody');
    this.editor = q('.hoja-editor'); this.entrada = q('.hoja-entrada'); this.ref = q('.hoja-ref');
    this.tirador = q('.hoja-tirador'); this.previa = q('.hoja-previa'); this.areaTexto = q('.hoja-texto');
    this.pBuscar = q('.hoja-buscar'); this.pCodigos = q('.hoja-codigos');
    this.menu = document.createElement('div'); this.menu.className = 'hoja-menu'; this.menu.hidden = true; document.body.appendChild(this.menu);
    this.conectar();
  }

  // ---------- documento ----------
  abrir(doc) {
    if (this.doc === doc) return;
    this.confirmarEdicion(false); this.confirmarBarra(); this.sincronizarTexto();
    this.doc = doc;
    if (!doc.anchos.some((w) => w !== 90)) doc.anchos = this.anchosAuto();
    this.sel = { r: doc.cabecera && doc.filas.length > 1 ? 1 : 0, c: 0, r2: 0, c2: 0 }; this.sel.r2 = this.sel.r;
    if (this.modoTexto) this.ponerTexto(false);
    this.pBuscar.hidden = true;
    this.rej.scrollTop = 0; this.rej.scrollLeft = 0;
    this.despues(true, false);
  }
  get abierta() { return !this.raiz.hidden && !!this.doc; }
  rng() { const s = this.sel; return { r1: Math.min(s.r, s.r2), r2: Math.max(s.r, s.r2), c1: Math.min(s.c, s.c2), c2: Math.max(s.c, s.c2) }; }
  ponerSel(r, c, r2 = r, c2 = c) { this.sel = { r, c, r2, c2 }; }
  val(r, c) { return Doc.valor(this.doc, r, c); }
  /** Selecciona una fila desde fuera (clic en un punto de la vista). */
  irAFila(r) {
    if (!this.doc || r < 0 || r >= this.doc.filas.length) return;
    if (this.modoTexto) this.ponerTexto(false);
    this.ponerSel(r, this.sel.c); this.verCelda(r, this.sel.c); this.pintar(); this.actualizar();
  }

  /** Tras un cambio: recalcula, valida, pinta y avisa. notificar=false al abrir. filas: las que cambiaron (solo celdas). */
  despues(estructural, notificar = true, filas = null) {
    const d = this.doc; if (!d) return;
    const s = this.sel, nf = d.filas.length - 1, nc = d.ncol - 1;
    s.r = clamp(s.r, 0, nf); s.r2 = clamp(s.r2, 0, nf); s.c = clamp(s.c, 0, nc); s.c2 = clamp(s.c2, 0, nc);
    // tras cambiar celdas solo se validan esas filas (y las que comparten número de punto con ellas)
    if (!(filas && !estructural && Doc.validarFilas(d, this.civil, this.validacion, filas))) this.validacion = Doc.validar(d, this.civil);
    this.pintarCabecera(); this.pintar(); this.actualizar();
    if (this.verCodigos) this.refrescarCodigos();
    if (!this.pBuscar.hidden) this.llenarColumnas(this.raiz.querySelector('.hb-col'), true, +this.raiz.querySelector('.hb-col').value);
    if (notificar) this.ev.cambio(d, estructural, filas);
  }
  /** Filas de unos cambios de celdas, o null si cambió el número de columnas (entonces se rehace todo). */
  filasDe(cambios, ncol) { return this.doc.ncol === ncol ? cambios.map((x) => x.r) : null; }
  aplicar(ch, etiqueta) {
    const nc = this.doc.ncol, n = Doc.aplicar(this.doc, ch, etiqueta);
    if (n) this.despues(false, true, this.filasDe(ch, nc)); else { this.pintar(); this.actualizar(); }
    return n;
  }
  deshacer() {
    this.confirmarEdicion(false); this.confirmarBarra();
    const nc = this.doc.ncol, r = Doc.deshacer(this.doc);
    if (!r) { this.ev.avisar('No hay nada que deshacer'); return; }
    if (r.cambios.length) { const x = r.cambios[0]; this.ponerSel(x.r, x.c); this.verCelda(x.r, x.c); }
    this.despues(r.estructural, true, this.filasDe(r.cambios, nc)); this.ev.avisar('Deshecho: ' + r.etiqueta);
  }
  rehacer() {
    const nc = this.doc.ncol, r = Doc.rehacer(this.doc);
    if (!r) { this.ev.avisar('No hay nada que rehacer'); return; }
    if (r.cambios.length) { const x = r.cambios[0]; this.ponerSel(x.r, x.c); this.verCelda(x.r, x.c); }
    this.despues(r.estructural, true, this.filasDe(r.cambios, nc)); this.ev.avisar('Rehecho: ' + r.etiqueta);
  }

  anchosAuto() {
    mctx.font = '13px ui-monospace, Consolas, monospace';
    const d = this.doc, n = d.filas.length, paso = Math.max(1, Math.floor(n / 3000)), w = Array(d.ncol).fill(0);
    for (let i = 0; i < n; i += paso) { const f = d.filas[i]; for (let c = 0; c < f.length; c++) { const v = f[c]; if (v) { const x = mctx.measureText(v).width; if (x > w[c]) w[c] = x; } } }
    return w.map((x) => Math.round(clamp(x + 22, 64, 380)));
  }

  // ---------- dibujo ----------
  pintarCabecera() {
    const d = this.doc;
    this.RHW = Math.max(46, String(d.filas.length).length * 8 + 24);
    let cols = `<col style="width:${this.RHW}px">`, th = '<th class="esquina" title="Seleccionar todo"></th>', tot = this.RHW;
    for (let c = 0; c < d.ncol; c++) {
      const w = d.anchos[c] || 90, p = d.papeles[c] || 'A'; tot += w; cols += `<col style="width:${w}px">`;
      const nom = d.cabecera ? '' : (d.nombres[c] && !/^col\d+$/.test(d.nombres[c]) ? ' ' + d.nombres[c] : '');
      th += `<th data-c="${c}" title="Pulsa para seleccionar la columna y elegir su papel (${esc(PAPELES[p])})">${Doc.letraCol(c)}${p !== 'A' ? `<span class="pz p-${p === '-' ? 'x' : p}" title="${esc(PAPELES[p])}">${p}</span>` : ''}<small>${esc(nom)}</small><i class="rz" data-c="${c}" title="Arrastra para cambiar el ancho; doble clic para ajustar"></i></th>`;
    }
    this.cg.innerHTML = cols; this.hrow.innerHTML = th; this.tabla.style.width = tot + 'px';
  }
  programarPintado() { if (!this.rafP) { this.rafP = true; requestAnimationFrame(() => { this.rafP = false; this.pintar(); }); } }
  pintar() {
    const d = this.doc; if (!d || this.modoTexto || this.raiz.hidden) return;
    const n = d.filas.length, st = this.rej.scrollTop, vh = this.rej.clientHeight || 400, RH = this.RH;
    const s = clamp(Math.floor((st - this.HH) / RH) - 8, 0, n), e = clamp(Math.ceil((st + vh) / RH) + 8, 0, n);
    const R = this.rng(), re = Doc.numRe(d.dec), hl = this.buscador(true), V = this.validacion;
    let h = '';
    if (s > 0) h += `<tr class="sp"><td colspan="${d.ncol + 1}" style="height:${s * RH}px"></td></tr>`;
    for (let r = s; r < e; r++) {
      const f = d.filas[r], rs = r >= R.r1 && r <= R.r2, err = V.filas.get(r), cab = d.cabecera && r === 0;
      h += `<tr${cab ? ' class="cab"' : ''}><th class="rh${rs ? ' sel' : ''}${err ? ' err' : ''}" data-r="${r}"${err ? ` title="${esc(err)}"` : ''}>${r + 1}</th>`;
      for (let c = 0; c < d.ncol; c++) {
        const v = f[c]; let cl = '';
        if (c >= f.length) cl += ' x'; else if (v && re.test(v)) cl += ' n';
        if (rs && c >= R.c1 && c <= R.c2) cl += ' sel';
        if (r === this.sel.r && c === this.sel.c) cl += ' act';
        const em = V.celdas.get(Doc.claveCelda(r, c)); if (em) cl += ' err';
        if (hl && v != null && this.enAmbito(r, c)) { hl.lastIndex = 0; if (hl.test(v)) cl += ' hit'; }
        h += `<td data-r="${r}" data-c="${c}"${cl ? ` class="${cl.slice(1)}"` : ''}${em ? ` title="${esc(em)}"` : ''}>${v == null ? '' : esc(v)}</td>`;
      }
      h += '</tr>';
    }
    if (e < n) h += `<tr class="sp"><td colspan="${d.ncol + 1}" style="height:${(n - e) * RH}px"></td></tr>`;
    this.tb.innerHTML = h;
    for (const th of this.hrow.children) if (th.dataset.c !== undefined) { const c = +th.dataset.c; th.classList.toggle('sel', c >= R.c1 && c <= R.c2); }
    const hh = this.hrow.getBoundingClientRect().height; if (hh) this.HH = hh;
    this.colocarTirador();
    const tr = this.tb.querySelector('tr:not(.sp)');
    if (tr) { const rh = tr.getBoundingClientRect().height; if (rh && Math.abs(rh - this.RH) > 0.2) { this.RH = rh; this.pintar(); } }
  }
  colIzq(c) { let l = this.RHW; for (let i = 0; i < c; i++) l += this.doc.anchos[i] || 90; return l; }
  verCelda(r, c) {
    const top = this.HH + r * this.RH, vh = this.rej.clientHeight;
    if (top - this.HH < this.rej.scrollTop) this.rej.scrollTop = top - this.HH;
    else if (top + this.RH > this.rej.scrollTop + vh) this.rej.scrollTop = top + this.RH - vh + 2;
    const left = this.colIzq(c), w = this.doc.anchos[c] || 80, vw = this.rej.clientWidth;
    if (left - this.RHW < this.rej.scrollLeft) this.rej.scrollLeft = left - this.RHW;
    else if (left + w > this.rej.scrollLeft + vw) this.rej.scrollLeft = left + w - vw + 2;
  }
  actualizar() {
    const d = this.doc; if (!d) return;
    const q = (s) => this.raiz.querySelector(s), R = this.rng();
    q('.hoja-nombre').innerHTML = `<b>${esc(d.nombre)}</b>${d.sucio ? ' •' : ''}`;
    q('[data-a="deshacer"]').disabled = !d.H.u.length || this.modoTexto; q('[data-a="rehacer"]').disabled = !d.H.r.length || this.modoTexto;
    q('[data-a="texto"]').textContent = this.modoTexto ? 'Ver casillero' : 'Ver texto';
    this.ref.textContent = Doc.letraCol(this.sel.c) + (this.sel.r + 1) + (R.r1 !== R.r2 || R.c1 !== R.c2 ? ` (${R.r2 - R.r1 + 1}×${R.c2 - R.c1 + 1})` : '');
    if (!this.barraSucia) this.entrada.value = this.val(this.sel.r, this.sel.c);
    this.entrada.disabled = this.modoTexto;
    q('.he-info').textContent = `${miles(d.filas.length - (d.cabecera ? 1 : 0))} filas · ${d.ncol} columnas`;
    q('.he-fmt').textContent = `Columnas: ${nombreSep(d.sep)} · Decimal: ${d.dec === '.' ? 'punto' : 'coma'} · ${d.cod === 'utf-8' ? (d.bom ? 'UTF-8 BOM' : 'UTF-8') : 'ANSI'} · ${d.eol === '\r\n' ? 'CRLF' : d.eol === '\n' ? 'LF' : 'CR'}`;
    const st = q('.he-val'), V = this.validacion, ne = V.celdas.size + V.filas.size;
    st.className = 'he-val';
    if (ne) { st.textContent = `⚠ ${ne} problema${ne > 1 ? 's' : ''} — ir al siguiente (F8)`; st.classList.add('mal'); }
    else if (this.civil) { st.textContent = V.formatoCivil ? `✔ Listo para Civil 3D (${V.formatoCivil}, ${d.sep === ',' ? 'coma' : 'espacio'})` : `✔ Sin problemas · ${V.ordenPapeles}, ${nombreSep(d.sep)}, decimal ${d.dec === '.' ? 'punto' : 'coma'}${d.cabecera ? ', con cabecera' : ''} → en Civil 3D necesita un formato de puntos personalizado`; st.classList.add('bien'); }
    else st.textContent = '';
    q('.he-sel').textContent = R.r1 !== R.r2 || R.c1 !== R.c2 ? `Selección: ${miles((R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1))} celdas` : '';
    this.ev.seleccion(d, this.sel.r);
  }

  // ---------- edición de celdas ----------
  empezarEdicion(ini, modo) {
    if (!this.doc || this.modoTexto) return;
    this.confirmarBarra();
    const { r, c } = this.sel; this.verCelda(r, c);
    Object.assign(this.editor.style, { top: (this.HH + r * this.RH) + 'px', left: this.colIzq(c) + 'px', width: Math.max(this.doc.anchos[c] || 90, 150) + 'px', height: this.RH + 'px', display: 'block' });
    this.editor.value = ini != null ? ini : this.val(r, c);
    this.editando = { r, c, modo };
    this.editor.focus({ preventScroll: true }); const L = this.editor.value.length; this.editor.setSelectionRange(L, L);
    this.pintar();
  }
  confirmarEdicion(foco = true) {
    if (!this.editando) return;
    const { r, c } = this.editando, v = this.editor.value; this.editando = null; this.editor.style.display = 'none';
    if (v !== this.val(r, c)) this.aplicar([Doc.cambio(this.doc, r, c, v)], 'Editar celda'); else this.pintar();
    if (foco) this.rej.focus({ preventScroll: true });
  }
  cancelarEdicion() { this.editando = null; this.editor.style.display = 'none'; this.rej.focus({ preventScroll: true }); this.pintar(); }
  rellenarSel(v) {
    const R = this.rng(), ch = [];
    for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) ch.push(Doc.cambio(this.doc, r, c, v));
    const n = this.aplicar(ch, 'Rellenar selección'); if (n) this.ev.avisar(`${n} celdas rellenadas`);
  }
  confirmarBarra() {
    if (!this.barraSucia || !this.doc) return; this.barraSucia = false;
    const v = this.entrada.value; if (v !== this.val(this.sel.r, this.sel.c)) this.aplicar([Doc.cambio(this.doc, this.sel.r, this.sel.c, v)], 'Editar celda');
  }
  mover(dr, dc, ext, salto) {
    const d = this.doc, n = d.filas.length;
    let r = ext ? this.sel.r2 : this.sel.r, c = ext ? this.sel.c2 : this.sel.c;
    if (salto) { if (dr) r = dr < 0 ? 0 : n - 1; if (dc) c = dc < 0 ? 0 : d.ncol - 1; } else { r = clamp(r + dr, 0, n - 1); c = clamp(c + dc, 0, d.ncol - 1); }
    if (ext) { this.sel.r2 = r; this.sel.c2 = c; } else this.ponerSel(r, c);
    this.verCelda(r, c); this.pintar(); this.actualizar();
  }
  borrarSel() {
    const R = this.rng(), ch = [];
    for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) { const v = Doc.celda(this.doc, r, c); if (v !== undefined && v !== '') ch.push(Doc.cambio(this.doc, r, c, '')); }
    this.aplicar(ch, 'Borrar contenido');
  }
  rellenarAbajo() {
    const R = this.rng(), ch = [];
    if (R.r1 === R.r2) { if (R.r1 === 0) return; for (let c = R.c1; c <= R.c2; c++) ch.push(Doc.cambio(this.doc, R.r1, c, this.val(R.r1 - 1, c))); }
    else for (let c = R.c1; c <= R.c2; c++) { const v = this.val(R.r1, c); for (let r = R.r1 + 1; r <= R.r2; r++) ch.push(Doc.cambio(this.doc, r, c, v)); }
    this.aplicar(ch, 'Rellenar hacia abajo');
  }
  selTSV() { const R = this.rng(), o = []; for (let r = R.r1; r <= R.r2; r++) { const a = []; for (let c = R.c1; c <= R.c2; c++) a.push(this.val(r, c)); o.push(a.join('\t')); } return o.join('\r\n'); }
  pegarTexto(t) {
    if (t == null || t === '') return;
    const d = this.doc, ls = lineasTexto(t);
    const sep = t.includes('\t') ? '\t' : ls.some((l) => l.includes(d.sep)) ? d.sep : null;
    const datos = ls.map((l) => (sep ? l.split(sep) : [l]));
    const R = this.rng();
    if (datos.length === 1 && datos[0].length === 1 && (R.r2 > R.r1 || R.c2 > R.c1)) { this.rellenarSel(datos[0][0]); return; }
    const r0 = R.r1, c0 = R.c1, hace = r0 + datos.length;
    if (hace > d.filas.length) {
      Doc.estructural(d, 'Pegar', () => {
        while (d.filas.length < hace) d.filas.push(Array(d.ncol).fill(''));
        datos.forEach((f, i) => f.forEach((v, j) => { const fila = d.filas[r0 + i]; while (fila.length < c0 + j) fila.push(undefined); fila[c0 + j] = v; }));
      });
      this.despues(true);
    } else this.aplicar(datos.flatMap((f, i) => f.map((v, j) => Doc.cambio(d, r0 + i, c0 + j, v))), 'Pegar');
    this.ponerSel(r0, c0, r0 + datos.length - 1, c0 + Math.max(...datos.map((x) => x.length)) - 1); this.pintar(); this.actualizar();
  }
  async copiar(cortar) {
    try { await navigator.clipboard.writeText(this.selTSV()); if (cortar) this.borrarSel(); this.ev.avisar(cortar ? 'Cortado' : 'Copiado'); }
    catch { this.ev.avisar('El navegador no permite el portapapeles aquí: usa Ctrl+C / Ctrl+V'); }
  }
  async pegarApi() {
    try { this.pegarTexto(await navigator.clipboard.readText()); }
    catch { this.ev.avisar('El navegador no permite leer el portapapeles: usa Ctrl+V'); }
  }

  // ---------- filas, columnas, orden ----------
  insertarFilas(despues) {
    const R = this.rng(), n = R.r2 - R.r1 + 1, idx = despues ? R.r2 + 1 : Math.max(R.r1, this.doc.cabecera ? 1 : 0);
    Doc.insertarFilas(this.doc, idx, n); this.ponerSel(idx, this.sel.c, idx + n - 1, this.sel.c); this.despues(true); this.verCelda(idx, this.sel.c);
  }
  eliminarFilas() { const R = this.rng(); Doc.eliminarFilas(this.doc, R.r1, R.r2); this.ponerSel(Math.min(R.r1, this.doc.filas.length - 1), this.sel.c); this.despues(true); }
  insertarColumnas(dcha) { const R = this.rng(), n = R.c2 - R.c1 + 1, idx = dcha ? R.c2 + 1 : R.c1; Doc.insertarColumnas(this.doc, idx, n); this.ponerSel(this.sel.r, idx, this.sel.r, idx + n - 1); this.despues(true); }
  eliminarColumnas() {
    const R = this.rng();
    if (!Doc.eliminarColumnas(this.doc, R.c1, R.c2)) { this.ev.avisar('No se pueden eliminar todas las columnas'); return; }
    this.ponerSel(this.sel.r, Math.min(R.c1, this.doc.ncol - 1)); this.despues(true);
  }
  ordenar(dir) { const c = this.sel.c; Doc.ordenar(this.doc, c, dir); this.despues(true); this.ev.avisar(`Filas ordenadas por la columna ${Doc.letraCol(c)}`); }
  elementosMenu() {
    return [
      ['Cortar', 'Ctrl+X', () => this.copiar(true)], ['Copiar', 'Ctrl+C', () => this.copiar(false)], ['Pegar', 'Ctrl+V', () => this.pegarApi()], '-',
      ['Borrar contenido', 'Supr', () => this.borrarSel()], ['Rellenar hacia abajo', 'Ctrl+D', () => this.rellenarAbajo()], '-',
      ['Insertar filas encima', '', () => this.insertarFilas(false)], ['Insertar filas debajo', '', () => this.insertarFilas(true)], ['Eliminar filas seleccionadas', '', () => this.eliminarFilas()], '-',
      ['Insertar columna a la izquierda', '', () => this.insertarColumnas(false)], ['Insertar columna a la derecha', '', () => this.insertarColumnas(true)], ['Eliminar columnas seleccionadas', '', () => this.eliminarColumnas()], '-',
      ['Ordenar por esta columna: ascendente', '', () => this.ordenar(1)], ['Ordenar por esta columna: descendente', '', () => this.ordenar(-1)],
    ];
  }
  mostrarMenu(x, y, items = this.elementosMenu()) {
    const m = this.menu;
    m.innerHTML = items.map((it, i) => (it === '-' ? '<hr>' : `<div class="mi" data-i="${i}"><span>${it[0]}</span><kbd>${it[1] || ''}</kbd></div>`)).join('');
    m.hidden = false; const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(4, Math.min(x, innerWidth - w - 4)) + 'px'; m.style.top = Math.max(4, Math.min(y, innerHeight - h - 4)) + 'px';
    m.onclick = (e) => { const d = e.target.closest('.mi'); if (!d) return; m.hidden = true; items[+d.dataset.i][2](); };
  }

  // ---------- series con el tirador ----------
  colocarTirador() {
    if (!this.doc || this.modoTexto || this.editando) { this.tirador.style.display = 'none'; return; }
    const R = this.rng();
    this.tirador.style.left = (this.colIzq(R.c2 + 1) - 5) + 'px'; this.tirador.style.top = (this.HH + (R.r2 + 1) * this.RH - 5) + 'px'; this.tirador.style.display = 'block';
  }
  rellenarHasta(fin) {
    const R = this.rng(); fin = Math.min(fin, this.doc.filas.length - 1); if (fin <= R.r2) return;
    const n = fin - R.r2, ch = [];
    for (let c = R.c1; c <= R.c2; c++) {
      const src = []; for (let r = R.r1; r <= R.r2; r++) src.push(this.val(r, c));
      Doc.valoresSerie(src, n, this.doc.dec).forEach((v, k) => ch.push(Doc.cambio(this.doc, R.r2 + 1 + k, c, v)));
    }
    this.aplicar(ch, 'Rellenar serie');
    this.sel = { r: R.r1, c: R.c1, r2: fin, c2: R.c2 }; this.pintar(); this.actualizar();
    this.ev.avisar(`Serie rellenada hasta la fila ${fin + 1}`);
  }
  finAutomatico() {
    const R = this.rng(), n = this.doc.filas.length, cols = [];
    for (let c = R.c1 - 1; c <= R.c2 + 1; c++) if (c >= 0 && c < this.doc.ncol) cols.push(c);
    let r = R.r2; while (r + 1 < n && cols.some((c) => this.val(r + 1, c) !== '')) r++;
    return r;
  }
  previaRelleno() {
    const R = this.rng(), t = this.objetivo;
    if (t <= R.r2) { this.previa.style.display = 'none'; return; }
    Object.assign(this.previa.style, { display: 'block', left: this.colIzq(R.c1) + 'px', top: (this.HH + R.r1 * this.RH) + 'px', width: (this.colIzq(R.c2 + 1) - this.colIzq(R.c1)) + 'px', height: ((t - R.r1 + 1) * this.RH) + 'px' });
  }

  // ---------- buscar y reemplazar ----------
  buscador(silencio) {
    if (silencio && this.pBuscar.hidden) return null;
    const q = (s) => this.raiz.querySelector(s);
    this.ambito = { col: +q('.hb-col').value, sel: q('.hb-sel').checked };
    const t = q('.hb-q').value, entera = q('.hb-ent').checked, rx = q('.hb-rx').checked;
    if (t === '' && !entera) return null;
    let src = rx ? t : t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); if (entera) src = '^(?:' + src + ')$';
    try { return new RegExp(src, q('.hb-may').checked ? 'g' : 'gi'); }
    catch { if (!silencio) this.msgBuscar('Expresión regular no válida'); return null; }
  }
  enAmbito(r, c) {
    const a = this.ambito || { col: -1 };
    if (a.col >= 0 && c !== a.col) return false;
    if (a.sel && this.buscarRango) { const R = this.buscarRango; if (r < R.r1 || r > R.r2 || c < R.c1 || c > R.c2) return false; }
    return true;
  }
  msgBuscar(m) { this.raiz.querySelector('.hb-msg').textContent = m; }
  llenarColumnas(s, todas, mantener) {
    const d = this.doc;
    let h = todas ? '<option value="-1">Todas las columnas</option>' : '';
    for (let c = 0; c < d.ncol; c++) h += `<option value="${c}">Columna ${Doc.letraCol(c)}${d.papeles[c] && d.papeles[c] !== 'A' ? ' · ' + PAPELES[d.papeles[c]] : ''}</option>`;
    s.innerHTML = h; if (mantener != null && mantener < d.ncol) s.value = String(mantener);
  }
  abrirBuscar(reemplazar) {
    if (!this.doc) return;
    if (this.modoTexto) { this.ev.avisar('Buscar y reemplazar trabaja en la vista de casillero'); return; }
    this.confirmarEdicion(false); this.confirmarBarra();
    const q = (s) => this.raiz.querySelector(s);
    if (this.pBuscar.hidden) this.llenarColumnas(q('.hb-col'), true, -1);
    this.pBuscar.hidden = false;
    if (!q('.hb-q').value) { const v = this.val(this.sel.r, this.sel.c); if (v) q('.hb-q').value = v; }
    const t = reemplazar ? q('.hb-r') : q('.hb-q'); t.focus(); t.select();
    this.pintar(); this.contar();
  }
  cerrarBuscar() { this.pBuscar.hidden = true; this.pintar(); this.rej.focus({ preventScroll: true }); }
  buscarSig(dir) {
    const re = this.buscador(false), q = (s) => this.raiz.querySelector(s);
    if (!re) { if (!q('.hb-q').value) this.msgBuscar('Escribe qué buscar'); return false; }
    const d = this.doc, n = d.filas.length, fc = +q('.hb-col').value, cols = fc >= 0 ? [fc] : [...Array(d.ncol).keys()], L = cols.length, total = n * L;
    const ci = cols.indexOf(this.sel.c), ini = this.sel.r * L + (ci < 0 ? (dir > 0 ? -1 : L) : ci);
    for (let k = 1; k <= total; k++) {
      const idx = ((ini + dir * k) % total + total) % total, r = Math.floor(idx / L), c = cols[idx % L], v = d.filas[r][c];
      if (v == null || !this.enAmbito(r, c)) continue;
      re.lastIndex = 0;
      if (re.test(v)) { this.ponerSel(r, c); this.verCelda(r, c); this.pintar(); this.actualizar(); this.msgBuscar(`Encontrado en ${Doc.letraCol(c)}${r + 1}`); return true; }
    }
    this.msgBuscar('Sin coincidencias'); return false;
  }
  sustituir(v, re) { re.lastIndex = 0; const rep = this.raiz.querySelector('.hb-r').value; return this.raiz.querySelector('.hb-rx').checked ? v.replace(re, rep) : v.replace(re, () => rep); }
  reemplazarUno() {
    const re = this.buscador(false); if (!re) return;
    const v = Doc.celda(this.doc, this.sel.r, this.sel.c);
    if (v != null && this.enAmbito(this.sel.r, this.sel.c)) { re.lastIndex = 0; if (re.test(v)) this.aplicar([Doc.cambio(this.doc, this.sel.r, this.sel.c, this.sustituir(v, re))], 'Reemplazar'); }
    this.buscarSig(1);
  }
  reemplazarTodo() {
    const re = this.buscador(false); if (!re) return;
    const ch = [];
    this.doc.filas.forEach((f, r) => f.forEach((v, c) => { if (v == null || !this.enAmbito(r, c)) return; re.lastIndex = 0; if (re.test(v)) ch.push(Doc.cambio(this.doc, r, c, this.sustituir(v, re))); }));
    const n = this.aplicar(ch, `Reemplazar todo «${this.raiz.querySelector('.hb-q').value}»`);
    this.msgBuscar(n ? `${n} celda${n > 1 ? 's' : ''} modificada${n > 1 ? 's' : ''} (Ctrl+Z para deshacer)` : 'Sin coincidencias');
  }
  contar() {
    clearTimeout(this.tContar);
    this.tContar = setTimeout(() => {
      const re = this.buscador(false); if (!re) { if (!this.raiz.querySelector('.hb-q').value) this.msgBuscar(''); return; }
      let n = 0; this.doc.filas.forEach((f, r) => f.forEach((v, c) => { if (v != null && this.enAmbito(r, c)) { re.lastIndex = 0; if (re.test(v)) n++; } }));
      this.msgBuscar(n ? `${n} celda${n > 1 ? 's' : ''} coincide${n > 1 ? 'n' : ''}` : 'Sin coincidencias');
    }, 150);
  }

  // ---------- códigos ----------
  colCodigo() { const i = this.doc.papeles.indexOf('D'); return i >= 0 ? i : this.doc.ncol - 1; }
  alternarCodigos(forzar) {
    this.verCodigos = forzar ?? !this.verCodigos; this.pCodigos.hidden = !this.verCodigos;
    this.raiz.querySelector('[data-a="codigos"]').classList.toggle('activo', this.verCodigos);
    if (this.verCodigos) { this.llenarColumnas(this.raiz.querySelector('.hc-col'), false, this.colCodigo()); this.refrescarCodigos(); }
  }
  refrescarCodigos() {
    if (!this.verCodigos || !this.doc) return;
    if (document.activeElement?.closest?.('.hc-lista')) return;
    const c = +this.raiz.querySelector('.hc-col').value, m = new Map(), d = this.doc;
    for (let r = d.cabecera ? 1 : 0; r < d.filas.length; r++) { const f = d.filas[r]; if (Doc.filaVacia(f)) continue; const v = f[c] ?? ''; m.set(v, (m.get(v) || 0) + 1); }
    const arr = [...m], col = new Intl.Collator('es', { numeric: true });
    if (this.raiz.querySelector('.hc-orden').value === 'a') arr.sort((a, b) => col.compare(a[0], b[0])); else arr.sort((a, b) => b[1] - a[1] || col.compare(a[0], b[0]));
    this.raiz.querySelector('.hc-lista').innerHTML = arr.slice(0, 2000).map(([v, n]) => `<div class="ci"><input value="${esc(v)}" data-viejo="${esc(v)}" placeholder="(vacío)" spellcheck="false" title="Edita y pulsa Intro"><span class="cnt">${miles(n)}</span><button class="mini" data-v="${esc(v)}" title="Buscar estas filas">Buscar</button></div>`).join('');
    this.raiz.querySelector('.hc-suma').textContent = `${arr.length} valores distintos.` + (arr.length > 2000 ? ' Se muestran 2000.' : '');
  }

  // ---------- renumerar, formato, guardar como ----------
  dialogoRenumerar() {
    const d = this.doc; if (!d || this.modoTexto) return;
    this.confirmarEdicion(false); this.confirmarBarra();
    const R = this.rng(), iP = d.papeles.indexOf('P');
    const opts = (sel) => Array.from({ length: d.ncol }, (_, c) => `<option value="${c}"${c === sel ? ' selected' : ''}>Columna ${Doc.letraCol(c)}${d.papeles[c] !== 'A' ? ' · ' + PAPELES[d.papeles[c]] : ''}</option>`).join('');
    const dl = dialogo(`<h2>Renumerar</h2>
      <div class="rejilla"><label>Columna <select id="rnCol">${opts(iP >= 0 ? iP : 0)}</select></label></div>
      <label class="chk"><input type="radio" name="rnModo" value="seq" checked> Numerar de nuevo</label>
      <div class="rejilla seq"><label>Desde <input id="rnIni" type="number" value="1" min="1" style="width:7em"></label><label>Incremento <input id="rnPaso" type="number" value="1" min="1" style="width:5em"></label></div>
      <label class="chk"><input type="radio" name="rnModo" value="fix"> Solo corregir repetidos, ceros a la izquierda y no válidos (se conserva la primera aparición de cada número)</label>
      <h3>Filas</h3>
      <label class="chk"><input type="radio" name="rnAmb" value="all" ${R.r2 > R.r1 ? '' : 'checked'}> Todas</label>
      <label class="chk"><input type="radio" name="rnAmb" value="sel" ${R.r2 > R.r1 ? 'checked' : ''}> Solo las seleccionadas (filas ${R.r1 + 1} a ${R.r2 + 1})</label>
      <h3>Número original</h3>
      <label class="chk"><input type="checkbox" id="rnGuardar"> Añadirlo a la columna <select id="rnColG">${opts(this.colCodigo())}</select></label>
      <p class="nota" id="rnPrev"></p>
      <div class="botones"><button data-cerrar>Cancelar</button><button class="principal" id="rnOk">Renumerar</button></div>`);
    const s = (x) => dl.querySelector(x), radio = (n) => dl.querySelector(`input[name="${n}"]:checked`).value;
    const calc = () => Doc.renumerar(d, { col: +s('#rnCol').value, modo: radio('rnModo'), inicio: Number(s('#rnIni').value), paso: Number(s('#rnPaso').value), conservar: s('#rnGuardar').checked, colConservar: +s('#rnColG').value, ...(radio('rnAmb') === 'sel' ? { r1: R.r1, r2: R.r2 } : {}) });
    const upd = () => {
      dl.querySelector('.seq').hidden = radio('rnModo') !== 'seq';
      const r = calc(), p = s('#rnPrev');
      if (r.err) { p.textContent = r.err; p.classList.add('error'); s('#rnOk').disabled = true; return; }
      p.classList.remove('error'); s('#rnOk').disabled = !r.cnt;
      p.textContent = r.cnt ? `Se cambiarán ${miles(r.cnt)} número${r.cnt > 1 ? 's' : ''} de punto` + (radio('rnModo') === 'seq' ? ` (quedarán del ${r.primero} al ${r.ultimo}).` : '.') : 'No hay nada que cambiar.';
    };
    dl.addEventListener('input', upd); dl.addEventListener('change', upd); upd();
    s('#rnOk').onclick = () => { const r = calc(); if (r.err) return; dl.close(); const n = this.aplicar(r.ch, 'Renumerar'); if (n) this.ev.avisar(`${miles(r.cnt)} puntos renumerados`); };
  }

  /** Menú bajo la cabecera de una columna para elegir su papel (número, E, N, Z, código, atributo, ignorar). */
  menuPapel(c, th) {
    const d = this.doc; if (!d) return;
    const actual = d.papeles[c] || 'A', b = th.getBoundingClientRect();
    const items = [['<b>Columna ' + Doc.letraCol(c) + '</b>: papel', '', () => {}], '-',
      ...Object.entries(PAPELES).map(([k, t]) => [t, k === actual ? '✓' : '', () => this.ponerPapel(c, k)])];
    this.mostrarMenu(b.left, b.bottom, items);
  }
  /** Cambia el papel de una columna. Un papel único que ya tenía otra columna la deja como atributo. */
  ponerPapel(c, p) {
    const d = this.doc; if (!d) return;
    const pap = Array.from({ length: d.ncol }, (_, i) => d.papeles[i] || 'A');
    if (pap[c] === p) return;
    if ((pap[c] === 'E' || pap[c] === 'N') && !['E', 'N'].includes(p)) {
      this.ev.avisar(`La columna ${Doc.letraCol(c)} es el ${PAPELES[pap[c]]}: asigna antes ese papel a otra columna.`, 'error'); return;
    }
    const antes = !['A', '-'].includes(p) ? pap.indexOf(p) : -1;
    if (antes >= 0) pap[antes] = 'A';
    pap[c] = p;
    this.confirmarEdicion(false); this.confirmarBarra(); this.sincronizarTexto();
    Doc.estructural(d, `Papel de la columna ${Doc.letraCol(c)}`, () => { d.papeles = pap; });
    this.despues(true);
    this.ev.avisar(`Columna ${Doc.letraCol(c)}: ${PAPELES[p]}` + (antes >= 0 ? ` (la ${Doc.letraCol(antes)} pasa a atributo)` : '') + '.');
  }

  dialogoFormato() {
    const d = this.doc; if (!d) return;
    this.confirmarEdicion(false); this.confirmarBarra(); this.sincronizarTexto();
    const seps = [[',', 'Coma'], [';', 'Punto y coma'], ['\t', 'Tabulador'], [' ', 'Espacio'], ['|', 'Barra |']];
    const dl = dialogo(`<h2>Formato y columnas</h2>
      <div class="rejilla">
        <label>Separador de columnas <select id="foSep">${seps.map(([v, t]) => `<option value="${esc(v)}"${v === d.sep ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Decimal <select id="foDec"><option value="."${d.dec === '.' ? ' selected' : ''}>Punto</option><option value=","${d.dec === ',' ? ' selected' : ''}>Coma</option></select></label>
        <label>Codificación al guardar <select id="foCod"><option value="utf-8">UTF-8</option><option value="utf-8-bom">UTF-8 con BOM</option><option value="windows-1252">Windows-1252 (ANSI)</option></select></label>
      </div>
      <div class="rejilla"><label class="chk"><input type="checkbox" id="foCab" ${d.cabecera ? 'checked' : ''}> La primera fila es cabecera</label>
        <label class="chk"><input type="checkbox" id="foCapas" ${d.porCodigo ? 'checked' : ''}> Una capa por código</label></div>
      <h3>Papel de cada columna</h3>
      <div class="rejilla">${Array.from({ length: d.ncol }, (_, c) => `<label>${Doc.letraCol(c)} <select data-col="${c}">${Object.entries(PAPELES).map(([k, t]) => `<option value="${k}"${(d.papeles[c] || 'A') === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</div>
      <p class="nota">Cambiar el separador vuelve a repartir el texto en celdas. El decimal solo cambia qué celdas son números. Todo se puede deshacer.</p>
      <p class="nota error" id="foErr"></p>
      <div class="botones"><button data-cerrar>Cancelar</button><button class="principal" id="foOk">Aceptar</button></div>`, 'ancho');
    const s = (x) => dl.querySelector(x);
    s('#foCod').value = d.cod === 'utf-8' ? (d.bom ? 'utf-8-bom' : 'utf-8') : 'windows-1252';
    s('#foOk').onclick = () => {
      const sep = s('#foSep').value, dec = s('#foDec').value;
      const pap = [...dl.querySelectorAll('[data-col]')].map((x) => x.value);
      if (sep === dec) { s('#foErr').textContent = 'El separador de columnas y el decimal no pueden ser el mismo carácter.'; return; }
      if (!pap.includes('E') || !pap.includes('N')) { s('#foErr').textContent = 'Indica qué columnas son el Este (X) y el Norte (Y).'; return; }
      for (const p of ['P', 'E', 'N', 'Z', 'D']) if (pap.filter((x) => x === p).length > 1) { s('#foErr').textContent = `«${PAPELES[p]}» solo puede estar en una columna.`; return; }
      dl.close();
      const cod = s('#foCod').value;
      const nuevoCod = cod === 'windows-1252' ? 'windows-1252' : 'utf-8', nuevoBom = cod === 'utf-8-bom';
      if (nuevoCod !== d.cod || nuevoBom !== d.bom) { d.cod = nuevoCod; d.bom = nuevoBom; d.sucio = true; }
      if (sep !== d.sep) Doc.cambiarSeparador(d, sep);
      const cab = s('#foCab').checked, pc = s('#foCapas').checked;
      if (dec !== d.dec || cab !== d.cabecera || pc !== d.porCodigo || pap.join() !== d.papeles.slice(0, d.ncol).join()) {
        Doc.estructural(d, 'Cambiar formato', () => {
          d.dec = dec; d.cabecera = cab; d.porCodigo = pc; d.papeles = pap;
          if (cab) d.nombres = d.filas[0].map((v, i) => (v || '').trim() || 'col' + (i + 1));
        });
      }
      this.despues(true);
    };
  }

  dialogoGuardarComo() {
    const d = this.doc; if (!d) return;
    this.confirmarEdicion(false); this.confirmarBarra(); this.sincronizarTexto();
    const seps = [[',', 'Coma'], [';', 'Punto y coma'], ['\t', 'Tabulador'], [' ', 'Espacio'], ['|', 'Barra |']];
    const dl = dialogo(`<h2>Guardar como</h2>
      <div class="rejilla"><label>Nombre <input id="gcNom" value="${esc(d.nombre)}" spellcheck="false" style="width:22em"></label></div>
      <div class="rejilla">
        <label>Columnas <select id="gcSep">${seps.map(([v, t]) => `<option value="${esc(v)}"${v === d.sep ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Decimal <select id="gcDec"><option value=".">Punto</option><option value=",">Coma</option></select></label>
        <label>Fin de línea <select id="gcEol"><option value="crlf">CRLF (Windows)</option><option value="lf">LF</option></select></label>
        <label>Codificación <select id="gcCod"><option value="utf-8">UTF-8</option><option value="utf-8-bom">UTF-8 con BOM</option><option value="windows-1252">Windows-1252 (ANSI)</option></select></label>
      </div>
      <pre class="previa" id="gcPrev"></pre>
      <p class="nota error" id="gcErr"></p>
      <div class="botones"><button id="gcCopiar" class="izq">Copiar texto</button><button data-cerrar>Cancelar</button><button class="principal" id="gcOk">Guardar</button></div>`, 'ancho');
    const s = (x) => dl.querySelector(x);
    s('#gcDec').value = d.dec; s('#gcEol').value = d.eol === '\n' ? 'lf' : 'crlf'; s('#gcCod').value = d.cod === 'utf-8' ? (d.bom ? 'utf-8-bom' : 'utf-8') : 'windows-1252';
    const op = () => { const e = s('#gcCod').value; return { sep: s('#gcSep').value, dec: s('#gcDec').value, eol: s('#gcEol').value === 'lf' ? '\n' : '\r\n', cod: e === 'windows-1252' ? 'windows-1252' : 'utf-8', bom: e === 'utf-8-bom', nombre: s('#gcNom').value.trim() || d.nombre }; };
    const upd = () => {
      const o = op(); let err = '';
      if (o.sep === o.dec) err = 'El separador de columnas y el decimal no pueden ser el mismo carácter.';
      else {
        let malas = 0; const re = Doc.numRe(d.dec);
        for (const f of d.filas) for (const v of f) { if (!v) continue; const out = re.test(v) ? v.replace(d.dec, o.dec) : v; if (out.includes(o.sep)) malas++; }
        if (malas) err = `Aviso: ${malas} celda${malas > 1 ? 's' : ''} contiene${malas > 1 ? 'n' : ''} el separador elegido y partirá${malas > 1 ? 'n' : ''} su fila.`;
      }
      s('#gcErr').textContent = err; s('#gcOk').disabled = o.sep === o.dec;
      s('#gcPrev').textContent = Doc.serializar(d.filas.slice(0, 6), o.sep, '\n', false, d.dec, o.dec).replace(/\t/g, '→   ');
    };
    dl.addEventListener('input', upd); dl.addEventListener('change', upd); upd();
    s('#gcCopiar').onclick = async () => {
      const o = op();
      try { await navigator.clipboard.writeText(Doc.serializar(d.filas, o.sep, o.eol, d.final, d.dec, o.dec)); dl.close(); this.ev.avisar('Texto copiado al portapapeles'); }
      catch { this.ev.avisar('El navegador no permite copiar aquí'); }
    };
    s('#gcOk').onclick = async () => { const o = op(); dl.close(); await this.ev.guardarComo(d, o); this.actualizar(); };
  }

  // ---------- vista de texto ----------
  sincronizarTexto() {
    if (!this.modoTexto || this.areaTexto.value === this.textoOrig) return;
    const d = this.doc, p = Doc.parsear(this.areaTexto.value, d.sep);
    Doc.estructural(d, 'Edición como texto', () => { d.filas = p.filas.length ? p.filas : [['']]; d.final = p.final; d.anchos = []; });
    d.anchos = this.anchosAuto();
    this.textoOrig = this.areaTexto.value;
    this.despues(true);
  }
  ponerTexto(si) {
    if (si === this.modoTexto) return;
    const d = this.doc;
    if (si) {
      this.confirmarEdicion(false); this.confirmarBarra();
      this.areaTexto.value = Doc.serializar(d.filas, d.sep, '\n', d.final); this.textoOrig = this.areaTexto.value;
      this.modoTexto = true; this.rej.hidden = true; this.areaTexto.hidden = false; this.pBuscar.hidden = true;
      this.areaTexto.focus(); this.areaTexto.setSelectionRange(0, 0); this.areaTexto.scrollTop = 0;
    } else {
      this.sincronizarTexto(); this.modoTexto = false; this.areaTexto.hidden = true; this.rej.hidden = false; this.pintar(); this.rej.focus({ preventScroll: true });
    }
    this.actualizar();
  }

  siguienteProblema() {
    const V = this.validacion; if (!V) return;
    if (!V.orden.length) { this.ev.avisar('Sin problemas'); return; }
    const act = this.sel.r * 10000 + this.sel.c + 1;
    const [r, c] = V.orden.find(([rr, cc]) => rr * 10000 + cc + 1 > act) || V.orden[0];
    if (c < 0) this.ponerSel(r, 0, r, this.doc.ncol - 1); else this.ponerSel(r, c);
    this.verCelda(r, Math.max(c, 0)); this.pintar(); this.actualizar();
    this.ev.avisar(`Fila ${r + 1}: ` + (c < 0 ? V.filas.get(r) : V.celdas.get(Doc.claveCelda(r, c))));
  }

  /** Atajos que valen con el foco en cualquier parte de la hoja (los llama la página). */
  tecla(e) {
    if (!this.doc) return false;
    const ctrl = e.ctrlKey || e.metaKey, kl = e.key.toLowerCase();
    if (ctrl && kl === 's') { e.preventDefault(); this.confirmarEdicion(false); this.confirmarBarra(); this.sincronizarTexto(); if (e.shiftKey) this.dialogoGuardarComo(); else this.ev.guardar(this.doc); return true; }
    if (ctrl && (kl === 'f' || kl === 'h')) { e.preventDefault(); this.abrirBuscar(kl === 'h'); return true; }
    if (e.key === 'F3') { e.preventDefault(); if (this.pBuscar.hidden) this.abrirBuscar(false); else this.buscarSig(e.shiftKey ? -1 : 1); return true; }
    if (e.key === 'F8') { e.preventDefault(); this.siguienteProblema(); return true; }
    return false;
  }

  // ---------- eventos ----------
  conectar() {
    const R0 = this.raiz, q = (s) => R0.querySelector(s);
    R0.querySelector('.hoja-barra').addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a; if (!a || !this.doc) return;
      if (a === 'guardar') { this.confirmarEdicion(false); this.confirmarBarra(); this.sincronizarTexto(); this.ev.guardar(this.doc); }
      else if (a === 'guardarComo') this.dialogoGuardarComo();
      else if (a === 'deshacer') this.deshacer();
      else if (a === 'rehacer') this.rehacer();
      else if (a === 'menu') { const r = e.target.getBoundingClientRect(); this.mostrarMenu(r.left, r.bottom + 2); }
      else if (a === 'buscar') { if (this.pBuscar.hidden) this.abrirBuscar(false); else this.cerrarBuscar(); }
      else if (a === 'codigos') this.alternarCodigos();
      else if (a === 'renumerar') this.dialogoRenumerar();
      else if (a === 'formato') this.dialogoFormato();
      else if (a === 'texto') this.ponerTexto(!this.modoTexto);
      else if (a === 'ampliar') { R0.classList.toggle('alta'); this.programarPintado(); }
      else if (a === 'cerrar') { this.confirmarEdicion(false); this.confirmarBarra(); this.sincronizarTexto(); this.ev.cerrar(); }
    });
    q('[data-a="civil"]').addEventListener('change', (e) => { this.civil = e.target.checked; this.despues(false, false); });
    R0.addEventListener('keydown', (e) => { if (this.tecla(e)) e.stopPropagation(); });

    // ratón en la rejilla
    this.tb.addEventListener('mousedown', (e) => {
      this.confirmarEdicion(false); this.confirmarBarra();
      const th = e.target.closest('th.rh'), td = e.target.closest('td[data-c]');
      if (e.button === 2) { if (td) { const r = +td.dataset.r, c = +td.dataset.c, R = this.rng(); if (!(r >= R.r1 && r <= R.r2 && c >= R.c1 && c <= R.c2)) { this.ponerSel(r, c); this.pintar(); this.actualizar(); } } return; }
      if (th) { const r = +th.dataset.r; if (e.shiftKey) { this.sel.r2 = r; this.sel.c = 0; this.sel.c2 = this.doc.ncol - 1; } else this.ponerSel(r, 0, r, this.doc.ncol - 1); this.arrastre = 'fila'; }
      else if (td) { const r = +td.dataset.r, c = +td.dataset.c; if (e.shiftKey) { this.sel.r2 = r; this.sel.c2 = c; } else this.ponerSel(r, c); this.arrastre = 'celda'; }
      else return;
      e.preventDefault(); this.rej.focus({ preventScroll: true }); this.pintar(); this.actualizar();
    });
    this.tb.addEventListener('dblclick', (e) => { if (e.target.closest('td[data-c]')) this.empezarEdicion(null, 'editar'); });
    this.hrow.addEventListener('mousedown', (e) => {
      this.confirmarEdicion(false); this.confirmarBarra();
      const rz = e.target.closest('.rz');
      if (rz) { e.preventDefault(); e.stopPropagation(); const c = +rz.dataset.c; this.arrastre = 'ancho'; this.rsz = { c, x: e.clientX, w: this.doc.anchos[c] }; return; }
      const th = e.target.closest('th'); if (!th) return; e.preventDefault();
      const ult = this.doc.filas.length - 1;
      if (th.classList.contains('esquina')) this.ponerSel(0, 0, ult, this.doc.ncol - 1);
      else { const c = +th.dataset.c; if (e.shiftKey) { this.sel.c2 = c; this.sel.r = 0; this.sel.r2 = ult; } else { this.ponerSel(0, c, ult, c); this.clicCab = c; } this.arrastre = 'col'; }
      this.rej.focus({ preventScroll: true }); this.pintar(); this.actualizar();
    });
    // un clic (sin arrastrar a otras columnas) en la cabecera abre el menú del papel de la columna
    this.hrow.addEventListener('click', (e) => {
      const c = this.clicCab; this.clicCab = null;
      const th = e.target.closest('th[data-c]');
      if (c == null || !th || e.target.closest('.rz') || +th.dataset.c !== c || this.sel.c !== this.sel.c2) return;
      this.menuPapel(c, th);
    });
    this.hrow.addEventListener('dblclick', (e) => { const rz = e.target.closest('.rz'); if (!rz) return; const c = +rz.dataset.c; this.doc.anchos[c] = this.anchosAuto()[c] || 90; this.pintarCabecera(); this.pintar(); });
    this.tirador.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); this.confirmarEdicion(false); this.confirmarBarra(); this.arrastre = 'serie'; this.objetivo = this.rng().r2; });
    this.tirador.addEventListener('dblclick', (e) => {
      e.preventDefault(); e.stopPropagation(); this.arrastre = null; this.previa.style.display = 'none';
      const fin = this.finAutomatico(); if (fin <= this.rng().r2) { this.ev.avisar('No hay datos debajo hasta donde rellenar'); return; }
      this.rellenarHasta(fin);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.arrastre) return;
      if (this.arrastre === 'ancho') {
        this.doc.anchos[this.rsz.c] = Math.max(30, this.rsz.w + e.clientX - this.rsz.x);
        this.cg.children[this.rsz.c + 1].style.width = this.doc.anchos[this.rsz.c] + 'px';
        this.tabla.style.width = (this.RHW + this.doc.anchos.reduce((a, b) => a + b, 0)) + 'px'; return;
      }
      const el = document.elementFromPoint(e.clientX, e.clientY); if (!el?.closest || !this.raiz.contains(el)) return;
      if (this.arrastre === 'serie') { const td = el.closest('td[data-c], th.rh'); if (td) { const t = Math.max(+td.dataset.r, this.rng().r2); if (t !== this.objetivo) { this.objetivo = t; this.previaRelleno(); } } return; }
      if (this.arrastre === 'col') { const th = el.closest('thead th[data-c]'); if (th && +th.dataset.c !== this.sel.c2) { this.sel.c2 = +th.dataset.c; this.pintar(); this.actualizar(); } return; }
      const td = el.closest('td[data-c], th.rh'); if (!td) return;
      const r = +td.dataset.r;
      if (this.arrastre === 'fila') { if (this.sel.r2 !== r) { this.sel.r2 = r; this.pintar(); this.actualizar(); } }
      else if (td.dataset.c !== undefined) { const c = +td.dataset.c; if (this.sel.r2 !== r || this.sel.c2 !== c) { this.sel.r2 = r; this.sel.c2 = c; this.pintar(); this.actualizar(); } }
    });
    document.addEventListener('mouseup', () => {
      if (this.arrastre === 'ancho') { this.pintarCabecera(); this.pintar(); }
      if (this.arrastre === 'serie') { this.previa.style.display = 'none'; const t = this.objetivo; this.arrastre = null; if (t > this.rng().r2) this.rellenarHasta(t); return; }
      this.arrastre = null;
    });
    this.rej.addEventListener('scroll', () => this.programarPintado());
    this.rej.addEventListener('contextmenu', (e) => { if (!this.doc) return; e.preventDefault(); this.mostrarMenu(e.clientX, e.clientY); });
    document.addEventListener('mousedown', (e) => { if (!e.target.closest('.hoja-menu') && !e.target.closest('[data-a="menu"]')) this.menu.hidden = true; }, true);
    new ResizeObserver(() => this.programarPintado()).observe(this.rej);

    // teclado
    this.editor.addEventListener('keydown', (e) => {
      const k = e.key;
      if (k === 'Enter') { e.preventDefault(); if (e.ctrlKey || e.metaKey) { const v = this.editor.value; this.editando = null; this.editor.style.display = 'none'; this.rellenarSel(v); this.rej.focus({ preventScroll: true }); } else { this.confirmarEdicion(); this.mover(e.shiftKey ? -1 : 1, 0); } }
      else if (k === 'Tab') { e.preventDefault(); this.confirmarEdicion(); this.mover(0, e.shiftKey ? -1 : 1); }
      else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); this.cancelarEdicion(); }
      else if (this.editando?.modo === 'entrar' && k.startsWith('Arrow')) { e.preventDefault(); this.confirmarEdicion(); this.mover(k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0, k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0); }
    });
    this.editor.addEventListener('blur', () => { if (this.editando) this.confirmarEdicion(false); });
    this.entrada.addEventListener('input', () => { this.barraSucia = true; });
    this.entrada.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (e.ctrlKey || e.metaKey) { this.barraSucia = false; this.rellenarSel(this.entrada.value); } else { this.confirmarBarra(); this.mover(1, 0); } this.rej.focus({ preventScroll: true }); }
      else if (e.key === 'Tab') { e.preventDefault(); this.confirmarBarra(); this.mover(0, e.shiftKey ? -1 : 1); this.rej.focus({ preventScroll: true }); }
      else if (e.key === 'Escape') { e.stopPropagation(); this.barraSucia = false; this.actualizar(); this.rej.focus({ preventScroll: true }); }
    });
    this.entrada.addEventListener('blur', () => this.confirmarBarra());
    this.rej.addEventListener('keydown', (e) => {
      if (!this.doc || this.modoTexto || e.target !== this.rej) return; // las teclas del editor de celda no son de la rejilla
      const ctrl = e.ctrlKey || e.metaKey, k = e.key, kl = k.toLowerCase();
      if (ctrl) {
        if (kl === 'z') { e.preventDefault(); e.shiftKey ? this.rehacer() : this.deshacer(); return; }
        if (kl === 'y') { e.preventDefault(); this.rehacer(); return; }
        if (kl === 'a') { e.preventDefault(); this.ponerSel(0, 0, this.doc.filas.length - 1, this.doc.ncol - 1); this.pintar(); this.actualizar(); return; }
        if (kl === 'd') { e.preventDefault(); this.rellenarAbajo(); return; }
        if (kl === 'c' || kl === 'x' || kl === 'v') return; // eventos copy/cut/paste
      }
      const pag = Math.max(1, Math.floor(this.rej.clientHeight / this.RH) - 2);
      switch (k) {
        case 'ArrowUp': e.preventDefault(); this.mover(-1, 0, e.shiftKey, ctrl); return;
        case 'ArrowDown': e.preventDefault(); this.mover(1, 0, e.shiftKey, ctrl); return;
        case 'ArrowLeft': e.preventDefault(); this.mover(0, -1, e.shiftKey, ctrl); return;
        case 'ArrowRight': e.preventDefault(); this.mover(0, 1, e.shiftKey, ctrl); return;
        case 'Tab': e.preventDefault(); this.mover(0, e.shiftKey ? -1 : 1); return;
        case 'Enter': e.preventDefault(); this.mover(e.shiftKey ? -1 : 1, 0); return;
        case 'PageDown': e.preventDefault(); this.mover(pag, 0, e.shiftKey); return;
        case 'PageUp': e.preventDefault(); this.mover(-pag, 0, e.shiftKey); return;
        case 'Home': e.preventDefault(); if (ctrl) this.mover(-1, -1, e.shiftKey, true); else this.mover(0, -1, e.shiftKey, true); return;
        case 'End': e.preventDefault(); if (ctrl) this.mover(1, 1, e.shiftKey, true); else this.mover(0, 1, e.shiftKey, true); return;
        case 'F2': e.preventDefault(); this.empezarEdicion(null, 'editar'); return;
        case 'Delete': e.preventDefault(); this.borrarSel(); return;
        case 'Backspace': e.preventDefault(); this.empezarEdicion('', 'entrar'); return;
        case 'Escape': if (!this.pBuscar.hidden) { e.stopPropagation(); this.cerrarBuscar(); } return;
      }
      if (k.length === 1 && !ctrl && !e.altKey) { e.preventDefault(); this.empezarEdicion(k, 'entrar'); }
    });
    const enRejilla = () => this.doc && !this.modoTexto && document.activeElement === this.rej;
    document.addEventListener('copy', (e) => { if (!enRejilla()) return; e.clipboardData.setData('text/plain', this.selTSV()); e.preventDefault(); });
    document.addEventListener('cut', (e) => { if (!enRejilla()) return; e.clipboardData.setData('text/plain', this.selTSV()); e.preventDefault(); this.borrarSel(); });
    document.addEventListener('paste', (e) => { if (!enRejilla()) return; e.preventDefault(); this.pegarTexto(e.clipboardData.getData('text/plain')); });

    // buscar
    const hb = (s) => q('.hb-' + s);
    hb('q').addEventListener('input', () => { this.programarPintado(); this.contar(); });
    ['may', 'ent', 'rx', 'col'].forEach((s) => hb(s).addEventListener('change', () => { this.pintar(); this.contar(); }));
    hb('sel').addEventListener('change', (e) => {
      if (e.target.checked) { this.buscarRango = this.rng(); const R = this.buscarRango; hb('selinfo').textContent = `(${Doc.letraCol(R.c1)}${R.r1 + 1}:${Doc.letraCol(R.c2)}${R.r2 + 1})`; }
      else { this.buscarRango = null; hb('selinfo').textContent = ''; }
      this.pintar(); this.contar();
    });
    hb('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.buscarSig(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.stopPropagation(); this.cerrarBuscar(); } });
    hb('r').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.reemplazarUno(); } else if (e.key === 'Escape') { e.stopPropagation(); this.cerrarBuscar(); } });
    hb('sig').onclick = () => this.buscarSig(1); hb('ant').onclick = () => this.buscarSig(-1);
    hb('rep').onclick = () => this.reemplazarUno(); hb('todo').onclick = () => this.reemplazarTodo(); hb('cerrar').onclick = () => this.cerrarBuscar();

    // códigos
    const lista = q('.hc-lista');
    lista.addEventListener('keydown', (e) => {
      if (e.target.tagName !== 'INPUT') return;
      if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
      else if (e.key === 'Escape') { e.stopPropagation(); e.target.value = e.target.dataset.viejo; e.target.blur(); }
    });
    lista.addEventListener('focusout', (e) => {
      const inp = e.target; if (inp.tagName !== 'INPUT') return;
      const viejo = inp.dataset.viejo, nv = inp.value, c = +q('.hc-col').value, d = this.doc;
      if (nv === viejo) return;
      const ch = [];
      d.filas.forEach((f, r) => { if (r >= (d.cabecera ? 1 : 0) && !Doc.filaVacia(f) && (f[c] ?? '') === viejo) ch.push(Doc.cambio(d, r, c, nv)); });
      setTimeout(() => { const n = this.aplicar(ch, `Código «${viejo || '(vacío)'}» → «${nv || '(vacío)'}»`); if (n) this.ev.avisar(`${miles(n)} fila${n > 1 ? 's' : ''}: «${viejo || '(vacío)'}» → «${nv || '(vacío)'}»`); this.refrescarCodigos(); }, 0);
    });
    lista.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-v]'); if (!b) return;
      const c = +q('.hc-col').value;
      if (this.pBuscar.hidden) this.llenarColumnas(hb('col'), true, c);
      this.pBuscar.hidden = false;
      hb('q').value = b.dataset.v; hb('ent').checked = true; hb('rx').checked = false; hb('may').checked = true; hb('sel').checked = false; this.buscarRango = null; hb('selinfo').textContent = '';
      hb('col').value = String(c); this.ponerSel(0, c); this.buscarSig(1); this.contar();
    });
    q('.hc-col').onchange = () => this.refrescarCodigos(); q('.hc-orden').onchange = () => this.refrescarCodigos(); q('.hc-cerrar').onclick = () => this.alternarCodigos(false);
    this.areaTexto.addEventListener('input', () => { if (!this.doc.sucio) { this.doc.sucio = true; this.actualizar(); } });
  }
}
