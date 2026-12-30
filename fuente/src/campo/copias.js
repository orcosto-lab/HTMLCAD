// Copia automática del dibujo en el navegador (localStorage), para recuperarlo si la página se cierra sin exportarlo.
// Cada dibujo abierto tiene la suya, con un id propio: dos pestañas no se pisan. Mientras está abierto, la pestaña retiene
// un bloqueo con ese id (Web Locks) y las demás no lo ofrecen para recuperar.
const PRE = 'htmlcad.dibujo.';
const bloqueo = (id) => PRE + id;

export const idNuevo = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** Guarda los datos de un dibujo; false si el navegador no deja (sin almacenamiento o sin sitio). */
export function guardarCopia(id, datos) {
  try { localStorage.setItem(PRE + id, JSON.stringify({ ...datos, fecha: Date.now() })); return true; } catch (e) { console.warn('copia del dibujo:', e); return false; }
}
export function borrarCopia(id) { try { localStorage.removeItem(PRE + id); } catch { /* sin almacenamiento */ } }

/** Marca el dibujo como abierto en esta pestaña; devuelve la función que lo suelta. */
export function retener(id) {
  let soltar = () => {};
  const hasta = new Promise((ok) => { soltar = ok; });
  try { navigator.locks?.request(bloqueo(id), () => hasta).catch(() => {}); } catch { /* sin bloqueos: no se sabrá si está abierto */ }
  return soltar;
}
async function abiertos() {
  try { return new Set((await navigator.locks.query()).held.map((l) => l.name)); } catch { return new Set(); }
}
/** Copias de dibujos que no están abiertos en ninguna pestaña, la más reciente primero: [{ id, datos }]. */
export async function copias() {
  const l = [], usados = await abiertos();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k.startsWith(PRE) || usados.has(k)) continue;
      try { l.push({ id: k.slice(PRE.length), datos: JSON.parse(localStorage.getItem(k)) }); } catch { /* copia ilegible */ }
    }
  } catch { /* sin almacenamiento */ }
  return l.sort((a, b) => (b.datos?.fecha || 0) - (a.datos?.fecha || 0));
}
