// Curvas de nivel de una superficie: un MDT en malla regular (cada celda, dos triángulos) o un TIN.
// Cada triángulo que corta un nivel da un tramo entre dos de sus aristas; los tramos se unen por la arista
// que comparten (identificada por sus dos vértices), así que las curvas salen continuas y sin huecos.
// Un vértice justo a la cota del nivel cuenta como «por encima», para que no haya casos degenerados.
// Memoria: solo se guarda la arista de cada extremo de tramo (un número); el punto se calcula al unirlos.
// Un TIN de triángulos sueltos (3DFACE de DXF y DWG) se «suelda» antes: los vértices iguales pasan a ser uno.

/** Tramos como máximo (unos 8 bytes por extremo, más las curvas que salen). */
export const LIMITE_CURVAS = { tramos: 8_000_000 }; // objeto para que las pruebas puedan bajarlo
const SERIE = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

/** Equidistancia «redonda» para un desnivel dado (unas 20-40 curvas). */
export function equidistanciaSugerida(zmin, zmax) {
  const d = zmax - zmin;
  if (!(d > 0)) return 1;
  for (const e of SERIE) if (d / e <= 40) return e;
  return 1000;
}

/** Une los vértices de un TIN que están en el mismo sitio (a 1 mm): { xyz, tri } con índices compartidos. */
export function soldarTin(tin) {
  const { xyz, tri } = tin, n = xyz.length / 3;
  const mapa = new Map(), nuevo = new Int32Array(n), out = [];
  for (let i = 0; i < n; i++) {
    const k = Math.round(xyz[i * 3] * 1000) + ',' + Math.round(xyz[i * 3 + 1] * 1000);
    let j = mapa.get(k);
    if (j === undefined) { j = out.length / 3; mapa.set(k, j); out.push(xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2]); }
    nuevo[i] = j;
  }
  if (out.length === xyz.length) return tin;
  const t = [];
  for (let i = 0; i < tri.length; i += 3) {
    const a = nuevo[tri[i]], b = nuevo[tri[i + 1]], c = nuevo[tri[i + 2]];
    if (a !== b && b !== c && c !== a) t.push(a, b, c);
  }
  return { xyz: Float64Array.from(out), tri: Uint32Array.from(t) };
}

/**
 * sup: { malla } (de raster.js) o { tin: { xyz, tri } }. op: { equidistancia, maestra (cada cuántas), base? (cota de un nivel, 0 por defecto), zmin?, zmax? }.
 * Devuelve { niveles: [{ cota, maestra, lineas: [{ xyz: Float64Array, cerrada }] }], tramos }.
 */
export function curvasDeNivel(sup, op) {
  const eq = +op.equidistancia;
  if (!(eq > 0)) throw new Error('La equidistancia tiene que ser mayor que 0.');
  const cada = Math.max(1, Math.round(op.maestra || 5)), off = +op.base || 0; // niveles: base + k·equidistancia
  const m = sup.malla, T = m ? null : soldarTin(sup.tin);
  const X = m ? (i) => m.x0 + (i % m.nc) * m.dx : (i) => T.xyz[i * 3];
  const Y = m ? (i) => m.y0 - Math.floor(i / m.nc) * m.dy : (i) => T.xyz[i * 3 + 1];
  const zDe = m ? (i) => m.z[i] : (i) => T.xyz[i * 3 + 2];
  const N = m ? m.z.length : T.xyz.length / 3;
  // niveles
  let zmin = Infinity, zmax = -Infinity;
  for (let i = 0; i < N; i++) { const z = zDe(i); if (z === z) { if (z < zmin) zmin = z; if (z > zmax) zmax = z; } }
  if (!isFinite(zmin)) return { niveles: [], tramos: 0 };
  const k0 = Math.ceil(((op.zmin ?? zmin) - off) / eq - 1e-9), k1 = Math.floor(((op.zmax ?? zmax) - off) / eq + 1e-9);
  if (k1 < k0) return { niveles: [], tramos: 0 };
  if (k1 - k0 > 5000) throw new Error(`Saldrían ${k1 - k0 + 1} niveles: elige una equidistancia mayor.`);
  const nN = k1 - k0 + 1;

  // recorrido de los triángulos: para cada nivel que corta, las dos aristas (clave = i·N + j, con i < j)
  let emitir;
  const tri = (a, b, c) => {
    const za = zDe(a), zb = zDe(b), zc = zDe(c);
    if (za !== za || zb !== zb || zc !== zc) return;
    const lo = Math.min(za, zb, zc), hi = Math.max(za, zb, zc);
    let ka = Math.ceil((lo - off) / eq - 1e-12), kb = Math.floor((hi - off) / eq);
    if (ka < k0) ka = k0; if (kb > k1) kb = k1;
    for (let k = ka; k <= kb; k++) {
      const L = off + k * eq;
      const sa = za >= L, sb = zb >= L, sc = zc >= L;
      if (sa === sb && sb === sc) continue;
      const e1 = sa !== sb ? (a < b ? a * N + b : b * N + a) : (b < c ? b * N + c : c * N + b);
      const e2 = sc !== sa ? (c < a ? c * N + a : a * N + c) : (b < c ? b * N + c : c * N + b);
      emitir(k - k0, e1, e2);
    }
  };
  const recorrer = () => {
    if (m) {
      const { nc, nr } = m;
      for (let r = 0; r + 1 < nr; r++) for (let c = 0; c + 1 < nc; c++) { const p = r * nc + c, q = p + 1, s = p + nc, t = s + 1; tri(p, s, q); tri(q, s, t); }
    } else for (let i = 0; i < T.tri.length; i += 3) tri(T.tri[i], T.tri[i + 1], T.tri[i + 2]);
  };
  // 1.ª pasada: cuántos tramos por nivel (sin guardar nada)
  const cuenta = new Float64Array(nN);
  let total = 0;
  emitir = (k) => { cuenta[k]++; total++; };
  recorrer();
  if (total > LIMITE_CURVAS.tramos) {
    const minimo = eq * total / LIMITE_CURVAS.tramos, sug = SERIE.find((e) => e >= minimo) || Math.ceil(minimo);
    throw new Error(`Con ${String(eq).replace('.', ',')} m saldrían ${total.toLocaleString('es-ES')} tramos de curva, demasiados para el navegador (como mucho, ${LIMITE_CURVAS.tramos.toLocaleString('es-ES')}). Elige una equidistancia de ${String(sug).replace('.', ',')} m o más.`);
  }
  // 2.ª pasada: las aristas de cada tramo, agrupadas por nivel
  const ini = new Float64Array(nN + 1);
  for (let k = 0; k < nN; k++) ini[k + 1] = ini[k] + cuenta[k];
  const aristas = new Float64Array(total * 2), pos = ini.slice(0, nN);
  emitir = (k, e1, e2) => { const p = pos[k]++ * 2; aristas[p] = e1; aristas[p + 1] = e2; };
  recorrer();

  const niveles = [];
  for (let k = 0; k < nN; k++) {
    const n = cuenta[k];
    if (!n) continue;
    const L = off + (k + k0) * eq, A = aristas.subarray(ini[k] * 2, ini[k + 1] * 2);
    // pareja[e]: el extremo de otro tramo que está en la misma arista (o -1 si es borde)
    const pareja = new Int32Array(2 * n).fill(-1), abiertos = new Map();
    for (let e = 0; e < 2 * n; e++) {
      const j = abiertos.get(A[e]);
      if (j === undefined) abiertos.set(A[e], e); else { pareja[e] = j; pareja[j] = e; abiertos.delete(A[e]); }
    }
    const punto = (e, o) => {
      const clave = A[e], i = Math.floor(clave / N), j = clave - i * N, zi = zDe(i), f = (L - zi) / (zDe(j) - zi);
      o.push(X(i) + f * (X(j) - X(i)), Y(i) + f * (Y(j) - Y(i)));
    };
    const usado = new Uint8Array(n), lineas = [];
    const seguir = (e) => {
      const o = [];
      punto(e, o);
      for (;;) {
        usado[e >> 1] = 1;
        const otro = e ^ 1;
        punto(otro, o);
        const sig = pareja[otro];
        if (sig < 0 || usado[sig >> 1]) break;
        e = sig;
      }
      return o;
    };
    // primero las abiertas (empiezan en el borde de la superficie), luego las cerradas
    for (let e = 0; e < 2 * n; e++) if (pareja[e] < 0 && !usado[e >> 1]) lineas.push(linea(seguir(e), L, false));
    for (let s = 0; s < n; s++) if (!usado[s]) { const o = seguir(s * 2); lineas.push(linea(o.slice(0, -2), L, true)); }
    const nk = k + k0;
    const buenas = lineas.filter((l) => l.xyz.length >= 6);
    if (buenas.length) niveles.push({ cota: L, maestra: ((nk % cada) + cada) % cada === 0, lineas: buenas });
  }
  return { niveles, tramos: total };
}

// Una curva que pasa justo por un vértice deja puntos repetidos (y, si el vértice es un pico o un hoyo a la
// cota exacta, una «curva» de un solo punto): se quitan los repetidos y se descartan las que quedan sin longitud.
function linea(xy, z, cerrada) {
  const o = [];
  for (let i = 0; i < xy.length; i += 2) {
    const n = o.length;
    if (n && Math.abs(o[n - 3] - xy[i]) < 1e-9 && Math.abs(o[n - 2] - xy[i + 1]) < 1e-9) continue;
    o.push(xy[i], xy[i + 1], z);
  }
  if (cerrada) while (o.length >= 6 && Math.abs(o[0] - o[o.length - 3]) < 1e-9 && Math.abs(o[1] - o[o.length - 2]) < 1e-9) o.length -= 3;
  if (o.length < (cerrada ? 9 : 6)) return { xyz: new Float64Array(0), cerrada };
  return { xyz: Float64Array.from(o), cerrada };
}
