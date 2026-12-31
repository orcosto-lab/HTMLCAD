// Grupos de puntos de Civil 3D de los puntos COGO que se escriben en un DWG: uno por código y los que traían los dibujos
// abiertos. Un grupo es una regla: por descripción (así entran solos los puntos que se añadan después con ese código) o,
// si no se puede, por números de punto.
import { conComodines, cumpleAlguno, esLiteral } from '../nucleo/grupos.js';
import { enUnaLinea } from '../nucleo/texto.js';
import { plural } from './cad.js';

/** Valores de una regla (patrones, o tramos de números seguidos): acadrust guarda cuántos son en un octeto, y con más el grupo sale vacío. */
const MAX_VALORES = 255;
/** Grupos por código: acadrust tarda 2 s con 500, 9 con 1.000 y 36 con 2.000. */
const MAX_CODIGOS = 500;
const MAX_NOMBRE = 255;
/** El grupo que Civil 3D crea en todo dibujo, con el nombre que tiene en inglés y en español. */
const RESERVADO = /^_(all points|todos los puntos)$/i;

const clave = (s) => s.toLowerCase();
const tramos = (nums) => { let n = 0, antes = NaN; for (const v of nums) { if (v !== antes + 1) n++; antes = v; } return n; };
const mismos = (a, b) => a.size === b.size && [...a].every((n) => b.has(n));

/** Descripción con que sale un punto COGO: su código, en una línea y sin espacios alrededor. */
export const descripcionDe = (codigo) => enUnaLinea(codigo).trim();

/**
 * puntos: [{ numero, descripcion, grupos: nombres de los grupos que tenía, o nada }], con los números y descripciones definitivos.
 * op: { porCodigo: un grupo por código; previos: los grupos que se conservan (de prepararCapas), o null si no se quieren }.
 * Devuelve { lista: [{ nombre, patrones } o { nombre, numeros }], avisos }.
 */
export function gruposDePuntos(puntos, { porCodigo = false, previos = null } = {}) {
  const codigos = new Map(), miembros = new Map(); // clave → { nombre, numeros: Set }
  const meter = (m, nombre, p) => { const k = clave(nombre); let g = m.get(k); if (!g) m.set(k, g = { nombre, numeros: new Set() }); g.numeros.add(p.numero); };
  for (const p of puntos) {
    if (p.descripcion) meter(codigos, p.descripcion, p);
    for (const n of p.grupos || []) if (previos?.has(clave(n))) meter(miembros, n, p);
  }
  const lista = [], sinHacer = new Map(), vacios = [], renombrados = [], usados = new Map(), avisos = [];
  // por números; si son demasiados tramos, por los códigos de sus puntos, cuando ningún otro punto los tiene
  const porNumeros = (g) => {
    const numeros = [...g.numeros].sort((a, b) => a - b);
    if (tramos(numeros) <= MAX_VALORES) return { numeros };
    const suyos = [...codigos.values()].filter((c) => [...c.numeros].some((n) => g.numeros.has(n)));
    const exacto = suyos.length <= MAX_VALORES && suyos.reduce((n, c) => n + c.numeros.size, 0) === numeros.length
      && suyos.every((c) => esLiteral(c.nombre) && [...c.numeros].every((n) => g.numeros.has(n)));
    return exacto ? { patrones: suyos.map((c) => c.nombre) } : null;
  };
  const añadir = (nombre, regla) => {
    if (!regla) { sinHacer.set(clave(nombre), nombre); return; }
    usados.set(clave(nombre), regla); lista.push({ nombre, ...regla });
  };
  for (const [k, { nombre, patrones }] of previos || []) {
    const g = miembros.get(k);
    if (patrones?.length <= MAX_VALORES) añadir(nombre, { patrones }); // también sin puntos: los que lleguen con esa descripción serán suyos
    else if (g) añadir(nombre, porNumeros(g));
    else vacios.push(nombre);
  }
  if (porCodigo && codigos.size > MAX_CODIGOS) avisos.push(`Hay ${codigos.size.toLocaleString('es-ES')} códigos distintos: con más de ${MAX_CODIGOS} no se crea un grupo de puntos por código.`);
  else if (porCodigo) {
    const textos = [...codigos.keys()], soloCoge = (patrones, k) => textos.every((t) => cumpleAlguno(patrones, t) === (t === k));
    for (const [k, g] of [...codigos].sort((a, b) => a[0].localeCompare(b[0], 'es', { numeric: true }))) {
      // el mismo grupo ya viene del dibujo de origen (por ejemplo, de otro DWG hecho aquí)
      const previo = usados.get(k);
      if (previo?.patrones ? soloCoge(previo.patrones, k) : previo && mismos(miembros.get(k).numeros, g.numeros)) continue;
      let nombre = g.nombre.slice(0, MAX_NOMBRE);
      for (let i = 1; usados.has(clave(nombre)) || RESERVADO.test(nombre); i++) nombre = `${g.nombre.slice(0, MAX_NOMBRE - 20)} (código${i > 1 ? ' ' + i : ''})`;
      if (nombre !== g.nombre) renombrados.push(nombre);
      const patron = conComodines(g.nombre);
      const regla = esLiteral(g.nombre) || soloCoge([patron], k) ? { patrones: [patron] } : porNumeros(g);
      // uno del dibujo que no se pudo hacer por números queda hecho si tenía justo estos puntos
      if (regla && sinHacer.has(k) && mismos(miembros.get(k).numeros, g.numeros)) sinHacer.delete(k);
      añadir(nombre, regla);
    }
  }
  if (lista.length) avisos.unshift(`${plural(lista.length, 'grupo de puntos', 'grupos de puntos')} de Civil 3D.`);
  if (renombrados.length) avisos.push(`Con otro nombre, porque el suyo ya estaba ocupado o es muy largo: «${renombrados.join('», «')}».`);
  if (sinHacer.size) avisos.push(`${plural(sinHacer.size, 'grupo de puntos sin crear', 'grupos de puntos sin crear')}, porque sus números están demasiado salteados: «${[...sinHacer.values()].join('», «')}».`);
  const sinPuntos = vacios.filter((n) => !usados.has(clave(n)));
  if (sinPuntos.length) avisos.push(`${plural(sinPuntos.length, 'grupo de puntos sin crear', 'grupos de puntos sin crear')}, porque no se exporta ninguno de sus puntos: «${sinPuntos.join('», «')}».`);
  return { lista, avisos };
}
