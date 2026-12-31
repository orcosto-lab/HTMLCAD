// Modelo de datos común. Todos los lectores producen un "archivo" y todos los escritores lo consumen.
// Son objetos planos con arrays tipados, para poder pasarlos del trabajador (Web Worker) a la página.
//
// archivo = { nombre, formato, crs, capas: [capa], avisos: [texto], meta: {} }
// capa = {
//   nombre, color ('#rrggbb'), visible,
//   puntos:    { xyz: Float64Array (3 por punto), attr: [objeto|null] },
//   lineas:    [{ xyz: Float64Array, cerrada, attr }],              (bloque: ver Capas; también en polígonos y textos)
//   poligonos: [{ anillos: [Float64Array], attr }],          (el primero es el exterior)
//   textos:    [{ x, y, z, texto, altura, rot (grados), attr }],
//   tin:       { xyz: Float64Array, tri: Uint32Array, bloques? } | null (superficie triangulada; bloques: ver Capa.malla)
// }
// Las coordenadas van en el sistema del archivo (archivo.crs). Una Z desconocida es NaN.

export const PALETA = ['#1f5fd6', '#d62f1f', '#1a8f3a', '#c77c02', '#7b3fc4', '#0f8f8f', '#c2185b', '#5d6d00', '#8d4f2a', '#3949ab', '#00897b', '#e65100', '#6d4c41', '#ad1457', '#2e7d32', '#455a64'];

/** Constructor incremental de una capa. Al terminar, cerrar() devuelve el objeto plano. */
export class Capa {
  constructor(nombre, color) {
    this.nombre = nombre;
    this.color = color;
    this.p = []; this.pa = []; this.hayAttrP = false;
    this.lineas = []; this.poligonos = []; this.textos = [];
    this.tv = []; this.tt = []; this.tb = [];
    this.bloque = 0; this.dentro = null; // lo pone Capas
  }
  get deBloque() { return this.bloque ? { bloque: this.bloque } : null; }
  punto(x, y, z, attr) {
    this.p.push(x, y, z ?? NaN); this.pa.push(attr || null);
    if (attr) this.hayAttrP = true;
    if (attr && this.bloque) this.dentro.push([attr, this.bloque]);
  }
  /** xyz: array plano [x,y,z, x,y,z, …]; arco: si es un arco o un círculo (ver arcos.js) */
  linea(xyz, cerrada = false, attr = null, arco = null) {
    if (xyz.length >= 6) this.lineas.push({ xyz: Float64Array.from(xyz), cerrada: !!cerrada, attr, ...(arco && { arco }), ...this.deBloque });
  }
  poligono(anillos, attr = null) {
    const a = anillos.filter((r) => r.length >= 9).map((r) => Float64Array.from(r));
    if (a.length) this.poligonos.push({ anillos: a, attr, ...this.deBloque });
  }
  texto(x, y, z, texto, altura = 0, rot = 0, attr = null) {
    if (texto !== '' && texto != null) this.textos.push({ x, y, z: z ?? NaN, texto: String(texto), altura: +altura || 0, rot: +rot || 0, attr, ...this.deBloque });
  }
  /**
   * Añade una malla indexada: xyz plano y triángulos (índices locales a xyz). Lo que es de una inserción de bloque va seguido y
   * queda apuntado en `bloques`: [{ bloque, v: [primer vértice, siguiente al último], t: [lo mismo, en triángulos] }].
   */
  malla(xyz, tri) {
    const base = this.tv.length / 3, t = this.tt.length / 3;
    if (this.bloque) {
      let b = this.tb[this.tb.length - 1];
      if (b?.bloque !== this.bloque || b.v[1] !== base) this.tb.push((b = { bloque: this.bloque, v: [base, base], t: [t, t] }));
      b.v[1] += xyz.length / 3; b.t[1] += tri.length / 3;
    }
    for (let i = 0; i < xyz.length; i++) this.tv.push(xyz[i]);
    for (let i = 0; i < tri.length; i++) this.tt.push(tri[i] + base);
  }
  triangulo(a, b, c) { this.malla([...a, ...b, ...c], [0, 1, 2]); }
  get vacia() { return !this.p.length && !this.lineas.length && !this.poligonos.length && !this.textos.length && !this.tt.length; }
  cerrar() {
    return {
      nombre: this.nombre, color: this.color, visible: true,
      puntos: { xyz: Float64Array.from(this.p), attr: this.hayAttrP ? this.pa : null },
      lineas: this.lineas, poligonos: this.poligonos, textos: this.textos,
      tin: this.tt.length ? { xyz: Float64Array.from(this.tv), tri: Uint32Array.from(this.tt), ...(this.tb.length && { bloques: this.tb }) } : null,
    };
  }
}

/** Nombre de capa tal como se guarda: el vacío pasa a «(sin nombre)». */
export const nombreCapa = (n) => (n === '' || n == null ? '(sin nombre)' : String(n));

/**
 * Conjunto de capas por nombre, con colores asignados en orden de aparición.
 * bloque: número (desde 1) de la inserción de bloque a la que pertenece lo que se añada, o 0. Queda en las líneas, polígonos y
 * textos ({ bloque }) y, de los puntos de dentro, en `dentro`: [[attr, número]].
 */
export class Capas {
  constructor(colorDe = null) { this.mapa = new Map(); this.colorDe = colorDe; this.bloque = 0; this.dentro = []; }
  de(nombre) {
    nombre = nombreCapa(nombre);
    let c = this.mapa.get(nombre);
    if (!c) {
      const color = (this.colorDe && this.colorDe(nombre)) || PALETA[this.mapa.size % PALETA.length];
      c = new Capa(nombre, color);
      this.mapa.set(nombre, c);
    }
    c.bloque = this.bloque; c.dentro = this.dentro;
    return c;
  }
  cerrar() { return [...this.mapa.values()].filter((c) => !c.vacia).map((c) => c.cerrar()); }
}

/** Número y código de un punto a partir de sus atributos (los mismos campos en pantalla, en la hoja y al exportar). */
export const numeroDe = (attr) => (attr && (attr.punto ?? attr.nombre ?? attr.name ?? attr.id ?? attr.NUMERO)) ?? '';
export const codigoDe = (attr, capa) => (attr && (attr.codigo ?? attr.code ?? attr.CODIGO ?? attr.bloque)) ?? capa;
/** Campos de atributo que se leen como número y como código, en orden de preferencia. */
export const CAMPOS_NUMERO = ['punto', 'nombre', 'name', 'id', 'NUMERO'], CAMPOS_CODIGO = ['codigo', 'code', 'CODIGO'];

/**
 * formato: texto para el usuario (puede cambiar); tipo: clave estable para la lógica ('puntos' en los textos de
 * puntos, también en edición; null en el resto).
 */
export const nuevoArchivo = (nombre, formato, crs, capas, avisos = [], meta = {}, tipo = null) => ({ nombre, formato, tipo, crs: crs || { fam: 'local' }, capas, avisos, meta });

/** Recuento de elementos de una capa, para mostrar. */
export function recuento(c) {
  return { puntos: c.puntos.xyz.length / 3, lineas: c.lineas.length, poligonos: c.poligonos.length, textos: c.textos.length, triangulos: c.tin ? c.tin.tri.length / 3 : 0 };
}

/** Aplica una transformación (x,y)→[x',y'] a todas las coordenadas de una capa (copia). */
export function transformarCapa(capa, f, escala) {
  const t = (a) => { const o = new Float64Array(a.length); for (let i = 0; i < a.length; i += 3) { const r = f(a[i], a[i + 1]); o[i] = r[0]; o[i + 1] = r[1]; o[i + 2] = a[i + 2]; } return o; };
  return {
    ...capa,
    puntos: { xyz: t(capa.puntos.xyz), attr: capa.puntos.attr },
    lineas: capa.lineas.map((l) => ({ ...l, xyz: t(l.xyz), arco: undefined })) /* en otro sistema deja de ser un arco exacto */,
    poligonos: capa.poligonos.map((p) => ({ ...p, anillos: p.anillos.map(t) })),
    textos: capa.textos.map((x) => { const r = f(x.x, x.y); return { ...x, x: r[0], y: r[1], altura: x.altura * escala }; }),
    tin: capa.tin ? { xyz: t(capa.tin.xyz), tri: capa.tin.tri } : null,
  };
}

/** Lista de objetos transferibles (buffers) de un archivo, para postMessage. */
export function transferibles(archivo) {
  const s = new Set();
  const add = (a) => { if (a && a.buffer) s.add(a.buffer); };
  for (const c of archivo.capas) {
    add(c.puntos.xyz);
    c.lineas.forEach((l) => add(l.xyz));
    c.poligonos.forEach((p) => p.anillos.forEach(add));
    if (c.tin) { add(c.tin.xyz); add(c.tin.tri); }
    if (c.malla) add(c.malla.z);
    if (c.imagen) add(c.imagen.rgba);
  }
  return [...s];
}
