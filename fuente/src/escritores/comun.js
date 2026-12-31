// Preparación común para exportar: capas elegidas, pasadas al sistema de destino.
import { esConocido, etiqueta, iguales, metrosAUnidades, transformador } from '../nucleo/crs.js';
import { CAMPOS_CODIGO, codigoDe, numeroDe, transformarCapa } from '../nucleo/modelo.js';
import { gruposDeTexto, textoDeGrupos } from '../nucleo/grupos.js';
import { nombreUnidades, UNIDADES } from '../nucleo/unidades.js';

/**
 * Unidades que dicen tener los archivos sin sistema de coordenadas, si no son metros. No son de fiar: muchos dibujos en
 * metros salen de una plantilla en milímetros. Hay que preguntar (ver enMetros en prepararCapas).
 */
export function unidadesDudosas(archivos, filtro, supuesto) {
  if (esConocido(supuesto)) return [];
  const u = archivos.filter((a) => !esConocido(a.crs) && a.capas.some((c) => filtro(c, a))).map((a) => a.meta?.insunits);
  return [...new Set(u)].filter((n) => n !== 6 && UNIDADES[n]);
}

/**
 * Quita el dibujo (aspa y textos) que los puntos COGO y los de MDT traen guardado como objeto proxy, si su punto también
 * está en estas capas, que son de un mismo archivo. Un dibujo sin su punto se queda: es lo único que hay de él. Las capas
 * que solo tenían dibujos desaparecen.
 */
export function quitarDibujos(capas) {
  const dibujos = new Set(), puntos = new Set();
  for (const c of capas) for (const l of [c.lineas, c.textos]) for (const { attr } of l) if (attr?.clase && attr.handle) dibujos.add(attr.handle);
  if (!dibujos.size) return capas;
  for (const c of capas) for (const a of c.puntos.attr || []) if (a?.origen && dibujos.has(a.handle)) puntos.add(a.handle);
  const queda = (x) => !(x.attr?.clase && puntos.has(x.attr.handle));
  return capas.flatMap((c) => {
    const n = { ...c, lineas: c.lineas.filter(queda), textos: c.textos.filter(queda) };
    const vacia = !n.puntos.xyz.length && !n.lineas.length && !n.textos.length && !n.poligonos.length && !n.tin && !n.malla;
    return vacia && (c.lineas.length || c.textos.length) ? [] : [n];
  });
}

/**
 * Qué datos de las capas de un archivo no llegarían al exportado con estas opciones (las del cuadro de exportar), como lista
 * de textos en plural. transforma: se pasa a otro sistema. No cuenta el dibujo que los puntos COGO traen aparte.
 */
export function datosPerdidos(capas, o, transforma = false) {
  const cad = o.fmt === 'dxf' || o.fmt === 'dwg', completo = cad && (o.bloques || (o.fmt === 'dwg' && o.cogo)), falta = [];
  const puntos = (f) => capas.some((c) => c.puntos.attr?.some((at) => at && f(at, c)));
  // en un CAD el código se conserva también si es el nombre de su capa
  const suelto = (at, c) => { const k = CAMPOS_CODIGO.map((q) => at[q]).find((v) => v != null && v !== ''); return k !== undefined && String(k) !== c.nombre; };
  const lineas = (f) => capas.some((c) => c.lineas.some((l) => f(l, c)));
  if (cad && !completo && !o.numeros && puntos((at) => numeroDe(at) !== '')) falta.push('los números de los puntos');
  if (cad && !completo && !o.codigos && !o.capaCodigo && puntos(suelto)) falta.push('los códigos de los puntos');
  if ((cad || o.fmt === 'landxml') && lineas((l, c) => l.attr && suelto(l.attr, c))) falta.push('los códigos de las líneas');
  if (o.fmt === 'landxml' && capas.some((c) => c.textos.some((t) => !t.attr?.clase))) falta.push('los textos');
  if (!cad && o.fmt !== 'landxml' && capas.some((c) => c.tin)) falta.push('las superficies');
  if ((!cad || transforma) && lineas((l) => l.arco)) falta.push('los arcos ni los círculos, que salen como polilíneas');
  return falta;
}

/**
 * archivos: [archivo]; filtro(capa, archivo) → bool; destino: sistema; supuesto: sistema que se asume para
 * los archivos sin sistema (el de la vista); op: { enMetros: no hacer caso de las
 * unidades que digan tener; sinDibujos: ver quitarDibujos }. Devuelve { capas: [capa transformada], avisos, insunits, porMetro, porMetroZ, grupos }:
 * insunits son las unidades en que quedan, con los números de AutoCAD (6 metros; 0 si van en grados o hay varias), y
 * porMetro, cuántas caben en un metro, en planta y en cota: toda medida en metros que vaya al dibujo se multiplica por él.
 * grupos son los de puntos de Civil 3D de esos archivos: Map nombre en minúsculas → { nombre, patrones: su regla, o null }.
 */
export function prepararCapas(archivos, filtro, destino, supuesto, { enMetros = false, sinDibujos = false } = {}) {
  const capas = [], avisos = [], grupos = new Map();
  const unidades = new Set(); // 0: grados
  let conArcos = false;
  for (const a of archivos) {
    let elegidas = a.capas.filter((c) => filtro(c, a));
    if (!elegidas.length) continue;
    if (sinDibujos) elegidas = quitarDibujos(elegidas);
    juntarGrupos(grupos, a.meta);
    const origen = esConocido(a.crs) ? a.crs : supuesto;
    let f = null;
    if (!esConocido(destino) || !esConocido(origen)) {
      if (esConocido(destino) && !esConocido(origen)) throw new Error(`«${a.nombre}» no tiene sistema de coordenadas: asígnale uno (o a la vista) para exportar a ${etiqueta(destino)}.`);
      if (!esConocido(destino) && esConocido(origen)) avisos.push(`«${a.nombre}» se exporta en su sistema (${etiqueta(origen)}), sin transformar.`);
    } else {
      f = transformador(origen, destino);
      if (!f) throw new Error(`No se puede pasar «${a.nombre}» de ${etiqueta(origen)} a ${etiqueta(destino)}.`);
    }
    const sale = f ? destino : origen, geo = sale?.fam === 'geo';
    // sin sistema ni unidades en el archivo, se toman por metros
    let u = esConocido(sale) || enMetros ? 6 : a.meta?.insunits || 6;
    if (!UNIDADES[u]) { avisos.push(`«${a.nombre}» está en ${nombreUnidades(u)}, que HTMLCAD no reconoce: se toma por metros.`); u = 6; }
    unidades.add(geo ? 0 : u);
    if (!f || iguales(origen, destino)) { capas.push(...elegidas); continue; }
    // la altura de los textos va en las unidades de las coordenadas
    const escala = metrosAUnidades(destino, 1) / metrosAUnidades(origen, 1);
    if (elegidas.some((c) => c.lineas.some((l) => l.arco))) conArcos = true;
    for (const c of elegidas) capas.push(transformarCapa(c, f, escala));
  }
  if (conArcos) avisos.push('Al pasar a otro sistema de coordenadas, los arcos y los círculos salen como polilíneas.');
  if (unidades.size > 1) {
    avisos.push(unidades.has(0) ? 'Hay archivos en grados y otros en metros: elige un sistema de destino para juntarlos.'
      : `Hay archivos con unidades distintas (${[...unidades].map(nombreUnidades).join(', ')}): se juntan sin convertirlas.`);
  }
  const unica = unidades.size === 1 ? [...unidades][0] : null, porMetroZ = UNIDADES[unica]?.porMetro ?? 1; // en grados la cota va en metros
  return { capas, avisos, insunits: unica ?? 0, porMetro: unica === 0 ? metrosAUnidades({ fam: 'geo' }, 1) : porMetroZ, porMetroZ, grupos };
}

/** Añade los grupos de puntos de un archivo. Si dos se llaman igual son uno, que solo conserva su regla si es la misma. */
function juntarGrupos(g, meta) {
  for (const { nombre, patrones } of meta?.grupos || []) {
    const k = nombre.toLowerCase(), ya = g.get(k);
    if (!ya) g.set(k, { nombre, patrones: patrones || null });
    else if (String(ya.patrones) !== String(patrones)) ya.patrones = null;
  }
}

export { codigoDe, numeroDe };

const tieneCodigo = (at) => at && (at.codigo ?? at.code ?? at.CODIGO ?? '') !== '';
const pesoPunto = (at) => (tieneCodigo(at) ? 2 : 0) + (numeroDe(at) !== '' ? 1 : 0);

/**
 * Une los puntos que caen en el mismo sitio (distancia en planta ≤ tol, en unidades de las coordenadas), de todas
 * las capas. Queda el punto con más información (código, luego número), en su capa, con los atributos de todos
 * sumados (mandan los suyos; de los otros no se heredan los internos del lector: tipo y handle) y su cota (o la
 * primera conocida). Las cotas se comparan con tolZ (metros). Devuelve copias: { capas, unidos, cotasDistintas }.
 */
export function fusionarPuntos(capas, tol = 0.001, tolZ = 0.001) {
  tol = Math.max(tol, 1e-9);
  const celdas = new Map(), grupos = [];
  const clave = (i, j) => i + ',' + j;
  capas.forEach((c, ci) => {
    const a = c.puntos.xyz;
    for (let i = 0, k = 0; i < a.length; i += 3, k++) {
      const x = a[i], y = a[i + 1];
      if (!isFinite(x) || !isFinite(y)) { grupos.push({ m: [[ci, k]] }); continue; }
      const gi = Math.floor(x / tol), gj = Math.floor(y / tol);
      let g = null;
      for (let di = -1; di <= 1 && !g; di++) for (let dj = -1; dj <= 1 && !g; dj++) {
        for (const h of celdas.get(clave(gi + di, gj + dj)) || []) if (Math.hypot(h.x - x, h.y - y) <= tol) { g = h; break; }
      }
      if (g) g.m.push([ci, k]);
      else { g = { x, y, m: [[ci, k]] }; grupos.push(g); const ck = clave(gi, gj); (celdas.get(ck) || celdas.set(ck, []).get(ck)).push(g); }
    }
  });
  let unidos = 0, cotasDistintas = 0;
  const salida = capas.map(() => []);
  for (const g of grupos) {
    const at = ([ci, k]) => capas[ci].puntos.attr?.[k] || null;
    const z = ([ci, k]) => capas[ci].puntos.xyz[k * 3 + 2];
    let p = g.m[0];
    for (const q of g.m) if (pesoPunto(at(q)) > pesoPunto(at(p))) p = q;
    let zp = z(p);
    if (!isFinite(zp)) zp = g.m.map(z).find(isFinite) ?? NaN;
    let attr = at(p);
    if (g.m.length > 1) {
      unidos += g.m.length - 1;
      if (g.m.some((q) => isFinite(z(q)) && Math.abs(z(q) - zp) > tolZ)) cotasDistintas++;
      attr = {};
      for (const q of g.m) if (q !== p) for (const [k, v] of Object.entries(at(q) || {})) if (k !== 'tipo' && k !== 'handle') attr[k] = v;
      Object.assign(attr, at(p));
      // el punto que queda es de los grupos de Civil 3D de todos (y de Civil 3D: el atributo grupo de otros formatos es otra cosa)
      const deGrupos = new Set(g.m.flatMap((q) => (at(q)?.origen === 'Civil 3D' ? gruposDeTexto(at(q).grupo) : [])));
      if (deGrupos.size) Object.assign(attr, { grupo: textoDeGrupos([...deGrupos]), origen: 'Civil 3D' });
    }
    salida[p[0]].push({ k: p[1], z: zp, attr });
  }
  // cada capa conserva el orden original de sus puntos
  const capasOut = capas.map((c, ci) => {
    const l = salida[ci].sort((u, v) => u.k - v.k), a = c.puntos.xyz, xyz = new Float64Array(l.length * 3);
    l.forEach((e, i) => { xyz[i * 3] = a[e.k * 3]; xyz[i * 3 + 1] = a[e.k * 3 + 1]; xyz[i * 3 + 2] = e.z; });
    return { ...c, puntos: { xyz, attr: l.some((e) => e.attr) ? l.map((e) => e.attr) : null } };
  });
  return {
    capas: capasOut,
    unidos, cotasDistintas,
  };
}
