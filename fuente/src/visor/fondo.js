// Mapas de fondo (lógica de NoteCAD): WMS del IGN directamente en UTM ETRS89 (España, husos 28-31 N)
// y teselas XYZ (OpenStreetMap, CARTO con clave propia o una URL personalizada) reproyectadas al sistema
// de la vista. Encima, opcionalmente, las parcelas del Catastro (WMS INSPIRE, transparente).
// Se piden solo para la vista actual. Las claves y la URL personalizada se guardan solo en este navegador.
import { aGeo, esProyectado } from '../nucleo/crs.js';

export const FONDOS = {
  base: { nombre: 'IGN Base', wms: 'https://www.ign.es/wms-inspire/ign-base', capa: 'IGNBaseTodo', fmt: 'image/png', max: 1400, at: '© IGN España · CC BY 4.0' },
  gris: { nombre: 'IGN Base (gris)', wms: 'https://www.ign.es/wms-inspire/ign-base', capa: 'IGNBaseTodo-gris', fmt: 'image/png', max: 1400, at: '© IGN España · CC BY 4.0' },
  pnoa: { nombre: 'PNOA ortofoto', wms: 'https://www.ign.es/wms-inspire/pnoa-ma', capa: 'OI.OrthoimageCoverage', fmt: 'image/jpeg', max: 2400, at: 'PNOA © IGN España · CC BY 4.0' },
  mtn: { nombre: 'Mapa topográfico (MTN)', wms: 'https://www.ign.es/wms-inspire/mapa-raster', capa: 'mtn_rasterizado', fmt: 'image/jpeg', max: 2400, at: 'MTN © IGN España · CC BY 4.0' },
  osm: { nombre: 'OpenStreetMap', xyz: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZ: 19, at: '© colaboradores de OpenStreetMap', mundial: true },
  cartov: { nombre: 'CARTO Voyager (clave propia)', xyz: 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key={key}', maxZ: 20, at: '© colaboradores de OpenStreetMap © CARTO', clave: 'CARTO', mundial: true },
  cartop: { nombre: 'CARTO Positron (clave propia)', xyz: 'https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key={key}', maxZ: 20, at: '© colaboradores de OpenStreetMap © CARTO', clave: 'CARTO', mundial: true },
  propio: { nombre: 'Personalizado (URL XYZ)', propio: true, mundial: true },
};
/** Parcelas del Catastro (se dibujan encima del fondo elegido, o solas). */
export const CATASTRO = { nombre: 'Catastro', wms: 'https://ovc.catastro.meh.es/cartografia/INSPIRE/spadgcwms.aspx', capa: 'CP.CadastralParcel', fmt: 'image/png', max: 2000, at: 'Catastro © Dirección General del Catastro', transparente: true };
/** Ajustes del usuario para los fondos mundiales (se guardan solo en el navegador). */
export const AJUSTES = { carto: '', url: '', at: '', max: 19 };
export const urlXyzValida = (u) => /^https:\/\/\S*\{z\}\S*\{x\}\S*\{y\}|^https:\/\/\S*\{z\}\S*\{y\}\S*\{x\}/.test(u || '');

/** Configuración efectiva de un fondo: { …cfg } o { falta: 'qué hace falta' }. */
export function configDe(clave) {
  const f = FONDOS[clave];
  if (!f) return null;
  if (f.propio) {
    if (!urlXyzValida(AJUSTES.url)) return { falta: 'Indica la URL del fondo personalizado (botón ⚙ junto a «Mapa» en Configuración).' };
    return { xyz: AJUSTES.url, maxZ: AJUSTES.max || 19, at: AJUSTES.at || '' };
  }
  if (f.clave) {
    if (!AJUSTES.carto) return { falta: `Pon tu clave de ${f.clave} (botón ⚙ junto a «Mapa» en Configuración).` };
    return { ...f, xyz: f.xyz.replace('{key}', encodeURIComponent(AJUSTES.carto)) };
  }
  return f;
}
/** Código EPSG de UTM ETRS89 para los WMS de España, o 0. */
function epsgEspaña(crs) {
  return (crs.fam === 'etrs' || (crs.fam === 'utm' && !crs.sur)) && crs.zona >= 28 && crs.zona <= 31 ? 25800 + crs.zona : 0;
}

// teselas ya descargadas, de la menos a la más usada; las que salen se liberan (close) para no acumular memoria
const cacheTeselas = new Map();
async function tesela(url, señal) {
  if (cacheTeselas.has(url)) { const bm = cacheTeselas.get(url); cacheTeselas.delete(url); cacheTeselas.set(url, bm); return bm; }
  const r = await fetch(url, { signal: señal, mode: 'cors', credentials: 'omit' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('el servidor respondió ' + r.status);
  const bm = await createImageBitmap(await r.blob());
  cacheTeselas.set(url, bm);
  if (cacheTeselas.size > 300) { const k = cacheTeselas.keys().next().value; cacheTeselas.get(k).close(); cacheTeselas.delete(k); }
  return bm;
}

export class Fondo {
  constructor(visor, { crs, origen, estado }) {
    this.visor = visor; this.crs = crs; this.origen = origen; this.estado = estado;
    this.clave = ''; this.catastro = false; this.op = 1; this.ult = ''; this.tok = 0; this.temp = 0; this.abortos = new Set();
    this.mensaje = ''; this.cargando = false;
  }
  get activo() { return !!(this.clave || this.catastro); }
  get atribucion() {
    const a = [];
    if (this.clave) a.push(configDe(this.clave)?.at || '');
    if (this.catastro) a.push(CATASTRO.at);
    return a.filter(Boolean).join(' · ');
  }
  poner(clave) { this.clave = clave; this.ult = ''; this.mensaje = ''; this.visor.ponerFondo(null); this.actualizar(); }
  ponerCatastro(v) { this.catastro = !!v; this.ult = ''; this.mensaje = ''; this.visor.ponerFondo(null); this.actualizar(); }
  opacidad(v) { this.op = v; this.visor.opacidadFondo(v); }
  reiniciar() { this.ult = ''; this.visor.ponerFondo(null); this.actualizar(); }
  aviso(m) { this.mensaje = m; this.cargando = false; this.estado?.(); }

  actualizar() {
    if (!this.activo) { this.aviso(''); return; }
    if (this.visor.es3d) return; // en 3D se conserva el último fondo de la planta
    const crs = this.crs(), cfg = this.clave ? configDe(this.clave) : null;
    if (cfg?.falta) { this.visor.ponerFondo(null); return this.aviso(cfg.falta); }
    if (!esProyectado(crs)) { this.visor.ponerFondo(null); return this.aviso('Para ver un fondo, indica el sistema de coordenadas (botón «Sistema»).'); }
    const [ox, oy] = this.origen(), r = this.visor.cajaPlanta();
    const b = [r[0] + ox, r[1] + oy, r[2] + ox, r[3] + oy];
    let epsg = 0;
    if (cfg?.wms || this.catastro) {
      epsg = epsgEspaña(crs);
      const quien = cfg?.wms ? 'Los fondos del IGN' : 'El Catastro';
      if (!epsg) { this.visor.ponerFondo(null); return this.aviso(`${quien} solo cubre${cfg?.wms ? 'n' : ''} España (UTM 28 a 31 Norte). Prueba OpenStreetMap.`); }
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, canarias = epsg === 25828;
      if (cx < 100000 || cx > 900000 || (canarias ? cy < 3000000 || cy > 3400000 : cy < 3800000 || cy > 4950000)) { this.visor.ponerFondo(null); return this.aviso('Las coordenadas no parecen UTM ETRS89 de España: revisa el sistema o el huso.'); }
    }
    const clave = this.clave + '|' + this.catastro + '|' + (cfg?.xyz || '') + '|' + JSON.stringify(crs) + '|' + b.map((v) => v.toFixed(2)).join(',') + '|' + this.visor.ancho + 'x' + this.visor.alto;
    if (clave === this.ult) return;
    clearTimeout(this.temp);
    this.temp = setTimeout(() => {
      const tok = ++this.tok; this.ult = clave; this.cargando = true; this.mensaje = ''; this.estado?.();
      for (const ac of this.abortos) try { ac.abort(); } catch { /* nada */ }
      this.abortos.clear();
      const relativa = [b[0] - ox, b[1] - oy, b[2] - ox, b[3] - oy];
      const base = !cfg ? Promise.resolve(null) : cfg.wms ? this.wms(cfg, epsg, b, tok) : this.teselas(cfg, crs, b, tok);
      // el Catastro va aparte: si falla, el fondo se ve igual y se avisa
      let fallo = '';
      const parcelas = this.catastro ? this.wms(CATASTRO, epsg, b, tok).catch((e) => { if (!cfg) throw e; console.warn('catastro:', e); fallo = 'No se pudieron cargar las parcelas del Catastro: mueve la vista para reintentar.'; return null; }) : Promise.resolve(null);
      Promise.all([base, parcelas]).then(([fondo, cat]) => {
        if (tok !== this.tok || (!fondo && !cat)) return;
        let lienzo = fondo || cat;
        if (fondo && cat) { fondo.getContext('2d').drawImage(cat, 0, 0, fondo.width, fondo.height); lienzo = fondo; }
        this.visor.ponerFondo(lienzo, relativa, this.op);
        this.cargando = false; this.mensaje = fallo; this.estado?.();
      }).catch((e) => {
        if (tok !== this.tok) return;
        console.warn('fondo:', e);
        this.aviso(e?.name === 'AbortError' ? 'El servicio de mapas tarda demasiado: mueve la vista para reintentar.' : 'No se pudo cargar el fondo (' + (e?.message || 'error') + '). ¿Sin conexión o servidor ocupado?');
      });
    }, 350);
  }

  async wms(cfg, epsg, b, tok) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    let w = Math.round(this.visor.ancho * dpr), h = Math.round(this.visor.alto * dpr);
    const k = Math.min(1, cfg.max / Math.max(w, h)); w = Math.max(16, Math.round(w * k)); h = Math.max(16, Math.round(h * k));
    const url = `${cfg.wms}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${cfg.capa}&STYLES=&CRS=EPSG:${epsg}&BBOX=${b.map((v) => v.toFixed(2)).join(',')}&WIDTH=${w}&HEIGHT=${h}&FORMAT=${encodeURIComponent(cfg.fmt)}${cfg.transparente ? '&TRANSPARENT=TRUE' : ''}`;
    for (let n = 0; ; n++) {
      if (tok !== this.tok) return null;
      const ac = new AbortController(); this.abortos.add(ac);
      const t = setTimeout(() => ac.abort(), n ? 20000 : 12000);
      try {
        const r = await fetch(n ? url + '&_r=' + n : url, { signal: ac.signal });
        const bl = await r.blob();
        if (!/^image\//.test(bl.type)) throw new Error('respuesta del servidor que no es una imagen');
        const bm = await createImageBitmap(bl);
        clearTimeout(t);
        const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
        c.getContext('2d').drawImage(bm, 0, 0);
        return c;
      } catch (e) {
        clearTimeout(t);
        if (n >= 2 || tok !== this.tok) throw e;
        await new Promise((ok) => setTimeout(ok, 600 * (n + 1))); // el IGN falla o tarda a veces: reintentar
      }
    }
  }

  async teselas(cfg, crs, b, tok) {
    const ac = new AbortController(); this.abortos.add(ac);
    const to = setTimeout(() => ac.abort(), 20000);
    try {
      const OW = Math.round(this.visor.ancho), OH = Math.round(this.visor.alto), R = Math.PI / 180;
      const inv = aGeo(crs);
      const cl = (v) => Math.max(-85.0511, Math.min(85.0511, v));
      const merc = (lo, la, n) => { const s = Math.sin(cl(la) * R); return [(lo + 180) / 360 * n * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n * 256]; };
      const cll = inv((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
      const mpp = (b[2] - b[0]) / OW;
      let z = Math.round(Math.log2(156543.03 * Math.cos(cl(cll[1]) * R) / mpp) + 0.3);
      z = Math.max(0, Math.min(cfg.maxZ || 19, z));
      const S = 8, gx = Math.ceil(OW / S) + 1, gy = Math.ceil(OH / S) + 1, lon = new Float64Array(gx * gy), lat = new Float64Array(gx * gy);
      for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) { const ll = inv(b[0] + i * S / OW * (b[2] - b[0]), b[3] - j * S / OH * (b[3] - b[1])); lon[j * gx + i] = ll[0]; lat[j * gx + i] = ll[1]; }
      let tx0, tx1, ty0, ty1, n;
      for (;;) {
        n = 2 ** z;
        let a = 1e18, a2 = -1e18, c1 = 1e18, c2 = -1e18;
        for (let k = 0; k < lon.length; k++) { const m = merc(lon[k], lat[k], n); a = Math.min(a, m[0]); a2 = Math.max(a2, m[0]); c1 = Math.min(c1, m[1]); c2 = Math.max(c2, m[1]); }
        tx0 = Math.floor(a / 256); tx1 = Math.floor(a2 / 256); ty0 = Math.max(0, Math.floor(c1 / 256)); ty1 = Math.min(n - 1, Math.floor(c2 / 256));
        if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) <= 36 || z <= 0) break;
        z--;
      }
      const cw = (tx1 - tx0 + 1) * 256, ch = (ty1 - ty0 + 1) * 256, mo = document.createElement('canvas'); mo.width = cw; mo.height = ch;
      const mg = mo.getContext('2d');
      let bien = 0, err = null;
      const trabajos = [];
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        const url = cfg.xyz.replace('{z}', z).replace('{x}', ((tx % n) + n) % n).replace('{y}', ty);
        trabajos.push(tesela(url, ac.signal).then((bm) => { if (bm) { mg.drawImage(bm, (tx - tx0) * 256, (ty - ty0) * 256); bien++; } }).catch((e) => { err = err || e; }));
      }
      await Promise.all(trabajos);
      if (tok !== this.tok) return null;
      if (!bien) throw err || new Error('no hay teselas en esta zona');
      const src = mg.getImageData(0, 0, cw, ch).data, oc = document.createElement('canvas'); oc.width = OW; oc.height = OH;
      const og = oc.getContext('2d'), od = og.createImageData(OW, OH), dst = od.data;
      const mx = new Float64Array(gx * gy), my = new Float64Array(gx * gy);
      for (let k = 0; k < mx.length; k++) { const m = merc(lon[k], lat[k], n); mx[k] = m[0] - tx0 * 256; my[k] = m[1] - ty0 * 256; }
      for (let y = 0; y < OH; y++) {
        const j = Math.floor(y / S), fy = (y - j * S) / S;
        for (let x = 0; x < OW; x++) {
          const i = Math.floor(x / S), fx = (x - i * S) / S, k = j * gx + i;
          const px = (mx[k] * (1 - fx) + mx[k + 1] * fx) * (1 - fy) + (mx[k + gx] * (1 - fx) + mx[k + gx + 1] * fx) * fy;
          const py = (my[k] * (1 - fx) + my[k + 1] * fx) * (1 - fy) + (my[k + gx] * (1 - fx) + my[k + gx + 1] * fx) * fy;
          const o = (y * OW + x) * 4, sx = px - 0.5, sy = py - 0.5, x0 = Math.floor(sx), y0 = Math.floor(sy);
          if (x0 < 0 || y0 < 0 || x0 + 1 >= cw || y0 + 1 >= ch) continue;
          const ax = sx - x0, ay = sy - y0, p00 = (y0 * cw + x0) * 4, p10 = p00 + 4, p01 = p00 + cw * 4, p11 = p01 + 4;
          for (let q = 0; q < 3; q++) dst[o + q] = (src[p00 + q] * (1 - ax) + src[p10 + q] * ax) * (1 - ay) + (src[p01 + q] * (1 - ax) + src[p11 + q] * ax) * ay;
          dst[o + 3] = 255;
        }
      }
      og.putImageData(od, 0, 0);
      return oc;
    } finally { clearTimeout(to); }
  }
}
