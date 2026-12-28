// LandXML 1.x: puntos COGO, superficies TIN, ejes (planta), parcelas y líneas características.
// Ojo: LandXML da las coordenadas como "Norte Este Cota".
import { deEpsg, deTexto } from '../nucleo/crs.js';
import { Capas, nuevoArchivo } from '../nucleo/modelo.js';
import { buscar, hijo, hijos, parsearXml } from '../nucleo/xml.js';

const nums = (t) => t.trim().split(/[\s,]+/).filter(Boolean).map(Number);

export function leerLandXml(texto, nombreArchivo) {
  const raiz = hijo(parsearXml(texto), 'LandXML');
  if (!raiz) throw new Error('No es un archivo LandXML (falta el elemento <LandXML>).');
  const avisos = [];

  // unidades: pies → metros
  const imp = hijo(hijo(raiz, 'Units'), 'Imperial');
  const k = imp ? (/USSurveyFoot/i.test(imp.a.linearUnit || '') ? 1200 / 3937 : 0.3048) : 1;
  if (imp) avisos.push('Unidades imperiales: las coordenadas se han pasado a metros.');

  // sistema de coordenadas
  const cs = hijo(raiz, 'CoordinateSystem');
  let crs = null;
  if (cs) crs = (cs.a.epsgCode && deEpsg(cs.a.epsgCode)) || deTexto(cs.a.ogcWktCode) || deTexto(cs.a.horizontalCoordinateSystemName) || deTexto(cs.a.name) || null;
  if (cs && !crs) avisos.push(`Sistema de coordenadas no reconocido («${cs.a.name || cs.a.epsgCode || cs.a.horizontalCoordinateSystemName || '?'}»): elígelo a mano.`);

  const capas = new Capas();
  const pts = new Map(); // puntos COGO por nombre (para pntRef)
  const coord = (n) => {
    if (!n) return null;
    if (n.a.pntRef && pts.has(n.a.pntRef)) return pts.get(n.a.pntRef);
    const v = nums(n.t);
    if (v.length < 2 || !v.every(isFinite)) return null;
    return [v[1] * k, v[0] * k, v.length > 2 ? v[2] * k : NaN];
  };

  // puntos COGO (pueden estar en varios grupos)
  for (const grupo of buscar(raiz, 'CgPoints')) {
    const nombreGrupo = grupo.a.name ? 'Puntos ' + grupo.a.name : 'Puntos COGO';
    for (const p of hijos(grupo, 'CgPoint')) {
      const c = coord(p);
      if (!c) continue;
      if (p.a.name) pts.set(p.a.name, c);
      const attr = { punto: p.a.name ?? '', codigo: p.a.code ?? '', descripcion: p.a.desc ?? '' };
      if (!attr.descripcion) delete attr.descripcion;
      capas.de(nombreGrupo).punto(c[0], c[1], c[2], attr);
    }
  }

  // superficies TIN
  for (const s of buscar(raiz, 'Surface')) {
    const def = hijo(s, 'Definition');
    if (!def) continue;
    const nombre = 'Superficie ' + (s.a.name || '');
    if ((def.a.surfType || 'TIN').toUpperCase() !== 'TIN') { avisos.push(`${nombre.trim()}: tipo «${def.a.surfType}» no admitido (solo TIN).`); continue; }
    const id = new Map(), xyz = [], tri = [];
    for (const p of hijos(hijo(def, 'Pnts'), 'P')) {
      const v = nums(p.t);
      if (v.length < 2) continue;
      id.set(p.a.id, xyz.length / 3);
      xyz.push(v[1] * k, v[0] * k, v.length > 2 ? v[2] * k : NaN);
    }
    let ocultas = 0;
    for (const f of hijos(hijo(def, 'Faces'), 'F')) {
      if (f.a.i === '1') { ocultas++; continue; } // cara invisible (fuera del contorno)
      const v = f.t.trim().split(/\s+/);
      if (v.length < 3) continue;
      const a = id.get(v[0]), b = id.get(v[1]), c = id.get(v[2]);
      if (a === undefined || b === undefined || c === undefined) continue;
      tri.push(a, b, c);
    }
    if (tri.length) capas.de(nombre.trim()).malla(xyz, tri);
    if (ocultas) avisos.push(`${nombre.trim()}: ${ocultas} caras invisibles omitidas.`);
  }

  // geometría en planta (CoordGeom): ejes, parcelas, líneas características
  const geom = (cg) => {
    const out = [];
    const add = (p) => { if (!p) return; const n = out.length; if (n >= 3 && Math.abs(out[n - 3] - p[0]) < 1e-9 && Math.abs(out[n - 2] - p[1]) < 1e-9) return; out.push(p[0], p[1], p[2]); };
    for (const e of cg.c) {
      const ini = coord(hijo(e, 'Start')), fin = coord(hijo(e, 'End'));
      if (e.n === 'Line') { add(ini); add(fin); }
      else if (e.n === 'Curve') {
        const cen = coord(hijo(e, 'Center'));
        if (!ini || !fin || !cen) { add(ini); add(fin); continue; }
        const r = Math.hypot(ini[0] - cen[0], ini[1] - cen[1]);
        const a0 = Math.atan2(ini[1] - cen[1], ini[0] - cen[0]), a1 = Math.atan2(fin[1] - cen[1], fin[0] - cen[0]);
        const ccw = (e.a.rot || 'ccw').toLowerCase() === 'ccw';
        let d = a1 - a0;
        if (ccw && d <= 0) d += 2 * Math.PI; if (!ccw && d >= 0) d -= 2 * Math.PI;
        const n = Math.max(4, Math.ceil(Math.abs(d) / (Math.PI / 90)));
        for (let i = 0; i <= n; i++) { const a = a0 + d * i / n, t = i / n; add([cen[0] + r * Math.cos(a), cen[1] + r * Math.sin(a), ini[2] + (fin[2] - ini[2]) * t]); }
      } else if (e.n === 'Spiral') {
        const pi = coord(hijo(e, 'PI'));
        for (const p of espiral(e, ini, fin, pi, k) || [ini, fin]) add(p);
      } else if (e.n === 'IrregularLine' || e.n === 'Chain') {
        const v = nums(hijo(e, 'PntList2D')?.t || hijo(e, 'PntList3D')?.t || '');
        const d3 = !!hijo(e, 'PntList3D');
        for (let i = 0; i + (d3 ? 2 : 1) < v.length; i += d3 ? 3 : 2) add([v[i + 1] * k, v[i] * k, d3 ? v[i + 2] * k : NaN]);
      }
    }
    return out;
  };
  for (const al of buscar(raiz, 'Alignment')) {
    const cg = hijo(al, 'CoordGeom');
    if (!cg) continue;
    const g = geom(cg);
    capas.de('Ejes').linea(g, false, { nombre: al.a.name ?? '', longitud: al.a.length ?? '', pk_inicial: al.a.staStart ?? '' });
  }
  for (const pa of buscar(raiz, 'Parcel')) {
    const cg = hijo(pa, 'CoordGeom');
    if (!cg) continue;
    const g = geom(cg);
    capas.de('Parcelas').linea(g, true, { nombre: pa.a.name ?? '', area: pa.a.area ?? '' });
  }
  for (const pf of buscar(raiz, 'PlanFeature')) {
    const cg = hijo(pf, 'CoordGeom');
    if (!cg) continue;
    capas.de('Líneas características').linea(geom(cg), false, { nombre: pf.a.name ?? '' });
  }
  const sinEspirales = buscar(raiz, 'Spiral').length;
  if (sinEspirales) avisos.push(`${sinEspirales} clotoide${sinEspirales > 1 ? 's' : ''} aproximada${sinEspirales > 1 ? 's' : ''} por integración numérica.`);
  if (buscar(raiz, 'Profile').length) avisos.push('Los perfiles longitudinales (alzado) no se muestran todavía.');
  return nuevoArchivo(nombreArchivo, 'LandXML', crs, capas.cerrar(), avisos);
}

// Clotoide: curvatura lineal entre radiusStart y radiusEnd (INF = recta), tangente inicial hacia el PI.
// Se integra y se ajusta con una semejanza para que pase exactamente por Start y End.
function espiral(e, ini, fin, pi, k) {
  if (!ini || !fin) return null;
  const L = (+e.a.length || Math.hypot(fin[0] - ini[0], fin[1] - ini[1]) / k) * k;
  const rad = (v) => (v === undefined || /inf/i.test(v) || +v === 0 ? 0 : 1 / (+v * k));
  const sg = (e.a.rot || 'cw').toLowerCase() === 'ccw' ? 1 : -1;
  const k0 = rad(e.a.radiusStart) * sg, k1 = rad(e.a.radiusEnd) * sg;
  const n = 40, pts = [[0, 0]];
  let x = 0, y = 0, th = 0;
  for (let i = 0; i < n; i++) {
    const s0 = i / n, s1 = (i + 1) / n, km = k0 + (k1 - k0) * (s0 + s1) / 2, ds = L / n;
    const thm = th + km * ds / 2;
    x += Math.cos(thm) * ds; y += Math.sin(thm) * ds; th += km * ds;
    pts.push([x, y]);
  }
  const dir0 = pi ? Math.atan2(pi[1] - ini[1], pi[0] - ini[0]) : Math.atan2(fin[1] - ini[1], fin[0] - ini[0]);
  // girar a la dirección inicial y escalar/rotar para cerrar en End
  const rot = (p, a) => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
  let q = pts.map((p) => rot(p, dir0));
  const ult = q[q.length - 1], dx = fin[0] - ini[0], dy = fin[1] - ini[1];
  const esc = Math.hypot(dx, dy) / (Math.hypot(ult[0], ult[1]) || 1), giro = Math.atan2(dy, dx) - Math.atan2(ult[1], ult[0]);
  q = q.map((p) => rot([p[0] * esc, p[1] * esc], giro));
  const out = [];
  q.forEach((p, i) => out.push([ini[0] + p[0], ini[1] + p[1], ini[2] + (fin[2] - ini[2]) * i / n]));
  return out;
}
