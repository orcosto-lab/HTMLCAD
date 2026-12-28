// Lector XML mínimo (sin validar), igual en el navegador y en Node, para LandXML, KML y GPX.
// Devuelve un árbol de nodos { n: nombre local (sin prefijo), a: {atributos}, c: [hijos], t: texto }.
// Ignora comentarios, instrucciones de proceso y DOCTYPE; entiende CDATA y las entidades habituales.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const desescapar = (s) => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return isFinite(c) ? String.fromCodePoint(c) : m; }
  return ENT[e] ?? m;
});
const local = (n) => { const i = n.indexOf(':'); return i < 0 ? n : n.slice(i + 1); };

export function parsearXml(s) {
  const raiz = { n: '#raiz', a: {}, c: [], t: '' };
  const pila = [raiz];
  let i = 0;
  const L = s.length;
  const reAttr = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  while (i < L) {
    const lt = s.indexOf('<', i);
    const cima = pila[pila.length - 1];
    if (lt < 0) { cima.t += desescapar(s.slice(i)); break; }
    if (lt > i) cima.t += desescapar(s.slice(i, lt));
    if (s.startsWith('<!--', lt)) { const f = s.indexOf('-->', lt + 4); i = f < 0 ? L : f + 3; continue; }
    if (s.startsWith('<![CDATA[', lt)) { const f = s.indexOf(']]>', lt + 9); cima.t += s.slice(lt + 9, f < 0 ? L : f); i = f < 0 ? L : f + 3; continue; }
    if (s[lt + 1] === '?' || s[lt + 1] === '!') {
      // DOCTYPE con subconjunto interno: saltar hasta el cierre correspondiente
      const cor = s.indexOf('[', lt);
      let f = s.indexOf('>', lt);
      if (s[lt + 1] === '!' && cor >= 0 && cor < f) f = s.indexOf(']>', cor) + 1;
      i = f < 0 ? L : f + 1; continue;
    }
    const gt = s.indexOf('>', lt);
    if (gt < 0) break;
    if (s[lt + 1] === '/') {
      const nombre = local(s.slice(lt + 2, gt).trim());
      // cerrar hasta el nodo con ese nombre (tolera XML mal anidado)
      for (let k = pila.length - 1; k > 0; k--) if (pila[k].n === nombre) { pila.length = k; break; }
      i = gt + 1; continue;
    }
    // etiqueta de apertura: puede haber '>' dentro de un atributo entre comillas
    let fin = gt;
    { let q = null; for (let k = lt + 1; k < L; k++) { const ch = s[k]; if (q) { if (ch === q) q = null; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '>') { fin = k; break; } } }
    let cuerpo = s.slice(lt + 1, fin);
    const auto = cuerpo.endsWith('/');
    if (auto) cuerpo = cuerpo.slice(0, -1);
    const sp = cuerpo.search(/\s/);
    const nodo = { n: local(sp < 0 ? cuerpo : cuerpo.slice(0, sp)), a: {}, c: [], t: '' };
    if (sp >= 0) { reAttr.lastIndex = 0; let m; const resto = cuerpo.slice(sp); while ((m = reAttr.exec(resto))) nodo.a[local(m[1])] = desescapar(m[3] ?? m[4]); }
    cima.c.push(nodo);
    if (!auto) pila.push(nodo);
    i = fin + 1;
  }
  return raiz;
}

/** Primer hijo con ese nombre. */
export const hijo = (n, nombre) => n && n.c.find((x) => x.n === nombre);
/** Hijos con ese nombre. */
export const hijos = (n, nombre) => (n ? n.c.filter((x) => x.n === nombre) : []);
/** Todos los descendientes con ese nombre (en orden de documento). */
export function buscar(n, nombre, out = []) {
  for (const x of n.c) { if (x.n === nombre) out.push(x); buscar(x, nombre, out); }
  return out;
}
/** Texto de un hijo, recortado. */
export const textoDe = (n, nombre) => { const h = hijo(n, nombre); return h ? h.t.trim() : ''; };
