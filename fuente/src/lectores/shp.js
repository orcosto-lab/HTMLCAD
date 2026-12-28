// Shapefile (ESRI): geometría del .shp, atributos del .dbf, sistema del .prj y codificación del .cpg.
// Se abren juntos (los archivos con el mismo nombre) o dentro de un .zip.
import { deTexto } from '../nucleo/crs.js';
import { decodificador, esUtf8 } from '../nucleo/texto.js';
import { nuevoArchivo, PALETA } from '../nucleo/modelo.js';

const TIPOS = { 0: 'nulo', 1: 'punto', 3: 'línea', 5: 'polígono', 8: 'multipunto', 11: 'punto', 13: 'línea', 15: 'polígono', 18: 'multipunto', 21: 'punto', 23: 'línea', 25: 'polígono', 28: 'multipunto', 31: 'multiparche' };
const conZ = (t) => t === 11 || t === 13 || t === 15 || t === 18;

/** Codificación de los textos del .dbf: la del .cpg, la del byte de idioma o, si no, UTF-8 si es válido. */
export function codificacionDbf(cpg, ldid) {
  const c = String(cpg || '').trim().toUpperCase();
  if (c) {
    if (/UTF-?8|65001/.test(c)) return 'utf-8';
    if (/1252|ANSI/.test(c)) return 'windows-1252';
    if (/8859-?1\b|LATIN1/.test(c)) return 'iso-8859-1';
    if (/8859-?15/.test(c)) return 'iso-8859-15';
    if (/850/.test(c)) return 'ibm850';
    if (/437/.test(c)) return 'ibm437';
    if (decodificador(c.toLowerCase())) return c.toLowerCase();
  }
  const L = { 0x01: 'ibm437', 0x02: 'ibm850', 0x03: 'windows-1252', 0x57: 'windows-1252', 0x58: 'windows-1252', 0x59: 'windows-1252', 0x4D: 'windows-1252' };
  return L[ldid] || null; // null: probar UTF-8 y, si no vale, Windows-1252
}

/** Lee un .dbf: { campos: [{ nombre, tipo, dec }], filas: [objeto] }. */
export function leerDbf(u8, cpg) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const n = dv.getUint32(4, true), lc = dv.getUint16(8, true), lr = dv.getUint16(10, true);
  const cod = codificacionDbf(cpg, u8[29]);
  const campos = [];
  for (let p = 32; p + 32 <= lc && u8[p] !== 0x0D; p += 32) {
    let fin = p; while (fin < p + 11 && u8[fin]) fin++;
    campos.push({ nombre: new TextDecoder('windows-1252').decode(u8.subarray(p, fin)).trim(), tipo: String.fromCharCode(u8[p + 11]), lon: u8[p + 16], dec: u8[p + 17] });
  }
  // decodificador de textos: si no se sabe la codificación, UTF-8 si todo el bloque de datos lo es
  const dec = decodificador(cod || (esUtf8(u8.subarray(lc, lc + n * lr)) ? 'utf-8' : 'windows-1252'));
  const filas = [];
  for (let i = 0; i < n; i++) {
    const p0 = lc + i * lr;
    if (p0 + lr > u8.length) break;
    if (u8[p0] === 0x2A) { filas.push(null); continue; } // borrado
    const f = {};
    let p = p0 + 1;
    for (const c of campos) {
      const crudo = dec.decode(u8.subarray(p, p + c.lon)).replace(/\0+$/, '').trim();
      p += c.lon;
      if (c.tipo === 'L') f[c.nombre] = /^[YyTt]/.test(crudo) ? 'sí' : /^[NnFf]/.test(crudo) ? 'no' : '';
      else if (c.tipo === 'D' && /^\d{8}$/.test(crudo)) f[c.nombre] = `${crudo.slice(6, 8)}/${crudo.slice(4, 6)}/${crudo.slice(0, 4)}`;
      else if ((c.tipo === 'N' || c.tipo === 'F') && crudo) { const v = Number(crudo); f[c.nombre] = isFinite(v) ? String(v) : crudo; }
      else f[c.nombre] = crudo;
    }
    filas.push(f);
  }
  return { campos, filas };
}

/** Área con signo de un anillo plano [x,y,z,…] (negativa = sentido horario, exterior en Shapefile). */
function areaAnillo(a) {
  let s = 0;
  for (let i = 0, n = a.length - 3; i < n; i += 3) s += a[i] * a[i + 4] - a[i + 3] * a[i + 1];
  return s / 2;
}

/**
 * Lee un Shapefile. f: { shp: Uint8Array, dbf?: Uint8Array, prj?: string, cpg?: string }.
 * Devuelve las capas (una por Shapefile) y los avisos; leerShapefile las envuelve en un archivo.
 */
export function capasDeShapefile(f, nombreCapa, indiceColor = 0) {
  const u8 = f.shp, dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), avisos = [];
  if (u8.length < 100 || dv.getInt32(0, false) !== 9994) throw new Error(`«${nombreCapa}.shp» no es un Shapefile válido.`);
  const tipoArch = dv.getInt32(32, true);
  if (tipoArch === 31) throw new Error(`«${nombreCapa}.shp» es de tipo multiparche (3D), que no se admite.`);
  const dbf = f.dbf ? leerDbf(f.dbf, f.cpg) : null;
  if (!f.dbf) avisos.push(`«${nombreCapa}»: sin el .dbf no hay atributos. Abre el .shp junto con su .dbf (mismo nombre) o un .zip con los dos.`);
  const capa = { nombre: nombreCapa, color: PALETA[indiceColor % PALETA.length], visible: true, p: [], pa: [], lineas: [], poligonos: [] };
  let p = 100, k = 0, nulos = 0, raros = 0;
  const L = Math.min(u8.length, dv.getInt32(24, false) * 2);
  while (p + 8 <= L) {
    const lon = dv.getInt32(p + 4, false) * 2, c = p + 8;
    p = c + lon;
    if (p > u8.length) { avisos.push(`«${nombreCapa}.shp» está cortado: se lee hasta donde llega.`); break; }
    const t = dv.getInt32(c, true), attr = dbf ? dbf.filas[k] ?? null : null;
    k++;
    if (t === 0) { nulos++; continue; }
    if (!TIPOS[t] || t === 31) { raros++; continue; }
    if (t === 1 || t === 11 || t === 21) {
      capa.p.push(dv.getFloat64(c + 4, true), dv.getFloat64(c + 12, true), t === 11 ? dv.getFloat64(c + 20, true) : NaN);
      capa.pa.push(attr);
      continue;
    }
    if (t === 8 || t === 18 || t === 28) {
      const n = dv.getInt32(c + 36, true), zs = c + 40 + n * 16 + 16;
      for (let i = 0; i < n; i++) { capa.p.push(dv.getFloat64(c + 40 + i * 16, true), dv.getFloat64(c + 48 + i * 16, true), t === 18 ? dv.getFloat64(zs + i * 8, true) : NaN); capa.pa.push(attr); }
      continue;
    }
    // líneas y polígonos: partes con sus puntos; la Z va detrás de los XY
    const np = dv.getInt32(c + 36, true), n = dv.getInt32(c + 40, true);
    const partes = [];
    for (let i = 0; i < np; i++) partes.push(dv.getInt32(c + 44 + i * 4, true));
    const xy = c + 44 + np * 4, zs = xy + n * 16 + 16;
    const parte = (i) => {
      const a = partes[i], b = i + 1 < np ? partes[i + 1] : n, o = new Float64Array((b - a) * 3);
      for (let j = a; j < b; j++) {
        o[(j - a) * 3] = dv.getFloat64(xy + j * 16, true); o[(j - a) * 3 + 1] = dv.getFloat64(xy + j * 16 + 8, true);
        o[(j - a) * 3 + 2] = conZ(t) ? dv.getFloat64(zs + j * 8, true) : NaN;
      }
      return o;
    };
    if (t === 3 || t === 13 || t === 23) {
      for (let i = 0; i < np; i++) { const o = parte(i); if (o.length >= 6) capa.lineas.push({ xyz: o, cerrada: false, attr }); }
    } else {
      // polígonos: cada anillo en sentido horario abre uno nuevo; los antihorarios son sus huecos
      // (si ninguno va en sentido horario, el archivo no sigue la norma y cada anillo es un polígono)
      let actual = null;
      const an = []; for (let i = 0; i < np; i++) { const o = parte(i); if (o.length >= 9) an.push([o, areaAnillo(o) < 0]); }
      const normal = an.some(([, h]) => h);
      for (const [o, horario] of an) {
        if (!actual || horario || !normal) { actual = { anillos: [o], attr }; capa.poligonos.push(actual); } else actual.anillos.push(o);
      }
    }
  }
  if (nulos) avisos.push(`«${nombreCapa}»: ${nulos} registro(s) sin geometría.`);
  if (raros) avisos.push(`«${nombreCapa}»: ${raros} registro(s) de un tipo no admitido.`);
  if (dbf && dbf.filas.length !== k) avisos.push(`«${nombreCapa}»: el .dbf tiene ${dbf.filas.length} registros y el .shp ${k}; los atributos se emparejan por orden.`);
  const hayAttr = capa.pa.some(Boolean);
  const cerrada = {
    nombre: capa.nombre, color: capa.color, visible: true,
    puntos: { xyz: Float64Array.from(capa.p), attr: hayAttr ? capa.pa : null },
    lineas: capa.lineas, poligonos: capa.poligonos, textos: [], tin: null,
  };
  return { capa: cerrada, avisos, crs: f.prj ? deTexto(f.prj) : null, sinPrj: !f.prj, tipo: TIPOS[tipoArch] || '?' };
}

/** Archivo a partir de uno o varios Shapefiles: [{ nombre, shp, dbf, prj, cpg }]. */
export function archivoDeShapefiles(lista, nombreArchivo) {
  const capas = [], avisos = [];
  let crs = null, distinto = false, sinPrj = 0, desconocido = 0;
  lista.forEach((f, i) => {
    const r = capasDeShapefile(f, f.nombre, i);
    capas.push(r.capa); avisos.push(...r.avisos);
    if (r.sinPrj) sinPrj++;
    else if (!r.crs) desconocido++;
    else if (crs && JSON.stringify(crs) !== JSON.stringify(r.crs)) distinto = true;
    else crs = crs || r.crs;
  });
  if (sinPrj) avisos.push(sinPrj === lista.length ? 'Sin archivo .prj: el sistema de coordenadas no se sabe. Elígelo con el botón del sistema del archivo.' : `${sinPrj} Shapefile(s) sin .prj: se asume el sistema de los demás.`);
  if (desconocido) avisos.push('El .prj no corresponde a un sistema conocido: elígelo a mano.');
  if (distinto) avisos.push('Los Shapefiles del ZIP tienen sistemas distintos: se usa el del primero.');
  return nuevoArchivo(nombreArchivo, 'Shapefile', crs, capas.filter((c) => c.puntos.xyz.length || c.lineas.length || c.poligonos.length), avisos);
}
