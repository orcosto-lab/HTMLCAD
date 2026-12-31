// DWG 2018 (AC1032). Aquí se prepara el dibujo en binario (formato en fuente/vendor/escritor-dwg/src/lib.rs) y
// lo escribe el WASM de escritor-dwg, hecho con acadrust. Puntos → POINT, bloque PUNTO con atributos (op.bloques) o
// puntos COGO de Civil 3D (op.cogo); líneas → POLYLINE 3D si tienen cota y LWPOLYLINE si no; arcos y círculos → ARC y CIRCLE; polígonos → las mismas,
// cerradas; textos → TEXT; superficies → 3DFACE.
import { hexAAci } from '../nucleo/aci.js';
import { normalizar } from '../nucleo/angulos.js';
import { recuento } from '../nucleo/modelo.js';
import { gruposDeTexto } from '../nucleo/grupos.js';
import { enUnaLinea } from '../nucleo/texto.js';
import { UNIDADES } from '../nucleo/unidades.js';
import { codigoDe, numeroDe } from './comun.js';
import { ATRIBUTOS, plural, prepararCad, recorrerCad } from './cad.js';
import { descripcionDe, gruposDePuntos } from './grupos.js';

/** Nombre de capa válido en un DWG: sin los signos que AutoCAD no admite, y de 255 caracteres como mucho. */
// eslint-disable-next-line no-control-regex -- los caracteres de control tampoco valen
export const nombreCapaDwg = (s) => String(s || '').normalize('NFC').replace(/[<>/\\":;?*|=,`\u0000-\u001f]/g, '_').trim().slice(0, 255).trim() || 'SIN_NOMBRE';

/**
 * Estilo de los puntos COGO, en metros: el aspa, y la etiqueta con número, cota y código, uno debajo de otro. El nombre es
 * el de los dos estilos de Civil 3D, el de punto y el de etiqueta.
 */
export const ESTILO_COGO = { nombre: 'Topografia', altura: 0.3, aspa: 0.3, desfase: 0.05, hueco: 0.01, numero: true, cota: true, codigo: true };
/** El estilo con sus medidas multiplicadas por k. */
export const escalarEstilo = (e, k) => ({ ...e, altura: e.altura * k, aspa: e.aspa * k, desfase: e.desfase * k, hueco: e.hueco * k });
/** Nombre válido para un estilo de Civil 3D. «Standard» ya lo tiene el que trae todo dibujo. */
const nombreEstilo = (s) => {
  const n = String(s || '').trim() ? nombreCapaDwg(s).slice(0, 100).trim() : '';
  return n && n.toLowerCase() !== 'standard' ? n : ESTILO_COGO.nombre;
};

/** Con más puntos COGO no se guarda el dibujo de cada uno: acadrust necesita unos 5 KB por dibujo (690 MB con 100.000 puntos, frente a 220 sin él) y con 700.000 se agota la memoria del WASM. */
const MAX_DIBUJOS = 100000;
const MAX_NUMERO = 0x7ffffffe; // Civil 3D guarda el número de punto en 32 bits con signo

/** Escritor binario que crece según hace falta. */
class Binario {
  constructor() { this.u = new Uint8Array(1 << 16); this.v = new DataView(this.u.buffer); this.n = 0; }
  sitio(k) {
    if (this.n + k > this.u.length) {
      const u = new Uint8Array(Math.max(this.u.length * 2, this.n + k));
      u.set(this.u); this.u = u; this.v = new DataView(u.buffer);
    }
    const i = this.n; this.n += k; return i;
  }
  u8(x) { const i = this.sitio(1); this.v.setUint8(i, x); }
  u32(x) { const i = this.sitio(4); this.v.setUint32(i, x, true); }
  f64(...a) { let i = this.sitio(8 * a.length); for (const x of a) { this.v.setFloat64(i, x, true); i += 8; } }
  texto(s) {
    const t = enUnaLinea(s);
    if (!t) { this.u32(0); return; }
    const i = this.sitio(4 + 3 * t.length); // una letra ocupa 3 octetos como mucho
    const { written } = UTF8.encodeInto(t, this.u.subarray(i + 4));
    this.v.setUint32(i, written, true); this.n = i + 4 + written;
  }
  bytes() { return this.u.slice(0, this.n); }
}
const UTF8 = new TextEncoder();

/**
 * Número y nombre de cada punto COGO. Un número entero y libre se conserva; los repetidos y los vacíos reciben los
 * siguientes al mayor, y un número con letras pasa a ser el nombre del punto si no tiene ya uno (los leídos de Civil 3D).
 * attrs: atributos de los puntos. Devuelve { lista: [{ numero, nombre }], en el mismo orden, avisos }.
 */
export function numerarCogo(attrs) {
  const lista = [], usados = new Set(), nombres = new Set();
  let mayor = 0, repetidos = 0, vacios = 0, conLetras = 0, nombresRepetidos = 0;
  for (const at of attrs) {
    const t = enUnaLinea(numeroDe(at)).trim(), v = /^\d+$/.test(t) ? Number(t) : 0, p = { numero: 0, nombre: '' };
    let nombre = enUnaLinea(at?.nombre).trim();
    if (nombre === t) nombre = ''; // en otros formatos (KML, Shapefile…) el nombre es el número
    if (v > 0 && v <= MAX_NUMERO) {
      if (usados.has(v)) repetidos++;
      else { usados.add(v); p.numero = v; mayor = Math.max(mayor, v); }
    } else if (t === '' || v) vacios++; // también los que no caben en 32 bits
    else { conLetras++; nombre ||= t; }
    if (nombre) {
      // Civil 3D no admite dos nombres iguales, ni aunque cambien las mayúsculas
      const cl = nombre.toUpperCase();
      if (nombres.has(cl)) nombresRepetidos++; else { nombres.add(cl); p.nombre = nombre; }
    }
    lista.push(p);
  }
  const nuevos = lista.filter((p) => !p.numero);
  let sig = mayor + 1, libre = 1;
  for (const p of nuevos) {
    if (sig <= MAX_NUMERO) p.numero = sig++;
    else { while (usados.has(libre)) libre++; p.numero = libre; usados.add(libre); }
  }
  const avisos = [];
  if (nuevos.length) {
    const causas = [repetidos && plural(repetidos, 'repetido', 'repetidos'), vacios && plural(vacios, 'sin número válido', 'sin número válido'),
      conLetras && `${conLetras} con letras`].filter(Boolean);
    const [a, b] = minMax(nuevos.map((p) => p.numero));
    avisos.push(`${plural(nuevos.length, 'punto COGO con número nuevo', 'puntos COGO con número nuevo')} (${a === b ? a : `del ${a} al ${b}`}): ${causas.join(', ')}.${conLetras ? ' El número con letras queda como nombre del punto.' : ''}`);
  }
  if (nombresRepetidos) avisos.push(`${plural(nombresRepetidos, 'nombre de punto repetido', 'nombres de punto repetidos')}: Civil 3D no los admite y ${nombresRepetidos === 1 ? 'ese punto queda' : 'esos puntos quedan'} sin nombre.`);
  return { lista, avisos };
}
/** Menor y mayor de una lista larga (Math.min(...lista) falla con cientos de miles). */
const minMax = (l) => l.reduce((r, v) => [Math.min(r[0], v), Math.max(r[1], v)], [Infinity, -Infinity]);

/**
 * Prepara el dibujo para el WASM. op: las de escribirDxf y además cogo (puntos COGO de Civil 3D, con el código como
 * descripción), estiloCogo (como ESTILO_COGO), grupoCodigo (un grupo de puntos por código), grupos (los de los dibujos abiertos,
 * de prepararCapas, si se conservan) e insunits (con los números de AutoCAD).
 * Todas las medidas de op van en las unidades del dibujo. Devuelve { datos: Uint8Array, cuenta, avisos }.
 */
export function prepararDwg(capas, op = {}) {
  const h = op.altura || 0.5, bloques = !!op.bloques && !op.cogo;
  op = { ...op, bloques };
  const P = prepararCad(capas, op, { nombreCapa: nombreCapaDwg, max: 255 }), b = new Binario();
  const z0 = (z) => (isFinite(z) ? z : 0);
  b.u32(6); b.u8(op.insunits || 0); b.f64(h, P.extension[0], P.extension[1], P.extension[3], P.extension[4]);

  const nCapa = new Map([['0', 0], ...[...P.colores.keys()].map((nm, i) => [nm, i + 1])]);
  b.u32(P.colores.size);
  for (const [nombre, color] of P.colores) {
    b.texto(nombre);
    // el blanco y el negro van como 7, que AutoCAD ve sobre cualquier fondo; el resto, con su color exacto
    const m = /^#([0-9a-f]{6})$/i.exec(color || ''), exacto = m && hexAAci(color) !== 7, v = exacto ? parseInt(m[1], 16) : 0;
    b.u8(exacto ? 0 : 7); b.u8(v >> 16); b.u8((v >> 8) & 255); b.u8(v & 255);
  }
  b.u8(bloques ? 1 : 0);
  if (bloques) { b.f64(P.bloque.brazo, P.bloque.x); for (const t of ATRIBUTOS) { b.f64(P.bloque.y[t]); b.u8(P.bloque.visible[t] ? 1 : 0); } }

  b.u8(op.cogo ? 1 : 0);
  const e = { ...ESTILO_COGO, ...op.estiloCogo }, estilo = nombreEstilo(e.nombre);
  const imperial = !!UNIDADES[op.insunits]?.imperial;
  const muchos = capas.reduce((n, c) => n + recuento(c).puntos, 0) > MAX_DIBUJOS;
  if (op.cogo) {
    b.texto(estilo);
    b.f64(e.altura, e.aspa, e.desfase, e.hueco);
    for (const t of ['numero', 'cota', 'codigo']) b.u8(e[t] ? 1 : 0);
    // el dibujo de cada punto, para los programas que no saben hacer la etiqueta; en pies o pulgadas no se sabe a qué tamaño la saca Civil 3D
    b.u8(imperial || muchos ? 0 : 1);
  }

  const cogo = []; // se numeran todos juntos, después del recorrido
  const elemento = (tipo, capa) => { b.u8(tipo); b.u32(nCapa.get(capa)); };
  const { cuenta, avisos: av } = recorrerCad(capas, P, op, {
    punto(capa, x, y, z, at) {
      if (op.cogo) { cogo.push({ capa, x, y, z, at }); return; }
      elemento(1, capa); b.f64(x, y, z0(z));
    },
    bloque(capa, x, y, z, val) { elemento(4, capa); b.f64(x, y, z0(z)); for (const t of ATRIBUTOS) b.texto(val[t]); },
    polilinea(capa, a, cerrada, tresD, sinZ) {
      elemento(2, capa); b.u8((cerrada ? 1 : 0) | (tresD ? 2 : 0)); b.u32(a.length / 3);
      for (let i = 0; i < a.length; i += 3) b.f64(z0(a[i]), z0(a[i + 1]), isFinite(a[i + 2]) ? a[i + 2] : sinZ);
    },
    arco(capa, a, z, esCirculo) { elemento(esCirculo ? 7 : 8, capa); b.f64(a.cx, a.cy, z0(z), a.r); if (!esCirculo) b.f64(normalizar(a.a0), normalizar(a.a1)); },
    texto(capa, x, y, z, alt, giro, s) { elemento(3, capa); b.f64(z0(x), z0(y), z0(z), alt, giro || 0); b.texto(s); },
    cara(capa, p) { elemento(5, capa); for (const q of p) b.f64(z0(q[0]), z0(q[1]), z0(q[2])); },
  });

  const nums = numerarCogo(cogo.map((p) => p.at));
  cogo.forEach(({ capa, x, y, z, at }, i) => {
    const { numero, nombre } = nums.lista[i];
    elemento(6, capa); b.u32(numero); b.f64(x, y, z); b.texto(descripcionDe(codigoDe(at, ''))); b.texto(nombre);
  });
  // sin puntos COGO no hay grupos: tampoco los del dibujo que tienen regla
  const { lista: grupos, avisos: deGrupos } = !cogo.length ? { lista: [], avisos: [] } : gruposDePuntos(cogo.map(({ at }, i) => ({
    numero: nums.lista[i].numero, descripcion: descripcionDe(codigoDe(at, '')), grupos: op.grupos && at?.origen === 'Civil 3D' ? gruposDeTexto(at.grupo) : null,
  })), { porCodigo: !!op.grupoCodigo, previos: op.grupos });
  for (const g of grupos) {
    const l = g.patrones || g.numeros;
    b.u8(9); b.u32(0); b.texto(g.nombre); b.u8(g.patrones ? 1 : 2); b.u32(l.length);
    for (const v of l) { if (g.patrones) b.texto(v); else b.u32(v); }
  }
  const avisos = [...nums.avisos, ...deGrupos, ...av, ...P.avisosCapas('el DWG', ': en un DWG no puede haber dos nombres iguales ni signos como / : * ?')];
  if (cogo.length && estilo !== String(e.nombre ?? '').trim()) avisos.push(`El estilo de los puntos COGO se llama «${estilo}»: el nombre elegido no vale en Civil 3D.`);
  if (cogo.length && imperial) avisos.push('Dibujo en pies o pulgadas: la etiqueta de los puntos COGO sale con las medidas de Civil 3D, no con las elegidas.');
  if (cogo.length && muchos) avisos.push(`Más de ${MAX_DIBUJOS.toLocaleString('es-ES')} puntos COGO: van sin el dibujo de su etiqueta. En Civil 3D se ven igual; en OpenCAD Studio, sin etiqueta.`);
  return { datos: b.bytes(), cuenta, avisos };
}

/** Escribe el DWG con el WASM (sus bytes) a partir de los datos de prepararDwg. Devuelve sus bytes. */
export async function escribirDwg(wasm, datos) {
  // cada dibujo usa una copia nueva: su memoria (que solo crece) se libera al terminar, y un fallo no afecta al siguiente
  const { instance } = await WebAssembly.instantiate(wasm, { env: { ahora: () => Date.now() } });
  const x = instance.exports;
  let bien;
  try {
    const p = x.reservar(datos.length) >>> 0; // las direcciones llegan con signo
    new Uint8Array(x.memory.buffer, p, datos.length).set(datos);
    bien = x.escribir();
  } catch (e) {
    throw new Error('El dibujo no cabe en la memoria o el escritor de DWG ha fallado. Prueba con menos capas.', { cause: e });
  }
  const r = new Uint8Array(x.memory.buffer, x.salida() >>> 0, x.tam_salida() >>> 0).slice();
  if (!bien) throw new Error('Escritor de DWG: ' + new TextDecoder().decode(r));
  return r;
}
