// Anotaciones de campo: crear (en la posición del GPS o tocando el dibujo), editar con código, nota y fotos, mostrarlas
// como archivo «Anotaciones de campo», exportarlas (ZIP con CSV, DXF, KMZ y fotos) y borrarlas.
import { escribirNotas } from '../campo/exportar.js';
import { archivosDeNotas, fechaNota, Notas, nombreNota } from '../campo/notas.js';
import * as CRS from '../nucleo/crs.js';
import { fmt } from '../nucleo/texto.js';
import { $, avisar, confirmar, dialogo, esc, fmtTam, guardarArchivo } from '../ui/comun.js';
import { esAppInstalada, esIos } from '../ui/plataforma.js';
import { E, clave, deClave } from './estado.js';
import { cotaBajo, visor } from './vista.js';
import { añadirArchivo, dibujarArchivo, quitarArchivo } from './archivos.js';
import { pintarPanel } from './panel.js';
import { cerrarFicha, refrescarTabla } from './seleccion.js';
import { encenderGps, gps, gpsVista } from './gps.js';

export const notasUi = {
  apuntando: false,  // esperando que se toque el sitio de una anotación nueva
  urlsFicha: [],     // URL de las fotos que enseña la ficha (se liberan al cambiar de ficha)
};

/** Vuelve a leer las notas guardadas y las muestra como archivo(s) «Anotaciones de campo». */
export async function refrescarNotas() {
  const lista = await Notas.listar();
  E.notas = lista;
  const nuevos = archivosDeNotas(lista), viejos = E.archivos.filter((x) => x.campo);
  for (const a of nuevos) {
    const v = viejos.find((x) => x.a.nombre === a.nombre);
    if (v) {
      const antes = v.a.capas[0];
      v.a.capas.forEach((_, i) => visor.quitarCapa(clave(v.id, i)));
      if (antes) { a.capas[0].visible = antes.visible; a.capas[0].color = antes.color; }
      v.a = a; dibujarArchivo(v);
    } else añadirArchivo(a, false).campo = true;
  }
  for (const v of viejos) if (!nuevos.some((a) => a.nombre === v.a.nombre)) await quitarArchivo(v.id);
  pintarPanel(); visor.pintar();
  if (E.sel && deClave(E.sel)?.ent.campo) refrescarTabla(deClave(E.sel).ent);
}

const nombreArchivoNotas = () => 'anotaciones_' + new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '_');
function textoPosicion(n) {
  const geo = isFinite(n.lon) ? `${fmt(n.lat, 7)}°, ${fmt(n.lon, 7)}°` : '';
  const xy = isFinite(n.x) && n.crs?.fam !== 'geo' ? `E ${fmt(n.x, 2)} · N ${fmt(n.y, 2)}${isFinite(n.z) ? ` · Z ${fmt(n.z, 2)}` : ''}` : '';
  return [n.origen === 'gps' ? `GPS ± ${fmt(n.precision, 1)} m` : 'Tocando el dibujo', xy, geo].filter(Boolean).join(' · ');
}

async function editarNota(n) {
  const nueva = !n.id, fotos = [...(n.fotos || [])], urls = [];
  const codigos = [...new Set(E.notas.map((x) => x.codigo).filter(Boolean))];
  const d = dialogo(`<h2>${nueva ? 'Nueva anotación' : 'Anotación ' + esc(nombreNota(n))}</h2>
    <p class="nota">${esc(textoPosicion(n))}${!nueva ? ' · ' + esc(fechaNota(n)) : ''}</p>
    <div class="rejilla">
      <label>Código <input id="noCod" list="noCods" autocomplete="off" value="${esc(n.codigo || '')}"><datalist id="noCods">${codigos.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
      <label>Nota <textarea id="noTxt" rows="3">${esc(n.texto || '')}</textarea></label>
    </div>
    <div class="nota-fotos" id="noFotos"></div>
    <div class="botones" style="justify-content:flex-start"><label class="boton mini" tabindex="0">📷 Hacer foto<input id="noCam" type="file" accept="image/*" capture="environment" class="oculto"></label><label class="boton mini" tabindex="0">Añadir imagen…<input id="noGal" type="file" accept="image/*" multiple class="oculto"></label></div>
    <p class="nota error" id="noErr"></p>
    <div class="botones">${nueva ? '' : '<button id="noBorrar" class="peligro izq">Borrar</button>'}<button data-cerrar>Cancelar</button><button class="principal" id="noOk">Guardar</button></div>`);
  const s = (q) => d.querySelector(q);
  const pintarFotos = () => {
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    s('#noFotos').innerHTML = fotos.map((f, k) => { const u = URL.createObjectURL(f.datos); urls.push(u); return `<figure><img src="${u}" alt="Foto ${k + 1}" data-k="${k}"><button class="mini" data-quitar="${k}" title="Quitar la foto">✕</button></figure>`; }).join('');
  };
  pintarFotos();
  d.addEventListener('close', () => urls.forEach((u) => URL.revokeObjectURL(u)));
  const añadir = (e) => { for (const f of e.target.files) fotos.push({ nombre: f.name, tipo: f.type, datos: f }); e.target.value = ''; pintarFotos(); };
  s('#noCam').onchange = añadir; s('#noGal').onchange = añadir;
  s('#noFotos').onclick = (e) => {
    const q = e.target.closest('[data-quitar]'); if (q) { fotos.splice(+q.dataset.quitar, 1); pintarFotos(); return; }
    const im = e.target.closest('img'); if (im) verFoto(im.src);
  };
  s('#noOk').onclick = async () => {
    try {
      const g = await Notas.guardar({ ...n, codigo: s('#noCod').value.trim(), texto: s('#noTxt').value.trim(), fotos });
      d.close();
      await refrescarNotas();
      avisar(`Anotación ${nombreNota(g)} guardada${fotos.length ? ` con ${fotos.length} foto(s)` : ''}.` + (Notas.persistente ? '' : ' Este navegador no deja guardarla: se perderá al cerrar la página, así que expórtala antes.'), Notas.persistente ? '' : 'error', 7000);
    } catch (e) { s('#noErr').textContent = 'No se pudo guardar: ' + (e.message || e) + (/quota/i.test(String(e)) ? ' (sin espacio: exporta y borra anotaciones antiguas)' : ''); }
  };
  if (!nueva) s('#noBorrar').onclick = async () => {
    if (!await confirmar(`¿Borrar la anotación ${nombreNota(n)}${fotos.length ? ' y sus fotos' : ''}?`, 'Borrar')) return;
    await Notas.borrar(n.id); d.close(); cerrarFicha(); await refrescarNotas();
  };
  setTimeout(() => s('#noCod').focus(), 50);
}
function verFoto(url) { dialogo(`<img src="${url}" alt="Foto"><div class="botones"><button data-cerrar class="principal">Cerrar</button></div>`, 'foto'); }

/** Nota nueva en un punto de la vista (absoluto). */
function notaEn(x, y, z, extra) {
  const g = CRS.esConocido(E.vista) ? CRS.aGeo(E.vista) : null, ll = g ? g(x, y) : [NaN, NaN];
  return { fecha: new Date().toISOString(), origen: 'dibujo', x, y, z, crs: E.vista, lon: E.vista.fam === 'geo' ? x : ll[0], lat: E.vista.fam === 'geo' ? y : ll[1], ...extra };
}
async function notaGps() {
  if (!gps.activo && !await encenderGps()) return;
  if (!gps.pos) {
    avisar('Esperando la posición del GPS…', '', 4000);
    const t0 = Date.now();
    while (!gps.pos && gps.activo && Date.now() - t0 < 30000) await new Promise((ok) => setTimeout(ok, 250));
    if (!gps.pos) { avisar('El GPS no ha dado la posición. Sal a cielo abierto y vuelve a probar, o toca el sitio en el dibujo.', 'error', 9000); return; }
  }
  const p = gps.pos, g = gpsVista();
  editarNota({ fecha: new Date().toISOString(), origen: 'gps', lon: p.lon, lat: p.lat, alt: p.alt, precision: p.precision, rumbo: gps.rumbo, x: g?.x, y: g?.y, z: g?.z, crs: E.vista });
}
function notaTocando() {
  if (!E.archivos.length && !gps.pos) { avisar('Abre un dibujo o enciende el GPS para poder tocar un sitio.', 'error'); return; }
  notasUi.apuntando = true; $('#lienzo').classList.add('apuntando');
  avisar('Toca en el dibujo el sitio de la anotación (Esc para cancelar).', '', 6000);
}
export function cancelarNota() {
  notasUi.apuntando = false; $('#lienzo').classList.remove('apuntando');
}
/** El toque que sitúa una anotación nueva. */
export function clicNota(px, py) {
  cancelarNota();
  const o = visor.origen, h = visor.rayoTin(px, py, 300000);
  let rel;
  if (h) rel = h.rel; else if (!visor.es3d) rel = [...visor.pantallaAPlanta(px, py), NaN];
  else { avisar('En 3D hay que tocar sobre una superficie: pasa a planta para anotar en cualquier sitio.', 'error'); return; }
  const x = rel[0] + o[0], y = rel[1] + o[1];
  const zm = cotaBajo(x, y), z = isFinite(zm) ? zm : isFinite(rel[2]) ? rel[2] + o[2] : NaN;
  editarNota(notaEn(x, y, z));
}
async function exportarNotas() {
  const lista = await Notas.listar();
  if (!lista.length) { avisar('No hay anotaciones que exportar.'); return; }
  try {
    const crs = CRS.esConocido(E.vista) ? E.vista : { fam: 'local' };
    const r = await escribirNotas(lista, crs, CRS.deGeo(crs));
    const nombre = await guardarArchivo(r.bytes, nombreArchivoNotas() + '.zip', 'application/zip', 'ZIP', 'zip');
    if (nombre) avisar(`Exportado: ${nombre} (${r.n} anotaciones, ${r.fotos} fotos, ${fmtTam(r.bytes.length)}; coordenadas en ${CRS.etiqueta(crs)}).` + (r.avisos.length ? ' ' + r.avisos.join(' ') : ''), '', 9000);
    window.__htmlcad.ultimaExportacion = { nombre, n: r.n, fotos: r.fotos, bytes: r.bytes.length };
  } catch (e) { console.error(e); avisar('No se pudo exportar: ' + (e.message || e), 'error', 9000); }
}
async function menuNotas() {
  const n = (await Notas.listar()).length;
  const d = dialogo(`<h2>Anotaciones de campo</h2>
    <p class="nota">${n ? `${n} anotación(es) guardadas en este navegador.` : 'Puntos con código, nota y fotos. Se guardan en este navegador hasta que las borres.'}${Notas.persistente ? '' : ' <b>Este navegador no deja guardarlas: exporta antes de cerrar.</b>'}${esIos && !esAppInstalada() ? ' <b>Safari puede borrarlas tras unos días sin abrir HTMLCAD: expórtalas, o usa HTMLCAD desde la pantalla de inicio (las notas de Safari no pasan a esa app).</b>' : ''}</p>
    <div class="menu-notas">
      <button id="naGps">◎ Nueva en mi posición (GPS)</button>
      <button id="naToque">✚ Nueva tocando el dibujo</button>
      <button id="naExp" ${n ? '' : 'disabled'}>⇩ Exportar todas (ZIP con CSV, DXF, KMZ y fotos)</button>
      <button id="naBorrar" class="peligro" ${n ? '' : 'disabled'}>Borrar todas…</button>
    </div>
    <div class="botones"><button data-cerrar>Cerrar</button></div>`);
  const s = (q) => d.querySelector(q);
  s('#naGps').onclick = () => { d.close(); notaGps(); };
  s('#naToque').onclick = () => { d.close(); notaTocando(); };
  s('#naExp').onclick = () => { d.close(); exportarNotas(); };
  s('#naBorrar').onclick = async () => {
    d.close();
    if (!await confirmar(`¿Borrar las ${n} anotaciones y sus fotos de este navegador? No se puede deshacer (exporta antes si las quieres).`, 'Borrar todas')) return;
    await Notas.borrarTodas(); cerrarFicha(); await refrescarNotas();
  };
}
/** En la ficha de una anotación: sus fotos y el botón para editarla. */
export function fichaNota(ent, i) {
  const n = E.notas.find((x) => x.id === ent.a.ids?.[i]); if (!n) return;
  notasUi.urlsFicha.forEach((u) => URL.revokeObjectURL(u)); notasUi.urlsFicha = [];
  const div = document.createElement('div');
  div.innerHTML = `<div class="nota-fotos">${(n.fotos || []).map((f, k) => { const u = URL.createObjectURL(f.datos); notasUi.urlsFicha.push(u); return `<figure><img src="${u}" alt="Foto ${k + 1}"></figure>`; }).join('')}</div><div class="botones"><button class="mini" data-nota="editar">Editar…</button></div>`;
  div.onclick = (e) => { const im = e.target.closest('img'); if (im) verFoto(im.src); if (e.target.closest('[data-nota="editar"]')) editarNota(n); };
  $('#ficha .ficha-cuerpo').appendChild(div);
}

export function iniciarNotas() {
  $('#bNotas').onclick = menuNotas;
}
