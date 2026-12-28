// Lectura de DWG con LibreDWG (WebAssembly, GPL-3.0; compilación propia de libredwg-web 0.9.11, ver fuente/vendor/libredwg-web).
// Un solo camino: LibreDWG convierte el DWG a DXF dentro del WASM y ese DXF lo lee nuestro lector de DXF.
// El WASM y su código de enlace viajan dentro del HTML como módulos inertes; quien llama los pasa en `rec`.
import { leerDxf } from './dxf.js';
import { avisosCivil, DatosCivil } from './civil.js';

const VERSIONES = { AC1009: 'R11/R12', AC1012: 'R13', AC1014: 'R14', AC1015: '2000', AC1018: '2004', AC1021: '2007', AC1024: '2010', AC1027: '2013', AC1032: '2018' };
let motor = null;

async function obtenerMotor(rec) {
  if (motor) return motor;
  if (!rec?.wasm || (!rec?.enlace && !rec?.crear)) throw new Error('Este HTML no incluye el lector de DWG.');
  motor = (async () => {
    // en Node (pruebas) se pasa directamente la función que crea el módulo
    if (rec.crear) return rec.crear({ wasmBinary: rec.wasm, print: () => {}, printErr: () => {} });
    const url = URL.createObjectURL(new Blob([rec.enlace], { type: 'text/javascript' }));
    try {
      const { default: crear } = await import(/* @vite-ignore */ url);
      // locateFile evita que el enlace intente resolver la ruta del .wasm (los bytes ya van en wasmBinary)
      return await crear({ wasmBinary: rec.wasm, locateFile: (f) => f, print: () => {}, printErr: () => {} });
    } finally { URL.revokeObjectURL(url); }
  })();
  motor.catch(() => { motor = null; });
  return motor;
}

/**
 * Clases del DWG: { clases: nombres en el orden del DWG (el código 91 de los proxy apunta a 500 + índice),
 * clasesPorHandle: Map(handle hexadecimal → nombre de clase) de las entidades de una clase propia (Civil 3D, MDT…) }.
 * LibreDWG escribe estas entidades en el DXF como ACAD_PROXY_ENTITY sin su clase (91 = 498), pero en el DWG
 * su tipo es 500 + el índice de su clase. Cuesta una lectura más del DWG (≈ 10 % del tiempo de abrirlo);
 * si falla, se sigue sin clases.
 * En la misma lectura se toman los datos propios de los objetos de Civil 3D: civil (lectores/civil.js).
 */
function clasesDeObjetos(M, ver) {
  const mapa = new Map();
  let dwg = null, clases, civil = null;
  try {
    const r = M.dwg_read_file('in.dwg');
    dwg = r?.data;
    if (!dwg) return { clasesPorHandle: mapa };
    const nc = M.dwg_get_num_classes(dwg);
    clases = Array.from({ length: nc }, (_, i) => M.dwg_get_class(dwg, i)?.dxfname || '');
    const n = M.dwg_get_num_objects(dwg), nombres = new Map();
    const bits = typeof M.dwg_object_get_unknown_bits === 'function'
      ? (o) => { const b = M.dwg_object_get_unknown_bits(o); return b?.data ? { u8: Uint8Array.from(b.data), numbits: b.numbits } : null; }
      : null; // WASM sin la función añadida para HTMLCAD: los COGO se reconstruyen desde su dibujo, y las superficies solo salen si está dibujada
    const datos = bits && new DatosCivil(ver);
    for (let i = 0; i < n; i++) {
      const o = M.dwg_get_object(dwg, i);
      if (!o) continue;
      const t = M.dwg_object_get_type(o);
      if (t < 500) continue;
      if (!nombres.has(t)) nombres.set(t, clases[t - 500] || '');
      const c = nombres.get(t);
      if (!c) continue;
      const handle = Number(M.dwg_obj_get_handle_value(o));
      if (M.dwg_object_get_supertype(o) === 0) mapa.set(handle.toString(16).toUpperCase(), c); // entidad
      datos?.anotar(c, handle, () => bits(o));
    }
    civil = datos?.leer() ?? null;
  } catch { return { clasesPorHandle: new Map(), fallo: true }; /* sin clases: los objetos se dibujan igual */ } finally {
    try { if (dwg) M.dwg_free(dwg); } catch { /* */ }
  }
  return { clasesPorHandle: mapa, clases, civil };
}

export const versionDwg = (u8) => String.fromCharCode(...u8.subarray(0, 6));
export const esDwg = (u8) => u8.length > 6 && /^AC10\d\d$/.test(versionDwg(u8));

/** Lee un DWG. rec = { wasm: Uint8Array, enlace: Uint8Array } (o, en Node, { wasm, crear }) */
export async function leerDwg(u8, nombre, rec) {
  const ver = versionDwg(u8);
  if (!/^AC10\d\d$/.test(ver)) throw new Error('No es un archivo DWG.');
  const M = await obtenerMotor(rec);
  let dxf, clasesPorHandle = new Map(), clases = [], sinClases = false, civil = null;
  try {
    M.FS.writeFile('in.dwg', u8);
    const err = M.dwg_write_dxf('in.dwg', 'out.dxf');
    if (!M.FS.analyzePath('out.dxf', false).exists) throw new Error('código ' + err);
    dxf = M.FS.readFile('out.dxf');
    M.FS.unlink('out.dxf'); // libera el DXF intermedio antes de la segunda lectura
    // clases de los objetos (puntos COGO, MDT…): después del DXF para que, si falla, el DWG se abra igual
    const c = clasesDeObjetos(M, ver);
    if (c.fallo) { motor = null; sinClases = true; } // el WASM puede haber quedado mal: la próxima vez se crea de nuevo
    clasesPorHandle = c.clasesPorHandle; clases = c.clases || []; civil = c.civil || null; // [] y no las del DXF, cuyo orden no es el del DWG
  } catch (e) {
    motor = null; // el WASM puede quedar en mal estado tras un fallo: la próxima vez se crea de nuevo
    throw new Error(`LibreDWG no pudo leer este DWG (${VERSIONES[ver] || ver}): ${e?.message || e}`);
  } finally {
    try { M.FS.unlink('in.dwg'); } catch { /* */ }
    try { M.FS.unlink('out.dxf'); } catch { /* */ }
  }
  const a = leerDxf(dxf, nombre, { clasesPorHandle, clases, cogo: civil?.cogo?.porHandle, superficies: civil?.superficies });
  if (civil) a.avisos.push(...avisosCivil(civil, a));
  if (sinClases) a.avisos.push('No se han podido leer las clases de los objetos: los puntos de Civil 3D o MDT se muestran solo con su dibujo.');
  a.formato = `DWG ${VERSIONES[ver] || ver}`;
  a.meta = { ...a.meta, version: ver, ...(civil?.cogo?.grupos?.length ? { grupos: civil.cogo.grupos } : {}) };
  return a;
}
