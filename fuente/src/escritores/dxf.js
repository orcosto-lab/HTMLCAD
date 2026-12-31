// DXF R12 (AC1009) en Windows-1252: la versión que abre cualquier programa de CAD.
// Estructura de cabecera y tablas de NoteCAD (validada en AutoCAD). Nombres de capa saneados:
// en R12, un espacio o un paréntesis en un nombre de capa hace que AutoCAD rechace el archivo entero
// (Wiki: dxf-autocad). Puntos → POINT; líneas → POLYLINE (3D si tienen cota, 2D si no o si es 0); arcos y círculos → ARC y
// CIRCLE; polígonos → POLYLINE cerradas; textos → TEXT; superficies → 3DFACE. Con op.bloques, cada punto es un bloque PUNTO (aspa y
// atributos NUMERO, COTA y CODIGO), como los puntos COGO de Civil 3D pasados a bloques de AutoCAD.
import { hexAAci } from '../nucleo/aci.js';
import { normalizar, RAD_SEX } from '../nucleo/angulos.js';
import { codificar, enUnaLinea, fmt } from '../nucleo/texto.js';
import { ATRIBUTOS, prepararCad, recorrerCad } from './cad.js';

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
  const n = (v) => fmt(isFinite(v) ? v : 0, dec), m = (v) => fmt(v, Math.max(4, dec)); // m: medidas del bloque
  const txt = (s) => enUnaLinea(s).slice(0, 250);

  const P = prepararCad(capas, op, { nombreCapa: nombreCapaR12, max: 31 });
  const b = P.extension, colores = new Map([...P.colores].map(([nm, c]) => [nm, c ? hexAAci(c) : 7]));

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

  const { brazo, x: xAt, y: yAt, visible: visibleAt } = P.bloque;
  const promptAt = { NUMERO: 'Número', COTA: 'Cota', CODIGO: 'Código' };
  if (op.bloques) {
    w(0, 'SECTION'); w(2, 'BLOCKS');
    w(0, 'BLOCK'); w(8, '0'); w(2, 'PUNTO'); w(70, 2); w(10, '0'); w(20, '0'); w(30, '0'); w(3, 'PUNTO');
    for (const [x0, y0, x1, y1] of [[-brazo, -brazo, brazo, brazo], [-brazo, brazo, brazo, -brazo]]) {
      w(0, 'LINE'); w(8, '0'); w(10, n(x0)); w(20, n(y0)); w(30, '0'); w(11, n(x1)); w(21, n(y1)); w(31, '0');
    }
    for (const t of ATRIBUTOS) {
      w(0, 'ATTDEF'); w(8, '0'); w(10, m(xAt)); w(20, m(yAt[t])); w(30, '0'); w(40, m(h)); w(1, ''); w(3, promptAt[t]); w(2, t); w(70, visibleAt[t] ? 0 : 1);
    }
    w(0, 'ENDBLK'); w(8, '0');
    w(0, 'ENDSEC');
  }

  w(0, 'SECTION'); w(2, 'ENTITIES');
  const { cuenta, avisos } = recorrerCad(capas, P, op, {
    punto(capa, x, y, z) { w(0, 'POINT'); w(8, capa); w(10, n(x)); w(20, n(y)); w(30, n(z)); },
    bloque(capa, x, y, z, val) {
      w(0, 'INSERT'); w(8, capa); w(66, 1); w(2, 'PUNTO'); w(10, n(x)); w(20, n(y)); w(30, n(z));
      for (const t of ATRIBUTOS) {
        w(0, 'ATTRIB'); w(8, capa); w(10, n(x + xAt)); w(20, n(y + yAt[t])); w(30, n(z)); w(40, n(h)); w(1, txt(val[t])); w(2, t); w(70, visibleAt[t] ? 0 : 1);
      }
      w(0, 'SEQEND'); w(8, capa);
    },
    // Con cota, siempre 3D y la Z en cada vértice, también si la línea es horizontal: en una POLYLINE 2D la cota va solo
    // en la cabecera, y la controladora Leica la coloca a 0. El 70 va antes de las coordenadas, como en los DXF de Leica.
    polilinea(capa, a, cerrada, tresD, sinZ) {
      w(0, 'POLYLINE'); w(8, capa); w(66, 1); w(70, (tresD ? 8 : 0) | (cerrada ? 1 : 0)); w(10, '0'); w(20, '0'); w(30, '0');
      for (let i = 0; i < a.length; i += 3) {
        w(0, 'VERTEX'); w(8, capa); if (tresD) w(70, 32);
        w(10, n(a[i])); w(20, n(a[i + 1])); w(30, n(isFinite(a[i + 2]) ? a[i + 2] : sinZ));
      }
      w(0, 'SEQEND'); w(8, capa);
    },
    // con 6 decimales como poco: el redondeo del centro y del radio separaría sus extremos de las líneas en que acaban
    arco(capa, a, z, esCirculo) {
      const f = (v) => fmt(v, Math.max(6, dec)), g = (v) => fmt(normalizar(v) * RAD_SEX, 9);
      w(0, esCirculo ? 'CIRCLE' : 'ARC'); w(8, capa); w(10, f(a.cx)); w(20, f(a.cy)); w(30, n(z)); w(40, f(a.r));
      if (!esCirculo) { w(50, g(a.a0)); w(51, g(a.a1)); }
    },
    texto(capa, x, y, z, alt, giro, s) { w(0, 'TEXT'); w(8, capa); w(10, n(x)); w(20, n(y)); w(30, n(z)); w(40, n(alt)); w(1, txt(s)); if (giro) w(50, fmt(giro, 4)); },
    cara(capa, p) {
      w(0, '3DFACE'); w(8, capa);
      [p[0], p[1], p[2], p[2]].forEach((q, j) => { w(10 + j, n(q[0])); w(20 + j, n(q[1])); w(30 + j, n(q[2])); });
    },
  });
  w(0, 'ENDSEC'); w(0, 'EOF');
  avisos.push(...P.avisosCapas('R12', ' para que AutoCAD las acepte en R12 (mayúsculas; espacios y símbolos pasan a «_»).'));
  return { bytes: codificar(L.join('\r\n') + '\r\n', 'windows-1252'), cuenta, avisos };
}
