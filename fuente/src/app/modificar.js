// Seleccionar y modificar, dentro del modo «Editar»: mover puntos, líneas y vértices, cambiar número, código y cota, unir, partir, cerrar
// y borrar, tanto en el dibujo como en los archivos abiertos. Los clics están en visor/modificar.js; el historial, en cambios.js.
import { nombreLinea, verticesArco } from '../nucleo/arcos.js';
import { metrosAUnidades } from '../nucleo/crs.js';
import { leerNumero, pieEnLinea } from '../nucleo/dibujo.js';
import { numeroDe } from '../nucleo/modelo.js';
import * as M from '../nucleo/modificar.js';
import { fmt } from '../nucleo/texto.js';
import { $, avisar } from '../ui/comun.js';
import { E, clave, deClave } from './estado.js';
import { aVista, deVista, visor, xyzEnVista } from './vista.js';
import { leer, sustituir } from './cambios.js';
import { enseñarCapa, leerCuadro, lineaEn, ponerNumero, recolocar, trazo } from './dibujo.js';
import { alDia } from './edicion.js';
import { toque } from './seleccion.js';

/** Deja de tener elegido un elemento de este archivo, que ha cambiado o se ha cerrado. */
export function soltarElegido(ent) { if (trazo?.mod.sel?.ref.ent === ent) trazo.mod.volver(null); }
/**
 * Hace un cambio con lo seleccionado y vuelve a «Seleccionar» con ello aún elegido (o con nada, si se ha borrado), salvo que
 * mientras tanto (la primera vez, un texto se vuelve a leer) se haya empezado otra cosa o cerrado «Editar».
 */
async function cambiar(sel, lista) {
  const { turno } = trazo, r = await sustituir(sel.ref.ent, lista), con = (ref) => ({ ref, el: enVista(ref) });
  if (r && trazo.activo && trazo.turno === turno) trazo.mod.volver(r === true ? null : sel.bloque ? { ...con(sel.bloque.ref), suelta: con(r) } : con(r));
  return !!r;
}

// ---------- elegir ----------
/** Elemento { t, … } en coordenadas de la vista; si es un arco, con su centro. */
function enVista(ref) {
  const el = leer(ref), f = aVista(ref.ent);
  if (el.t === 'p') { if (f) [el.x, el.y] = f(el.x, el.y); return el; }
  return { ...el, xyz: xyzEnVista(ref.ent, el.xyz), ...(el.arco && { centro: f ? f(el.arco.cx, el.arco.cy) : [el.arco.cx, el.arco.cy] }) };
}
/** Punto o línea que se puede modificar bajo el píxel; si no hay, dice por qué: aviso 'siempre', 'algo' (solo si hay otra cosa) o 'nunca'. */
function elegir(px, py, tipos, aviso) {
  const tol = toque.matches ? 20 : 8;
  for (const x of E.archivos) if (x.doc) alDia(x);
  const claves = new Set(E.archivos.filter((x) => !x.campo && !x.mediciones).flatMap((x) => x.a.capas.map((_, i) => clave(x.id, i))));
  const h = visor.identificar(px, py, tol, { tipos, claves });
  if (!h) {
    // el contorno de un polígono y las líneas medidas se seleccionan, pero solo para sacar perpendiculares; el relleno es como el vacío
    if (tipos.includes('punto')) {
      const l = lineaEn(px, py), q = l && pieEnLinea(l.xyz, l.cerrada, l.x, l.y), s = q && visor.pantallaAbs()([q.x, q.y, q.z]);
      if (s && Math.hypot(s[0] - px, s[1] - py) <= tol) return { ref: l.ref, el: { t: 'l', xyz: l.xyz, cerrada: l.cerrada }, x: l.x, y: l.y, z: q.z, soloPerp: true };
    }
    const otro = aviso !== 'nunca' && visor.identificar(px, py, tol, { tipos: ['punto', 'linea', 'texto'] });
    if (otro || aviso === 'siempre') avisar(motivo(otro, tipos), '', 6000);
    return null;
  }
  const { ent, capa, i: ci } = deClave(h.clave);
  let ref = { ent, ci, tipo: h.tipo, i: h.indice }, suelta;
  // El aspa de un punto COGO es solo su dibujo: vale por el punto. Lo de dentro de un bloque se mueve y se borra con él, como
  // en un CAD; con las herramientas de líneas y «Datos» se cambia suelto lo señalado (al leerlo ya se ha descompuesto)
  const p = h.tipo === 'linea' ? M.puntoDeDibujo(ent.a, capa.lineas[h.indice]) : M.puntoDeDibujo(ent.a, { attr: capa.puntos.attr?.[h.indice] });
  if (p && (tipos.includes('punto') || !p.bloque)) {
    if (!tipos.includes('punto')) { if (aviso !== 'nunca') avisar('Esa línea es el dibujo de un punto: se modifica su punto.', '', 6000); return null; }
    if (p.bloque) suelta = { ref, el: enVista(ref), x: h.rel[0] + visor.origen[0], y: h.rel[1] + visor.origen[1] };
    ref = { ent, ci: p.ci, tipo: 'punto', i: p.i };
  }
  const o = visor.origen, el = enVista(ref);
  // el visor no distingue la cota desconocida de la 0
  const sinCota = el.t === 'l' && el.xyz.some((v, i) => i % 3 === 2 && !isFinite(v));
  return { ref, el, suelta, x: h.rel[0] + o[0], y: h.rel[1] + o[1], z: sinCota ? NaN : h.rel[2] + o[2] };
}
/** Vértices [x, y, …] del dibujo de un punto (el aspa, su bloque), en la vista. */
function propios({ ent, ci, tipo, i }) {
  if (tipo !== 'punto') return [];
  return xyzEnVista(ent, M.verticesDelDibujo(ent.a, ent.a.capas[ci].puntos.attr?.[i]), 2);
}
function motivo(h, tipos) {
  const ent = h && deClave(h.clave).ent;
  if (!h) return tipos.includes('punto') ? 'Ahí no hay ningún punto ni línea.' : 'Ahí no hay ninguna línea.';
  if (ent.campo) return 'Las anotaciones de campo se cambian desde su ficha, fuera de «Editar».';
  if (ent.mediciones) return 'Las mediciones guardadas no se modifican.';
  if (h.tipo === 'punto') return 'Eso es un punto: aquí se eligen líneas.';
  return 'Aquí se modifican puntos y líneas; los textos, todavía no.';
}

// ---------- cambios ----------
const cotas = (z0, z1) => (Object.is(z0, z1) ? '' : ` Cota: ${isFinite(z0) ? fmt(z0, 3) : 'sin cota'} → ${isFinite(z1) ? fmt(z1, 3) : 'sin cota'}.`);
/** ¿Se dice «movido» o «movida»? */
const genero = (el) => (el.t === 'p' || el.arco ? 'o' : 'a');
/** «Punto», «Línea», «Arco», «Círculo» o, si el punto es de un bloque que se ve entero, «Bloque X». */
const nombreDe = (ref, el) => { const b = el.t === 'p' && ref.ent.a.capas[ref.ci]?.puntos.attr?.[ref.i]?.bloque; return b ? `Bloque «${b}»` : el.t === 'p' ? 'Punto' : ref.tipo === 'poligono' ? 'Contorno' : nombreLinea(el); };
const hecho = (t) => avisar(t, '', 3000);
const tolDe = (ent) => metrosAUnidades(ent.a.crs, 0.001);

const sinColumnaCota = (ent) => { const p = ent.doc?.papeles || ent.fuente?.op.papeles; return !!p && !p.includes('Z'); };
async function mover(sel, d) {
  const { ref, el, base } = sel;
  const v = [d[0] - base[0], d[1] - base[1]], l = Math.hypot(...v), a = deVista(ref.ent), el0 = leer(ref);
  let nuevo;
  if (el.t === 'p') {
    if (!cambiado('dibZ') && sinColumnaCota(ref.ent)) d = [d[0], d[1], base[2]]; // no tiene dónde guardar la del enganche
    if (!l && Object.is(d[2], base[2])) return;
    const [x, y] = l ? a(d) : [el0.x, el0.y];
    nuevo = { ...el0, x, y, z: d[2] };
  } else {
    const igual = Object.is(d[2], base[2]), dz = igual ? 0 : d[2] - base[2];
    if (!isFinite(dz)) { avisar('Al mover una línea, la cota sube o baja todos sus vértices: hace falta la de partida y la nueva. Para poner o quitar cotas, usa «Datos» o «Vértices».', 'error', 8000); return; }
    if (!l && igual) return;
    let xyz = Float64Array.from(el.xyz), { arco } = el0;
    if (arco) { // se mueve su centro: sigue siendo un arco, con el mismo radio
      const [cx, cy] = l ? a([el.centro[0] + v[0], el.centro[1] + v[1]]) : [arco.cx, arco.cy];
      arco = { ...arco, cx, cy }; xyz = Float64Array.from(verticesArco(arco, el0.xyz[2] + dz, el0.cerrada));
    } else for (let i = 0; i < xyz.length; i += 3) { [xyz[i], xyz[i + 1]] = l ? a([xyz[i] + v[0], xyz[i + 1] + v[1]]) : [el0.xyz[i], el0.xyz[i + 1]]; xyz[i + 2] = el0.xyz[i + 2] + dz; }
    nuevo = { ...el0, xyz, arco };
  }
  if (!await cambiar(sel, [{ ref, por: [nuevo] }])) return;
  recolocar(d);
  hecho(`${nombreDe(ref, el)} movid${genero(el)} ${fmt(l, 3)} m.${cotas(base[2], d[2])}`);
}
/** Sustituye la línea por otra, que sigue elegida. */
const cambiarLinea = (sel, linea) => cambiar(sel, [{ ref: sel.ref, por: [linea] }]);
async function vertice(sel, k, p, nuevo) {
  const l = leer(sel.ref), q = deVista(sel.ref.ent)(p);
  if (nuevo) { if (await cambiarLinea(sel, M.insertarVertice(l, k, q))) { trazo.mod.empezar('vert'); trazo.mod.poner({ ...trazo.mod.sel, k }); hecho('Vértice nuevo: llévalo a su sitio, o «Cancelar» para dejarlo en la línea.'); } return; }
  const [x, y, z] = [0, 1, 2].map((i) => sel.el.xyz[k * 3 + i]), d = Math.hypot(p[0] - x, p[1] - y);
  if (!d && Object.is(p[2], z)) return;
  if (!d) { q[0] = l.xyz[k * 3]; q[1] = l.xyz[k * 3 + 1]; }
  if (await cambiarLinea(sel, M.ponerVertice(l, k, q))) { recolocar(p); hecho(`Vértice movido ${fmt(d, 3)} m.${cotas(z, p[2])}`); }
}
async function quitarVertice(sel, k) {
  const l = M.quitarVertice(leer(sel.ref), k);
  if (!l) { avisar(`La línea tiene que conservar ${sel.el.cerrada ? 3 : 2} vértices. Para quitarla entera, usa «Borrar».`, 'error', 6000); return; }
  if (await cambiarLinea(sel, l)) hecho('Vértice quitado.');
}
async function partir(sel, { k, tramo, p, sitio }) {
  const { ref } = sel, a = deVista(ref.ent);
  let l = leer(ref);
  if (k === undefined && !l.arco) { k = tramo + 1; l = M.insertarVertice(l, k, a(p)); }
  const r = l.arco ? M.partirArco(l, ...a(sitio)) : M.partir(l, k);
  if (!r) { avisar('Ahí la línea ya acaba: marca un sitio entre sus extremos.', '', 5000); return; }
  if (!await cambiar(sel, [{ ref, por: r }])) return;
  if (sel.el.arco) hecho(`${nombreLinea(sel.el)} partido: lo que queda ${r.length > 1 ? 'son polilíneas' : 'es una polilínea'}.`);
  else hecho(r.length > 1 ? 'Línea partida en dos: queda seleccionada la primera.' : 'Era una línea cerrada: ahora empieza y acaba ahí.');
}
async function unir(a, b) {
  const { ent } = a.ref, mal = (t) => avisar(t, 'error', 6000);
  if (ent !== b.ref.ent) return mal('Solo se unen líneas del mismo archivo.');
  if (a.ref.ci === b.ref.ci && a.ref.i === b.ref.i) return mal('Es la misma línea. Para unir sus extremos, usa «Cerrar».');
  if (b.el.cerrada) return mal('Esa línea está cerrada: no tiene extremos que unir.');
  const { hueco, juntos, extremos } = M.extremosDeUnion(a.el, b.el), linea = M.unir(leer(a.ref), leer(b.ref), tolDe(ent), 0.001, extremos);
  if (!await cambiar(a, [{ ref: a.ref, por: [linea] }, { ref: b.ref, por: [] }])) return;
  const curva = a.el.arco || b.el.arco ? ' El arco pasa a ser parte de una polilínea.' : '';
  avisar((hueco > 0.001 ? `Líneas unidas con un tramo nuevo de ${fmt(hueco, 3)} m.` : !juntos ? 'Líneas unidas; en la unión hay dos vértices, porque sus cotas no son iguales.' : 'Líneas unidas.') + curva, '', 5000);
}
async function cerrar(sel) {
  const { ref, el } = sel;
  const l = M.cambiarCierre(leer(ref), tolDe(ref.ent));
  if (!l) { avisar('Para cerrar una línea hacen falta 3 vértices.', 'error', 5000); return; }
  if (await cambiarLinea(sel, l)) hecho(el.cerrada ? 'Línea abierta: se ha quitado el tramo que la cerraba.' : 'Línea cerrada.');
}
async function borrar(sel) {
  const { ref, el } = sel, n = nombreDe(ref, el);
  if (!await cambiar(sel, [{ ref, por: [] }])) return;
  hecho(`${n} borrad${genero(el)}${ref.ent.dibujo ? '' : ` de «${ref.ent.a.nombre}»`}. «Deshacer» lo recupera.`);
}

// ---------- panel ----------
// Los cuadros E, N, Cota, N.º y Código son los de dibujar: al elegir algo se llenan con sus datos y, al soltarlo, se vacían.
let llenos = null, elegido = null, modoLleno = '', codigo = '', numero = ''; // valores puestos, elemento al que corresponden, y código y número que había para dibujar
const escribir = (v) => { for (const [id, t] of Object.entries(v)) $('#' + id).value = t; };
const texto = (v) => (isFinite(v) ? v.toFixed(3) : '');
/** Con algo elegido, el cuadro del número no es el de dibujar: el de dibujar se repone al soltarlo. */
export const numeroPrestado = () => !!elegido;
/** ¿Se ha escrito otra cosa en el cuadro? */
const cambiado = (id) => !!llenos && id in llenos && $('#' + id).value.trim() !== llenos[id];
function llenar() {
  const { mod } = trazo, s = trazo.modo === 'perp' ? null : mod.sel; // la perpendicular es una línea nueva: con el código de dibujar
  if (s === elegido && (!s || modoLleno === trazo.modo)) return;
  modoLleno = trazo.modo;
  if (!elegido) { codigo = $('#dibCod').value; numero = $('#dibNum').value; }
  elegido = s; llenos = null;
  $('#dibZ').placeholder = 'automática';
  escribir({ dibE: '', dibN: '', dibZ: '', dibCod: s ? '' : codigo });
  if (!s) { escribir({ dibNum: numero }); ponerNumero(); }
  const b = mod.cogido;
  if (b) llenos = { dibE: texto(b[0]), dibN: texto(b[1]), dibZ: texto(b[2]) };
  else if (s && trazo.modo === 'datos') {
    const { el } = s;
    if (el.t === 'p') llenos = { dibNum: el.n, dibCod: el.c, dibZ: texto(el.z) };
    else {
      const z = M.cotaUnica(el.xyz);
      llenos = { dibCod: el.c, dibZ: texto(z) };
      if (z === undefined) $('#dibZ').placeholder = 'distintas';
    }
  }
  if (llenos) escribir(llenos);
}
/** Pone al día los cuadros y dice qué hay que enseñar en el panel: { coord, num, cod, cota, accion, quitar, paso }. */
export function pintarModificar() {
  llenar();
  const { mod, modo } = trazo, s = mod.sel, b = mod.cogido, datos = modo === 'datos' && !!s;
  const paso = {
    sel: !s ? 'Pulsa un punto o una línea para seleccionarlos, o elige qué dibujar.' : `${nombreDe(s.ref, s.el)} seleccionad${s.ref.tipo === 'poligono' ? 'o' : genero(s.el)}: elige qué hacer.`,
    mover: b ? 'Marca el sitio nuevo o escribe sus coordenadas.' : 'Pulsa la línea por donde quieras cogerla.',
    vert: b ? 'Marca el sitio nuevo del vértice o escribe sus coordenadas.' : 'Pulsa un vértice para moverlo o quitarlo, o entre dos para poner uno nuevo.',
    datos: 'Cambia los datos y pulsa «Aplicar».',
    unir: 'Pulsa la otra línea. Se unen por los extremos más cercanos.',
    partir: 'Pulsa la línea por donde quieras partirla.',
  }[modo];
  return { coord: !!b, num: datos && s.el.t === 'p', cod: datos, cota: !!b || datos, accion: b ? 'Mover' : datos ? 'Aplicar' : '', quitar: modo === 'vert' && !!b, paso };
}
/** Botón «Mover» o «Aplicar», o Intro en un cuadro. */
export function aplicarEscrito() {
  const { mod } = trazo, s = mod.sel, b = mod.cogido; if (!s) return;
  const z = leerCuadro('#dibZ', 'La cota'); if (z === null) return;
  if (b) {
    const x = leerCuadro('#dibE', 'La E'); if (x === null) return;
    const y = leerCuadro('#dibN', 'La N'); if (y === null) return;
    if (!isFinite(x) || !isFinite(y)) { avisar('Escribe la E y la N.'); return; }
    // lo que no se ha tocado conserva todos sus decimales
    mod.soltarEn([cambiado('dibE') ? x : b[0], cambiado('dibN') ? y : b[1], cambiado('dibZ') ? z : b[2]]);
  } else aplicarDatos(s, z);
}
async function aplicarDatos(sel, z) {
  const { ref, el } = sel;
  const el0 = leer(ref), nuevo = { ...el0 };
  if (cambiado('dibCod')) nuevo.c = $('#dibCod').value.trim();
  if (el.t === 'p') {
    if (cambiado('dibNum')) nuevo.n = $('#dibNum').value.trim();
    if (cambiado('dibZ')) nuevo.z = z;
    if (nuevo.n && nuevo.n !== el0.n && ref.ent.a.capas.some((c) => c.puntos.attr?.some((at) => String(numeroDe(at)) === nuevo.n))) {
      avisar(`«${ref.ent.a.nombre}» ya tiene un punto ${nuevo.n}: pon otro número.`, 'error', 6000); $('#dibNum').select(); return;
    }
  } else if (cambiado('dibZ')) nuevo.xyz = Float64Array.from(el0.xyz, (v, i) => (i % 3 === 2 ? z : v));
  if (!['dibCod', 'dibNum', 'dibZ'].some(cambiado)) { avisar('No has cambiado ningún dato.'); return; }
  if (!await cambiar(sel, [{ ref, por: [nuevo] }])) return;
  if (nuevo.c !== el0.c) enseñarCapa(ref.ent, nuevo.c); // si el código decide la capa y la suya está oculta
  hecho('Datos cambiados.');
}
/** Botón «Quitar vértice» y Supr: quita el vértice cogido o, seleccionando, borra lo seleccionado. */
export const quitarElegido = () => { const { mod } = trazo; if (mod.sel?.k != null) quitarVertice(mod.sel, mod.sel.k); else if (trazo.modo === 'sel' && mod.sel) mod.empezar('borrar'); };

/** Lo que necesita visor/modificar.js. */
export const eventosModificar = {
  elegir, propios, mover, vertice, unir, partir, cerrar, borrar,
  cota: () => (cambiado('dibZ') ? leerNumero($('#dibZ').value) ?? undefined : undefined),
  cotaValida: () => !cambiado('dibZ') || leerCuadro('#dibZ', 'La cota') !== null,
  aviso: (t) => avisar(t, '', 6000),
};
