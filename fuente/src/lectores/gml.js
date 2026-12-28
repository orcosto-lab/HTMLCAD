// GML (3.2, 3.1 y 2): pensado para el de Catastro (INSPIRE: parcelas, edificios, partes de edificio,
// zonas y direcciones), pero lee cualquier colección de objetos con geometría GML simple.
import { deTexto } from '../nucleo/crs.js';
import { nuevoArchivo, PALETA } from '../nucleo/modelo.js';
import { parsearXml } from '../nucleo/xml.js';

const NOMBRES = {
  CadastralParcel: 'Parcelas', CadastralZoning: 'Zonas catastrales', Building: 'Edificios', BuildingPart: 'Partes de edificio',
  OtherConstruction: 'Otras construcciones', Address: 'Direcciones', ThoroughfareName: 'Vías', AdminUnitName: 'Unidades administrativas',
};
const COLORES = { CadastralParcel: '#d62f1f', CadastralZoning: '#7b3fc4', Building: '#1f5fd6', BuildingPart: '#0f8f8f', OtherConstruction: '#c77c02', Address: '#1a8f3a' };
const GEOM = new Set(['Polygon', 'PolygonPatch', 'Surface', 'MultiSurface', 'MultiPolygon', 'LineString', 'LineStringSegment', 'Curve', 'MultiCurve', 'MultiLineString', 'Point', 'MultiPoint', 'Envelope', 'LinearRing', 'Ring']);
const MIEMBROS = new Set(['member', 'featureMember', 'featureMembers', 'members']);

/** ¿El sistema va en orden latitud, longitud? (GML 3 con EPSG geográfico en forma URN o URL) */
const latLon = (srs) => /(urn:ogc:def:crs:EPSG:[\d.]*:|opengis\.net\/def\/crs\/EPSG\/\d+\/)(4258|4326|4674|4170)\b/i.test(srs || '');

export function leerGml(texto, nombreArchivo) {
  const raiz = parsearXml(texto);
  const col = raiz.c.find((x) => x.c.length) || raiz;
  const avisos = [];
  let srs = null;
  const buscarSrs = (n) => { if (srs) return; if (n.a.srsName) { srs = n.a.srsName; return; } for (const h of n.c) buscarSrs(h); };
  buscarSrs(col);
  const crs = srs ? deTexto(srs) : null;
  if (srs && !crs) avisos.push(`Sistema «${srs}» no reconocido: elígelo a mano.`);
  if (!srs) avisos.push('El GML no indica su sistema de coordenadas: elígelo con el botón del sistema del archivo.');
  const invertir = latLon(srs);

  // objetos: hijos de los <member>/<featureMember> (o, si no los hay, los hijos de la colección)
  const objetos = [];
  for (const h of col.c) {
    if (MIEMBROS.has(h.n)) objetos.push(...h.c);
    else if (!GEOM.has(h.n) && h.n !== 'boundedBy') objetos.push(h);
  }
  const capas = new Map();
  const capaDe = (tipo) => {
    let c = capas.get(tipo);
    if (!c) {
      c = { nombre: NOMBRES[tipo] || tipo, color: COLORES[tipo] || PALETA[capas.size % PALETA.length], visible: true, p: [], pa: [], lineas: [], poligonos: [] };
      capas.set(tipo, c);
    }
    return c;
  };
  let sinGeom = 0;
  for (const o of objetos) {
    const attr = {}, geoms = [];
    recorrer(o, attr, geoms, '');
    if (!geoms.length) { sinGeom++; continue; }
    // el punto de referencia de una parcela (donde va su rótulo) no se dibuja aparte
    if (geoms.some((g) => g.tipo !== 'p')) geoms.splice(0, geoms.length, ...geoms.filter((g) => g.tipo !== 'p'));
    const c = capaDe(o.n), a = Object.keys(attr).length ? attr : null;
    for (const g of geoms) {
      if (g.tipo === 'p') { c.p.push(...g.xyz); c.pa.push(a); }
      else if (g.tipo === 'l') c.lineas.push({ xyz: g.xyz, cerrada: false, attr: a });
      else c.poligonos.push({ anillos: g.anillos, attr: a });
    }
  }
  if (sinGeom) avisos.push(`${sinGeom} objeto(s) sin geometría que se pueda dibujar.`);

  function coords(n, dimHeredada) {
    const dim = +(n.a.srsDimension || n.a.dimension || dimHeredada || 2);
    let v = [];
    const pl = n.c.find((x) => x.n === 'posList');
    if (pl) v = nums(pl.t);
    else if (n.c.some((x) => x.n === 'pos')) for (const x of n.c) { if (x.n === 'pos') v.push(...nums(x.t)); }
    else {
      const cs = n.c.find((x) => x.n === 'coordinates');
      if (cs) { for (const tupla of cs.t.trim().split(/\s+/)) { const t = tupla.split(',').map(Number); v.push(t[0], t[1], t.length > 2 ? t[2] : NaN); } return xyz(v, 3); }
      const pt = n.c.filter((x) => x.n === 'pointProperty' || x.n === 'pointRep');
      for (const p of pt) { const q = p.c.find((x) => x.n === 'Point'); const pp = q && q.c.find((x) => x.n === 'pos'); if (pp) v.push(...nums(pp.t)); }
    }
    return xyz(v, +(pl?.a.srsDimension || dim));
  }
  function xyz(v, dim) {
    const n = Math.floor(v.length / dim), o = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = v[i * dim], b = v[i * dim + 1];
      o[i * 3] = invertir ? b : a; o[i * 3 + 1] = invertir ? a : b; o[i * 3 + 2] = dim > 2 ? v[i * dim + 2] : NaN;
    }
    return o;
  }
  // anillo: LinearRing o Ring formado por curvas
  function anillo(n, dim) {
    const lr = n.c.find((x) => x.n === 'LinearRing');
    if (lr) return coords(lr, dim);
    const r = n.c.find((x) => x.n === 'Ring');
    if (!r) return null;
    const partes = [];
    juntarCurvas(r, partes, dim);
    return concatenar(partes);
  }
  function juntarCurvas(n, partes, dim) {
    for (const h of n.c) {
      if (h.n === 'LineStringSegment' || h.n === 'LineString' || h.n === 'LinearRing') partes.push(coords(h, dim));
      else juntarCurvas(h, partes, dim);
    }
  }
  function recorrer(n, attr, geoms, dim) {
    for (const h of n.c) {
      if (h.n === 'boundedBy' || h.n === 'Envelope') continue;
      const d = h.a.srsDimension || dim;
      if (h.n === 'Polygon' || h.n === 'PolygonPatch') {
        const anillos = [];
        for (const b of h.c) if (b.n === 'exterior' || b.n === 'outerBoundaryIs' || b.n === 'interior' || b.n === 'innerBoundaryIs') { const a = anillo(b, d); if (a && a.length >= 9) anillos.push(a); }
        if (anillos.length) geoms.push({ tipo: 'g', anillos });
      } else if (h.n === 'LineString' || h.n === 'Curve') {
        const partes = [];
        if (h.n === 'LineString') partes.push(coords(h, d)); else juntarCurvas(h, partes, d);
        const l = concatenar(partes);
        if (l.length >= 6) geoms.push({ tipo: 'l', xyz: l });
      } else if (h.n === 'Point') {
        const p = coords(h, d);
        if (p.length >= 3) geoms.push({ tipo: 'p', xyz: [...p.subarray(0, 3)] });
      } else if (!h.c.length) {
        const t = h.t.trim() || (h.a.href ? h.a.href.replace(/^.*[/#]/, '') : '');
        if (t && h.a.nil !== 'true') attr[attr[h.n] === undefined ? h.n : h.n + '_' + Object.keys(attr).length] = t;
      } else recorrer(h, attr, geoms, d);
    }
  }
  const cerradas = [...capas.values()].map((c) => ({
    nombre: c.nombre, color: c.color, visible: true,
    puntos: { xyz: Float64Array.from(c.p), attr: c.pa.some(Boolean) ? c.pa : null },
    lineas: c.lineas, poligonos: c.poligonos, textos: [], tin: null,
  }));
  if (!cerradas.length) throw new Error('El GML no contiene objetos con geometría.');
  const catastro = [...capas.keys()].some((k) => k in NOMBRES);
  return nuevoArchivo(nombreArchivo, catastro ? 'GML (Catastro INSPIRE)' : 'GML', crs, cerradas, avisos);
}

const nums = (t) => t.trim().split(/[\s,]+/).filter(Boolean).map(Number);
function concatenar(partes) {
  const L = partes.reduce((s, p) => s + p.length, 0), o = new Float64Array(L);
  let k = 0, n = 0;
  for (const p of partes) {
    // sin repetir el punto de unión entre tramos
    const desde = n && p.length >= 3 && p[0] === o[k - 3] && p[1] === o[k - 2] ? 3 : 0;
    o.set(p.subarray(desde), k); k += p.length - desde; n++;
  }
  return o.subarray(0, k);
}
