// Lectura en segundo plano. El código del trabajador va incrustado como texto en el propio HTML
// (lo inserta la compilación); si el navegador no deja crear el trabajador, se lee en la página.
import codigo from 'trabajador:codigo';
import { leer } from '../lectores/index.js';
import { curvasDeNivel } from '../nucleo/curvas.js';
import { cargarModulo } from '../modulos.js';
import { escribirDwg } from '../escritores/dwg.js';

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
      if (e.data.ok) p.ok(e.data.resultado); else p.ko(new Error(e.data.error));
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
  const mensaje = { tarea: 'leer', tipo, nombre: file.name, bytes, opciones };
  if (rec && obtener() && !recEnviado.has(tipo)) { mensaje.rec = rec; recEnviado.add(tipo); } // se copia (no se transfiere): la página lo conserva por si el trabajador falla
  // si el trabajador falla, sus bytes ya no están aquí: se vuelve a leer el archivo
  return enTrabajador(mensaje, async () => leer(tipo, file.name, bytes.byteLength ? bytes : await file.arrayBuffer(), opciones, rec), [bytes]);
}

export const enSegundoPlano = () => !!obtener();

/** Hace una tarea en el trabajador; sin él o si falla, en la página con enPagina. El mensaje se copia, salvo lo que diga transferir. */
function enTrabajador(mensaje, enPagina, transferir = []) {
  const t = obtener(), local = async () => enPagina();
  if (!t) return local();
  return new Promise((ok, ko) => {
    const id = siguiente++;
    pendientes.set(id, { ok, ko, reintentar: () => local().then(ok, ko) });
    t.postMessage({ id, ...mensaje }, transferir);
  });
}

/** Curvas de nivel (la página no se congela con un MDT grande). */
export const calcularCurvas = (sup, op) => enTrabajador({ tarea: 'curvas', sup, op }, () => curvasDeNivel(sup, op));

/** DWG a partir de los datos de prepararDwg. */
export async function guardarDwg(datos) {
  const wasm = await cargarModulo('escritor-dwg');
  return enTrabajador({ tarea: 'dwg', wasm, datos }, () => escribirDwg(wasm, datos));
}
