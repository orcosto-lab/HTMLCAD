// Preparación común para exportar: capas elegidas, pasadas al sistema de destino.
import { esConocido, etiqueta, transformador } from '../nucleo/crs.js';
import { codigoDe, numeroDe, transformarCapa } from '../nucleo/modelo.js';

/**
 * archivos: [archivo]; filtro(capa, archivo) → bool; destino: sistema; supuesto: sistema que se asume para
 * los archivos sin sistema (el de la vista). Devuelve { capas: [capa transformada], avisos }.
 */
export function prepararCapas(archivos, filtro, destino, supuesto) {
  const capas = [], avisos = [];
  for (const a of archivos) {
    const elegidas = a.capas.filter((c) => filtro(c, a));
    if (!elegidas.length) continue;
    const origen = esConocido(a.crs) ? a.crs : supuesto;
    let f = null;
    if (!esConocido(destino) || !esConocido(origen)) {
      if (esConocido(destino) && !esConocido(origen)) throw new Error(`«${a.nombre}» no tiene sistema de coordenadas: asígnale uno (o a la vista) para exportar a ${etiqueta(destino)}.`);
      if (!esConocido(destino) && esConocido(origen)) avisos.push(`«${a.nombre}» se exporta en su sistema (${etiqueta(origen)}), sin transformar.`);
    } else {
      f = transformador(origen, destino);
      if (!f) throw new Error(`No se puede pasar «${a.nombre}» de ${etiqueta(origen)} a ${etiqueta(destino)}.`);
    }
    const identidad = !f || etiqueta(origen) === etiqueta(destino);
    for (const c of elegidas) capas.push(identidad ? c : transformarCapa(c, f));
  }
  return { capas, avisos };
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
