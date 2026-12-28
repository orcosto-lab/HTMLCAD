// Lectura en segundo plano. El código del trabajador va incrustado como texto en el propio HTML
// (lo inserta la compilación); si el navegador no deja crear el trabajador, se lee en la página.
import codigo from 'trabajador:codigo';
import { leer } from '../lectores/index.js';
import { curvasDeNivel } from '../nucleo/curvas.js';
import { cargarModulo } from '../modulos.js';

let trabajador = null, fallo = false, siguiente = 1;
const recEnviado = new Set(); // motores ya enviados al trabajador

/** Motores que necesitan algunos formatos, descomprimidos la primera vez que se piden: DWG (WASM y enlace) y GeoTIFF. */
const RECURSOS = {
  dwg: () => Promise.all([cargarModulo('libredwg-wasm'), cargarModulo('libredwg-js')]).then(([wasm, enlace]) => ({ wasm, enlace })),
  tiff: () => cargarModulo('geotiff-js').then((js) => ({ codigo: js })),
};
const pendientes = new Map();

function obtener() {
  if (trabajador || fallo) return trabajador;
  try {
    const url = URL.createObjectURL(new Blob([codigo], { type: 'text/javascript' }));
    trabajador = new Worker(url);
    trabajador.onmessage = (e) => {
      const p = pendientes.get(e.data.id);
      if (!p) return;
      pendientes.delete(e.data.id);
      if (e.data.ok) p.ok(e.data.archivo ?? e.data.resultado); else p.ko(new Error(e.data.error));
    };
    trabajador.onerror = (e) => {
      // fallo del propio trabajador: rechazar lo pendiente y leer en la página a partir de ahora
      e.preventDefault?.();
      fallo = true; trabajador = null; recEnviado.clear();
      for (const p of pendientes.values()) p.reintentar();
      pendientes.clear();
    };
  } catch { fallo = true; trabajador = null; }
  return trabajador;
}

/** Lee un archivo (File o Blob). Sus bytes se transfieren al trabajador. */
export async function leerArchivo(tipo, file, opciones) {
  const bytes = await file.arrayBuffer();
  const rec = RECURSOS[tipo] ? await RECURSOS[tipo]() : null;
  const t = obtener();
  if (!t) return leer(tipo, file.name, bytes, opciones, rec);
  return new Promise((ok, ko) => {
    const id = siguiente++;
    // si el trabajador falla, se vuelve a leer el archivo y se procesa en la página
    pendientes.set(id, { ok, ko, reintentar: () => file.arrayBuffer().then((b) => leer(tipo, file.name, b, opciones, rec)).then(ok, ko) });
    const msg = { id, tipo, nombre: file.name, bytes, opciones };
    if (rec && !recEnviado.has(tipo)) { msg.rec = rec; recEnviado.add(tipo); } // se copia (no se transfiere): la página lo conserva por si el trabajador falla
    t.postMessage(msg, [bytes]);
  });
}

export const enSegundoPlano = () => !!obtener();

/** Curvas de nivel en el trabajador (la página no se congela con un MDT grande); sin trabajador, en la página. */
export function calcularCurvas(sup, op) {
  const t = obtener();
  if (!t) return Promise.resolve().then(() => curvasDeNivel(sup, op));
  return new Promise((ok, ko) => {
    const id = siguiente++;
    pendientes.set(id, { ok, ko, reintentar: () => Promise.resolve().then(() => curvasDeNivel(sup, op)).then(ok, ko) });
    t.postMessage({ id, tarea: 'curvas', sup, op }); // la superficie se copia: la página la sigue usando
  });
}
