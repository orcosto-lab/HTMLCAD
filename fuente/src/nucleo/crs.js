// Sistemas de coordenadas. Motor propio: Transversa de Mercator (series de Krüger, 4.º orden) y
// Cónica conforme de Lambert de 2 paralelos, directa e inversa. El inverso procede de NoteCAD
// (verificado allí contra pyproj, < 0,01 mm); el directo se verifica por ida y vuelta en las pruebas.
// No hay cambio de datum: ETRS89, WGS84 y SIRGAS se tratan como iguales (diferencias < 1 m), como en NoteCAD.
//
// Un sistema se describe con un objeto:
//   { fam: 'local' }                         sin sistema (coordenadas tal cual)
//   { fam: 'geo' }                           geográficas (x = longitud, y = latitud, grados)
//   { fam: 'etrs', zona: 30 }                ETRS89 / UTM huso N (España: 28-31)
//   { fam: 'utm', zona: 18, sur: true }      WGS84 / UTM cualquier huso y hemisferio
//   { fam: 'nac', epsg: 2154 }               proyección nacional de la tabla NAC

const R = Math.PI / 180, G = 180 / Math.PI;

/* [EPSG, país, nombre, método, parámetros, a, 1/f, caja lon/lat] — parámetros de la base EPSG (vía NoteCAD) */
export const NAC = [[5343,"Argentina","POSGAR 2007 / Argentina 1","tm",[-90.0,-72.0,1.0,1500000.0,0.0],6378137.0,298.257223563,[-73.59,-52.0,-70.5,-36.16]],[5344,"Argentina","POSGAR 2007 / Argentina 2","tm",[-90.0,-69.0,1.0,2500000.0,0.0],6378137.0,298.257223563,[-70.5,-54.9,-67.49,-24.08]],[5345,"Argentina","POSGAR 2007 / Argentina 3","tm",[-90.0,-66.0,1.0,3500000.0,0.0],6378137.0,298.257223563,[-67.5,-55.11,-64.49,-21.78]],[5346,"Argentina","POSGAR 2007 / Argentina 4","tm",[-90.0,-63.0,1.0,4500000.0,0.0],6378137.0,298.257223563,[-64.5,-54.91,-61.5,-21.99]],[5347,"Argentina","POSGAR 2007 / Argentina 5","tm",[-90.0,-60.0,1.0,5500000.0,0.0],6378137.0,298.257223563,[-61.51,-39.06,-58.5,-23.37]],[5348,"Argentina","POSGAR 2007 / Argentina 6","tm",[-90.0,-57.0,1.0,6500000.0,0.0],6378137.0,298.257223563,[-58.5,-38.59,-55.49,-24.84]],[5349,"Argentina","POSGAR 2007 / Argentina 7","tm",[-90.0,-54.0,1.0,7500000.0,0.0],6378137.0,298.257223563,[-55.5,-28.11,-53.65,-25.49]],[9377,"Colombia","MAGNA-SIRGAS 2018 / Origen-Nacional","tm",[4.0,-73.0,0.9992,5000000.0,2000000.0],6378137.0,298.257222101,[-84.77,-4.23,-66.87,15.51]],[3114,"Colombia","MAGNA-SIRGAS / Colombia Far West zone","tm",[4.596200416666666,-80.07750791666666,1.0,1000000.0,1000000.0],6378137.0,298.257222101,[-79.1,1.23,-78.58,2.48]],[3115,"Colombia","MAGNA-SIRGAS / Colombia West zone","tm",[4.596200416666666,-77.07750791666666,1.0,1000000.0,1000000.0],6378137.0,298.257222101,[-78.59,0.03,-75.58,10.21]],[3116,"Colombia","MAGNA-SIRGAS / Colombia Bogota zone","tm",[4.596200416666666,-74.07750791666666,1.0,1000000.0,1000000.0],6378137.0,298.257222101,[-75.59,-2.51,-72.58,11.82]],[3117,"Colombia","MAGNA-SIRGAS / Colombia East Central zone","tm",[4.596200416666666,-71.07750791666666,1.0,1000000.0,1000000.0],6378137.0,298.257222101,[-72.59,-4.23,-69.58,12.52]],[3118,"Colombia","MAGNA-SIRGAS / Colombia East zone","tm",[4.596200416666666,-68.07750791666666,1.0,1000000.0,1000000.0],6378137.0,298.257222101,[-69.59,-2.25,-66.87,6.31]],[6362,"México","Mexico ITRF92 / LCC","lcc",[17.5,29.5,12.0,-102.0,2500000.0,0.0],6378137.0,298.257222101,[-122.19,12.1,-84.64,32.72]],[5367,"Costa Rica","CR05 / CRTM05","tm",[0.0,-84.0,0.9999,500000.0,0.0],6378137.0,298.257223563,[-86.5,2.21,-81.43,11.77]],[2154,"Francia","RGF93 v1 / Lambert-93","lcc",[49.0,44.0,46.5,3.0,700000.0,6600000.0],6378137.0,298.257222101,[-9.86,41.15,10.38,51.56]],[3942,"Francia","RGF93 v1 / CC42","lcc",[41.25,42.75,42.0,3.0,1700000.0,1200000.0],6378137.0,298.257222101,[-1.06,41.31,9.63,43.07]],[3943,"Francia","RGF93 v1 / CC43","lcc",[42.25,43.75,43.0,3.0,1700000.0,2200000.0],6378137.0,298.257222101,[-1.79,42.33,7.65,44.01]],[3944,"Francia","RGF93 v1 / CC44","lcc",[43.25,44.75,44.0,3.0,1700000.0,3200000.0],6378137.0,298.257222101,[-1.79,42.92,7.71,45.0]],[3945,"Francia","RGF93 v1 / CC45","lcc",[44.25,45.75,45.0,3.0,1700000.0,4200000.0],6378137.0,298.257222101,[-1.46,44.0,7.71,46.0]],[3946,"Francia","RGF93 v1 / CC46","lcc",[45.25,46.75,46.0,3.0,1700000.0,5200000.0],6378137.0,298.257222101,[-2.21,45.0,7.16,47.0]],[3947,"Francia","RGF93 v1 / CC47","lcc",[46.25,47.75,47.0,3.0,1700000.0,6200000.0],6378137.0,298.257222101,[-4.77,46.0,7.63,48.0]],[3948,"Francia","RGF93 v1 / CC48","lcc",[47.25,48.75,48.0,3.0,1700000.0,7200000.0],6378137.0,298.257222101,[-4.87,47.0,8.23,49.0]],[3949,"Francia","RGF93 v1 / CC49","lcc",[48.25,49.75,49.0,3.0,1700000.0,8200000.0],6378137.0,298.257222101,[-4.87,48.0,8.23,50.0]],[3950,"Francia","RGF93 v1 / CC50","lcc",[49.25,50.75,50.0,3.0,1700000.0,9200000.0],6378137.0,298.257222101,[-2.03,49.0,8.08,51.14]],[3763,"Portugal","ETRS89 / Portugal TM06","tm",[39.668258333333334,-8.133108333333334,1.0,0.0,0.0],6378137.0,298.257222101,[-9.56,36.95,-6.19,42.16]],[3812,"Bélgica","ETRS89 / Belgian Lambert 2008","lcc",[49.833333333333336,51.166666666666664,50.797815,4.359215833333333,649328.0,665262.0],6378137.0,298.257222101,[2.5,49.5,6.4,51.51]],[3416,"Austria","ETRS89 / Austria Lambert","lcc",[49.0,46.0,47.5,13.333333333333334,400000.0,400000.0],6378137.0,298.257222101,[9.53,46.4,17.17,49.02]],[2180,"Polonia","ETRF2000-PL / CS92","tm",[0.0,19.0,0.9993,500000.0,-5300000.0],6378137.0,298.257222101,[14.14,49.0,24.15,55.93]],[2176,"Polonia","ETRF2000-PL / CS2000/15","tm",[0.0,15.0,0.999923,5500000.0,0.0],6378137.0,298.257222101,[14.14,50.26,16.5,55.35]],[2177,"Polonia","ETRF2000-PL / CS2000/18","tm",[0.0,18.0,0.999923,6500000.0,0.0],6378137.0,298.257222101,[16.5,49.39,19.5,55.93]],[2178,"Polonia","ETRF2000-PL / CS2000/21","tm",[0.0,21.0,0.999923,7500000.0,0.0],6378137.0,298.257222101,[19.5,49.09,22.5,54.55]],[2179,"Polonia","ETRF2000-PL / CS2000/24","tm",[0.0,24.0,0.999923,8500000.0,0.0],6378137.0,298.257222101,[22.5,49.0,24.15,54.41]],[2157,"Irlanda","IRENET95 / Irish Transverse Mercator","tm",[53.5,-8.0,0.99982,600000.0,750000.0],6378137.0,298.257222101,[-10.56,51.39,-5.34,55.43]],[3006,"Suecia","SWEREF99 TM","tm",[0.0,15.0,0.9996,500000.0,0.0],6378137.0,298.257222101,[10.03,54.96,24.17,69.07]]];
const NAC_POR = Object.fromEntries(NAC.map((r) => [r[0], r]));

/** Crea {directa:(lon,lat)=>[x,y], inversa:(x,y)=>[lon,lat]} para una proyección TM o LCC. */
export function proyeccion(d) {
  const a = d.a, f = 1 / d.f, e2 = f * (2 - f), e = Math.sqrt(e2);
  if (d.m === 'tm') {
    const [lat0, lon0, k0, fe, fn] = d.p;
    const n = f / (2 - f), n2 = n * n, n3 = n2 * n, n4 = n3 * n, A = a / (1 + n) * (1 + n2 / 4 + n4 / 64);
    const al = [n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180, 13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440, 61 * n3 / 240 - 103 * n4 / 140, 49561 * n4 / 161280];
    const be = [n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360, n2 / 48 + n3 / 15 - 437 * n4 / 1440, 17 * n3 / 480 - 37 * n4 / 840, 4397 * n4 / 161280];
    const de = [2 * n - 2 * n2 / 3 - 2 * n3 + 116 * n4 / 45, 7 * n2 / 3 - 8 * n3 / 5 - 227 * n4 / 45, 56 * n3 / 15 - 136 * n4 / 35, 4279 * n4 / 630];
    const conforme = (ph) => Math.atan(Math.sinh(Math.asinh(Math.tan(ph)) - e * Math.atanh(e * Math.sin(ph))));
    const x0 = Math.abs(lat0) >= 90 ? Math.sign(lat0) * Math.PI / 2 : conforme(lat0 * R);
    let M0 = x0;
    for (let j = 1; j <= 4; j++) M0 += al[j - 1] * Math.sin(2 * j * x0);
    M0 *= k0 * A;
    return {
      directa(lon, lat) {
        const chi = conforme(lat * R), dl = lon * R - lon0 * R;
        const xi0 = Math.atan2(Math.tan(chi), Math.cos(dl)), eta0 = Math.atanh(Math.cos(chi) * Math.sin(dl));
        let xi = xi0, eta = eta0;
        for (let j = 1; j <= 4; j++) { xi += al[j - 1] * Math.sin(2 * j * xi0) * Math.cosh(2 * j * eta0); eta += al[j - 1] * Math.cos(2 * j * xi0) * Math.sinh(2 * j * eta0); }
        return [fe + k0 * A * eta, fn + k0 * A * xi - M0];
      },
      inversa(E, N) {
        const xi = (N - fn + M0) / (k0 * A), eta = (E - fe) / (k0 * A);
        let xp = xi, ep = eta;
        for (let j = 1; j <= 4; j++) { xp -= be[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); ep -= be[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
        const chi = Math.asin(Math.sin(xp) / Math.cosh(ep));
        let lat = chi;
        for (let j = 1; j <= 4; j++) lat += de[j - 1] * Math.sin(2 * j * chi);
        return [(lon0 * R + Math.atan2(Math.sinh(ep), Math.cos(xp))) * G, lat * G];
      },
    };
  }
  // Lambert cónica conforme, 2 paralelos
  const [p1, p2, p0, l0, fe, fn] = d.p;
  const mf = (ph) => { const s = Math.sin(ph); return Math.cos(ph) / Math.sqrt(1 - e2 * s * s); };
  const tf = (ph) => { const s = Math.sin(ph); return Math.tan(Math.PI / 4 - ph / 2) / Math.pow((1 - e * s) / (1 + e * s), e / 2); };
  const m1 = mf(p1 * R), m2 = mf(p2 * R), t1 = tf(p1 * R), t2 = tf(p2 * R), t0 = tf(p0 * R);
  const n = Math.abs(p1 - p2) < 1e-12 ? Math.sin(p1 * R) : (Math.log(m1) - Math.log(m2)) / (Math.log(t1) - Math.log(t2));
  const F = m1 / (n * Math.pow(t1, n)), r0 = a * F * Math.pow(t0, n), sg = n < 0 ? -1 : 1;
  return {
    directa(lon, lat) {
      const r = a * F * Math.pow(tf(lat * R), n), th = n * (lon - l0) * R;
      return [fe + r * Math.sin(th), fn + r0 - r * Math.cos(th)];
    },
    inversa(E, N) {
      const dx = E - fe, dy = r0 - (N - fn), r = sg * Math.hypot(dx, dy), tt = Math.pow(r / (a * F), 1 / n), th = Math.atan2(sg * dx, sg * dy);
      let ph = Math.PI / 2 - 2 * Math.atan(tt);
      for (let i = 0; i < 8; i++) { const s = Math.sin(ph); ph = Math.PI / 2 - 2 * Math.atan(tt * Math.pow((1 - e * s) / (1 + e * s), e / 2)); }
      return [(th / n + l0 * R) * G, ph * G];
    },
  };
}

const cache = new Map();
function motor(c) {
  const k = clave(c);
  if (!cache.has(k)) {
    let d = null;
    if (c.fam === 'etrs' || c.fam === 'utm') d = { m: 'tm', p: [0, c.zona * 6 - 183, 0.9996, 500000, c.sur ? 1e7 : 0], a: 6378137, f: c.fam === 'etrs' ? 298.257222101 : 298.257223563 };
    else if (c.fam === 'nac' && NAC_POR[c.epsg]) { const r = NAC_POR[c.epsg]; d = { m: r[3], p: r[4], a: r[5], f: r[6] }; }
    cache.set(k, d ? { ...proyeccion(d), a: d.a, f: d.f } : null);
  }
  return cache.get(k);
}

/**
 * Factor de escala de la proyección en un punto: (x, y) → k (distancia en cuadrícula / distancia sobre el
 * elipsoide). Se calcula numéricamente con un desplazamiento pequeño en latitud (proyecciones conformes:
 * el factor es el mismo en todas las direcciones). null si el sistema no es proyectado y conocido.
 */
export function factorEscala(c) {
  if (!esProyectado(c)) return null;
  const m = motor(c), f = 1 / m.f, e2 = f * (2 - f);
  return (x, y) => {
    const [lo, la] = m.inversa(x, y), d = 1e-4;          // 0,0001° ≈ 11 m
    const p1 = m.directa(lo, la - d / 2), p2 = m.directa(lo, la + d / 2);
    const s = Math.sin(la * R), M = m.a * (1 - e2) / Math.pow(1 - e2 * s * s, 1.5);
    return Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / (M * d * R);
  };
}

export const clave = (c) => !c ? 'local' : c.fam === 'etrs' ? 'etrs' + c.zona : c.fam === 'utm' ? 'utm' + c.zona + (c.sur ? 'S' : 'N') : c.fam === 'nac' ? 'nac' + c.epsg : c.fam;
export const iguales = (a, b) => clave(a) === clave(b);
export const esConocido = (c) => !!c && c.fam !== 'local' && (c.fam === 'geo' || !!motor(c));
export const esProyectado = (c) => esConocido(c) && c.fam !== 'geo';
/** Decimales con que se escriben las coordenadas planas: 9 en grados, 3 en metros (≈ 0,1 mm y 1 mm). */
export const decimales = (c) => (c?.fam === 'geo' ? 9 : 3);
/**
 * Una distancia en metros pasada a las unidades de las coordenadas: en geográficas, grados (1° de latitud ≈ 111 320 m;
 * en longitud un grado mide menos, así que en planta la tolerancia queda algo más estricta en ese eje); en el resto, metros.
 */
export const metrosAUnidades = (c, m) => (c?.fam === 'geo' ? m / 111320 : m);

/** Función (x,y) → [lon,lat], o null si el sistema no es conocido. */
export function aGeo(c) {
  if (!esConocido(c)) return null;
  if (c.fam === 'geo') return (x, y) => [x, y];
  const m = motor(c);
  return (x, y) => m.inversa(x, y);
}
/** Función (lon,lat) → [x,y], o null si el sistema no es conocido. */
export function deGeo(c) {
  if (!esConocido(c)) return null;
  if (c.fam === 'geo') return (lo, la) => [lo, la];
  const m = motor(c);
  return (lo, la) => m.directa(lo, la);
}
/** Transformación entre dos sistemas: (x,y) → [x',y']. Identidad si son iguales; null si no se puede. */
export function transformador(de, a) {
  if (iguales(de, a)) return (x, y) => [x, y];
  const ida = aGeo(de), vuelta = deGeo(a);
  if (!ida || !vuelta) return null;
  return (x, y) => { const g = ida(x, y); return vuelta(g[0], g[1]); };
}

/** Sistema a partir de un código EPSG (los que este motor admite), o null. */
export function deEpsg(code) {
  code = +code;
  if (code === 4326 || code === 4258 || code === 4674 || code === 4170) return { fam: 'geo' };
  if (code >= 25828 && code <= 25838) return { fam: 'etrs', zona: code - 25800 };
  if (code >= 32601 && code <= 32660) return { fam: 'utm', zona: code - 32600, sur: false };
  if (code >= 32701 && code <= 32760) return { fam: 'utm', zona: code - 32700, sur: true };
  if (code >= 31965 && code <= 31976) return { fam: 'utm', zona: code - 31965 + 11, sur: false }; // SIRGAS 2000 / UTM 11N-22N
  if (code >= 31977 && code <= 31985) return { fam: 'utm', zona: code - 31977 + 17, sur: true };  // SIRGAS 2000 / UTM 17S-25S
  if (NAC_POR[code]) return { fam: 'nac', epsg: code };
  return null;
}
/** Código EPSG de un sistema, o null. */
export function aEpsg(c) {
  if (!c) return null;
  if (c.fam === 'geo') return 4326;
  if (c.fam === 'etrs') return 25800 + c.zona;
  if (c.fam === 'utm') return (c.sur ? 32700 : 32600) + c.zona;
  if (c.fam === 'nac') return c.epsg;
  return null;
}
/** Intenta reconocer un sistema en un texto WKT (.prj) o en un nombre/URN. */
export function deTexto(t) {
  if (!t) return null;
  const s = String(t);
  let m = /EPSG(?::[\d.]*:|::?|"\s*,\s*"|\/\d+\/)(\d{4,5})/i.exec(s);
  const ultimo = [...s.matchAll(/AUTHORITY\["EPSG",\s*"?(\d+)"?\s*\]/gi)].pop();
  if (ultimo) m = ultimo;
  if (m) { const c = deEpsg(m[1]); if (c) return c; }
  m = /ETRS[_ ]?(?:19)?89[^"]*UTM[^"\d]*(\d{2})/i.exec(s);
  if (m) return { fam: 'etrs', zona: +m[1] };
  m = /WGS[_ ]?(?:19)?84[^"]*UTM[^"\d]*(\d{1,2})\s*([NS])/i.exec(s);
  if (m) return { fam: 'utm', zona: +m[1], sur: m[2].toUpperCase() === 'S' };
  if (/^GEOGCS\[/i.test(s.trim()) && /WGS|ETRS|GRS/i.test(s)) return { fam: 'geo' };
  return null;
}

/**
 * WKT en el estilo de ESRI (el del .prj de un Shapefile), o null si no se sabe escribir.
 * UTM sobre ETRS89 y WGS84, geográficas y los sistemas nacionales de la tabla (TM o Lambert).
 */
export function wktEsri(c) {
  if (!esConocido(c)) return null;
  const g = (nombre, datum, esf, a, f) => `GEOGCS["${nombre}",DATUM["${datum}",SPHEROID["${esf}",${a},${f}]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]`;
  const wgs = g('GCS_WGS_1984', 'D_WGS_1984', 'WGS_1984', 6378137.0, 298.257223563);
  const par = (o) => Object.entries(o).map(([k, v]) => `PARAMETER["${k}",${v}]`).join(',');
  if (c.fam === 'geo') return wgs;
  if (c.fam === 'etrs' || c.fam === 'utm') {
    const geo = c.fam === 'etrs' ? g('GCS_ETRS_1989', 'D_ETRS_1989', 'GRS_1980', 6378137.0, 298.257222101) : wgs;
    const nombre = `${c.fam === 'etrs' ? 'ETRS_1989' : 'WGS_1984'}_UTM_Zone_${c.zona}${c.sur ? 'S' : 'N'}`;
    return `PROJCS["${nombre}",${geo},PROJECTION["Transverse_Mercator"],${par({ False_Easting: 500000.0, False_Northing: c.sur ? 10000000.0 : 0.0, Central_Meridian: (c.zona * 6 - 183).toFixed(1), Scale_Factor: 0.9996, Latitude_Of_Origin: 0.0 })},UNIT["Meter",1.0]]`;
  }
  const r = NAC_POR[c.epsg];
  if (!r) return null;
  const nombre = r[2].replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const geo = g('GCS_' + nombre.split('_')[0], 'D_' + nombre.split('_')[0], 'Elipsoide', r[5], r[6]);
  const p = r[4];
  const proj = r[3] === 'tm'
    ? `PROJECTION["Transverse_Mercator"],${par({ False_Easting: p[3], False_Northing: p[4], Central_Meridian: p[1], Scale_Factor: p[2], Latitude_Of_Origin: p[0] })}`
    : `PROJECTION["Lambert_Conformal_Conic"],${par({ False_Easting: p[4], False_Northing: p[5], Central_Meridian: p[3], Standard_Parallel_1: p[0], Standard_Parallel_2: p[1], Latitude_Of_Origin: p[2] })}`;
  return `PROJCS["${nombre}",${geo},${proj},UNIT["Meter",1.0],AUTHORITY["EPSG","${c.epsg}"]]`;
}

export function etiqueta(c) {
  if (!c || c.fam === 'local') return 'Sin sistema';
  if (c.fam === 'geo') return 'Geográficas WGS84/ETRS89';
  if (c.fam === 'etrs') return `ETRS89 / UTM ${c.zona}N`;
  if (c.fam === 'utm') return `WGS84 / UTM ${c.zona}${c.sur ? 'S' : 'N'}`;
  if (c.fam === 'nac') return NAC_POR[c.epsg] ? NAC_POR[c.epsg][2] : 'EPSG:' + c.epsg;
  return '?';
}

/** Sistema proyectado adecuado para mostrar datos geográficos centrados en (lon, lat). */
export function utmPara(lon, lat) {
  const zona = Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));
  if (lat >= 27 && lat <= 44.5 && zona >= 28 && zona <= 31) return { fam: 'etrs', zona };
  return { fam: 'utm', zona, sur: lat < 0 };
}
