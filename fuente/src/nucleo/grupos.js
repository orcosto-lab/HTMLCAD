// Grupos de puntos de Civil 3D: cómo se anotan en cada punto y los patrones de sus reglas.

/** Los grupos de un punto en un solo texto, para su atributo `grupo`. Un nombre con comas va entre «»: así se puede deshacer. */
export const textoDeGrupos = (nombres) => nombres.map((n) => (/[,«»]/.test(n) ? `«${n}»` : n)).join(', ');

/** Los grupos de un punto a partir de su atributo `grupo`. */
export const gruposDeTexto = (texto) => [...String(texto ?? '').matchAll(/\s*(?:«(.*?)»(?=, |$)|([^,]+))/gs)].map((m) => (m[1] ?? m[2]).trim()).filter(Boolean);

// Patrones: * cualquier texto, ? una letra, sin distinguir mayúsculas.

// signos con significado propio en una regla de Civil 3D: no se pueden escribir tal cual
const SIGNOS = /[#@.~[\]`,*?'"]/g;

/** Texto como patrón: los signos con significado propio pasan a «cualquier letra». */
export const conComodines = (s) => s.replace(SIGNOS, '?');

/** ¿El texto, como patrón, solo se cumple a sí mismo? */
export const esLiteral = (s) => s.search(SIGNOS) < 0;

/** ¿El patrón solo usa los comodines * y ? */
export const patronSencillo = (s) => s !== '' && !(s.match(SIGNOS) || []).some((c) => c !== '*' && c !== '?');

/** ¿El texto cumple entero el patrón? Letra a letra y volviendo solo al último *: con una expresión regular, un patrón raro no acabaría nunca. */
function cumple(p, t) {
  let i = 0, j = 0, estrella = -1, desde = 0;
  while (j < t.length) {
    if (i < p.length && p[i] === '*') { estrella = i++; desde = j; }
    else if (i < p.length && (p[i] === '?' || p[i] === t[j])) { i++; j++; }
    else if (estrella >= 0) { i = estrella + 1; j = ++desde; }
    else return false;
  }
  while (p[i] === '*') i++;
  return i === p.length;
}

/** ¿El texto cumple entero alguno de los patrones? */
export const cumpleAlguno = (patrones, texto) => { const t = [...texto.toLowerCase()]; return patrones.some((p) => cumple([...p.toLowerCase()], t)); };
