// Trabajador (Web Worker): lee los archivos fuera del hilo de la página para que la interfaz no se congele.
import { leer } from '../lectores/index.js';
import { transferibles } from '../nucleo/modelo.js';
import { curvasDeNivel } from '../nucleo/curvas.js';
import { escribirDwg } from '../escritores/dwg.js';

const recs = {}; // motores (DWG, GeoTIFF): llegan una sola vez desde la página

// mensaje → [resultado, lo que se transfiere]
const TAREAS = {
  leer: async ({ tipo, nombre, bytes, opciones, rec }) => {
    if (rec) recs[tipo] = rec;
    const r = await leer(tipo, nombre, bytes, opciones, recs[tipo]);
    return [r, transferibles(r)];
  },
  curvas: ({ sup, op }) => { const r = curvasDeNivel(sup, op); return [r, r.niveles.flatMap((n) => n.lineas.map((l) => l.xyz.buffer))]; },
  dwg: async ({ wasm, datos }) => { const r = await escribirDwg(wasm, datos); return [r, [r.buffer]]; },
};

self.onmessage = async (e) => {
  const { id, tarea } = e.data;
  try {
    const [resultado, transferir] = await TAREAS[tarea](e.data);
    self.postMessage({ id, ok: true, resultado }, transferir);
  } catch (err) {
    self.postMessage({ id, ok: false, error: (err && err.message) || String(err) });
  }
};
