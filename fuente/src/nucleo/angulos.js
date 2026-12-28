// Ángulos topográficos: acimuts, ángulos horizontales y su escritura en sexagesimal y centesimal.
// Todo se calcula en radianes y doble precisión. Para no perder decimales, los incrementos de coordenadas se restan
// antes de nada (la resta de dos coordenadas próximas es exacta) y el redondeo para mostrar se hace en números enteros
// de la última cifra (nunca sale 59,9999999″ ni 60″).
// Convenio: X = este, Y = norte; acimut desde el norte, en sentido horario.

export const PI2 = 2 * Math.PI;
export const RAD_SEX = 180 / Math.PI; // radianes → grados sexagesimales
export const RAD_CEN = 200 / Math.PI; // radianes → gon (grados centesimales)

/** Ángulo llevado a [0, 2π). */
export function normalizar(r) {
  let a = r % PI2;
  if (a < 0) a += PI2;
  return a >= PI2 ? 0 : a;
}

/** Acimut de A a B (radianes, [0, 2π)); NaN si los dos puntos coinciden en planta. */
export function acimut(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return NaN;
  return normalizar(Math.atan2(dx, dy));
}

/** Ángulo horizontal a derechas en la estación E: de la visual atrás (A) a la visual adelante (C), en sentido horario. */
export function anguloDerechas(atras, estacion, adelante) {
  return normalizar(acimut(estacion, adelante) - acimut(estacion, atras));
}

/** Ángulo cenital de A a B (0 = vertical hacia arriba, π/2 = horizontal); NaN sin cotas. */
export function cenital(a, b) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]), dz = b[2] - a[2];
  if (!isFinite(dz) || (d === 0 && dz === 0)) return NaN;
  return Math.atan2(d, dz);
}

/**
 * Ángulos interiores de un polígono cerrado (vértices en orden, sin repetir el primero) y su comprobación:
 * suma frente a (n − 2)·π. Es una comprobación de cálculo: con ángulos sacados de coordenadas siempre cierra.
 */
export function angulosInteriores(v) {
  const n = v.length;
  if (n < 3) return null;
  let s2 = 0; // doble del área con signo: > 0 si el recorrido es antihorario
  for (let i = 0, j = n - 1; i < n; j = i++) s2 += (v[j][0] - v[i][0]) * (v[j][1] + v[i][1]);
  const horario = s2 < 0;
  const angulos = v.map((p, i) => {
    const hz = anguloDerechas(v[(i + n - 1) % n], p, v[(i + 1) % n]);
    // a derechas, el interior queda a la izquierda del avance en un recorrido antihorario y a la derecha en uno horario
    return horario ? normalizar(PI2 - hz) : hz;
  });
  const suma = angulos.reduce((t, a) => t + a, 0), teorica = (n - 2) * Math.PI;
  return { angulos, suma, teorica, error: suma - teorica, horario };
}

// ---------- escritura ----------

/** Partes de un ángulo sexagesimal redondeado: { signo, g, m, s (entero), frac (cadena de decimales) }. */
function partesSex(rad, dec) {
  const u = 10 ** dec, signo = rad < 0 ? -1 : 1;
  let t = Math.round(Math.abs(rad) * RAD_SEX * 3600 * u); // en unidades de la última cifra de los segundos
  const sU = 60 * u, mU = 3600 * u;
  const g = Math.floor(t / mU); t -= g * mU;
  const m = Math.floor(t / sU); t -= m * sU;
  const s = Math.floor(t / u), f = t - s * u;
  return { signo, g, m, s, frac: dec ? String(f).padStart(dec, '0') : '' };
}

/** Sexagesimal «123° 45′ 12,3″» con `dec` decimales en los segundos (por defecto 6). */
export function aSexagesimal(rad, dec = 6) {
  if (!isFinite(rad)) return '—';
  const p = partesSex(rad, dec);
  if (p.g === 360 && Math.abs(rad) < PI2) p.g = 0; // 359° 59′ 59,9999999″ redondea a la vuelta completa: es 0°
  const neg = p.signo < 0 && (p.g || p.m || p.s || +p.frac) ? '−' : '';
  return `${neg}${p.g}° ${String(p.m).padStart(2, '0')}′ ${String(p.s).padStart(2, '0')}${dec ? '.' + p.frac : ''}″`;
}

/** Centesimal «137.1234 g» con `dec` decimales (por defecto 10: 0,000001 cc ≈ 0,0000003″). */
export function aCentesimal(rad, dec = 10) {
  if (!isFinite(rad)) return '—';
  const u = 10 ** dec;
  let t = Math.round(Math.abs(rad) * RAD_CEN * u);
  if (t === 400 * u && Math.abs(rad) < PI2) t = 0; // la vuelta completa redondeada es 0 g
  const e = Math.floor(t / u), f = t - e * u;
  const neg = rad < 0 && t ? '−' : '';
  return `${neg}${e}${dec ? '.' + String(f).padStart(dec, '0') : ''} g`;
}

/** Segundos (sexagesimales o centesimales) de un ángulo pequeño, para errores de cierre. */
export function enSegundos(rad, unidad = 'sex', dec = 6) {
  if (!isFinite(rad)) return '—';
  const v = unidad === 'cen' ? rad * RAD_CEN * 10000 : rad * RAD_SEX * 3600;
  const s = v.toFixed(dec);
  return (/^-0\.?0*$/.test(s) ? s.slice(1) : s.replace('-', '−')) + (unidad === 'cen' ? ' cc' : '″');
}

/** Texto según la unidad elegida: 'sex', 'cen' o 'ambas'. prec: { sex: decimales de segundo, cen: decimales de gon }. */
export function formatear(rad, unidad = 'ambas', prec = { sex: 6, cen: 10 }) {
  if (!isFinite(rad)) return '—';
  if (unidad === 'sex') return aSexagesimal(rad, prec.sex);
  if (unidad === 'cen') return aCentesimal(rad, prec.cen);
  return aSexagesimal(rad, prec.sex) + ' · ' + aCentesimal(rad, prec.cen);
}

// ---------- lectura ----------

/**
 * Lee un ángulo escrito y lo devuelve en radianes (NaN si no se entiende):
 *  - «123 45 12.345678», «123°45′12.3″», «123º45'12,3"» → sexagesimal;
 *  - «137.1234g», «137,1234 gon» → centesimal;
 *  - un número solo se toma en la unidad `unidad` ('sex' en grados decimales o 'cen').
 */
export function leerAngulo(texto, unidad = 'sex') {
  let t = String(texto).trim().replace(/,/g, '.').replace(/−/g, '-');
  if (!t) return NaN;
  const cen = /\s*(g|gon|gr|grad)\s*$/i.exec(t);
  if (cen) { t = t.slice(0, cen.index); unidad = 'cen'; }
  let signo = 1;
  if (t.startsWith('-')) { signo = -1; t = t.slice(1).trim(); }
  const partes = t.split(/[\s°º˚'′’"″]+/).filter(Boolean);
  if (!partes.length || partes.length > 3 || !partes.every((p) => /^\d+(\.\d*)?$|^\.\d+$/.test(p))) return NaN;
  const n = partes.map(Number);
  if (partes.length > 1) {
    if (unidad === 'cen' && cen) return NaN;
    if (partes.slice(0, -1).some((p) => p.includes('.')) || n[1] >= 60 || (n[2] ?? 0) >= 60) return NaN;
    return signo * (n[0] + n[1] / 60 + (n[2] ?? 0) / 3600) / RAD_SEX;
  }
  return signo * n[0] / (unidad === 'cen' ? RAD_CEN : RAD_SEX);
}

/** Lee el formato de calculadora y de los instrumentos «DDD.MMSSsss» (123.4512345 = 123° 45′ 12,345″). */
export function deDDMMSS(texto) {
  const m = /^\s*(-)?(\d+)(?:\.(\d{0,2})(\d{0,2})(\d*))?\s*$/.exec(String(texto).replace(',', '.'));
  if (!m) return NaN;
  const mm = Number((m[3] || '').padEnd(2, '0')), ss = Number((m[4] || '').padEnd(2, '0') + (m[5] ? '.' + m[5] : ''));
  if (mm >= 60 || ss >= 60) return NaN;
  return (m[1] ? -1 : 1) * (Number(m[2]) + mm / 60 + ss / 3600) / RAD_SEX;
}
