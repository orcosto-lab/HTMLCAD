// GPX 1.0/1.1: waypoints, rutas y tracks.
import { Capas, nuevoArchivo } from '../nucleo/modelo.js';
import { buscar, hijo, hijos, parsearXml, textoDe } from '../nucleo/xml.js';

export function leerGpx(texto, nombreArchivo) {
  const gpx = hijo(parsearXml(texto), 'gpx');
  if (!gpx) throw new Error('No es un archivo GPX (falta el elemento <gpx>).');
  const capas = new Capas();
  const pt = (n) => [+n.a.lon, +n.a.lat, hijo(n, 'ele') ? +textoDe(n, 'ele') : NaN];
  const attrDe = (n) => {
    const a = {};
    for (const k of ['name', 'desc', 'cmt', 'sym', 'time', 'type']) { const v = textoDe(n, k); if (v) a[{ name: 'nombre', desc: 'descripcion', cmt: 'comentario', sym: 'simbolo', time: 'hora', type: 'tipo' }[k]] = v; }
    return Object.keys(a).length ? a : null;
  };
  for (const w of hijos(gpx, 'wpt')) { const p = pt(w); if (isFinite(p[0]) && isFinite(p[1])) capas.de('Waypoints').punto(p[0], p[1], p[2], attrDe(w)); }
  for (const r of hijos(gpx, 'rte')) capas.de('Rutas').linea(hijos(r, 'rtept').flatMap(pt), false, attrDe(r));
  for (const t of hijos(gpx, 'trk')) for (const s of hijos(t, 'trkseg')) capas.de('Tracks').linea(buscar(s, 'trkpt').flatMap(pt), false, attrDe(t));
  return nuevoArchivo(nombreArchivo, 'GPX', { fam: 'geo' }, capas.cerrar());
}
