// Panel lateral: lista de archivos y capas (visibilidad, color, sistema, avisos, edición, curvas), su plegado y la
// pantalla completa. En pantallas pequeñas el panel empieza oculto y se abre por encima del dibujo.
import * as CRS from '../nucleo/crs.js';
import { recuento } from '../nucleo/modelo.js';
import { $, avisar, dialogo, esc, guardarPref, leerPref, miles, pedirCrs } from '../ui/comun.js';
import { E, clave, deClave, estado, sinGuardar } from './estado.js';
import { visor } from './vista.js';
import { quitarArchivo, reconstruir, revisarVista } from './archivos.js';
import { elegirArchivo, elegirCapa, pintarEditar } from './seleccion.js';
import { cambiarHojaA } from './edicion.js';
import { cambiarSistemaDibujo } from './dibujo.js';
import { pedirCurvas } from './curvas.js';

export const pantallaEstrecha = matchMedia('(max-width: 820px), (max-height: 520px)');
export const panelVisible = () => !document.body.classList.contains('sin-panel');
export function mostrarPanel(v) {
  document.body.classList.toggle('sin-panel', !v);
  $('#bCapas').classList.toggle('activo', v); $('#bCapas').setAttribute('aria-expanded', String(v));
}

// Medir y Editar ocupan el sitio del panel de capas (se pliega igual), de una en una; al salir, el panel y el mensaje de
// la barra de estado vuelven a como estaban.
const ocupado = { id: null, boton: null, panel: true, estado: '' };
export function ocuparPanel(id, titulo, boton) {
  Object.assign(ocupado, { id, boton, panel: panelVisible(), estado: $('#msg').textContent });
  $('#' + id).hidden = false; $('#panel').classList.add('ocupado', id); $('#panelTitulo').textContent = titulo; mostrarPanel(true);
  $(boton).classList.add('activo'); $('#lienzo').classList.add('marcando');
}
export function liberarPanel() {
  if (!ocupado.id) return;
  $('#' + ocupado.id).hidden = true; $('#panel').classList.remove('ocupado', ocupado.id); $('#panelTitulo').textContent = 'Capas'; mostrarPanel(ocupado.panel);
  $(ocupado.boton).classList.remove('activo'); $('#lienzo').classList.remove('marcando');
  if (/^(Medir|Editar) \(/.test($('#msg').textContent)) estado(ocupado.estado || 'Listo.');
  ocupado.id = null;
}

// Orden de la lista de archivos. Solo cambia cómo se ven en el panel: E.archivos sigue en orden de llegada (de él
// salen el sistema automático de la vista, el orden de dibujo y la exportación).
const ORDENES = {
  llegada: { nombre: 'orden de llegada', asc: 'primero el más antiguo', desc: 'primero el último' },
  nombre: { nombre: 'nombre', asc: 'de la A a la Z', desc: 'de la Z a la A' },
  fecha: { nombre: 'fecha del archivo', asc: 'primero el más antiguo', desc: 'primero el más reciente' },
  puntos: { nombre: 'número de puntos', asc: 'de menos a más', desc: 'de más a menos' },
  elementos: { nombre: 'número de elementos', asc: 'de menos a más', desc: 'de más a menos' },
  formato: { nombre: 'formato', asc: 'de la A a la Z', desc: 'de la Z a la A' },
};
const orden = { por: 'llegada', desc: false };
const col = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const totales = (ent) => ent.a.capas.reduce((s, c) => { const r = recuento(c); s.puntos += r.puntos; s.elementos += r.puntos + r.lineas + r.poligonos + r.textos + r.triangulos; return s; }, { puntos: 0, elementos: 0 });

/** Archivos en el orden elegido para el panel (sin tocar E.archivos). Los empates siguen el orden de llegada. */
export function archivosOrdenados() {
  const por = orden.por, s = orden.desc ? -1 : 1;
  if (por === 'llegada') return orden.desc ? [...E.archivos].reverse() : [...E.archivos];
  const t = (por === 'puntos' || por === 'elementos') && new Map(E.archivos.map((x) => [x, totales(x)]));
  const cmp = {
    nombre: (a, b) => col.compare(a.a.nombre, b.a.nombre),
    fecha: (a, b) => a.fecha - b.fecha,
    puntos: (a, b) => t.get(a).puntos - t.get(b).puntos,
    elementos: (a, b) => t.get(a).elementos - t.get(b).elementos,
    formato: (a, b) => col.compare(a.a.formato, b.a.formato) || col.compare(a.a.nombre, b.a.nombre),
  }[por];
  return [...E.archivos].sort((a, b) => {
    // por fecha, lo que no viene de un archivo (anotaciones, mediciones) va siempre al final
    if (por === 'fecha' && (a.fecha == null || b.fecha == null)) return (a.fecha == null) - (b.fecha == null) || a.id - b.id;
    return s * cmp(a, b) || a.id - b.id;
  });
}

function pintarOrden() {
  const o = ORDENES[orden.por];
  $('#ordenArch').hidden = E.archivos.length < 2;
  $('#ordenPor').value = orden.por;
  $('#ordenSentido').textContent = orden.desc ? '↓' : '↑';
  $('#ordenSentido').title = `Orden por ${o.nombre}: ${orden.desc ? o.desc : o.asc}. Pulsa para invertirlo`;
  $('#ordenSentido').setAttribute('aria-label', `Invertir el orden (ahora ${orden.desc ? 'descendente' : 'ascendente'})`);
}

export function pintarPanel() {
  pintarOrden();
  const p = $('#capas');
  if (!E.archivos.length) {
    p.innerHTML = `<div class="vacio">Arrastra archivos a la ventana o pulsa «Abrir…».<br><br><b>Formatos:</b> puntos en texto (TXT, CSV…), DWG, DXF, LandXML, GeoJSON, KML/KMZ, GPX, Shapefile, GML de Catastro, MDT (ASC, GeoTIFF) y ortofotos GeoTIFF.</div>`;
    $('#vacio').hidden = false;
    pintarEditar();
    return;
  }
  $('#vacio').hidden = true;
  p.innerHTML = archivosOrdenados().map((ent) => {
    const a = ent.a, todas = a.capas.every((c) => c.visible), alguna = a.capas.some((c) => c.visible);
    const sinSis = !CRS.esConocido(a.crs);
    // un TXT de puntos sin capas por código no tiene capas: su color y su recuento van en la línea del archivo
    const sinCapas = a.tipo === 'puntos' && a.capas.length === 1;
    const k0 = clave(ent.id, 0);
    return `<div class="archivo${sinCapas ? ' sin-capas' : ''}" data-id="${ent.id}">
      <div class="arch-cab">
        ${sinCapas ? '<span class="plegar-hueco"></span>' : `<button data-acc="plegar" class="mini plegar" aria-expanded="${!ent.plegado}" title="${ent.plegado ? 'Mostrar' : 'Ocultar'} la lista de capas (${a.capas.length})">${ent.plegado ? '▸' : '▾'}</button>`}
        <input type="checkbox" data-acc="visArch" ${todas ? 'checked' : ''} ${!todas && alguna ? 'data-mixto="1"' : ''} title="Mostrar u ocultar todo el archivo">
        <span class="arch-nombre${E.tablaArch === ent.id ? ' sel' : ''}" data-acc="tablaArch" title="${esc(a.nombre)} · ${esc(a.formato)}${sinGuardar(ent) ? ' · con cambios sin guardar' : ''}. Pulsa para ver en la tabla todos sus elementos">${esc(a.nombre)}${sinGuardar(ent) ? ' •' : ''}</span>
        ${sinCapas ? `<input type="color" data-acc="color" data-k="${k0}" value="${a.capas[0].color}" title="Color de los puntos"><span class="cuenta">${miles(recuento(a.capas[0]).puntos)} pt</span>` : ''}
        ${a.avisos.length ? `<button data-acc="avisos" class="mini aviso" title="Avisos de la lectura">⚠ ${a.avisos.length}</button>` : ''}
        <button data-acc="zoom" class="mini" title="Encuadrar este archivo">⌖</button>
        <button data-acc="quitar" class="mini" title="Cerrar este archivo">✕</button>
      </div>
      <button data-acc="crs" class="arch-crs ${sinSis ? 'falta' : ''}" title="Sistema de coordenadas del archivo">${esc(CRS.etiqueta(a.crs))}${sinSis && CRS.esConocido(E.vista) ? ' (se asume el de la vista)' : ''}</button>
      ${sinCapas ? '' : `<ul${ent.plegado ? ' hidden' : ''}>${a.capas.map((c, i) => {
        const r = recuento(c), k = clave(ent.id, i);
        const partes = [r.puntos && miles(r.puntos) + ' pt', r.lineas && miles(r.lineas) + ' lín', r.poligonos && miles(r.poligonos) + ' pol', r.textos && miles(r.textos) + ' txt', r.triangulos && miles(r.triangulos) + ' tri', c.imagen && 'ortofoto'].filter(Boolean).join(' · ');
        return `<li data-k="${k}" class="${E.sel === k ? 'sel' : ''}"><input type="checkbox" data-acc="vis" ${c.visible ? 'checked' : ''}><input type="color" data-acc="color" value="${c.color}" title="Color de la capa"><span class="capa-nombre" title="${esc(c.nombre)}">${esc(c.nombre)}</span><span class="cuenta"${c.imagen ? ' title="Imagen de fondo: se ve y se imprime en PNG, pero no se exporta como datos"' : ''}>${partes}</span>${c.tin ? '<button data-acc="curvas" class="mini" title="Curvas de nivel de esta superficie">Curvas</button>' : ''}</li>`;
      }).join('')}</ul>`}</div>`;
  }).join('');
  for (const el of p.querySelectorAll('[data-mixto]')) el.indeterminate = true;
  pintarEditar();
}

async function clicEnPanel(e) {
  const caja = e.target.closest('.archivo'); if (!caja) return;
  const ent = E.archivos.find((x) => x.id === +caja.dataset.id); if (!ent) return;
  const acc = e.target.dataset.acc, li = e.target.closest('li[data-k]');
  if (acc === 'plegar') { ent.plegado = !ent.plegado; pintarPanel(); }
  else if (acc === 'quitar') { const campo = ent.campo; quitarArchivo(ent.id).then(() => { if (campo && !E.archivos.includes(ent)) avisar('Las anotaciones siguen guardadas en este navegador: vuelven a verse al añadir otra o al recargar. Para borrarlas, usa «Notas».', '', 8000); }); }
  else if (acc === 'curvas' && li) pedirCurvas(ent, +li.dataset.k.split(':')[1]);
  else if (acc === 'tablaArch') { elegirArchivo(ent.id); cambiarHojaA(ent); }
  else if (acc === 'zoom') visor.ajustarA(ent.a.capas.map((_, i) => clave(ent.id, i)));
  else if (acc === 'avisos') dialogo(`<h2>Avisos · ${esc(ent.a.nombre)}</h2><ul class="lista">${ent.a.avisos.map((t) => `<li>${esc(t)}</li>`).join('')}</ul><p class="nota">Formato: ${esc(ent.a.formato)}${ent.a.meta?.codificacion ? ' · codificación ' + esc(ent.a.meta.codificacion) : ''}</p><div class="botones"><button class="principal" data-cerrar>Cerrar</button></div>`);
  else if (acc === 'crs') {
    const c = await pedirCrs('Sistema del archivo', `¿En qué sistema están las coordenadas de «${esc(ent.a.nombre)}»? Cambiarlo no modifica el archivo: solo cómo se interpreta.`, ent.a.crs);
    if (!c) return;
    ent.a.crs = c;
    if (ent.doc) ent.doc.crs = c;
    if (ent.dibujo) cambiarSistemaDibujo(ent.dibujo, c);
    if (!revisarVista()) { ent.a.capas.forEach((_, i) => visor.quitarCapa(clave(ent.id, i))); }
    reconstruir(false);
  } else if (acc === 'visArch') {
    const v = e.target.checked;
    ent.a.capas.forEach((c, i) => { c.visible = v; visor.visible(clave(ent.id, i), v); });
    pintarPanel();
  } else if (acc === 'vis' && li) {
    const r = deClave(li.dataset.k); r.capa.visible = e.target.checked; visor.visible(li.dataset.k, r.capa.visible); pintarPanel();
  } else if (li && acc !== 'color') { elegirCapa(li.dataset.k); cambiarHojaA(ent); }
}

export function iniciarPanel() {
  const o = leerPref('ordenArchivos', {});
  if (o.por in ORDENES) { orden.por = o.por; orden.desc = !!o.desc; }
  const cambiarOrden = () => { guardarPref('ordenArchivos', { ...orden }); pintarPanel(); };
  $('#ordenPor').onchange = (e) => { orden.por = e.target.value; cambiarOrden(); };
  $('#ordenSentido').onclick = () => { orden.desc = !orden.desc; cambiarOrden(); };
  $('#capas').addEventListener('click', clicEnPanel);
  $('#capas').addEventListener('input', (e) => {
    if (e.target.dataset.acc !== 'color') return;
    const k = e.target.dataset.k || e.target.closest('li').dataset.k, r = deClave(k);
    r.capa.color = e.target.value; visor.color(k, e.target.value);
  });
  $('#bCapas').onclick = () => mostrarPanel(!panelVisible());
  $('#panelPlegar').onclick = () => mostrarPanel(false);
  mostrarPanel(!pantallaEstrecha.matches);
  // pantalla completa; en el móvil intenta además fijar la vista en horizontal (Chrome y Brave para Android)
  if (document.fullscreenEnabled) {
    $('#bPantalla').hidden = false;
    $('#bPantalla').onclick = async () => {
      if (document.fullscreenElement) { try { screen.orientation?.unlock?.(); } catch { /* */ } await document.exitFullscreen().catch(() => {}); return; }
      try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { avisar('Este navegador no permite la pantalla completa.', 'error'); return; }
      if (matchMedia('(pointer: coarse)').matches) await screen.orientation?.lock?.('landscape').catch(() => avisar('Este navegador no deja fijar la vista en horizontal: gira el teléfono.', '', 5000));
    };
    document.addEventListener('fullscreenchange', () => $('#bPantalla').classList.toggle('activo', !!document.fullscreenElement));
  }
}
