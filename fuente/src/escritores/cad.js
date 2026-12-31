// Lo común a los escritores de CAD (DXF y DWG): nombres de capa, una capa por código, medidas del bloque PUNTO y el
// recorrido de los elementos. Cada escritor da solo cómo se escribe cada elemento en su formato.
import { esVuelta } from '../nucleo/arcos.js';
import { codigoDe, numeroDe } from './comun.js';

export const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** Atributos del bloque PUNTO, de arriba abajo salvo la cota, que va en medio. */
export const ATRIBUTOS = ['NUMERO', 'COTA', 'CODIGO'];

/**
 * op: { altura, numeros, codigos, cotas, bloques, cogo, capaCodigo, tolerancia } (ver escribirDxf y prepararDwg);
 * formato: { nombreCapa(texto) → nombre válido, max: longitud máxima de un nombre }.
 * Dos nombres que solo cambian en mayúsculas son la misma capa.
 */
export function prepararCad(capas, op, { nombreCapa, max }) {
  const h = op.altura || 0.5, clave = (s) => s.toUpperCase();
  // capas: nombres saneados y únicos
  const nombres = new Map(), usados = new Map([['0', '0']]), colores = new Map(); // colores: nombre → '#rrggbb', o null si es el 7
  for (const c of capas) {
    const base = nombreCapa(c.nombre);
    let nm = base, k = 2;
    if (base === '0') { nombres.set(c, '0'); continue; }
    while (usados.has(clave(nm))) nm = (base.slice(0, max - 3) + '_' + k++);
    usados.set(clave(nm), nm); nombres.set(c, nm); colores.set(nm, c.color);
  }
  // capa por código: la del código (si ya existe una capa con ese nombre, es esa); color de la capa de origen
  // codigoEn: rejilla de celdas de lado tol con los puntos con código, para buscar los vértices de las líneas
  const capaDeCodigo = new Map(), codigoEn = new Map(), tol = Math.max(op.tolerancia || 0.001, 1e-9);
  const celda = (i, j) => i + ',' + j, hayLineas = capas.some((c) => c.lineas.length || c.poligonos.length);
  const compartidas = new Map(); // nombre de capa → códigos distintos que van a ella
  if (op.capaCodigo) {
    for (const c of capas) {
      const a = c.puntos.xyz;
      for (let i = 0, k = 0; i < a.length; i += 3, k++) {
        const co = codigoDe(c.puntos.attr?.[k], '');
        if (co === '') continue;
        let nm = capaDeCodigo.get(co);
        if (!nm) {
          nm = nombreCapa(co);
          nm = usados.get(clave(nm)) ?? nm;
          if (!colores.has(nm) && nm !== '0') colores.set(nm, c.color);
          usados.set(clave(nm), nm); capaDeCodigo.set(co, nm);
          (compartidas.get(nm) || compartidas.set(nm, []).get(nm)).push(co);
        }
        if (!hayLineas || !isFinite(a[i]) || !isFinite(a[i + 1])) continue;
        const ck = celda(Math.floor(a[i] / tol), Math.floor(a[i + 1] / tol));
        (codigoEn.get(ck) || codigoEn.set(ck, []).get(ck)).push([a[i], a[i + 1], nm]);
      }
    }
  }
  const capaTexto = {};
  if (!op.bloques && !op.cogo) {
    for (const [si, nm] of [[op.numeros, 'NUMEROS'], [op.codigos, 'CODIGOS'], [op.cotas, 'COTAS']]) {
      if (!si) continue;
      const r = usados.get(nm) ?? nm; // si ya hay una capa «Cotas», es esa
      capaTexto[nm] = r;
      if (!colores.has(r)) colores.set(r, null);
    }
  }
  // capa del punto con código más cercano a (x, y), a menos de tol; null si no hay
  const capaEn = (x, y) => {
    const gi = Math.floor(x / tol), gj = Math.floor(y / tol);
    let mejor = null, dm = tol;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      for (const [px, py, nm] of codigoEn.get(celda(gi + di, gj + dj)) || []) { const d = Math.hypot(px - x, py - y); if (d <= dm) { dm = d; mejor = nm; } }
    }
    return mejor;
  };
  // capa de una línea: la de sus puntos, si todos sus vértices son puntos del mismo código
  const capaLinea = (a, capa) => {
    if (!op.capaCodigo) return capa;
    let nm = null;
    for (let i = 0; i < a.length; i += 3) {
      const q = capaEn(a[i], a[i + 1]);
      if (!q || (nm && q !== nm)) return capa;
      nm = q;
    }
    return nm || capa;
  };

  // extensión
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const ext = (x, y, z) => { if (!isFinite(x) || !isFinite(y)) return; z = isFinite(z) ? z : 0; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.min(b[2], z); b[3] = Math.max(b[3], x); b[4] = Math.max(b[4], y); b[5] = Math.max(b[5], z); };
  for (const c of capas) {
    const v = (a) => { for (let i = 0; i < a.length; i += 3) ext(a[i], a[i + 1], a[i + 2]); };
    v(c.puntos.xyz); c.lineas.forEach((l) => v(l.xyz)); c.poligonos.forEach((p) => p.anillos.forEach(v)); c.textos.forEach((t) => ext(t.x, t.y, t.z)); if (c.tin) v(c.tin.xyz);
  }
  if (!isFinite(b[0])) b.fill(0);

  // bloque PUNTO: aspa de brazo 0,3 × (altura / 0,3) y tres atributos a la derecha (número arriba, cota en medio,
  // código abajo), con las medidas del bloque que dejan los puntos COGO de Civil 3D convertidos en AutoCAD
  const brazo = h * Math.SQRT1_2;
  const bloque = {
    brazo, x: brazo + h / 2,
    y: { NUMERO: h * 0.25 / 0.3, COTA: -h / 2, CODIGO: -h * 0.25 / 0.3 - h },
    visible: { NUMERO: !!op.numeros, COTA: !!op.cotas, CODIGO: !!op.codigos },
  };
  const renombradas = [...new Set([...capas.filter((c) => nombres.get(c) !== c.nombre && nombres.get(c) !== '0').map((c) => c.nombre),
    ...[...capaDeCodigo].filter(([co, nm]) => co !== nm).map(([co]) => co)])];
  const juntas = [...compartidas].filter(([, l]) => l.length > 1).map(([nm, l]) => `${l.map((x) => `«${x}»`).join(' y ')} → ${nm}`);
  /** Avisos de las capas: `donde` es el formato y `motivo`, por qué se cambian los nombres. */
  const avisosCapas = (donde, motivo) => [
    ...(juntas.length ? [`Códigos distintos que en ${donde} van a la misma capa: ${juntas.join('; ')}.`] : []),
    ...(renombradas.length ? [`${plural(renombradas.length, 'capa renombrada', 'capas renombradas')}${motivo}`] : []),
  ];
  return { nombres, colores, capaDeCodigo, capaTexto, capaLinea, extension: b, bloque, avisosCapas };
}

/**
 * Recorre los elementos de las capas y llama a `sal` con cada uno (P: lo que da prepararCad):
 * punto(capa, x, y, z, attr), bloque(capa, x, y, z, { NUMERO, COTA, CODIGO }) si op.bloques,
 * arco(capa, { cx, cy, r, a0, a1 }, z, esCirculo) con los arcos y los círculos (ver nucleo/arcos.js),
 * polilinea(capa, xyz, cerrada, tresD, sinZ: cota de los vértices que no la tienen), texto(capa, x, y, z, altura, giro, texto),
 * cara(capa, [p0, p1, p2]). Las cotas desconocidas llegan como NaN y los puntos sin X o Y no se escriben.
 * Devuelve { cuenta por tipos, avisos }.
 */
export function recorrerCad(capas, P, op, sal) {
  const dec = op.decimales ?? 3, h = op.altura || 0.5, conCota = op.bloques || (op.cotas && !op.cogo);
  const cuenta = { puntos: 0, lineas: 0, textos: 0, caras: 0 }, avisos = [];
  let sinXY = 0, sinZ = 0;
  const polilinea = (capa, a, cerrada) => {
    if (a.length < 6) return;
    let zmin = Infinity, zmax = -Infinity;
    for (let i = 2; i < a.length; i += 3) if (isFinite(a[i])) { zmin = Math.min(zmin, a[i]); zmax = Math.max(zmax, a[i]); }
    const tresD = isFinite(zmin) && (zmin !== 0 || zmax !== 0);
    // vértice sin cota: la de la línea si es horizontal
    sal.polilinea(P.capaLinea(a, capa), a, !!cerrada, tresD, tresD && zmax - zmin <= 1e-9 ? zmin : 0);
    cuenta.lineas++;
  };
  for (const c of capas) {
    const capa = P.nombres.get(c), a = c.puntos.xyz;
    for (let i = 0, k = 0; i < a.length; i += 3, k++) {
      const at = c.puntos.attr?.[k], x = a[i], y = a[i + 1], z = a[i + 2];
      if (!isFinite(x) || !isFinite(y)) { sinXY++; continue; }
      if (!isFinite(z)) sinZ++;
      const nu = numeroDe(at), co = codigoDe(at, ''), cota = conCota && isFinite(z) ? z.toFixed(dec) : '';
      const cp = P.capaDeCodigo.get(co) ?? capa;
      cuenta.puntos++;
      if (op.bloques) { sal.bloque(cp, x, y, z, { NUMERO: nu, COTA: cota, CODIGO: co }); continue; }
      sal.punto(cp, x, y, z, at);
      if (op.cogo) continue; // el punto COGO ya lleva su número, su cota y su descripción
      const d = h * 0.6;
      if (op.numeros && nu !== '') sal.texto(P.capaTexto.NUMEROS, x + d, y + d, z, h, 0, nu);
      if (op.cotas && cota !== '') sal.texto(P.capaTexto.COTAS, x + d, y - h / 2, z, h, 0, cota);
      if (op.codigos && co !== '') sal.texto(P.capaTexto.CODIGOS, x + d, y - d - h, z, h, 0, co);
    }
    for (const l of c.lineas) {
      if (l.arco) { sal.arco(P.capaLinea(l.xyz, capa), l.arco, l.xyz[2], l.cerrada || esVuelta(l.arco)); cuenta.lineas++; } else polilinea(capa, l.xyz, l.cerrada);
    }
    for (const p of c.poligonos) for (const r of p.anillos) {
      const m = r.length;
      const cerrado = m >= 6 && r[0] === r[m - 3] && r[1] === r[m - 2];
      polilinea(capa, cerrado ? r.subarray(0, m - 3) : r, true);
    }
    for (const t of c.textos) {
      const alt = t.altura > 0 ? t.altura : h, r = t.rot * Math.PI / 180;
      String(t.texto).split('\n').forEach((s, k) => {
        if (!s.trim()) return;
        sal.texto(capa, t.x + Math.sin(r) * alt * 1.6 * k, t.y - Math.cos(r) * alt * 1.6 * k, t.z, alt, t.rot, s);
        cuenta.textos++;
      });
    }
    if (c.tin) {
      const x = c.tin.xyz, tri = c.tin.tri;
      for (let i = 0; i < tri.length; i += 3) {
        sal.cara(capa, [tri[i], tri[i + 1], tri[i + 2]].map((k) => [x[k * 3], x[k * 3 + 1], x[k * 3 + 2]]));
        cuenta.caras++;
      }
    }
  }
  if (sinXY) avisos.push(`${plural(sinXY, 'punto sin coordenadas no se ha exportado', 'puntos sin coordenadas no se han exportado')}.`);
  if (sinZ) avisos.push(op.cogo ? `${plural(sinZ, 'punto COGO sin cota', 'puntos COGO sin cota')}.` : `${plural(sinZ, 'punto', 'puntos')} sin cota: se escribe 0.`);
  return { cuenta, avisos };
}
