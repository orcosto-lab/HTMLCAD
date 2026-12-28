// Exportación de las anotaciones de campo: un ZIP con
//   anotaciones.csv  (punto; código; nota; fecha; E; N; Z en el sistema elegido; lon; lat; altitud GPS; precisión; fotos)
//   anotaciones.dxf  (puntos con número y código, en el sistema elegido)
//   anotaciones.kmz  (Google Earth, con las fotos dentro y a la vista en cada punto)
//   anotaciones.kml + fotos/  (lo mismo, suelto)
import { escribirDxf } from '../escritores/dxf.js';
import { decimales, etiqueta } from '../nucleo/crs.js';
import { Capa } from '../nucleo/modelo.js';
import { escaparXml, fmt } from '../nucleo/texto.js';
import { crearZip } from '../nucleo/zip.js';
import { coordenadasEn, fechaNota, nombreNota } from './notas.js';

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/gif': 'gif' };
/** Fecha y hora locales «2026-12-14 10:31:30» (la de la nota se guarda en UTC). */
const fechaLocal = (f) => { const d = new Date(f); return isNaN(d) ? '' : d.toLocaleString('sv-SE'); };
export const nombreFoto = (n, k, f) => `${nombreNota(n)}_${k + 1}.${EXT[f.tipo] || (f.nombre?.match(/\.(\w+)$/)?.[1] || 'jpg').toLowerCase()}`;

/** notas: lista; crs: sistema de las coordenadas E/N; deGeo: WGS84 → crs (o null). */
export async function escribirNotas(notas, crs, deGeo) {
  const enc = new TextEncoder(), geo = crs.fam === 'geo', dec = decimales(crs);
  const avisos = [];
  const fotos = [];
  for (const n of notas) for (const [k, f] of (n.fotos || []).entries()) fotos.push({ nombre: 'fotos/' + nombreFoto(n, k, f), datos: new Uint8Array(await f.datos.arrayBuffer()), nota: n });
  const fotosDe = (n) => fotos.filter((f) => f.nota === n);

  // CSV (punto y coma: las notas llevan comas)
  const q = (v) => { const s = String(v ?? ''); return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const num = (v, d) => (Number.isFinite(v) ? fmt(v, d) : '');
  const csv = [['punto', 'codigo', 'nota', 'fecha', geo ? 'lon' : 'E', geo ? 'lat' : 'N', 'Z', 'sistema', 'lon_wgs84', 'lat_wgs84', 'altitud_gps', 'precision_m', 'origen', 'fotos'].join(';')];
  const capa = new Capa('ANOTACIONES', '#e0115f');
  let sinCoord = 0;
  for (const n of notas) {
    const p = coordenadasEn(n, crs, deGeo);
    if (!p) { sinCoord++; continue; }
    csv.push([nombreNota(n), n.codigo, n.texto, fechaLocal(n.fecha), num(p[0], dec), num(p[1], dec), num(p[2], 3), etiqueta(crs), num(n.lon, 9), num(n.lat, 9), num(n.alt, 2), num(n.precision, 1), n.origen === 'gps' ? 'GPS' : 'dibujo', fotosDe(n).map((f) => f.nombre).join(' ')].map(q).join(';'));
    capa.punto(p[0], p[1], p[2], { punto: nombreNota(n), codigo: n.codigo || '' });
  }
  if (sinCoord) avisos.push(`${sinCoord} anotación(es) sin coordenadas en ${etiqueta(crs)} no van en el CSV ni en el DXF.`);
  const dxf = escribirDxf([capa.cerrar()], { decimales: dec, numeros: true, codigos: true, altura: geo ? 0.00002 : 0.5 });

  // KML con las fotos
  const conGeo = notas.filter((n) => Number.isFinite(n.lon) && Number.isFinite(n.lat));
  if (conGeo.length < notas.length) avisos.push(`${notas.length - conGeo.length} anotación(es) tomadas en un dibujo sin sistema no van en el KML/KMZ.`);
  const kml = ['<?xml version="1.0" encoding="UTF-8"?>', '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Anotaciones de campo</name>',
    '<Style id="n"><IconStyle><color>ff5f11e0</color><scale>0.9</scale><Icon><href>http://maps.google.com/mapfiles/kml/paddle/red-circle.png</href></Icon></IconStyle></Style>'];
  for (const n of conGeo) {
    const d = [n.codigo && `<b>Código:</b> ${escaparXml(n.codigo)}`, n.texto && escaparXml(n.texto).replace(/\n/g, '<br>'), `<small>${escaparXml(fechaNota(n))}${n.origen === 'gps' ? ` · GPS ± ${Math.round(n.precision)} m` : ''}</small>`,
      ...fotosDe(n).map((f) => `<img src="${f.nombre}" width="480">`)].filter(Boolean).join('<br>');
    kml.push(`<Placemark><name>${escaparXml(nombreNota(n))}</name><styleUrl>#n</styleUrl><description><![CDATA[${d.replace(/]]>/g, ']]&gt;')}]]></description>${n.fecha ? `<TimeStamp><when>${escaparXml(n.fecha)}</when></TimeStamp>` : ''}<Point><coordinates>${fmt(n.lon, 9)},${fmt(n.lat, 9)}</coordinates></Point></Placemark>`);
  }
  kml.push('</Document></kml>');
  const kmlBytes = enc.encode(kml.join('\n'));
  const kmz = await crearZip([{ nombre: 'doc.kml', datos: kmlBytes }, ...fotos.filter((f) => conGeo.includes(f.nota))]);

  const bytes = await crearZip([
    { nombre: 'anotaciones.csv', datos: enc.encode('﻿' + csv.join('\r\n') + '\r\n') },
    { nombre: 'anotaciones.dxf', datos: dxf.bytes },
    { nombre: 'anotaciones.kmz', datos: kmz },
    { nombre: 'anotaciones.kml', datos: kmlBytes },
    ...fotos,
  ]);
  return { bytes, n: notas.length, fotos: fotos.length, avisos };
}
