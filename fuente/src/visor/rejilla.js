// Rejillas espaciales en planta (x, y) para buscar sin recorrer todos los vértices o triángulos de una capa:
// enganchar con el cursor y leer la cota bajo el cursor en planta.
// La rejilla se prepara en dos tiempos: el marco (caja y tamaño de celda) al pedirla, y las celdas la primera vez que
// una búsqueda abarca pocas celdas (con todo el dibujo en pantalla no se llegan a crear).
// Formato compacto (CSR): ini[c]..ini[c + 1] son las posiciones en idx de los elementos de la celda c, en orden creciente.

const MAX_CELDAS = 1 << 22;
const MUESTRA = 20000; // valores como máximo para los percentiles del marco
const MAX_MOVIDOS = 2000; // puntos movidos que se miran aparte antes de rehacer las celdas
const MAX_CANDIDATOS = 50000; // con más candidatos, es más barato que quien busca lo recorra todo

const finito = (x, y) => x - x === 0 && y - y === 0; // ni NaN ni infinito

/**
 * Marco de la rejilla: la caja sin los elementos sueltos lejanos (percentiles 1 y 99 de una muestra, con margen) y un
 * tamaño de celda para unas porElemento celdas por elemento. Lo que cae fuera va a las celdas del borde.
 */
function marco(xs, ys, n, porElemento) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < xs.length; i++) { const x = xs[i], y = ys[i]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (!(x0 <= x1)) return null;
  if (xs.length >= 50) {
    const fx = Float64Array.from(xs).sort(), fy = Float64Array.from(ys).sort(), q = (v, p) => v[Math.round(p * (v.length - 1))];
    const a = q(fx, 0.01), b = q(fx, 0.99), c = q(fy, 0.01), d = q(fy, 0.99), mx = (b - a) * 0.1, my = (d - c) * 0.1;
    x0 = Math.max(x0, a - mx); x1 = Math.min(x1, b + mx); y0 = Math.max(y0, c - my); y1 = Math.min(y1, d + my);
  }
  const w = Math.max(x1 - x0, 1e-9), h = Math.max(y1 - y0, 1e-9), k = Math.max(1, n * porElemento);
  // en una franja estrecha (una recta) el área es casi 0: las celdas se reparten a lo largo del lado mayor
  let s = Math.max(Math.sqrt((w * h) / k), Math.max(w, h) / k);
  let nx = Math.ceil(w / s) + 1, ny = Math.ceil(h / s) + 1;
  while (nx * ny > MAX_CELDAS) { s *= 2; nx = Math.ceil(w / s) + 1; ny = Math.ceil(h / s) + 1; }
  return { x0, y0, s, nx, ny, ini: null, idx: null, grandes: [], movidos: null };
}
/** Muestra de coordenadas válidas para el marco: x(i), y(i) para i < n. */
function muestra(n, x, y) {
  const paso = Math.max(1, Math.floor(n / MUESTRA)), xs = [], ys = [];
  for (let i = 0; i < n; i += paso) { const a = x(i), b = y(i); if (finito(a, b)) { xs.push(a); ys.push(b); } }
  return [xs, ys];
}
const columna = (r, x) => Math.min(r.nx - 1, Math.max(0, Math.floor((x - r.x0) / r.s)));
const fila = (r, y) => Math.min(r.ny - 1, Math.max(0, Math.floor((y - r.y0) / r.s)));

/**
 * Celdas en formato CSR (para triángulos): visitar(i, f) llama a f(celda) por cada celda del elemento i. Un elemento que abarca más de
 * maxPorElemento celdas (un triángulo enorme) va a r.grandes, que se mira siempre.
 */
function construir(r, n, visitar, maxPorElemento = Infinity) {
  const nc = r.nx * r.ny, ini = new Uint32Array(nc + 1);
  for (let i = 0; i < n; i++) visitar(i, (c) => { ini[c + 1]++; }, (m) => m <= maxPorElemento || (r.grandes.push(i), false));
  for (let c = 0; c < nc; c++) ini[c + 1] += ini[c];
  const p = ini.slice(0, nc), idx = new Uint32Array(ini[nc]);
  for (let i = 0; i < n; i++) visitar(i, (c) => { idx[p[c]++] = i; }, (m) => m <= maxPorElemento);
  r.ini = ini; r.idx = idx;
}

/** Rejilla de los vértices de un array xyz (de 3 en 3), o null si no hay ninguno válido. Los no válidos quedan fuera. */
export function rejillaVertices(a) {
  const n = a.length / 3, [xs, ys] = muestra(n, (i) => a[i * 3], (i) => a[i * 3 + 1]);
  const r = marco(xs, ys, n, 0.5);
  if (r) r.crear = () => { // una celda por vértice: se calcula una vez y se reparte (más rápido que construir)
    const nc = r.nx * r.ny, cel = new Int32Array(n), ini = new Uint32Array(nc + 1);
    for (let i = 0; i < n; i++) {
      const x = a[i * 3], y = a[i * 3 + 1];
      if (!finito(x, y)) { cel[i] = -1; continue; }
      const c = fila(r, y) * r.nx + columna(r, x); cel[i] = c; ini[c + 1]++;
    }
    for (let c = 0; c < nc; c++) ini[c + 1] += ini[c];
    const p = ini.slice(0, nc), idx = new Uint32Array(ini[nc]);
    for (let i = 0; i < n; i++) if (cel[i] >= 0) idx[p[cel[i]]++] = i;
    r.ini = ini; r.idx = idx;
  };
  return r;
}

/** Rejilla de los triángulos de una malla indexada (pos: xyz de 3 en 3; tri: índices de 3 en 3) por su caja. */
export function rejillaTriangulos(pos, tri) {
  const nt = tri.length / 3, [xs, ys] = muestra(pos.length / 3, (i) => pos[i * 3], (i) => pos[i * 3 + 1]);
  const r = marco(xs, ys, nt, 0.25);
  if (!r) return null;
  r.crear = () => construir(r, nt, (t, f, cabe) => {
    const a = tri[t * 3] * 3, b = tri[t * 3 + 1] * 3, c = tri[t * 3 + 2] * 3;
    const ax = Math.min(pos[a], pos[b], pos[c]), bx = Math.max(pos[a], pos[b], pos[c]);
    const ay = Math.min(pos[a + 1], pos[b + 1], pos[c + 1]), by = Math.max(pos[a + 1], pos[b + 1], pos[c + 1]);
    if (!(ax <= bx && ay <= by)) return;
    const i0 = columna(r, ax), i1 = columna(r, bx), j0 = fila(r, ay), j1 = fila(r, by);
    if (!cabe((i1 - i0 + 1) * (j1 - j0 + 1))) return;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * r.nx + i);
  }, 64);
  return r;
}

/** Tras mover elementos en su sitio (los mismos índices): se miran aparte hasta que son muchos y se rehacen las celdas. */
export function marcarMovidos(r, indices) {
  if (!r?.ini) return;
  r.movidos ??= new Set();
  for (const i of indices) r.movidos.add(i);
  if (r.movidos.size > MAX_MOVIDOS) { r.ini = r.idx = null; r.grandes = []; r.movidos = null; }
}

/**
 * Llama a f(i) con los elementos de las celdas que tocan el rectángulo [x0, x1] × [y0, y1] (y los grandes o movidos;
 * alguno puede salir dos veces). Devuelve false, sin llamar a f, si abarca más de maxCeldas celdas o hay demasiados
 * candidatos: entonces conviene recorrerlo todo.
 */
export function enRect(r, x0, y0, x1, y1, f, maxCeldas = 4096) {
  // fuera del marco solo puede haber elementos en las celdas del borde: se acota a ellas
  const i0 = columna(r, x0), i1 = columna(r, x1), j0 = fila(r, y0), j1 = fila(r, y1);
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > maxCeldas) return false;
  if (!r.ini) r.crear();
  let n = r.grandes.length + (r.movidos?.size || 0);
  for (let j = j0; j <= j1; j++) n += r.ini[j * r.nx + i1 + 1] - r.ini[j * r.nx + i0];
  if (n > MAX_CANDIDATOS) return false;
  for (let j = j0; j <= j1; j++) for (let k = r.ini[j * r.nx + i0]; k < r.ini[j * r.nx + i1 + 1]; k++) f(r.idx[k]);
  for (const i of r.grandes) f(i);
  if (r.movidos) for (const i of r.movidos) f(i);
  return true;
}

/** Aristas únicas de una malla indexada como segmentos (xyz de 6 en 6), con arrays de números (sin conjuntos). */
export function aristas(pos, tri) {
  const nv = pos.length / 3, cuenta = new Uint32Array(nv + 1);
  // cada arista se apunta en su vértice menor; luego se quitan las repetidas dentro de cada vértice
  for (let t = 0; t < tri.length; t += 3) for (let e = 0; e < 3; e++) { const a = tri[t + e], b = tri[t + (e + 1) % 3]; cuenta[(a < b ? a : b) + 1]++; }
  for (let v = 0; v < nv; v++) cuenta[v + 1] += cuenta[v];
  const lleno = cuenta.slice(0, nv), otro = new Uint32Array(tri.length);
  for (let t = 0; t < tri.length; t += 3) for (let e = 0; e < 3; e++) { const a = tri[t + e], b = tri[t + (e + 1) % 3]; otro[lleno[a < b ? a : b]++] = a < b ? b : a; }
  const REPE = 0xFFFFFFFF;
  let n = 0;
  for (let v = 0; v < nv; v++) for (let i = cuenta[v]; i < cuenta[v + 1]; i++) {
    let rep = false;
    for (let j = cuenta[v]; j < i && !rep; j++) rep = otro[j] === otro[i];
    if (rep) otro[i] = REPE; else n++;
  }
  const s = new Float32Array(n * 6);
  let o = 0;
  for (let v = 0; v < nv; v++) for (let i = cuenta[v]; i < cuenta[v + 1]; i++) {
    const w = otro[i];
    if (w === REPE) continue;
    s[o++] = pos[v * 3]; s[o++] = pos[v * 3 + 1]; s[o++] = pos[v * 3 + 2];
    s[o++] = pos[w * 3]; s[o++] = pos[w * 3 + 1]; s[o++] = pos[w * 3 + 2];
  }
  return s;
}
