// Tabla de atributos de una capa o de un archivo entero, con desplazamiento virtual (solo se pintan las filas visibles).
import { CAMPOS_CODIGO, CAMPOS_NUMERO } from '../nucleo/modelo.js';
import { fmt } from '../nucleo/texto.js';
import { asaDeAltura, esc, miles } from './comun.js';

const ALTO_FILA = 22;
const TIPOS = { punto: 'Puntos', linea: 'Líneas', poligono: 'Polígonos', texto: 'Textos', tin: 'Superficies' };

/** Longitudes de una polilínea: { l2, l3 } (l3 es NaN si falta alguna cota). */
export function longitudes(a, cerrada) {
  let l2 = 0, l3 = 0; const n = a.length / 3;
  const tramo = (i, j) => {
    const dx = a[j * 3] - a[i * 3], dy = a[j * 3 + 1] - a[i * 3 + 1], dz = a[j * 3 + 2] - a[i * 3 + 2];
    const h = Math.hypot(dx, dy); l2 += h; l3 += Math.hypot(h, dz);
  };
  for (let i = 1; i < n; i++) tramo(i - 1, i);
  if (cerrada && n > 2) tramo(n - 1, 0);
  return { l2, l3 };
}
function area(r) {
  let s = 0; const n = r.length / 3;
  for (let i = 0, j = n - 1; i < n; j = i++) s += r[j * 3] * r[i * 3 + 1] - r[i * 3] * r[j * 3 + 1];
  return Math.abs(s) / 2;
}
const cuantos = {
  punto: (c) => c.puntos.xyz.length / 3,
  linea: (c) => c.lineas.length,
  poligono: (c) => c.poligonos.length,
  texto: (c) => c.textos.length,
  tin: (c) => (c.tin ? 1 : 0),
};
const atributos = {
  punto: (c, i) => c.puntos.attr?.[i],
  linea: (c, i) => c.lineas[i].attr,
  poligono: (c, i) => c.poligonos[i].attr,
  texto: (c, i) => c.textos[i].attr,
  tin: () => null,
};

// títulos legibles de los atributos que ponen los lectores (los demás salen con su nombre tal cual)
const TITULOS = { cota: 'Cota', origen: 'Origen', 'capa CAD': 'Capa CAD', handle: 'Handle', descripcion: 'Descripción', tipo: 'Tipo', bloque: 'Bloque', clase: 'Clase' };

export class Tabla {
  /** elegir(tipo, i, ci): se pulsó la fila del elemento i de la capa ci. editar(): se pulsó «Editar». */
  constructor(raiz, { elegir, editar }) {
    this.raiz = raiz; this.elegir = elegir;
    this.fuentes = []; this.archivo = false; this.tipo = 'punto'; this.filas = []; this.cols = []; this.marcada = -1; this.offs = [0];
    raiz.innerHTML = '<div class="tabla-asa" title="Arrastra para cambiar la altura de la tabla"></div>'
      + '<div class="tabla-cab"><span class="tabla-titulo"></span><span class="pestanas"></span><button class="tabla-editar" hidden>✎ Editar tabla</button><button class="mini tabla-min" title="Minimizar la tabla">▁</button></div>'
      + '<div class="tabla-cuerpo"><table><thead></thead><tbody></tbody></table></div>';
    this.cuerpo = raiz.querySelector('.tabla-cuerpo');
    this.bEditar = raiz.querySelector('.tabla-editar');
    this.bEditar.addEventListener('click', () => editar?.());
    // altura: se arrastra el asa de arriba (ratón o dedo); minimizada queda solo la cabecera
    asaDeAltura(raiz, raiz.querySelector('.tabla-asa'), () => this.pintarFilas());
    raiz.querySelector('.tabla-min').addEventListener('click', () => this.minimizar(!raiz.classList.contains('minimizada')));
    this.cuerpo.addEventListener('scroll', () => this.pintarFilas());
    raiz.querySelector('.pestanas').addEventListener('click', (e) => { const t = e.target.dataset.tipo; if (t) { this.tipo = t; this.marcada = -1; this.montar(); } });
    this.cuerpo.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-i]'); if (!tr) return;
      this.marcada = +tr.dataset.i; this.pintarFilas();
      const { s, i } = this.local(this.marcada);
      this.elegir(this.tipo, i, this.fuentes[s].ci);
    });
  }

  /** Estado del botón «Editar»: null lo oculta; { titulo, activo, desactivado } lo muestra así. */
  ponerEditar(e) {
    const b = this.bEditar;
    b.hidden = !e;
    if (!e) return;
    b.title = e.titulo; b.disabled = !!e.desactivado; b.classList.toggle('activo', !!e.activo);
  }

  /** Deja la tabla en una línea (solo la cabecera) o la devuelve a su altura. */
  minimizar(si) {
    this.raiz.classList.toggle('minimizada', si);
    const b = this.raiz.querySelector('.tabla-min');
    b.textContent = si ? '▔' : '▁'; b.title = si ? 'Restaurar la tabla' : 'Minimizar la tabla';
    if (!si) this.pintarFilas();
  }

  /** Una capa. capa: capa del modelo; ci: su índice en el archivo; geo: coordenadas geográficas (más decimales). */
  mostrar(capa, nombreArchivo, geo, ci = 0) {
    this.poner(capa ? [{ capa, ci }] : [], nombreArchivo, geo, false);
  }
  /** Todas las capas de un archivo. */
  mostrarArchivo(capas, nombreArchivo, geo) {
    this.poner(capas.map((capa, ci) => ({ capa, ci })), nombreArchivo, geo, true);
  }
  poner(fuentes, nombreArchivo, geo, archivo) {
    this.fuentes = fuentes; this.geo = geo; this.nombreArchivo = nombreArchivo; this.archivo = archivo; this.marcada = -1;
    const hay = this.disponibles();
    if (!hay.includes(this.tipo)) this.tipo = hay[0] || 'punto';
    this.montar();
  }
  disponibles() {
    return Object.keys(TIPOS).filter((t) => this.fuentes.some((f) => cuantos[t](f.capa)));
  }
  /** Fila global → { s: índice de la fuente, i: índice del elemento en su capa } */
  local(g) {
    const o = this.offs; let lo = 0, hi = o.length - 2;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (o[m] <= g) lo = m; else hi = m - 1; }
    return { s: lo, i: g - o[lo] };
  }
  /** Marca el elemento i de la capa ci (en modo capa, ci se ignora). */
  marcar(tipo, i, ci) {
    if (!this.fuentes.length) return;
    if (tipo !== this.tipo && this.disponibles().includes(tipo)) { this.tipo = tipo; this.montar(); }
    if (tipo !== this.tipo) return;
    const s = this.archivo ? this.fuentes.findIndex((f) => f.ci === ci) : 0;
    if (s < 0) return;
    this.marcada = this.offs[s] + i;
    const y = this.marcada * ALTO_FILA, h = this.cuerpo.clientHeight - 30;
    if (y < this.cuerpo.scrollTop || y > this.cuerpo.scrollTop + h) this.cuerpo.scrollTop = Math.max(0, y - h / 2);
    this.pintarFilas();
  }

  montar() {
    const F = this.fuentes, r = this.raiz, t = this.tipo;
    r.querySelector('.tabla-titulo').textContent = !F.length ? 'Elige una capa o un archivo en el panel para ver sus datos'
      : this.archivo ? `${this.nombreArchivo} · todas las capas` : `${F[0].capa.nombre} · ${this.nombreArchivo}`;
    r.querySelector('.pestanas').innerHTML = this.disponibles().map((x) => `<button data-tipo="${x}" class="${x === t ? 'activa' : ''}">${TIPOS[x]}</button>`).join('');
    if (!F.length) { this.filas = []; this.cols = []; this.offs = [0]; r.querySelector('thead').innerHTML = ''; this.pintarFilas(); return; }
    // desplazamientos de cada capa dentro de la lista común
    this.offs = [0];
    for (const f of F) this.offs.push(this.offs[this.offs.length - 1] + cuantos[t](f.capa));
    const total = this.offs[this.offs.length - 1];
    // claves de atributos (unión, como mucho 40, mirando hasta 5000 elementos por capa)
    const s = new Set();
    for (const f of F) {
      const n = Math.min(cuantos[t](f.capa), 5000);
      for (let i = 0; i < n && s.size < 40; i++) { const a = atributos[t](f.capa, i); if (a) for (const k of Object.keys(a)) { s.add(k); if (s.size >= 40) break; } }
    }
    let ks = [...s];
    // puntos: nombre delante de las coordenadas y código detrás de la Z, con títulos legibles
    let kNom = null, kCod = null;
    if (t === 'punto') {
      kNom = CAMPOS_NUMERO.find((k) => s.has(k)) ?? null;
      kCod = CAMPOS_CODIGO.find((k) => s.has(k)) ?? null;
      ks = ks.filter((k) => k !== kNom && k !== kCod);
    }
    const d = this.geo ? 9 : 3, n = (v) => fmt(v, d), z = (v) => (isFinite(v) ? fmt(v, 3) : '—'), m = (v) => (this.geo || !isFinite(v) ? '—' : fmt(v, 3));
    const E = this.geo ? 'Longitud' : 'E (X)', N = this.geo ? 'Latitud' : 'N (Y)';
    let cols, datos;
    if (t === 'punto') {
      cols = [E, N, 'Z'];
      datos = (c, i) => { const a = c.puntos.xyz; return [n(a[i * 3]), n(a[i * 3 + 1]), z(a[i * 3 + 2])]; };
    } else if (t === 'linea') {
      cols = ['Vértices', 'Longitud 2D', 'Longitud 3D', 'Z inicio', 'Z fin', 'Desnivel', 'Cerrada'];
      datos = (c, i) => {
        const l = c.lineas[i], a = l.xyz, L = longitudes(a, l.cerrada);
        const z0 = a[2], z1 = l.cerrada ? a[2] : a[a.length - 1];
        return [a.length / 3, m(L.l2), m(L.l3), z(z0), z(z1), z(z1 - z0), l.cerrada ? 'sí' : 'no'];
      };
    } else if (t === 'poligono') {
      cols = ['Anillos', 'Área 2D', 'Perímetro 2D'];
      datos = (c, i) => { const p = c.poligonos[i]; const ar = p.anillos.reduce((s2, x, j) => s2 + (j ? -area(x) : area(x)), 0); return [p.anillos.length, m(ar), m(longitudes(p.anillos[0], false).l2)]; };
    } else if (t === 'texto') {
      cols = ['Texto', E, N, 'Z', 'Altura', 'Giro (°)'];
      datos = (c, i) => { const x = c.textos[i]; return [x.texto.replace(/\n/g, ' ⏎ '), n(x.x), n(x.y), z(x.z), fmt(x.altura, 3), fmt(x.rot, 2)]; };
    } else {
      cols = ['Triángulos', 'Vértices', 'Cota mínima', 'Cota máxima'];
      datos = (c) => {
        const x = c.tin.xyz; let zmin = Infinity, zmax = -Infinity;
        for (let i = 2; i < x.length; i += 3) if (isFinite(x[i])) { zmin = Math.min(zmin, x[i]); zmax = Math.max(zmax, x[i]); }
        return [miles(c.tin.tri.length / 3), miles(x.length / 3), z(zmin), z(zmax)];
      };
    }
    if (t === 'punto') {
      // # | Punto | E | N | Z | Código | resto de atributos | Capa
      const nom = kNom ? ['Punto'] : [], cod = kCod ? ['Código'] : [];
      this.cols = ['#', ...nom, ...cols, ...cod, ...ks, ...(this.archivo ? ['Capa'] : [])];
      this.filas = {
        length: total,
        fila: (g) => {
          const { s: si, i } = this.local(g), c = F[si].capa, a = atributos[t](c, i);
          return [this.archivo ? g + 1 : i + 1, ...(kNom ? [a?.[kNom] ?? ''] : []), ...datos(c, i), ...(kCod ? [a?.[kCod] ?? ''] : []), ...ks.map((k) => a?.[k] ?? ''), ...(this.archivo ? [c.nombre] : [])];
        },
      };
    } else {
      this.cols = ['#', ...(this.archivo ? ['Capa'] : []), ...cols, ...ks];
      this.filas = {
        length: total,
        fila: (g) => {
          const { s: si, i } = this.local(g), c = F[si].capa, a = atributos[t](c, i);
          return [this.archivo ? g + 1 : i + 1, ...(this.archivo ? [c.nombre] : []), ...datos(c, i), ...ks.map((k) => a?.[k] ?? '')];
        },
      };
    }
    r.querySelector('thead').innerHTML = '<tr>' + this.cols.map((h) => `<th>${esc(TITULOS[h] ?? h)}</th>`).join('') + '</tr>';
    this.cuerpo.scrollTop = 0;
    this.pintarFilas();
  }

  pintarFilas() {
    const tb = this.raiz.querySelector('tbody'), n = this.filas.length || 0;
    if (!n) { tb.innerHTML = ''; return; }
    const ini = Math.max(0, Math.floor(this.cuerpo.scrollTop / ALTO_FILA) - 5), fin = Math.min(n, ini + Math.ceil(this.cuerpo.clientHeight / ALTO_FILA) + 10);
    let h = `<tr style="height:${ini * ALTO_FILA}px"></tr>`;
    for (let i = ini; i < fin; i++) h += `<tr data-i="${i}" class="${i === this.marcada ? 'marcada' : ''}">${this.filas.fila(i).map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`;
    h += `<tr style="height:${(n - fin) * ALTO_FILA}px"></tr>`;
    tb.innerHTML = h;
  }
}
