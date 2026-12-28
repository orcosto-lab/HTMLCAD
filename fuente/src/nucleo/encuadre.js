// Encuadre a prueba de elementos sueltos: muchos dibujos reales llevan algún objeto copiado o movido
// por error a cientos de kilómetros (p. ej. con punto base en 0,0). Si se encuadra todo, el plano real
// queda reducido a un punto. Aquí se decide, elemento a elemento, cuáles están desproporcionadamente lejos.

/** Distancia (en tamaños del núcleo) a partir de la cual un elemento entero se considera suelto. */
export const LEJOS = 5;
const MUESTRA = 200000; // elementos como máximo para calcular percentiles

/**
 * Cajas de los elementos de una capa: Float64Array con [xmin, ymin, zmin, xmax, ymax, zmax] por elemento
 * (cada punto, línea, polígono y texto, y la superficie entera). f transforma (x, y, z) → [x, y, z].
 */
export function cajasDeCapa(capa, f = null) {
  const n = capa.puntos.xyz.length / 3 + capa.lineas.length + capa.poligonos.length + capa.textos.length + (capa.tin ? 1 : 0) + (capa.imagen ? 1 : 0);
  const out = new Float64Array(n * 6);
  let k = 0;
  const caja = (xyz) => { cajaElemento(xyz, f, out, k); k += 6; };
  const p = capa.puntos.xyz;
  for (let i = 0; i < p.length; i += 3) caja(p.subarray ? p.subarray(i, i + 3) : p.slice(i, i + 3));
  for (const l of capa.lineas) caja(l.xyz);
  for (const pg of capa.poligonos) caja(pg.anillos[0] || []);
  for (const t of capa.textos) caja([t.x, t.y, t.z]);
  if (capa.tin) caja(capa.tin.xyz);
  if (capa.imagen) { const [x0, y0, x1, y1] = capa.imagen.caja; caja([x0, y0, NaN, x1, y1, NaN]); }
  return out;
}

/** Caja de un elemento (xyz plano) escrita en out a partir de k; los puntos van primero en cajasDeCapa (punto i → k = 6 i). */
export function cajaElemento(xyz, f, out, k) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i + 1 < xyz.length; i += 3) {
    let x = xyz[i], y = xyz[i + 1], z = isFinite(xyz[i + 2]) ? xyz[i + 2] : 0;
    if (f) [x, y, z] = f(x, y, z);
    if (!isFinite(x) || !isFinite(y)) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  out[k] = x0; out[k + 1] = y0; out[k + 2] = z0; out[k + 3] = x1; out[k + 4] = y1; out[k + 5] = z1;
}

function percentil(v, p) { return v[Math.min(v.length - 1, Math.max(0, Math.round(p * (v.length - 1))))]; }

/**
 * Caja que encuadra el dibujo sin los elementos sueltos.
 * listas: array de Float64Array/Float32Array de cajasDeCapa. Devuelve
 * { caja: [xmin, ymin, zmin, xmax, ymax, zmax] | null, todo: igual con todos, fuera: [elementos sueltos por lista] }.
 */
export function cajaRobusta(listas) {
  const fuera = listas.map(() => 0);
  let total = 0;
  for (const l of listas) total += l.length / 6;
  const union = (acepta) => {
    const c = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    listas.forEach((l, li) => {
      for (let i = 0; i < l.length; i += 6) {
        if (!(l[i] <= l[i + 3])) continue; // elemento sin coordenadas válidas
        if (acepta && !acepta(l, i)) { fuera[li]++; continue; }
        for (let j = 0; j < 3; j++) { if (l[i + j] < c[j]) c[j] = l[i + j]; if (l[i + 3 + j] > c[3 + j]) c[3 + j] = l[i + 3 + j]; }
      }
    });
    return c[0] <= c[3] ? c : null;
  };
  const todo = union(null);
  if (!todo || total < 20) return { caja: todo, todo, fuera };
  // núcleo: entre los percentiles 1 y 99 de los centros de los elementos
  const paso = Math.max(1, Math.ceil(total / MUESTRA)), cx = [], cy = [];
  let k = 0;
  for (const l of listas) for (let i = 0; i < l.length; i += 6, k++) {
    if (k % paso || !(l[i] <= l[i + 3])) continue;
    cx.push((l[i] + l[i + 3]) / 2); cy.push((l[i + 1] + l[i + 4]) / 2);
  }
  const fx = Float64Array.from(cx).sort(), fy = Float64Array.from(cy).sort();
  const nx0 = percentil(fx, 0.01), nx1 = percentil(fx, 0.99), ny0 = percentil(fy, 0.01), ny1 = percentil(fy, 0.99);
  // tamaño del núcleo; si es casi nulo (todo en un punto), una escala mínima según la magnitud de las coordenadas
  const s = Math.max(nx1 - nx0, ny1 - ny0, 1e-6 * Math.max(1, Math.abs(nx0), Math.abs(ny0)), 1e-3);
  const x0 = nx0 - LEJOS * s, x1 = nx1 + LEJOS * s, y0 = ny0 - LEJOS * s, y1 = ny1 + LEJOS * s;
  if (todo[0] >= x0 && todo[3] <= x1 && todo[1] >= y0 && todo[4] <= y1) return { caja: todo, todo, fuera };
  // un elemento es suelto si queda entero fuera de la zona (una línea larga que sale del núcleo se conserva)
  const caja = union((l, i) => l[i + 3] >= x0 && l[i] <= x1 && l[i + 4] >= y0 && l[i + 1] <= y1);
  return { caja: caja || todo, todo, fuera };
}
