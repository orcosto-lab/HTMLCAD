// Posición del móvil (GPS del navegador) y hacia dónde mira (brújula o rumbo de la marcha).
// Todo en WGS84: longitud, latitud, altitud elipsoidal; el rumbo, en grados desde el norte geográfico.
// La brújula del navegador da el norte magnético: en España la declinación es de 0 a 2° (hasta 4° en
// Canarias), muy por debajo del error de la brújula de un móvil (5-15°), así que no se corrige.

const R = Math.PI / 180;

/** Rumbo (0-360°) al que apunta el móvil, a partir de un evento deviceorientation absoluto, o null. */
export function rumboDeOrientacion(e, anguloPantalla = 0) {
  if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) return norm(e.webkitCompassHeading); // iPhone (ya tiene en cuenta la pantalla)
  if (e.alpha == null) return null;
  const a = e.alpha * R, b = (e.beta || 0) * R, g = (e.gamma || 0) * R;
  // tumbado (pantalla hacia arriba): manda la parte de arriba del móvil; de pie: hacia donde mira la cámara
  if (Math.abs(e.beta || 0) < 35 && Math.abs(e.gamma || 0) < 35) return norm(360 - e.alpha + anguloPantalla);
  const vx = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g);
  const vy = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g);
  return norm(Math.atan2(vx, vy) / R);
}
export const norm = (d) => ((d % 360) + 360) % 360;

/**
 * Ángulo en el plano (grados desde el norte de la cuadrícula, en sentido horario) de un rumbo geográfico,
 * con la convergencia de meridianos de la proyección: deGeo(lon, lat) → [x, y].
 */
export function rumboEnPlano(deGeo, lon, lat, rumbo) {
  const d = 1e-4, p0 = deGeo(lon, lat), p1 = deGeo(lon + d * Math.sin(rumbo * R) / Math.max(0.01, Math.cos(lat * R)), lat + d * Math.cos(rumbo * R));
  if (!p0 || !p1 || !isFinite(p1[0])) return rumbo;
  return norm(Math.atan2(p1[0] - p0[0], p1[1] - p0[1]) / R);
}

export class Gps {
  /** alCambiar(): se llama con cada posición o rumbo nuevos; alError(mensaje). */
  constructor({ alCambiar, alError }) {
    this.alCambiar = alCambiar; this.alError = alError;
    this.activo = false; this.pos = null; this.rumbo = null; this.abanico = 25; this.fuenteRumbo = '';
    this.vigia = null; this.tRumboMarcha = 0; this.suave = null; this.oyente = null;
  }
  get disponible() { return !!navigator.geolocation; }

  async encender() {
    if (this.activo) return;
    if (!navigator.geolocation) { this.alError('Este navegador no da la posición.'); return; }
    this.activo = true; this.pos = null; this.rumbo = null;
    this.vigia = navigator.geolocation.watchPosition((p) => this.posicion(p), (e) => this.fallo(e), { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    await this.brujula();
  }
  apagar() {
    if (this.vigia != null) navigator.geolocation.clearWatch(this.vigia);
    if (this.oyente) { removeEventListener(this.oyente.tipo, this.oyente.fn); this.oyente = null; }
    this.vigia = null; this.activo = false; this.pos = null; this.rumbo = null; this.suave = null;
    this.alCambiar();
  }

  posicion(p) {
    const c = p.coords;
    this.pos = { lon: c.longitude, lat: c.latitude, alt: c.altitude, precision: c.accuracy, precisionAlt: c.altitudeAccuracy, t: p.timestamp || Date.now() };
    // en marcha (más de 1 m/s) el rumbo del GPS es más fiable que la brújula
    if (c.speed > 1 && c.heading != null && !isNaN(c.heading)) {
      this.rumbo = norm(c.heading); this.abanico = 15; this.fuenteRumbo = 'marcha'; this.tRumboMarcha = Date.now();
    }
    this.alCambiar();
  }
  fallo(e) {
    const m = e.code === 1 ? 'No hay permiso para usar la ubicación. Actívalo en el candado de la barra de direcciones (o en los ajustes del navegador) y vuelve a pulsar «GPS».'
      : e.code === 3 ? 'El GPS tarda en dar la posición: sal a cielo abierto y espera.'
        : 'No se pudo obtener la posición (' + (e.message || 'GPS no disponible') + ').';
    if (e.code === 1) this.apagar();
    this.alError(m);
  }

  /** Brújula: en iPhone hay que pedir permiso (tras un toque del usuario, que es este). */
  async brujula() {
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) return;
    // si se niega el permiso no llegan eventos; se escucha igual (algún navegador tiene requestPermission y no lo necesita)
    if (typeof DOE.requestPermission === 'function') { try { await DOE.requestPermission(); } catch { /* sin permiso: solo el punto */ } }
    if (!this.activo || this.oyente) return;
    const tipo = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    const fn = (e) => this.orientacion(e);
    addEventListener(tipo, fn);
    this.oyente = { tipo, fn };
  }
  orientacion(e) {
    if (!this.activo) return;
    if (e.type === 'deviceorientation' && !e.absolute && typeof e.webkitCompassHeading !== 'number') return; // relativa: no sirve de brújula
    if (Date.now() - this.tRumboMarcha < 5000) return; // manda el rumbo de la marcha
    const r = rumboDeOrientacion(e, screen.orientation?.angle || 0);
    if (r == null) return;
    // suavizado (sobre el vector, para no saltar al pasar por el norte)
    const v = [Math.sin(r * R), Math.cos(r * R)];
    this.suave = this.suave ? [this.suave[0] * 0.7 + v[0] * 0.3, this.suave[1] * 0.7 + v[1] * 0.3] : v;
    this.rumbo = norm(Math.atan2(this.suave[0], this.suave[1]) / R);
    const prec = e.webkitCompassAccuracy;
    this.abanico = typeof prec === 'number' && prec > 0 ? Math.min(60, Math.max(10, prec)) : 25;
    this.fuenteRumbo = 'brújula';
    this.alCambiar();
  }
}
