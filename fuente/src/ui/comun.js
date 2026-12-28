// Piezas de interfaz compartidas: atajos del DOM, avisos, guardado de archivos, selector de sistema.
import { NAC, etiqueta } from '../nucleo/crs.js';
import { esIos } from './plataforma.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtTam = (b) => (b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB');
export const miles = (n) => Number(n).toLocaleString('es-ES');

export function guardarPref(k, v) { try { localStorage.setItem('htmlcad.' + k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } }
export function leerPref(k, def) { try { const v = JSON.parse(localStorage.getItem('htmlcad.' + k) || 'null'); return v ?? def; } catch { return def; } }

/** Asa para cambiar la altura de un panel acoplado abajo arrastrándola (ratón o dedo). alSoltar: tras el arrastre. */
export function asaDeAltura(raiz, asa, alSoltar) {
  let ini = null;
  asa.addEventListener('pointerdown', (e) => { ini = { y: e.clientY, h: raiz.offsetHeight }; asa.setPointerCapture(e.pointerId); e.preventDefault(); });
  asa.addEventListener('pointermove', (e) => {
    if (!ini) return;
    const max = Math.max(80, (raiz.parentElement?.clientHeight || innerHeight) - 60);
    raiz.style.height = Math.round(Math.min(max, Math.max(70, ini.h + ini.y - e.clientY))) + 'px';
  });
  const soltar = () => { if (ini) { ini = null; alSoltar?.(); } };
  asa.addEventListener('pointerup', soltar); asa.addEventListener('pointercancel', soltar);
}

let tempAviso = 0;
/** Aviso breve en la esquina. tipo: '' | 'error' */
export function avisar(texto, tipo = '', ms = 5000) {
  const t = $('#aviso');
  t.textContent = texto; t.className = 'visible ' + tipo;
  clearTimeout(tempAviso);
  tempAviso = setTimeout(() => { t.className = ''; }, ms);
}

/** Abre un <dialog> modal con el HTML dado; devuelve el elemento. Se cierra con Esc o con [data-cerrar]. */
export function dialogo(html, clase = '') {
  const d = document.createElement('dialog');
  d.className = clase;
  d.innerHTML = html;
  document.body.appendChild(d);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target.closest('[data-cerrar]')) d.close(); });
  d.showModal();
  return d;
}

/** Pregunta de sí o no en un cuadro. Devuelve una promesa con true o false. */
export function confirmar(texto, ok = 'Aceptar') {
  return new Promise((resolver) => {
    const d = dialogo(`<p>${esc(texto)}</p><div class="botones"><button data-cerrar>Cancelar</button><button class="principal" id="cfOk">${esc(ok)}</button></div>`);
    let r = false;
    d.querySelector('#cfOk').onclick = () => { r = true; d.close(); };
    d.addEventListener('close', () => resolver(r));
  });
}

function descargar(blob, nombre) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

/**
 * iPhone y iPad: menú de compartir (con «Guardar en Archivos»). Solo se abre con un toque reciente, y preparar el archivo
 * puede tardar: por eso se pide aquí. Devuelve el nombre, o null si se cancela.
 */
function compartirArchivo(archivo) {
  return new Promise((resolver) => {
    const d = dialogo(`<h2>Archivo preparado</h2><p><b>${esc(archivo.name)}</b> (${fmtTam(archivo.size)})</p>
      <p class="nota">Para dejarlo en el dispositivo, pulsa «Guardar o enviar» y elige «Guardar en Archivos».</p><p class="nota error" id="coErr"></p>
      <div class="botones"><button data-cerrar>Cancelar</button><button id="coDesc">Descargar</button><button class="principal" id="coOk">Guardar o enviar…</button></div>`);
    let nombre = null;
    const fin = () => { nombre = archivo.name; d.close(); };
    d.querySelector('#coDesc').onclick = () => { descargar(archivo, archivo.name); fin(); };
    d.querySelector('#coOk').onclick = async () => {
      try { await navigator.share({ files: [archivo] }); fin(); } catch (e) {
        if (e.name !== 'AbortError') { console.warn(e); d.querySelector('#coErr').textContent = 'No se ha podido abrir el menú de compartir: usa «Descargar».'; }
      }
    };
    d.addEventListener('close', () => resolver(nombre));
  });
}

/**
 * Guarda bytes como archivo: cuadro «Guardar como» si el navegador lo tiene; en iPhone y iPad, el menú de compartir;
 * si no, descarga.
 * otros: más tipos que ofrecer en el cuadro, [{ descripcion, mime, ext }], detrás del principal.
 */
export async function guardarArchivo(bytes, nombre, mime, descripcion, ext, otros = []) {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime });
  if (window.showSaveFilePicker) {
    try {
      const h = await window.showSaveFilePicker({ suggestedName: nombre, types: [{ description: descripcion, accept: { [mime]: ['.' + ext] } }, ...otros.map((t) => ({ description: t.descripcion, accept: { [t.mime]: ['.' + t.ext] } }))] });
      const w = await h.createWritable(); await w.write(blob); await w.close();
      return h.name;
    } catch (e) { if (e.name === 'AbortError') return null; console.warn(e); }
  }
  if (esIos) {
    const archivo = new File([blob], nombre, { type: mime });
    if (navigator.canShare?.({ files: [archivo] })) return compartirArchivo(archivo);
  }
  descargar(blob, nombre);
  return nombre;
}

// ---------- selector de sistema de coordenadas ----------
const nacOpciones = () => {
  const g = {};
  NAC.forEach((r) => { (g[r[1]] = g[r[1]] || []).push(r); });
  return Object.entries(g).map(([p, rs]) => `<optgroup label="${esc(p)}">${rs.map((r) => `<option value="${r[0]}">${esc(r[2])} · EPSG:${r[0]}</option>`).join('')}</optgroup>`).join('');
};
/** HTML del selector. p: prefijo de los id. conLocal: incluir «Sin sistema». */
export function selectorCrs(p, conLocal = true) {
  return `<div class="crs" id="${p}">
    <select data-k="fam">
      ${conLocal ? '<option value="local">Sin sistema (coordenadas tal cual)</option>' : ''}
      <option value="etrs">ETRS89 · UTM (España)</option>
      <option value="utm">WGS84 / SIRGAS · UTM</option>
      <option value="geo">Geográficas (longitud, latitud)</option>
      <option value="nac">Proyección nacional</option>
    </select>
    <select data-k="zona" hidden></select>
    <select data-k="hem" hidden><option value="N">Norte</option><option value="S">Sur</option></select>
    <select data-k="nac" hidden>${nacOpciones()}</select>
  </div>`;
}
export function conectarCrs(raiz, valor) {
  const s = (k) => raiz.querySelector(`[data-k="${k}"]`);
  const distribuir = () => {
    const fam = s('fam').value, z = s('zona'), quiero = fam === 'etrs' ? [28, 29, 30, 31] : fam === 'utm' ? Array.from({ length: 60 }, (_, i) => i + 1) : [];
    if (z.dataset.fam !== fam) { const cur = +z.value || 30; z.innerHTML = quiero.map((n) => `<option value="${n}">Huso ${n}</option>`).join(''); z.dataset.fam = fam; z.value = String(quiero.includes(cur) ? cur : 30); }
    z.hidden = !quiero.length; s('hem').hidden = fam !== 'utm'; s('nac').hidden = fam !== 'nac';
  };
  s('fam').addEventListener('change', distribuir);
  if (valor) {
    if (s('fam').querySelector(`option[value="${valor.fam}"]`)) s('fam').value = valor.fam;
    distribuir();
    if (valor.zona) s('zona').value = String(valor.zona);
    s('hem').value = valor.sur ? 'S' : 'N';
    if (valor.epsg) s('nac').value = String(valor.epsg);
  }
  distribuir();
  return () => {
    const fam = s('fam').value;
    if (fam === 'etrs') return { fam, zona: +s('zona').value };
    if (fam === 'utm') return { fam, zona: +s('zona').value, sur: s('hem').value === 'S' };
    if (fam === 'nac') return { fam, epsg: +s('nac').value };
    return { fam };
  };
}

/** Pide un sistema en un cuadro. Devuelve una promesa con el sistema o null. */
export function pedirCrs(titulo, texto, valor, conLocal = true) {
  return new Promise((ok) => {
    const d = dialogo(`<h2>${esc(titulo)}</h2><p class="nota">${texto}</p>${selectorCrs('dc', conLocal)}
      <div class="botones"><button data-cerrar>Cancelar</button><button class="principal" id="dcOk">Aceptar</button></div>`);
    const leer = conectarCrs(d.querySelector('#dc'), valor);
    let r = null;
    d.querySelector('#dcOk').onclick = () => { r = leer(); d.close(); };
    d.addEventListener('close', () => ok(r));
  });
}
export { etiqueta };
