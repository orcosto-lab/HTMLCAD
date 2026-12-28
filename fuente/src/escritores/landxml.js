// LandXML 1.2: puntos COGO, superficies TIN (también las de un MDT) y líneas como polilíneas 3D (PlanFeature).
// Ojo: LandXML escribe las coordenadas como "Norte Este Cota".
import { aEpsg, etiqueta } from '../nucleo/crs.js';
import { codigoDe, numeroDe } from './comun.js';
import { escaparXml } from '../nucleo/texto.js';

// quita también los caracteres de control, que XML no admite (pueden venir en atributos de DWG)
const x = escaparXml;

/** capas ya en el sistema de destino. op: { crs, nombre, decimales }. Devuelve { bytes, cuenta, avisos }. */
export function escribirLandXml(capas, op) {
  const d = op.decimales ?? 3, avisos = [], cuenta = { puntos: 0, superficies: 0, lineas: 0 };
  const f = (v) => (+v).toFixed(d);
  const ne = (X, Y, Z) => (Z === Z ? `${f(Y)} ${f(X)} ${f(Z)}` : `${f(Y)} ${f(X)}`);
  const ahora = new Date(), dia = ahora.toISOString().slice(0, 10), hora = ahora.toTimeString().slice(0, 8);
  const L = ['<?xml version="1.0" encoding="UTF-8"?>',
    `<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="${dia}" time="${hora}" readOnly="false" language="Spanish">`,
    '  <Units><Metric areaUnit="squareMeter" linearUnit="meter" volumeUnit="cubicMeter" temperatureUnit="celsius" pressureUnit="milliBars" angularUnit="decimal degrees" directionUnit="decimal degrees"/></Units>'];
  const epsg = aEpsg(op.crs);
  if (epsg) L.push(`  <CoordinateSystem name="${x(etiqueta(op.crs))}" epsgCode="${epsg}"/>`);
  if (op.crs?.fam === 'geo') avisos.push('LandXML en geográficas: muchos programas lo esperan en un sistema proyectado.');
  L.push(`  <Application name="HTMLCAD" manufacturer="HTMLCAD" version="${x(op.version || '')}"/>`);

  // puntos COGO: un grupo por capa; los nombres tienen que ser únicos en todo el archivo
  const nombres = new Set();
  const unico = (n) => { const b = String(n || 'P'); let m = b, i = 1; while (nombres.has(m)) m = `${b}_${++i}`; nombres.add(m); return m; };
  const conPuntos = capas.filter((c) => c.puntos.xyz.length);
  if (conPuntos.length) {
    for (const c of conPuntos) {
      L.push(`  <CgPoints name="${x(c.nombre)}">`);
      const P = c.puntos.xyz;
      for (let i = 0; i < P.length; i += 3) {
        const a = c.puntos.attr?.[i / 3] || null, num = numeroDe(a), cod = codigoDe(a, '');
        const desc = a?.descripcion ?? a?.desc ?? '';
        L.push(`    <CgPoint name="${x(unico(num || cuenta.puntos + 1))}"${cod ? ` code="${x(cod)}"` : ''}${desc ? ` desc="${x(desc)}"` : ''}>${ne(P[i], P[i + 1], P[i + 2])}</CgPoint>`);
        cuenta.puntos++;
      }
      L.push('  </CgPoints>');
    }
  }

  // superficies
  const sup = capas.filter((c) => c.tin);
  if (sup.length) {
    L.push('  <Surfaces>');
    for (const c of sup) {
      const { xyz, tri } = c.tin;
      L.push(`    <Surface name="${x(c.nombre)}">`, '      <Definition surfType="TIN">', '        <Pnts>');
      for (let i = 0; i < xyz.length; i += 3) L.push(`          <P id="${i / 3 + 1}">${ne(xyz[i], xyz[i + 1], xyz[i + 2] === xyz[i + 2] ? xyz[i + 2] : 0)}</P>`);
      L.push('        </Pnts>', '        <Faces>');
      for (let i = 0; i < tri.length; i += 3) L.push(`          <F>${tri[i] + 1} ${tri[i + 1] + 1} ${tri[i + 2] + 1}</F>`);
      L.push('        </Faces>', '      </Definition>', '    </Surface>');
      cuenta.superficies++;
    }
    L.push('  </Surfaces>');
  }

  // líneas y contornos de polígonos: polilíneas 3D, tramo a tramo
  const lineas = [];
  for (const c of capas) {
    for (const l of c.lineas) lineas.push({ capa: c.nombre, xyz: l.xyz, cerrada: l.cerrada, attr: l.attr });
    for (const p of c.poligonos) p.anillos.forEach((r, k) => lineas.push({ capa: c.nombre, xyz: r, cerrada: true, attr: p.attr, hueco: k > 0 }));
  }
  if (lineas.length) {
    L.push('  <PlanFeatures name="HTMLCAD">');
    const vistos = new Map();
    lineas.forEach((l, k) => {
      const a = l.attr || {};
      // nombres únicos (Civil 3D renombra o se salta los repetidos): «Curva 670», «Curva 670 (2)»…
      const base = String(a.nombre ?? a.name ?? (a.cota != null ? `Curva ${a.cota}` : `${l.capa} ${k + 1}`));
      const veces = (vistos.get(base) || 0) + 1; vistos.set(base, veces);
      const nombre = veces === 1 ? base : `${base} (${veces})`;
      L.push(`    <PlanFeature name="${x(nombre)}" desc="${x(l.capa)}">`, '      <CoordGeom>');
      const n = l.xyz.length / 3, v = (i) => ne(l.xyz[i * 3], l.xyz[i * 3 + 1], l.xyz[i * 3 + 2]);
      const tramos = l.cerrada && !(l.xyz[0] === l.xyz[n * 3 - 3] && l.xyz[1] === l.xyz[n * 3 - 2]) ? n : n - 1;
      for (let i = 0; i < tramos; i++) L.push(`        <Line><Start>${v(i)}</Start><End>${v((i + 1) % n)}</End></Line>`);
      L.push('      </CoordGeom>', '    </PlanFeature>');
      cuenta.lineas++;
    });
    L.push('  </PlanFeatures>');
  }
  const textos = capas.reduce((s, c) => s + c.textos.length, 0);
  if (textos) avisos.push(`Los textos (${textos}) no van al LandXML.`);
  if (!cuenta.puntos && !cuenta.superficies && !cuenta.lineas) throw new Error('No hay puntos, superficies ni líneas que exportar a LandXML.');
  L.push('</LandXML>', '');
  return { bytes: new TextEncoder().encode(L.join('\r\n')), cuenta, avisos };
}
