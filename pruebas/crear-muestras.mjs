// Crea muestras SINTÉTICAS (sin datos de clientes) para probar los lectores de HTMLCAD.
// Un mismo terreno inventado en ETRS89 / UTM huso 30 Norte (EPSG:25830) escrito en varios formatos,
// para poder comparar que todos los lectores dan la misma geometría.
// Uso:  node pruebas/crear-muestras.mjs   → escribe en pruebas/muestras/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const SALIDA = path.join(AQUI, 'muestras');
fs.mkdirSync(SALIDA, { recursive: true });

// ---------- datos inventados ----------
const E0 = 440000, N0 = 4474000, HUSO = 30;      // origen del terreno (huso 30 N)
const ANCHO = 200, ALTO = 150, PASO = 10;         // malla del MDT (m)
const cota = (x, y) => 600 + 6 * Math.sin(x / 37) + 4 * Math.cos(y / 23) + 0.02 * x;  // x, y relativos al origen
let semilla = 12345;
const azar = () => ((semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648);
const f3 = (v) => v.toFixed(3);

// puntos de levantamiento con códigos
const CODIGOS = ['TN', 'TN', 'TN', 'BORDE', 'ARBOL', 'POZO', 'Árbol grande'];
const puntos = [];
for (let i = 1; i <= 300; i++) {
  const x = azar() * ANCHO, y = azar() * ALTO;
  puntos.push({ p: i, e: E0 + x, n: N0 + y, z: cota(x, y), d: CODIGOS[Math.floor(azar() * CODIGOS.length)] });
}
// borde de camino (polilínea 3D)
const borde = [];
for (let x = 0; x <= ANCHO; x += 20) { const y = 40 + 15 * Math.sin(x / 50); borde.push([E0 + x, N0 + y, cota(x, y)]); }

// TIN: malla regular triangulada
const nx = ANCHO / PASO + 1, ny = ALTO / PASO + 1;
const vert = [];
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) vert.push([E0 + i * PASO, N0 + j * PASO, cota(i * PASO, j * PASO)]);
const tri = [];
for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
  const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
  tri.push([a, b, d], [a, d, c]);
}

// ---------- UTM → geográficas (GRS80, Snyder) para los formatos en lon/lat ----------
function utmALL(E, N, huso = HUSO) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const x = E - 500000, M = N / k0, mu = M / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const C1 = ep2 * Math.cos(p1) ** 2, T1 = Math.tan(p1) ** 2, N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2);
  const R1 = a * (1 - e2) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5, D = x / (N1 * k0);
  const lat = p1 - (N1 * Math.tan(p1) / R1) * (D ** 2 / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6 / 720);
  const lon = (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5 / 120) / Math.cos(p1);
  return [((huso - 1) * 6 - 180 + 3) + lon * 180 / Math.PI, lat * 180 / Math.PI];
}
const ll = (e, n) => utmALL(e, n).map((v) => +v.toFixed(8));

const escribir = (nombre, texto, codif = 'utf8') => {
  fs.writeFileSync(path.join(SALIDA, nombre), codif === 'latin1' ? Buffer.from(texto, 'latin1') : texto);
  console.log('  ' + nombre);
};
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
console.log('Muestras en ' + SALIDA);

// 1) puntos en texto: PENZD con comas (UTF-8) y PNEZD con espacios y decimal coma (Windows-1252)
escribir('puntos_PENZD.csv', puntos.map((q) => [q.p, f3(q.e), f3(q.n), f3(q.z), q.d].join(',')).join('\r\n') + '\r\n');
escribir('puntos_PNEZD_ansi.txt', puntos.map((q) => [q.p, f3(q.n), f3(q.e), f3(q.z), q.d.replace(/ /g, '_')].join('\t').replace(/\./g, ',')).join('\r\n') + '\r\n', 'latin1');

// 2) MDT ESRI ASCII Grid (esquina inferior izquierda; filas de norte a sur)
{
  const filas = [];
  for (let j = ny - 1; j >= 0; j--) { const f = []; for (let i = 0; i < nx; i++) f.push(cota(i * PASO, j * PASO).toFixed(2)); filas.push(f.join(' ')); }
  escribir('mdt.asc', [`ncols ${nx}`, `nrows ${ny}`, `xllcenter ${E0}`, `yllcenter ${N0}`, `cellsize ${PASO}`, 'NODATA_value -9999', ...filas].join('\n') + '\n');
  escribir('mdt.prj', 'PROJCS["ETRS89 / UTM zone 30N",GEOGCS["ETRS89",DATUM["European_Terrestrial_Reference_System_1989",SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",-3],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",500000],PARAMETER["false_northing",0],UNIT["metre",1]]');
}

// 3) DXF R12 ASCII: puntos + textos por código, borde como POLYLINE 3D, TIN como 3DFACE, y LINE/CIRCLE/ARC
{
  const L = [];
  const g = (c, v) => L.push(String(c), String(v));
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const q of puntos) {
    const capa = q.d.normalize('NFC').replace(/[^\p{L}\p{N}$_-]/gu, '_');  // saneado R12 (ver Wiki dxf-autocad)
    g(0, 'POINT'); g(8, capa); g(10, f3(q.e)); g(20, f3(q.n)); g(30, f3(q.z));
    g(0, 'TEXT'); g(8, capa + '_TXT'); g(10, f3(q.e + 0.3)); g(20, f3(q.n + 0.3)); g(30, f3(q.z)); g(40, '0.5'); g(1, String(q.p));
  }
  g(0, 'POLYLINE'); g(8, 'BORDE_CAMINO'); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, 8);
  for (const [e, n, z] of borde) { g(0, 'VERTEX'); g(8, 'BORDE_CAMINO'); g(10, f3(e)); g(20, f3(n)); g(30, f3(z)); g(70, 32); }
  g(0, 'SEQEND'); g(8, 'BORDE_CAMINO');
  for (const t of tri) {
    const [a, b, c] = t.map((k) => vert[k]);
    g(0, '3DFACE'); g(8, 'TIN');
    [a, b, c, c].forEach((v, k) => { g(10 + k, f3(v[0])); g(20 + k, f3(v[1])); g(30 + k, f3(v[2])); });
  }
  g(0, 'LINE'); g(8, 'LINDERO'); g(10, E0); g(20, N0); g(30, 0); g(11, E0 + ANCHO); g(21, N0); g(31, 0);
  g(0, 'CIRCLE'); g(8, 'POZOS'); g(10, E0 + 100); g(20, N0 + 75); g(30, 0); g(40, 1.5);
  g(0, 'ARC'); g(8, 'LINDERO'); g(10, E0 + ANCHO); g(20, N0 + 75); g(30, 0); g(40, 75); g(50, 270); g(51, 90);
  g(0, 'ENDSEC'); g(0, 'EOF');
  escribir('terreno_R12.dxf', L.join('\r\n') + '\r\n', 'latin1');
}

// 4) LandXML 1.2: puntos COGO, superficie TIN y un eje (recta + curva + recta)
{
  const pts = puntos.map((q) => `    <CgPoint name="${q.p}" code="${xml(q.d)}">${f3(q.n)} ${f3(q.e)} ${f3(q.z)}</CgPoint>`).join('\n');
  const pnts = vert.map((v, k) => `          <P id="${k + 1}">${f3(v[1])} ${f3(v[0])} ${f3(v[2])}</P>`).join('\n');
  const caras = tri.map((t) => `          <F>${t.map((k) => k + 1).join(' ')}</F>`).join('\n');
  const yN = (x) => f3(N0 + x), xE = (x) => f3(E0 + x);  // LandXML usa "Norte Este"
  escribir('terreno.xml', `<?xml version="1.0" encoding="UTF-8"?>
<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="2026-12-10" time="00:00:00">
  <Units><Metric areaUnit="squareMeter" linearUnit="meter" volumeUnit="cubicMeter" temperatureUnit="celsius" pressureUnit="milliBars" angularUnit="decimal degrees" directionUnit="decimal degrees"/></Units>
  <CoordinateSystem epsgCode="25830" name="ETRS89 / UTM zone 30N"/>
  <Application name="HTMLCAD crear-muestras" version="0"/>
  <CgPoints>
${pts}
  </CgPoints>
  <Surfaces>
    <Surface name="Terreno sintético">
      <Definition surfType="TIN">
        <Pnts>
${pnts}
        </Pnts>
        <Faces>
${caras}
        </Faces>
      </Definition>
    </Surface>
  </Surfaces>
  <Alignments name="Ejes">
    <Alignment name="Eje 1" length="${(80 + Math.PI * 30 / 2 + 60).toFixed(3)}" staStart="0">
      <CoordGeom>
        <Line><Start>${yN(20)} ${xE(10)}</Start><End>${yN(20)} ${xE(90)}</End></Line>
        <Curve rot="ccw" radius="30" length="${(Math.PI * 30 / 2).toFixed(3)}"><Start>${yN(20)} ${xE(90)}</Start><Center>${yN(50)} ${xE(90)}</Center><End>${yN(50)} ${xE(120)}</End></Curve>
        <Line><Start>${yN(50)} ${xE(120)}</Start><End>${yN(110)} ${xE(120)}</End></Line>
      </CoordGeom>
    </Alignment>
  </Alignments>
</LandXML>
`);
}

// 5) GeoJSON (RFC 7946: lon/lat WGS84; se toma ETRS89 ≈ WGS84)
{
  const feats = puntos.slice(0, 50).map((q) => ({ type: 'Feature', properties: { punto: q.p, codigo: q.d, z: +f3(q.z) }, geometry: { type: 'Point', coordinates: [...ll(q.e, q.n), +f3(q.z)] } }));
  feats.push({ type: 'Feature', properties: { nombre: 'Borde de camino' }, geometry: { type: 'LineString', coordinates: borde.map(([e, n, z]) => [...ll(e, n), +f3(z)]) } });
  feats.push({ type: 'Feature', properties: { nombre: 'Parcela' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [ANCHO, 0], [ANCHO, ALTO], [0, ALTO], [0, 0]].map(([x, y]) => ll(E0 + x, N0 + y))] } });
  escribir('terreno.geojson', JSON.stringify({ type: 'FeatureCollection', features: feats }, null, 1));
}

// 6) KML: puntos, borde y parcela
{
  const c = (e, n, z) => ll(e, n).join(',') + (z !== undefined ? ',' + f3(z) : '');
  const marcas = puntos.slice(0, 50).map((q) => `  <Placemark><name>${q.p}</name><description>${xml(q.d)}</description><Point><coordinates>${c(q.e, q.n, q.z)}</coordinates></Point></Placemark>`).join('\n');
  escribir('terreno.kml', `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Terreno sintético</name>
${marcas}
  <Placemark><name>Borde de camino</name><LineString><coordinates>${borde.map(([e, n, z]) => c(e, n, z)).join(' ')}</coordinates></LineString></Placemark>
  <Placemark><name>Parcela</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${[[0, 0], [ANCHO, 0], [ANCHO, ALTO], [0, ALTO], [0, 0]].map(([x, y]) => c(E0 + x, N0 + y)).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
</Document></kml>
`);
}

// 7) GPX: waypoints y un track por el borde
{
  const wpt = puntos.slice(0, 20).map((q) => { const [lo, la] = ll(q.e, q.n); return `  <wpt lat="${la}" lon="${lo}"><ele>${f3(q.z)}</ele><name>${q.p}</name><desc>${xml(q.d)}</desc></wpt>`; }).join('\n');
  const trk = borde.map(([e, n, z]) => { const [lo, la] = ll(e, n); return `      <trkpt lat="${la}" lon="${lo}"><ele>${f3(z)}</ele></trkpt>`; }).join('\n');
  escribir('terreno.gpx', `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="HTMLCAD crear-muestras" xmlns="http://www.topografix.com/GPX/1/1">
${wpt}
  <trk><name>Borde de camino</name><trkseg>
${trk}
  </trkseg></trk>
</gpx>
`);
}
console.log('Hecho.');
