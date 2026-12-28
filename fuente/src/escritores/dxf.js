// DXF R12 (AC1009) en Windows-1252: la versión que abre cualquier programa de CAD.
// Estructura de cabecera y tablas de NoteCAD (validada en AutoCAD). Nombres de capa saneados:
// en R12, un espacio o un paréntesis en un nombre de capa hace que AutoCAD rechace el archivo entero
// (Wiki: dxf-autocad). Puntos → POINT; líneas → POLYLINE (3D si tienen cota, 2D si no o si es 0); polígonos →
// POLYLINE cerradas; textos → TEXT; superficies → 3DFACE. Con op.bloques, cada punto es un bloque PUNTO (aspa y
// atributos NUMERO, COTA y CODIGO), como los puntos COGO de Civil 3D pasados a bloques de AutoCAD.
import { hexAAci } from '../nucleo/aci.js';
import { codificar, fmt } from '../nucleo/texto.js';
import { codigoDe, numeroDe } from './comun.js';

export const nombreCapaR12 = (s) => (String(s || '').normalize('NFC').trim().toUpperCase().replace(/[^A-Z0-9$_\-À-ÖØ-Þ]/g, '_').slice(0, 31)) || 'SIN_NOMBRE';

/**
 * op: { decimales: 3, numeros, codigos, cotas (textos junto a cada punto), altura: 0.5 (de esos textos y de los
 * textos sin altura), bloques (puntos como bloque con atributos), capaCodigo (cada punto en la capa de su código,
 * y cada línea en la de sus puntos si todos sus vértices caen, a menos de op.tolerancia (en unidades de las
 * coordenadas; 0,001 por defecto), en puntos de un mismo código) }
 */
export function escribirDxf(capas, op = {}) {
  const dec = op.decimales ?? 3, h = op.altura || 0.5;
  const L = [], w = (c, v) => { L.push(String(c), String(v)); };
  const n = (v) => fmt(isFinite(v) ? v : 0, dec);
  const txt = (s) => String(s).replace(/[\r\n]+/g, ' ').slice(0, 250);

  // capas: nombres saneados y únicos
  const nombres = new Map(), usados = new Set(['0']), colores = new Map();
  for (const c of capas) {
    const base = nombreCapaR12(c.nombre);
    let nm = base, k = 2;
    if (base === '0') { nombres.set(c, '0'); continue; }
    while (usados.has(nm)) nm = (base.slice(0, 28) + '_' + k++);
    usados.add(nm); nombres.set(c, nm); colores.set(nm, hexAAci(c.color));
  }
  // capa por código: la del código (si ya existe una capa con ese nombre, es esa); color de la capa de origen
  // codigoEn: rejilla de celdas de lado tol con los puntos con código, para buscar los vértices de las líneas
  const capaDeCodigo = new Map(), codigoEn = new Map(), tol = Math.max(op.tolerancia || 0.001, 1e-9);
  const celda = (i, j) => i + ',' + j;
  const compartidas = new Map(); // nombre de capa → códigos distintos que van a ella
  if (op.capaCodigo) {
    for (const c of capas) {
      const a = c.puntos.xyz;
      for (let i = 0, k = 0; i < a.length; i += 3, k++) {
        const co = codigoDe(c.puntos.attr?.[k], '');
        if (co === '') continue;
        let nm = capaDeCodigo.get(co);
        if (!nm) {
          nm = nombreCapaR12(co);
          if (!colores.has(nm) && nm !== '0') colores.set(nm, hexAAci(c.color));
          usados.add(nm); capaDeCodigo.set(co, nm);
          (compartidas.get(nm) || compartidas.set(nm, []).get(nm)).push(co);
        }
        if (!isFinite(a[i]) || !isFinite(a[i + 1])) continue;
        const ck = celda(Math.floor(a[i] / tol), Math.floor(a[i + 1] / tol));
        (codigoEn.get(ck) || codigoEn.set(ck, []).get(ck)).push([a[i], a[i + 1], nm]);
      }
    }
  }
  if (!op.bloques) {
    if (op.numeros) { usados.add('NUMEROS'); colores.set('NUMEROS', 7); }
    if (op.codigos) { usados.add('CODIGOS'); colores.set('CODIGOS', 7); }
    if (op.cotas) { usados.add('COTAS'); colores.set('COTAS', 7); }
  }
  // capa del punto con código más cercano a (x, y), a menos de tol; null si no hay
  const capaEn = (x, y) => {
    const gi = Math.floor(x / tol), gj = Math.floor(y / tol);
    let mejor = null, dm = tol;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      for (const [px, py, nm] of codigoEn.get(celda(gi + di, gj + dj)) || []) { const d = Math.hypot(px - x, py - y); if (d <= dm) { dm = d; mejor = nm; } }
    }
    return mejor;
  };
  // capa de una línea: la de sus puntos, si todos sus vértices son puntos del mismo código
  const capaLinea = (a, capa) => {
    if (!op.capaCodigo) return capa;
    let nm = null;
    for (let i = 0; i < a.length; i += 3) {
      const q = capaEn(a[i], a[i + 1]);
      if (!q || (nm && q !== nm)) return capa;
      nm = q;
    }
    return nm || capa;
  };

  // extensión
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const ext = (x, y, z) => { if (!isFinite(x) || !isFinite(y)) return; z = isFinite(z) ? z : 0; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.min(b[2], z); b[3] = Math.max(b[3], x); b[4] = Math.max(b[4], y); b[5] = Math.max(b[5], z); };
  for (const c of capas) {
    const v = (a) => { for (let i = 0; i < a.length; i += 3) ext(a[i], a[i + 1], a[i + 2]); };
    v(c.puntos.xyz); c.lineas.forEach((l) => v(l.xyz)); c.poligonos.forEach((p) => p.anillos.forEach(v)); c.textos.forEach((t) => ext(t.x, t.y, t.z)); if (c.tin) v(c.tin.xyz);
  }
  if (!isFinite(b[0])) b.fill(0);

  w(0, 'SECTION'); w(2, 'HEADER');
  w(9, '$ACADVER'); w(1, 'AC1009'); w(9, '$DWGCODEPAGE'); w(3, 'ANSI_1252');
  w(9, '$EXTMIN'); w(10, n(b[0])); w(20, n(b[1])); w(30, n(b[2]));
  w(9, '$EXTMAX'); w(10, n(b[3])); w(20, n(b[4])); w(30, n(b[5]));
  w(0, 'ENDSEC');
  w(0, 'SECTION'); w(2, 'TABLES');
  w(0, 'TABLE'); w(2, 'LTYPE'); w(70, 1); w(0, 'LTYPE'); w(2, 'CONTINUOUS'); w(70, 0); w(3, 'Solid line'); w(72, 65); w(73, 0); w(40, '0.0'); w(0, 'ENDTAB');
  w(0, 'TABLE'); w(2, 'LAYER'); w(70, colores.size + 1);
  w(0, 'LAYER'); w(2, '0'); w(70, 0); w(62, 7); w(6, 'CONTINUOUS');
  for (const [nm, col] of colores) { w(0, 'LAYER'); w(2, nm); w(70, 0); w(62, col); w(6, 'CONTINUOUS'); }
  w(0, 'ENDTAB');
  w(0, 'TABLE'); w(2, 'STYLE'); w(70, 1); w(0, 'STYLE'); w(2, 'STANDARD'); w(70, 0); w(40, '0.0'); w(41, '1.0'); w(50, '0.0'); w(71, 0); w(42, '0.2'); w(3, 'txt'); w(4, ''); w(0, 'ENDTAB');
  w(0, 'ENDSEC');

  // bloque PUNTO: aspa de brazo 0,3 × (altura / 0,3) y tres atributos a la derecha (número arriba, cota en medio,
  // código abajo), con las medidas del bloque que dejan los puntos COGO de Civil 3D convertidos en AutoCAD
  const brazo = h * Math.SQRT1_2, xAt = brazo + h / 2;
  const yAt = { NUMERO: h * 0.25 / 0.3, COTA: -h / 2, CODIGO: -h * 0.25 / 0.3 - h };
  const visibleAt = { NUMERO: !!op.numeros, COTA: !!op.cotas, CODIGO: !!op.codigos };
  const promptAt = { NUMERO: 'Número', COTA: 'Cota', CODIGO: 'Código' };
  if (op.bloques) {
    w(0, 'SECTION'); w(2, 'BLOCKS');
    w(0, 'BLOCK'); w(8, '0'); w(2, 'PUNTO'); w(70, 2); w(10, '0'); w(20, '0'); w(30, '0'); w(3, 'PUNTO');
    for (const [x0, y0, x1, y1] of [[-brazo, -brazo, brazo, brazo], [-brazo, brazo, brazo, -brazo]]) {
      w(0, 'LINE'); w(8, '0'); w(10, n(x0)); w(20, n(y0)); w(30, '0'); w(11, n(x1)); w(21, n(y1)); w(31, '0');
    }
    for (const t of ['NUMERO', 'COTA', 'CODIGO']) {
      w(0, 'ATTDEF'); w(8, '0'); w(10, fmt(xAt, 4)); w(20, fmt(yAt[t], 4)); w(30, '0'); w(40, fmt(h, 4)); w(1, ''); w(3, promptAt[t]); w(2, t); w(70, visibleAt[t] ? 0 : 1);
    }
    w(0, 'ENDBLK'); w(8, '0');
    w(0, 'ENDSEC');
  }

  w(0, 'SECTION'); w(2, 'ENTITIES');
  const cuenta = { puntos: 0, lineas: 0, textos: 0, caras: 0 };
  const polilinea = (capa, a, cerrada) => {
    const m = a.length / 3;
    if (m < 2) return;
    capa = capaLinea(a, capa);
    let zmin = Infinity, zmax = -Infinity;
    for (let i = 2; i < a.length; i += 3) if (isFinite(a[i])) { zmin = Math.min(zmin, a[i]); zmax = Math.max(zmax, a[i]); }
    // Con cota, siempre 3D y la Z en cada vértice, también si la línea es horizontal: en una POLYLINE 2D la cota va solo
    // en la cabecera, y la controladora Leica la coloca a 0. El 70 va antes de las coordenadas, como en los DXF de Leica.
    const tresD = isFinite(zmin) && (zmin !== 0 || zmax !== 0);
    const sinZ = tresD && zmax - zmin <= 1e-9 ? zmin : 0; // vértice sin cota: la de la línea si es horizontal
    w(0, 'POLYLINE'); w(8, capa); w(66, 1); w(70, (tresD ? 8 : 0) | (cerrada ? 1 : 0)); w(10, '0'); w(20, '0'); w(30, '0');
    for (let i = 0; i < a.length; i += 3) {
      w(0, 'VERTEX'); w(8, capa); if (tresD) w(70, 32);
      w(10, n(a[i])); w(20, n(a[i + 1])); w(30, n(isFinite(a[i + 2]) ? a[i + 2] : sinZ));
    }
    w(0, 'SEQEND'); w(8, capa);
    cuenta.lineas++;
  };
  for (const c of capas) {
    const capa = nombres.get(c);
    const a = c.puntos.xyz;
    for (let i = 0, k = 0; i < a.length; i += 3, k++) {
      const at = c.puntos.attr?.[k];
      const nu = numeroDe(at), co = codigoDe(at, ''), z = n(a[i + 2]);
      const cota = isFinite(a[i + 2]) ? a[i + 2].toFixed(dec) : '';
      const cp = (op.capaCodigo && co !== '' && capaDeCodigo.get(co)) || capa;
      cuenta.puntos++;
      if (op.bloques) {
        w(0, 'INSERT'); w(8, cp); w(66, 1); w(2, 'PUNTO'); w(10, n(a[i])); w(20, n(a[i + 1])); w(30, z);
        const val = { NUMERO: nu, COTA: cota, CODIGO: co };
        for (const t of ['NUMERO', 'COTA', 'CODIGO']) {
          w(0, 'ATTRIB'); w(8, cp); w(10, n(a[i] + xAt)); w(20, n(a[i + 1] + yAt[t])); w(30, z); w(40, n(h)); w(1, txt(val[t])); w(2, t); w(70, visibleAt[t] ? 0 : 1);
        }
        w(0, 'SEQEND'); w(8, cp);
        continue;
      }
      w(0, 'POINT'); w(8, cp); w(10, n(a[i])); w(20, n(a[i + 1])); w(30, z);
      const d = h * 0.6;
      if (op.numeros && nu !== '') { w(0, 'TEXT'); w(8, 'NUMEROS'); w(10, n(a[i] + d)); w(20, n(a[i + 1] + d)); w(30, z); w(40, n(h)); w(1, txt(nu)); }
      if (op.cotas && cota !== '') { w(0, 'TEXT'); w(8, 'COTAS'); w(10, n(a[i] + d)); w(20, n(a[i + 1] - h / 2)); w(30, z); w(40, n(h)); w(1, txt(cota)); }
      if (op.codigos && co !== '') { w(0, 'TEXT'); w(8, 'CODIGOS'); w(10, n(a[i] + d)); w(20, n(a[i + 1] - d - h)); w(30, z); w(40, n(h)); w(1, txt(co)); }
    }
    for (const l of c.lineas) polilinea(capa, l.xyz, l.cerrada);
    for (const p of c.poligonos) for (const r of p.anillos) {
      const m = r.length;
      const cerrado = m >= 6 && r[0] === r[m - 3] && r[1] === r[m - 2];
      polilinea(capa, cerrado ? r.subarray(0, m - 3) : r, true);
    }
    for (const t of c.textos) {
      const lineasTxt = String(t.texto).split('\n');
      const alt = t.altura > 0 ? t.altura : h;
      const r = t.rot * Math.PI / 180;
      lineasTxt.forEach((s, k) => {
        if (!s.trim()) return;
        const dx = Math.sin(r) * alt * 1.6 * k, dy = -Math.cos(r) * alt * 1.6 * k;
        w(0, 'TEXT'); w(8, capa); w(10, n(t.x + dx)); w(20, n(t.y + dy)); w(30, n(t.z)); w(40, n(alt)); w(1, txt(s)); if (t.rot) w(50, fmt(t.rot, 4));
        cuenta.textos++;
      });
    }
    if (c.tin) {
      const x = c.tin.xyz, tri = c.tin.tri;
      for (let i = 0; i < tri.length; i += 3) {
        const p = [tri[i], tri[i + 1], tri[i + 2]].map((k) => [x[k * 3], x[k * 3 + 1], x[k * 3 + 2]]);
        w(0, '3DFACE'); w(8, capa);
        [p[0], p[1], p[2], p[2]].forEach((q, j) => { w(10 + j, n(q[0])); w(20 + j, n(q[1])); w(30 + j, n(q[2])); });
        cuenta.caras++;
      }
    }
  }
  w(0, 'ENDSEC'); w(0, 'EOF');
  const avisos = [];
  const renombradas = [...capas.filter((c) => nombres.get(c) !== c.nombre && nombres.get(c) !== '0').map((c) => c.nombre),
    ...[...capaDeCodigo].filter(([co, nm]) => co !== nm).map(([co]) => co)].filter((v, i, l) => l.indexOf(v) === i);
  const juntas = [...compartidas].filter(([, l]) => l.length > 1);
  if (juntas.length) avisos.push(`Códigos distintos que en R12 van a la misma capa: ${juntas.map(([nm, l]) => `${l.map((x) => `«${x}»`).join(' y ')} → ${nm}`).join('; ')}.`);
  if (renombradas.length) avisos.push(`${renombradas.length} capa${renombradas.length > 1 ? 's' : ''} renombrada${renombradas.length > 1 ? 's' : ''} para que AutoCAD las acepte en R12 (mayúsculas; espacios y símbolos pasan a «_»).`);
  return { bytes: codificar(L.join('\r\n') + '\r\n', 'windows-1252'), cuenta, avisos };
}
