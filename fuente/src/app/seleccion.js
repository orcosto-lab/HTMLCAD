// Lo elegido: la tabla de atributos (de una capa o de un archivo entero), identificar un elemento con un clic y su
// ficha con coordenadas y atributos.
import { longitudArco, nombreLinea } from '../nucleo/arcos.js';
import * as CRS from '../nucleo/crs.js';
import { fmt } from '../nucleo/texto.js';
import { $, esc, miles } from '../ui/comun.js';
import { longitudes, Tabla } from '../ui/tabla.js';
import { E, clave, deClave } from './estado.js';
import { cotaMalla, visor } from './vista.js';
import { pintarPanel } from './panel.js';
import { cambiarHojaA, cerrarHoja, editar, editarComoPuntos, hoja } from './edicion.js';
import { fichaNota } from './notas.js';

export let tabla = null;
// con el dedo se apunta peor que con el ratón: más margen para identificar y enganchar
export const toque = matchMedia('(pointer: coarse)');

export function elegirCapa(k) {
  E.sel = k; E.tablaArch = null;
  const r = k && deClave(k);
  tabla.mostrar(r ? r.capa : null, r ? r.ent.a.nombre : '', r ? r.ent.a.crs.fam === 'geo' : false, r ? r.i : 0);
  pintarPanel();
}
/** Muestra en la tabla todos los elementos de un archivo (todas sus capas). */
export function elegirArchivo(id) {
  const ent = id !== null && E.archivos.find((x) => x.id === id);
  if (!ent) { E.tablaArch = null; tabla.mostrar(null, '', false); pintarPanel(); return; }
  E.tablaArch = id; E.sel = null;
  tabla.mostrarArchivo(ent.a.capas, ent.a.nombre, ent.a.crs.fam === 'geo');
  pintarPanel();
}
/** Tras recrear las capas de un archivo, la tabla vuelve a leerlas si las estaba mostrando (y repinta el panel): true. */
export function refrescarTabla(ent) {
  if (E.tablaArch === ent.id) elegirArchivo(ent.id);
  else if (E.sel && deClave(E.sel)?.ent === ent) elegirCapa(E.sel);
  else return false;
  return true;
}

export function identificar(px, py) {
  const h = visor.identificar(px, py, toque.matches ? 20 : 8);
  if (!h) { cerrarFicha(); return; }
  marcarElemento(h.clave, h.tipo, h.indice, false, h.rel);
}
/** Resalta un elemento, muestra su ficha y su fila en la tabla (y en la hoja, si se está editando). */
function marcarElemento(k, tipo, i, centrar, relClic) {
  const r = deClave(k); if (!r) return;
  const datos = visor.capas.get(k)?.datos; if (!datos) return;
  const c = r.capa, o = visor.origen;
  let pts = null, segs = null, filas = [], titulo = '', rel = relClic;
  const fmtC = (v) => fmt(v, CRS.decimales(r.ent.a.crs));
  const coordFila = (x, y, z) => [[r.ent.a.crs.fam === 'geo' ? 'Lon, Lat' : 'E, N', `${fmtC(x)}, ${fmtC(y)}`], ['Z', isFinite(z) ? fmt(z, 3) : '—']];
  const segsDe = (s, d) => { const out = []; for (let k2 = 0; k2 < d.length; k2++) if (d[k2] === i) out.push(...s.subarray(k2 * 6, k2 * 6 + 6)); return out; };
  if (tipo === 'punto') {
    titulo = 'Punto'; const a = c.puntos.xyz;
    pts = [...datos.puntos.subarray(i * 3, i * 3 + 3)]; rel = pts;
    filas = [...coordFila(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]), ...Object.entries(c.puntos.attr?.[i] || {})];
  } else if (tipo === 'linea') {
    const l = c.lineas[i]; titulo = nombreLinea(l); segs = segsDe(datos.segs, datos.dueñoSeg);
    const L = longitudes(l.xyz, l.cerrada), a = l.xyz, z0 = a[2], z1 = l.cerrada ? a[2] : a[a.length - 1], geo = r.ent.a.crs.fam === 'geo';
    const m = (v) => (geo || !isFinite(v) ? '—' : fmt(v, 3)), zf = (v) => (isFinite(v) ? fmt(v, 3) : '—');
    const ar = l.arco, dos = ar && !geo && [['Centro', `${fmtC(ar.cx)}, ${fmtC(ar.cy)}`], ['Radio', fmt(ar.r, 3)], ['Longitud', fmt(longitudArco(ar), 3)]];
    if (dos) filas = [...dos, ['Z', zf(z0)], ...Object.entries(l.attr || {}).filter(([campo]) => campo !== 'radio')];
    else filas = [['Vértices', l.xyz.length / 3], ['Longitud 2D', m(L.l2)], ['Longitud 3D', m(L.l3)], ['Z inicio', zf(z0)], ['Z fin', zf(z1)], ['Desnivel', zf(z1 - z0)], ['Cerrada', l.cerrada ? 'sí' : 'no'], ...Object.entries(l.attr || {})];
    rel = rel || segs.slice(0, 3);
  } else if (tipo === 'poligono') {
    const p = c.poligonos[i]; titulo = 'Polígono'; segs = segsDe(datos.contornos, datos.dueñoCont);
    filas = [['Anillos', p.anillos.length], ...Object.entries(p.attr || {})];
    rel = rel || segs.slice(0, 3);
  } else if (tipo === 'texto') {
    const t = c.textos[i], d = datos.textos[i]; titulo = 'Texto'; pts = [d.x, d.y, d.z]; rel = pts;
    filas = [['Texto', t.texto], ...coordFila(t.x, t.y, t.z), ['Altura', fmt(t.altura, 3)], ['Giro', fmt(t.rot, 2) + '°'], ...Object.entries(t.attr || {})];
  } else if (tipo === 'tin') {
    titulo = 'Superficie';
    const g = datos.tin.geometry, ix = g.index.array, p = g.attributes.position.array;
    segs = [];
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) segs.push(...p.subarray(ix[i * 3 + a] * 3, ix[i * 3 + a] * 3 + 3), ...p.subarray(ix[i * 3 + b] * 3, ix[i * 3 + b] * 3 + 3));
    if (c.malla) {
      titulo = 'MDT';
      const z = cotaMalla(k, rel);
      filas = [['Cota en el punto', isFinite(z) ? fmt(z, 3) : '—'], ['Celda', `${fmt(c.malla.dx, 2)} × ${fmt(c.malla.dy, 2)} m`], ['Malla', `${miles(c.malla.nc)} × ${miles(c.malla.nr)}`]];
    } else filas = [['Cota en el punto', rel ? fmt(rel[2] + o[2], 3) : '—'], ['Triángulo', miles(i + 1)]];
  }
  visor.resaltar(pts, segs);
  if (centrar && rel) visor.centrar(rel[0], rel[1], rel[2]);
  if (rel && CRS.esConocido(E.vista) && tipo !== 'punto' && tipo !== 'texto') {
    filas.unshift([E.vista.fam === 'geo' ? 'Lon, Lat (vista)' : 'E, N (vista)', `${fmt(rel[0] + o[0], 3)}, ${fmt(rel[1] + o[1], 3)}`]);
  }
  $('#ficha').hidden = false;
  $('#ficha .ficha-titulo').textContent = `${titulo} ${tipo === 'tin' ? '' : '#' + (i + 1)} · ${c.nombre}`;
  $('#ficha .ficha-cuerpo').innerHTML = '<table>' + filas.map(([k2, v]) => `<tr><th>${esc(k2)}</th><td>${esc(v)}</td></tr>`).join('') + `</table><p class="nota">${esc(r.ent.a.nombre)}</p>`;
  if (r.ent.campo && tipo === 'punto') fichaNota(r.ent, i);
  const it = tipo === 'tin' ? 0 : i; // las superficies ocupan una fila por capa
  if (E.tablaArch === r.ent.id) tabla.marcar(tipo, it, r.i);
  else {
    if (E.sel !== k) { elegirCapa(k); }
    tabla.marcar(tipo, it, r.i);
  }
  if (tipo === 'punto' && r.ent.doc && c.filas && !$('#hoja').hidden) { if (hoja.doc !== r.ent.doc) hoja.abrir(r.ent.doc); hoja.irAFila(c.filas[i]); }
  else cambiarHojaA(r.ent); // con la hoja abierta, un elemento de otro archivo cambia la hoja a ese archivo
}
/** Qué editaría «Editar» con lo que muestra la tabla: { ent, i } (i: capa que se pasa a puntos; null: el archivo de texto). */
function objetivoEditar() {
  if (E.tablaArch !== null) {
    const ent = E.archivos.find((x) => x.id === E.tablaArch); if (!ent) return null;
    if (ent.doc || ent.fuente) return { ent, i: null };
    const conPuntos = ent.a.capas.map((c, i) => (c.puntos.xyz.length ? i : -1)).filter((i) => i >= 0);
    return conPuntos.length ? { ent, i: conPuntos.length === 1 ? conPuntos[0] : -1 } : null;
  }
  const r = E.sel && deClave(E.sel); if (!r) return null;
  if (r.ent.doc || r.ent.fuente) return { ent: r.ent, i: null };
  return r.capa.puntos.xyz.length ? { ent: r.ent, i: r.i } : null;
}
/** Pone el botón «Editar» de la tabla según lo que muestra (se llama al repintar el panel). */
export function pintarEditar() {
  if (!tabla) return;
  const o = objetivoEditar();
  if (!o) { tabla.ponerEditar(null); return; }
  if (o.i === null) tabla.ponerEditar({ titulo: 'Editar los puntos en la hoja' + (o.ent.doc?.sucio ? ' (hay cambios sin guardar)' : ''), activo: !!o.ent.doc && hoja.doc === o.ent.doc && !$('#hoja').hidden });
  else if (o.i < 0) tabla.ponerEditar({ titulo: 'Este archivo tiene varias capas con puntos: elige una en el panel para editarla como puntos', desactivado: true });
  else tabla.ponerEditar({ titulo: 'Editar como puntos: crea un documento de puntos nuevo con los de esta capa (el original no se toca)' });
}
function pulsarEditar() {
  const o = objetivoEditar(); if (!o || (o.i !== null && o.i < 0)) return;
  if (o.i === null) editar(o.ent); else editarComoPuntos(o.ent, o.i);
}

export function cerrarFicha() { $('#ficha').hidden = true; visor.quitarResalte(); }

export function iniciarSeleccion() {
  tabla = new Tabla($('#tabla'), {
    elegir: (tipo, i, ci) => {
      if (E.tablaArch !== null) marcarElemento(clave(E.tablaArch, ci), tipo, i, true);
      else if (E.sel) marcarElemento(E.sel, tipo, i, true);
    },
    editar: pulsarEditar,
  });
  $('#bTabla').onclick = () => { const t = $('#tabla'); t.hidden = !t.hidden; if (!t.hidden) cerrarHoja(); $('#bTabla').classList.toggle('activo', !t.hidden); if (!t.hidden) tabla.pintarFilas(); };
  $('#ficha .cerrar').onclick = cerrarFicha;
}
