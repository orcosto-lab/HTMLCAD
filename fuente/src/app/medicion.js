// Medir: distancia, polilínea, área y ángulo sobre el dibujo (con enganche), en el sitio del panel de capas, y guardar cada
// medición como capa del archivo «Mediciones».
import * as A from '../nucleo/angulos.js';
import * as CRS from '../nucleo/crs.js';
import { Capa, nuevoArchivo } from '../nucleo/modelo.js';
import { fmt } from '../nucleo/texto.js';
import { $, avisar, esc, guardarPref, leerPref } from '../ui/comun.js';
import { Medida, MODOS, PUNTOS_ANGULO, UNIDADES } from '../visor/medir.js';
import { E, clave, estado } from './estado.js';
import { cotaMalla, visor } from './vista.js';
import { añadirArchivo, dibujarArchivo } from './archivos.js';
import { mostrarPanel, panelVisible, pintarPanel } from './panel.js';
import { cerrarFicha, refrescarTabla, toque } from './seleccion.js';

export let medida = null;
// la medición ocupa el sitio del panel de capas (se pliega igual); al salir, el panel y el estado vuelven a como estaban
const antes = { panel: true, estado: '' };
const CAPA_MEDICION = { dist: 'Linea', lin: 'Polilinea', area: 'Area', ang: 'Angulo' }; // sin tildes: nombres seguros en DXF y Civil 3D

export function abrirMedida() {
  antes.estado = $('#msg').textContent;
  cerrarFicha(); medida.activar(); antes.panel = panelVisible();
  $('#medida').hidden = false; $('#panel').classList.add('midiendo'); $('#panelTitulo').textContent = 'Medir'; mostrarPanel(true);
  $('#bMedir').classList.add('activo'); $('#lienzo').classList.add('midiendo'); pintarMedida();
}
export function cerrarMedida() {
  medida.desactivar(); $('#medida').hidden = true; $('#panel').classList.remove('midiendo'); $('#panelTitulo').textContent = 'Capas'; mostrarPanel(antes.panel);
  $('#bMedir').classList.remove('activo'); $('#lienzo').classList.remove('midiendo'); if ($('#msg').textContent.startsWith('Medir (')) estado(antes.estado || 'Listo.');
}
function pintarMedida() {
  if ($('#medida').hidden) return;
  // resumen en la barra de estado, para medir con el panel plegado
  const res = medida.filas().filter(([k]) => k).slice(0, 2).map(([k, v]) => `${k}: ${v}`).join(' · ');
  estado('Medir (' + MODOS[medida.modo] + ')' + (res ? ': ' + res : ''));
  for (const b of $('#medModos').children) b.classList.toggle('activo', b.dataset.modo === medida.modo);
  $('#medRes').innerHTML = '<table>' + medida.filas().map(([k, v]) => (k ? `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>` : `<tr><td colspan="2" class="nota">${esc(v)}</td></tr>`)).join('') + '</table>';
  $('#medTerminar').disabled = medida.terminada || medida.v.length < 2;
  $('#medDeshacer').disabled = !medida.v.length;
  $('#medGuardar').disabled = !(medida.terminada && medida.v.length >= (medida.modo === 'area' || medida.modo === 'ang' ? 3 : 2));
}

/** Archivo «Mediciones» con una capa por medición (su línea o área y un punto por vértice). */
function archivoDeMediciones(lista) {
  let n = 0; // los vértices se numeran seguidos en todo el archivo, para que no se repitan al importarlos
  const capas = lista.map((m) => {
    const c = new Capa(m.nombre, '#ff6a00');
    if (m.modo === 'area') c.poligono([[...m.xyz, ...m.xyz.slice(0, 3)]], m.attr); else c.linea(m.xyz, false, m.attr);
    for (let i = 0; i < m.xyz.length; i += 3) c.punto(m.xyz[i], m.xyz[i + 1], m.xyz[i + 2], { punto: String(++n), codigo: m.nombre, vertice: m.modo === 'ang' ? PUNTOS_ANGULO[i / 3] : String(i / 3 + 1) });
    return c.cerrar();
  });
  return nuevoArchivo('Mediciones', 'Mediciones', E.vista, capas);
}
function guardarMedicion() {
  const v = medida.absolutos(false), r = medida.resultado(), t = MODOS[medida.modo];
  const xyz = v.flat();
  let ent = E.archivos.find((x) => x.mediciones);
  if (ent && !CRS.iguales(ent.a.crs, E.vista)) ent = null;
  // cada medición va en su capa (Linea01, Polilinea01, Area01…), con su línea y un punto por vértice
  const cuenta = (ent?.mediciones || []).filter((m) => m.modo === medida.modo).length + 1;
  const nombre = CAPA_MEDICION[medida.modo] + String(cuenta).padStart(2, '0');
  const registro = { modo: medida.modo, nombre, xyz, attr: { tipo: t } };
  // los ángulos se guardan con todos sus decimales (0,000001″ y 0,0000000001 g)
  if (medida.modo === 'ang') Object.assign(registro.attr, { angulo: A.aSexagesimal(r.angulo), angulo_g: A.aCentesimal(r.angulo), angulo_derechas: A.aSexagesimal(r.hz), acimut_atras: A.aSexagesimal(r.acimutAtras), acimut_adelante: A.aSexagesimal(r.acimutAdelante) });
  else if (medida.modo === 'area') Object.assign(registro.attr, { area: fmt(r.area, 3), perimetro: fmt(r.perimetro, 3) });
  else if (medida.modo === 'lin' && v.length > 2) Object.assign(registro.attr, { longitud: fmt(r.longitud, 3) });
  else Object.assign(registro.attr, { distancia: fmt(r.horizontal ?? r.longitud, 3), desnivel: fmt(r.desnivel, 3) });
  if (r.conElipsoide && medida.modo !== 'ang') Object.assign(registro.attr, medida.modo === 'area' ? { area_elipsoide: fmt(r.areaElipsoide, 3) } : { distancia_elipsoide: fmt(r.elipsoide ?? r.longitudElipsoide, 3) });
  if (!ent) { ent = añadirArchivo(archivoDeMediciones([registro])); ent.mediciones = [registro]; }
  else {
    ent.mediciones.push(registro);
    const vis = new Map(ent.a.capas.map((c) => [c.nombre, c.visible]));
    ent.a.capas.forEach((_, i) => visor.quitarCapa(clave(ent.id, i)));
    ent.a = archivoDeMediciones(ent.mediciones); ent.a.capas.forEach((c) => { c.visible = vis.get(c.nombre) ?? true; });
    dibujarArchivo(ent); refrescarTabla(ent); pintarPanel();
  }
  medida.nueva();
  avisar(`Medición guardada en la capa «${nombre}» del archivo «Mediciones», con sus ${xyz.length / 3} vértices como puntos. Se puede exportar como cualquier otra capa.`, '', 5000);
}

export function iniciarMedicion() {
  let unidad = leerPref('unidadAngulos', 'ambas');
  if (!UNIDADES[unidad]) unidad = 'ambas';
  medida = new Medida(visor, { crs: () => E.vista, cambio: () => pintarMedida(), tol: () => (toque.matches ? 20 : 10), unidad: () => unidad,
    // sobre un MDT, la cota de la malla completa (el dibujo puede estar aligerado)
    cota: (h) => { const z = cotaMalla(h.clave, h.rel); return isFinite(z) ? z - visor.origen[2] : null; } });
  $('#medModos').innerHTML = Object.entries(MODOS).map(([k, t]) => `<button data-modo="${k}">${t}</button>`).join('');
  $('#medModos').onclick = (e) => { const m = e.target.dataset.modo; if (m) { medida.ponerModo(m); pintarMedida(); } };
  $('#medUnid').innerHTML = Object.entries(UNIDADES).map(([k, t]) => `<option value="${k}">${t}</option>`).join('');
  $('#medUnid').value = unidad;
  $('#medUnid').onchange = (e) => { unidad = e.target.value; guardarPref('unidadAngulos', unidad); pintarMedida(); medida.visor.pintar(); };
  $('#medEng').onchange = (e) => { medida.enganche = e.target.checked; };
  $('#medNueva').onclick = () => medida.nueva();
  $('#medTerminar').onclick = () => medida.terminar();
  $('#medDeshacer').onclick = () => medida.retroceder();
  $('#medCerrar').onclick = cerrarMedida;
  $('#medGuardar').onclick = guardarMedicion;
}
