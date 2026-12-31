// DXF de texto (ASCII) y binario, R12 a 2018. Lector propio, solo de geometría (no reproduce el plano tal cual).
// - Codificación: UTF-8 desde AC1021 (2007); antes, $DWGCODEPAGE (ANSI_1252 por defecto) y escapes \U+XXXX.
// - Bloques: se explotan las inserciones (también matrices de filas/columnas y bloques anidados); cada
//   inserción deja además un punto con el nombre del bloque y sus atributos (ATTRIB), útil en topografía.
// - Espacio papel, sombreados (HATCH), imágenes y objetos no geométricos se omiten (se avisa).
import { aciAHex, verdaderoAHex } from '../nucleo/aci.js';
import { leerArco } from '../nucleo/arcos.js';
import { Capas, nuevoArchivo } from '../nucleo/modelo.js';
import { decodificador, decodificar } from '../nucleo/texto.js';
import { nombreUnidades, numeroUnidades } from '../nucleo/unidades.js';

const LIMITE_VERTICES = 30e6;
const PASO_ARCO = Math.PI / 36; // 5° por segmento al dividir arcos

// ---------- lectura de pares (código, valor) ----------
class CursorTexto {
  constructor(s) { this.s = s; this.i = 0; this.ret = false; this.c = 0; this.v = ''; }
  linea() {
    const s = this.s;
    if (this.i >= s.length) return null;
    let j = s.indexOf('\n', this.i); if (j < 0) j = s.length;
    let l = s.slice(this.i, j); this.i = j + 1;
    if (l.endsWith('\r')) l = l.slice(0, -1);
    return l;
  }
  sig() {
    if (this.ret) { this.ret = false; return true; }
    const a = this.linea(); if (a === null) return false;
    if (a.trim() === '' && !/\S/.test(this.s.slice(this.i))) { this.i = this.s.length; return false; } // líneas vacías al final
    const b = this.linea(); if (b === null) return false;
    this.c = parseInt(a, 10); this.v = b;
    if (!isFinite(this.c)) throw new Error('DXF dañado: código de grupo no numérico («' + a.slice(0, 20) + '»).');
    return true;
  }
  devolver() { this.ret = true; }
}

const CENTINELA = 'AutoCAD Binary DXF\r\n\x1a\0';
const esBinario = (u8) => u8.length > 22 && String.fromCharCode(...u8.subarray(0, 22)) === CENTINELA;

function tipoBinario(c) {
  if (c >= 0 && c <= 9) return 's';
  if ((c >= 10 && c <= 59) || (c >= 110 && c <= 149) || (c >= 210 && c <= 239) || (c >= 460 && c <= 469) || (c >= 1010 && c <= 1059)) return 'd';
  if ((c >= 60 && c <= 79) || (c >= 170 && c <= 179) || (c >= 270 && c <= 289) || (c >= 370 && c <= 389) || (c >= 400 && c <= 409) || (c >= 1060 && c <= 1070)) return 'h';
  if ((c >= 90 && c <= 99) || (c >= 420 && c <= 429) || (c >= 440 && c <= 459) || c === 1071) return 'i';
  if (c >= 160 && c <= 169) return 'l';
  if (c >= 290 && c <= 299) return 'b';
  if ((c >= 310 && c <= 319) || c === 1004) return 'x';
  return 's';
}
class CursorBinario {
  constructor(u8) {
    this.u8 = u8; this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    this.i = 22; this.ret = false; this.c = 0; this.v = '';
    this.dos = u8[23] === 0; // R13+: códigos de 2 bytes
  }
  cad() {
    const u8 = this.u8; let j = this.i;
    while (j < u8.length && u8[j] !== 0) j++;
    const b = u8.subarray(this.i, j); this.i = j + 1;
    return decodificar(b).texto;
  }
  sig() {
    if (this.ret) { this.ret = false; return true; }
    const dv = this.dv;
    if (this.i >= this.u8.length) return false;
    if (this.dos) { this.c = dv.getInt16(this.i, true); this.i += 2; }
    else { this.c = this.u8[this.i++]; if (this.c === 255) { this.c = dv.getInt16(this.i, true); this.i += 2; } }
    switch (tipoBinario(this.c)) {
      case 'd': this.v = dv.getFloat64(this.i, true); this.i += 8; break;
      case 'h': this.v = dv.getInt16(this.i, true); this.i += 2; break;
      case 'i': this.v = dv.getInt32(this.i, true); this.i += 4; break;
      case 'l': this.v = Number(dv.getBigInt64(this.i, true)); this.i += 8; break;
      case 'b': this.v = this.u8[this.i++]; break;
      case 'x': { const n = this.u8[this.i++]; this.v = this.u8.slice(this.i, this.i + n); this.i += n; break; }
      default: this.v = this.cad();
    }
    return true;
  }
  devolver() { this.ret = true; }
}

const CODEPAGES = { ANSI_874: 'windows-874', ANSI_932: 'shift_jis', ANSI_936: 'gbk', ANSI_949: 'euc-kr', ANSI_950: 'big5', ANSI_1250: 'windows-1250', ANSI_1251: 'windows-1251', ANSI_1252: 'windows-1252', ANSI_1253: 'windows-1253', ANSI_1254: 'windows-1254', ANSI_1255: 'windows-1255', ANSI_1256: 'windows-1256', ANSI_1257: 'windows-1257', ANSI_1258: 'windows-1258', DOS437: 'ibm437', DOS850: 'ibm850', DOS866: 'ibm866', ISO8859_1: 'iso-8859-1', ISO8859_15: 'iso-8859-15' };

/** Decide la codificación de un DXF de texto mirando la cabecera. */
function codificacion(u8) {
  const cab = new TextDecoder('windows-1252').decode(u8.subarray(0, Math.min(u8.length, 400000)));
  const ver = /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d{4})/.exec(cab)?.[1] || '';
  if (ver >= 'AC1021') return { cod: 'utf-8', ver };
  const cp = /\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*([^\r\n]+)/.exec(cab)?.[1]?.trim().toUpperCase() || 'ANSI_1252';
  return { cod: CODEPAGES[cp] || 'windows-1252', ver, cp };
}

// ---------- utilidades geométricas ----------
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[4] + a[2] * b[8], a[0] * b[1] + a[1] * b[5] + a[2] * b[9], a[0] * b[2] + a[1] * b[6] + a[2] * b[10], a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],
  a[4] * b[0] + a[5] * b[4] + a[6] * b[8], a[4] * b[1] + a[5] * b[5] + a[6] * b[9], a[4] * b[2] + a[5] * b[6] + a[6] * b[10], a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],
  a[8] * b[0] + a[9] * b[4] + a[10] * b[8], a[8] * b[1] + a[9] * b[5] + a[10] * b[9], a[8] * b[2] + a[9] * b[6] + a[10] * b[10], a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11],
];
const ap = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
const apv = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z, m[4] * x + m[5] * y + m[6] * z, m[8] * x + m[9] * y + m[10] * z];
/** Matriz OCS → WCS (algoritmo del eje arbitrario de AutoCAD). */
function ocs(n) {
  if (!n || (Math.abs(n[0]) < 1e-12 && Math.abs(n[1]) < 1e-12 && n[2] > 0)) return ID;
  const l = Math.hypot(...n); const N = n.map((v) => v / l);
  let ax = Math.abs(N[0]) < 1 / 64 && Math.abs(N[1]) < 1 / 64 ? [N[2], 0, -N[0]] : [-N[1], N[0], 0]; // Wy×N o Wz×N
  const la = Math.hypot(...ax); ax = ax.map((v) => v / la);
  const ay = [N[1] * ax[2] - N[2] * ax[1], N[2] * ax[0] - N[0] * ax[2], N[0] * ax[1] - N[1] * ax[0]];
  return [ax[0], ay[0], N[0], 0, ax[1], ay[1], N[1], 0, ax[2], ay[2], N[2], 0];
}
function arco(cx, cy, r, a0, a1, z = 0) { // radianes, antihorario
  let d = a1 - a0; while (d <= 0) d += 2 * Math.PI;
  const n = Math.max(2, Math.ceil(d / PASO_ARCO)), out = [];
  for (let i = 0; i <= n; i++) { const a = a0 + d * i / n; out.push(cx + r * Math.cos(a), cy + r * Math.sin(a), z); }
  return out;
}
/** El arco con una transformación M aplicada (ver nucleo/arcos.js), o null si no queda horizontal, visto desde arriba y redondo. */
function arcoCon(M, c, r, a0, a1) {
  const k = Math.hypot(M[0], M[4]), t = 1e-9 * k;
  if (!(k > 0 && r > 0) || Math.abs(M[0] - M[5]) > t || Math.abs(M[1] + M[4]) > t || Math.abs(M[2]) > t || Math.abs(M[6]) > t || Math.abs(M[8]) > t || Math.abs(M[9]) > t) return null;
  const p = ap(M, ...c), giro = Math.atan2(M[4], M[0]);
  let d = a1 - a0; while (d <= 0) d += 2 * Math.PI;
  return leerArco({ cx: p[0], cy: p[1], r: r * k, a0: a0 + giro, a1: a0 + giro + d });
}
/** Polilínea con abombamientos (bulge) → lista de vértices [x,y,z,…]. v = [[x,y,z,bulge],…] */
function conBulge(v, cerrada) {
  const out = [];
  const n = v.length;
  for (let i = 0; i < n; i++) {
    const p = v[i];
    out.push(p[0], p[1], p[2]);
    const b = p[3];
    if (!b || (!cerrada && i === n - 1)) continue;
    const q = v[(i + 1) % n];
    const th = 4 * Math.atan(b), dx = q[0] - p[0], dy = q[1] - p[1], c = Math.hypot(dx, dy);
    if (c < 1e-12) continue;
    const r = c / (2 * Math.sin(th / 2)), h = r * Math.cos(th / 2);
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, ux = -dy / c, uy = dx / c;
    const cx = mx + ux * h, cy = my + uy * h, a0 = Math.atan2(p[1] - cy, p[0] - cx);
    const m = Math.max(2, Math.ceil(Math.abs(th) / PASO_ARCO));
    for (let k = 1; k < m; k++) { const a = a0 + th * k / m; out.push(cx + Math.abs(r) * Math.cos(a), cy + Math.abs(r) * Math.sin(a), p[2] + (q[2] - p[2]) * k / m); }
  }
  return out;
}
/** B-spline/NURBS por de Boor. */
function nurbs(grado, nudos, ctrl, pesos, muestras) {
  const n = ctrl.length;
  if (n < 2 || nudos.length !== n + grado + 1) return ctrl.flat();
  const w = pesos.length === n ? pesos : ctrl.map(() => 1);
  const t0 = nudos[grado], t1 = nudos[n], out = [];
  for (let s = 0; s <= muestras; s++) {
    const t = s === muestras ? t1 - 1e-10 * (t1 - t0) : t0 + (t1 - t0) * s / muestras;
    let k = grado; while (k < n - 1 && t >= nudos[k + 1]) k++;
    const d = [];
    for (let j = 0; j <= grado; j++) { const p = ctrl[k - grado + j], ww = w[k - grado + j]; d.push([p[0] * ww, p[1] * ww, p[2] * ww, ww]); }
    for (let r = 1; r <= grado; r++) for (let j = grado; j >= r; j--) {
      const i = k - grado + j, den = nudos[i + grado - r + 1] - nudos[i], a = den ? (t - nudos[i]) / den : 0;
      for (let q = 0; q < 4; q++) d[j][q] = (1 - a) * d[j - 1][q] + a * d[j][q];
    }
    const e = d[grado]; out.push(e[0] / e[3], e[1] / e[3], e[2] / e[3]);
  }
  return out;
}

/** Texto plano a partir de los códigos de formato de MTEXT/TEXT. */
export function limpiarTexto(s, mtext) {
  if (!s) return '';
  s = s.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  s = s.replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%[cC]/g, 'Ø').replace(/%%[uUoOkK]/g, '').replace(/%%(\d{3})/g, (_, n) => String.fromCharCode(+n)).replace(/%%%/g, '%');
  if (!mtext) return s;
  return s
    .replace(/\\[Pp]/g, '\n').replace(/\\~/g, ' ')
    .replace(/\\S([^;]*?)[\^#/]([^;]*?);/g, '$1/$2')
    .replace(/\\[fFcCHhTtQqWwAa][^;\\{}]*;/g, '')
    .replace(/\\[LlOoKkNn]/g, '')
    // eslint-disable-next-line no-control-regex -- \u0000 marca provisional de las barras escapadas
    .replace(/\\\\/g, '\u0000').replace(/[{}]/g, '').replace(/\u0000/g, '\\')
    .trim();
}

// ---------- lectura ----------
/**
 * op.clasesPorHandle: Map(handle en hexadecimal mayúsculas → nombre de clase) de los objetos de clases propias
 * (Civil 3D, MDT…). Lo da la lectura de DWG, porque LibreDWG escribe esos objetos en el DXF sin su clase (91 = 498).
 * op.clases: nombres de las clases en el orden del DWG. El código 91 de los proxy de un DWG se refiere a ese orden,
 * y LibreDWG omite algunas clases al escribir la sección CLASSES del DXF, así que su orden no vale.
 * op.cogo: Map(handle → { numero, x, y, z, descripcion[, grupo] }) de los puntos COGO leídos del AECC_POINT_NODE del DWG.
 * Si un punto COGO está ahí, se usan esos datos; si no, se reconstruye desde su dibujo (puntoDeProxy).
 * op.superficies: Map(handle → { nombre, xyz, tri }, o null) de las superficies de Civil 3D, leídas de sus datos.
 */
export function leerDxf(bytes, nombreArchivo, op = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let cur, info = { cod: 'binario', ver: '' };
  if (esBinario(u8)) cur = new CursorBinario(u8);
  else { info = codificacion(u8); cur = new CursorTexto((decodificador(info.cod) || new TextDecoder('windows-1252')).decode(u8)); }

  const avisos = new Set();
  const omitidas = new Map();
  const capasTabla = new Map(); // nombre → { color, apagada }
  const bloques = new Map();    // nombre → { base, ents }
  let entidades = [];
  const cab = {};
  const clases = []; // nombres de la sección CLASSES, en orden: la clase n es la 500 + n

  // Una entidad = { t: tipo, p: [[código, valor], …] } ; POLYLINE lleva .v (vértices) e INSERT .at (atributos)
  const leerEntidad = () => {
    const t = String(cur.v).trim(), p = [];
    while (cur.sig()) { if (cur.c === 0) { cur.devolver(); break; } p.push([cur.c, cur.v]); }
    return { t, p };
  };
  const leerLista = (fin) => {
    const ents = [];
    while (cur.sig()) {
      if (cur.c !== 0) continue;
      const t = String(cur.v).trim();
      if (fin.includes(t)) { cur.devolver(); break; }
      const e = leerEntidad();
      if (t === 'POLYLINE') {
        e.v = [];
        while (cur.sig()) { if (cur.c === 0 && String(cur.v).trim() === 'VERTEX') e.v.push(leerEntidad()); else if (cur.c === 0 && String(cur.v).trim() === 'SEQEND') { leerEntidad(); break; } else if (cur.c === 0) { cur.devolver(); break; } }
      } else if (t === 'INSERT' && +valor(e, 66, 0) === 1) {
        e.at = [];
        while (cur.sig()) { if (cur.c === 0 && String(cur.v).trim() === 'ATTRIB') e.at.push(leerEntidad()); else if (cur.c === 0 && String(cur.v).trim() === 'SEQEND') { leerEntidad(); break; } else if (cur.c === 0) { cur.devolver(); break; } }
      }
      ents.push(e);
    }
    return ents;
  };

  while (cur.sig()) {
    if (cur.c === 0 && String(cur.v).trim() === 'EOF') break; // lo que venga detrás (relleno, basura) no cuenta
    if (cur.c !== 0 || String(cur.v).trim() !== 'SECTION') continue;
    cur.sig();
    const sec = String(cur.v).trim();
    if (sec === 'HEADER') {
      let nombre = null;
      while (cur.sig()) {
        if (cur.c === 0 && String(cur.v).trim() === 'ENDSEC') break;
        if (cur.c === 9) nombre = String(cur.v).trim();
        else if (nombre && !(nombre in cab)) cab[nombre] = cur.v;
      }
    } else if (sec === 'TABLES') {
      while (cur.sig()) {
        if (cur.c === 0 && String(cur.v).trim() === 'ENDSEC') break;
        if (cur.c === 0 && String(cur.v).trim() === 'LAYER') {
          const e = leerEntidad(); const nombre = limpiarTexto(String(valor(e, 2, '')));
          if (!nombre) continue;
          const aci = +valor(e, 62, 7), flags = +valor(e, 70, 0), tc = valor(e, 420, null);
          capasTabla.set(nombre, { color: tc != null ? verdaderoAHex(+tc) : aciAHex(aci), apagada: aci < 0 || (flags & 1) === 1 });
        }
      }
    } else if (sec === 'BLOCKS') {
      while (cur.sig()) {
        if (cur.c === 0 && String(cur.v).trim() === 'ENDSEC') break;
        if (cur.c === 0 && String(cur.v).trim() === 'BLOCK') {
          const b = leerEntidad();
          const nombre = String(valor(b, 2, '') || valor(b, 3, ''));
          const ents = leerLista(['ENDBLK']);
          cur.sig(); leerEntidad(); // ENDBLK
          bloques.set(nombre, { base: [+valor(b, 10, 0), +valor(b, 20, 0), +valor(b, 30, 0)], ents, flags: +valor(b, 70, 0) });
        }
      }
    } else if (sec === 'CLASSES') {
      while (cur.sig()) {
        if (cur.c === 0 && String(cur.v).trim() === 'ENDSEC') break;
        if (cur.c === 0 && String(cur.v).trim() === 'CLASS') { const e = leerEntidad(); clases.push(String(valor(e, 1, ''))); }
      }
    } else if (sec === 'ENTITIES') {
      entidades = leerLista(['ENDSEC']);
    } else {
      while (cur.sig()) if (cur.c === 0 && String(cur.v).trim() === 'ENDSEC') break;
    }
  }

  // ---------- conversión al modelo ----------
  const capas = new Capas((n) => capasTabla.get(n)?.color || null);
  const puntosBloque = []; // atributos del punto de cada inserción de bloque (la número 1, en la posición 0)
  const capasSup = new Map(); // capa de cada superficie de Civil 3D leída de sus datos → su capa CAD
  let vertices = 0;
  const cuenta = (n) => { vertices += n; if (vertices > LIMITE_VERTICES) throw new Error('El dibujo supera 30 millones de vértices: es demasiado grande para mostrarlo.'); };
  const enPila = new Set();
  let proxies = 0;
  const porTipo = {}; // capa de puntos reconstruidos → { ok, mal, nodo }

  const procesar = (ents, M, capaPadre, prof) => {
    for (const e of ents) {
      if (+valor(e, 67, 0) === 1) continue; // espacio papel
      let capa = limpiarTexto(String(valor(e, 8, '0')));
      if (capa === '0' && capaPadre) capa = capaPadre;
      try { entidad(e, M, capa, prof); } catch (err) { if (/30 millones/.test(err.message)) throw err; avisos.add(`Entidad ${e.t} ilegible: ${err.message}`); }
    }
  };
  const ext = (e) => { const x = valor(e, 210, null); return x == null ? null : [+x, +valor(e, 220, 0), +valor(e, 230, 1)]; };
  const P = (e, c, z0 = 0) => [+valor(e, c, 0), +valor(e, c + 10, 0), +valor(e, c + 20, z0)];
  const attrE = (e, extra) => ({ tipo: e.t, ...(valor(e, 5, null) != null ? { handle: String(valor(e, 5)) } : {}), ...extra });
  const linea = (capa, pts, M, cerrada, attr, curva) => {
    const o = [];
    for (let i = 0; i < pts.length; i += 3) o.push(...ap(M, pts[i], pts[i + 1], pts[i + 2]));
    cuenta(o.length / 3);
    capas.de(capa).linea(o, cerrada, attr, curva);
  };
  const escalaDe = (M) => Math.hypot(M[1], M[5], M[9]) || 1;
  const anguloDe = (M, rot) => { const d = apv(M, Math.cos(rot), Math.sin(rot), 0); return Math.atan2(d[1], d[0]) * 180 / Math.PI; };

  function entidad(e, M0, capa, prof) {
    switch (e.t) {
      case 'POINT': { const p = ap(M0, ...P(e, 10)); cuenta(1); capas.de(capa).punto(p[0], p[1], p[2], attrE(e)); break; }
      case 'LINE': linea(capa, [...P(e, 10), ...P(e, 11)], M0, false, attrE(e)); break;
      case 'CIRCLE': case 'ARC': {
        const M = mul(M0, ocs(ext(e))), c = P(e, 10), r = +valor(e, 40, 0);
        const circ = e.t === 'CIRCLE';
        const a0 = circ ? 0 : +valor(e, 50, 0) * Math.PI / 180, a1 = circ ? 2 * Math.PI : +valor(e, 51, 0) * Math.PI / 180;
        const pts = arco(c[0], c[1], r, a0, a1, c[2]);
        if (circ) pts.length -= 3;
        linea(capa, pts, M, circ, attrE(e, { radio: r }), arcoCon(M, c, r, a0, a1));
        break;
      }
      case 'ELLIPSE': {
        const c = P(e, 10), m = P(e, 11), k = +valor(e, 40, 1);
        const n = ext(e) || [0, 0, 1], ln = Math.hypot(...n), N = n.map((v) => v / ln);
        const mn = [(N[1] * m[2] - N[2] * m[1]) * k, (N[2] * m[0] - N[0] * m[2]) * k, (N[0] * m[1] - N[1] * m[0]) * k];
        const t0 = +valor(e, 41, 0), t1 = +valor(e, 42, 2 * Math.PI); let d = t1 - t0; while (d <= 0) d += 2 * Math.PI;
        const s = Math.max(8, Math.ceil(d / PASO_ARCO)), pts = [];
        const completa = Math.abs(d - 2 * Math.PI) < 1e-9;
        for (let i = 0; i <= (completa ? s - 1 : s); i++) { const t = t0 + d * i / s; pts.push(c[0] + m[0] * Math.cos(t) + mn[0] * Math.sin(t), c[1] + m[1] * Math.cos(t) + mn[1] * Math.sin(t), c[2] + m[2] * Math.cos(t) + mn[2] * Math.sin(t)); }
        linea(capa, pts, M0, completa, attrE(e));
        break;
      }
      case 'LWPOLYLINE': {
        const M = mul(M0, ocs(ext(e))), z = +valor(e, 38, 0), v = [];
        for (const [c, val] of e.p) {
          if (c === 10) v.push([+val, 0, z, 0]);
          else if (c === 20 && v.length) v[v.length - 1][1] = +val;
          else if (c === 42 && v.length) v[v.length - 1][3] = +val;
        }
        const cerrada = (+valor(e, 70, 0) & 1) === 1;
        if (v.length >= 2) linea(capa, conBulge(v, cerrada), M, cerrada, attrE(e));
        else if (v.length === 1) { const p = ap(M, v[0][0], v[0][1], z); capas.de(capa).punto(p[0], p[1], p[2], attrE(e)); }
        break;
      }
      case 'POLYLINE': {
        const f = +valor(e, 70, 0), vs = e.v || [];
        if (f & 64) { // malla de caras (polyface)
          const pos = [], caras = [];
          for (const v of vs) {
            const vf = +valor(v, 70, 0);
            if (vf & 64) pos.push(ap(M0, ...P(v, 10)));
            else if (vf & 128) caras.push([71, 72, 73, 74].map((c) => Math.abs(+valor(v, c, 0))).filter((i) => i > 0));
          }
          for (const c of caras) {
            const q = c.map((i) => pos[i - 1]).filter(Boolean);
            if (q.length >= 3) { capas.de(capa).triangulo(q[0], q[1], q[2]); if (q.length === 4) capas.de(capa).triangulo(q[0], q[2], q[3]); }
          }
          cuenta(pos.length);
        } else if (f & 16) { // malla de polígonos M×N
          const m = +valor(e, 71, 0), n = +valor(e, 72, 0), pos = vs.map((v) => ap(M0, ...P(v, 10)));
          if (m * n === pos.length) {
            const xyz = pos.flat(), tri = [];
            for (let i = 0; i < m - 1; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j; tri.push(a, a + 1, a + n + 1, a, a + n + 1, a + n); }
            capas.de(capa).malla(xyz, tri); cuenta(pos.length);
          }
        } else {
          const tresD = (f & 8) === 8, cerrada = (f & 1) === 1;
          const M = tresD ? M0 : mul(M0, ocs(ext(e))), elev = tresD ? 0 : +valor(e, 30, 0);
          const v = vs.filter((x) => !(+valor(x, 70, 0) & 16)).map((x) => [+valor(x, 10, 0), +valor(x, 20, 0), tresD ? +valor(x, 30, 0) : elev, tresD ? 0 : +valor(x, 42, 0)]);
          if (v.length >= 2) linea(capa, conBulge(v, cerrada), M, cerrada, attrE(e, tresD ? { tipo: 'POLYLINE 3D' } : {}));
        }
        break;
      }
      case '3DFACE': {
        const q = [10, 11, 12, 13].map((c) => ap(M0, ...P(e, c)));
        const igual = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9 && Math.abs(a[2] - b[2]) < 1e-9;
        capas.de(capa).triangulo(q[0], q[1], q[2]);
        if (!igual(q[2], q[3])) capas.de(capa).triangulo(q[0], q[2], q[3]);
        cuenta(4);
        break;
      }
      case 'SOLID': case 'TRACE': {
        const M = mul(M0, ocs(ext(e)));
        const q = [10, 11, 13, 12].map((c) => P(e, c)); // orden de AutoCAD: 1, 2, 4, 3
        const o = q.flatMap((p) => ap(M, ...p));
        cuenta(4);
        capas.de(capa).poligono([[...o, o[0], o[1], o[2]]], attrE(e));
        break;
      }
      case 'SPLINE': {
        const ctrl = [], fit = [], nudos = [], pesos = [];
        for (const [c, v] of e.p) {
          if (c === 10) ctrl.push([+v, 0, 0]); else if (c === 20 && ctrl.length) ctrl[ctrl.length - 1][1] = +v; else if (c === 30 && ctrl.length) ctrl[ctrl.length - 1][2] = +v;
          else if (c === 11) fit.push([+v, 0, 0]); else if (c === 21 && fit.length) fit[fit.length - 1][1] = +v; else if (c === 31 && fit.length) fit[fit.length - 1][2] = +v;
          else if (c === 40) nudos.push(+v); else if (c === 41) pesos.push(+v);
        }
        const g = +valor(e, 71, 3), cerrada = (+valor(e, 70, 0) & 1) === 1;
        const pts = ctrl.length >= 2 ? nurbs(g, nudos, ctrl, pesos, Math.min(2000, ctrl.length * 10)) : fit.flat();
        if (pts.length >= 6) linea(capa, pts, M0, cerrada, attrE(e));
        break;
      }
      case 'TEXT': case 'ATTRIB': {
        if (e.t === 'ATTRIB' && (+valor(e, 70, 0) & 1)) break; // atributo invisible
        const M = mul(M0, ocs(ext(e)));
        const alin = +valor(e, 72, 0) || +valor(e, e.t === 'ATTRIB' ? 74 : 73, 0); // en ATTRIB, el 73 es la longitud del campo
        const p = ap(M, ...P(e, alin && valor(e, 11, null) != null ? 11 : 10));
        const txt = limpiarTexto(String(valor(e, 1, '')), false);
        capas.de(capa).texto(p[0], p[1], p[2], txt, +valor(e, 40, 0) * escalaDe(M), anguloDe(M, +valor(e, 50, 0) * Math.PI / 180), attrE(e));
        break;
      }
      case 'MTEXT': {
        let txt = '';
        for (const [c, v] of e.p) if (c === 3) txt += v;
        txt += String(valor(e, 1, ''));
        const p = ap(M0, ...P(e, 10));
        // giro: vector de dirección (11/21) si viene; si no, código 50. La referencia DXF dice radianes,
        // pero se toma en grados, como hace ezdxf. [Sin comprobar con AutoCAD: pendiente de un MTEXT girado real.]
        let rot = +valor(e, 50, 0) * Math.PI / 180;
        const dx = valor(e, 11, null);
        if (dx != null) rot = Math.atan2(+valor(e, 21, 0), +dx);
        capas.de(capa).texto(p[0], p[1], p[2], limpiarTexto(txt, true), +valor(e, 40, 0) * escalaDe(M0), anguloDe(M0, rot), attrE(e));
        break;
      }
      case 'INSERT': {
        const nombre = String(valor(e, 2, ''));
        const b = bloques.get(nombre);
        const ins = P(e, 10), sx = +valor(e, 41, 1) || 1, sy = +valor(e, 42, 1) || 1, sz = +valor(e, 43, 1) || 1, rot = +valor(e, 50, 0) * Math.PI / 180;
        const nc = Math.max(1, +valor(e, 70, 1) || 1), nf = Math.max(1, +valor(e, 71, 1) || 1), dc = +valor(e, 44, 0), df = +valor(e, 45, 0);
        const O = mul(M0, ocs(ext(e)));
        // punto de inserción con el nombre del bloque y sus atributos
        const attr = { tipo: 'INSERT', bloque: nombre };
        if (valor(e, 5, null) != null) attr.handle = String(valor(e, 5));
        for (const a of e.at || []) { const tag = limpiarTexto(String(valor(a, 2, ''))); if (tag) attr[tag] = limpiarTexto(String(valor(a, 1, ''))); }
        const pi = ap(O, ...ins); cuenta(1);
        capas.de(capa).punto(pi[0], pi[1], pi[2], attr);
        // lo que se dibuja a continuación es de esta inserción (en las anidadas, de la de fuera)
        const fuera = !capas.bloque;
        if (fuera) { puntosBloque.push(attr); capas.bloque = puntosBloque.length; }
        if (b && !/^\*(Model|Paper)_Space/i.test(nombre) && !(b.flags & 4)) {
          if (enPila.has(nombre) || prof > 12) { avisos.add('Hay bloques anidados en bucle o a demasiada profundidad: se cortan.'); }
          else {
            enPila.add(nombre);
            const c = Math.cos(rot), s = Math.sin(rot);
            for (let f = 0; f < nf; f++) for (let k = 0; k < nc; k++) {
              const ox = k * dc, oy = f * df; // desplazamiento de la matriz, en el giro del bloque
              const T = [c * sx, -s * sy, 0, ins[0] + c * ox - s * oy, s * sx, c * sy, 0, ins[1] + s * ox + c * oy, 0, 0, sz, ins[2]];
              const B = [1, 0, 0, -b.base[0], 0, 1, 0, -b.base[1], 0, 0, 1, -b.base[2]];
              procesar(b.ents, mul(O, mul(T, B)), capa, prof + 1);
            }
            enPila.delete(nombre);
          }
        } else if (!b) avisos.add(`Falta la definición de algún bloque (p. ej. «${nombre}»).`);
        else if (b.flags & 4) avisos.add('Las referencias externas (xref) no se cargan.');
        for (const a of e.at || []) entidad(a, M0, capa, prof);
        if (fuera) capas.bloque = 0;
        break;
      }
      case 'DIMENSION': {
        const b = bloques.get(String(valor(e, 2, '')));
        if (b) procesar(b.ents, M0, capa, prof + 1);
        break;
      }
      case 'LEADER': {
        const pts = [];
        for (const [c, v] of e.p) { if (c === 10) pts.push(+v, 0, 0); else if (c === 20) pts[pts.length - 2] = +v; else if (c === 30) pts[pts.length - 1] = +v; }
        if (pts.length >= 6) linea(capa, pts, M0, false, attrE(e));
        break;
      }
      case 'HATCH': {
        const anillos = contornosHatch(e);
        if (!anillos.length) { omitidas.set('HATCH sin contorno legible', (omitidas.get('HATCH sin contorno legible') || 0) + 1); break; }
        const M = mul(M0, ocs(ext(e)));
        const patron = String(valor(e, 2, ''));
        const attr = attrE(e, { patron, solido: +valor(e, 70, 0) === 1 ? 'sí' : 'no' });
        // en coordenadas del dibujo, cerrados repitiendo el primer vértice
        const aMundo = (r) => { const o = []; for (let i = 0; i < r.length; i += 3) o.push(...ap(M, r[i], r[i + 1], r[i + 2])); o.push(o[0], o[1], o[2]); cuenta(o.length / 3); return o; };
        for (const pol of agruparAnillos(anillos)) capas.de(capa).poligono(pol.map(aMundo), attr);
        break;
      }
      case 'ACAD_PROXY_ENTITY': {
        const g = graficosProxy(bytesProxy(e));
        // superficie de Civil 3D: sus triángulos salen de sus datos, no de su dibujo, que depende del estilo; las curvas y etiquetas dibujadas se conservan
        const sup = prof === 0 ? op.superficies?.get(handleDe(e)) : null;
        if (sup) { superficie(sup, g.mallas, capa); g.mallas = []; if (!g.lineas.length && !g.textos.length) break; }
        const nada = !g.lineas.length && !g.textos.length && !g.mallas.length;
        const clase = claseProxy(e, op.clases || clases, op.clasesPorHandle);
        const tp = TIPOS_PUNTO.find((t) => t.re.test(clase || ''));
        // un punto COGO puede venir sin su dibujo (Civil 3D no siempre lo guarda): se crea con sus datos del nodo.
        // Dentro de un bloque no, porque sin cruz no se puede comprobar su posición
        const datosNodo = tp?.nodo ? op.cogo?.get(handleDe(e)) : null;
        if (nada && !(datosNodo && prof === 0)) { omitidas.set('ACAD_PROXY_ENTITY (sin gráficos guardados)', (omitidas.get('ACAD_PROXY_ENTITY (sin gráficos guardados)') || 0) + 1); break; }
        if (!sup) proxies++;
        const attr = attrE(e, { tipo: 'Objeto proxy', ...(clase ? { clase } : {}) });
        if (tp) {
          const r = (porTipo[tp.capa] ||= { ok: 0, mal: 0, nodo: 0, desacuerdo: 0 });
          let pc = datosNodo;
          const p = puntoDeProxy(g);
          // comprobación: el punto del nodo debe caer en la cruz de su dibujo (si la tiene); si no, se usa la reconstrucción
          if (pc && p) {
            const [cx, cy] = ap(M0, p.xyz[0], p.xyz[1], p.xyz[2]);
            if (Math.hypot(cx - pc.x, cy - pc.y) > TOL_CRUZ) { pc = null; r.desacuerdo++; }
          }
          if (pc) {
            // datos propios del punto (número, coordenadas y descripción del AECC_POINT_NODE): no dependen del estilo
            const at = { punto: String(pc.numero), codigo: pc.descripcion, ...(pc.nombre ? { nombre: pc.nombre } : {}), ...(isFinite(pc.z) ? { cota: pc.z } : {}), ...(pc.grupo ? { grupo: pc.grupo } : {}), origen: tp.origen, 'capa CAD': capa, handle: attr.handle };
            capas.de(tp.capa).punto(pc.x, pc.y, pc.z, at); r.nodo++;
          } else if (p) {
            // con la cruz a cota 0 la Z sale de la etiqueta: es la cota real y no se mueve con un bloque
            const [x, y, z0] = ap(M0, ...p.xyz), z = p.zEtiqueta ? p.xyz[2] : z0;
            const at = { punto: p.numero, codigo: p.descripcion, ...(p.cota != null ? { cota: p.cota } : {}), ...(datosNodo?.grupo ? { grupo: datosNodo.grupo } : {}), origen: tp.origen, 'capa CAD': capa, ...(attr.handle ? { handle: attr.handle } : {}) };
            capas.de(tp.capa).punto(x, y, z, at); r.ok++;
          } else r.mal++;
        }
        for (const l of g.lineas) linea(capa, l.xyz, M0, l.cerrada, attr);
        for (const t of g.textos) { const p = ap(M0, ...t.p); capas.de(capa).texto(p[0], p[1], p[2], t.texto, t.altura * escalaDe(M0), anguloDe(M0, t.rot * Math.PI / 180), attr); }
        for (const m of g.mallas) { const xyz = []; for (let i = 0; i < m.xyz.length; i += 3) xyz.push(...ap(M0, m.xyz[i], m.xyz[i + 1], m.xyz[i + 2])); cuenta(xyz.length / 3); capas.de(capa).malla(xyz, m.tri); }
        if (g.otras) avisos.add('Algunos gráficos de objetos proxy no se han podido interpretar.');
        break;
      }
      case 'ATTDEF': case 'VIEWPORT': case 'SEQEND': case 'ENDBLK': break;
      default: omitidas.set(e.t, (omitidas.get(e.t) || 0) + 1);
    }
  }

  /** Carga una superficie en su propia capa, con el color y la visibilidad de su capa CAD. */
  function superficie({ nombre, xyz, tri }, dibujadas, capaCad) {
    const base = !nombre ? 'Superficie' : /^superficie\b/i.test(nombre) ? nombre : `Superficie ${nombre}`;
    let n = base;
    for (let k = 2; capasSup.has(n) || capasTabla.has(n); k++) n = `${base} (${k})`;
    const c = capas.de(n), cad = capasTabla.get(capaCad);
    if (cad) c.color = cad.color;
    capasSup.set(n, capaCad);
    c.malla(xyz, tri); cuenta(xyz.length / 3);
    avisos.add(`Superficie de Civil 3D «${nombre || n}»: ${tri.length / 3} triángulos leídos de sus datos, en la capa «${n}» (no dependen de su estilo).`);
    // el dibujo solo sirve de comprobación: puede repetir la superficie (bandas de color), pero si enseña menos, Civil 3D oculta una parte
    const dibujada = dibujadas.reduce((s, m) => s + areaPlanta(m.xyz, m.tri), 0);
    if (dibujada && dibujada < areaPlanta(xyz, tri) * 0.999) avisos.add(`Superficie de Civil 3D «${nombre || n}»: aquí se ve entera, pero en su dibujo Civil 3D oculta una parte (una máscara o un contorno). Compruébala.`);
  }

  procesar(entidades, ID, null, 0);
  const lista = capas.cerrar();
  for (const c of lista) if (capasTabla.get(capasSup.get(c.nombre) ?? c.nombre)?.apagada) c.visible = false;
  if (lista.some((c) => !c.visible)) avisos.add('Las capas apagadas o inutilizadas en el dibujo se cargan ocultas.');
  const deNodo = Object.values(porTipo).reduce((s, r) => s + r.nodo, 0);
  if (deNodo) proxies -= deNodo; // esos puntos sí tienen sus datos propios
  if (proxies) avisos.add(`${proxies} objeto${proxies > 1 ? 's' : ''} proxy (p. ej. puntos COGO o superficies de Civil 3D) se muestra${proxies > 1 ? 'n' : ''} con su representación gráfica guardada: líneas, textos y caras, sin sus datos propios.`);
  for (const [capa, r] of Object.entries(porTipo)) {
    if (r.desacuerdo) avisos.add(`${r.desacuerdo} punto${r.desacuerdo > 1 ? 's' : ''} COGO de «${capa}» no coincide${r.desacuerdo > 1 ? 'n' : ''} con su dibujo: se ha${r.desacuerdo > 1 ? 'n' : ''} reconstruido desde la cruz y las etiquetas.`);
    if (r.nodo) avisos.add(`${r.nodo} punto${r.nodo > 1 ? 's' : ''} COGO de Civil 3D en la capa «${capa}» con su número, coordenadas y descripción leídos del dibujo (no de sus etiquetas).`);
    if (r.ok) avisos.add(`${r.ok} punto${r.ok > 1 ? 's' : ''} reconstruido${r.ok > 1 ? 's' : ''} desde su dibujo en la capa «${capa}» (XY del centro de la cruz; número, cota y descripción de sus etiquetas). Dependen del estilo del punto: compruébalos.`);
    if (r.mal) avisos.add(`${r.mal} punto${r.mal > 1 ? 's' : ''} de «${capa}» no se ha${r.mal > 1 ? 'n' : ''} podido reconstruir (su dibujo no tiene una cruz reconocible): solo se muestra${r.mal > 1 ? 'n' : ''} su dibujo.`);
  }
  for (const [t, n] of omitidas) avisos.add(`${n} entidad${n > 1 ? 'es' : ''} ${t} no se muestra${n > 1 ? 'n' : ''}${t === 'HATCH' ? ' (sombreados)' : ''}.`);
  const insunits = numeroUnidades(cab.$INSUNITS), unidades = nombreUnidades(insunits);
  if (insunits && insunits !== 6) avisos.add(`Unidades del dibujo: ${unidades} (no se convierten).`);
  return nuevoArchivo(nombreArchivo, 'DXF ' + (info.ver || '') + (info.cod === 'binario' ? ' binario' : ''), null, lista, [...avisos],
    { version: info.ver, codificacion: info.cod, unidades, insunits, ...(puntosBloque.length ? { bloques: { puntos: puntosBloque, dentro: capas.dentro } } : {}) });
}

/** Área en planta de una malla. */
function areaPlanta(xyz, tri) {
  let s = 0;
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [tri[i] * 3, tri[i + 1] * 3, tri[i + 2] * 3];
    s += Math.abs((xyz[b] - xyz[a]) * (xyz[c + 1] - xyz[a + 1]) - (xyz[c] - xyz[a]) * (xyz[b + 1] - xyz[a + 1])) / 2;
  }
  return s;
}

/** Handle de una entidad en mayúsculas, como en los datos que se leen aparte del DWG ('' si no tiene). */
const handleDe = (e) => String(valor(e, 5, '')).toUpperCase();

function valor(e, codigo, def) {
  for (const p of e.p) if (p[0] === codigo) return typeof p[1] === 'string' ? p[1].trim() : p[1];
  return def;
}

// ---------- sombreados (HATCH) ----------
// Contornos de un HATCH en su sistema propio (OCS), como anillos [x, y, z, …] sin repetir el primer vértice.
// Formato: punto de elevación (10/20/30), 91 = nº de contornos y, por cada uno, 92 = tipo; si es polilínea
// (bit 2): 72 hay curvatura, 73 cerrada, 93 nº de vértices y 10/20[/42]; si no: 93 nº de aristas y cada una
// 72 = tipo (1 línea, 2 arco, 3 arco de elipse, 4 spline). Después, 97 = nº de objetos de origen y sus 330.
function contornosHatch(e) {
  const p = e.p;
  let k = p.findIndex(([c]) => c === 91);
  if (k < 0) return [];
  let z = 0;
  for (let i = 0; i < k; i++) if (p[i][0] === 30) { z = +p[i][1]; break; }
  const n = +p[k][1]; k++;
  const num = (c) => { // valor del siguiente código c (saltando los que no se esperan)
    while (k < p.length && p[k][0] !== c) k++;
    return k < p.length ? +p[k++][1] : NaN;
  };
  const anillos = [];
  for (let a = 0; a < n && k < p.length; a++) {
    const tipo = num(92);
    if (!isFinite(tipo)) break;
    const pts = [];
    if (tipo & 2) {
      // polilínea
      const conCurva = num(72); num(73); // 73 = cerrada: los contornos de un sombreado siempre lo son
      const nv = num(93), v = [];
      for (let i = 0; i < nv; i++) {
        const x = num(10), y = num(20);
        const b = conCurva && k < p.length && p[k][0] === 42 ? +p[k++][1] : 0;
        v.push([x, y, z, b]);
      }
      if (v.length >= 2) pts.push(...conBulge(v, true));
    } else {
      const ne = num(93);
      for (let i = 0; i < ne; i++) {
        const t = num(72), seg = [];
        if (t === 1) { seg.push(num(10), num(20), z, num(11), num(21), z); }
        else if (t === 2 || t === 3) {
          const cx = num(10), cy = num(20);
          let mx = 0, my = 0, r = 0, k2 = 1;
          if (t === 2) r = num(40); else { mx = num(11); my = num(21); k2 = num(40); }
          let s = num(50) * Math.PI / 180, f = num(51) * Math.PI / 180;
          const ccw = num(73);
          // en sentido horario AutoCAD guarda los ángulos reflejados: se recorre de −s a −f hacia atrás
          if (!ccw) { s = -s; f = -f; }
          let d = ccw ? f - s : s - f;
          while (d <= 1e-12) d += 2 * Math.PI;
          if (d > 2 * Math.PI) d = 2 * Math.PI;
          const m = Math.max(4, Math.ceil(d / PASO_ARCO));
          const L = Math.hypot(mx, my), ux = t === 3 ? mx / L : 1, uy = t === 3 ? my / L : 0;
          const ra = t === 3 ? L : r, rb = t === 3 ? L * k2 : r;
          for (let j = 0; j <= m; j++) {
            const ang = s + (ccw ? 1 : -1) * d * j / m;
            const ex = ra * Math.cos(ang), ey = rb * Math.sin(ang);
            seg.push(cx + ex * ux - ey * uy, cy + ex * uy + ey * ux, z);
          }
        } else if (t === 4) {
          const grado = num(94), racional = num(73); num(74);
          const nn = num(95), nc = num(96), nudos = [], ctrl = [], pesos = [];
          for (let j = 0; j < nn; j++) nudos.push(num(40));
          for (let j = 0; j < nc; j++) {
            ctrl.push([num(10), num(20), z]);
            if (racional && k < p.length && p[k][0] === 42) pesos.push(+p[k++][1]);
          }
          // datos de ajuste (desde AutoCAD 2010): 97 = nº de puntos de ajuste, 11/21 y tangentes 12/22, 13/23
          if (k < p.length && p[k][0] === 97 && (p[k + 1]?.[0] === 11 || p[k + 1]?.[0] === 97 || p[k + 1]?.[0] === 72 || p[k + 1]?.[0] === 12)) {
            const nf = +p[k++][1];
            for (let j = 0; j < nf; j++) { num(11); num(21); }
            while (k < p.length && [12, 22, 13, 23].includes(p[k][0])) k++;
          }
          if (ctrl.length >= 2) seg.push(...nurbs(grado || 3, nudos, ctrl, pesos, Math.min(400, ctrl.length * 10)));
        } else break;
        // cada arista empieza donde acaba la anterior: no se repite el vértice común
        const desde = pts.length >= 3 && seg.length >= 3 && Math.abs(pts[pts.length - 3] - seg[0]) < 1e-9 && Math.abs(pts[pts.length - 2] - seg[1]) < 1e-9 ? 3 : 0;
        for (let j = desde; j < seg.length; j++) pts.push(seg[j]);
      }
      // quitar el último vértice si coincide con el primero
      if (pts.length >= 6 && Math.abs(pts[0] - pts[pts.length - 3]) < 1e-9 && Math.abs(pts[1] - pts[pts.length - 2]) < 1e-9) pts.length -= 3;
    }
    // objetos de origen
    if (k < p.length && p[k][0] === 97) { const ns = +p[k++][1]; for (let j = 0; j < ns && k < p.length && p[k][0] === 330; j++) k++; }
    if (pts.length >= 9 && pts.every(Number.isFinite)) anillos.push(pts);
  }
  return anillos;
}

/** Agrupa anillos en polígonos por anidamiento: profundidad par = contorno exterior, impar = hueco del que lo contiene. */
function agruparAnillos(anillos) {
  const dentroDe = (r, x, y) => {
    let c = false;
    for (let i = 0, j = r.length - 3; i < r.length; j = i, i += 3) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const area = (r) => { let s = 0; for (let i = 0, j = r.length - 3; i < r.length; j = i, i += 3) s += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(s / 2); };
  const info = anillos.map((r, i) => ({ r, i, a: area(r) }));
  for (const o of info) {
    o.padres = info.filter((q) => q !== o && q.a > o.a && dentroDe(q.r, o.r[0], o.r[1]));
    o.prof = o.padres.length;
  }
  const exteriores = info.filter((o) => o.prof % 2 === 0).map((o) => ({ o, pol: [o.r] }));
  for (const o of info) {
    if (o.prof % 2 === 0) continue;
    // el padre inmediato es el de menor área entre los que lo contienen
    const padre = o.padres.reduce((m, q) => (!m || q.a < m.a ? q : m), null);
    const ext = exteriores.find((x) => x.o === padre);
    if (ext) ext.pol.push(o.r); else exteriores.push({ o, pol: [o.r] });
  }
  return exteriores.map((x) => x.pol);
}

// ---------- puntos de Civil 3D y de MDT reconstruidos desde su dibujo ----------
// Clases de objeto que son puntos topográficos. Su dibujo guardado es una cruz (dos trazos que se cortan en su
// punto medio: en aspa en Civil 3D, en + en MDT) más una etiqueta por dato (número, cota, descripción).
const TOL_CRUZ = 0.01; // m: distancia máxima entre el punto leído del AECC_POINT_NODE y el centro de su cruz
const TIPOS_PUNTO = [
  { re: /^AECC_COGO_POINT$/, capa: 'Puntos COGO', origen: 'Civil 3D', nodo: true }, // nodo: sus datos pueden venir del AECC_POINT_NODE
  { re: /^PUNTO MDT/, capa: 'Puntos MDT', origen: 'MDT' },
];

/** Clase de una entidad proxy: por su código 91 en CLASSES; si es 498 (sin clase), por su handle. */
function claseProxy(e, clases, porHandle) {
  const c = +valor(e, 91, 0);
  if (c >= 500 && clases[c - 500]) return clases[c - 500];
  return porHandle?.get(handleDe(e)) || null;
}

/**
 * Punto a partir de los gráficos de su proxy: { xyz, numero, cota, descripcion } o null si no hay cruz.
 * XY = centro de la cruz; Z = la de la cruz si no es 0, y si no, la de la etiqueta de cota.
 * Textos: el primer decimal es la cota; el entero (o, si no hay, un nombre como TS0108) el número; el resto, la descripción.
 */
export function puntoDeProxy(g) {
  const segs = g.lineas.filter((l) => l.xyz.length === 6).map((l) => {
    const a = l.xyz;
    return { m: [(a[0] + a[3]) / 2, (a[1] + a[4]) / 2, (a[2] + a[5]) / 2], d: [a[3] - a[0], a[4] - a[1]], L: Math.hypot(a[3] - a[0], a[4] - a[1]) };
  }).filter((s) => s.L > 0);
  let centro = null;
  for (let i = 0; i < segs.length && !centro; i++) for (let j = i + 1; j < segs.length; j++) {
    const a = segs[i], b = segs[j], tol = 1e-3 * Math.max(a.L, b.L);
    const cruzan = Math.abs(a.d[0] * b.d[0] + a.d[1] * b.d[1]) < 0.2 * a.L * b.L; // casi perpendiculares
    if (cruzan && Math.hypot(a.m[0] - b.m[0], a.m[1] - b.m[1]) <= tol) { centro = [(a.m[0] + b.m[0]) / 2, (a.m[1] + b.m[1]) / 2, (a.m[2] + b.m[2]) / 2]; break; }
  }
  if (!centro) return null;
  let cota = null; const resto = [];
  for (const t of g.textos) {
    const s = String(t.texto).trim(); if (!s) continue;
    if (cota == null && /^[-+]?\d+[.,]\d+$/.test(s)) cota = +s.replace(',', '.');
    else resto.push(s);
  }
  // número: el texto entero; si no hay, un nombre con letras y cifras sin espacios (TS0108, BL-67)
  let iN = resto.findIndex((s) => /^\d+$/.test(s));
  if (iN < 0) iN = resto.findIndex((s) => /^[A-Za-z_-]*\d[\w.-]*$/.test(s));
  const numero = iN >= 0 ? resto[iN] : '', desc = resto.filter((_, i) => i !== iN);
  const zEtiqueta = centro[2] === 0;
  const z = zEtiqueta ? (cota ?? NaN) : centro[2];
  return { xyz: [centro[0], centro[1], z], numero, cota, descripcion: desc.join(' '), zEtiqueta };
}

// ---------- gráficos de entidades proxy (objetos de Civil 3D y de otras aplicaciones) ----------
// Una ACAD_PROXY_ENTITY guarda su dibujo como una lista de órdenes binarias (códigos 92 = tamaño y 310 = datos):
// int32 tamaño total, int32 nº de órdenes; cada orden: int32 tamaño (con la cabecera), int32 tipo, datos.
// Se interpretan las geométricas; las de atributos (color, capa, tipo de línea…) se ignoran: manda la capa de la entidad.
const PG = { CIRCULO: 2, CIRCULO3P: 3, ARCO: 4, ARCO3P: 5, POLILINEA: 6, POLIGONO: 7, MALLA: 8, CASCARA: 9, TEXTO: 10, TEXTO2: 11, MATRIZ: 29, MATRIZ2: 30, FIN_MATRIZ: 31, POLILINEA_NORMALES: 32, TEXTO_U: 36, TEXTO2_U: 38 };
const ATRIBUTOS_PG = new Set([1, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 34, 35]);

/** Devuelve { lineas: [{ xyz, cerrada }], textos: [{ p, texto, altura, rot }], mallas: [{ xyz, tri }], otras } en coordenadas del dibujo. */
export function graficosProxy(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = { lineas: [], textos: [], mallas: [], otras: 0 };
  if (b.length < 8) return out;
  const n = dv.getInt32(4, true);
  let M = ID; const pila = [];
  const P = (o) => ap(M, dv.getFloat64(o, true), dv.getFloat64(o + 8, true), dv.getFloat64(o + 16, true));
  const V = (o) => [dv.getFloat64(o, true), dv.getFloat64(o + 8, true), dv.getFloat64(o + 16, true)];
  const cruz = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
  const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
  const cadena = (o, fin, utf16) => { // terminada en nulo; devuelve [texto, desplazamiento tras el relleno a 4 bytes]
    if (utf16) { let j = o; while (j + 1 < fin && (b[j] || b[j + 1])) j += 2; return [new TextDecoder('utf-16le').decode(b.subarray(o, j)), o + Math.ceil((j - o + 2) / 4) * 4]; }
    let j = o; while (j < fin && b[j]) j++;
    return [decodificar(b.subarray(o, j)).texto, o + Math.ceil((j - o + 1) / 4) * 4];
  };
  // arco en el espacio: centro c, radio r, normal nn, vector inicial s, barrido (rad); se transforma con M al final
  const arco3 = (c, r, nn, s, barrido) => {
    const N = unit(nn), S = unit(s), T = cruz(N, S), m = Math.max(8, Math.ceil(Math.abs(barrido) / PASO_ARCO)), o = [];
    for (let i = 0; i <= m; i++) { const t = barrido * i / m; o.push(...ap(M, c[0] + r * (Math.cos(t) * S[0] + Math.sin(t) * T[0]), c[1] + r * (Math.cos(t) * S[1] + Math.sin(t) * T[1]), c[2] + r * (Math.cos(t) * S[2] + Math.sin(t) * T[2]))); }
    return o;
  };
  const circunferencia3p = (a, b2, c) => { // centro y normal del círculo que pasa por tres puntos
    const ab = [b2[0] - a[0], b2[1] - a[1], b2[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], N = cruz(ab, ac), nn = N[0] ** 2 + N[1] ** 2 + N[2] ** 2;
    if (nn < 1e-24) return null;
    const ab2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2, ac2 = ac[0] ** 2 + ac[1] ** 2 + ac[2] ** 2;
    const t1 = cruz(N, ab), t2 = cruz(ac, N);
    const k = [(ac2 * t1[0] + ab2 * t2[0]) / (2 * nn), (ac2 * t1[1] + ab2 * t2[1]) / (2 * nn), (ac2 * t1[2] + ab2 * t2[2]) / (2 * nn)];
    return { c: [a[0] + k[0], a[1] + k[1], a[2] + k[2]], r: Math.hypot(...k), n: N };
  };
  let o = 8;
  for (let i = 0; i < n && o + 8 <= b.length; i++) {
    const tam = dv.getInt32(o, true), tipo = dv.getInt32(o + 4, true), d = o + 8, fin = o + tam;
    if (tam < 8 || fin > b.length) break;
    try {
      switch (tipo) {
        case PG.POLILINEA: case PG.POLIGONO: case PG.POLILINEA_NORMALES: {
          const k = dv.getInt32(d, true), xyz = [];
          for (let j = 0; j < k; j++) xyz.push(...P(d + 4 + j * 24));
          if (k >= 2) out.lineas.push({ xyz, cerrada: tipo === PG.POLIGONO });
          break;
        }
        case PG.CIRCULO: {
          const c = V(d), r = dv.getFloat64(d + 24, true), nn = V(d + 32);
          const ax = apv(ocs(nn), 1, 0, 0), xyz = arco3(c, r, nn, ax, 2 * Math.PI);
          xyz.length -= 3; out.lineas.push({ xyz, cerrada: true });
          break;
        }
        case PG.ARCO: {
          const c = V(d), r = dv.getFloat64(d + 24, true), nn = V(d + 32), s = V(d + 56), barrido = dv.getFloat64(d + 80, true);
          out.lineas.push({ xyz: arco3(c, r, nn, s, barrido), cerrada: false });
          break;
        }
        case PG.CIRCULO3P: case PG.ARCO3P: {
          const a = V(d), b2 = V(d + 24), c = V(d + 48), k = circunferencia3p(a, b2, c);
          if (!k) { out.lineas.push({ xyz: [...ap(M, ...a), ...ap(M, ...c)], cerrada: false }); break; }
          const s = [a[0] - k.c[0], a[1] - k.c[1], a[2] - k.c[2]];
          if (tipo === PG.CIRCULO3P) { const xyz = arco3(k.c, k.r, k.n, s, 2 * Math.PI); xyz.length -= 3; out.lineas.push({ xyz, cerrada: true }); break; }
          // barrido de a a c en el sentido que pasa por b
          const ang = (p) => { const v = [p[0] - k.c[0], p[1] - k.c[1], p[2] - k.c[2]], S = unit(s), T = cruz(unit(k.n), S); let t = Math.atan2(v[0] * T[0] + v[1] * T[1] + v[2] * T[2], v[0] * S[0] + v[1] * S[1] + v[2] * S[2]); if (t < 0) t += 2 * Math.PI; return t; };
          out.lineas.push({ xyz: arco3(k.c, k.r, k.n, s, ang(c)), cerrada: false });
          break;
        }
        case PG.MALLA: {
          const filas = dv.getInt32(d, true), cols = dv.getInt32(d + 4, true), xyz = [], tri = [];
          for (let j = 0; j < filas * cols; j++) xyz.push(...P(d + 8 + j * 24));
          for (let r = 0; r < filas - 1; r++) for (let c = 0; c < cols - 1; c++) { const a = r * cols + c; tri.push(a, a + 1, a + cols + 1, a, a + cols + 1, a + cols); }
          if (tri.length) out.mallas.push({ xyz, tri });
          break;
        }
        case PG.CASCARA: {
          const nv = dv.getInt32(d, true), xyz = [];
          for (let j = 0; j < nv; j++) xyz.push(...P(d + 4 + j * 24));
          let q = d + 4 + nv * 24;
          const nl = dv.getInt32(q, true); q += 4;
          const tri = [], finLista = q + nl * 4;
          while (q < finLista) {
            const k = dv.getInt32(q, true); q += 4;
            const m = Math.abs(k), idx = [];
            for (let j = 0; j < m; j++) { idx.push(dv.getInt32(q, true)); q += 4; }
            if (k > 0) for (let j = 1; j < m - 1; j++) tri.push(idx[0], idx[j], idx[j + 1]); // los anillos negativos son huecos: se omiten
          }
          if (tri.length && tri.every((t) => t >= 0 && t < nv)) out.mallas.push({ xyz, tri });
          break;
        }
        case PG.TEXTO: case PG.TEXTO_U: case PG.TEXTO2: case PG.TEXTO2_U: {
          const p = P(d), dir = apv(M, ...V(d + 48));
          let altura, texto;
          if (tipo === PG.TEXTO || tipo === PG.TEXTO_U) { altura = dv.getFloat64(d + 72, true); [texto] = cadena(d + 96, fin, tipo === PG.TEXTO_U); }
          else { let q; [texto, q] = cadena(d + 72, fin, tipo === PG.TEXTO2_U); altura = dv.getFloat64(q + 8, true); }
          if (texto) out.textos.push({ p, texto, altura: isFinite(altura) && altura > 0 ? altura : 1, rot: Math.atan2(dir[1], dir[0]) * 180 / Math.PI });
          break;
        }
        case PG.MATRIZ: case PG.MATRIZ2: {
          const m = []; for (let j = 0; j < 16; j++) m.push(dv.getFloat64(d + j * 8, true));
          // AcGeMatrix3d por filas (traslación en la cuarta columna); si viene traspuesta, se corrige
          const fila = Math.abs(m[3]) + Math.abs(m[7]) + Math.abs(m[11]) > 0 || Math.abs(m[12]) + Math.abs(m[13]) + Math.abs(m[14]) === 0;
          const T = fila ? [m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]] : [m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14]];
          pila.push(M); M = mul(M, T);
          break;
        }
        case PG.FIN_MATRIZ: if (pila.length) M = pila.pop(); break;
        default: if (!ATRIBUTOS_PG.has(tipo)) out.otras++;
      }
    } catch { out.otras++; }
    o = fin;
  }
  return out;
}

/** Bytes de los gráficos de una entidad proxy: códigos 310 (hexadecimal en DXF de texto, bytes en el binario). */
function bytesProxy(e) {
  const trozos = [];
  for (const [c, v] of e.p) {
    if (c !== 310) continue;
    if (v instanceof Uint8Array) trozos.push(v);
    else { const h = String(v).trim(), u = new Uint8Array(h.length >> 1); for (let i = 0; i < u.length; i++) u[i] = parseInt(h.substr(i * 2, 2), 16); trozos.push(u); }
  }
  const n = trozos.reduce((s, t) => s + t.length, 0), u8 = new Uint8Array(n);
  let o = 0; for (const t of trozos) { u8.set(t, o); o += t.length; }
  return u8;
}
