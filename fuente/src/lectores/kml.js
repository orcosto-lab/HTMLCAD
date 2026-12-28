// KML y KMZ (Google Earth). Cada carpeta (Folder) es una capa; los Placemark sueltos van a la capa del documento.
import { Capas, nuevoArchivo } from '../nucleo/modelo.js';
import { decodificar } from '../nucleo/texto.js';
import { hijo, hijos, parsearXml, textoDe } from '../nucleo/xml.js';
import { leerZip } from '../nucleo/zip.js';

const coords = (t) => {
  const out = [];
  for (const tupla of (t || '').trim().split(/\s+/)) {
    if (!tupla) continue;
    const v = tupla.split(',').map(Number);
    if (v.length >= 2 && isFinite(v[0]) && isFinite(v[1])) out.push(v[0], v[1], v.length > 2 && isFinite(v[2]) ? v[2] : NaN);
  }
  return out;
};

/** Colores de los estilos: id → '#rrggbb' (KML guarda aabbggrr). */
function estilos(doc) {
  const m = new Map();
  const col = (n) => { const t = (n && textoDe(n, 'color')) || ''; return /^[0-9a-f]{8}$/i.test(t) ? '#' + t.slice(6, 8) + t.slice(4, 6) + t.slice(2, 4) : null; };
  const recorrer = (n) => {
    for (const x of n.c) {
      if (x.n === 'Style' && x.a.id) { const c = col(hijo(x, 'LineStyle')) || col(hijo(x, 'PolyStyle')) || col(hijo(x, 'IconStyle')); if (c) m.set('#' + x.a.id, c); }
      else if (x.n === 'StyleMap' && x.a.id) {
        const par = hijos(x, 'Pair').find((p) => textoDe(p, 'key') === 'normal');
        if (par) m.set('#' + x.a.id, { ref: textoDe(par, 'styleUrl') });
      } else recorrer(x);
    }
  };
  recorrer(doc);
  for (const [k, v] of m) if (v && v.ref) m.set(k, typeof m.get(v.ref) === 'string' ? m.get(v.ref) : null);
  return m;
}

export function leerKmlTexto(texto, nombreArchivo, formato = 'KML') {
  const kml = hijo(parsearXml(texto), 'kml');
  if (!kml) throw new Error('No es un archivo KML (falta el elemento <kml>).');
  const doc = hijo(kml, 'Document') || hijo(kml, 'Folder') || kml;
  const est = estilos(kml);
  const base = textoDe(doc, 'name') || nombreArchivo.replace(/\.[^.]*$/, '');
  const colorCapa = new Map();
  const capas = new Capas((n) => colorCapa.get(n));
  const avisos = new Set();

  const placemark = (pm, nombreCapa) => {
    const attr = {};
    const nm = textoDe(pm, 'name'); if (nm) attr.nombre = nm;
    const ds = textoDe(pm, 'description'); if (ds) attr.descripcion = ds.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const ed = hijo(pm, 'ExtendedData');
    if (ed) {
      for (const d of hijos(ed, 'Data')) attr[d.a.name || 'dato'] = textoDe(d, 'value');
      for (const sd of hijos(ed, 'SchemaData')) for (const s of hijos(sd, 'SimpleData')) attr[s.a.name || 'dato'] = s.t.trim();
    }
    const su = textoDe(pm, 'styleUrl');
    if (su && typeof est.get(su) === 'string' && !colorCapa.has(nombreCapa)) colorCapa.set(nombreCapa, est.get(su));
    const capa = capas.de(nombreCapa);
    const geo = (g) => {
      if (g.n === 'Point') { const c = coords(textoDe(g, 'coordinates')); if (c.length >= 3) capa.punto(c[0], c[1], c[2], attr); }
      else if (g.n === 'LineString') capa.linea(coords(textoDe(g, 'coordinates')), false, attr);
      else if (g.n === 'LinearRing') capa.linea(coords(textoDe(g, 'coordinates')), true, attr);
      else if (g.n === 'Polygon') {
        const ext = coords(textoDe(hijo(hijo(g, 'outerBoundaryIs'), 'LinearRing'), 'coordinates'));
        const ints = hijos(g, 'innerBoundaryIs').map((ib) => coords(textoDe(hijo(ib, 'LinearRing'), 'coordinates')));
        capa.poligono([ext, ...ints], attr);
      } else if (g.n === 'MultiGeometry') g.c.forEach(geo);
      else if (g.n === 'Track') {
        const c = hijos(g, 'coord').map((n) => n.t.trim().split(/\s+/).map(Number)).filter((v) => v.length >= 2).flatMap((v) => [v[0], v[1], v[2] ?? NaN]);
        capa.linea(c, false, attr);
      } else if (g.n === 'Model') avisos.add('Los modelos 3D (Model) no se muestran.');
    };
    pm.c.forEach(geo);
  };
  const carpeta = (n, ruta) => {
    for (const x of n.c) {
      if (x.n === 'Placemark') placemark(x, ruta);
      else if (x.n === 'Folder' || x.n === 'Document') carpeta(x, (ruta === base ? '' : ruta + ' / ') + (textoDe(x, 'name') || 'Carpeta'));
      else if (x.n === 'GroundOverlay' || x.n === 'ScreenOverlay') avisos.add('Las superposiciones de imagen (Overlay) no se muestran.');
      else if (x.n === 'NetworkLink') avisos.add('Los enlaces de red (NetworkLink) no se siguen.');
    }
  };
  carpeta(doc, base);
  return nuevoArchivo(nombreArchivo, formato, { fam: 'geo' }, capas.cerrar(), [...avisos]);
}

export async function leerKmz(bytes, nombreArchivo) {
  const entradas = leerZip(bytes);
  const kml = entradas.find((e) => /(^|\/)doc\.kml$/i.test(e.nombre)) || entradas.find((e) => /\.kml$/i.test(e.nombre));
  if (!kml) throw new Error('El KMZ no contiene ningún archivo .kml.');
  return leerKmlTexto(decodificar(await kml.leer()).texto, nombreArchivo, 'KMZ');
}
