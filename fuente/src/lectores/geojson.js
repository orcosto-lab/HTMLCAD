// GeoJSON (RFC 7946, y el miembro "crs" de la versión 2008 si viene).
import { deTexto } from '../nucleo/crs.js';
import { Capas, nuevoArchivo } from '../nucleo/modelo.js';

export function leerGeoJson(texto, nombreArchivo) {
  let j;
  try { j = JSON.parse(texto); } catch (e) { throw new Error('JSON no válido: ' + e.message); }
  const avisos = [];
  let crs = { fam: 'geo' };
  const nombreCrs = j?.crs?.properties?.name;
  if (nombreCrs) {
    const c = deTexto(nombreCrs);
    if (c) crs = c; else avisos.push(`Sistema «${nombreCrs}» no reconocido: se asumen geográficas WGS84.`);
  }
  const base = nombreArchivo.replace(/\.[^.]*$/, '');
  const capas = new Capas();
  const capa = capas.de(base);
  const plano = (c) => [c[0], c[1], c.length > 2 ? c[2] : NaN];
  const anillo = (r) => r.flatMap(plano);
  const geometria = (g, attr) => {
    if (!g) return;
    const c = g.coordinates;
    switch (g.type) {
      case 'Point': capa.punto(...plano(c), attr); break;
      case 'MultiPoint': c.forEach((p) => capa.punto(...plano(p), attr)); break;
      case 'LineString': capa.linea(anillo(c), false, attr); break;
      case 'MultiLineString': c.forEach((l) => capa.linea(anillo(l), false, attr)); break;
      case 'Polygon': capa.poligono(c.map(anillo), attr); break;
      case 'MultiPolygon': c.forEach((p) => capa.poligono(p.map(anillo), attr)); break;
      case 'GeometryCollection': (g.geometries || []).forEach((x) => geometria(x, attr)); break;
      default: avisos.push(`Geometría «${g.type}» no admitida.`);
    }
  };
  const objetos = j.type === 'FeatureCollection' ? j.features || [] : j.type === 'Feature' ? [j] : [{ type: 'Feature', geometry: j, properties: null }];
  for (const f of objetos) {
    const p = f.properties && typeof f.properties === 'object' ? { ...f.properties } : null;
    if (p) for (const k of Object.keys(p)) if (p[k] !== null && typeof p[k] === 'object') p[k] = JSON.stringify(p[k]);
    geometria(f.geometry, p);
  }
  return nuevoArchivo(nombreArchivo, 'GeoJSON', crs, capas.cerrar(), [...new Set(avisos)]);
}
