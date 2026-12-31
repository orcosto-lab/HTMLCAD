// Modo «Editar», en el sitio del panel de capas. Aquí está el panel y lo de crear: puntos, líneas, polilíneas 3D y
// perpendiculares con el ratón, con el dedo o escribiendo coordenadas. Lo creado va al archivo «Dibujo», que se guarda solo en
// el navegador. Lo de modificar está en modificar.js; deshacer y rehacer, en cambios.js.
import { borrarCopia, copias, guardarCopia, idNuevo, retener } from '../campo/copias.js';
import { arcoPor3, circulo, verticesArco } from '../nucleo/arcos.js';
import * as CRS from '../nucleo/crs.js';
import * as D from '../nucleo/dibujo.js';
import { codigoDe } from '../nucleo/modelo.js';
import { fmt } from '../nucleo/texto.js';
import { $, avisar, dialogo, esc, miles } from '../ui/comun.js';
import { MODOS, MODOS_DIBUJAR, Trazo } from '../visor/trazo.js';
import { MODOS_MODIFICAR, textoTramo } from '../visor/modificar.js';
import { E, clave, deClave, estado } from './estado.js';
import { cotaCorregida, deVista, visor, xyzEnVista } from './vista.js';
import { añadirArchivo, cambiarContenido, reconstruir } from './archivos.js';
import { liberarPanel, ocuparPanel, pintarPanel } from './panel.js';
import { cerrarFicha, toque } from './seleccion.js';
import { cerrarMedida, medida } from './medicion.js';
import * as cambios from './cambios.js';
import { aplicarEscrito, eventosModificar, numeroPrestado, pintarModificar, quitarElegido } from './modificar.js';

export let trazo = null;
const LEJOS = 200000; // m al origen del visor: más allá, float32 pierde precisión y se recoloca todo
let desde = 0;        // mayor número de los puntos de los archivos abiertos (ver contarPuntos)
let vista = null;     // sistema de la vista en que están los vértices a medias

const entDibujo = () => E.archivos.find((x) => x.dibujo);

// ---------- copia automática ----------
const copia = { id: null, soltar: null, t: 0, avisado: false };
function guardarYa() {
  clearTimeout(copia.t); copia.t = 0;
  const d = entDibujo()?.dibujo; if (!d || !copia.id) return;
  if (!d.sucio) { borrarCopia(copia.id); return; }
  if (!guardarCopia(copia.id, D.datosDeDibujo(d)) && !copia.avisado) {
    copia.avisado = true;
    avisar('Este navegador no deja guardar la copia automática del dibujo: expórtalo antes de cerrar.', 'error', 9000);
  }
}
const programarCopia = () => { clearTimeout(copia.t); copia.t = setTimeout(guardarYa, 300); };

/** Muestra un dibujo como archivo y empieza su copia automática. */
function abrirDibujo(d) {
  const ent = añadirArchivo(D.archivoDeDibujo(d), false);
  ent.dibujo = d;
  copia.id = idNuevo(); copia.soltar = retener(copia.id);
  guardarYa(); pintarPanel();
  return ent;
}
/** Al cerrar el archivo del dibujo: ya no hace falta su copia. */
export function dibujoCerrado() {
  clearTimeout(copia.t); copia.t = 0;
  if (copia.id) borrarCopia(copia.id);
  copia.soltar?.(); copia.id = copia.soltar = null;
  if (trazo.activo) { trazo.limpiar(); ponerNumero(); pintarDibujo(); }
}
export function cambiarSistemaDibujo(d, crs) { d.crs = crs; programarCopia(); }
/** Tras exportarlo entero, el dibujo ya no tiene cambios sin guardar. */
export function dibujoExportado(d) { d.sucio = false; guardarYa(); }
/** Si quedó un dibujo sin exportar al cerrar la página, ofrece recuperarlo. */
async function ofrecerCopia() {
  if (entDibujo()) return;
  const [c] = await copias(); if (!c || entDibujo() || document.querySelector('dialog[open]')) return;
  const d = D.leerDibujo(c.datos);
  if (!d) { borrarCopia(c.id); return; }
  const n = d.elementos.filter((e) => e.t === 'p').length, l = d.elementos.length - n;
  const w = dialogo(`<h2>Dibujo sin exportar</h2><p>Hay un dibujo del ${esc(new Date(c.datos.fecha).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }))} que no se exportó: ${miles(n)} punto${n === 1 ? '' : 's'} y ${miles(l)} línea${l === 1 ? '' : 's'}.</p>
    <div class="botones"><button id="dcTirar" class="peligro izq">Descartarlo</button><button data-cerrar>Ahora no</button><button class="principal" id="dcAbrir">Recuperar</button></div>`);
  w.querySelector('#dcTirar').onclick = () => { borrarCopia(c.id); w.close(); };
  w.querySelector('#dcAbrir').onclick = () => {
    w.close();
    borrarCopia(c.id); abrirDibujo(d); // la sustituye la copia del dibujo recuperado
    if (trazo.activo) ponerNumero();
    visor.ajustar();
  };
}

// ---------- cambios ----------
/** Vuelve a crear las capas del dibujo y pone al día el panel y la copia. */
export function redibujar(ent) {
  cambiarContenido(ent, D.archivoDeDibujo(ent.dibujo));
  cerrarFicha();
  trazo.resaltarSel();
  ponerNumero(); pintarDibujo(); visor.pintar(); programarCopia();
}
const estaLejos = (p) => Math.max(Math.abs(p[0] - visor.origen[0]), Math.abs(p[1] - visor.origen[1])) > LEJOS;
/** Si algo se ha llevado muy lejos (a un punto de la vista), recoloca el origen del visor. */
export function recolocar(p) { if (estaLejos(p)) reconstruir(false); }
/** Hace visible la capa de un código del dibujo o de un texto de puntos: lo que se acaba de poner en ella se tiene que ver. */
export function enseñarCapa(ent, cod) {
  if (!ent.dibujo && !ent.doc) return; // en los demás, el código no decide la capa
  const i = ent.a.capas.findIndex((q) => q.nombre === (cod || (ent.dibujo ? D.SIN_CODIGO : '(sin código)')));
  if (i < 0 || ent.a.capas[i].visible) return;
  ent.a.capas[i].visible = true; visor.visible(clave(ent.id, i), true); pintarPanel();
}
/** Añade un elemento, con sus coordenadas en el sistema de la vista. p: uno de sus puntos, para comprobar dónde cae. */
function crear(e, p) {
  const ent = entDibujo(), lejos = estaLejos(p);
  if (!ent) abrirDibujo(D.crearDibujo(E.vista));
  const x = ent || entDibujo(), nueva = !x.a.capas.length;
  cambios.cambiarDibujo(x, [...x.dibujo.elementos, e]);
  enseñarCapa(x, e.c);
  if (lejos || (nueva && E.archivos.length === 1)) reconstruir(false);
}
/** Pasa un punto de la vista al sistema del dibujo. */
const aDibujo = (p) => { const ent = entDibujo(); return ent ? deVista(ent)(p) : p; };
const codigo = () => $('#dibCod').value.trim();

function crearPunto(p) {
  const d = entDibujo()?.dibujo, n = $('#dibNum').value.trim(), [x, y, z] = aDibujo(p);
  if (n && d?.elementos.some((e) => e.t === 'p' && e.n === n)) { avisar(`El dibujo ya tiene un punto ${n}: pon otro número.`, 'error'); $('#dibNum').select(); return false; }
  crear({ t: 'p', n, x, y, z, c: codigo() }, p);
  return true;
}
function crearLinea(v, cerrada) {
  crear({ t: 'l', xyz: v.flatMap(aDibujo), cerrada, c: codigo() }, v[0]);
  const sin = v.filter((p) => !isFinite(p[2])).length;
  if (sin && sin < v.length) avisar(`La línea tiene ${sin} vértice${sin > 1 ? 's' : ''} sin cota, que al exportarla irá${sin > 1 ? 'n' : ''} a cota 0. Para evitarlo, deshaz y escribe la «Cota» antes de marcar.`, 'error', 9000);
}

/** Crea un arco o un círculo, ya en el sistema del dibujo. p: su primer punto en la vista. */
function crearCurva(arco, z, cerrada, p) { crear({ t: 'l', xyz: verticesArco(arco, z, cerrada), cerrada, c: codigo(), arco }, p); }
/** Son horizontales: van a la cota del primer punto que la tenga. */
function crearArco(ps) {
  const arco = arcoPor3(...ps.map(aDibujo));
  if (!arco) { avisar('Esos tres puntos están en línea recta: marca el final en otro sitio.', 'error', 6000); return false; }
  const zs = ps.map((p) => p[2]).filter(isFinite), z = zs[0] ?? NaN;
  crearCurva(arco, z, false, ps[0]);
  if (zs.some((v) => Math.abs(v - z) > 0.0005)) avisar(`Los puntos del arco tienen cotas distintas: el arco es horizontal y queda a la del primero, ${fmt(z, 3)}.`, '', 7000);
  return true;
}
function crearCirculo(c, r) {
  const q = aDibujo(c), b = aDibujo([c[0] + r, c[1], c[2]]), d = Math.hypot(b[0] - q[0], b[1] - q[1]);
  crearCurva(circulo(q[0], q[1], Math.abs(d - r) < 1e-6 ? r : d), c[2], true, c); // en otro sistema, el radio que le corresponde
}

/** Línea o contorno de polígono bajo el píxel, en coordenadas de la vista, con el sitio (x, y) señalado. */
export function lineaEn(px, py) {
  const h = visor.identificar(px, py, toque.matches ? 20 : 8, { tipos: ['linea', 'poligono'] }); if (!h) return null;
  const r = deClave(h.clave), ref = { ent: r.ent, ci: r.i, tipo: h.tipo, i: h.indice }, x = h.rel[0] + visor.origen[0], y = h.rel[1] + visor.origen[1];
  if (h.tipo === 'linea') { const l = r.capa.lineas[h.indice]; return { ref, xyz: xyzEnVista(r.ent, l.xyz), cerrada: l.cerrada, x, y }; }
  // de un polígono, el anillo más cercano al sitio señalado
  let mejor = null, dmin = Infinity;
  for (const a of r.capa.poligonos[h.indice].anillos) {
    const xyz = xyzEnVista(r.ent, a), p = D.pieEnLinea(xyz, true, x, y), d = p ? Math.hypot(p.x - x, p.y - y) : Infinity;
    if (d < dmin) { dmin = d; mejor = xyz; }
  }
  return mejor && { ref, xyz: mejor, cerrada: true, x, y };
}

// ---------- deshacer y teclado ----------
/** Quita el último vértice marcado o, si no hay nada a medias, deshace el último cambio. */
function deshacer() {
  if ((trazo.pie || !trazo.modificando) && trazo.retroceder()) return;
  if (trazo.modificando) trazo.mod.volver(null);
  cambios.deshacer(); trazo.refrescar();
}
function rehacer() { if (trazo.v.length) return; if (trazo.modificando) trazo.mod.volver(null); cambios.rehacer(); trazo.refrescar(); }

/** Teclas con el panel Editar abierto; true si la tecla era suya. enCampo: se está escribiendo en un cuadro. */
export function teclaDibujo(e, enCampo) {
  const k = e.key.toLowerCase();
  // Esc, paso a paso: lo que está a medias, la herramienta, lo seleccionado y el panel
  if (e.key === 'Escape') {
    if (trazo.modificando) { if (!trazo.retroceder()) cerrarDibujar(); }
    else if (trazo.pie) trazo.retroceder(); else if (trazo.enCurso) trazo.limpiar(); else trazo.ponerModo('sel');
    return true;
  }
  if (enCampo) return false;
  if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { if (k === 'y' || e.shiftKey) rehacer(); else deshacer(); return true; }
  // en un botón, Intro lo pulsa (salvo en los de modo, que conservan el foco)
  if (e.key === 'Enter' && trazo.v.length && (!e.target.closest?.('button') || e.target.closest('#dibModos'))) { trazo.terminar(); return true; }
  if (e.key === 'Delete' && trazo.modificando) { quitarElegido(); return true; }
  if (e.key === 'Backspace') { trazo.retroceder(); return true; }
  return false;
}

// ---------- panel ----------
/** Número de un cuadro del panel: NaN si está vacío; si no es un número, avisa y devuelve null. */
export function leerCuadro(id, nombre) {
  const v = D.leerNumero($(id).value);
  if (v === null) { avisar(`${nombre} no es un número válido: escribe solo cifras, con coma o punto decimal.`, 'error'); $(id).select(); }
  return v;
}
const escrito = (id) => D.leerNumero($(id).value) ?? NaN;
/** Cota de la superficie visible en un punto de la vista, o NaN. */
function cotaSuperficie(x, y) {
  const o = visor.origen, h = visor.superficieEn(x - o[0], y - o[1]);
  return h ? (cotaCorregida(h) ?? h.rel[2]) + o[2] : NaN;
}

/** Botón «Añadir» o Intro en un cuadro: marca las coordenadas escritas o usa la distancia o la longitud. */
function añadirEscrito() {
  if (trazo.modo === 'perp') {
    const v = leerCuadro('#dibDist', trazo.pie ? 'La longitud' : 'La distancia'); if (v === null) return;
    if (!isFinite(v)) { avisar(trazo.pie ? 'Escribe la longitud de la perpendicular.' : 'Escribe la distancia al extremo.'); return; }
    if (trazo.pie) { if (leerCuadro('#dibZ', 'La cota') !== null) trazo.crearPerpendicular(Math.abs(v)); }
    else if (!trazo.arrancarA(v)) avisar(`Esa distancia se sale de la línea, que mide ${fmt(trazo.largoBase, 3)} m en planta.`, 'error');
    pintarDibujo();
    return;
  }
  if (trazo.modificando) { if (vistaValida()) aplicarEscrito(); return; }
  if (trazo.modo === 'circ' && trazo.v.length) {
    const r = leerCuadro('#dibDist', 'El radio'); if (r === null) return;
    if (isFinite(r)) trazo.crearCirculo(Math.abs(r)); else avisar('Escribe el radio del círculo.');
    return;
  }
  const x = leerCuadro('#dibE', 'La E'); if (x === null) return;
  const y = leerCuadro('#dibN', 'La N'); if (y === null) return;
  const z = leerCuadro('#dibZ', 'La cota'); if (z === null) return;
  if (!isFinite(x) || !isFinite(y)) { avisar('Escribe la E y la N (la cota puede quedar vacía).'); return; }
  if (!vistaValida()) return;
  if (trazo.marcar(trazo.conCota([x, y, isFinite(z) ? z : cotaSuperficie(x, y)])) === false) return;
  $('#dibE').value = $('#dibN').value = '';
  const o = visor.origen, rel = [x - o[0], y - o[1], isFinite(z) ? z - o[2] : 0], [px, py] = visor.matrizPantalla()(...rel) || [-1, -1];
  if (px < 0 || py < 0 || px > visor.ancho || py > visor.alto) visor.centrar(...rel);
  if (trazo.v.length) $('#dibE').focus(); // a la espera del vértice siguiente
}
let automatico = ''; // último número puesto por el programa
/** Pone el número que toca, salvo que se haya escrito otro que aún no se ha usado. */
export function ponerNumero() {
  if (numeroPrestado()) return;
  const d = entDibujo()?.dibujo, n = $('#dibNum').value.trim();
  if (n && n !== automatico && !d?.elementos.some((e) => e.t === 'p' && e.n === n)) return;
  $('#dibNum').value = automatico = D.siguienteNumero(d, desde);
}

/** Con «Editar» abierto se ha abierto otro archivo: el número que toca y los códigos propuestos también cuentan con él. */
export function archivoAñadido({ a }) { if (trazo?.activo) { desde = Math.max(desde, D.mayorNumero([a])); ponerNumero(); pintarCodigos(); } }
const contarPuntos = () => { desde = D.mayorNumero(E.archivos.map((x) => x.a)); };

const PASOS = {
  punto: () => 'Pulsa en el sitio del punto o escribe sus coordenadas.',
  linea: (t) => (t.v.length ? 'Marca el segundo punto.' : 'Marca el primer punto de la línea.'),
  poli: (t) => (t.v.length ? 'Marca los vértices; doble clic, Intro o «Terminar» para acabar.' : 'Marca el primer vértice.'),
  arco: (t) => ['Marca el inicio del arco.', 'Marca un punto por donde pase.', 'Marca el final.'][t.v.length],
  circ: (t) => (t.v.length ? 'Marca hasta dónde llega o escribe su radio.' : 'Marca el centro del círculo.'),
  perp: (t) => (!t.pie ? '1. Marca el arranque sobre la línea o escribe su distancia al extremo marcado con 0.' : '2. Marca hasta dónde llega o escribe su longitud.'),
};
let etapa = ''; // perpendicular y círculo: qué pide el cuadro de distancia. Al cambiar se vacía, y al marcar el arranque también la cota
/** Pone el panel y la barra de estado según lo que se está haciendo. */
function pintarDibujo() {
  if (!trazo.activo) return;
  const m = trazo.modo, perp = m === 'perp', v = trazo.v.length, mod = pintarModificar(), ver = trazo.modificando && !perp ? mod : null;
  const radio = m === 'circ' && v > 0;
  const coord = ver ? ver.coord : !perp && !radio, paso = ver ? ver.paso : PASOS[m](trazo);
  const et = radio ? 'radio' : !perp || !trazo.base ? '' : trazo.pie ? 'largo' : 'arranque';
  if (et !== etapa) { etapa = et; $('#dibDist').value = ''; if (et === 'largo') $('#dibZ').value = ''; }
  for (const b of $('#dibModos').querySelectorAll('button')) { b.classList.toggle('activo', b.dataset.modo === m); b.disabled = b.dataset.modo in MODOS_MODIFICAR && !trazo.mod.objeto(b.dataset.modo); }
  $('#dibModos [data-modo="cerrar"]').textContent = trazo.mod.objeto('cerrar')?.el.cerrada ? 'Abrir' : 'Cerrar';
  $('#dibujar').classList.toggle('usando', m !== 'sel'); $('#dibujar').classList.toggle('elegido', !!trazo.mod.sel); $('#dibujar').classList.toggle('medias', v > 0 || !!trazo.pie);
  $('#lienzo').classList.toggle('marcando', m !== 'sel'); $('#dibCancelar').hidden = m === 'sel'; $('#dibEngF').hidden = m === 'sel' || m === 'datos';
  $('#dibNumF').hidden = ver ? !ver.num : m !== 'punto'; $('#dibCodF').hidden = !!ver && !ver.cod;
  $('#dibCodF').title = ver ? 'Código del elemento. En «Dibujo» y en los textos de puntos, cambia también su capa' : 'Código de lo que se crea: cada código es una capa. Vacío, va a la capa «Dibujo»';
  $('#dibEF').hidden = $('#dibNF').hidden = !coord;
  $('#dibZF').hidden = ver ? !ver.cota : !coord && !(perp && trazo.pie);
  $('#dibDistF').hidden = !radio && !(perp && trazo.base); $('#dibDistT').textContent = radio ? 'Radio' : trazo.pie ? 'Longitud' : 'Distancia al 0';
  $('#dibSentido').hidden = !(perp && trazo.base) || (!trazo.pie && trazo.base.cerrada); $('#dibSentido').textContent = trazo.pie ? 'Otro lado' : 'Otro extremo';
  $('#dibQuitarV').hidden = !ver?.quitar;
  $('#dibAñadir').hidden = ver ? !ver.accion : !coord && !radio && !(perp && trazo.base); $('#dibAñadir').textContent = ver ? ver.accion : radio ? 'Crear' : !perp ? 'Añadir' : trazo.pie ? 'Crear' : 'Marcar arranque';
  $('#dibTerminar').hidden = $('#dibCerrarL').hidden = m !== 'poli';
  $('#dibTerminar').disabled = v < 2; $('#dibCerrarL').disabled = v < 3;
  $('#dibDeshacer').disabled = !v && !trazo.pie && !cambios.hayDeshacer(); $('#dibRehacer').disabled = v > 0 || !cambios.hayRehacer();
  $('#dibPaso').textContent = paso;
  const t = ver ? trazo.mod.desplazamiento() : trazo.tramoFinal();
  estado(`Editar (${MODOS[m]}): ` + (t ? textoTramo(t, ' · ') : paso));
}
/** Códigos que ya hay en los archivos abiertos, para elegir uno al escribir. */
function pintarCodigos() {
  const s = new Set();
  for (const { a } of E.archivos) for (const c of a.capas) {
    if (c.puntos.attr) for (const at of c.puntos.attr) { const q = codigoDe(at, ''); if (q) s.add(String(q)); if (s.size >= 300) break; }
  }
  $('#dibCods').innerHTML = [...s].sort().map((c) => `<option value="${esc(c)}">`).join('');
}
/** Deja la herramienta y vuelve a «Seleccionar»; lo seleccionado sigue estándolo. */
const cancelar = () => { trazo.turno++; trazo.ultimoClic = null; if (trazo.modificando) trazo.mod.volver(); else trazo.ponerModo('sel'); };
/** En geográficas no hay distancias. */
function vistaValida() {
  if (E.vista.fam !== 'geo') return true;
  avisar('La vista está en geográficas: elige un sistema proyectado en «Sistema» para editar.', 'error', 7000);
  return false;
}
/** Al cambiar el sistema de la vista, lo que está a medias (en el anterior) se descarta. */
export function revisarTrazo() {
  if (!trazo.activo || CRS.iguales(vista, E.vista)) return;
  vista = E.vista;
  if (trazo.enCurso) { trazo.limpiar(); avisar('Ha cambiado el sistema de la vista: vuelve a empezar.'); }
}
export function clicDibujo(px, py, libre) {
  // un número mal escrito que se vaya a usar se avisa, en vez de tomarlo por vacío
  const malo = [['#dibZ', 'La cota'], ['#dibDist', trazo.modo === 'circ' ? 'El radio' : 'La longitud']].some(([id, nombre]) => !$(id + 'F').hidden && !(id === '#dibDist' && trazo.modo === 'perp' && !trazo.pie) && leerCuadro(id, nombre) === null);
  if (!malo && vistaValida()) trazo.clic(px, py, libre);
}
export const arrastrableDibujo = (px, py) => E.vista.fam !== 'geo' && trazo.mod.arrastrable(px, py);

export function abrirDibujar() {
  if (medida.activa) cerrarMedida();
  cerrarFicha(); ocuparPanel('dibujar', 'Editar', '#bDibujar');
  vista = E.vista; contarPuntos();
  trazo.activar(); ponerNumero(); pintarCodigos(); pintarDibujo();
  ofrecerCopia();
}
export function cerrarDibujar() { trazo.desactivar(); liberarPanel(); }

export function iniciarDibujo() {
  trazo = new Trazo(visor, {
    punto: crearPunto, linea: crearLinea, arco: crearArco, circulo: crearCirculo, lineaEn, modificar: eventosModificar,
    cotaEscrita: () => escrito('#dibZ'), largoEscrito: () => Math.abs(escrito('#dibDist')), cota: cotaCorregida,
    tol: () => (toque.matches ? 20 : 10), aviso: (t) => avisar(t, '', 6000), cambio: () => pintarDibujo(),
  });
  const grupo = (t, modos) => `<div class="dib-grupo"><b>${t}</b><div>${Object.entries(modos).map(([k, n]) => `<button data-modo="${k}">${n}</button>`).join('')}</div></div>`;
  $('#dibModos').innerHTML = grupo('Dibujar', MODOS_DIBUJAR) + grupo('Modificar', MODOS_MODIFICAR);
  // pulsar la herramienta activa la deja, como «Cancelar»
  $('#dibModos').onclick = (e) => { const m = e.target.dataset.modo; if (m) { if (m === trazo.modo) cancelar(); else trazo.ponerModo(m); } };
  $('#dibCancelar').onclick = cancelar;
  $('#dibQuitarV').onclick = quitarElegido;
  $('#dibEng').onchange = (e) => { trazo.enganche = e.target.checked; };
  $('#dibAñadir').onclick = añadirEscrito;
  $('#dibujar').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('input:not([type="checkbox"])')) return;
    e.preventDefault(); e.stopPropagation();
    if (e.target.closest('.dib-coord') || trazo.modo === 'datos') añadirEscrito(); else e.target.blur();
  });
  $('#dibujar').addEventListener('input', () => { pintarDibujo(); visor.pintar(); });
  $('#dibSentido').onclick = () => trazo.cambiarSentido();
  $('#dibTerminar').onclick = () => trazo.terminar();
  $('#dibCerrarL').onclick = () => trazo.terminar(true);
  $('#dibDeshacer').onclick = deshacer;
  $('#dibRehacer').onclick = rehacer;
  $('#dibSalir').onclick = cerrarDibujar;
  $('#bDibujar').onclick = () => (trazo.activo ? cerrarDibujar() : abrirDibujar());
  // la copia sale con 0,3 s de retraso: al ocultar o cerrar la página, sin esperar
  const ya = () => { if (copia.t) guardarYa(); };
  addEventListener('pagehide', ya);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') ya(); });
  ofrecerCopia();
}
