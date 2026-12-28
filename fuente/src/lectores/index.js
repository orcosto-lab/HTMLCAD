// Reconocimiento del formato y reparto al lector adecuado.
import { leerDxf } from './dxf.js';
import { cajaRobusta, cajasDeCapa } from '../nucleo/encuadre.js';
import { esDwg, leerDwg } from './dwg.js';
import { leerGeoJson } from './geojson.js';
import { leerGpx } from './gpx.js';
import { leerKmlTexto, leerKmz } from './kml.js';
import { leerLandXml } from './landxml.js';
import { leerPuntos } from './puntos.js';
import { decodificar } from '../nucleo/texto.js';
import { nuevoArchivo } from '../nucleo/modelo.js';
import { esZip, leerZip } from '../nucleo/zip.js';
import { leerAsc, leerGeoTiff } from './raster.js';
import { archivoDeShapefiles } from './shp.js';
import { leerGml } from './gml.js';

export const EXTENSIONES = ['.txt', '.csv', '.dat', '.xyz', '.pnt', '.prn', '.asc', '.dwg', '.dxf', '.xml', '.landxml', '.geojson', '.json', '.kml', '.kmz', '.gpx', '.shp', '.dbf', '.shx', '.prj', '.cpg', '.zip', '.gml', '.tif', '.tiff', '.tfw'];
/** Archivos que acompañan a otro (mismo nombre): se leen junto a él. */
export const ACOMPAÑANTES = { '.shp': ['.dbf', '.prj', '.cpg', '.shx'], '.asc': ['.prj'], '.tif': ['.prj', '.tfw', '.tifw'], '.tiff': ['.prj', '.tfw', '.tiffw'] };
/** Dónde va cada acompañante en las opciones del lector (null: se reconoce pero no se lee, como el índice .shx). */
const CLAVE_ACOMPAÑANTE = { '.dbf': 'dbf', '.prj': 'prj', '.cpg': 'cpg', '.tfw': 'tfw', '.tifw': 'tfw', '.tiffw': 'tfw', '.shx': null };

// formatos previstos en fases posteriores (para dar un mensaje claro)
const PENDIENTES = { '.las': 'LAS (fase 5)', '.laz': 'LAZ (fase 5)', '.gsi': 'Leica GSI (fase 6)', '.sdr': 'Sokkia SDR (fase 6)', '.jxl': 'Trimble JobXML (fase 6)' };

/** Archivos auxiliares de otros programas (índices espaciales, metadatos, pirámides): se pasan por alto. */
const AUXILIARES = ['.sbn', '.sbx', '.qix', '.qmd', '.fix', '.atx', '.ain', '.aih', '.ixs', '.mxs', '.ovr', '.rrd', '.aux'];

export const ext = (n) => { const m = /\.[^.\\/]+$/.exec(n || ''); return m ? m[0].toLowerCase() : ''; };

/** Tipo de un archivo por su nombre y sus primeros bytes: { tipo, pendiente? } */
export function detectar(nombre, cabecera) {
  const e = ext(nombre);
  const u8 = cabecera instanceof Uint8Array ? cabecera : new Uint8Array(cabecera);
  const ini = new TextDecoder('windows-1252').decode(u8.subarray(0, 4096));
  if (ini.startsWith('AutoCAD Binary DXF')) return { tipo: 'dxf' };
  if (esDwg(u8) || (e === '.dwg' && !u8.length)) return { tipo: 'dwg' };
  if (PENDIENTES[e]) return { tipo: 'pendiente', pendiente: PENDIENTES[e] };
  // la extensión manda: el .shx, el .sbn y el .sbx llevan la misma marca que el .shp, y un .ovr es un TIFF
  if (AUXILIARES.includes(e) || /\.(shp|tiff?|asc|img|vrt|aux)\.xml$/i.test(nombre || '')) return { tipo: 'auxiliar' };
  if (e in CLAVE_ACOMPAÑANTE) return { tipo: 'acompañante' };
  if (e === '.shp' || (u8.length >= 4 && u8[0] === 0 && u8[1] === 0 && u8[2] === 0x27 && u8[3] === 0x0A)) return { tipo: 'shp' };
  if (e === '.tif' || e === '.tiff' || (u8.length >= 4 && ((u8[0] === 0x49 && u8[1] === 0x49 && (u8[2] === 42 || u8[2] === 43)) || (u8[0] === 0x4D && u8[1] === 0x4D && (u8[3] === 42 || u8[3] === 43))))) return { tipo: 'tiff' };
  if (e === '.zip') return { tipo: 'zip' };
  if (e === '.kmz' || (esZip(u8) && e !== '.zip')) return { tipo: 'kmz' };
  if (/<LandXML[\s>]/.test(ini)) return { tipo: 'landxml' };
  if (/<kml[\s>]/.test(ini)) return { tipo: 'kml' };
  if (/<gpx[\s>]/.test(ini)) return { tipo: 'gpx' };
  if (e === '.gml' || /<(\w+:)?FeatureCollection[\s>]/.test(ini) && /opengis\.net\/gml/.test(ini)) return { tipo: 'gml' };
  if (e === '.dxf' || /^\s*0\s*\r?\n\s*SECTION/.test(ini) || /^\s*999\s*\r?\n/.test(ini)) return { tipo: 'dxf' };
  if (e === '.geojson' || e === '.json' || /^\s*\{\s*"type"\s*:/.test(ini)) return { tipo: 'geojson' };
  if (e === '.asc' && /^\s*ncols\b/i.test(ini)) return { tipo: 'asc' };
  if (['.txt', '.csv', '.dat', '.xyz', '.pnt', '.prn', '.asc'].includes(e)) return { tipo: 'puntos' };
  // sin extensión conocida: ¿texto con números en columnas?
  if (/^[\s\d.,;:\-+eE\t|A-Za-z_"'#/()ñÑáéíóúÁÉÍÓÚ]*$/.test(ini.slice(0, 1000)) && /\d+[.,]\d+/.test(ini)) return { tipo: 'puntos' };
  return { tipo: 'desconocido' };
}

/**
 * Reúne los acompañantes de cada archivo con el mismo nombre (.dbf, .prj y .cpg de un .shp, .prj de un .asc, .tfw de
 * un .tif…). Sirve para los archivos sueltos y para los de un ZIP. entradas: [{ nombre, leer() → Uint8Array }].
 * Devuelve { extras: Map(entrada → { dbf?, prj?, cpg?, tfw? }), usados: Set(entradas que acompañan a otra) }.
 */
export async function agruparAcompañantes(entradas) {
  const base = (n) => n.slice(0, n.length - ext(n).length).toLowerCase();
  const extras = new Map(), usados = new Set();
  for (const x of entradas) {
    const quiere = ACOMPAÑANTES[ext(x.nombre)]; if (!quiere) continue;
    const ex = {};
    for (const y of entradas) {
      const e = ext(y.nombre);
      if (y === x || !quiere.includes(e) || base(y.nombre) !== base(x.nombre)) continue;
      usados.add(y);
      const k = CLAVE_ACOMPAÑANTE[e]; if (!k) continue;
      const d = await y.leer();
      ex[k] = k === 'dbf' ? d : decodificar(d, 'windows-1252').texto; // .prj, .cpg y .tfw son texto ASCII
    }
    extras.set(x, ex);
  }
  return { extras, usados };
}

/** Lee un archivo completo. opciones: las del cuadro de puntos (tipo 'puntos'); rec: el motor de DWG (tipo 'dwg'). */
export async function leer(tipo, nombre, bytes, opciones, rec) {
  const a = await leerSegun(tipo, nombre, bytes, opciones, rec);
  avisarSueltos(a);
  return a;
}

/** Aviso de los elementos muy alejados del resto del dibujo, que el encuadre no tiene en cuenta. */
export function avisarSueltos(a) {
  const { fuera } = cajaRobusta(a.capas.map((c) => cajasDeCapa(c)));
  const n = fuera.reduce((s, x) => s + x, 0);
  if (!n) return;
  const capas = a.capas.map((c, i) => [c.nombre, fuera[i]]).filter(([, k]) => k).sort((x, y) => y[1] - x[1]);
  const lista = capas.slice(0, 5).map(([c, k]) => `${c} (${k})`).join(', ') + (capas.length > 5 ? ` y ${capas.length - 5} más` : '');
  a.avisos.push(n === 1
    ? `1 elemento está muy lejos del resto del dibujo (capa ${lista}). Se dibuja, pero el encuadre no lo tiene en cuenta. Suele ser un objeto copiado o movido por error, por ejemplo con el punto base en 0,0.`
    : `${n} elementos están muy lejos del resto del dibujo (capas: ${lista}). Se dibujan, pero el encuadre no los tiene en cuenta. Suelen ser objetos copiados o movidos por error, por ejemplo con el punto base en 0,0.`);
}

async function leerSegun(tipo, nombre, bytes, opciones, rec) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const texto = () => decodificar(u8).texto;
  switch (tipo) {
    case 'dxf': return leerDxf(u8, nombre);
    case 'dwg': return leerDwg(u8, nombre, rec);
    case 'landxml': return leerLandXml(texto(), nombre);
    case 'kml': return leerKmlTexto(texto(), nombre);
    case 'kmz': return leerKmz(u8, nombre);
    case 'gpx': return leerGpx(texto(), nombre);
    case 'geojson': return leerGeoJson(texto(), nombre);
    case 'asc': return leerAsc(u8, nombre, opciones?.extra?.prj);
    case 'tiff': return leerGeoTiff(u8, nombre, rec, opciones?.extra);
    case 'shp': return archivoDeShapefiles([{ nombre: nombre.replace(/\.[^.]*$/, ''), shp: u8, ...opciones?.extra }], nombre);
    case 'gml': return leerGml(texto(), nombre);
    case 'zip': return leerZipSig(u8, nombre);
    case 'puntos': return leerPuntos(decodificar(u8, opciones?.codificacion).texto, nombre, opciones);
    default: throw new Error('Formato no reconocido.');
  }
}

/** ZIP con Shapefiles (con sus .dbf, .prj…) o GML de Catastro (las descargas por municipio vienen así). */
async function leerZipSig(u8, nombre) {
  const ents = leerZip(u8).filter((x) => !/\/$/.test(x.nombre) && !/(^|\/)__MACOSX\//.test(x.nombre));
  const { extras } = await agruparAcompañantes(ents);
  const shps = [];
  for (const x of ents) {
    if (ext(x.nombre) !== '.shp') continue;
    shps.push({ nombre: x.nombre.slice(0, -4).replace(/^.*\//, ''), shp: await x.leer(), ...extras.get(x) });
  }
  const gmls = ents.filter((x) => ext(x.nombre) === '.gml');
  if (!shps.length && !gmls.length) throw new Error('El ZIP no contiene Shapefiles (.shp) ni GML.');
  const partes = [];
  if (shps.length) partes.push(archivoDeShapefiles(shps, nombre));
  for (const g of gmls) {
    const a = leerGml(decodificar(await g.leer()).texto, g.nombre);
    if (gmls.length > 1 || shps.length) a.capas.forEach((c) => { c.nombre = g.nombre.replace(/^.*\//, '').replace(/\.gml$/i, '') + ' · ' + c.nombre; });
    partes.push(a);
  }
  if (partes.length === 1) return { ...partes[0], nombre };
  const crs = partes.find((p) => p.crs && p.crs.fam !== 'local')?.crs;
  return nuevoArchivo(nombre, 'ZIP (' + [...new Set(partes.map((p) => p.formato))].join(', ') + ')', crs, partes.flatMap((p) => p.capas), partes.flatMap((p) => p.avisos));
}
