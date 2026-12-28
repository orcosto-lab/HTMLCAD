// Shapefile: un ZIP con un juego .shp/.shx/.dbf/.prj/.cpg por cada tipo de geometría (puntos, líneas, polígonos).
// Geometrías 3D (PointZ, PolyLineZ, PolygonZ) sin medidas (M «sin dato» en los puntos, que la llevan siempre);
// una cota que falta va como 0, con aviso. Atributos en UTF-8 (lo dice el .cpg).
import { wktEsri } from '../nucleo/crs.js';
import { crearZip } from '../nucleo/zip.js';

const TIPOS = { puntos: 11, lineas: 13, poligonos: 15 };
const SIN_M = -1e39; // «sin dato» para las medidas (cualquier valor menor que -1e38)

/** capas (ya en el sistema de destino), crs de destino, nombre base. Devuelve { bytes, cuenta, avisos }. */
export async function escribirShapefile(capas, crs, nombre) {
  const avisos = [];
  const grupos = { puntos: [], lineas: [], poligonos: [] };
  let tin = 0, textos = 0;
  for (const c of capas) {
    const P = c.puntos.xyz;
    for (let i = 0; i < P.length; i += 3) grupos.puntos.push({ partes: [P.subarray(i, i + 3)], attr: { capa: c.nombre, ...(c.puntos.attr?.[i / 3] || {}) } });
    for (const t of c.textos) { grupos.puntos.push({ partes: [Float64Array.of(t.x, t.y, t.z)], attr: { capa: c.nombre, texto: t.texto, ...(t.attr || {}) } }); textos++; }
    for (const l of c.lineas) {
      if (l.cerrada) { const n = l.xyz.length, o = new Float64Array(n + 3); o.set(l.xyz); o.set(l.xyz.subarray(0, 3), n); grupos.lineas.push({ partes: [o], attr: { capa: c.nombre, ...(l.attr || {}) } }); }
      else grupos.lineas.push({ partes: [l.xyz], attr: { capa: c.nombre, ...(l.attr || {}) } });
    }
    for (const p of c.poligonos) grupos.poligonos.push({ partes: p.anillos.map((r, k) => anillo(r, k === 0)), attr: { capa: c.nombre, ...(p.attr || {}) } });
    if (c.tin) tin++;
  }
  if (tin) avisos.push(`Las superficies (${tin}) no van al Shapefile: expórtalas a LandXML o DXF.`);
  if (textos) avisos.push(`Los textos (${textos}) van como puntos con el atributo «texto».`);
  let sinCota = 0;
  for (const g of [...grupos.puntos, ...grupos.lineas, ...grupos.poligonos]) for (const p of g.partes) for (let i = 2; i < p.length; i += 3) if (p[i] !== p[i]) sinCota++;
  if (sinCota) avisos.push(`${sinCota} vértice(s) sin cota van con Z = 0.`);
  const prj = wktEsri(crs);
  if (!prj) avisos.push('Sin .prj: el sistema de destino no se sabe escribir en ese formato.');
  const archivos = [], cuenta = {};
  const enc = new TextEncoder();
  for (const [tipo, lista] of Object.entries(grupos)) {
    if (!lista.length) continue;
    const base = `${nombre}_${tipo}`;
    const { shp, shx } = escribirShp(TIPOS[tipo], lista);
    archivos.push({ nombre: base + '.shp', datos: shp }, { nombre: base + '.shx', datos: shx }, { nombre: base + '.dbf', datos: escribirDbf(lista.map((g) => g.attr)) }, { nombre: base + '.cpg', datos: enc.encode('UTF-8') });
    if (prj) archivos.push({ nombre: base + '.prj', datos: enc.encode(prj) });
    cuenta[tipo] = lista.length;
  }
  if (!archivos.length) throw new Error('No hay puntos, líneas ni polígonos que exportar a Shapefile.');
  return { bytes: await crearZip(archivos), cuenta, avisos };
}

/** Anillo cerrado y con el giro que pide el formato: exterior en sentido horario, huecos al revés. */
function anillo(r, exterior) {
  const n = r.length / 3;
  let a = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += r[i * 3] * r[j * 3 + 1] - r[j * 3] * r[i * 3 + 1]; }
  const cerrado = r[0] === r[r.length - 3] && r[1] === r[r.length - 2];
  const m = cerrado ? n : n + 1, o = new Float64Array(m * 3);
  const invertir = exterior ? a > 0 : a < 0; // a > 0: antihorario
  for (let i = 0; i < n; i++) o.set(r.subarray(i * 3, i * 3 + 3), (invertir ? n - 1 - i : i) * 3);
  if (!cerrado) o.set(o.subarray(0, 3), n * 3);
  return o;
}

function escribirShp(tipo, lista) {
  const z = (v) => (v === v ? v : 0);
  // tamaño de cada registro (contenido, en bytes)
  const tam = lista.map((g) => {
    if (tipo === 11) return 36;
    const n = g.partes.reduce((s, p) => s + p.length / 3, 0);
    return 44 + 4 * g.partes.length + 16 * n + 16 + 8 * n; // sin el bloque de medidas (es opcional)
  });
  const total = 100 + tam.reduce((s, t) => s + 8 + t, 0);
  const shp = new DataView(new ArrayBuffer(total)), shx = new DataView(new ArrayBuffer(100 + 8 * lista.length));
  const caja = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const g of lista) for (const p of g.partes) for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], zz = z(p[i + 2]);
    if (x < caja[0]) caja[0] = x; if (y < caja[1]) caja[1] = y; if (zz < caja[2]) caja[2] = zz;
    if (x > caja[3]) caja[3] = x; if (y > caja[4]) caja[4] = y; if (zz > caja[5]) caja[5] = zz;
  }
  const cabecera = (v, bytes) => {
    v.setInt32(0, 9994); v.setInt32(24, bytes / 2); v.setInt32(28, 1000, true); v.setInt32(32, tipo, true);
    [caja[0], caja[1], caja[3], caja[4], caja[2], caja[5], 0, 0].forEach((d, k) => v.setFloat64(36 + k * 8, d, true));
  };
  cabecera(shp, total); cabecera(shx, 100 + 8 * lista.length);
  let o = 100;
  lista.forEach((g, k) => {
    shx.setInt32(100 + k * 8, o / 2); shx.setInt32(104 + k * 8, tam[k] / 2);
    shp.setInt32(o, k + 1); shp.setInt32(o + 4, tam[k] / 2); o += 8;
    shp.setInt32(o, tipo, true); o += 4;
    if (tipo === 11) { const p = g.partes[0]; shp.setFloat64(o, p[0], true); shp.setFloat64(o + 8, p[1], true); shp.setFloat64(o + 16, z(p[2]), true); shp.setFloat64(o + 24, SIN_M, true); o += 32; return; }
    const n = g.partes.reduce((s, p) => s + p.length / 3, 0);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of g.partes) for (let i = 0; i < p.length; i += 3) {
      x0 = Math.min(x0, p[i]); y0 = Math.min(y0, p[i + 1]); x1 = Math.max(x1, p[i]); y1 = Math.max(y1, p[i + 1]);
      z0 = Math.min(z0, z(p[i + 2])); z1 = Math.max(z1, z(p[i + 2]));
    }
    [x0, y0, x1, y1].forEach((d, j) => shp.setFloat64(o + j * 8, d, true)); o += 32;
    shp.setInt32(o, g.partes.length, true); shp.setInt32(o + 4, n, true); o += 8;
    let ini = 0;
    for (const p of g.partes) { shp.setInt32(o, ini, true); o += 4; ini += p.length / 3; }
    for (const p of g.partes) for (let i = 0; i < p.length; i += 3) { shp.setFloat64(o, p[i], true); shp.setFloat64(o + 8, p[i + 1], true); o += 16; }
    shp.setFloat64(o, z0, true); shp.setFloat64(o + 8, z1, true); o += 16;
    for (const p of g.partes) for (let i = 2; i < p.length; i += 3) { shp.setFloat64(o, z(p[i]), true); o += 8; }
  });
  return { shp: new Uint8Array(shp.buffer), shx: new Uint8Array(shx.buffer) };
}

/** DBF (dBase III) con los atributos: campos numéricos si todos los valores lo son; si no, texto (UTF-8). */
export function escribirDbf(attrs) {
  const enc = new TextEncoder();
  const claves = [];
  for (const a of attrs) for (const k of Object.keys(a || {})) if (!claves.includes(k)) claves.push(k);
  // nombres de campo: 10 caracteres ASCII como mucho, sin repetir
  const usados = new Set();
  const campos = claves.map((k) => {
    let b = k.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 10) || 'CAMPO';
    if (/^[0-9]/.test(b)) b = ('C' + b).slice(0, 10);
    let n = b, i = 1;
    while (usados.has(n.toUpperCase())) n = b.slice(0, 10 - String(++i).length - 1) + '_' + i;
    usados.add(n.toUpperCase());
    const vals = attrs.map((a) => (a?.[k] == null ? '' : String(a[k])));
    // número solo si no se pierde nada al escribirlo como tal: sin ceros a la izquierda («05», «001» son códigos) y con 15 cifras como mucho
    const num = vals.every((v) => v === '' || (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && v.replace(/\D/g, '').length <= 15)) && vals.some((v) => v !== '');
    if (num) {
      const dec = Math.min(8, Math.max(0, ...vals.map((v) => (v.split('.')[1] || '').length)));
      const ent = Math.max(1, ...vals.map((v) => v.split('.')[0].length));
      return { k, nombre: n, tipo: 'N', ancho: Math.min(20, ent + (dec ? dec + 1 : 0)), dec, vals };
    }
    const bytes = vals.map((v) => enc.encode(v));
    return { k, nombre: n, tipo: 'C', ancho: Math.min(254, bytes.reduce((m, v) => Math.max(m, v.length), 1)), dec: 0, bytes };
  });
  const lr = 1 + campos.reduce((s, c) => s + c.ancho, 0), lc = 32 + 32 * campos.length + 1;
  const u = new Uint8Array(lc + lr * attrs.length + 1), v = new DataView(u.buffer);
  const hoy = new Date();
  u[0] = 3; u[1] = hoy.getFullYear() - 1900; u[2] = hoy.getMonth() + 1; u[3] = hoy.getDate();
  v.setUint32(4, attrs.length, true); v.setUint16(8, lc, true); v.setUint16(10, lr, true);
  campos.forEach((c, i) => {
    const o = 32 + i * 32;
    for (let j = 0; j < c.nombre.length; j++) u[o + j] = c.nombre.charCodeAt(j);
    u[o + 11] = c.tipo.charCodeAt(0); u[o + 16] = c.ancho; u[o + 17] = c.dec;
  });
  u[lc - 1] = 0x0D;
  for (let r = 0; r < attrs.length; r++) {
    let o = lc + r * lr;
    u[o++] = 0x20;
    for (const c of campos) {
      u.fill(0x20, o, o + c.ancho);
      if (c.tipo === 'N') {
        const t = c.vals[r] === '' ? '' : Number(c.vals[r]).toFixed(c.dec);
        for (let j = 0; j < t.length && j < c.ancho; j++) u[o + c.ancho - t.length + j] = t.charCodeAt(j);
      } else {
        // texto: sin cortar un carácter UTF-8 por la mitad
        let b = c.bytes[r];
        if (b.length > c.ancho) { let n = c.ancho; while (n > 0 && (b[n] & 0xC0) === 0x80) n--; b = b.subarray(0, n); }
        u.set(b, o);
      }
      o += c.ancho;
    }
  }
  u[u.length - 1] = 0x1A;
  return u;
}
