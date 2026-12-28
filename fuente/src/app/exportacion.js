// Exportar: las capas visibles o la elegida a otros formatos (texto, DXF, KMZ/KML, GeoJSON, LandXML, Shapefile) y la
// vista actual a SVG (a escala) o PNG.
import { decimales, metrosAUnidades } from '../nucleo/crs.js';
import { fusionarPuntos, prepararCapas } from '../escritores/comun.js';
import { escribirDxf } from '../escritores/dxf.js';
import { escribirGeoJson, escribirKml, escribirKmz } from '../escritores/geo.js';
import { escribirPuntos } from '../escritores/puntos.js';
import { escribirLandXml } from '../escritores/landxml.js';
import { escribirShapefile } from '../escritores/shp.js';
import { escribirSvg } from '../escritores/svg.js';
import { fmt } from '../nucleo/texto.js';
import { avisar, fmtTam, guardarArchivo, miles } from '../ui/comun.js';
import { FORMATOS, pedirExportacion } from '../ui/exportar.js';
import { E, VERSION, deClave } from './estado.js';
import { aVista, visor } from './vista.js';

export async function exportar() {
  if (!E.archivos.length) return;
  const sel = E.sel && deClave(E.sel);
  const nVisibles = E.archivos.reduce((s, x) => s + x.a.capas.filter((c) => c.visible).length, 0);
  const base = E.archivos.length === 1 ? E.archivos[0].a.nombre.replace(/\.[^.]*$/, '') : 'htmlcad';
  const o = await pedirExportacion({ nombre: base, haySeleccion: !!sel, nombreSeleccion: sel?.capa.nombre, crsVista: E.vista, nVisibles, es3d: visor.es3d });
  if (!o) return;
  try {
    const F = FORMATOS[o.fmt];
    let r, capas = [], avisos = [], tol = 0.001;
    if (F.vista) r = await exportarVista(o);
    else {
      // las ortofotos son solo fondo: no se exportan
      const filtro = o.que === 'sel' && sel ? (c) => c === sel.capa && !c.imagen : (c) => c.visible && !c.imagen;
      ({ capas, avisos } = prepararCapas(E.archivos.map((x) => x.a), filtro, o.crs, E.vista));
      if (!capas.length) throw new Error('No hay capas que exportar (¿están todas ocultas? Las ortofotos no se exportan).');
      // tolerancia de puntos duplicados y de líneas a la capa de su código: en mm, pasada a las unidades del sistema
      tol = metrosAUnidades(o.crs, o.tolerancia / 1000);
      if (o.unir) {
        const f = fusionarPuntos(capas, tol, o.tolerancia / 1000);
        capas = f.capas;
        avisos.push(f.unidos ? `${miles(f.unidos)} punto${f.unidos > 1 ? 's' : ''} duplicado${f.unidos > 1 ? 's' : ''} unido${f.unidos > 1 ? 's' : ''}.` : 'No había puntos duplicados.');
        if (f.cotasDistintas) avisos.push(`${miles(f.cotasDistintas)} con la cota distinta: queda la del punto con código (o, si no lo hay, con número).`);
      }
      const dec = capas.filter((c) => c.malla?.paso > 1);
      if (dec.length && (o.fmt === 'landxml' || o.fmt === 'dxf')) avisos.push(`MDT aligerado: ${dec.map((c) => `«${c.nombre}» va con 1 de cada ${c.malla.paso} celdas por lado`).join('; ')}.`);
    }
    if (F.vista) { /* hecho */ }
    else if (o.fmt === 'landxml') r = escribirLandXml(capas, { crs: o.crs, decimales: decimales(o.crs), version: VERSION });
    else if (o.fmt === 'shp') r = await escribirShapefile(capas, o.crs, o.nombre.replace(/\.zip$/i, '').replace(/[\\/:*?"<>|]+/g, '_') || 'exportado');
    else if (o.fmt === 'csv') r = escribirPuntos(capas, { ...o, geo: o.crs.fam === 'geo', fin: '\r\n' });
    else if (o.fmt === 'dxf') r = escribirDxf(capas, { decimales: decimales(o.crs), numeros: o.numeros, codigos: o.codigos, cotas: o.cotas, altura: o.altura, bloques: o.bloques, capaCodigo: o.capaCodigo, tolerancia: tol });
    else if (o.fmt === 'kmz') r = await escribirKmz(capas, o.nombre);
    else if (o.fmt === 'kml') { const k = escribirKml(capas, o.nombre); r = { ...k, bytes: new TextEncoder().encode(k.texto) }; }
    else r = escribirGeoJson(capas);
    let nombre;
    if (o.fmt === 'csv') {
      // texto: .txt o .csv según lo elegido; el cuadro «Guardar como» ofrece los dos
      const T = { txt: { descripcion: 'Texto (TXT)', mime: 'text/plain', ext: 'txt' }, csv: { descripcion: 'Texto separado por comas (CSV)', mime: 'text/csv', ext: 'csv' } };
      const a = T[o.ext] || T.csv, b = a === T.txt ? T.csv : T.txt;
      nombre = await guardarArchivo(r.bytes, `${o.nombre}.${a.ext}`, a.mime, a.descripcion, a.ext, [b]);
    } else {
      // un nombre que ya acaba en la extensión del formato no la lleva dos veces
      const sinExt = o.nombre.toLowerCase().endsWith('.' + F.ext) ? o.nombre.slice(0, -F.ext.length - 1) || 'exportado' : o.nombre;
      nombre = await guardarArchivo(r.bytes, `${sinExt}.${F.ext}`, F.mime, F.nombre, F.ext);
    }
    if (!nombre) return;
    const todos = [...avisos, ...(r.avisos || [])];
    const n = r.n ?? (r.cuenta ? Object.values(r.cuenta).reduce((a, b) => a + b, 0) : 0);
    avisar(`Exportado: ${nombre} (${miles(n)} elementos, ${fmtTam(r.bytes.length)}).` + (todos.length ? ' ' + todos.join(' ') : ''), '', 9000);
    window.__htmlcad.ultimaExportacion = { nombre, n, avisos: todos, bytes: r.bytes.length };
  } catch (e) {
    console.error(e);
    avisar('No se pudo exportar: ' + (e.message || e), 'error', 9000);
  }
}

/** SVG o PNG de lo que se ve ahora. */
async function exportarVista(o) {
  if (o.fmt === 'png') {
    const c = visor.captura(o.k);
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), n: c.width * c.height, avisos: [`${miles(c.width)} × ${miles(c.height)} píxeles.`] };
  }
  const mpp = visor.es3d ? 0 : visor.escalaPlanta();
  const capas = [];
  for (const ent of E.archivos) { const f = aVista(ent); for (const c of ent.a.capas) if (c.visible) capas.push({ capa: c, aVista: f }); }
  if (!capas.length) throw new Error('No hay capas visibles.');
  const r = escribirSvg(capas, visor.matrizPantalla(), visor.origen, visor.ancho, visor.alto, { mmPorPx: mpp ? mpp * 1000 / o.escala : 0, pxPorMetro: mpp ? 1 / mpp : 0, relleno: visor.relleno, nombre: o.nombre });
  if (mpp) r.avisos.unshift(`Escala 1:${miles(o.escala)} (${fmt(visor.ancho * mpp * 1000 / o.escala, 0)} × ${fmt(visor.alto * mpp * 1000 / o.escala, 0)} mm).`);
  return r;
}
