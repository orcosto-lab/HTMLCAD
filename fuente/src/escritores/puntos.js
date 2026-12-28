// Puntos en texto delimitado (PENZD, PNEZD, ENZ…), listo para Civil 3D u otros programas.
import { codificar, fmt } from '../nucleo/texto.js';
import { codigoDe, numeroDe } from './comun.js';

/**
 * op: { orden: 'PENZD' | 'PNEZD' | 'PENZ' | 'PNEZ' | 'ENZ' | 'NEZ' | 'ENZD' | 'NEZD',
 *       sep: ',', dec: '.', cabecera: false, cod: 'utf-8' | 'windows-1252', fin: '\r\n',
 *       decimales: 3, vertices: false (añadir vértices de líneas, polígonos y TIN), renumerar: false, geo: false }
 */
export function escribirPuntos(capas, op) {
  const dec = op.geo ? Math.max(op.decimales ?? 3, 9) : (op.decimales ?? 3);
  const num = (v) => { const s = fmt(v, dec); return op.dec === ',' ? s.replace('.', ',') : s; };
  if (op.sep === op.dec) throw new Error('El separador de columnas y el decimal no pueden ser el mismo.');
  const limpiar = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').split(op.sep).join(op.sep === ' ' ? '_' : ' ');
  const filas = [];
  if (op.cabecera) filas.push([...op.orden].map((l) => ({ P: 'Punto', E: op.geo ? 'Longitud' : 'Este', N: op.geo ? 'Latitud' : 'Norte', Z: 'Cota', D: 'Codigo' }[l])).join(op.sep));
  let n = 0, sinZ = 0;
  const vistos = new Set();
  const fila = (x, y, z, numero, codigo) => {
    n++;
    let p = op.renumerar || numero === '' ? String(n) : String(numero);
    if (vistos.has(p)) p = p + '_' + n; // número repetido: Civil 3D rechazaría el punto
    vistos.add(p);
    if (!isFinite(z)) sinZ++;
    const val = { P: limpiar(p), E: num(x), N: num(y), Z: isFinite(z) ? num(z) : num(0), D: limpiar(codigo) };
    filas.push([...op.orden].map((l) => val[l]).join(op.sep));
  };
  for (const c of capas) {
    const a = c.puntos.xyz;
    for (let i = 0, k = 0; i < a.length; i += 3, k++) { const at = c.puntos.attr?.[k]; fila(a[i], a[i + 1], a[i + 2], numeroDe(at), codigoDe(at, c.nombre)); }
    if (op.vertices) {
      const vs = (arr, cod) => { for (let i = 0; i < arr.length; i += 3) fila(arr[i], arr[i + 1], arr[i + 2], '', cod); };
      c.lineas.forEach((l) => vs(l.xyz, c.nombre));
      c.poligonos.forEach((p) => p.anillos.forEach((r) => vs(r.subarray(0, r.length - 3), c.nombre)));
      if (c.tin) vs(c.tin.xyz, c.nombre);
    }
  }
  const avisos = [];
  if (!n) throw new Error(op.vertices ? 'No hay puntos ni vértices que exportar.' : 'Las capas elegidas no tienen puntos. Marca «Incluir vértices» para exportar los de líneas y superficies.');
  if (sinZ && op.orden.includes('Z')) avisos.push(`${sinZ} punto${sinZ > 1 ? 's' : ''} sin cota: se escribe 0.`);
  const texto = filas.join(op.fin || '\r\n') + (op.fin || '\r\n');
  return { bytes: codificar(texto, op.cod || 'utf-8'), n, avisos };
}
