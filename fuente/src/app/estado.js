// Estado de la aplicación: los archivos abiertos, el sistema de la vista y lo elegido. Lo comparten todos los módulos de app/.
import { $ } from '../ui/comun.js';

export const VERSION = typeof __VERSION__ !== 'undefined' ? __VERSION__ : 'dev'; // lo fija la compilación

export const E = {
  archivos: [],          // { id, a: archivo del modelo, doc?, fuente?, dibujo?, cambios?, campo?, mediciones?, plegado? }
  sig: 1,                // id del próximo archivo
  vista: { fam: 'local' },
  vistaAuto: true,
  sel: null,             // clave de la capa elegida ("id:índice")
  tablaArch: null,       // id del archivo cuya tabla completa se muestra (en vez de una capa)
  etiquetas: false,
  notas: [],             // anotaciones de campo guardadas (las lee app/notas.js)
};

/** Clave de una capa en el visor: "id del archivo:índice de la capa". */
export const clave = (id, i) => id + ':' + i;
/** { ent, capa, i } de una clave, o null si el archivo ya no está. */
export const deClave = (k) => {
  const [id, i] = k.split(':').map(Number);
  const ent = E.archivos.find((x) => x.id === id);
  return ent ? { ent, capa: ent.a.capas[i], i } : null;
};

/** true si el archivo tiene cambios (en su hoja de puntos, en el dibujo o hechos con «Editar») que no se han guardado ni exportado. */
export const sinGuardar = (ent) => !!(ent.doc?.sucio || ent.dibujo?.sucio || (ent.cambios && ent.cambios.v !== ent.cambios.guardada));

/** Texto de la barra de estado. */
export const estado = (t) => { $('#msg').textContent = t; };
