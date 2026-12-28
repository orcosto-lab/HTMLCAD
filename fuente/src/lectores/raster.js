// Rásteres: MDT en malla regular (ESRI ASCII Grid y GeoTIFF de una banda) y ortofotos en GeoTIFF.
// Un MDT se convierte en una superficie (TIN) aligerada para dibujarla; la malla completa se guarda en la capa
// (capa.malla) para dar la cota exacta al tocar y para las curvas de nivel. Una ortofoto es una capa con
// capa.imagen: se dibuja de fondo y no se exporta.
import { deEpsg, deTexto } from '../nucleo/crs.js';
import { nuevoArchivo } from '../nucleo/modelo.js';

/** Vértices como máximo del TIN que se dibuja (la malla completa se conserva aparte). */
export const MAX_VERTICES = 1_000_000;
/** Celdas como máximo de la malla que se guarda (unos 200 MB); una mayor se lee reducida, con aviso. */
export const LIMITE = { celdas: 50_000_000 }; // objeto para que las pruebas puedan bajarlo
/** Lado máximo de la imagen de una ortofoto (textura). */
export const MAX_IMAGEN = 4096;

const COLOR_MDT = '#8d6e63';

/**
 * Malla: { nc, nr, x0, y0, dx, dy, z } con (x0, y0) el centro de la celda de arriba a la izquierda, filas hacia
 * el sur (y = y0 - fila·dy) y z: Float32Array (NaN = sin dato), fila a fila.
 * Devuelve la capa: TIN aligerado (una de cada «paso» filas y columnas) y la malla completa.
 */
export function capaDeMalla(m, nombre, color = COLOR_MDT) {
  const { nc, nr, x0, y0, dx, dy, z } = m;
  let validas = 0;
  for (let i = 0; i < z.length; i++) if (z[i] === z[i]) validas++;
  const paso = Math.max(1, Math.ceil(Math.sqrt(validas / MAX_VERTICES)));
  const filas = muestras(nr, paso), cols = muestras(nc, paso);
  const idx = new Int32Array(filas.length * cols.length).fill(-1);
  const xyz = [];
  let n = 0;
  for (let a = 0; a < filas.length; a++) {
    const r = filas[a];
    for (let b = 0; b < cols.length; b++) {
      const c = cols[b], v = z[r * nc + c];
      if (v !== v) continue;
      idx[a * cols.length + b] = n++;
      xyz.push(x0 + c * dx, y0 - r * dy, v);
    }
  }
  const tri = [];
  const W = cols.length;
  for (let a = 0; a + 1 < filas.length; a++) {
    for (let b = 0; b + 1 < W; b++) {
      const p = idx[a * W + b], q = idx[a * W + b + 1], s = idx[(a + 1) * W + b], t = idx[(a + 1) * W + b + 1];
      // dos triángulos por celda; si falta un vértice, el que forman los otros tres
      const hay = (p >= 0) + (q >= 0) + (s >= 0) + (t >= 0);
      if (hay === 4) tri.push(p, s, q, q, s, t);
      else if (hay === 3) tri.push(...[p, s, t, q].filter((v) => v >= 0));
    }
  }
  return {
    nombre, color, visible: true,
    puntos: { xyz: new Float64Array(0), attr: null }, lineas: [], poligonos: [], textos: [],
    tin: { xyz: Float64Array.from(xyz), tri: Uint32Array.from(tri) },
    malla: { nc, nr, x0, y0, dx, dy, z, paso },
  };
}
const muestras = (n, paso) => { const o = []; for (let i = 0; i < n; i += paso) o.push(i); if (o[o.length - 1] !== n - 1) o.push(n - 1); return o; };

/** Cota de la malla en (x, y), interpolada entre los cuatro centros de celda más próximos (NaN fuera). */
export function cotaEnMalla(m, x, y) {
  const fc = (x - m.x0) / m.dx, fr = (m.y0 - y) / m.dy;
  if (fc < -0.5 || fr < -0.5 || fc > m.nc - 0.5 || fr > m.nr - 0.5) return NaN;
  const c0 = Math.max(0, Math.min(m.nc - 1, Math.floor(fc))), r0 = Math.max(0, Math.min(m.nr - 1, Math.floor(fr)));
  const c1 = Math.min(m.nc - 1, c0 + 1), r1 = Math.min(m.nr - 1, r0 + 1);
  const u = Math.max(0, Math.min(1, fc - c0)), v = Math.max(0, Math.min(1, fr - r0));
  const Z = m.z, a = Z[r0 * m.nc + c0], b = Z[r0 * m.nc + c1], c = Z[r1 * m.nc + c0], d = Z[r1 * m.nc + c1];
  if (a === a && b === b && c === c && d === d) return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  // junto a un hueco: la celda válida más cercana
  const cand = [[a, u + v], [b, 1 - u + v], [c, u + 1 - v], [d, 2 - u - v]].filter(([w]) => w === w).sort((p, q) => p[1] - q[1]);
  return cand.length ? cand[0][0] : NaN;
}

/** Factor de reducción (1 de cada f filas y columnas) para no pasar de LIMITE.celdas. */
const reduccion = (nc, nr) => Math.max(1, Math.ceil(Math.sqrt((nc * nr) / LIMITE.celdas)));
const avisoReduccion = (nc, nr, f) => `MDT de ${nc.toLocaleString('es-ES')} × ${nr.toLocaleString('es-ES')} celdas, demasiado grande para el navegador: se lee 1 de cada ${f} filas y columnas (la cota y las curvas usan esa malla reducida). Para la resolución completa, recórtalo antes en QGIS o con GDAL.`;

const avisoPaso = (m, paso) => (paso > 1
  ? `Malla de ${m.nc.toLocaleString('es-ES')} × ${m.nr.toLocaleString('es-ES')} celdas: se dibuja una de cada ${paso} filas y columnas para que la vista vaya fluida. La cota al tocar, al medir y las curvas de nivel usan la malla completa.`
  : null);

function archivoDeMalla(m, nombreArchivo, formato, crs, avisos) {
  const capa = capaDeMalla(m, nombreArchivo.replace(/\.[^.]*$/, ''));
  const a = avisoPaso(m, capa.malla.paso);
  if (a) avisos.push(a);
  let zmin = Infinity, zmax = -Infinity, sin = 0;
  for (const v of m.z) { if (v !== v) { sin++; continue; } if (v < zmin) zmin = v; if (v > zmax) zmax = v; }
  if (!isFinite(zmin)) throw new Error('La malla no tiene ninguna celda con cota.');
  return nuevoArchivo(nombreArchivo, formato, crs, [capa], avisos, { celdas: m.nc * m.nr, sinDato: sin, paso: m.dx, zmin, zmax });
}

// ---------- ESRI ASCII Grid ----------

/** Lee un ESRI ASCII Grid (.asc). prj: texto del .prj que lo acompaña, si lo hay. */
export function leerAsc(u8, nombreArchivo, prj) {
  const L = u8.length;
  let p = 0;
  const cab = {};
  // cabecera: pares «clave valor» hasta la primera línea que empieza por un número
  for (;;) {
    while (p < L && (u8[p] === 32 || u8[p] === 9 || u8[p] === 10 || u8[p] === 13)) p++;
    if (p >= L) break;
    const c = u8[p];
    if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122))) break;
    let q = p; while (q < L && u8[q] !== 10 && u8[q] !== 13) q++;
    const [k, v] = new TextDecoder().decode(u8.subarray(p, q)).trim().split(/\s+/);
    cab[k.toLowerCase()] = parseFloat(v);
    p = q;
  }
  const nc = cab.ncols, nr = cab.nrows;
  if (!(nc > 0 && nr > 0)) throw new Error('ESRI ASCII Grid sin ncols o nrows.');
  const dx = cab.cellsize ?? cab.dx, dy = cab.cellsize ?? cab.dy;
  if (!(dx > 0 && dy > 0)) throw new Error('ESRI ASCII Grid sin tamaño de celda (cellsize).');
  const centro = cab.xllcenter !== undefined;
  const xll = centro ? cab.xllcenter : cab.xllcorner + dx / 2, yll = centro ? cab.yllcenter : cab.yllcorner + dy / 2;
  if (!isFinite(xll) || !isFinite(yll)) throw new Error('ESRI ASCII Grid sin esquina (xllcorner/yllcorner).');
  const nodata = cab.nodata_value;
  // el NODATA de la cabecera y el de las celdas se leen con métodos distintos y pueden diferir en el último
  // decimal: se comparan con tolerancia relativa; además, como en GeoTIFF, un valor < -1e30 nunca es una cota
  const tolNd = isFinite(nodata) ? Math.max(Math.abs(nodata) * 1e-7, 1e-9) : 0;
  const dato = (v) => ((isFinite(nodata) && Math.abs(v - nodata) <= tolNd) || v < -1e30 ? NaN : v);
  // una malla enorme se lee tomando 1 de cada f filas y columnas
  const f = reduccion(nc, nr), nc2 = Math.ceil(nc / f), nr2 = Math.ceil(nr / f);
  const z = new Float32Array(nc2 * nr2);
  let k = 0, leidos = 0;
  // números a mano: un MDT05 tiene decenas de millones de valores
  while (leidos < nc * nr && p < L) {
    let c = u8[p];
    if (c === 32 || c === 9 || c === 10 || c === 13 || c === 44) { p++; continue; }
    let neg = false;
    if (c === 45) { neg = true; c = u8[++p]; } else if (c === 43) c = u8[++p];
    let ent = 0, frac = 0, div = 1, hay = false;
    while (c >= 48 && c <= 57) { ent = ent * 10 + (c - 48); c = u8[++p]; hay = true; }
    if (c === 46) { c = u8[++p]; while (c >= 48 && c <= 57) { frac = frac * 10 + (c - 48); div *= 10; c = u8[++p]; hay = true; } }
    let v = ent + frac / div;
    if (c === 101 || c === 69) {
      c = u8[++p]; let en = false; if (c === 45) { en = true; c = u8[++p]; } else if (c === 43) c = u8[++p];
      let e = 0; while (c >= 48 && c <= 57) { e = e * 10 + (c - 48); c = u8[++p]; }
      v *= 10 ** (en ? -e : e);
    }
    if (!hay) throw new Error(`ESRI ASCII Grid: valor no numérico tras ${leidos} celdas.`);
    if (neg) v = -v;
    if (f === 1) z[k++] = dato(v);
    else { const fila = Math.floor(leidos / nc), col = leidos - fila * nc; if (fila % f === 0 && col % f === 0) z[(fila / f) * nc2 + col / f] = dato(v); }
    leidos++;
  }
  const avisos = [];
  if (leidos < nc * nr) {
    avisos.push(`El archivo trae ${leidos.toLocaleString('es-ES')} valores de ${(nc * nr).toLocaleString('es-ES')}: el resto queda sin dato.`);
    if (f === 1) z.fill(NaN, k); else for (let i = leidos; i < nc * nr; i++) { const fila = Math.floor(i / nc), col = i - fila * nc; if (fila % f === 0 && col % f === 0) z[(fila / f) * nc2 + col / f] = NaN; }
  }
  if (f > 1) avisos.push(avisoReduccion(nc, nr, f));
  const crs = prj ? deTexto(prj) : null;
  if (prj && !crs) avisos.push('El .prj no corresponde a un sistema conocido: elígelo a mano.');
  const m = { nc: nc2, nr: nr2, x0: xll, y0: yll + (nr - 1) * dy, dx: dx * f, dy: dy * f, z };
  return archivoDeMalla(m, nombreArchivo, 'MDT ESRI ASCII Grid', crs, avisos);
}

// ---------- GeoTIFF ----------

let geotiff = null;
/** Carga geotiff.js: en Node viene ya importado (rec.geotiff); en el navegador, su código en rec.codigo. */
async function obtenerGeoTiff(rec) {
  if (rec?.geotiff) return rec.geotiff;
  if (geotiff) return geotiff;
  if (!rec?.codigo) throw new Error('Este HTML no incluye el lector de GeoTIFF.');
  const url = URL.createObjectURL(new Blob([rec.codigo], { type: 'text/javascript' }));
  try { geotiff = await import(/* @vite-ignore */ url); } finally { URL.revokeObjectURL(url); }
  return geotiff;
}

/** Archivo de mundo (.tfw): A, D, B, E, C, F → { x0, y0 (centro del píxel 0,0), dx, dy } o null si gira. */
function leerTfw(t) {
  const v = String(t || '').trim().split(/\s+/).map(Number);
  if (v.length < 6 || !v.every(isFinite)) return null;
  if (Math.abs(v[1]) > 1e-12 || Math.abs(v[2]) > 1e-12) return { gira: true };
  return { x0: v[4], y0: v[5], dx: v[0], dy: -v[3] };
}

/**
 * Lee un GeoTIFF. Una banda con cotas → MDT; color (RGB, YCbCr, paleta) o gris de 8 bits → ortofoto.
 * extra: { prj, tfw } de los archivos que lo acompañan.
 */
export async function leerGeoTiff(u8, nombreArchivo, rec, extra = {}) {
  const G = await obtenerGeoTiff(rec);
  const buf = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
  let tiff;
  try { tiff = await G.fromArrayBuffer(buf); } catch (e) { throw new Error('No es un TIFF válido: ' + (e?.message || e)); }
  const im = await tiff.getImage();
  const w = im.getWidth(), h = im.getHeight(), spp = im.getSamplesPerPixel(), bps = im.getBitsPerSample(0);
  const fd = im.fileDirectory, val = (k) => (fd.getValue ? fd.getValue(k) : fd[k]);
  const fot = val('PhotometricInterpretation'), formato = (val('SampleFormat') || [1])[0];
  const avisos = [];

  // georreferencia: claves GeoTIFF y, si no las hay, el .tfw
  let geo = null;
  const mt = val('ModelTransformation');
  if (mt && (Math.abs(mt[1]) > 1e-12 || Math.abs(mt[4]) > 1e-12)) throw new Error('El GeoTIFF está girado respecto a la cuadrícula: no se admite.');
  try {
    const [ox, oy] = im.getOrigin(), [rx, ry] = im.getResolution();
    const area = im.pixelIsArea();
    geo = { x0: ox + (area ? rx / 2 : 0), y0: oy + (area ? ry / 2 : 0), dx: rx, dy: -ry };
  } catch { /* sin claves */ }
  if (!geo && extra.tfw) {
    const t = leerTfw(extra.tfw);
    if (t?.gira) throw new Error('El archivo de mundo (.tfw) gira la imagen: no se admite.');
    geo = t;
  }
  if (!geo) throw new Error('El TIFF no está georreferenciado (ni claves GeoTIFF ni archivo .tfw).');
  if (!(geo.dx > 0 && geo.dy > 0)) throw new Error('Tamaño de píxel no válido en la georreferencia.');

  let crs = null;
  const gk = im.getGeoKeys?.() || {};
  const epsg = gk.ProjectedCSTypeGeoKey > 0 && gk.ProjectedCSTypeGeoKey < 32767 ? gk.ProjectedCSTypeGeoKey : gk.GTModelTypeGeoKey === 2 ? gk.GeographicTypeGeoKey : 0;
  if (epsg) crs = deEpsg(epsg);
  if (!crs && extra.prj) crs = deTexto(extra.prj);
  if (!crs && gk.GTCitationGeoKey) crs = deTexto(gk.GTCitationGeoKey);
  if (!crs && (epsg || extra.prj)) avisos.push(`Sistema de coordenadas no reconocido (${epsg ? 'EPSG:' + epsg : 'según su .prj'}): elígelo a mano.`);

  const esImagen = spp >= 3 || fot === 3 || (spp === 1 && bps === 8 && formato === 1 && fot !== undefined && fot <= 1 && !im.getGDALNoData?.());
  const base = nombreArchivo.replace(/\.[^.]*$/, '');
  if (esImagen) {
    const k = Math.min(1, MAX_IMAGEN / Math.max(w, h));
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
    const rgb = await im.readRGB({ width: W, height: H, interleave: true, enableAlpha: true });
    const canales = rgb.length / (W * H);
    let rgba = rgb;
    if (canales !== 4) {
      rgba = new Uint8Array(W * H * 4);
      for (let i = 0, j = 0; i < W * H; i++, j += canales) { rgba[i * 4] = rgb[j]; rgba[i * 4 + 1] = rgb[j + 1]; rgba[i * 4 + 2] = rgb[j + 2]; rgba[i * 4 + 3] = 255; }
    } else if (!(rgba instanceof Uint8Array)) rgba = Uint8Array.from(rgba);
    // «sin dato» declarado (p. ej. 0 en los bordes negros): transparente, como el canal alfa
    const ndI = im.getGDALNoData?.();
    let transparente = false;
    if (ndI !== null && ndI !== undefined && isFinite(ndI)) for (let i = 0; i < rgba.length; i += 4) if (rgba[i] === ndI && rgba[i + 1] === ndI && rgba[i + 2] === ndI) rgba[i + 3] = 0;
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 128) { transparente = true; break; }
    if (k < 1) avisos.push(`Ortofoto de ${w} × ${h} píxeles: se muestra reducida a ${W} × ${H}.`);
    const x0 = geo.x0 - geo.dx / 2, y1 = geo.y0 + geo.dy / 2;
    const capa = {
      nombre: base, color: '#9e9e9e', visible: true,
      puntos: { xyz: new Float64Array(0), attr: null }, lineas: [], poligonos: [], textos: [], tin: null,
      imagen: { ancho: W, alto: H, rgba, caja: [x0, y1 - h * geo.dy, x0 + w * geo.dx, y1], pixel: geo.dx, transparente },
    };
    return nuevoArchivo(nombreArchivo, 'GeoTIFF (ortofoto)', crs, [capa], avisos, { ancho: w, alto: h, pixel: geo.dx });
  }
  const f = reduccion(w, h), W = Math.ceil(w / f), H = Math.ceil(h / f);
  const r = await im.readRasters(f > 1 ? { samples: [0], width: W, height: H, resampleMethod: 'nearest' } : { samples: [0] });
  const src = r[0], z = new Float32Array(W * H);
  if (f > 1) avisos.push(avisoReduccion(w, h, f));
  const nd = im.getGDALNoData?.();
  for (let i = 0; i < z.length; i++) { const v = src[i]; z[i] = (nd !== null && nd !== undefined && v === nd) || v !== v || v < -1e30 ? NaN : v; }
  if (spp > 1) avisos.push(`El GeoTIFF tiene ${spp} bandas: se usa la primera como cota.`);
  // reducida: W × H celdas que cubren lo mismo (el centro de la primera, a media celda nueva de la esquina)
  const dx = (w * geo.dx) / W, dy = (h * geo.dy) / H;
  const x0 = f > 1 ? geo.x0 - geo.dx / 2 + dx / 2 : geo.x0, y0 = f > 1 ? geo.y0 + geo.dy / 2 - dy / 2 : geo.y0;
  return archivoDeMalla({ nc: W, nr: H, x0, y0, dx, dy, z }, nombreArchivo, 'GeoTIFF (MDT)', crs, avisos);
}
