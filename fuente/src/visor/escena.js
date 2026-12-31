// Escena three.js: capas del modelo dibujadas en planta (cámara ortogonal) o en 3D (perspectiva).
// Las coordenadas se dibujan restando un origen local (float32 no da precisión con coordenadas UTM).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { cajaElemento, cajaRobusta, cajasDeCapa } from '../nucleo/encuadre.js';
import { aristas, enRect, marcarMovidos, rejillaTriangulos, rejillaVertices } from './rejilla.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

const HIPSO = [[0, [58, 125, 68]], [0.3, [167, 201, 87]], [0.55, [242, 232, 160]], [0.8, [194, 149, 93]], [1, [140, 109, 70]]];
function hipso(t) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < HIPSO.length; i++) if (t <= HIPSO[i][0]) {
    const [t0, a] = HIPSO[i - 1], [t1, b] = HIPSO[i], k = (t - t0) / (t1 - t0 || 1);
    return a.map((v, j) => (v + (b[j] - v) * k) / 255);
  }
  return HIPSO[HIPSO.length - 1][1].map((v) => v / 255);
}

const zRel = (z, oz) => (isFinite(z) ? z - oz : 0); // cota en el dibujo (0 si no tiene)

let texturaPunto = null;
function circulo() {
  if (texturaPunto) return texturaPunto;
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(16, 16, 13, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.35)'; g.stroke();
  texturaPunto = new THREE.CanvasTexture(c);
  return texturaPunto;
}

// banderita (⚑) de las anotaciones de campo: el pie del mástil queda en el centro de la textura, que es donde cae
// el punto; el banderín va arriba a la derecha. Se dibuja en blanco y el material la tiñe con el color de la capa.
const BANDERA = { px: 40, banderin: [0.23, -0.29] }; // tamaño en pantalla (px) y centro del banderín respecto al punto (× px)
let texturaBandera = null;
function bandera() {
  if (texturaBandera) return texturaBandera;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.lineJoin = 'round';
  const forma = () => { // banderín con la punta escotada, como ⚑
    g.beginPath(); g.moveTo(33, 5); g.lineTo(60, 5); g.lineTo(52, 13.5); g.lineTo(60, 22); g.lineTo(33, 22); g.closePath();
  };
  g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 6; forma(); g.stroke();
  g.beginPath(); g.moveTo(32, 32); g.lineTo(32, 4); g.stroke();
  g.fillStyle = '#fff'; forma(); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(32, 31); g.lineTo(32, 4); g.stroke();
  g.beginPath(); g.arc(32, 32, 3.2, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = 'rgba(0,0,0,0.55)'; g.stroke();
  texturaBandera = new THREE.CanvasTexture(c);
  return texturaBandera;
}

export class Visor {
  constructor(contenedor, eventos = {}) {
    this.cont = contenedor;
    this.ev = eventos;
    this.relleno = 0.22; // opacidad del relleno de los polígonos
    this.vel = { giro: 0.5, zoom: 0.5 }; // velocidad del giro y del zoom (1 = la de fábrica de OrbitControls)
    this.render3 = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
    this.render3.setPixelRatio(Math.min(devicePixelRatio, 2));
    contenedor.appendChild(this.render3.domElement);
    this.sup = document.createElement('canvas'); // capa 2D para textos y etiquetas
    this.sup.className = 'superpuesto';
    contenedor.appendChild(this.sup);
    this.ctx = this.sup.getContext('2d');

    this.escena = new THREE.Scene();
    this.escena.background = new THREE.Color(0xf7f8fa);
    this.escena.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
    const sol = new THREE.DirectionalLight(0xffffff, 1.4); sol.position.set(-0.5, 0.7, 1.5); this.escena.add(sol);
    this.raiz = new THREE.Group(); this.escena.add(this.raiz);       // datos (escala Z = exageración)
    this.grupoFondo = new THREE.Group(); this.escena.add(this.grupoFondo);
    this.resalte = new THREE.Group(); this.raiz.add(this.resalte);
    this.capas = new Map(); // clave → { grupo, datos }
    this.origen = [0, 0, 0];
    this.exag = 1;
    this.es3d = false;

    this.camP = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e7, 1e7);
    this.camP.position.set(0, 0, 1e5); this.camP.up.set(0, 1, 0); this.camP.lookAt(0, 0, 0);
    this.camD = new THREE.PerspectiveCamera(45, 1, 0.5, 5e6);
    this.cam = this.camP;
    this.crearControles();
    this.pendiente = false;
    new ResizeObserver(() => this.redimensionar()).observe(contenedor);
    this.redimensionar();

    // ratón: clic (identificar), movimiento (coordenadas)
    let abajo = null, arrastre = null; // arrastre: elemento que se mueve con el ratón, en vez de la vista
    const el = this.render3.domElement;
    const soltar = (x, y) => { if (!arrastre) return false; const a = arrastre; arrastre = null; this.ctl.enabled = true; if (a.movido) this.ev.soltar?.(x, y); return a.movido; };
    // antes que los controles de la vista (captura): si se arrastra un elemento, la vista no se mueve
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0 || arrastre) return;
      const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (!this.ev.arrastrable?.(x, y)) return;
      arrastre = { x, y, movido: false }; this.ctl.enabled = false; el.setPointerCapture(e.pointerId);
    }, true);
    // si se interrumpe, se queda como estaba
    for (const t of ['pointercancel', 'lostpointercapture']) el.addEventListener(t, () => { if (soltar(null, null)) abajo = null; });
    el.addEventListener('pointerdown', (e) => { abajo = e.isPrimary ? [e.clientX, e.clientY] : null; }); // con dos dedos no hay toque
    el.addEventListener('pointerup', (e) => {
      const q = el.getBoundingClientRect();
      if (soltar(e.clientX - q.left, e.clientY - q.top)) { abajo = null; return; }
      if (abajo && Math.hypot(e.clientX - abajo[0], e.clientY - abajo[1]) < (e.pointerType === 'touch' ? 10 : 4) && e.button === 0) { const r = el.getBoundingClientRect(); this.ev.clic?.(e.clientX - r.left, e.clientY - r.top); }
      abajo = null;
    });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (arrastre && !(e.buttons & 1)) { soltar(x, y); abajo = null; } // soltado con otro botón aún pulsado: no llega pointerup
      if (arrastre && !arrastre.movido && Math.hypot(x - arrastre.x, y - arrastre.y) >= 4) { arrastre.movido = true; this.ev.arrastrar?.(arrastre.x, arrastre.y); }
      this.ev.movimiento?.(x, y);
    });
    el.addEventListener('dblclick', (e) => { const r = el.getBoundingClientRect(); if (this.ev.doble?.(e.clientX - r.left, e.clientY - r.top) !== true) this.ajustar(); });
  }

  crearControles() {
    this.ctl?.dispose();
    const c = new OrbitControls(this.cam, this.render3.domElement);
    c.screenSpacePanning = true;
    c.zoomToCursor = true;
    c.rotateSpeed = this.vel.giro; c.zoomSpeed = this.vel.zoom;
    c.enableRotate = this.es3d;
    c.mouseButtons = { LEFT: this.es3d ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    c.touches = { ONE: this.es3d ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    c.addEventListener('change', () => { this.pintar(); this.ev.vista?.(); });
    this.ctl = c;
  }

  get ancho() { return this.cont.clientWidth || 1; }
  get alto() { return this.cont.clientHeight || 1; }

  redimensionar() {
    const w = this.ancho, h = this.alto, dpr = Math.min(devicePixelRatio, 2);
    this.render3.setSize(w, h, false);
    this.sup.width = Math.round(w * dpr); this.sup.height = Math.round(h * dpr);
    this.sup.style.width = w + 'px'; this.sup.style.height = h + 'px';
    const asp = w / h, medio = (this.camP.top - this.camP.bottom) / 2 || 100;
    Object.assign(this.camP, { left: -medio * asp, right: medio * asp, top: medio, bottom: -medio });
    this.camP.updateProjectionMatrix();
    this.camD.aspect = asp; this.camD.updateProjectionMatrix();
    this.pintar(); this.ev.vista?.();
  }

  pintar() {
    if (this.pendiente) return;
    this.pendiente = true;
    requestAnimationFrame(() => {
      this.pendiente = false;
      this.render3.render(this.escena, this.cam);
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.sup.width, this.sup.height);
      const dpr = this.sup.width / this.ancho;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.ev.superponer?.(this.ctx);
    });
  }

  // ---------- capas ----------
  /** Dibuja una capa. xyzVista: función que da las coordenadas de la capa en el sistema de la vista. */
  ponerCapa(clave, capa, aVista) {
    this.quitarCapa(clave);
    const [ox, oy, oz] = this.origen;
    // única regla para pasar un vértice al dibujo (la usan también las cajas y actualizarPuntos)
    const plano = (x, y) => { const q = aVista ? aVista(x, y) : [x, y]; return [q[0] - ox, q[1] - oy]; };
    const rel = (a) => {
      const o = new Float32Array(a.length);
      for (let i = 0; i < a.length; i += 3) {
        const p = plano(a[i], a[i + 1]);
        o[i] = p[0]; o[i + 1] = p[1]; o[i + 2] = zRel(a[i + 2], oz);
      }
      return o;
    };
    const color = new THREE.Color(capa.color);
    const grupo = new THREE.Group();
    const datos = { aVista, plano, rej: {}, puntos: null, segs: null, dueñoSeg: null, contornos: null, dueñoCont: null, anillos: [], textos: [], tin: null };

    if (capa.puntos.xyz.length) {
      const p = rel(capa.puntos.xyz);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const flag = capa.simbolo === 'bandera';
      const m = new THREE.PointsMaterial({ color, size: flag ? BANDERA.px : 7, sizeAttenuation: false, map: flag ? bandera() : circulo(), alphaTest: 0.4, transparent: true, depthTest: this.es3d });
      const o = new THREE.Points(g, m); o.renderOrder = flag ? 4 : 3; grupo.add(o);
      datos.puntos = p; datos.bandera = flag;
    }
    const segmentos = (lista, cerrar, rels = null) => {
      let n = 0;
      for (const l of lista) n += (l.xyz.length / 3 - 1) + (cerrar(l) ? 1 : 0);
      // v: vértice de origen de cada extremo, para devolver al enganchar la coordenada original en doble precisión
      const s = new Float32Array(n * 6), d = new Uint32Array(n), v = new Uint32Array(n * 2);
      let k = 0;
      lista.forEach((l, idx) => {
        const r = rels ? rels[idx] : rel(l.xyz), m = r.length / 3;
        const tramo = (i, j) => { s.set(r.subarray(i * 3, i * 3 + 3), k * 6); s.set(r.subarray(j * 3, j * 3 + 3), k * 6 + 3); v[k * 2] = i; v[k * 2 + 1] = j; d[k++] = idx; };
        for (let i = 0; i < m - 1; i++) tramo(i, i + 1);
        if (cerrar(l) && m > 2) tramo(m - 1, 0);
      });
      return [s, d, v];
    };
    if (capa.lineas.length) {
      const [s, d, v] = segmentos(capa.lineas, (l) => l.cerrada);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(s, 3));
      const o = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, depthTest: this.es3d })); o.renderOrder = 2; grupo.add(o);
      datos.segs = s; datos.dueñoSeg = d; datos.vertSeg = v;
    }
    if (capa.poligonos.length) {
      const anillos = [], rels = [];
      datos.anillos = capa.poligonos.map((p, idx) => p.anillos.map((r) => { const q = rel(r); anillos.push({ xyz: r, cerrada: true, idx }); rels.push(q); return q; }));
      const [s, d0, vc] = segmentos(anillos, () => true, rels);
      const d = d0.map((i) => anillos[i].idx);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(s, 3));
      const o = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, depthTest: this.es3d })); o.renderOrder = 2; grupo.add(o);
      datos.contornos = s; datos.dueñoCont = d; datos.vertCont = vc; datos.anilloCont = d0; datos.anillosXyz = anillos.map((a) => a.xyz);
      // relleno translúcido
      const pos = [], idx = [];
      for (const anis of datos.anillos) {
        const v2 = (r) => { const v = []; for (let i = 0; i < r.length - 3; i += 3) v.push(new THREE.Vector2(r[i], r[i + 1])); return v; };
        const ext = v2(anis[0]), huecos = anis.slice(1).map(v2);
        if (ext.length < 3) continue;
        let tri;
        try { tri = THREE.ShapeUtils.triangulateShape(ext, huecos); } catch { continue; }
        const base = pos.length / 3, todos = [...ext, ...huecos.flat()];
        const z = anis[0][2];
        todos.forEach((v) => pos.push(v.x, v.y, z));
        tri.forEach((t) => idx.push(base + t[0], base + t[1], base + t[2]));
      }
      if (idx.length) {
        const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g2.setIndex(idx);
        const o2 = new THREE.Mesh(g2, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: this.relleno, side: THREE.DoubleSide, depthWrite: false, depthTest: this.es3d }));
        o2.renderOrder = 1; o2.userData.relleno = true; o2.visible = this.relleno > 0; grupo.add(o2);
      }
    }
    if (capa.tin) {
      const p = rel(capa.tin.xyz);
      let zmin = Infinity, zmax = -Infinity;
      for (let i = 2; i < p.length; i += 3) { if (p[i] < zmin) zmin = p[i]; if (p[i] > zmax) zmax = p[i]; }
      const col = new Float32Array(p.length);
      for (let i = 0; i < p.length; i += 3) col.set(hipso((p[i + 2] - zmin) / (zmax - zmin || 1)), i);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setIndex(new THREE.BufferAttribute(capa.tin.tri, 1));
      g.computeVertexNormals();
      const malla = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
      malla.renderOrder = 0; grupo.add(malla);
      if (capa.tin.tri.length / 3 <= 400000 && !capa.malla) { // en una malla regular las aristas solo emborronan
        const ga = new THREE.BufferGeometry(); ga.setAttribute('position', new THREE.BufferAttribute(aristas(p, capa.tin.tri), 3));
        grupo.add(new THREE.LineSegments(ga, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.3 })));
      }
      datos.tin = malla;
    }
    if (capa.imagen) {
      // ortofoto: textura sobre una malla de 16 × 16 para seguir la reproyección a la vista; va de fondo
      const im = capa.imagen, [x0, y0, x1, y1] = im.caja, N = 16;
      const pos = new Float32Array((N + 1) * (N + 1) * 3), uv = new Float32Array((N + 1) * (N + 1) * 2), ind = [];
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
        const u = i / N, t = j / N, k = j * (N + 1) + i;
        const p = aVista ? aVista(x0 + u * (x1 - x0), y1 - t * (y1 - y0)) : [x0 + u * (x1 - x0), y1 - t * (y1 - y0)];
        pos.set([p[0] - ox, p[1] - oy, 0], k * 3); uv.set([u, t], k * 2);
        if (i < N && j < N) ind.push(k, k + N + 1, k + 1, k + 1, k + N + 1, k + N + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(ind);
      // la fila 0 de la imagen es la de arriba: v = 0 en el borde norte
      const tex = new THREE.DataTexture(im.rgba, im.ancho, im.alto, THREE.RGBAFormat);
      tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = this.render3.capabilities.getMaxAnisotropy?.() || 1; tex.needsUpdate = true;
      const o = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, depthTest: false, depthWrite: false, alphaTest: im.transparente ? 0.5 : 0 }) /* sin dato: se descarta, sin pasar a la cola de transparentes (taparía el dibujo) */);
      o.renderOrder = -9; o.userData.imagen = true; grupo.add(o);
      datos.imagen = o;
    }
    if (capa.textos.length) {
      datos.textos = capa.textos.map((t) => { const q = plano(t.x, t.y); return { x: q[0], y: q[1], z: zRel(t.z, oz), t, lineas: String(t.texto).split('\n') }; });
    }
    // caja de cada elemento, en coordenadas de la escena, para encuadrar sin los elementos sueltos
    datos.cajas = cajasDeCapa(capa, (datos.aCaja = (x, y, z) => { const q = plano(x, y); return [q[0], q[1], z - oz]; }));
    grupo.visible = capa.visible;
    this.raiz.add(grupo);
    this.capas.set(clave, { grupo, datos, capa });
    this.pintar();
  }

  /**
   * Pone al día en el dibujo los puntos indicados de una capa ya dibujada, tras cambiarlos en su sitio en
   * capa.puntos.xyz (mismo resultado que volver a dibujarla). false si la capa no está dibujada con esos puntos.
   */
  actualizarPuntos(clave, indices) {
    const c = this.capas.get(clave), d = c?.datos;
    const a = c?.capa.puntos.xyz, pts = d?.puntos, obj = c?.grupo.children.find((o) => o.isPoints);
    if (!pts || !obj || pts.length !== a.length || obj.geometry.attributes.position.array !== pts) return false;
    const oz = this.origen[2], g = obj.geometry, pos = g.attributes.position, pocos = indices.length < 1000, v = new THREE.Vector3();
    // con muchos se sube el array entero: sin rangos pendientes de otro cambio anterior aún sin pintar
    if (!pocos) pos.clearUpdateRanges();
    for (const i of indices) {
      const k = i * 3, q = d.plano(a[k], a[k + 1]);
      pts[k] = q[0]; pts[k + 1] = q[1]; pts[k + 2] = zRel(a[k + 2], oz);
      cajaElemento(a.subarray(k, k + 3), d.aCaja, d.cajas, i * 6);
      if (pocos) pos.addUpdateRange(k, 3);
      // la esfera y la caja envolventes solo crecen (para no dejar de pintar un punto que sale de ellas)
      v.fromArray(pts, k); g.boundingSphere?.expandByPoint(v); g.boundingBox?.expandByPoint(v);
    }
    pos.needsUpdate = true;
    marcarMovidos(d.rej.puntos, indices); // la rejilla del enganche mira aparte los puntos movidos
    this.pintar();
    return true;
  }

  quitarCapa(clave) {
    const c = this.capas.get(clave);
    if (!c) return;
    this.raiz.remove(c.grupo);
    c.grupo.traverse((o) => { o.geometry?.dispose(); if (o.material && o.material.map !== texturaPunto) o.material.map?.dispose?.(); o.material?.dispose?.(); });
    this.capas.delete(clave);
    this.pintar();
  }
  limpiar() { for (const k of [...this.capas.keys()]) this.quitarCapa(k); this.quitarResalte(); }

  visible(clave, v) { const c = this.capas.get(clave); if (c) { c.grupo.visible = v; this.pintar(); } }
  color(clave, hex) {
    const c = this.capas.get(clave); if (!c) return;
    c.grupo.traverse((o) => { if (o.material && !o.material.vertexColors) o.material.color.set(hex); });
    this.pintar();
  }

  // ---------- vista ----------
  modo3d(si) {
    this.es3d = si;
    this.cam = si ? this.camD : this.camP;
    // en planta, puntos y líneas se dibujan siempre por encima de las superficies
    this.raiz.traverse((o) => { if ((o.isPoints || o.isLineSegments || (o.isMesh && !o.material.vertexColors)) && o.parent !== this.resalte) o.material.depthTest = si; });
    this.crearControles();
    this.ajustar();
  }
  exagerar(k) { this.exag = k; this.raiz.scale.z = k; if (this.es3d) this.ajustar(); else this.pintar(); }

  /** Caja de las capas visibles (o de las indicadas) sin los elementos sueltos lejanos. */
  caja(claves = null) {
    const b = new THREE.Box3(), listas = [];
    for (const [k, { grupo, datos }] of this.capas) if ((claves ? claves.includes(k) : grupo.visible)) listas.push(datos.cajas);
    const c = cajaRobusta(listas).caja;
    if (c) b.set(new THREE.Vector3(c[0], c[1], c[2] * this.exag), new THREE.Vector3(c[3], c[4], c[5] * this.exag));
    return b;
  }
  /** Encuadra solo las capas indicadas. */
  ajustarA(claves) { const b = this.caja(claves); if (!b.isEmpty()) this.ajustar(b); }
  ajustar(caja) {
    const b = caja || this.caja();
    if (b.isEmpty()) { this.pintar(); return; }
    const c = b.getCenter(new THREE.Vector3()), t = b.getSize(new THREE.Vector3());
    const asp = this.ancho / this.alto;
    if (!this.es3d) {
      const medio = Math.max(t.x / asp, t.y, 1e-3) * 0.55;
      Object.assign(this.camP, { left: -medio * asp, right: medio * asp, top: medio, bottom: -medio, zoom: 1 });
      this.camP.position.set(c.x, c.y, 1e5); this.camP.up.set(0, 1, 0); this.camP.lookAt(c.x, c.y, 0);
      this.camP.updateProjectionMatrix();
      this.ctl.target.set(c.x, c.y, 0);
    } else {
      // distancia a la que la esfera envolvente cabe entera en el campo de visión (vertical y horizontal)
      const radio = Math.max(t.length() / 2, 0.5);
      const medioV = THREE.MathUtils.degToRad(this.camD.fov / 2), medioH = Math.atan(Math.tan(medioV) * asp);
      const r = radio / Math.sin(Math.min(medioV, medioH)) * 1.05;
      const dir = new THREE.Vector3(-0.45, -0.7, 0.55).normalize();
      this.camD.position.copy(c).addScaledVector(dir, r);
      this.camD.near = r / 1000; this.camD.far = r * 100; this.camD.updateProjectionMatrix();
      this.ctl.target.copy(c);
    }
    this.ctl.update();
    this.pintar(); this.ev.vista?.();
  }
  /** Encuadra un rectángulo en planta (relativo al origen). */
  ajustarRect(x0, y0, x1, y1) { this.ajustar(new THREE.Box3(new THREE.Vector3(x0, y0, 0), new THREE.Vector3(x1, y1, 0))); }
  /** Mueve las cámaras sin cambiar lo que se ve, cuando cambia el origen (lo que se veía en rel ahora está en rel + d). */
  trasladar(dx, dy, dz = 0) {
    const d = new THREE.Vector3(dx, dy, dz * this.exag);
    this.camP.position.add(d); this.camD.position.add(d); this.ctl.target.add(d); this.ctl.update(); this.pintar();
  }
  /** Centra la vista en un punto (relativo) sin cambiar el zoom. */
  centrar(x, y, z = 0) {
    const d = new THREE.Vector3(x, y, z * this.exag).sub(this.ctl.target);
    this.cam.position.add(d); this.ctl.target.add(d); this.ctl.update(); this.pintar(); this.ev.vista?.();
  }

  /** Píxeles por metro en 3D a la distancia de un punto (relativo). */
  pxPorMetro(x, y, z) {
    const d = new THREE.Vector3(x, y, z * this.exag).distanceTo(this.camD.position) || 1;
    return this.alto / 2 / (d * Math.tan(THREE.MathUtils.degToRad(this.camD.fov / 2)));
  }
  /** Metros por píxel en planta. */
  escalaPlanta() { return (this.camP.right - this.camP.left) / this.camP.zoom / this.ancho; }
  /** Caja visible en planta, relativa al origen: [xmin, ymin, xmax, ymax]. */
  cajaPlanta() {
    const c = this.camP, hw = (c.right - c.left) / 2 / c.zoom, hh = (c.top - c.bottom) / 2 / c.zoom;
    return [c.position.x - hw, c.position.y - hh, c.position.x + hw, c.position.y + hh];
  }
  /** Píxel → coordenadas relativas en planta. */
  pantallaAPlanta(px, py) {
    const b = this.cajaPlanta();
    return [b[0] + (px / this.ancho) * (b[2] - b[0]), b[3] - (py / this.alto) * (b[3] - b[1])];
  }

  /** Función (x, y, z) → [px, py, profundidad], o null detrás de la cámara (en planta la profundidad es siempre 1). */
  matrizPantalla() {
    this.cam.updateMatrixWorld(); this.raiz.updateMatrixWorld();
    const m = new THREE.Matrix4().multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse).multiply(this.raiz.matrixWorld);
    const e = m.elements, w = this.ancho, h = this.alto;
    return (x, y, z) => {
      const cw = e[3] * x + e[7] * y + e[11] * z + e[15];
      if (cw <= 0) return null;
      const cx = (e[0] * x + e[4] * y + e[8] * z + e[12]) / cw, cy = (e[1] * x + e[5] * y + e[9] * z + e[13]) / cw;
      return [(cx + 1) / 2 * w, (1 - cy) / 2 * h, cw];
    };
  }

  /** Igual, con coordenadas absolutas [x, y, z]; una cota desconocida se ve en la 0 del dibujo. */
  pantallaAbs() { const o = this.origen, P = this.matrizPantalla(); return (p) => P(p[0] - o[0], p[1] - o[1], isFinite(p[2]) ? p[2] - o[2] : 0); }

  /**
   * Elemento más cercano al píxel: { clave, tipo, indice, rel: [x,y,z] } o null.
   * filtro: { tipos: ['linea', …], claves: Set de capas }, para buscar solo entre esos (sin superficies ni rellenos).
   */
  identificar(px, py, tol = 8, filtro = null) {
    const P = this.matrizPantalla();
    let mejor = null, dmin = tol;
    const vale = (tipo) => !filtro?.tipos || filtro.tipos.includes(tipo);
    const proponer = (clave, tipo, indice, d, rel) => { if (d <= dmin) { dmin = d; mejor = { clave, tipo, indice, rel }; } };
    for (const [clave, { grupo, datos }] of this.capas) {
      if (!grupo.visible || (filtro?.claves && !filtro.claves.has(clave))) continue;
      const pts = vale('punto') && datos.puntos;
      if (pts) for (let i = 0; i < pts.length; i += 3) {
        const s = P(pts[i], pts[i + 1], pts[i + 2]); if (!s) continue;
        let d = Math.hypot(s[0] - px, s[1] - py);
        // en una banderita vale tocar también el banderín, no solo el pie del mástil
        if (datos.bandera) d = Math.min(d, Math.max(0, Math.hypot(s[0] + BANDERA.banderin[0] * BANDERA.px - px, s[1] + BANDERA.banderin[1] * BANDERA.px - py) - 5));
        if (d < dmin) proponer(clave, 'punto', i / 3, d - 0.5, [pts[i], pts[i + 1], pts[i + 2]]);
      }
      if (vale('texto')) datos.textos.forEach((t, i) => { const s = P(t.x, t.y, t.z); if (s) { const d = Math.hypot(s[0] - px, s[1] - py); if (d < dmin) proponer(clave, 'texto', i, d, [t.x, t.y, t.z]); } });
      for (const [segs, dueño, tipo] of [[datos.segs, datos.dueñoSeg, 'linea'], [datos.contornos, datos.dueñoCont, 'poligono']]) {
        if (!segs || !vale(tipo)) continue;
        for (let k = 0; k < segs.length; k += 6) {
          const a = P(segs[k], segs[k + 1], segs[k + 2]), b = P(segs[k + 3], segs[k + 4], segs[k + 5]);
          if (!a || !b) continue;
          const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
          const t = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
          const d = Math.hypot(a[0] + t * dx - px, a[1] + t * dy - py);
          if (!(d < dmin)) continue;
          const f = t * a[2] / ((1 - t) * b[2] + t * a[2]); // en perspectiva, la mitad en pantalla no es la mitad del tramo
          proponer(clave, tipo, dueño[k / 6], d + 1, [segs[k] + f * (segs[k + 3] - segs[k]), segs[k + 1] + f * (segs[k + 4] - segs[k + 1]), segs[k + 2] + f * (segs[k + 5] - segs[k + 2])]);
        }
      }
    }
    if (mejor || filtro) return mejor;
    // superficies (rayo) y rellenos de polígonos (en planta)
    const hit = this.rayoTin(px, py);
    if (hit) return hit;
    if (!this.es3d && this.relleno > 0) { // sin relleno, un clic dentro de un polígono no lo elige (solo su contorno)
      const [x, y] = this.pantallaAPlanta(px, py);
      for (const [clave, { grupo, datos }] of this.capas) {
        if (!grupo.visible) continue;
        for (let i = datos.anillos.length - 1; i >= 0; i--) if (dentro(datos.anillos[i], x, y)) return { clave, tipo: 'poligono', indice: i, rel: [x, y, 0] };
      }
    }
    return null;
  }
  /**
   * Punto o vértice visible más cercano al píxel (puntos, vértices de líneas y polígonos, vértices de
   * superficies): { rel: [x,y,z], abs: [x,y,z], tipo, clave } o null. Para enganchar mediciones.
   * rel es la coordenada del dibujo (float32, relativa al origen); abs, la original del archivo en doble precisión y en
   * el sistema de la vista (cota NaN si no la tiene), para medir sin perder decimales.
   */
  enganchar(px, py, tol = 10, maxVert = 3e6) {
    const P = this.matrizPantalla();
    // en planta solo se miran los vértices de las celdas de la rejilla que caen a menos de tol píxeles del cursor
    let rect = null;
    if (!this.es3d) { const [x, y] = this.pantallaAPlanta(px, py), r = tol * this.escalaPlanta() * 1.01; rect = [x - r, y - r, x + r, y + r]; }
    const listas = [];
    let n = 0;
    for (const [clave, { grupo, datos, capa }] of this.capas) {
      if (!grupo.visible) continue;
      const cerca = (nombre, a) => { // índices (× 3) de a que hay que mirar, o null si hay que mirarlos todos
        if (!a) return [];
        if (rect) {
          if (datos.rej[nombre] === undefined) datos.rej[nombre] = rejillaVertices(a);
          const r = datos.rej[nombre], l = [];
          if (!r) return l;
          if (enRect(r, rect[0], rect[1], rect[2], rect[3], (i) => l.push(i * 3))) return l;
        }
        return null;
      };
      const item = (nombre, a) => { const l = cerca(nombre, a); n += l ? l.length : a.length / 3; return l; };
      listas.push({ clave, datos, capa,
        puntos: datos.puntos && item('puntos', datos.puntos), segs: datos.segs && item('segs', datos.segs),
        contornos: datos.contornos && item('contornos', datos.contornos), tin: datos.tin && item('tin', datos.tin.geometry.attributes.position.array) });
    }
    if (n > maxVert) return null;
    let mejor = null, dmin = tol;
    let orig = null; // (índice) → coordenadas originales del ganador
    for (const { clave, datos, capa, ...cand } of listas) {
      const mirar = (a, tipo, original, l) => {
        if (!a) return;
        const m = l ? l.length : a.length / 3;
        for (let j = 0; j < m; j++) {
          const i = l ? l[j] : j * 3;
          const s = P(a[i], a[i + 1], a[i + 2]); if (!s) continue;
          const d = Math.hypot(s[0] - px, s[1] - py);
          if (d < dmin) { dmin = d; mejor = { rel: [a[i], a[i + 1], a[i + 2]], tipo, clave }; orig = { i, original, aVista: datos.aVista }; }
        }
      };
      // extremo e (0 o 1) del segmento k → vértice de la lista de coordenadas de origen
      const deSeg = (lista, vert) => (i) => { const k = Math.floor(i / 6), j = vert[k * 2 + (i % 6) / 3] * 3, xyz = lista(k); return [xyz[j], xyz[j + 1], xyz[j + 2]]; };
      const xyzDe = (xyz) => (i) => [xyz[i], xyz[i + 1], xyz[i + 2]];
      mirar(datos.puntos, 'punto', xyzDe(capa.puntos.xyz), cand.puntos);
      if (datos.segs) mirar(datos.segs, 'vértice', deSeg((k) => capa.lineas[datos.dueñoSeg[k]].xyz, datos.vertSeg), cand.segs);
      if (datos.contornos) mirar(datos.contornos, 'vértice', deSeg((k) => datos.anillosXyz[datos.anilloCont[k]], datos.vertCont), cand.contornos);
      if (datos.tin) mirar(datos.tin.geometry.attributes.position.array, 'vértice de superficie', xyzDe(capa.tin.xyz), cand.tin);
    }
    if (mejor) {
      const [x, y, z] = orig.original(orig.i), q = orig.aVista ? orig.aVista(x, y) : [x, y];
      mejor.abs = [q[0], q[1], isFinite(z) ? z : NaN];
    }
    return mejor;
  }
  rayoTin(px, py, maxTri = Infinity) {
    if (!this.es3d) return this.superficieEn(...this.pantallaAPlanta(px, py));
    const mallas = this.mallas();
    if (!mallas.length || mallas.reduce((n, [, m]) => n + m.geometry.index.count / 3, 0) > maxTri) return null;
    const r = this.rayo ??= new THREE.Raycaster();
    r.setFromCamera(new THREE.Vector2(px / this.ancho * 2 - 1, -(py / this.alto) * 2 + 1), this.cam);
    let mejor = null;
    for (const [clave, m] of mallas) {
      const h = r.intersectObject(m, false)[0];
      if (h && (!mejor || h.distance < mejor.d)) {
        const p = this.raiz.worldToLocal(h.point.clone());
        mejor = { d: h.distance, clave, tipo: 'tin', indice: h.faceIndex, rel: [p.x, p.y, p.z] };
      }
    }
    return mejor;
  }

  /** Superficies visibles: [clave, malla, datos]. */
  mallas() { return [...this.capas].filter(([, { grupo, datos }]) => grupo.visible && datos.tin).map(([clave, { datos }]) => [clave, datos.tin, datos]); }

  /** Como rayoTin, en vertical por un punto (relativo al origen): el triángulo más alto que lo contiene, con una rejilla. */
  superficieEn(x, y) {
    let mejor = null;
    for (const [clave, m, datos] of this.mallas()) {
      const g = m.geometry, p = g.attributes.position.array, tri = g.index.array;
      if (datos.rej.tri === undefined) datos.rej.tri = rejillaTriangulos(p, tri);
      if (!datos.rej.tri) continue;
      const mirar = (t) => {
        const a = tri[t * 3] * 3, b = tri[t * 3 + 1] * 3, c = tri[t * 3 + 2] * 3;
        const ax = p[a], ay = p[a + 1], bx = p[b], by = p[b + 1], cx = p[c], cy = p[c + 1];
        const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
        if (!d) return;
        const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, l3 = 1 - l1 - l2;
        const e = -1e-9;
        if (l1 < e || l2 < e || l3 < e) return;
        const z = l1 * p[a + 2] + l2 * p[b + 2] + l3 * p[c + 2];
        if (!mejor || z > mejor.rel[2]) mejor = { d: this.camP.position.z - z * this.exag, clave, tipo: 'tin', indice: t, rel: [x, y, z] };
      };
      if (!enRect(datos.rej.tri, x, y, x, y, mirar)) for (let t = 0; t < tri.length / 3; t++) mirar(t);
    }
    return mejor;
  }

  // ---------- resalte ----------
  quitarResalte() {
    for (const o of [...this.resalte.children]) { this.resalte.remove(o); o.geometry.dispose(); o.material.dispose(); }
    this.pintar();
  }
  /** Resalta una línea dada en coordenadas absolutas de la vista y, si se da, un punto (relativo al origen). */
  resaltarLinea(xyz, cerrada, punto = null) {
    const o = this.origen, n = xyz.length / 3, segs = [];
    const rel = (i) => { segs.push(xyz[i * 3] - o[0], xyz[i * 3 + 1] - o[1], zRel(xyz[i * 3 + 2], o[2])); };
    for (let i = 0; i < (cerrada ? n : n - 1); i++) { rel(i); rel((i + 1) % n); }
    this.resaltar(punto, segs);
  }
  resaltar(puntosRel, segsRel) {
    this.quitarResalte();
    if (puntosRel?.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(puntosRel, 3));
      const o = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xff6a00, size: 13, sizeAttenuation: false, map: circulo(), alphaTest: 0.4, transparent: true, depthTest: false }));
      o.renderOrder = 10; this.resalte.add(o);
    }
    if (segsRel?.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(segsRel, 3));
      const o = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xff6a00, depthTest: false }));
      o.renderOrder = 10; this.resalte.add(o);
    }
    this.pintar();
  }

  /** Imagen de la vista actual (dibujo, fondo y textos) a k veces su tamaño en pantalla: un lienzo 2D. */
  captura(k = 1) {
    const w = this.ancho, h = this.alto, dpr = this.render3.getPixelRatio();
    const max = Math.min(this.render3.capabilities.maxTextureSize || 8192, 8192);
    k = Math.max(0.25, Math.min(k, max / w, max / h));
    const W = Math.round(w * k), H = Math.round(h * k);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    try {
      // el lienzo WebGL se lee en la misma tarea en que se pinta (no hace falta preserveDrawingBuffer)
      this.render3.setPixelRatio(1); this.render3.setSize(W, H, false);
      this.render3.render(this.escena, this.cam);
      ctx.drawImage(this.render3.domElement, 0, 0);
    } finally {
      this.render3.setPixelRatio(dpr); this.render3.setSize(w, h, false);
    }
    ctx.setTransform(k, 0, 0, k, 0, 0);
    this.ev.superponer?.(ctx);
    this.pintar();
    return c;
  }

  // ---------- fondo ----------
  ponerFondo(lienzo, cajaRel, opacidad) {
    for (const o of [...this.grupoFondo.children]) { this.grupoFondo.remove(o); o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); }
    if (lienzo) {
      const tex = new THREE.CanvasTexture(lienzo); tex.colorSpace = THREE.SRGBColorSpace;
      const [x0, y0, x1, y1] = cajaRel;
      const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
      const m = new THREE.MeshBasicMaterial({ map: tex, transparent: opacidad < 1, opacity: opacidad, depthTest: false, depthWrite: false });
      const o = new THREE.Mesh(g, m);
      const b = this.caja();
      o.position.set((x0 + x1) / 2, (y0 + y1) / 2, b.isEmpty() ? 0 : b.min.z / (this.exag || 1) - 0.01);
      o.renderOrder = -10;
      this.grupoFondo.add(o);
    }
    this.grupoFondo.scale.z = this.exag;
    this.pintar();
  }
  /** Velocidad del giro y del zoom: { giro, zoom }, 1 = la de fábrica. */
  velocidad(v) {
    Object.assign(this.vel, v);
    if (this.ctl) { this.ctl.rotateSpeed = this.vel.giro; this.ctl.zoomSpeed = this.vel.zoom; }
  }

  /** Opacidad del relleno de todos los polígonos (0 = sin relleno, solo el contorno). */
  opacidadRelleno(v) {
    this.relleno = v;
    for (const { grupo } of this.capas.values()) grupo.traverse((o) => { if (o.userData.relleno) { o.material.opacity = v; o.visible = v > 0; } });
    this.pintar();
  }
  opacidadFondo(v) { for (const o of this.grupoFondo.children) { o.material.opacity = v; o.material.transparent = v < 1; o.material.needsUpdate = true; } this.pintar(); }
}

function dentro(anillos, x, y) {
  let ins = false;
  for (const r of anillos) for (let i = 0, j = r.length - 3; i < r.length; j = i, i += 3) {
    const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
    if (((yi > y) !== (yj > y)) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
