// Trabajador (Web Worker): lee los archivos fuera del hilo de la página para que la interfaz no se congele.
import { leer } from '../lectores/index.js';
import { transferibles } from '../nucleo/modelo.js';
import { curvasDeNivel } from '../nucleo/curvas.js';

const recs = {}; // motores (DWG, GeoTIFF): llegan una sola vez desde la página

self.onmessage = async (e) => {
  const { id, tipo, nombre, bytes, opciones } = e.data;
  if (e.data.tarea === 'curvas') {
    try {
      const resultado = curvasDeNivel(e.data.sup, e.data.op);
      self.postMessage({ id, ok: true, resultado }, resultado.niveles.flatMap((n) => n.lineas.map((l) => l.xyz.buffer)));
    } catch (err) { self.postMessage({ id, ok: false, error: (err && err.message) || String(err) }); }
    return;
  }
  if (e.data.rec) recs[tipo] = e.data.rec;
  try {
    const archivo = await leer(tipo, nombre, bytes, opciones, recs[tipo]);
    self.postMessage({ id, ok: true, archivo }, transferibles(archivo));
  } catch (err) {
    self.postMessage({ id, ok: false, error: (err && err.message) || String(err) });
  }
};
