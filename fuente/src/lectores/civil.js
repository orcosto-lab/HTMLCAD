// Datos propios de los objetos de Civil 3D de un DWG: puntos COGO, grupos de puntos y superficies.
// lectores/dwg.js entrega cada objeto con anotar() y, tras leerlos todos, leer() los descifra; lectores/dxf.js los usa en
// lugar del dibujo guardado de cada entidad, y avisosCivil() dice qué se ha leído y qué no.
import { consultaDeGrupo, esGrupoTotal, leerMiembrosGrupo, leerNodoPuntos, lista, nombreDeConsulta, numeroDeEntidad, patronesDeConsulta } from './cogo.js';
import { leerSuperficie } from './superficies.js';
import { cumpleAlguno, patronSencillo, textoDeGrupos } from '../nucleo/grupos.js';

export class DatosCivil {
  constructor(ver) {
    this.op = { utf16: ver >= 'AC1021' }; // DWG 2007 y posteriores guardan los textos en UTF-16
    this.numeros = new Map(); // handle de cada AECC_COGO_POINT → su número
    this.objetos = { AECC_POINT_NODE: [], AECC_POINT_PG: [], AECC_QUERY_STATEMENT: [] };
    this.superficies = new Map(); // handle → { nombre, xyz, tri }, o null si no se ha podido leer
  }
  /** handle: número; bits(): { u8, numbits } o null (solo se piden de las clases que se leen) */
  anotar(clase, handle, bits) {
    const h = handle.toString(16).toUpperCase();
    if (clase === 'AECC_COGO_POINT') { const b = bits(); this.numeros.set(h, b ? numeroDeEntidad(b.u8, b.numbits) : null); }
    else if (clase === 'AECC_TIN_SURFACE') {
      const b = bits(); // fuera del try: si falla el WASM, tiene que saberlo quien llama
      let r = null;
      try { r = b && leerSuperficie(b.u8, b.numbits, this.op); } catch { /* se avisa y se usa su dibujo */ }
      this.superficies.set(h, r);
    } else if (Object.hasOwn(this.objetos, clase)) { const b = bits(); if (b) this.objetos[clase].push({ ...b, handle }); }
  }
  /** { cogo (de puntosCogo, o null si no hay), superficies } */
  leer() {
    const hay = this.numeros.size && this.objetos.AECC_POINT_NODE.length;
    return { cogo: hay ? puntosCogo(this.numeros, this.objetos, this.op) : null, superficies: this.superficies };
  }
}

/**
 * Une los puntos del AECC_POINT_NODE con sus entidades por el número y con sus grupos:
 * { porHandle: Map handle → punto, puntos, grupos, sinLeer, avisos }, o { error } si no se puede leer.
 */
function puntosCogo(numeros, deCivil, op) {
  for (const nd of deCivil.AECC_POINT_NODE) {
    let r = null;
    try { r = leerNodoPuntos(nd.u8, nd.numbits, numeros.size, op); } catch { r = null; }
    if (!r) continue;
    const porNumero = new Map(r.puntos.map((p) => [p.numero, p]));
    const porHandle = new Map();
    for (const [h, num] of numeros) { const p = porNumero.get(num); if (p) porHandle.set(h, p); }
    return { porHandle, puntos: r.puntos, ...gruposDePuntos(deCivil, porNumero, op), avisos: r.avisos };
  }
  return { error: true };
}

/**
 * Grupos de puntos con su nombre, que está en la consulta a la que apunta cada uno:
 * { grupos: [{ nombre, numeros, patrones }], sinLeer }. patrones: su regla, si es por descripción (o null).
 * Cada punto queda con los suyos en `grupo` (ver textoDeGrupos).
 * El de todos los puntos no se devuelve: no distingue ninguno.
 */
function gruposDePuntos(deCivil, porNumero, op) {
  const cuantos = new Map(); // descripción → puntos que la tienen
  for (const p of porNumero.values()) cuantos.set(p.descripcion, (cuantos.get(p.descripcion) || 0) + 1);
  const numeros = new Set(porNumero.keys()), grupos = [], sinLeer = [];
  const consultas = new Map(deCivil.AECC_QUERY_STATEMENT.map((q) => [q.handle, q])), nodos = new Set(deCivil.AECC_POINT_NODE.map((n) => n.handle));
  for (const pg of deCivil.AECC_POINT_PG) {
    let nombre = null, miembros = null, patrones = null;
    try {
      if (esGrupoTotal(pg.u8, pg.numbits, op)) continue;
      const q = consultas.get(consultaDeGrupo(pg.u8, pg.numbits, pg.handle, consultas, nodos));
      nombre = q ? nombreDeConsulta(q.u8, q.numbits, op) : null;
      miembros = leerMiembrosGrupo(pg.u8, pg.numbits, numeros);
      if (q && miembros) patrones = reglaPorDescripcion(patronesDeConsulta(q.u8, q.numbits, op, miembros.length > 0), miembros, porNumero, cuantos);
    } catch { /* se cuenta como no leído */ }
    if (!nombre || !miembros) { sinLeer.push(nombre); continue; }
    grupos.push({ nombre, numeros: miembros, patrones });
    const juntos = new Map([[undefined, textoDeGrupos([nombre])]]); // grupos que ya tiene el punto → con este: los puntos iguales comparten el texto
    for (const n of miembros) {
      const p = porNumero.get(n);
      if (!juntos.has(p.grupo)) juntos.set(p.grupo, `${p.grupo}, ${textoDeGrupos([nombre])}`);
      p.grupo = juntos.get(p.grupo);
    }
  }
  return { grupos, sinLeer };
}

/** Los patrones, si con la descripción de los puntos (sin espacios alrededor: así se exporta) dan justo los miembros del grupo; si no, null. */
function reglaPorDescripcion(patrones, miembros, porNumero, cuantos) {
  if (!patrones?.length || !patrones.every(patronSencillo)) return null;
  const si = new Set([...cuantos.keys()].filter((d) => cumpleAlguno(patrones, d.trim())));
  const todos = [...si].reduce((n, d) => n + cuantos.get(d), 0);
  return todos === miembros.length && miembros.every((n) => si.has(porNumero.get(n).descripcion)) ? [...new Set(patrones)] : null;
}

/** Avisos tras cargar los datos: grupos, puntos del dibujo que no se han cargado y superficies no leídas. */
export function avisosCivil({ cogo, superficies }, archivo) {
  const sin = [...superficies.values()].filter((s) => !s).length;
  return [...avisosCogo(cogo, archivo), ...(sin ? [`No se han podido leer los datos de ${sin} superficie${sin > 1 ? 's' : ''} de Civil 3D: solo se ve${sin > 1 ? 'n' : ''} si su estilo dibuja los triángulos.`] : [])];
}

function avisosCogo(cogo, archivo) {
  if (!cogo) return [];
  if (cogo.error) return ['No se han podido leer los datos propios de los puntos COGO (formato no reconocido): se han reconstruido desde su dibujo.'];
  const avisos = [...cogo.avisos], { grupos, sinLeer, puntos, porHandle } = cogo;
  if (grupos.length) avisos.push(`Grupos de puntos de Civil 3D: ${grupos.map((g) => `«${g.nombre}» (${g.numeros.length})`).join(', ')}.`);
  if (sinLeer.length) {
    const nombres = sinLeer.filter(Boolean);
    avisos.push(`${sinLeer.length} grupo${sinLeer.length > 1 ? 's' : ''} de puntos de Civil 3D sin leer${nombres.length ? `: «${nombres.join('», «')}»` : ''}.`);
  }
  const handles = new Set(archivo.capas.flatMap((c) => (c.puntos.attr || []).map((t) => t?.handle)));
  const cargados = new Set([...porHandle].filter(([h]) => handles.has(h)).map(([, p]) => p));
  const faltan = puntos.filter((p) => !cargados.has(p)).map((p) => p.numero);
  if (faltan.length) avisos.push(`No se ha${faltan.length > 1 ? 'n' : ''} cargado ${faltan.length} de los ${puntos.length} puntos COGO que guarda el dibujo (${lista(faltan)}).`);
  return avisos;
}
