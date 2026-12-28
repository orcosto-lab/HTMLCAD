// KML/KMZ y GeoJSON. Las capas deben llegar ya en geográficas (lon, lat).
import { escaparXml, fmt } from '../nucleo/texto.js';
import { crearZip } from '../nucleo/zip.js';
import { numeroDe } from './comun.js';

const c3 = (x, y, z) => fmt(x, 9) + ',' + fmt(y, 9) + (isFinite(z) ? ',' + fmt(z, 3) : '');
const kmlColor = (hex, a = 'ff') => a + hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3);

export function escribirKml(capas, nombreDoc) {
  const o = [], avisos = [];
  o.push('<?xml version="1.0" encoding="UTF-8"?>', '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>', `<name>${escaparXml(nombreDoc)}</name>`);
  capas.forEach((c, i) => o.push(`<Style id="c${i}"><IconStyle><color>${kmlColor(c.color)}</color><scale>0.6</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle><LabelStyle><scale>0.7</scale></LabelStyle><LineStyle><color>${kmlColor(c.color)}</color><width>2</width></LineStyle><PolyStyle><color>${kmlColor(c.color, '55')}</color></PolyStyle></Style>`,
    `<Style id="t${i}"><IconStyle><scale>0</scale></IconStyle><LabelStyle><color>${kmlColor(c.color)}</color><scale>0.8</scale></LabelStyle></Style>`));
  const datos = (attr) => {
    if (!attr) return '';
    const e = Object.entries(attr).filter(([, v]) => v !== '' && v != null);
    return e.length ? '<ExtendedData>' + e.map(([k, v]) => `<Data name="${escaparXml(k)}"><value>${escaparXml(v)}</value></Data>`).join('') + '</ExtendedData>' : '';
  };
  const lista = (a) => { const s = []; for (let i = 0; i < a.length; i += 3) s.push(c3(a[i], a[i + 1], a[i + 2])); return s.join(' '); };
  let n = 0;
  capas.forEach((c, i) => {
    o.push(`<Folder><name>${escaparXml(c.nombre)}</name>`);
    const a = c.puntos.xyz;
    for (let j = 0, k = 0; j < a.length; j += 3, k++) {
      const at = c.puntos.attr?.[k], nm = numeroDe(at);
      o.push(`<Placemark>${nm !== '' ? `<name>${escaparXml(nm)}</name>` : ''}<styleUrl>#c${i}</styleUrl>${datos(at)}<Point><coordinates>${c3(a[j], a[j + 1], a[j + 2])}</coordinates></Point></Placemark>`); n++;
    }
    for (const l of c.lineas) {
      const coords = l.cerrada ? lista(l.xyz) + ' ' + c3(l.xyz[0], l.xyz[1], l.xyz[2]) : lista(l.xyz);
      o.push(`<Placemark><styleUrl>#c${i}</styleUrl>${datos(l.attr)}<LineString><tessellate>1</tessellate><coordinates>${coords}</coordinates></LineString></Placemark>`); n++;
    }
    for (const p of c.poligonos) {
      const [ext, ...ints] = p.anillos.map((r) => `<LinearRing><coordinates>${lista(r)}</coordinates></LinearRing>`);
      o.push(`<Placemark><styleUrl>#c${i}</styleUrl>${datos(p.attr)}<Polygon><tessellate>1</tessellate><outerBoundaryIs>${ext}</outerBoundaryIs>${ints.map((r) => `<innerBoundaryIs>${r}</innerBoundaryIs>`).join('')}</Polygon></Placemark>`); n++;
    }
    for (const t of c.textos) { o.push(`<Placemark><name>${escaparXml(t.texto.replace(/\n/g, ' '))}</name><styleUrl>#t${i}</styleUrl><Point><coordinates>${c3(t.x, t.y, t.z)}</coordinates></Point></Placemark>`); n++; }
    if (c.tin) avisos.push(`Superficie «${c.nombre}»: las superficies no se exportan a KML/KMZ.`);
    o.push('</Folder>');
  });
  o.push('</Document></kml>');
  if (n > 50000) avisos.push(`${n} elementos: Google Earth puede ir lento.`);
  return { texto: o.join('\n'), n, avisos };
}

export async function escribirKmz(capas, nombreDoc) {
  const r = escribirKml(capas, nombreDoc);
  return { bytes: await crearZip([{ nombre: 'doc.kml', datos: new TextEncoder().encode(r.texto) }]), n: r.n, avisos: r.avisos };
}

export function escribirGeoJson(capas) {
  const feats = [], avisos = [];
  const pos = (x, y, z) => (isFinite(z) ? [+fmt(x, 9), +fmt(y, 9), +fmt(z, 3)] : [+fmt(x, 9), +fmt(y, 9)]);
  const lista = (a) => { const s = []; for (let i = 0; i < a.length; i += 3) s.push(pos(a[i], a[i + 1], a[i + 2])); return s; };
  for (const c of capas) {
    const props = (attr, extra) => ({ capa: c.nombre, ...(attr || {}), ...extra });
    const a = c.puntos.xyz;
    for (let j = 0, k = 0; j < a.length; j += 3, k++) feats.push({ type: 'Feature', properties: props(c.puntos.attr?.[k]), geometry: { type: 'Point', coordinates: pos(a[j], a[j + 1], a[j + 2]) } });
    for (const l of c.lineas) {
      const co = lista(l.xyz);
      if (l.cerrada) co.push(co[0]);
      feats.push({ type: 'Feature', properties: props(l.attr), geometry: { type: 'LineString', coordinates: co } });
    }
    for (const p of c.poligonos) feats.push({ type: 'Feature', properties: props(p.attr), geometry: { type: 'Polygon', coordinates: p.anillos.map(lista) } });
    for (const t of c.textos) feats.push({ type: 'Feature', properties: props(t.attr, { texto: t.texto, altura: t.altura, giro: t.rot }), geometry: { type: 'Point', coordinates: pos(t.x, t.y, t.z) } });
    if (c.tin) avisos.push(`Superficie «${c.nombre}»: las superficies no se exportan a GeoJSON.`);
  }
  const texto = JSON.stringify({ type: 'FeatureCollection', features: feats });
  return { bytes: new TextEncoder().encode(texto), n: feats.length, avisos };
}
