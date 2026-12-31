// Pruebas unitarias en Node (sin navegador) sobre el código fuente: proyecciones contra los ejemplos
// de la guía EPSG 7-2, lectores sobre las muestras, detección de columnas en TXT, ida y vuelta de los escritores y DXF binario.
// Uso: node pruebas/unitarias.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(AQUI, '..', 'fuente', 'src');
const imp = (p) => import(pathToFileURL(path.join(SRC, p)).href);
const CRS = await imp('nucleo/crs.js');
const { leer, detectar } = await imp('lectores/index.js');
const { fusionarPuntos, prepararCapas } = await imp('escritores/comun.js');
const { escribirDxf, nombreCapaR12 } = await imp('escritores/dxf.js');
const { escribirPuntos } = await imp('escritores/puntos.js');
const { escribirKmz, escribirGeoJson } = await imp('escritores/geo.js');

let fallos = 0;
const ok = (c, t) => { console.log((c ? '  ✔ ' : '  ✘ ') + t); if (!c) fallos++; };
const M = (f) => new Uint8Array(fs.readFileSync(path.join(AQUI, 'muestras', f)));
const suma = (a, f) => a.capas.reduce((s, c) => s + f(c), 0);
const nPts = (a) => suma(a, (c) => c.puntos.xyz.length / 3);
const nTri = (a) => suma(a, (c) => (c.tin ? c.tin.tri.length / 3 : 0));

console.log('Proyecciones');
{
  // EPSG Guidance Note 7-2, ejemplo TM (OSGB 1936 / British National Grid)
  const tm = CRS.proyeccion({ m: 'tm', p: [49, -2, 0.9996012717, 400000, -100000], a: 6377563.396, f: 299.3249646 });
  const [e, n] = tm.directa(0.5, 50.5);
  ok(Math.hypot(e - 577274.99, n - 69740.50) < 0.01, `TM directa (guía EPSG 7-2): ${e.toFixed(3)} ${n.toFixed(3)}`);
  const [lo, la] = tm.inversa(577274.99, 69740.50);
  ok(Math.abs(lo - 0.5) < 1e-7 && Math.abs(la - 50.5) < 1e-7, 'TM inversa (guía EPSG 7-2)');
  // EPSG 7-2, ejemplo LCC de 2 paralelos (NAD27 / Texas South Central), pies topográficos pasados a metros
  const ft = 1200 / 3937;
  const lcc = CRS.proyeccion({ m: 'lcc', p: [28 + 23 / 60, 30 + 17 / 60, 27 + 50 / 60, -99, 2000000 * ft, 0], a: 6378206.4, f: 294.9786982 });
  const [e2, n2] = lcc.directa(-96, 28.5);
  ok(Math.hypot(e2 - 2963503.91 * ft, n2 - 254759.80 * ft) < 0.01, `LCC directa (guía EPSG 7-2): ${(e2 / ft).toFixed(2)} ${(n2 / ft).toFixed(2)} ftUS`);
  const [lo2, la2] = lcc.inversa(2963503.91 * ft, 254759.80 * ft);
  ok(Math.abs(lo2 + 96) < 1e-7 && Math.abs(la2 - 28.5) < 1e-7, 'LCC inversa (guía EPSG 7-2)');
  // ida y vuelta en todos los sistemas
  let peor = 0;
  const sistemas = [{ fam: 'etrs', zona: 30 }, { fam: 'utm', zona: 18, sur: true }, ...CRS.NAC.map((r) => ({ fam: 'nac', epsg: r[0] }))];
  for (const s of sistemas) {
    const g = CRS.aGeo(s), d = CRS.deGeo(s);
    const caja = s.fam === 'nac' ? CRS.NAC.find((r) => r[0] === s.epsg)[7] : s.fam === 'etrs' ? [-6, 36, 0, 44] : [-78, -20, -72, -1];
    for (let k = 0; k < 25; k++) {
      const lon = caja[0] + (caja[2] - caja[0]) * ((k % 5) + 0.5) / 5, lat = caja[1] + (caja[3] - caja[1]) * (Math.floor(k / 5) + 0.5) / 5;
      const [x, y] = d(lon, lat), [x2, y2] = d(...g(x, y));
      peor = Math.max(peor, Math.hypot(x2 - x, y2 - y));
    }
  }
  ok(peor < 1e-3, `Ida y vuelta en ${sistemas.length} sistemas: error máximo ${peor.toExponential(1)} m`);
  ok(CRS.deEpsg(25830)?.fam === 'etrs' && CRS.deEpsg(32718)?.sur === true && CRS.deEpsg(4326)?.fam === 'geo', 'Códigos EPSG reconocidos');
  ok(CRS.deTexto('PROJCS["ETRS89 / UTM zone 30N",GEOGCS["ETRS89"]]')?.zona === 30, 'Sistema desde WKT (.prj)');
}

console.log('Lectores');
const A = {};
{
  const auto = async (f, op) => { const d = detectar(f, M(f).subarray(0, 4096)); return leer(d.tipo, f, M(f), op); };
  A.csv = await auto('puntos_PENZD.csv', { sep: ',', dec: '.', cabecera: false, papeles: ['P', 'E', 'N', 'Z', 'D'], nombres: ['p', 'e', 'n', 'z', 'd'], porCodigo: true, crs: { fam: 'etrs', zona: 30 } });
  A.txt = await auto('puntos_PNEZD_ansi.txt', { sep: '\t', dec: ',', cabecera: false, papeles: ['P', 'N', 'E', 'Z', 'D'], nombres: ['p', 'n', 'e', 'z', 'd'], porCodigo: true, crs: { fam: 'etrs', zona: 30 } });
  A.xml = await auto('terreno.xml'); A.dxf = await auto('terreno_R12.dxf');
  A.gj = await auto('terreno.geojson'); A.kml = await auto('terreno.kml'); A.gpx = await auto('terreno.gpx');
  ok(nPts(A.csv) === 300 && nPts(A.txt) === 300, 'CSV y TXT: 300 puntos cada uno');
  ok(nPts(A.xml) === 300 && nTri(A.xml) === 600, 'LandXML: 300 puntos y 600 triángulos');
  ok(nPts(A.dxf) === 300 && nTri(A.dxf) === 600, 'DXF R12: 300 puntos y 600 caras');
  ok(nPts(A.gj) === 50 && nPts(A.kml) === 50 && nPts(A.gpx) === 20, 'GeoJSON, KML (50) y GPX (20)');
  // el mismo punto en CSV y TXT (columnas en otro orden y decimal coma)
  const p1 = (a) => { for (const c of a.capas) { const i = (c.puntos.attr || []).findIndex((t) => String(t?.punto) === '1'); if (i >= 0) return [...c.puntos.xyz.subarray(i * 3, i * 3 + 3)]; } return null; };
  const a1 = p1(A.csv), b1 = p1(A.txt), c1 = p1(A.xml);
  ok(a1 && b1 && c1 && Math.hypot(a1[0] - b1[0], a1[1] - b1[1], a1[2] - b1[2]) < 1e-6 && Math.hypot(a1[0] - c1[0], a1[1] - c1[1]) < 1e-6, 'Punto 1 idéntico en CSV, TXT y LandXML');
  const det = (f) => detectar(f, new Uint8Array(0)).tipo;
  ok(det('a.asc') === 'puntos' && detectar('m.asc', new TextEncoder().encode('ncols 10\n')).tipo === 'asc', 'Un .asc con «ncols» se reconoce como MDT en malla; uno sin ella, como puntos');
}

console.log('Detección de columnas en puntos de texto');
{
  const { analizarPuntos, leerPuntos } = await imp('lectores/puntos.js');
  const pap = (t) => analizarPuntos(t).papeles.join('');
  const enc = (f) => new TextDecoder('windows-1252').decode(M(f));
  ok(pap(new TextDecoder().decode(M('puntos_PENZD.csv'))) === 'PENZD' && pap(enc('puntos_PNEZD_ansi.txt')) === 'PNEZD', 'Las muestras con número entero siguen detectándose como PENZD y PNEZD');
  // nombre con letras y código, como los TXT de las estaciones (el último punto sin código)
  const cods = ['ACE', 'ACE', 'BOR', 'ACE', 'P', 'P'];
  const tx = cods.map((c, i) => `TS${String(42 - i).padStart(4, '0')},${450740 + i}.892,${4481396 + i}.329,675.611,${c}`).join('\r\n') + '\r\n01012026_080000,450742.259,4481394.419,677.177,\r\n';
  const p1 = analizarPuntos(tx);
  ok(p1.papeles.join('') === 'PENZD', `Nombre con letras, X, Y, Z y código: ${p1.papeles.join('')}`);
  const a1 = leerPuntos(tx, 'acera.txt', { ...p1, porCodigo: true, crs: { fam: 'local' } });
  const capas1 = a1.capas.map((c) => c.nombre).sort().join(',');
  ok(capas1 === '(sin código),ACE,BOR,P' && a1.capas.find((c) => c.nombre === 'BOR').puntos.attr[0].punto === 'TS0040', `Capas por el código, no por el nombre: ${capas1}`);
  // solo nombre y coordenadas: los nombres no se repiten, así que no son códigos
  ok(pap(cods.map((c, i) => `BL-${60 + i} 450895.48${i} 4481989.62${i} 579.00${i}`).join('\n')) === 'PENZ', 'Solo nombre con letras y coordenadas: PENZ');
  // código delante de las coordenadas (se repite): sigue siendo código
  ok(pap(cods.map((c, i) => `${c},45074${i}.1,448139${i}.2,675.6`).join('\n')) === 'DENZ', 'Código repetido delante de las coordenadas: DENZ');
  // con cabecera: manda el nombre de la columna
  ok(pap('Descripción;Nombre;X;Y;Z\nACE;V20;450912,749;4482006,433;580,611\nBOR;V21;450916,217;4482006,234;580,609\nACE;V22;450918,582;4482002,957;580,384') === 'DPENZ', 'Con cabecera, «Nombre» es el punto y «Descripción» el código');
  // separador al final de cada línea: la columna vacía no estropea la detección
  ok(pap(cods.map((c, i) => `${c},45074${i}.1,448139${i}.2,675.6,`).join('\n')) === 'DENZ-' && pap(cods.map((c, i) => `TS00${i},45074${i}.1,448139${i}.2,675.6,`).join('\n')) === 'PENZ-',
    'Separador al final de la línea: la columna vacía se ignora (DENZ- y PENZ-)');
  // «Notas» o «Norte» en la cabecera no son «Nº»; «Nº», «Pto», «ID»… sí
  const cab = (h) => pap(`${h};X;Y;Z\nA1;450912,7;4482006,4;580,6\nA2;450916,2;4482006,2;580,6\nA3;450918,5;4482002,9;580,3`)[0];
  const siP = ['Nº', 'No.', 'N.', 'Num', 'Número', 'Punto', 'Pto', 'Nombre', 'ID', 'Nombre punto'].filter((h) => cab(h) !== 'P');
  const noP = ['Notas', 'Nota', 'Observaciones'].filter((h) => cab(h) === 'P');
  ok(!siP.length && !noP.length, `Cabecera de la columna del punto: Nº, Pto, ID… sí; Notas, Observaciones no${siP.length || noP.length ? ' (fallan: ' + [...siP, ...noP] + ')' : ''}`);
}

console.log('Escritores (ida y vuelta)');
{
  const etrs = { fam: 'etrs', zona: 30 };
  const { capas } = prepararCapas([A.xml], () => true, etrs, etrs);
  // DXF R12 → lector propio
  const d = escribirDxf(capas, { decimales: 3, numeros: true, altura: 0.5 });
  const dxf = await leer('dxf', 'x.dxf', d.bytes);
  ok(nPts(dxf) === 300 && nTri(dxf) === 600, `DXF R12 escrito y releído: ${nPts(dxf)} puntos, ${nTri(dxf)} triángulos`);
  const p = capas[0].puntos.xyz, q = dxf.capas.find((c) => c.puntos.xyz.length).puntos.xyz;
  ok(Math.abs(p[0] - q[0]) < 0.0006 && Math.abs(p[1] - q[1]) < 0.0006 && Math.abs(p[2] - q[2]) < 0.0006, 'DXF: coordenadas conservadas a 3 decimales');
  ok(nombreCapaR12('Superficie (Terreno) sintético') === 'SUPERFICIE__TERRENO__SINTÉTICO' && nombreCapaR12('x'.repeat(40)).length === 31, 'Nombres de capa R12 saneados');
  const texto = new TextDecoder('windows-1252').decode(d.bytes);
  ok(/\r\n\$ACADVER\r\n  1\r\nAC1009\r\n/.test(texto) || /AC1009/.test(texto), 'DXF: versión AC1009 (R12)');
  // V0.7.3: DXF con líneas sin códigos (Leica) + TXT con los mismos puntos y su código → puntos unidos, bloques, capa por código
  {
    const capa = (nombre, pts, lineas = []) => ({ nombre, color: '#ff0000', visible: true, puntos: { xyz: Float64Array.from(pts.flatMap((p) => p.slice(0, 3))), attr: pts.some((p) => p[3]) ? pts.map((p) => p[3] || null) : null }, lineas: lineas.map((l) => ({ xyz: Float64Array.from(l.flat()), cerrada: false, attr: null })), poligonos: [], textos: [], tin: null });
    const P = [[440000, 4470000, 600], [440010, 4470000, 600.5], [440010, 4470010, 601]];
    const leica = capa('0', P.map((p) => [...p, { tipo: 'POINT' }]), [P]);
    const txt = capa('BORD A', P.map((p, i) => [p[0] + 0.0004, p[1], p[2], { punto: '000' + (i + 1), codigo: 'BORD A' }]).concat([[440020, 4470020, NaN, { punto: '9', codigo: '' }]]));
    const f = fusionarPuntos([leica, txt], 0.001);
    ok(f.unidos === 3 && f.capas[0].puntos.xyz.length === 0 && f.capas[1].puntos.xyz.length === 12 && f.capas[1].puntos.attr[0].tipo === undefined && f.capas[1].puntos.attr[0].codigo === 'BORD A',
      `Puntos duplicados: ${f.unidos} unidos, quedan los del TXT (sin los campos internos del DXF)`);
    ok(fusionarPuntos([leica, txt], 0.0001).unidos === 0, 'Con una tolerancia menor que la separación no se unen');
    // V0.7.4: al unir no se heredan tipo y handle del otro punto; cotas en metros aunque la tolerancia vaya en grados
    const gl = (pts) => capa('g', pts);
    const fg = fusionarPuntos([gl([[-3.7, 40.4, 600.0004, { tipo: 'POINT', handle: 'A1' }]]), gl([[-3.7, 40.4, 600, { punto: '1', codigo: 'X' }]])], 0.001 / 111320, 0.001);
    ok(fg.unidos === 1 && fg.cotasDistintas === 0 && JSON.stringify(fg.capas[1].puntos.attr[0]) === '{"punto":"1","codigo":"X"}',
      `En geográficas, 0,4 mm de cota no es «cota distinta» y no se heredan tipo ni handle: ${JSON.stringify(fg.capas[1].puntos.attr[0])}`);
    // líneas a su capa con la tolerancia elegida: vértices a 3 mm de los puntos, tolerancia 5 mm
    const P5 = P.map((p) => [p[0] + 0.003, p[1], p[2]]);
    const l5 = capa('0', [], [P5]);
    const t5 = escribirDxf([l5, txt], { decimales: 3, capaCodigo: true, tolerancia: 0.005 });
    const t1 = escribirDxf([l5, txt], { decimales: 3, capaCodigo: true, tolerancia: 0.001 });
    const dec = (r) => new TextDecoder('windows-1252').decode(r.bytes);
    ok(/POLYLINE\r\n8\r\nBORD_A\r\n/.test(dec(t5)) && /POLYLINE\r\n8\r\n0\r\n/.test(dec(t1)), 'La línea va a la capa de su código con la tolerancia elegida (5 mm sí, 1 mm no)');
    const tj = escribirDxf([capa('j', [[1, 1, 0, { codigo: 'BORD A' }], [2, 2, 0, { codigo: 'BORD_A' }]])], { capaCodigo: true });
    ok(tj.avisos.some((x) => /«BORD A» y «BORD_A» → BORD_A/.test(x)), `Aviso de códigos que comparten capa: ${tj.avisos.join(' ')}`);
    const d2 = escribirDxf(f.capas, { decimales: 3, numeros: true, codigos: true, cotas: true, altura: 0.3, bloques: true, capaCodigo: true });
    const t2 = new TextDecoder('windows-1252').decode(d2.bytes);
    ok((t2.match(/\r\nINSERT\r\n/g) || []).length === 4 && /ATTDEF[\s\S]*ENDBLK/.test(t2) && /\r\n8\r\nBORD_A\r\n66\r\n1\r\n/.test(t2) && /POLYLINE\r\n8\r\nBORD_A\r\n/.test(t2),
      'DXF con bloques: cada punto es un INSERT de PUNTO en la capa de su código, y la línea va a esa capa');
    const re2 = await leer('dxf', 'b.dxf', d2.bytes);
    const at = re2.capas.find((c) => c.nombre === 'BORD_A').puntos.attr.find((a) => a.NUMERO === '0001');
    ok(at && at.COTA === '600.000' && at.CODIGO === 'BORD A', `Bloque releído con sus atributos: ${JSON.stringify(at)}`);
    const d3 = escribirDxf(f.capas, { decimales: 3, cotas: true, altura: 0.5 });
    ok(/\r\n8\r\nCOTAS\r\n[\s\S]*?\r\n1\r\n600\.500\r\n/.test(new TextDecoder('windows-1252').decode(d3.bytes)), 'DXF sin bloques: textos de cota en la capa COTAS');
    // V0.7.11: la cota va en cada vértice también en las líneas horizontales (Leica no lee la de la cabecera de la 2D)
    const h1 = [[440000, 4470000, 567.05], [440010, 4470000, 567.05], [440010, 4470010, 567.05]];
    const cab = capa('H', [], [h1, h1.map((p) => [p[0], p[1], 0]), h1.map((p) => [p[0], p[1], NaN]), [h1[0], [440010, 4470000, NaN]], P]);
    cab.poligonos = [{ anillos: [Float64Array.from([...h1, h1[0]].flat())], attr: null }];
    const dh = escribirDxf([cab], { decimales: 3 });
    const pol = dec(dh).split('\r\nPOLYLINE\r\n').slice(1).map((s) => {
      const [c, ...v] = s.split('\r\nSEQEND\r\n')[0].split('\r\nVERTEX\r\n');
      return c.match(/\r\n70\r\n(\d+)/)[1] + ':' + v.map((x) => (/^8\r\nH\r\n70\r\n32\r\n10\r\n/.test(x) ? '' : '2d') + x.match(/\r\n30\r\n([^\r]+)/)[1]).join(' ');
    });
    ok(pol.join('|') === '8:567.05 567.05 567.05|0:2d0 2d0 2d0|0:2d0 2d0 2d0|8:567.05 567.05|8:600 600.5 601|9:567.05 567.05 567.05',
      `DXF: líneas horizontales con cota como POLYLINE 3D con la Z en cada vértice; sin cota o a 0, 2D (${pol.join(' | ')})`);
    const rh = await leer('dxf', 'h.dxf', dh.bytes), lh = rh.capas.flatMap((c) => c.lineas), ph = rh.capas.flatMap((c) => c.poligonos);
    ok(lh.length + ph.length === 6 && lh[0].xyz.length === 9 && [2, 5, 8].every((i) => lh[0].xyz[i] === 567.05), 'La línea horizontal releída conserva su cota');
  }
  // CSV → lector de puntos
  const c = escribirPuntos(capas, { orden: 'PNEZD', sep: ';', dec: ',', cabecera: false, cod: 'utf-8', fin: '\r\n', decimales: 3 });
  const csv = await leer('puntos', 'x.csv', c.bytes, { sep: ';', dec: ',', cabecera: false, papeles: ['P', 'N', 'E', 'Z', 'D'], nombres: ['p', 'n', 'e', 'z', 'd'], porCodigo: false, crs: etrs });
  ok(nPts(csv) === 300, `CSV PNEZD (punto y coma, decimal coma) releído: ${nPts(csv)} puntos`);
  // KMZ y GeoJSON (en geográficas) → lectores, y de vuelta a UTM
  const geo = prepararCapas([A.xml], () => true, { fam: 'geo' }, etrs).capas;
  const kmz = await escribirKmz(geo, 'prueba');
  const k = await leer('kmz', 'x.kmz', kmz.bytes);
  ok(nPts(k) === 300, `KMZ escrito y releído: ${nPts(k)} puntos`);
  const g = escribirGeoJson(geo);
  const gj = await leer('geojson', 'x.geojson', g.bytes);
  const vuelta = prepararCapas([gj], () => true, etrs, etrs).capas;
  const r = vuelta.find((cc) => cc.puntos.xyz.length).puntos.xyz;
  ok(Math.hypot(r[0] - p[0], r[1] - p[1]) < 0.001, `GeoJSON: UTM → geográficas → UTM, diferencia ${Math.hypot(r[0] - p[0], r[1] - p[1]).toExponential(1)} m`);
}

console.log('DXF binario');
{
  // DXF binario R13+ hecho a mano: códigos de 2 bytes
  const partes = [];
  const enc = new TextEncoder();
  partes.push(enc.encode('AutoCAD Binary DXF\r\n\x1a\x00'));
  const cod = (c) => { const b = new Uint8Array(2); new DataView(b.buffer).setInt16(0, c, true); partes.push(b); };
  const s = (c, v) => { cod(c); partes.push(enc.encode(v), new Uint8Array([0])); };
  const dbl = (c, v) => { cod(c); const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); partes.push(b); };
  const h = (c, v) => { cod(c); const b = new Uint8Array(2); new DataView(b.buffer).setInt16(0, v, true); partes.push(b); };
  s(0, 'SECTION'); s(2, 'HEADER'); s(9, '$ACADVER'); s(1, 'AC1027'); s(0, 'ENDSEC');
  s(0, 'SECTION'); s(2, 'ENTITIES');
  s(0, 'POINT'); s(8, 'Cotas ñ'); h(62, 1); dbl(10, 440100.5); dbl(20, 4474000.25); dbl(30, 601.125);
  s(0, 'LINE'); s(8, 'Ejes'); dbl(10, 0); dbl(20, 0); dbl(30, 0); dbl(11, 10); dbl(21, 5); dbl(31, 2);
  s(0, 'ENDSEC'); s(0, 'EOF');
  const u8 = new Uint8Array(partes.reduce((n, b) => n + b.length, 0));
  partes.reduce((o, b) => (u8.set(b, o), o + b.length), 0);
  const a = await leer('dxf', 'bin.dxf', u8);
  const capa = a.capas.find((c) => c.nombre === 'Cotas ñ');
  ok(capa && capa.puntos.xyz[0] === 440100.5 && capa.puntos.xyz[2] === 601.125, 'Punto leído (capa con «ñ», coordenadas exactas)');
  const l = a.capas.find((c) => c.nombre === 'Ejes')?.lineas[0];
  ok(l && l.xyz[3] === 10 && l.xyz[5] === 2, 'Línea leída');
}

console.log('Documento de puntos (hoja de NoteCAD)');
{
  const D = await imp('nucleo/documento.js');
  const orig = M('puntos_PNEZD_ansi.txt');
  const texto = new TextDecoder('windows-1252').decode(orig);
  const doc = D.crearDocumento({ texto, sep: '\t', dec: ',', papeles: ['P', 'N', 'E', 'Z', 'D'], cod: 'windows-1252', nombre: 'x.txt', crs: { fam: 'etrs', zona: 30 } });
  const ida = D.bytesDe(doc);
  ok(ida.length === orig.length && ida.every((b, i) => b === orig[i]), 'Abrir y guardar sin cambios devuelve el archivo idéntico, byte a byte (Windows-1252, tabulador, decimal coma)');
  const a0 = D.aArchivo(doc);
  ok(a0.capas.reduce((s, c) => s + c.puntos.xyz.length / 3, 0) === 300 && a0.meta.indice.capa[0] >= 0, 'Del documento salen 300 puntos con su fila de origen');
  const x0 = D.valor(doc, 0, 2);
  D.aplicar(doc, [D.cambio(doc, 0, 2, '440200,000')], 'Editar celda');
  const a1 = D.aArchivo(doc), c1 = a1.capas[a1.meta.indice.capa[0]], k1 = a1.meta.indice.punto[0];
  ok(c1.puntos.xyz[k1 * 3] === 440200, 'Editar el Este de la fila 1 mueve su punto');
  D.aplicar(doc, [D.cambio(doc, 0, 4, 'NUEVO')], 'Código');
  const a2 = D.aArchivo(doc);
  ok(a2.capas.some((c) => c.nombre === 'NUEVO' && c.puntos.xyz.length === 3), 'Cambiar el código pasa el punto a la capa de ese código');
  D.deshacer(doc); D.deshacer(doc);
  ok(D.valor(doc, 0, 2) === x0 && D.valor(doc, 0, 4) === texto.split('\r\n')[0].split('\t')[4], 'Deshacer dos veces devuelve el documento al estado inicial');
  D.rehacer(doc);
  ok(D.valor(doc, 0, 2) === '440200,000', 'Rehacer');
  D.deshacer(doc);
  D.insertarFilas(doc, 0, 2); D.eliminarColumnas(doc, 4, 4);
  ok(doc.filas.length === 302 && doc.ncol === 4 && doc.papeles.join('') === 'PNEZ', 'Insertar filas y quitar la columna de código (los papeles siguen a sus columnas)');
  D.deshacer(doc); D.deshacer(doc);
  ok(D.bytesDe(doc).every((b, i) => b === orig[i]), 'Tras deshacer los pasos estructurales, el archivo vuelve a ser idéntico');
  // serie, renumerar, orden y validación
  ok(D.valoresSerie(['1', '2'], 3, '.').join() === '3,4,5' && D.valoresSerie(['P08', 'P09'], 2, '.').join() === 'P10,P11' && D.valoresSerie(['1,50'], 2, ',').join() === '2,50,3,50', 'Series: números, texto con número y decimal coma');
  const v0 = D.validar(doc, true);
  ok(v0.celdas.size === 0 && v0.filas.size === 0, 'El documento de muestra no tiene problemas para Civil 3D');
  D.aplicar(doc, [D.cambio(doc, 5, 0, '1'), D.cambio(doc, 6, 0, '007'), D.cambio(doc, 7, 2, 'abc')], 'Errores');
  const v1 = D.validar(doc, true);
  ok(v1.celdas.size === 3, `Validación: número repetido, ceros a la izquierda y coordenada no numérica (${v1.celdas.size} problemas)`);
  const rn = D.renumerar(doc, { col: 0, modo: 'fix' });
  D.aplicar(doc, rn.ch, 'Renumerar');
  ok(D.validar(doc, true).celdas.size === 1, 'Renumerar en modo «corregir» deja solo el problema de la coordenada');
  D.ordenar(doc, 0, -1);
  ok(D.valor(doc, 0, 0) === String(Math.max(...doc.filas.map((f) => +f[0]))), 'Ordenar por número (descendente, numérico)');
  // documento desde una capa de otro formato
  const capaDxf = A.dxf.capas.find((c) => c.puntos.xyz.length);
  const dd = D.documentoDeCapa(capaDxf, { fam: 'etrs', zona: 30 }, 'd.txt');
  ok(dd.filas.length === capaDxf.puntos.xyz.length / 3 && dd.papeles.join('') === 'PENZD' && D.validar(dd, true).formatoCivil === 'PENZD', 'Editar como puntos: documento PENZD listo para Civil 3D');
}

console.log('Medición');
{
  const { calcular } = await imp('visor/medir.js');
  const etrs = { fam: 'etrs', zona: 30 };
  const r = calcular('dist', [[440000, 4474000, 600], [440300, 4474400, 610]], etrs);
  ok(Math.abs(r.horizontal - 500) < 1e-9 && Math.abs(r.desnivel - 10) < 1e-9 && Math.abs(r.acimut - Math.atan2(300, 400) * 180 / Math.PI) < 1e-9, 'Distancia, desnivel y acimut');
  // factor de escala UTM: k = k0 (1 + x²/(2R²)) aprox.; a 60 km del meridiano central ≈ 0,99964
  const k = CRS.factorEscala(etrs);
  ok(Math.abs(k(500000, 4474000) - 0.9996) < 1e-6 && Math.abs(k(440000, 4474000) - 0.99964) < 2e-5, `Factor de escala UTM: ${k(500000, 4474000).toFixed(7)} en el meridiano central, ${k(440000, 4474000).toFixed(7)} a 60 km`);
  ok(Math.abs(r.elipsoide - r.horizontal / r.k) < 1e-9 && r.elipsoide > r.horizontal, `Distancia sobre el elipsoide: ${r.elipsoide.toFixed(3)} m (cuadrícula ${r.horizontal.toFixed(3)} m)`);
  const ar = calcular('area', [[0, 0, NaN], [100, 0, NaN], [100, 50, NaN], [0, 50, NaN]], { fam: 'local' });
  ok(ar.area === 5000 && ar.perimetro === 300 && !ar.conElipsoide, 'Área y perímetro de un rectángulo (sin sistema)');
  const pl = calcular('lin', [[0, 0, 0], [3, 4, 0], [3, 4, 12]], { fam: 'local' });
  ok(pl.longitud === 5 && pl.longitud3d === 5 + 12, 'Polilínea: longitud 2D y 3D');
}

console.log('Ángulos (V0.7.0)');
{
  const A = await imp('nucleo/angulos.js');
  const { calcular } = await imp('visor/medir.js');
  const SEG = Math.PI / 180 / 3600; // un segundo sexagesimal en radianes
  const sex = (g, m, s) => (g + m / 60 + s / 3600) * Math.PI / 180;
  ok(A.aSexagesimal(sex(123, 45, 12.345678)) === '123° 45′ 12.345678″', 'Sexagesimal con 6 decimales en los segundos');
  ok(A.aSexagesimal(sex(10, 59, 59.9999996)) === '11° 00′ 00.000000″' && A.aSexagesimal(sex(359, 59, 59.9999996)) === '0° 00′ 00.000000″',
    'Acarreo al redondear: nunca sale 60″ ni 360° (10° 59′ 59,9999996″ → 11° 00′ 00″; 359° 59′ 59,9999996″ → 0°)');
  ok(A.aCentesimal(Math.PI) === '200.0000000000 g' && A.aCentesimal(A.PI2 - 1e-13) === '0.0000000000 g' && A.aSexagesimal(-SEG / 2, 1) === '−0° 00′ 00.5″',
    'Centesimal con 10 decimales, vuelta completa y negativos');
  // ida y vuelta: 5000 ángulos al azar escritos con 6 decimales se leen y se vuelven a escribir igual
  let iguales = 0;
  for (let i = 0; i < 5000; i++) {
    const t = Math.floor(Math.random() * 1296000e6), g = Math.floor(t / 3600e6), m = Math.floor(t / 60e6) % 60, us = t % 60e6;
    const txt = `${g}° ${String(m).padStart(2, '0')}′ ${String(Math.floor(us / 1e6)).padStart(2, '0')}.${String(us % 1e6).padStart(6, '0')}″`;
    if (A.aSexagesimal(A.leerAngulo(txt)) === txt) iguales++;
  }
  ok(iguales === 5000, `Ida y vuelta texto → ángulo → texto a 0,000001″: ${iguales} de 5000`);
  ok(Math.abs(A.leerAngulo('123 45 12,345678') - sex(123, 45, 12.345678)) < 1e-15 && Math.abs(A.leerAngulo('137.1234567890g') - 137.123456789 * Math.PI / 200) < 1e-15 &&
    Math.abs(A.deDDMMSS('123.4512345') - sex(123, 45, 12.345)) < 1e-15 && isNaN(A.leerAngulo('12 61 00')) && isNaN(A.leerAngulo('abc')),
    'Lectura: «123 45 12,345678», «137.1234567890g», formato DDD.MMSS de los instrumentos y errores');
  // ángulo recto con coordenadas UTM (incrementos 300/400 y −400/300): error < 0,000001″
  const E = [440150.123, 4474200.456, 0], P1 = [E[0] + 300, E[1] + 400, 0], P2 = [E[0] + 400, E[1] - 300, 0];
  const hz = A.anguloDerechas(P1, E, P2);
  ok(Math.abs(hz - Math.PI / 2) / SEG < 1e-6, `Ángulo recto en coordenadas UTM: error ${(Math.abs(hz - Math.PI / 2) / SEG).toExponential(2)}″ (< 0,000001″)`);
  // contraste con una fórmula independiente (producto vectorial y escalar) sobre una poligonal de ejemplo
  const pol = [[440150.000, 4474200.000], [440198.412, 4474235.678], [440245.105, 4474210.330], [440280.890, 4474165.915], [440230.440, 4474120.450], [440185.110, 4474150.220]];
  let peor = 0;
  pol.forEach((e, i) => {
    const a = pol[(i + pol.length - 1) % pol.length], c = pol[(i + 1) % pol.length];
    const u = [a[0] - e[0], a[1] - e[1]], w = [c[0] - e[0], c[1] - e[1]];
    const indep = A.normalizar(-Math.atan2(u[0] * w[1] - u[1] * w[0], u[0] * w[0] + u[1] * w[1])); // el giro antihorario de u a w, cambiado de signo
    peor = Math.max(peor, Math.abs(A.anguloDerechas(a, e, c) - indep) / SEG);
  });
  ok(peor < 1e-6, `Ángulos a derechas iguales a los de la fórmula independiente: diferencia máxima ${peor.toExponential(2)}″`);
  const ai = A.angulosInteriores(pol), ai2 = A.angulosInteriores([...pol].reverse());
  ok(Math.abs(ai.error) / SEG < 1e-6 && Math.abs(ai2.error) / SEG < 1e-6 && Math.abs(ai.suma - 4 * Math.PI) < 1e-12,
    `Suma de interiores de la poligonal de ejemplo = (6 − 2)·180° en los dos sentidos: diferencia ${A.enSegundos(ai.error)}`);
  // Medir → Ángulo
  const r = calcular('ang', [[0, 100, 10], [0, 0, 0], [100, 0, NaN]], { fam: 'local' });
  ok(Math.abs(r.hz - Math.PI / 2) < 1e-15 && Math.abs(r.conjugado - 1.5 * Math.PI) < 1e-15 && Math.abs(r.deflexion + Math.PI / 2) < 1e-15 &&
    r.acimutAtras === 0 && Math.abs(r.acimutAdelante - Math.PI / 2) < 1e-15 && Math.abs(r.cenitalAtras - Math.atan2(100, 10)) < 1e-15 && isNaN(r.cenitalAdelante),
    'Medir ángulo: a derechas 90°, conjugado 270°, deflexión 90° a la izquierda, acimuts y cenital');
  // V0.7.1: se da el ángulo menor, sea cual sea el orden de los clics
  const r1 = calcular('ang', [[100, 0, 0], [0, 0, 0], [80, 60, 0]], { fam: 'local' }), r2 = calcular('ang', [[80, 60, 0], [0, 0, 0], [100, 0, 0]], { fam: 'local' });
  const agudo = Math.atan2(60, 80);
  ok(Math.abs(r1.angulo - agudo) < 1e-15 && Math.abs(r2.angulo - agudo) < 1e-15 && Math.abs(r1.hz + r2.hz - A.PI2) < 1e-15 && Math.abs(r1.conjugado - (A.PI2 - agudo)) < 1e-15,
    `Ángulo: el menor (${A.aSexagesimal(agudo, 1)}) en los dos órdenes de clic; a derechas cambia (${A.aSexagesimal(r1.hz, 1)} / ${A.aSexagesimal(r2.hz, 1)})`);
  const d = calcular('dist', [[0, 0, 0], [0, -10, 10]], { fam: 'local' });
  ok(Math.abs(d.acimutRad - Math.PI) < 1e-15 && Math.abs(d.cenital - Math.PI / 4) < 1e-15, 'Distancia: acimut 200 g y cenital 50 g');
  const l = calcular('lin', [[0, 0, 0], [0, 10, 0], [10, 10, 0], [10, 20, 0]], { fam: 'local' });
  ok(l.angulos.length === 2 && Math.abs(l.angulos[0] - 1.5 * Math.PI) < 1e-15 && Math.abs(l.angulos[1] - Math.PI / 2) < 1e-15 && l.acimuts.length === 3,
    'Polilínea: ángulo a derechas en cada vértice intermedio y acimut de cada tramo');
}

console.log('Encuadre sin elementos sueltos');
{
  const { cajaRobusta, cajasDeCapa } = await imp('nucleo/encuadre.js');
  const { Capas } = await imp('nucleo/modelo.js');
  const cs = new Capas();
  const { avisarSueltos } = await imp('lectores/index.js');
  // plano de 200 × 100 m en UTM con 500 líneas, una línea larga que sale 5 km y un texto en el borde
  const P = cs.de('PLANO');
  for (let i = 0; i < 500; i++) { const x = 440000 + (i % 50) * 4, y = 4474000 + Math.floor(i / 50) * 10; P.linea([x, y, 600, x + 3, y + 5, 601]); }
  P.linea([440100, 4474050, 600, 445100, 4474050, 600]);
  P.texto(440200, 4474100, 0, 'Borde', 1);
  // tres objetos copiados por error: dos cerca de 0,0 y uno al doble de las coordenadas
  const S = cs.de('ERRORES');
  S.punto(12.6, -24.5, 0); S.punto(0, 0, 0);
  S.linea([880000, 8948000, 0, 880010, 8948005, 0]);
  cs.de('DETALLE').linea([441000, 4474000, 0, 441050, 4474030, 0]);
  const [plano, sueltos, detalle] = cs.cerrar();
  const r = cajaRobusta([cajasDeCapa(plano), cajasDeCapa(sueltos)]);
  ok(r.fuera[0] === 0 && r.fuera[1] === 3, `Elementos sueltos detectados: ${r.fuera.join(' + ')} (se esperan 0 + 3)`);
  ok(r.caja[0] === 440000 && r.caja[1] === 4474000 && r.caja[3] === 445100 && r.caja[4] === 4474100 && r.caja[2] === 0 && r.caja[5] === 601,
    'El encuadre cubre el plano, la línea larga que sale de él y el texto, y deja fuera los sueltos');
  ok(r.todo[0] === 0 && r.todo[4] === 8948005, 'La caja completa sigue disponible (con los sueltos)');
  const limpio = cajaRobusta([cajasDeCapa(plano)]);
  ok(limpio.fuera[0] === 0 && limpio.caja.every((v, i) => v === limpio.todo[i]), 'Sin elementos sueltos, el encuadre es el de siempre');
  // un detalle aparte a 4 tamaños del plano (p. ej. un cuadro de rotulación) no se trata como suelto
  ok(cajaRobusta([cajasDeCapa(plano), cajasDeCapa(detalle)]).fuera[1] === 0, 'Un detalle dibujado al lado del plano se encuadra');
  const a = { capas: [plano, sueltos], avisos: [] };
  avisarSueltos(a);
  ok(a.avisos.length === 1 && /^3 elementos están muy lejos.*ERRORES \(3\)/.test(a.avisos[0]), 'Aviso con el número de elementos sueltos y sus capas');
}

console.log('SIG y MDT');
{
  const { cotaEnMalla } = await imp('lectores/raster.js');
  const { curvasDeNivel } = await imp('nucleo/curvas.js');
  const { escribirShapefile, escribirDbf } = await imp('escritores/shp.js');
  const { escribirLandXml } = await imp('escritores/landxml.js');
  const { Capa } = await imp('nucleo/modelo.js');
  const { leerDbf } = await imp('lectores/shp.js');
  const T = (f) => new TextDecoder().decode(M(f));
  // ESRI ASCII Grid (con su .prj)
  const asc = await leer('asc', 'mdt.asc', M('mdt.asc'), { extra: { prj: T('mdt.prj') } });
  const m = asc.capas[0].malla;
  ok(asc.formato === 'MDT ESRI ASCII Grid' && m.nc === 21 && m.nr === 16 && m.x0 === 440000 && m.y0 === 4474150 && CRS.iguales(asc.crs, { fam: 'etrs', zona: 30 }), `ASC: malla ${m.nc} × ${m.nr} de ${m.dx} m, esquina del centro de celda ${m.x0} ${m.y0}, ${CRS.etiqueta(asc.crs)}`);
  ok(asc.capas[0].tin.tri.length / 3 === 20 * 15 * 2 && Math.abs(m.z[0] - 603.89) < 1e-4, `ASC: ${asc.capas[0].tin.tri.length / 3} triángulos; primera cota ${m.z[0].toFixed(2)}`);
  // cota bilineal: en un centro de celda da su valor; a mitad entre dos, la media
  const z00 = cotaEnMalla(m, 440000, 4474150), zm = cotaEnMalla(m, 440005, 4474150);
  ok(Math.abs(z00 - 603.89) < 1e-4 && Math.abs(zm - (603.89 + 605.69) / 2) < 1e-4 && Number.isNaN(cotaEnMalla(m, 439000, 4474000)), `Cota en la malla: ${z00.toFixed(3)} en el centro; ${zm.toFixed(3)} a mitad; fuera, sin cota`);
  // GeoTIFF: el mismo MDT en Float32 con nodata; y una ortofoto RGB
  let gt = null;
  try { gt = await import(pathToFileURL(path.join(process.env.HTMLCAD_TRABAJO || path.join(AQUI, '..', 'compilacion'), 'build', 'node_modules', 'geotiff', 'dist-module', 'geotiff.js')).href); } catch { /* sin compilar todavía */ }
  if (!gt) ok(false, 'GeoTIFF: no está geotiff.js en la carpeta de compilación (compila primero)');
  else {
    const tif = await leer('tiff', 'mdt.tif', M('mdt.tif'), {}, { geotiff: gt });
    const mt = tif.capas[0].malla;
    let igual = mt.nc === m.nc && mt.nr === m.nr && Math.abs(mt.x0 - m.x0) < 1e-6 && Math.abs(mt.y0 - m.y0) < 1e-6;
    for (let i = 0; igual && i < m.z.length; i++) igual = Math.abs(mt.z[i] - m.z[i]) < 1e-3;
    ok(tif.formato === 'GeoTIFF (MDT)' && igual && CRS.iguales(tif.crs, { fam: 'etrs', zona: 30 }), 'GeoTIFF Float32: misma malla y cotas que el ASC, sistema EPSG:25830 de las claves GeoTIFF');
    const orto = await leer('tiff', 'orto_rgb.tif', M('orto_rgb.tif'), {}, { geotiff: gt });
    const im = orto.capas[0].imagen;
    ok(orto.formato === 'GeoTIFF (ortofoto)' && im.ancho === 48 && im.alto === 32 && im.rgba.length === 48 * 32 * 4 && Math.abs(im.caja[2] - im.caja[0] - 24) < 1e-6, `GeoTIFF RGB: ortofoto ${im.ancho} × ${im.alto}, ${im.caja[2] - im.caja[0]} m de ancho`);
  }
  // Shapefile con su .dbf (UTF-8 por el .cpg) y .prj
  const shp = await leer('shp', 'catastro_parcelas.shp', M('catastro_parcelas.shp'), { extra: { dbf: M('catastro_parcelas.dbf'), prj: T('catastro_parcelas.prj'), cpg: T('catastro_parcelas.cpg') } });
  const pol = shp.capas[0].poligonos;
  ok(pol.length === 6 && CRS.iguales(shp.crs, { fam: 'etrs', zona: 30 }) && pol[0].attr.nationalCa === '7060505VK4776A', `Shapefile: ${pol.length} parcelas con atributos (${pol[0].attr.nationalCa}) y ${CRS.etiqueta(shp.crs)} del .prj`);
  // GML de Catastro
  const gml = await leer('gml', 'catastro_parcelas.gml', M('catastro_parcelas.gml'));
  const p0 = gml.capas.find((c) => c.nombre === 'Parcelas').poligonos[0];
  const area = (r) => { let s2 = 0; const n = r.length / 3; for (let i = 0; i < n; i++) { const j = (i + 1) % n; s2 += r[i * 3] * r[j * 3 + 1] - r[j * 3] * r[i * 3 + 1]; } return Math.abs(s2 / 2); };
  ok(gml.formato === 'GML (Catastro INSPIRE)' && gml.capas[0].poligonos.length === 4 && p0.attr.nationalCadastralReference === '7060505VK4776A' && Math.abs(area(p0.anillos[0]) - +p0.attr.areaValue) < 1, `GML de Catastro: 4 parcelas; ${p0.attr.nationalCadastralReference}, área dibujada ${area(p0.anillos[0]).toFixed(1)} m² frente a ${p0.attr.areaValue} m² del Catastro`);
  ok(area(pol[0].anillos[0]).toFixed(2) === area(p0.anillos[0]).toFixed(2), 'La misma parcela da la misma área leída del GML y del Shapefile');
  // DBF: codificaciones
  const dbf = escribirDbf([{ nombre: 'Peñón', n: '12.5' }, { nombre: 'Árbol', n: '-3' }]);
  const rl = leerDbf(dbf, 'UTF-8');
  ok(rl.filas[0].nombre === 'Peñón' && +rl.filas[1].n === -3 && rl.campos.find((c) => c.nombre === 'n').tipo === 'N', 'DBF: texto UTF-8 y números (campo N) de ida y vuelta');
  // curvas de nivel en una superficie conocida: plano inclinado z = x / 10 → rectas (la cota mínima, 0, es el borde: no sale)
  const cv = curvasDeNivel({ malla: { nc: 11, nr: 11, x0: 0, y0: 100, dx: 10, dy: 10, z: Float32Array.from({ length: 121 }, (_, i) => (i % 11)) } }, { equidistancia: 2, maestra: 5 });
  const rectas = cv.niveles.every((n) => n.lineas.length === 1 && n.lineas[0].xyz.every((v, i) => i % 3 !== 0 || Math.abs(v - n.cota * 10) < 1e-9));
  ok(cv.niveles.length === 5 && rectas && cv.niveles.filter((n) => n.maestra).map((n) => n.cota).join() === '10', `Curvas en un plano: ${cv.niveles.length} rectas a x = 10·cota; maestras ${cv.niveles.filter((n) => n.maestra).map((n) => n.cota).join(' y ')}`);
  // cono: la curva de cota L es un círculo de radio 4·(100 − L)
  const N = 81, zc = new Float32Array(N * N);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) zc[r * N + c] = 100 - Math.hypot(c - 40, r - 40) / 4;
  const co = curvasDeNivel({ malla: { nc: N, nr: N, x0: 0, y0: 80, dx: 1, dy: 1, z: zc } }, { equidistancia: 2.5, base: 0.3, zmin: 91 }); // solo los círculos que caben enteros en la malla
  let dmax = 0, cerradas = true;
  for (const n of co.niveles) for (const l of n.lineas) { cerradas &&= l.cerrada; for (let i = 0; i < l.xyz.length; i += 3) dmax = Math.max(dmax, Math.abs(Math.hypot(l.xyz[i] - 40, l.xyz[i + 1] - 40) - 4 * (100 - n.cota))); }
  ok(co.niveles.length >= 3 && cerradas && dmax < 0.03, `Curvas en un cono: ${co.niveles.length} círculos cerrados, desvío máximo ${dmax.toFixed(3)} m del radio exacto`);
  // escritores: Shapefile y LandXML de ida y vuelta
  const pts = new Capa('Puntos', '#000'); pts.punto(440010.5, 4474020.25, 605.125, { punto: '7', codigo: 'POZO' });
  const capas = [...gml.capas, pts.cerrar(), asc.capas[0]];
  const zs = await escribirShapefile(capas, { fam: 'etrs', zona: 30 }, 'prueba');
  const rz = await leer('zip', 'prueba.zip', zs.bytes);
  const rp = rz.capas.find((c) => c.poligonos.length), rpt = rz.capas.find((c) => c.puntos.xyz.length);
  ok(rp.poligonos.length === 4 && area(rp.poligonos[0].anillos[0]).toFixed(2) === area(p0.anillos[0]).toFixed(2) && CRS.iguales(rz.crs, { fam: 'etrs', zona: 30 }) && rpt.puntos.xyz[2] === 605.125 && zs.avisos.some((t) => /superficies/.test(t)),
    'Shapefile exportado (ZIP): se vuelve a leer con sus 4 parcelas, la misma área, el punto con su cota y el .prj; avisa de que la superficie no va');
  const lx = escribirLandXml(capas, { crs: { fam: 'etrs', zona: 30 } });
  const rx = await leer('landxml', 'p.xml', lx.bytes);
  const s0 = asc.capas[0].tin, s1 = rx.capas.find((c) => c.tin)?.tin;
  ok(s1 && s1.tri.length === s0.tri.length && s1.xyz.every((v, i) => Math.abs(v - s0.xyz[i]) < 1e-3) && nPts(rx) === 1 && CRS.iguales(rx.crs, { fam: 'etrs', zona: 30 }) && rx.capas.find((c) => c.lineas.length).lineas.length === 4,
    'LandXML exportado: superficie idéntica, el punto COGO, las 4 parcelas como polilíneas y el EPSG');
}

console.log('SIG y MDT: arreglos de la revisión (V0.5.1)');
{
  const R = await imp('lectores/raster.js');
  const C = await imp('nucleo/curvas.js');
  const { escribirShapefile, escribirDbf } = await imp('escritores/shp.js');
  const { leerDbf } = await imp('lectores/shp.js');
  const { escribirLandXml } = await imp('escritores/landxml.js');
  const { escribirSvg } = await imp('escritores/svg.js');
  const { Capa } = await imp('nucleo/modelo.js');
  const lineas = (r) => r.niveles.reduce((s2, n) => s2 + n.lineas.length, 0);
  // 1) TIN de triángulos sueltos (3DFACE): curvas enteras, como las del mismo terreno en LandXML
  const dxf = await leer('dxf', 'terreno_R12.dxf', M('terreno_R12.dxf')), lx = await leer('landxml', 'terreno.xml', M('terreno.xml'));
  const cd = C.curvasDeNivel({ tin: dxf.capas.find((c) => c.tin).tin }, { equidistancia: 1 }), cl = C.curvasDeNivel({ tin: lx.capas.find((c) => c.tin).tin }, { equidistancia: 1 });
  ok(lineas(cd) === lineas(cl) && cd.niveles.every((n) => n.lineas.every((l) => l.xyz.length > 6)), `Curvas de un TIN de DXF (triángulos sueltos): ${lineas(cd)} curvas, igual que el mismo terreno en LandXML (${lineas(cl)})`);
  // 2) demasiados tramos: error claro con la equidistancia mínima, sin gastar memoria
  const antes = C.LIMITE_CURVAS.tramos; C.LIMITE_CURVAS.tramos = 100;
  let msg = '';
  try { C.curvasDeNivel({ tin: lx.capas.find((c) => c.tin).tin }, { equidistancia: 0.1 }); } catch (e) { msg = e.message; }
  C.LIMITE_CURVAS.tramos = antes;
  ok(/saldrían [\d.]+ tramos.*equidistancia de [\d,]+ m o más/.test(msg), `Demasiados tramos: «${msg.slice(0, 90)}…»`);
  // 3) DBF: los códigos con ceros a la izquierda siguen siendo texto
  const d = leerDbf(escribirDbf([{ label: '05', punto: '001', n: '12', g: '1234567890123456789' }, { label: '12', punto: '002', n: '-3.5', g: '1' }]), 'UTF-8');
  ok(d.filas[0].label === '05' && d.filas[0].punto === '001' && d.filas[0].g === '1234567890123456789' && d.campos.find((c) => c.nombre === 'n').tipo === 'N', 'DBF: «05», «001» y un número de 19 cifras se conservan como texto; «12» y «-3.5», como número');
  // 7) y 8) Shapefile sin medidas (M) y con aviso de cotas que faltan
  const cp = new Capa('L', '#000'); cp.linea([0, 0, 1, 10, 0, NaN, 10, 10, 3]); cp.punto(5, 5, NaN, { punto: '1' });
  const zs = await escribirShapefile([cp.cerrar()], { fam: 'etrs', zona: 30 }, 't');
  const { leerZip } = await imp('nucleo/zip.js');
  const ents = leerZip(zs.bytes), shpL = await ents.find((e) => e.nombre === 't_lineas.shp').leer(), shpP = await ents.find((e) => e.nombre === 't_puntos.shp').leer();
  const dvL = new DataView(shpL.buffer, shpL.byteOffset), dvP = new DataView(shpP.buffer, shpP.byteOffset);
  ok(dvL.getInt32(104) * 2 === 44 + 4 + 16 * 3 + 16 + 8 * 3 && dvP.getFloat64(100 + 8 + 28, true) < -1e38 && zs.avisos.some((t) => /2 vértice\(s\) sin cota/.test(t)), 'Shapefile: líneas sin bloque M, puntos con M «sin dato» y aviso de los 2 vértices sin cota');
  // 4) SVG: grosor y símbolos en mm de papel, iguales a cualquier escala
  const P = (x, y) => [x, -y];
  const sv = (mmPx) => new TextDecoder().decode(escribirSvg([{ capa: cp.cerrar(), aVista: null }], P, [0, 0, 0], 100, 100, { mmPorPx: mmPx }).bytes);
  const ancho = (t) => +/stroke-width="([\d.]+)"/.exec(t)[1], radio = (t) => +/<circle [^>]*r="([\d.]+)"/.exec(t)[1];
  ok(Math.abs(ancho(sv(1)) * 1 - 0.25) < 0.01 && Math.abs(ancho(sv(0.1)) * 0.1 - 0.25) < 0.01 && Math.abs(radio(sv(0.1)) * 0.1 - 0.6) < 0.01, `SVG: línea de 0,25 mm y punto de 0,6 mm de radio a dos escalas (${ancho(sv(1))} y ${ancho(sv(0.1))} unidades)`);
  // 5) y 6) archivos que acompañan o sobran
  const marca = new Uint8Array([0, 0, 0x27, 0x0A]);
  const tipos = ['a.shx', 'a.sbn', 'a.sbx', 'a.shp.xml', 'a.tif.aux.xml', 'a.ovr', 'a.qix', 'a.shp'].map((n) => detectar(n, n.endsWith('xml') ? new TextEncoder().encode('<x/>') : marca).tipo);
  ok(tipos.join() === 'acompañante,auxiliar,auxiliar,auxiliar,auxiliar,auxiliar,auxiliar,shp', `Detección por extensión: .shx acompaña; .sbn, .sbx, .shp.xml, .aux.xml, .ovr y .qix se pasan por alto; .shp se lee (${tipos.join(', ')})`);
  // 9) LandXML: nombres únicos y sin caracteres de control
  const cv = new Capa('Curvas', '#000'); cv.linea([0, 0, 5, 1, 0, 5], false, { cota: '5' }); cv.linea([0, 1, 5, 1, 1, 5], false, { cota: '5' }); cv.punto(0, 0, 1, { punto: 'P\u00011', codigo: 'A&B' });
  const xml = new TextDecoder().decode(escribirLandXml([cv.cerrar()], { crs: { fam: 'etrs', zona: 30 } }).bytes);
  ok(/name="Curva 5"/.test(xml) && /name="Curva 5 \(2\)"/.test(xml) && !/[\u0001]/.test(xml) && /code="A&amp;B"/.test(xml), 'LandXML: «Curva 5» y «Curva 5 (2)»; sin caracteres de control y con & escapado');
  // 10) MDT demasiado grande: se lee reducido, en el mismo sitio, con aviso
  const mc = (await leer('asc', 'mdt.asc', M('mdt.asc'))).capas[0].malla;
  const ant = R.LIMITE.celdas; R.LIMITE.celdas = 100;
  const red = await leer('asc', 'mdt.asc', M('mdt.asc')), mr = red.capas[0].malla;
  R.LIMITE.celdas = ant;
  ok(mr.nc === 11 && mr.nr === 8 && mr.dx === 20 && mr.z[1] === mc.z[2] && mr.z[mr.nc] === mc.z[2 * mc.nc] && red.avisos.some((t) => /1 de cada 2 filas/.test(t)), `MDT reducido: ${mr.nc} × ${mr.nr} celdas de ${mr.dx} m, con las cotas de las celdas pares y aviso`);
  // 11) ortofoto con «sin dato»: transparente
  let gt = null;
  try { gt = await import(pathToFileURL(path.join(process.env.HTMLCAD_TRABAJO || path.join(AQUI, '..', 'compilacion'), 'build', 'node_modules', 'geotiff', 'dist-module', 'geotiff.js')).href); } catch { /* sin compilar */ }
  if (gt) {
    const o = (await leer('tiff', 'orto_rgb_sindato.tif', M('orto_rgb_sindato.tif'), {}, { geotiff: gt })).capas[0].imagen;
    let t = 0; for (let i = 3; i < o.rgba.length; i += 4) if (!o.rgba[i]) t++;
    ok(o.transparente && t === 4 * 32, `Ortofoto con «sin dato» = 0: ${t} píxeles transparentes (las 4 columnas añadidas)`);
  } else ok(false, 'Ortofoto con «sin dato»: falta geotiff.js (compila primero)');
}

console.log('Campo: mapas, GPS y anotaciones (V0.6)');
{
  const F = await imp('visor/fondo.js');
  const G = await imp('campo/gps.js');
  const N = await imp('campo/notas.js');
  const { escribirNotas } = await imp('campo/exportar.js');
  const CRS = await imp('nucleo/crs.js');
  const { leerZip } = await imp('nucleo/zip.js');
  // fondos mundiales: clave y URL propia
  F.AJUSTES.carto = ''; F.AJUSTES.url = '';
  const sinClave = F.configDe('cartov'), sinUrl = F.configDe('propio');
  F.AJUSTES.carto = 'k1'; F.AJUSTES.url = 'https://t.ejemplo/{z}/{x}/{y}.png'; F.AJUSTES.at = '© E';
  const conClave = F.configDe('cartov'), conUrl = F.configDe('propio');
  F.AJUSTES.carto = ''; F.AJUSTES.url = ''; F.AJUSTES.at = '';
  ok(/clave de CARTO/.test(sinClave.falta) && /URL/.test(sinUrl.falta) && /key=k1$/.test(conClave.xyz) && conUrl.xyz.startsWith('https://t.ejemplo') && conUrl.at === '© E' && !F.urlXyzValida('http://a/{z}/{x}/{y}') && F.urlXyzValida('https://a/{z}/{y}/{x}.jpg'), 'Fondos: CARTO pide la clave y la usa; la URL propia tiene que ser https con {z}, {x} e {y}');
  // brújula: tumbado (manda la parte de arriba) y de pie (manda la cámara); iPhone
  const r1 = G.rumboDeOrientacion({ alpha: 270, beta: 0, gamma: 0 }), r2 = G.rumboDeOrientacion({ alpha: 0, beta: 90, gamma: 0 }), r3 = G.rumboDeOrientacion({ alpha: 90, beta: 90, gamma: 0 }), r4 = G.rumboDeOrientacion({ webkitCompassHeading: 123, alpha: 5 }), r5 = G.rumboDeOrientacion({ alpha: 270, beta: 0, gamma: 0 }, 90);
  ok(Math.abs(r1 - 90) < 1e-9 && Math.abs(r2) % 360 < 1e-6 && Math.abs(r3 - 270) < 1e-6 && r4 === 123 && Math.abs(r5 - 180) < 1e-9, `Brújula: tumbado al este ${r1}°, de pie al norte ${r2.toFixed(0)}° y al oeste ${r3.toFixed(0)}°, iPhone ${r4}°, en horizontal ${r5}°`);
  // convergencia de meridianos: el norte geográfico, 3° al oeste del meridiano central del huso 30, en el plano
  const f30 = CRS.deGeo({ fam: 'etrs', zona: 30 }), cv = G.rumboEnPlano(f30, -6, 40, 0), cvc = G.rumboEnPlano(f30, -3, 40, 0), cvg = G.rumboEnPlano(CRS.deGeo({ fam: 'geo' }), -6, 40, 90);
  ok(Math.abs(cv - 1.93) < 0.02 && Math.abs(cvc) < 1e-6 && Math.abs(cvg - 90) < 1e-9, `Rumbo en el plano UTM: el norte, a 3° del meridiano central, sale a ${cv.toFixed(2)}° (convergencia); en el meridiano central, ${cvc.toFixed(2)}°`);
  // anotaciones: archivo para verlas y exportación
  const notas = [
    { id: 1, n: 1, fecha: '2026-12-14T09:00:00Z', origen: 'gps', lon: -3.706, lat: 40.415, alt: 650.2, precision: 4, x: 0, y: 0, z: 601.5, codigo: 'ARBOL', texto: 'Pino; grande "viejo"', fotos: [{ nombre: 'a.jpg', tipo: 'image/jpeg', datos: new Blob([new Uint8Array([1, 2, 3])]) }] },
    { id: 2, n: 2, fecha: '2026-12-14T09:05:00Z', origen: 'dibujo', lon: NaN, lat: NaN, x: 10, y: 20, z: null, codigo: 'POZO', texto: '', fotos: [] },
  ];
  const ar = N.archivosDeNotas(notas);
  ok(ar.length === 2 && ar[0].crs.fam === 'geo' && ar[0].ids[0] === 1 && ar[0].capas[0].puntos.attr[0].punto === 'N001' && ar[1].crs.fam === 'local' && ar[1].capas[0].puntos.xyz[1] === 20, 'Anotaciones: las de GPS en WGS84 y las de un dibujo sin sistema aparte, con su número N001…');
  const crs = { fam: 'etrs', zona: 30 }, ex = await escribirNotas(notas, crs, CRS.deGeo(crs));
  const zz = leerZip(ex.bytes), nombres = zz.map((e) => e.nombre).sort();
  const csv = new TextDecoder().decode(await zz.find((e) => e.nombre === 'anotaciones.csv').leer()).replace(/^﻿/, '').trim().split('\r\n');
  const [xg, yg] = CRS.deGeo(crs)(-3.706, 40.415);
  ok(nombres.join() === 'anotaciones.csv,anotaciones.dxf,anotaciones.kml,anotaciones.kmz,fotos/N001_1.jpg' && csv.length === 3 && csv[1].startsWith(`N001;ARBOL;"Pino; grande ""viejo""";`) && csv[1].includes(`;${(+xg.toFixed(3))};${(+yg.toFixed(3))};601.5;`) && csv[2].startsWith('N002;POZO;;') && ex.avisos.some((t) => /sin sistema no van en el KML/.test(t)), `Exportación de anotaciones: ${nombres.join(', ')}; CSV con comillas y coordenadas en UTM`);
}

console.log('DWG (LibreDWG)');
{
  const BASE = path.join(AQUI, '..', 'fuente', 'vendor', 'libredwg-web'); // compilación propia de LibreDWG
  if (!fs.existsSync(BASE)) console.log('  (se omite: falta ' + BASE + ', la copia de LibreDWG de fuente/vendor; recupérala del repositorio)');
  else {
    const { leerDwg } = await imp('lectores/dwg.js');
    const { detectar } = await imp('lectores/index.js');
    const { default: crear } = await import(pathToFileURL(path.join(BASE, 'libredwg-web.js')).href);
    const rec = { wasm: fs.readFileSync(path.join(BASE, 'libredwg-web.wasm')), crear };
    const u8 = M('civil3d_prueba.dwg');
    ok(detectar('x.bin', u8).tipo === 'dwg', 'Un DWG se reconoce por su cabecera aunque no tenga extensión');
    const a = await leerDwg(u8, 'civil3d_prueba.dwg', rec);
    const capa = (n) => a.capas.find((c) => c.nombre === n);
    ok(a.formato === 'DWG 2004', `Formato: ${a.formato}`);
    const eje = capa('C-EJE')?.lineas[0];
    ok(eje && eje.xyz.length === 9 && eje.xyz[0] === 439990 && eje.xyz[7] === 4474090, 'Polilínea de la capa C-EJE con sus 3 vértices exactos');
    const lin = capa('SOMBREADO')?.lineas.find((l) => l.xyz.length === 6);
    ok(lin && lin.xyz[2] === 600 && lin.xyz[5] === 604, 'Línea 3D con sus cotas (600 → 604)');
    ok(capa('SOMBREADO')?.textos.some((t) => t.texto === 'Sombreado 1200 m2'), 'Texto leído');
    // objetos de Civil 3D (proxy) con su representación gráfica guardada
    const pts = capa('C-PUNTOS'), sup = capa('Superficie TERRENO_PRUEBA');
    ok(pts && pts.lineas.length === 50 && pts.textos.length === 50 && pts.textos.some((t) => t.texto === '600.00') && pts.textos.some((t) => t.texto === '25'),
      `25 puntos COGO: su cruz (${pts?.lineas.length} trazos) y sus etiquetas de número y cota (${pts?.textos.length} textos)`);
    const cruz = pts.lineas[0].xyz; // cruz del punto 1, centrada en 440000, 4474000, 600
    ok(Math.abs((cruz[0] + cruz[3]) / 2 - 440000) < 1e-6 && Math.abs((cruz[1] + cruz[4]) / 2 - 4474000) < 1e-6 && cruz[2] === 600, 'La cruz del punto 1 está centrada en sus coordenadas (440000, 4474000, 600)');
    ok(sup?.tin && sup.tin.tri.length / 3 === 32 && Math.min(...[...sup.tin.xyz].filter((_, i) => i % 3 === 2)) === 600 && Math.max(...[...sup.tin.xyz].filter((_, i) => i % 3 === 2)) === 606.4,
      `Superficie de Civil 3D: ${sup?.tin ? sup.tin.tri.length / 3 : 0} triángulos (rejilla de 5×5 puntos), cotas de 600 a 606,4`);
    ok(sup?.tin.xyz.length / 3 === 25 && !capa('C-SUPERFICIE').tin && capa('C-SUPERFICIE').lineas.length === 1 && a.avisos.some((t) => /^Superficie de Civil 3D «TERRENO_PRUEBA»: 32 triángulos leídos de sus datos/.test(t)) && !a.avisos.some((t) => /objetos? proxy/.test(t)),
      'La superficie se lee de sus datos, con su nombre y en su capa; de su dibujo queda el resto (el borde)');
    // puntos COGO leídos del AECC_POINT_NODE: deben ser los vértices de la superficie, hecha con esos mismos puntos
    const cogo = capa('Puntos COGO');
    const vt = sup.tin.xyz, nP = cogo ? cogo.puntos.xyz.length / 3 : 0;
    let casan = 0;
    for (let i = 0; i < nP; i++) {
      const [x, y, z] = cogo.puntos.xyz.subarray(i * 3, i * 3 + 3);
      for (let k = 0; k < vt.length; k += 3) if (Math.abs(vt[k] - x) < 1e-3 && Math.abs(vt[k + 1] - y) < 1e-3 && Math.abs(vt[k + 2] - z) < 1e-3) { casan++; break; }
    }
    const nums = cogo ? cogo.puntos.attr.map((t) => +t.punto).sort((x, y) => x - y).join() : '';
    ok(nP === 25 && casan === 25 && nums === Array.from({ length: 25 }, (_, i) => i + 1).join() && cogo.puntos.attr.every((t) => t.origen === 'Civil 3D' && t['capa CAD'] === 'C-PUNTOS'),
      `Capa «Puntos COGO»: ${nP} puntos, números 1 a 25, ${casan} coinciden en X, Y y Z con un vértice de la superficie (< 1 mm)`);
    ok(a.meta.grupos?.length === 1 && a.meta.grupos[0].numeros.length === 25 && cogo.puntos.attr.every((t) => t.grupo === 'TERRENO_PRUEBA_puntos') && a.avisos.some((t) => t === 'Grupos de puntos de Civil 3D: «TERRENO_PRUEBA_puntos» (25).') && !a.avisos.some((t) => /No se han? cargado/.test(t)),
      'Cada punto lleva el grupo de Civil 3D al que pertenece');
    ok(capa('C-PUNTOS').lineas.length === 50 && a.avisos.some((t) => /^25 puntos COGO de Civil 3D .* leídos del dibujo/.test(t)) && !a.avisos.some((t) => /reconstruido/.test(t)),
      'El dibujo original de los puntos se conserva en su capa y un aviso dice que los 25 se han leído de sus datos propios (no reconstruidos)');
    // sin la función del WASM propio, los mismos puntos se reconstruyen desde su dibujo (mecanismo de la V0.4.0)
    {
      const { leerDwg: leerDwg2 } = await import(pathToFileURL(path.join(AQUI, '..', 'fuente', 'src', 'lectores', 'dwg.js')).href + '?sin-nodo');
      const crearSin = async (o) => { const Mx = await crear(o); Mx.dwg_object_get_unknown_bits = undefined; return Mx; };
      const b = await leerDwg2(u8, 'civil3d_prueba.dwg', { wasm: rec.wasm, crear: crearSin });
      const cb = b.capas.find((c) => c.nombre === 'Puntos COGO');
      const igual = cb && cb.puntos.xyz.length === cogo.puntos.xyz.length && cb.puntos.attr.every((t, i) => {
        const j = cogo.puntos.attr.findIndex((q) => q.handle === t.handle);
        return j >= 0 && t.punto === cogo.puntos.attr[j].punto && [0, 1, 2].every((k) => Math.abs(cb.puntos.xyz[i * 3 + k] - cogo.puntos.xyz[j * 3 + k]) < 1e-3);
      });
      ok(igual && b.avisos.some((t) => /25 puntos reconstruidos/.test(t)) && b.avisos.some((t) => /26 objetos proxy/.test(t)),
        'Sin los datos del nodo, los 25 puntos se reconstruyen desde la cruz y las etiquetas, con el mismo número y X, Y, Z (< 1 mm)');
    }
    {
      // superficie de Civil 3D: sus bits reales y casos dañados
      const { leerSuperficie } = await imp('lectores/superficies.js');
      const Mx = await crear({ wasmBinary: rec.wasm, print() {}, printErr() {} }); Mx.FS.writeFile('in.dwg', u8);
      const d = Mx.dwg_read_file('in.dwg').data, cl = Array.from({ length: Mx.dwg_get_num_classes(d) }, (_, k) => Mx.dwg_get_class(d, k)?.dxfname);
      let q = null, h = '';
      for (let k = 0; k < Mx.dwg_get_num_objects(d); k++) {
        const o = Mx.dwg_get_object(d, k);
        if (cl[Mx.dwg_object_get_type(o) - 500] === 'AECC_TIN_SURFACE') { const bb = Mx.dwg_object_get_unknown_bits(o); q = [Uint8Array.from(bb.data), bb.numbits]; h = Mx.dwg_obj_get_handle_value(o).toString(16).toUpperCase(); }
      }
      const s0 = leerSuperficie(...q);
      ok(s0?.nombre === 'TERRENO_PRUEBA' && s0.xyz.length === 75 && s0.tri.length === 96, 'Superficie TIN: nombre, 25 vértices y 32 triángulos (sin las esquinas auxiliares)');
      const con = (pos, v) => { const u = q[0].slice(); u[pos >> 3] = v; return u; };
      ok(leerSuperficie(q[0], 5000) === null && leerSuperficie(new Uint8Array(3000), 24000) === null && leerSuperficie(con(8901 + 10 + 224, 0), q[1]) === null, 'Datos cortados, vacíos o con un triángulo dañado: no se da por buena');
      // contorno que oculta: Civil 3D deja esos triángulos con la marca 1 (aquí, el primero que se ve)
      { const u = q[0].slice(), bit = (p) => (u[p >> 3] >> (7 - (p & 7))) & 1; let quitados = 0;
        for (let k = 0; k < 52 && !quitados; k++) { const p = 8901 + 10 + 256 * k + 192 + 7; if (!bit(p)) { u[p >> 3] |= 0x80 >> (p & 7); quitados++; } }
        ok(quitados === 1 && leerSuperficie(u, q[1])?.tri.length === 93, 'Un triángulo oculto por un contorno no se muestra'); }
      // el mismo dibujo con un estilo que no dibuja nada (sin gráficos guardados), y con un dibujo que no coincide
      const { leerDxf } = await imp('lectores/dxf.js');
      Mx.dwg_write_dxf('in.dwg', 'o.dxf');
      const dxf = Buffer.from(Mx.FS.readFile('o.dxf')), nada = Buffer.from(dxf.toString('latin1').replace(/\r?\n310\r?\n[0-9A-F]*(?=\r?\n)/g, ''), 'latin1');
      const op = (x) => ({ clasesPorHandle: new Map([[h, 'AECC_TIN_SURFACE']]), superficies: new Map([[h, x]]) });
      const v = leerDxf(nada, 'x.dxf', op(s0)).capas.find((c) => c.nombre === 'Superficie TERRENO_PRUEBA');
      ok(v?.tin.tri.length === 96 && v.visible, 'Con un estilo que no dibuja nada, la superficie sale igual');
      // el dibujo enseña menos que los datos (se añade aquí un triángulo fuera): se carga entera y se avisa; con los mismos, sin aviso
      const mas = { ...s0, xyz: [...s0.xyz, 440500, 4474000, 600, 440600, 4474000, 600, 440500, 4474100, 600], tri: [...s0.tri, 25, 26, 27] };
      const oculta = (x) => { const m = leerDxf(dxf, 'x.dxf', op(x)); return [m.capas.find((c) => c.nombre === 'Superficie TERRENO_PRUEBA')?.tin.tri.length, m.capas.find((c) => c.nombre === 'C-SUPERFICIE')?.tin, m.avisos.some((t) => /oculta una parte/.test(t))].join(); };
      ok(oculta(mas) === '99,,true' && oculta(s0) === '96,,false', 'Si Civil 3D dibuja menos superficie que la de sus datos, se avisa; mandan los datos');
      Mx.dwg_free(d);
    }
    {
      // decodificador del AECC_POINT_NODE con los bits reales de civil3d_prueba.dwg
      const { leerNodoPuntos } = await imp('lectores/cogo.js');
      const Mx = await crear({ wasmBinary: rec.wasm, print() {}, printErr() {} }); Mx.FS.writeFile('in.dwg', u8);
      const d = Mx.dwg_read_file('in.dwg').data, nc = Mx.dwg_get_num_classes(d), cl = [];
      for (let k = 0; k < nc; k++) cl.push(Mx.dwg_get_class(d, k)?.dxfname);
      let nodo = null;
      for (let k = 0; k < Mx.dwg_get_num_objects(d) && !nodo; k++) {
        const o = Mx.dwg_get_object(d, k), t = Mx.dwg_object_get_type(o);
        if (cl[t - 500] === 'AECC_POINT_NODE') { const bb = Mx.dwg_object_get_unknown_bits(o); nodo = { u8: Uint8Array.from(bb.data), n: bb.numbits }; }
      }
      const n25 = leerNodoPuntos(nodo.u8, nodo.n, 25), n30 = leerNodoPuntos(nodo.u8, nodo.n, 30);
      ok(n25?.puntos.length === 25 && n30?.puntos.length === 25 && n30.puntos.every((q, k) => q.numero === n25.puntos[k].numero && q.x === n25.puntos[k].x),
        'El nodo da sus 25 puntos aunque el número de puntos dibujados no coincida (p. ej. 30)');
      // se estropea la marca que sigue al punto 6: el nodo ya no se acepta (mejor reconstruir que dar datos falsos)
      const r0 = leerNodoPuntos(nodo.u8, nodo.n, 25);
      const malo = nodo.u8.slice(); let pos = -1;
      { // posición de la marca tras el 6.º registro: se recorre igual que el lector
        const bit = (i) => (malo[i >> 3] >> (7 - (i & 7))) & 1, num = (i, k) => { let v = 0; for (let j = 0; j < k; j++) v = v * 2 + bit(i + j); return v; };
        const BL = (i) => { const c = num(i, 2); return c === 0 ? i + 34 : c === 1 ? i + 10 : i + 2; }, BD = (i) => (num(i, 2) === 0 ? i + 66 : i + 2);
        let i = BL(37) + 10; for (let k = 0; k < 6; k++) { i = BL(BD(BD(BD(i)))); if (k < 5) i += 28; } pos = i;
      }
      malo[(pos + 4) >> 3] ^= 0x80 >> ((pos + 4) & 7);
      ok(r0 && leerNodoPuntos(malo, nodo.n, 25) === null, 'Con la marca de un punto estropeada, el nodo se rechaza (los puntos se reconstruyen)');
      // grupos de puntos
      const { leerMiembrosGrupo, nombreDeConsulta, esGrupoTotal, consultaDeGrupo } = await imp('lectores/cogo.js');
      const obj = (clase) => { const l = []; for (let k = 0; k < Mx.dwg_get_num_objects(d); k++) { const o = Mx.dwg_get_object(d, k); if (cl[Mx.dwg_object_get_type(o) - 500] === clase) { const bb = Mx.dwg_object_get_unknown_bits(o); l.push([Uint8Array.from(bb.data), bb.numbits, Number(Mx.dwg_obj_get_handle_value(o))]); } } return l; };
      const qs = new Map(obj('AECC_QUERY_STATEMENT').map((q) => [q[2], q])), nombre = (g) => nombreDeConsulta(...qs.get(consultaDeGrupo(...g, qs)).slice(0, 2));
      const pg = obj('AECC_POINT_PG'), nums = new Set(n25.puntos.map((q) => q.numero));
      ok(pg.length === 2 && esGrupoTotal(...pg[0].slice(0, 2)) && !esGrupoTotal(...pg[1].slice(0, 2)) && pg.every((q) => leerMiembrosGrupo(q[0], q[1], nums)?.length === 25) && nombre(pg[0]) === '_Todos los puntos' && nombre(pg[1]) === 'TERRENO_PRUEBA_puntos',
        'Los dos grupos de puntos: el de todos los puntos y «TERRENO_PRUEBA_puntos», con sus 25 puntos');
      ok(leerMiembrosGrupo(pg[1][0], pg[1][1], new Set([901, 902])) === null && leerMiembrosGrupo(pg[1][0], pg[1][1], new Set([1, 2, 3])).join() === '1,2,3', 'Un grupo sin ningún punto del dibujo no se da por bueno; si quedan unos pocos, se devuelven esos');
      const quedan = new Set([...nums].filter((k) => ![4, 12, 25].includes(k)));
      ok(leerMiembrosGrupo(pg[1][0], pg[1][1], quedan)?.sort((p, q) => p - q).join() === [...quedan].sort((p, q) => p - q).join(), 'Si el grupo guarda puntos ya borrados, se devuelven los que quedan');
      Mx.dwg_free(d);
    }
    {
      // descripciones con puntos que no la tienen (nodos hechos aquí con la forma vista en un DWG 2018 real)
      const { leerNodoPuntos } = await imp('lectores/cogo.js');
      const bin = (v, k) => v.toString(2).padStart(k, '0'), BLb = (v) => '01' + bin(v, 8);
      const BDb = (v) => { const q = new Uint8Array(new Float64Array([v]).buffer); return '00' + [...q].map((x) => bin(x, 8)).join(''); };
      const id = (n, alto) => '00' + bin(n, 8) + bin(0, 16) + (alto ? '10000000' : '00000010'); // 32 bits, byte menos significativo primero
      const TXT = { 1: 'CPA', 2: 'VDD', 3: 'BORDILLO' };
      // asig: por punto, 1-3 = texto de TXT; 0 = identificador idVacio, sin texto. op.flujo: con el tamaño de las cadenas tras ellas,
      // como en un DWG real; si no, solo los textos seguidos
      const nodo = (asig, utf16, op = {}) => {
        const { idVacio = id(200, false), cola = '', flujo = false, txt = TXT } = op;
        let s = '0'.repeat(37) + BLb(asig.length);
        asig.forEach((_, k) => { s += BLb(1) + BDb(1000.5 + k) + BDb(2000.5 + k) + BDb(10.25 + k) + BLb(k + 1) + '000010000000000100'; });
        s += '10'.repeat(5) + BLb(asig.length); // sin estilos, etiquetas, formatos ni nombres propios
        const texto = (t) => (utf16 ? (t.length > 255 ? '00' + bin(t.length & 255, 8) + bin(t.length >> 8, 8) : BLb(t.length)) + [...t].map((c) => bin(c.charCodeAt(0) & 255, 8) + bin(c.charCodeAt(0) >> 8, 8)).join('') : BLb(t.length + 1) + [...t].map((c) => bin(c.charCodeAt(0), 8)).join('') + bin(0, 8));
        asig.forEach((a, k) => { s += BLb(k + 1) + (a ? id(a, true) : idVacio) + (utf16 ? '' : texto(txt[a] || '')); });
        if (utf16) {
          let c = flujo ? '10' : '';
          s += '10'.repeat(13); asig.forEach((a) => { if (a) c += texto(txt[a]); }); if (cola) c += texto(cola);
          s += c;
          const rs = (v) => bin(v & 255, 8) + bin(v >> 8, 8);
          if (flujo) s += (c.length > 32767 ? rs(c.length >> 15) + rs((c.length & 32767) | 32768) : rs(c.length)) + '1';
        }
        s += '1100100';
        const u = new Uint8Array(Math.ceil(s.length / 8));
        for (let k = 0; k < s.length; k++) if (s[k] === '1') u[k >> 3] |= 0x80 >> (k & 7);
        return leerNodoPuntos(u, s.length, asig.length, { utf16 });
      };
      const da = (r) => r && r.puntos.map((q) => q.descripcion).join() + (r.avisos.length ? ' (aviso)' : '');
      const A = [1, 0, 2, 1, 0, 0, 3, 2], bien = A.map((a) => TXT[a] || '').join(), F = { flujo: true };
      const conP = nodo(A, true, { ...F, idVacio: '00' + '00011100' + '11010010' + '00000000' + '00000010' });
      ok(da(conP) === A.map((a) => TXT[a] || 'P').join() + ' (aviso)' && /^3 puntos COGO con la descripción «P» deducida/.test(conP.avisos.join()), 'La descripción «P», que Civil 3D guarda solo con su número interno, se recupera y se avisa');
      const sinP = nodo(A, true, F);
      ok(da(sinP) === bien + ' (aviso)' && /^3 puntos .*\(2, 5, 6\)/.test(sinP.avisos[0]), 'Con otro texto interno no conocido, los demás van a su punto y se avisa de cuáles faltan');
      ok(da(nodo(A, true)) === bien + ' (aviso)' && da(nodo(A, false)) === bien + ' (aviso)', 'Igual sin el tamaño de las cadenas y en DWG 2004');
      ok(da(nodo([1, 2, 0], true, { ...F, idVacio: id(200, true) })) === ',, (aviso)', 'Si hay menos textos que identificadores, se avisa y no se asigna ninguno');
      ok(da(nodo([1], true, F)) === 'CPA' && da(nodo([2, 2, 2], true, F)) === 'VDD,VDD,VDD' && da(nodo([1, 2, 1, 3], true)) === 'CPA,VDD,CPA,BORDILLO' && da(nodo([1], true)) === 'CPA',
        'Un solo punto, o todos con la misma descripción: se lee');
      const raros = { 1: 'ΑΓ Ж', 2: 'a\tb', 3: 'L'.repeat(2500) };
      ok(da(nodo([1, 2, 3, 1], true, { ...F, txt: raros })) === [raros[1], raros[2], raros[3], raros[1]].join(), 'Descripciones en griego o cirílico, con tabulador o muy largas: ya no hacen perder las demás');
      ok(da(nodo([1, 0, 2], true, { cola: 'OTRO' })) === ',, (aviso)', 'Con otro texto detrás y sin saber dónde empiezan, se avisa y no se corren de punto');
    }
    {
      // el nodo manda sobre las etiquetas: un punto con datos en op.cogo toma su número, coordenadas y descripción
      const { leerDxf } = await imp('lectores/dxf.js');
      const h0 = cogo.puntos.attr[0].handle;
      const dxfB = await (async () => { const Mx = await crear({ wasmBinary: rec.wasm, print() {}, printErr() {} }); Mx.FS.writeFile('in.dwg', u8); Mx.dwg_write_dxf('in.dwg', 'out.dxf'); return Mx.FS.readFile('out.dxf'); })();
      const [x0, y0] = cogo.puntos.xyz; // el punto del nodo cae en su cruz (a 4 mm) y trae otro número, cota y descripción
      const cp = new Map([[h0, { numero: 999, x: x0 + 0.004, y: y0, z: 3, descripcion: 'BORDILLO' }]]);
      const clasesPorHandle = new Map(cogo.puntos.attr.map((t) => [t.handle, 'AECC_COGO_POINT']));
      const r = leerDxf(dxfB, 'x.dxf', { clasesPorHandle, cogo: cp });
      const cr = r.capas.find((c) => c.nombre === 'Puntos COGO'), k = cr.puntos.attr.findIndex((t) => t.handle === h0);
      ok(k >= 0 && cr.puntos.attr[k].punto === '999' && cr.puntos.attr[k].codigo === 'BORDILLO' && cr.puntos.attr[k].cota === 3 && cr.puntos.xyz[k * 3] === x0 + 0.004
        && r.avisos.some((t) => /^1 punto COGO/.test(t)) && r.avisos.some((t) => /24 puntos reconstruidos/.test(t)),
        'Con datos del nodo para un punto, ese usa número, X, Y, Z y descripción del nodo y los otros 24 se reconstruyen');
      // un punto del nodo lejos de su cruz (datos mal leídos) no se usa: se reconstruye y se avisa
      const r2 = leerDxf(dxfB, 'x.dxf', { clasesPorHandle, cogo: new Map([[h0, { numero: 999, x: 1, y: 2, z: 3, descripcion: 'X' }]]) });
      const c2 = r2.capas.find((c) => c.nombre === 'Puntos COGO'), k2 = c2.puntos.attr.findIndex((t) => t.handle === h0);
      ok(k2 >= 0 && c2.puntos.attr[k2].punto !== '999' && Math.abs(c2.puntos.xyz[k2 * 3] - x0) < 1e-6 && r2.avisos.some((t) => /^1 punto COGO .* no coincide con su dibujo/.test(t)) && r2.avisos.some((t) => /25 puntos reconstruidos/.test(t)),
        'Un punto del nodo que no cae en su cruz (> 1 cm) se descarta: se reconstruye desde el dibujo y se avisa');
      // puntos COGO sin dibujo guardado: se quitan los gráficos (310) de los proxy y deben salir igual, con los datos del nodo
      const sinG = new TextEncoder().encode(new TextDecoder().decode(dxfB).replace(/(\r?\n) *310\r?\n[0-9A-F]*(?=\r?\n)/g, ''));
      const todos = new Map(cogo.puntos.attr.map((t, i) => [t.handle, { numero: +t.punto, x: cogo.puntos.xyz[i * 3], y: cogo.puntos.xyz[i * 3 + 1], z: cogo.puntos.xyz[i * 3 + 2], descripcion: 'D' + t.punto }]));
      const r3 = leerDxf(sinG, 'x.dxf', { clasesPorHandle, cogo: todos }), c3 = r3.capas.find((c) => c.nombre === 'Puntos COGO');
      const r4 = leerDxf(sinG, 'x.dxf', { clasesPorHandle });
      ok(c3 && c3.puntos.xyz.join() === cogo.puntos.xyz.join() && c3.puntos.attr.every((t) => t.codigo === 'D' + t.punto) && !r3.capas.some((c) => c.nombre === 'C-PUNTOS' && c.lineas.length)
        && r3.avisos.some((t) => /^25 puntos COGO/.test(t)) && r3.avisos.some((t) => /^1 entidad ACAD_PROXY_ENTITY \(sin gráficos/.test(t)),
        'Los puntos COGO sin dibujo guardado salen con los datos del nodo; solo se avisa de la superficie, que tampoco lo tiene');
      ok(!r4.capas.some((c) => c.nombre === 'Puntos COGO') && r4.avisos.some((t) => /^26 entidades ACAD_PROXY_ENTITY/.test(t)), 'Sin dibujo y sin datos del nodo, no se inventan puntos y se avisa');
    }
    {
      const { puntoDeProxy } = await imp('lectores/dxf.js');
      const seg = (x0, y0, x1, y1, z = 0) => ({ xyz: Float64Array.from([x0, y0, z, x1, y1, z]) });
      const tx = (t) => ({ texto: t, p: [0, 0, 0], altura: 1, rot: 0 });
      const p1 = puntoDeProxy({ lineas: [seg(9, 20, 11, 20), seg(10, 19, 10, 21)], textos: [tx('1034'), tx('624,156'), tx('FRONTIS'), tx('N')], mallas: [] });
      const p2 = puntoDeProxy({ lineas: [seg(9, 20, 11, 20), seg(15, 19, 15, 21)], textos: [tx('7')], mallas: [] });
      const p3 = puntoDeProxy({ lineas: [seg(9, 20, 11, 20, 580.5), seg(10, 19, 10, 21, 580.5)], textos: [tx('8'), tx('580.500')], mallas: [] });
      ok(p1?.zEtiqueta === true && p3?.zEtiqueta === false && p3.xyz[2] === 580.5, 'La Z de la etiqueta solo se usa si la cruz está a cota 0 (así se sabe que no hay que trasladarla dentro de un bloque)');
      ok(p1 && p1.xyz.join() === '10,20,624.156' && p1.numero === '1034' && p1.descripcion === 'FRONTIS N' && p2 === null,
        'Cruz en + a cota 0: Z de la etiqueta (decimal coma), número y descripción; dos trazos que no se cortan no son un punto');
    }
    // sombreados: áreas que da el propio AutoCAD (vla-get-Area) para cada HATCH del dibujo
    const REF = { '2D6E': 1200, '2DF2': 349.734518, '2DF5': 157.079633, '2DF7': 100.530965, '2DF9': 139.269908, '2DFF': 389.468564 };
    const areaR = (r) => { let s2 = 0; const n = r.length / 3 - 1; for (let i = 0; i < n; i++) s2 += r[i * 3] * r[i * 3 + 4] - r[i * 3 + 3] * r[i * 3 + 1]; return Math.abs(s2 / 2); };
    const hs = a.capas.flatMap((c) => c.poligonos).filter((p) => p.attr?.tipo === 'HATCH');
    const difs = hs.map((p) => Math.abs(p.anillos.reduce((s2, r, j) => s2 + (j ? -areaR(r) : areaR(r)), 0) / REF[p.attr.handle] - 1));
    ok(hs.length === 6 && difs.every((d) => d < 0.0015), `6 sombreados (con hueco, arco, elipse, polilínea con arco y spline): área igual a la de AutoCAD con diferencia máxima ${(Math.max(...difs) * 100).toFixed(3)} % (la de dividir los arcos cada 5°)`);
    // DWG reales (no están en el proyecto): HTMLCAD_DWG=carpeta1;carpeta2
    for (const dir of (process.env.HTMLCAD_DWG || '').split(';').filter(Boolean)) {
      for (const f of fs.readdirSync(dir).filter((x) => /\.dwg$/i.test(x))) {
        const t0 = performance.now();
        try {
          const r = await leerDwg(new Uint8Array(fs.readFileSync(path.join(dir, f))), f, rec);
          const n = r.capas.reduce((s, c) => s + c.puntos.xyz.length / 3 + c.lineas.length + c.poligonos.length + c.textos.length, 0);
          ok(n > 0, `${f}: ${r.formato}, ${r.capas.length} capas, ${n} elementos, ${Math.round(performance.now() - t0)} ms`);
          const rec2 = r.capas.filter((c) => /^Puntos (COGO|MDT)$/.test(c.nombre));
          if (rec2.length) {
            const todos = rec2.flatMap((c) => c.puntos.attr.map((t, i) => ({ t, z: c.puntos.xyz[i * 3 + 2] })));
            const bien = todos.filter(({ t, z }) => t.punto && t.cota != null && Math.abs(z - t.cota) < 1e-9).length;
            ok(bien === todos.length && !r.avisos.some((x) => /no se ha(n)? podido reconstruir/.test(x)),
              `  puntos reconstruidos: ${rec2.map((c) => c.nombre + ' ' + c.puntos.xyz.length / 3).join(', ')}; ${bien} con número y Z igual a su etiqueta de cota`);
          }
        } catch (e) { ok(false, `${f}: ${e.message}`); }
      }
    }
  }
}

console.log('Arreglos de la V0.7.5');
{
  const { leerDbf } = await imp('lectores/shp.js');
  const { leerDxf } = await imp('lectores/dxf.js');
  const { leerAsc } = await imp('lectores/raster.js');
  const T = await imp('nucleo/texto.js');
  const D = await imp('nucleo/documento.js');
  const { Capa } = await imp('nucleo/modelo.js');
  const enc = (s) => new TextEncoder().encode(s);
  // .dbf mínimo: un campo de texto NOMBRE(10) y una fila con bytes de la página 850 («Señal»: ñ = 0xA4)
  const dbf = (ldid, bytes) => {
    const u = new Uint8Array(32 + 32 + 1 + 11 + 1); const dv = new DataView(u.buffer);
    u[0] = 3; dv.setUint32(4, 1, true); dv.setUint16(8, 65, true); dv.setUint16(10, 11, true); u[29] = ldid;
    u.set(enc('NOMBRE'), 32); u[43] = 0x43; u[48] = 10; u[64] = 0x0D;
    u[65] = 0x20; u.fill(0x20, 66, 76); u.set(bytes, 66); u[76] = 0x1A; return u;
  };
  const r850 = leerDbf(dbf(0x02, [0x53, 0x65, 0xA4, 0x61, 0x6C]), null);
  ok(r850.filas[0].NOMBRE === 'Señal', `DBF con byte de idioma 0x02 (DOS 850): «${r850.filas[0].NOMBRE}»`);
  const r437 = leerDbf(dbf(0x00, [0x43, 0x61, 0x87, 0x82]), '437');
  ok(r437.filas[0].NOMBRE === 'Caçé', `DBF con .cpg 437: «${r437.filas[0].NOMBRE}»`);
  ok(T.decodificador('ibm850').decode(new Uint8Array([0xB5, 0xD6, 0xE0, 0xE9])) === 'ÁÍÓÚ', 'página 850: Á Í Ó Ú');
  // .prj de una proyección nacional: se vuelve a leer
  for (const epsg of [2154, 3763]) {
    const w = CRS.wktEsri({ fam: 'nac', epsg });
    ok(/AUTHORITY\["EPSG","\d+"\]\]$/.test(w) && CRS.deTexto(w)?.epsg === epsg, `.prj de EPSG:${epsg} con el código entre comillas y legible`);
  }
  ok(CRS.deTexto('PROJCS["x",AUTHORITY["EPSG",2154]]')?.epsg === 2154, '.prj con el código EPSG sin comillas (archivos de V0.7.4)');
  // DXF de texto: pares código/valor
  const dxf = (pares, extra = '') => enc(pares.map(([c, v]) => `${c}\n${v}`).join('\n') + '\n' + extra);
  const cab = (cp) => [[0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1015'], [9, '$DWGCODEPAGE'], [3, cp], [0, 'ENDSEC']];
  const punto = [[0, 'SECTION'], [2, 'ENTITIES'], [0, 'POINT'], [8, 'CAPA'], [10, 1], [20, 2], [30, 3], [0, 'ENDSEC'], [0, 'EOF']];
  for (const fin of ['\n\n', '\r\n\r\n\r\n', '\n\n  \n']) {
    let r = null; try { r = leerDxf(dxf([...cab('ANSI_1252'), ...punto], fin), 'eof.dxf'); } catch (e) { ok(false, e.message); }
    ok(r && nPts(r) === 1, `DXF con líneas vacías tras EOF (${JSON.stringify(fin)})`);
  }
  {
    const b = dxf([...cab('DOS850'), [0, 'SECTION'], [2, 'ENTITIES'], [0, 'POINT'], [8, 'SE\u00A4AL'], [10, 1], [20, 2], [30, 3], [0, 'ENDSEC'], [0, 'EOF']]);
    // el nombre de capa va con un byte 0xA5 (Ñ en 850): TextEncoder lo pasa a UTF-8, así que se reescribe a mano
    const s = Array.from(b), i = s.findIndex((x, k) => x === 0xC2 && s[k + 1] === 0xA4); s.splice(i, 2, 0xA5);
    const r = leerDxf(new Uint8Array(s), 'dos850.dxf');
    ok(r.capas.some((c) => c.nombre === 'SEÑAL'), `DXF con $DWGCODEPAGE DOS850: capa «${r.capas.map((c) => c.nombre).join(', ')}»`);
  }
  {
    // ATTRIB alineado a la izquierda (72 = 0, 74 = 0) con longitud de campo 73 = 8 y un punto 11 en el origen
    const b = dxf([...cab('ANSI_1252'), [0, 'SECTION'], [2, 'BLOCKS'], [0, 'BLOCK'], [2, 'B'], [10, 0], [20, 0], [30, 0], [70, 2], [0, 'ENDBLK'], [0, 'ENDSEC'],
      [0, 'SECTION'], [2, 'ENTITIES'], [0, 'INSERT'], [8, '0'], [2, 'B'], [66, 1], [10, 100], [20, 100], [30, 0],
      [0, 'ATTRIB'], [8, '0'], [10, 105], [20, 106], [30, 0], [40, 1], [1, 'VALOR'], [2, 'ETIQ'], [70, 0], [72, 0], [73, 8], [74, 0], [11, 0], [21, 0], [31, 0],
      [0, 'SEQEND'], [0, 'ENDSEC'], [0, 'EOF']]);
    const t = leerDxf(b, 'attrib.dxf').capas.flatMap((c) => c.textos).find((x) => x.texto === 'VALOR');
    ok(t && t.x === 105 && t.y === 106, `ATTRIB con código 73 (longitud) en su punto de inserción: ${t && [t.x, t.y]}`);
  }
  {
    // ASC con NODATA float32 mínimo: esas celdas no son cotas
    const nd = '-3.4028235e+38';
    const a = leerAsc(enc(`ncols 3\nnrows 2\nxllcorner 0\nyllcorner 0\ncellsize 1\nNODATA_value ${nd}\n10 ${nd} 12\n-3.4028230607370965e+38 14 15\n`), 'nd.asc');
    const z = a.capas[0].malla.z, nan = [...z].filter((v) => Number.isNaN(v)).length;
    ok(nan === 2 && Math.min(...[...z].filter((v) => !Number.isNaN(v))) === 10, `ASC: celdas NODATA -3.4e38 sin dato (${nan} de 6)`);
  }
  {
    // muestra de un CSV UTF-8 cortada a mitad de una «é»: sigue siendo UTF-8
    const b = enc('Punto,X,Y,Z,Código\n1,2,3,4,café\n');
    const corte = b.subarray(0, b.indexOf(0xC3, 20) + 1);
    ok(T.decodificar(T.recortarUtf8(corte)).cod === 'utf-8', 'muestra UTF-8 cortada a mitad de un carácter: se lee como UTF-8');
  }
  {
    // el número de un punto con el campo NUMERO (Shapefile) llega a la hoja
    const c = new Capa('P', '#000'); c.punto(1, 2, 3, { NUMERO: '77', CODIGO: 'ARQ' });
    const doc = D.documentoDeCapa(c.cerrar(), { fam: 'local' }, 'n.txt');
    ok(doc.filas[0][0] === '77' && doc.filas[0][4] === 'ARQ', `«Editar como puntos» con NUMERO y CODIGO: ${doc.filas[0].join(',')}`);
  }
  ok(T.escaparXml('a\u0001<b>&"\'') === 'a&lt;b&gt;&amp;&quot;&apos;', 'escaparXml quita los caracteres de control');
}

console.log('Unificación de la V0.7.7');
{
  const T = await imp('nucleo/texto.js');
  const { Capa } = await imp('nucleo/modelo.js');
  const { agruparAcompañantes, leer: leerI } = await imp('lectores/index.js');
  const { crearZip } = await imp('nucleo/zip.js');
  const enc = (s) => new TextEncoder().encode(s);
  ok(T.decodificar(new Uint8Array([0x53, 0x65, 0xA4, 0x61, 0x6C]), 'ibm850').texto === 'Señal' && T.decodificar(enc('\uFEFFhola')).texto === 'hola', 'decodificar: codificación forzada de MS-DOS y BOM');
  ok(T.esUtf8(enc('café')) && !T.esUtf8(new Uint8Array([0x63, 0xE9])), 'esUtf8');
  ok(CRS.decimales({ fam: 'geo' }) === 9 && CRS.decimales({ fam: 'etrs', zona: 30 }) === 3 && CRS.metrosAUnidades({ fam: 'geo' }, 111.32) === 0.001 && CRS.metrosAUnidades({ fam: 'local' }, 2) === 2, 'decimales y metrosAUnidades por sistema');
  // acompañantes: mismos para archivos sueltos y para un ZIP (con carpetas y mayúsculas distintas)
  const e = (nombre, s) => ({ nombre, leer: async () => (typeof s === 'string' ? enc(s) : s) });
  const ents = [e('datos/Parcelas.SHP', new Uint8Array(4)), e('datos/parcelas.prj', 'GEOGCS["x"]'), e('datos/PARCELAS.cpg', 'UTF-8'), e('datos/parcelas.shx', ''), e('datos/otra.prj', 'Y'), e('mdt.asc', 'ncols 1'), e('MDT.prj', 'P')];
  const { extras, usados } = await agruparAcompañantes(ents);
  ok(extras.get(ents[0]).prj === 'GEOGCS["x"]' && extras.get(ents[0]).cpg === 'UTF-8' && !('shx' in extras.get(ents[0])) && extras.get(ents[5]).prj === 'P' && usados.size === 4 && !usados.has(ents[4]),
    'agruparAcompañantes: .prj y .cpg al .shp, el .shx reconocido pero sin leer, el .prj del .asc y ninguno ajeno');
  // un Shapefile en un ZIP con el .prj en mayúsculas: se lee su sistema
  const { escribirShapefile: eShp } = await imp('escritores/shp.js'), { leerZip: lZip } = await imp('nucleo/zip.js');
  const cpz = new Capa('P', '#000'); cpz.punto(440000, 4470000, 600, { punto: '1' }); cpz.punto(440010, 4470010, 601, { punto: '2' });
  const zz = lZip((await eShp([cpz.cerrar()], { fam: 'etrs', zona: 30 }, 't')).bytes);
  const shp = await zz.find((x) => x.nombre === 't_puntos.shp').leer(), dbf = await zz.find((x) => x.nombre === 't_puntos.dbf').leer();
  const zip = await crearZip([{ nombre: 'x/t_puntos.shp', datos: shp }, { nombre: 'x/t_puntos.dbf', datos: dbf }, { nombre: 'x/T_PUNTOS.PRJ', datos: enc(CRS.wktEsri({ fam: 'etrs', zona: 30 })) }]);
  const az = await leerI('zip', 'x.zip', zip);
  ok(az.crs?.fam === 'etrs' && az.crs.zona === 30 && nPts(az) > 0, `ZIP con Shapefile y .prj en mayúsculas: ${CRS.etiqueta(az.crs)}, ${nPts(az)} puntos`);
  const ap = await leerI('puntos', 'p.txt', enc('1,2,3,4\n'), { sep: ',', dec: '.', cabecera: false, papeles: ['P', 'E', 'N', 'Z'], nombres: [], porCodigo: false, crs: { fam: 'local' } });
  ok(ap.tipo === 'puntos' && ap.formato === 'Puntos (texto)', 'El texto de puntos lleva el tipo estable «puntos»');
}

console.log('Rendimiento de la V0.7.8');
{
  const R = await imp('visor/rejilla.js');
  let s = 3; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // vértices: la rejilla da los mismos candidatos que recorrerlo todo (con alguno sin coordenadas)
  const n = 20000, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = rnd() * 1000; a[i * 3 + 1] = rnd() * 400; a[i * 3 + 2] = rnd(); }
  a[30] = NaN;
  const r = R.rejillaVertices(a);
  let bien = true;
  for (let k = 0; k < 200 && bien; k++) {
    const x = rnd() * 1100 - 50, y = rnd() * 500 - 50, d = rnd() * 20;
    const visto = new Set(); R.enRect(r, x - d, y - d, x + d, y + d, (i) => visto.add(i));
    for (let i = 0; i < n; i++) if (Math.abs(a[i * 3] - x) <= d && Math.abs(a[i * 3 + 1] - y) <= d && !visto.has(i)) { bien = false; break; }
  }
  ok(bien && !R.enRect(r, -1e6, -1e6, 1e6, 1e6, () => {}), 'rejillaVertices: no se deja ningún vértice cercano; si la zona es enorme, pide recorrerlo todo');
  // triángulos de una malla regular de 30 × 20: cada punto cae en algún triángulo candidato que lo contiene
  const nx = 31, ny = 21, pos = new Float32Array(nx * ny * 3), tri = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) pos.set([i * 2, j * 3, i + j], (j * nx + i) * 3);
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const k = j * nx + i; tri.push(k, k + nx, k + 1, k + 1, k + nx, k + nx + 1); }
  const rt = R.rejillaTriangulos(pos, tri);
  let dentro = 0;
  for (let k = 0; k < 300; k++) {
    const x = rnd() * 60, y = rnd() * 60; let hay = false;
    R.enRect(rt, x, y, x, y, (t) => { const v = [0, 1, 2].map((q) => tri[t * 3 + q] * 3); const xs = v.map((q) => pos[q]), ys = v.map((q) => pos[q + 1]); if (x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys)) hay = true; });
    if (hay) dentro++;
  }
  ok(dentro === 300, `rejillaTriangulos: los 300 puntos dentro de la malla tienen triángulo candidato (${dentro})`);
  const ar = R.aristas(pos, tri);
  ok(ar.length / 6 === (nx - 1) * ny + nx * (ny - 1) + (nx - 1) * (ny - 1), `aristas: ${ar.length / 6} aristas únicas en la malla de 30 × 20`);
}

console.log('Edición por partes de la V0.7.9');
{
  const D = await imp('nucleo/documento.js');
  let s = 11; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }, elige = (a) => a[Math.floor(rnd() * a.length)];
  const jn = (v) => JSON.stringify(v, (k, x) => (typeof x === 'number' && Number.isNaN(x) ? 'NaN' : x));
  const resumenA = (a) => jn({ avisos: a.avisos, capas: a.capas.map((c) => [c.nombre, [...c.puntos.xyz], c.puntos.attr, [...c.filas]]), ix: [[...a.meta.indice.capa], [...a.meta.indice.punto]], malas: a.meta.edicion.malas, cod: [...a.meta.edicion.codigos].sort() });
  const resumenV = (V) => jn({ c: [...V.celdas].sort((x, y) => x[0] - y[0]), f: [...V.filas].sort((x, y) => x[0] - y[0]), o: V.orden, fc: V.formatoCivil });
  /** Documento al azar y miles de cambios de celdas (y deshacer/rehacer): por partes debe dar lo mismo que entero. */
  const probar = (nombre, { filas = 300, cabecera = false, porCodigo = true, codigos = ['TN', 'ARBOL', 'POZO', ''], pasos = 3000 }) => {
    const f = [];
    if (cabecera) f.push(['Num', 'X', 'Y', 'Z', 'Cod']);
    for (let i = 0; i < filas; i++) f.push([String(i + 1), (440000 + rnd() * 500).toFixed(3), (4470000 + rnd() * 500).toFixed(3), (600 + rnd() * 9).toFixed(2), elige(codigos)]);
    const doc = D.crearDocumento({ filas: f, sep: ',', dec: '.', cabecera, papeles: ['P', 'E', 'N', 'Z', 'D'], porCodigo, nombre: 'p.txt' });
    let a = D.aArchivo(doc), V = D.validar(doc, true), malos = 0, porPartes = 0, rehechas = 0, validadas = 0;
    const valores = [() => String(Math.floor(rnd() * filas) + 1), () => (440000 + rnd() * 500).toFixed(3), () => 'x', () => '', () => '0' + Math.floor(rnd() * 9), () => elige(codigos), () => 'NUEVO' + Math.floor(rnd() * 3), () => '1,5', () => '7.25'];
    for (let k = 0; k < pasos && !malos; k++) {
      let filasCambio;
      const t = rnd();
      if (t < 0.08 && doc.H.u.length) filasCambio = D.deshacer(doc).cambios.map((x) => x.r);
      else if (t < 0.12 && doc.H.r.length) filasCambio = D.rehacer(doc).cambios.map((x) => x.r);
      else {
        const ch = [], n = rnd() < 0.85 ? 1 : 2 + Math.floor(rnd() * 6);
        for (let j = 0; j < n; j++) {
          const r = Math.floor(rnd() * doc.filas.length);
          if (rnd() < 0.05) for (let c = 0; c < 5; c++) ch.push(D.cambio(doc, r, c, '')); // fila vacía
          else { const c = Math.floor(rnd() * 5); ch.push(D.cambio(doc, r, c, elige(valores)())); }
        }
        D.aplicar(doc, ch, 'x'); filasCambio = ch.map((x) => x.r);
      }
      const ncol0 = V.ncol;
      const res = D.actualizarArchivo(doc, a, filasCambio);
      if (res) { porPartes++; if (res.rehacer.length) rehechas++; } else a = D.aArchivo(doc);
      if (resumenA(a) !== resumenA(D.aArchivo(doc))) { malos++; console.log('    distinto en el paso', k); }
      if (doc.ncol === ncol0 && D.validarFilas(doc, true, V, filasCambio)) validadas++; else V = D.validar(doc, true);
      if (resumenV(V) !== resumenV(D.validar(doc, true))) { malos++; console.log('    validación distinta en el paso', k); }
    }
    ok(!malos && porPartes > pasos * 0.5 && rehechas > 20 && validadas > pasos * 0.9, `${nombre}: ${pasos} cambios, por partes igual que entero (modelo por partes ${porPartes}, con capas rehechas ${rehechas}; validación por partes ${validadas})`);
  };
  probar('Por códigos', {});
  probar('Con cabecera', { cabecera: true });
  probar('Sin capas por código', { porCodigo: false });
  probar('Con 501 códigos (una sola capa)', { codigos: Array.from({ length: 501 }, (_, i) => 'C' + i), filas: 900, pasos: 800 });
}

console.log('Arreglos de la V0.7.10');
{
  const R = await imp('visor/rejilla.js'), D = await imp('nucleo/documento.js');
  let s = 21; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // un punto suelto en 0,0 no mete a todos los demás en la misma celda
  const n = 100000, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = 440000 + rnd() * 1000; a[i * 3 + 1] = 4470000 + rnd() * 1000; }
  a[0] = 0; a[1] = 0;
  const r = R.rejillaVertices(a);
  let cand = 0, bien = true;
  R.enRect(r, 440500 - 2, 4470500 - 2, 440500 + 2, 4470500 + 2, () => { cand++; });
  for (let i = 0; i < n; i++) if (Math.abs(a[i * 3] - 440500) <= 2 && Math.abs(a[i * 3 + 1] - 4470500) <= 2) { let esta = false; R.enRect(r, 440498, 4470498, 440502, 4470502, (j) => { if (j === i) esta = true; }); bien = bien && esta; }
  let suelto = false; R.enRect(r, -1, -1, 1, 1, (j) => { if (j === 0) suelto = true; });
  ok(cand < 500 && bien && suelto, `Rejilla con un punto suelto en 0,0: ${cand} candidatos alrededor del cursor (antes, todos), sin perder ninguno; el suelto también se encuentra`);
  // una recta: pocas celdas, no millones
  const m = 1000, b = new Float32Array(m * 3);
  for (let i = 0; i < m; i++) { b[i * 3] = i * 0.1; b[i * 3 + 1] = 5; }
  const rr = R.rejillaVertices(b);
  let cerca = 0; R.enRect(rr, 50 - 0.15, 4.9, 50 + 0.15, 5.1, () => { cerca++; });
  ok(rr.nx * rr.ny < 5000 && cerca > 0 && cerca < 20, `Rejilla de una recta de ${m} vértices: ${rr.nx * rr.ny} celdas (antes hasta 4 millones), ${cerca} candidatos`);
  // puntos movidos: se encuentran en su sitio nuevo sin rehacer las celdas
  R.marcarMovidos(rr, [3]); b[9] = 70; b[10] = 5;
  let movido = false; R.enRect(rr, 69.9, 4.9, 70.1, 5.1, (j) => { if (j === 3) movido = true; });
  ok(movido && rr.ini, 'Rejilla: un vértice movido se mira aparte en su sitio nuevo, sin rehacer las celdas');
  // actualizarArchivo no toca nada cuando acaba rehaciéndolo entero (aquí cambia el orden de las capas)
  const doc = D.crearDocumento({ filas: [['1', '10', '10', '1', 'A'], ['2', '11', '11', '1', 'B'], ['3', '12', '12', '1', 'B'], ['4', '13', '13', '1', 'A']], sep: ',', dec: '.', papeles: ['P', 'E', 'N', 'Z', 'D'], nombre: 'o.txt' });
  const ar = D.aArchivo(doc), foto = (x) => JSON.stringify([x.capas.map((c) => [c.nombre, [...c.puntos.xyz], c.puntos.attr, [...c.filas]]), [...x.meta.indice.capa], [...x.meta.indice.punto], x.meta.edicion.malas, [...x.meta.edicion.codigos], [...x.meta.edicion.mala], x.avisos]);
  const antes = foto(ar);
  D.aplicar(doc, [D.cambio(doc, 0, 4, 'B'), D.cambio(doc, 3, 1, '99')], 'x');
  ok(D.actualizarArchivo(doc, ar, [0, 3]) === null && foto(ar) === antes, 'actualizarArchivo: si hay que rehacerlo entero, devuelve null sin haber cambiado el archivo');
  ok(D.actualizarArchivo(doc, D.aArchivo(doc), Array.from({ length: 2001 }, (_, i) => i % 4)) !== null && D.limitePorPartes(100000) === 5000, 'Por partes hasta el 5 % de las filas (mínimo 2 000; las repetidas cuentan una vez)');
  // aristas con arrays de números: las mismas que con un conjunto
  const pos = new Float32Array(12), tri = [0, 1, 2, 0, 2, 3, 0, 3, 1];
  for (let i = 0; i < 12; i++) pos[i] = i;
  const ar2 = R.aristas(pos, tri), pares = new Set();
  for (let i = 0; i < ar2.length; i += 6) pares.add([ar2[i] / 3, ar2[i + 3] / 3].sort().join('-'));
  ok(ar2.length === 36 && pares.size === 6, `aristas: ${ar2.length / 6} aristas únicas en un tetraedro sin base`);
}

console.log('Arcos y círculos (V0.10.3)');
{
  const A = await imp('nucleo/arcos.js'), M = await imp('nucleo/modificar.js'), D = await imp('nucleo/dibujo.js');
  const { escribirDxf } = await imp('escritores/dxf.js'), { prepararDwg, escribirDwg } = await imp('escritores/dwg.js'), { prepararCapas } = await imp('escritores/comun.js');
  const { leerDxf } = await imp('lectores/dxf.js'), { leerDwg } = await imp('lectores/dwg.js');
  const X = 440000, Y = 4470000, cerca = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
  const a = A.arcoPor3([X + 10, Y, 1], [X, Y + 10, 1], [X - 10, Y, 1]), h = A.arcoPor3([X - 10, Y], [X, Y + 10], [X + 10, Y]);
  ok(cerca(a.cx, X) && cerca(a.cy, Y) && cerca(a.r, 10) && cerca(a.a0, 0) && cerca(a.a1, Math.PI) && cerca(h.a0, a.a0) && cerca(h.a1, a.a1), 'Arco por 3 puntos; en sentido horario es el mismo');
  const g = A.arcoPor3([X, Y - 10], [X + 10, Y], [X, Y + 10]);
  ok(cerca(g.a0, 1.5 * Math.PI) && cerca(g.a1, 2.5 * Math.PI) && !A.arcoPor3([X, Y], [X + 5, Y + 5], [X + 9, Y + 9]) && !A.arcoPor3([X, Y], [X + 5, Y], [X, Y]), 'Pasando por el este; tres puntos en línea, no');
  const flecha = (r) => { const v = A.verticesArco(A.circulo(0, 0, r), 0, true); return r - Math.hypot((v[0] + v[3]) / 2, (v[1] + v[4]) / 2); };
  ok(flecha(0.5) < 0.001 && flecha(10) < 0.00101 && flecha(100) < 0.00101 && flecha(500) < 0.0025, `Los tramos se separan 1 mm como mucho hasta 100 m de radio (${[0.5, 10, 100, 500].map((r) => flecha(r).toFixed(5))})`);
  const d = D.crearDibujo({ fam: 'etrs', zona: 30 }, [{ t: 'l', xyz: A.verticesArco(a, 7), cerrada: false, c: 'ACERA', arco: a }, { t: 'l', xyz: A.verticesArco(A.circulo(X + 50, Y, 2.5), NaN, true), cerrada: true, c: 'POZO', arco: A.circulo(X + 50, Y, 2.5) }]);
  const ar = D.archivoDeDibujo(d), d2 = D.leerDibujo(JSON.parse(JSON.stringify(D.datosDeDibujo(d))));
  ok(d2.elementos[0].arco.r === a.r && d2.elementos[1].arco.a1 === 2 * Math.PI && !D.leerDibujo({ v: 1, crs: d.crs, elementos: [{ t: 'l', xyz: [0, 0, 0, 1, 1, 1], arco: { cx: 0, cy: null, r: 1, a0: 0, a1: 1 } }] }).elementos[0].arco, 'La copia automática los conserva; uno mal guardado queda en polilínea');
  const l = ar.capas[0].lineas[0];
  ok(l.arco && [M.ponerVertice(l, 1, [0, 0, 0]), M.insertarVertice(l, 1, [0, 0, 0]), M.quitarVertice(l, 1), ...M.partir(l, 3), M.unir(l, l), M.cambiarCierre(l)].every((q) => !q.arco), 'Al cambiar sus vértices deja de ser un arco');
  const V = path.join(AQUI, '..', 'fuente', 'vendor'), { default: crear } = await import(pathToFileURL(path.join(V, 'libredwg-web', 'libredwg-web.js')).href);
  const rec = { wasm: fs.readFileSync(path.join(V, 'libredwg-web', 'libredwg-web.wasm')), crear };
  const bien = (q) => { const x = q.capas.find((c) => c.nombre === 'ACERA').lineas[0], c = q.capas.find((k) => k.nombre === 'POZO').lineas[0]; return x.attr.tipo === 'ARC' && c.attr.tipo === 'CIRCLE' && c.cerrada && cerca(x.arco.cx, X) && cerca(x.arco.cy, Y) && cerca(x.arco.r, 10) && cerca(x.arco.a0, 0) && cerca(x.arco.a1, Math.PI) && x.xyz[2] === 7 && cerca(c.arco.r, 2.5) && cerca(c.arco.cx, X + 50); };
  const dxf = escribirDxf(ar.capas, {}), txt = new TextDecoder().decode(dxf.bytes);
  ok(dxf.cuenta.lineas === 2 && !/POLYLINE/.test(txt) && bien(leerDxf(dxf.bytes, 'a.dxf')), 'DXF: ARC y CIRCLE, y al abrirlo siguen siéndolo');
  const p = prepararDwg(ar.capas, { insunits: 6 }), dwg = await leerDwg(await escribirDwg(fs.readFileSync(path.join(V, 'escritor-dwg', 'escritor-dwg.wasm')), p.datos), 'a.dwg', rec);
  ok(p.cuenta.lineas === 2 && bien(dwg), 'DWG: ARC y CIRCLE');
  const otro = prepararCapas([ar], () => true, { fam: 'etrs', zona: 31 }, null);
  ok(otro.capas.every((c) => c.lineas.every((q) => !q.arco)) && otro.avisos.some((q) => /salen como polilíneas/.test(q)) && prepararCapas([ar], () => true, d.crs, null).capas[0].lineas[0].arco, 'A otro sistema van como polilíneas, y se avisa');
  const pa = A.pieEnArco(a, 7, false, X + 3, Y + 11), pf = A.pieEnArco(a, 7, false, X + 9, Y - 3), pd = A.pieEnArcoADistancia(a, 7, 10 * Math.PI / 2), px = (pa.x - X - 3) * pa.normal[1] - (pa.y - Y - 11) * pa.normal[0];
  ok(cerca(px, 0) && cerca(Math.hypot(pa.x - X, pa.y - Y), 10) && cerca(pf.x, X + 10) && cerca(pf.s, 0) && cerca(pd.x, X) && cerca(pd.y, Y + 10) && cerca(A.pieEnArcoADistancia(a, 7, 5, true).s, 10 * Math.PI - 5) && !A.pieEnArcoADistancia(a, 7, 31.42), 'Perpendicular a un arco: por su radio, pasa por el punto dado y las distancias van sobre el arco');
  // un ARC leído, que trae tramos de 5°, al partirlo o unirlo se rehace con los de 1 mm de separación
  const arcoDxf = (g0, g1, r = 100) => leerDxf(new TextEncoder().encode(['0', 'SECTION', '2', 'ENTITIES', '0', 'ARC', '8', 'C', '10', '0', '20', '0', '30', '5', '40', String(r), '50', String(g0), '51', String(g1), '0', 'ENDSEC', '0', 'EOF'].join('\n')), 'c.dxf').capas;
  const sep = (q) => { let m = 0; for (let i = 3; i < q.xyz.length; i += 3) m = Math.max(m, 100 - Math.hypot((q.xyz[i] + q.xyz[i - 3]) / 2, (q.xyz[i + 1] + q.xyz[i - 2]) / 2)); return m; };
  const leido = arcoDxf(0, 90)[0].lineas[0], pt = M.partirArco(leido, 90 * Math.cos(0.7), 90 * Math.sin(0.7)), un = M.unir(leido, { t: 'l', xyz: [100, 0, 5, 120, 0, 5], cerrada: false }), fin = pt[0].xyz.slice(-3);
  ok(sep(leido) > 0.09 && pt.length === 2 && pt.every((q) => sep(q) < 0.00101 && !q.arco && !q.cerrada) && cerca(fin[0], 100 * Math.cos(0.7)) && cerca(fin[1], 100 * Math.sin(0.7)) && fin.every((v, i) => cerca(v, pt[1].xyz[i])) && fin[2] === 5
    && sep({ xyz: un.xyz.slice(3) }) < 0.00101 && un.xyz[0] === 120 && !M.partirArco(leido, 100, -3), 'Un arco leído, al partirlo o unirlo, se aparta 1 mm como mucho, y se parte justo por el punto; por su extremo, no');
  const cir = M.partirArco(ar.capas[1].lineas[0], X + 50, Y + 9);
  ok(cir.length === 1 && !cir[0].cerrada && [0, cir[0].xyz.length - 3].every((i) => cerca(cir[0].xyz[i], X + 50) && cerca(cir[0].xyz[i + 1], Y + 2.5)), 'Un círculo partido empieza y acaba en ese punto');
  // un ARC de vuelta entera y los ángulos del DWG
  const vuelta = arcoDxf(0, 360), tv = new TextDecoder().decode(escribirDxf(vuelta, {}).bytes), giro = [{ ...ar.capas[0], lineas: [{ ...l, arco: { ...a, a0: -Math.PI / 2, a1: 0.5 } }] }];
  const binario = (c) => { const { datos } = prepararDwg(c, { insunits: 6 }); return { tipo: datos[datos.length - 53], v: new DataView(datos.buffer, datos.byteOffset + datos.length - 16) }; }, bg = binario(giro);
  ok(vuelta[0].lineas[0].arco && /\r\nCIRCLE\r\n/.test(tv) && !/\r\nARC\r\n/.test(tv) && prepararDwg(vuelta, { insunits: 6 }).datos.at(-37) === 7, 'Un ARC de 0 a 360° sale como círculo en DXF y DWG');
  ok(bg.tipo === 8 && cerca(bg.v.getFloat64(0, true), 1.5 * Math.PI) && cerca(bg.v.getFloat64(8, true), 0.5), 'Los ángulos del DWG van entre 0 y 360°');
  // dentro de un bloque girado y a escala; con escalas distintas o visto por debajo, polilínea
  const ins = (...m) => ['0', 'SECTION', '2', 'BLOCKS', '0', 'BLOCK', '2', 'B', '70', '0', '10', '0', '20', '0', '30', '0', '0', 'ARC', '8', 'C', '10', '1', '20', '0', '30', '0', '40', '1', '50', '0', '51', '90', '0', 'ENDBLK', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', '0', 'INSERT', '8', '0', '2', 'B', '10', '10', '20', '0', '30', '0', ...m, '0', 'ENDSEC', '0', 'EOF'].join('\n');
  const de = (...m) => leerDxf(new TextEncoder().encode(ins(...m)), 'b.dxf').capas.find((c) => c.lineas.length).lineas[0], q = de('41', '2', '42', '2', '43', '2', '50', '90');
  ok(cerca(q.arco.cx, 10) && cerca(q.arco.cy, 2) && cerca(q.arco.r, 2) && cerca(q.arco.a0, Math.PI / 2) && cerca(q.arco.a1, Math.PI) && cerca(q.xyz[0], q.arco.cx + 2 * Math.cos(q.arco.a0)) && !de('41', '2', '42', '1').arco && !de('41', '-1', '42', '1').arco, 'En un bloque girado y a escala sigue siendo un arco; deformado o en simetría, no');
}

console.log('Guardar en DWG (V0.9.0 a V0.9.5)');
{
  const { numerarCogo, escalarEstilo, ESTILO_COGO, prepararDwg, escribirDwg, nombreCapaDwg } = await imp('escritores/dwg.js');
  const { prepararCad } = await imp('escritores/cad.js');
  const { UNIDADES } = await imp('nucleo/unidades.js'), { leerDxf, graficosProxy } = await imp('lectores/dxf.js');
  const { leerDwg } = await imp('lectores/dwg.js');
  const V = path.join(AQUI, '..', 'fuente', 'vendor'), wasm = fs.readFileSync(path.join(V, 'escritor-dwg', 'escritor-dwg.wasm'));
  const { default: crear } = await import(pathToFileURL(path.join(V, 'libredwg-web', 'libredwg-web.js')).href);
  const rec = { wasm: fs.readFileSync(path.join(V, 'libredwg-web', 'libredwg-web.wasm')), crear };
  const F = (l) => Float64Array.from(l.flat()), X = 440000, Y = 4470000;
  const capa = (nombre, puntos = [], mas = {}) => ({ nombre, color: '#ff8800', visible: true, puntos: { xyz: F(puntos.map((p) => p.slice(0, 3))), attr: puntos.map((p) => p[3] || null) }, lineas: [], poligonos: [], textos: [], tin: null, ...mas });
  const guardar = async (capas, op) => { const p = prepararDwg(capas, { decimales: 3, insunits: 6, ...op }); return { ...p, a: await leerDwg(await escribirDwg(wasm, p.datos), 'x.dwg', rec) }; };
  const de = (a, n) => a.capas.find((c) => c.nombre === n);
  const puntos = [[X, Y, 600, { punto: '1', codigo: 'BORDILLO' }], [X + 10, Y, 600.5, { punto: '2', codigo: 'EJE Ñ' }], [X + 10, Y + 10, 601.123456, { punto: '2', codigo: 'BORDILLO' }],
    [X, Y + 10, NaN, { punto: 'P12A', codigo: 'ΑΓ Ж' }], [X + 5, Y + 5, 0, { punto: '', codigo: '' }], [X + 6, Y + 7, 12, { punto: '70000', codigo: 'P' }], [NaN, NaN, 1, { punto: '3', codigo: 'x' }]];
  const capas = [capa('Topo/1', puntos, {
    lineas: [{ xyz: F([[X, Y, 600], [X + 10, Y, 600.5], [X + 10, Y + 10, 601]]) }, { xyz: F([[X, Y, 0], [X + 10, Y, 0]]) }, { xyz: F([[X, Y, 5], [X + 10, Y, NaN], [X + 3, Y + 3, 5]]), cerrada: true }],
    poligonos: [{ anillos: [F([[X, Y, 0], [X + 4, Y, 0], [X + 4, Y + 4, 0], [X, Y, 0]])] }],
    textos: [{ x: X, y: Y, z: 600, texto: 'Añil €\nsegunda', altura: 1, rot: 30 }], tin: { xyz: F([[X, Y, 600], [X + 10, Y, 601], [X + 10, Y + 10, 602]]), tri: [0, 1, 2] },
  }), capa('topo/1', [[X + 20, Y, 1, { punto: '20', codigo: 'Q' }]])];

  const n = await guardar(capas, { numeros: true, cotas: true }), t = de(n.a, 'Topo_1');
  ok(n.a.formato === 'DWG 2018' && t.color === '#ff8800' && t.puntos.xyz.length === 18 && t.puntos.xyz[8] === 601.123456 && de(n.a, 'topo_1_2')?.puntos.xyz[0] === X + 20, `DWG 2018 con capas de nombre válido y sin repetir, su color y las coordenadas exactas (${n.a.capas.map((c) => c.nombre).join(', ')})`);
  ok(t.lineas.length === 4 && [...t.lineas[0].xyz].join() === [...capas[0].lineas[0].xyz].join() && t.lineas[2].cerrada && t.lineas[2].xyz[5] === 5 && t.lineas[3].cerrada && t.tin.tri.length === 3, 'Líneas 2D y 3D, abiertas y cerradas, polígono y triángulo');
  ok(t.textos.map((x) => x.texto).join('|') === 'Añil €|segunda' && Math.abs(t.textos[0].rot - 30) < 1e-9 && de(n.a, 'NUMEROS').textos[3].texto === 'P12A' && de(n.a, 'COTAS').textos[1].texto === '600.500', 'Textos con acentos y €, giro, número y cota');
  const b = await guardar(capas, { bloques: true, numeros: true, capaCodigo: true }), at = de(b.a, 'BORDILLO').puntos.attr[0];
  ok(at.NUMERO === '1' && at.COTA === '600.000' && at.CODIGO === 'BORDILLO' && b.a.capas.some((c) => c.nombre === 'EJE Ñ'), `Puntos como bloque con sus atributos, cada uno en la capa de su código: ${JSON.stringify(at)}`);

  const c = await guardar(capas, { cogo: true, numeros: true, bloques: true }), pc = de(c.a, 'Puntos COGO').puntos;
  ok(pc.attr.map((q) => `${q.punto}:${q.codigo}${q.nombre ? '/' + q.nombre : ''}`).join() === '1:BORDILLO,2:EJE Ñ,70001:BORDILLO,70002:ΑΓ Ж/P12A,70003:,70000:P,20:Q',
    `Puntos COGO con su número (los repetidos, vacíos o con letras, el siguiente libre) y su código: ${pc.attr.map((q) => q.punto).join()}`);
  ok(pc.xyz[8] === 601.123456 && Number.isNaN(pc.xyz[11]) && !('cota' in pc.attr[3]) && pc.xyz[14] === 0 && !c.a.avisos.some((q) => /sin descripción/.test(q)), 'COGO: coordenadas exactas; sin cota no es cota 0; ninguna descripción perdida');
  ok(c.cuenta.puntos === 7 && /^3 puntos COGO con número nuevo \(del 70001 al 70003\): 1 repetido, 1 sin número válido, 1 con letras/.test(c.avisos[0]) && c.avisos.some((q) => /^1 punto sin coordenadas/.test(q)) && c.avisos.some((q) => /^1 punto COGO sin cota/.test(q)), `Avisos: ${c.avisos.join(' ')}`);
  ok(pc.attr[0]['capa CAD'] === 'Topo_1', 'Cada punto COGO en su capa');
  // el nombre es único aunque cambien las mayúsculas; un número que no cabe en 32 bits se cambia
  const num = numerarCogo(['a1', 'A1', '99999999999', '2147483646', '007', '1'].map((punto) => ({ punto })));
  ok(num.lista.map((q) => q.numero + q.nombre).join() === '2a1,3,4,2147483646,7,1' && num.avisos.some((q) => /^1 nombre de punto repetido/.test(q)), `Números en el límite y nombres repetidos: ${num.lista.map((q) => q.numero + q.nombre).join()}`);
  ok(nombreCapaDwg(' a<b>|c=`d ') === 'a_b__c__d' && nombreCapaDwg('') === 'SIN_NOMBRE' && nombreCapaDwg('x'.repeat(300)).length === 255, 'Nombres de capa sin los signos que AutoCAD no admite');
  // el nombre leído de un DWG se conserva al volver a guardarlo
  const otra = de((await guardar(c.a.capas, { cogo: true })).a, 'Puntos COGO').puntos.attr[3];
  ok(otra.punto === '70002' && otra.nombre === 'P12A', `Al guardar otra vez, el punto conserva su número y su nombre: ${otra.punto}, ${otra.nombre}`);
  ok(!n.a.capas.some((q) => q.puntos.xyz.includes(0) && q.puntos.xyz[0] === 0) && n.avisos.some((q) => /^1 punto sin coordenadas/.test(q)) && n.avisos.some((q) => /^1 punto sin cota: se escribe 0/.test(q)), 'Puntos normales: el que no tiene coordenadas no se escribe y se avisa del que no tiene cota');
  const roja = prepararCad([{ ...capa('Cotas'), color: '#ff0000' }], { cotas: true }, { nombreCapa: nombreCapaDwg, max: 255 });
  ok(roja.colores.size === 1 && roja.colores.get('Cotas') === '#ff0000', 'Una capa «Cotas» del dibujo conserva su color');
  // unidades: la altura de los textos y si el dibujo va en metros
  const utm = { fam: 'etrs', zona: 30 }, arch = (crs, insunits) => ({ nombre: 'a', crs, meta: { insunits }, capas: [capas[0]] }), pre = (a, d) => prepararCapas([a], () => true, d, null);
  const g = pre(arch(utm, 6), { fam: 'geo' }), local = { fam: 'local' };
  ok(Math.abs(g.capas[0].textos[0].altura - 1 / 111320) < 1e-12 && g.porMetro === 1 / 111320 && g.porMetroZ === 1 && g.insunits === 0, 'En geográficas, la altura de los textos pasa a grados');
  const gl = pre(arch({ fam: 'geo' }), local);
  ok(pre(arch(utm, 6), utm).insunits === 6 && pre(arch(null), local).insunits === 6 && pre(arch(null, 4), local).insunits === 4 && gl.insunits === 0 && gl.porMetro === 1 / 111320 && pre(arch(utm), local).porMetro === 1, 'El dibujo conserva sus unidades (metros, milímetros o grados) aunque se exporte sin sistema');
  const mezcla = prepararCapas([arch({ fam: 'geo' }), arch(utm)], () => true, local, null);
  ok(mezcla.insunits === 0 && mezcla.porMetro === 1 && mezcla.avisos.some((q) => /en grados y otros en metros/.test(q)), 'Se avisa si se juntan archivos en grados y en metros');
  const { unidadesDudosas } = await imp('escritores/comun.js');
  const dosUnidades = prepararCapas([arch(null, 4), arch(null, 6)], () => true, local, null);
  ok(pre(arch(null, 4), local).porMetro === 1000 && pre(arch(null, 4), local).porMetroZ === 1000 && dosUnidades.insunits === 0 && dosUnidades.porMetro === 1 && dosUnidades.avisos.some((q) => /unidades distintas \(milímetros, metros\)/.test(q)), 'Un metro son 1000 unidades en un dibujo en milímetros; si se juntan unidades distintas, se avisa');
  // todas las unidades de AutoCAD llegan del DXF al DWG con su número, también las que no tienen nombre aquí
  const conUnidades = (u) => leerDxf(new TextEncoder().encode(['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', u, '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', '0', 'POINT', '8', 'P', '10', '100', '20', '200', '30', '5', '0', 'ENDSEC', '0', 'EOF'].join('\r\n')), 'x.dxf', {});
  const lu = [0, 2, 3, 4, 9, 10, 14, 21].map((u) => { const a = conUnidades(u), p = pre(a, local); return [a.meta.insunits, p.insunits, p.porMetro.toFixed(4), a.meta.unidades, a.avisos.length].join('/'); });
  ok(lu.join() === '0/6/1.0000/sin unidades/0,2/2/3.2808/pies/1,3/3/0.0006/millas/1,4/4/1000.0000/milímetros/1,9/6/1.0000/unidades n.º 9 de AutoCAD/1,10/10/1.0936/yardas/1,14/14/10.0000/decímetros/1,21/21/3.2808/pies topográficos de EE. UU./1', `Unidades del dibujo: ${lu.join(', ')}`);
  ok(pre(conUnidades(9), local).avisos.some((q) => /no reconoce: se toma por metros/.test(q)), 'Unas unidades que no se conocen se toman por metros, y se avisa');
  const dud = (a, s) => unidadesDudosas([].concat(a), () => true, s).join(), mmMal = prepararCapas([arch(null, 4)], () => true, local, null, { enMetros: true });
  ok(dud([arch(null, 4), arch(null, 6), arch(utm, 2), arch(null, 0), arch(null, 9)], null) === '4' && dud(arch(null, 4), utm) === '' && mmMal.insunits === 6 && mmMal.porMetro === 1, 'Se pregunta por las unidades solo si no hay sistema y no son metros; si se dice que son metros, el dibujo sale en metros');
  const saltos = await guardar([capa('m', [[1, 2, 3, { punto: '1', nombre: 'Arqueta\n1' }], [4, 5, 6, { punto: '2', nombre: 'Arqueta 1' }], [7, 8, 9, { punto: 'B\r\n1' }]])], { cogo: true });
  ok(de(saltos.a, 'Puntos COGO').puntos.attr.map((q) => q.nombre || '').join() === 'Arqueta 1,,B 1' && saltos.avisos.some((q) => /^1 nombre de punto repetido/.test(q)), 'COGO: dos nombres que solo cambian en un salto de línea son el mismo, y no falla');
  const enGeo = new TextDecoder('windows-1252').decode(escribirDxf(capas, { bloques: true, decimales: 9, altura: 0.5 / 111320 }).bytes).split(/\r\n/).map((q) => q.trim());
  const ia = enGeo.indexOf('ATTDEF'), v40 = enGeo[enGeo.indexOf('40', ia) + 1], v10 = enGeo[enGeo.indexOf('10', ia) + 1];
  ok(+v40 === 0.000004492 && +v10 > 0, `DXF en geográficas: los atributos del bloque PUNTO tienen altura (${v40}) y sitio (${v10})`);
  const mm = await guardar([capa('m', [[1000, 2000, 3, { punto: '1' }]])], { insunits: 4 });
  ok(mm.a.meta.insunits === 4 && n.a.meta.insunits === 6, 'Las unidades quedan en el DWG');
  // muchos puntos y un dibujo estropeado
  const muchos = await guardar([capa('m', Array.from({ length: 5000 }, (_, i) => [X + i % 100, Y + Math.floor(i / 100), 600 + i / 1000, { punto: String(5000 - i), codigo: 'C' + i % 7 }]))], { cogo: true });
  const mp = de(muchos.a, 'Puntos COGO').puntos;
  ok(mp.attr.length === 5000 && mp.attr.every((q, i) => q.punto === String(5000 - i) && q.codigo === 'C' + i % 7) && !muchos.avisos.length, '5.000 puntos COGO, cada uno con su número y su código');
  // los ajustes generales de Civil 3D: sin ellos, REVISION da 136 errores en AeccDbRootSettingsNode
  const M = await crear({ wasmBinary: rec.wasm, print() {}, printErr() {} });
  const bin = (b) => [...b].map((x) => x.toString(2).padStart(8, '0')).join(''), bd = (v) => v === 1 ? '01' : '00' + bin(new Uint8Array(Float64Array.of(v).buffer));
  // los bits de los objetos de una clase del DWG
  const objetos = async (clase, op) => {
    M.FS.writeFile('a.dwg', new Uint8Array(await escribirDwg(wasm, prepararDwg(capas, { decimales: 3, insunits: 6, ...op }).datos)));
    const dwg = M.dwg_read_file('a.dwg').data, clases = Array.from({ length: M.dwg_get_num_classes(dwg) }, (_, i) => M.dwg_get_class(dwg, i)?.dxfname), r = [];
    for (let i = 0; i < M.dwg_get_num_objects(dwg); i++) {
      const o = M.dwg_get_object(dwg, i);
      if (o && clases[M.dwg_object_get_type(o) - 500] === clase) r.push(bin(M.dwg_object_get_unknown_bits(o).data));
    }
    return r;
  };
  const ajustes = async (op) => (await objetos('AECC_ROOT_SETTINGS_NODE', op)).map((b) => b.includes('101' + '01' + '10001100' + '00')).join();
  ok(await ajustes({ cogo: true }) === 'true' && await ajustes({ insunits: 0, cogo: true }) === 'true' && await ajustes({ insunits: 2, cogo: true }) === 'false' && await ajustes({}) === '', 'COGO: el DWG lleva los 140 ajustes de Civil 3D si va en metros o sin unidades; en pies no, y sin COGO no hay datos de Civil');
  // el estilo: aspa (tipo 3, sin giro) de tamaño fijo (3) y textos en papel, a escala 1:1000
  const aspa = (v) => '01' + '00000011' + '10' + bd(v) + '00000011' + '00000001', cuantos = (l, q) => l.filter((b) => b.includes(q)).length;
  const e1 = { cogo: true, estiloCogo: { altura: 0.7, aspa: 1, desfase: 0.2, hueco: 0.03 } };
  ok(cuantos(await objetos('AECC_POINT_STYLE', { cogo: true }), aspa(0.3)) === 1 && cuantos(await objetos('AECC_POINT_STYLE', e1), aspa(1)) === 1 && cuantos(await objetos('AECC_POINT_STYLE', { cogo: true, insunits: 2, estiloCogo: escalarEstilo(ESTILO_COGO, UNIDADES[2].porMetro) }), aspa(0.3 * UNIDADES[2].porMetro)) === 1 && cuantos(await objetos('AECC_POINT_STYLE', { cogo: true, insunits: 4, estiloCogo: escalarEstilo(ESTILO_COGO, 1000) }), aspa(300)) === 1, 'COGO: aspa de tamaño fijo, 0,3 m si no se dice otra cosa, también en milímetros y en pies');
  const tx = async (op) => { const l = await objetos('AECC_LABEL_TEXT_STYLE', op); return (...v) => v.map((x) => cuantos(l, bd(x / 1000))).join(); };
  ok((await tx({ cogo: true }))(0.3, 0.05, 0.01) === '3,1,3' && (await tx(e1))(0.7, 0.2, 0.03) === '3,1,3' && !(await tx({ cogo: true, insunits: 2, estiloCogo: escalarEstilo(ESTILO_COGO, UNIDADES[2].porMetro) }))(...[0.3, 0.05, 0.01].map((v) => v * UNIDADES[2].porMetro)).match(/[1-9]/)
    && prepararDwg(capas, { insunits: 2, cogo: true }).avisos.some((q) => /en pies o pulgadas/.test(q)) && !c.avisos.some((q) => /en pies o pulgadas/.test(q)), 'COGO: altura, separación y hueco de los tres textos de la etiqueta; en pies se quedan los de Civil 3D y se avisa');
  // el dibujo guardado en cada punto, para los programas que no saben hacer la etiqueta (OpenCAD). Sitios medidos en un DWG de Civil 3D
  const dibujos = async (cs, op) => {
    M.FS.writeFile('a.dwg', new Uint8Array(await escribirDwg(wasm, prepararDwg(cs, { decimales: 3, insunits: 6, cogo: true, ...op }).datos)));
    M.dwg_write_dxf('a.dwg', 'a.dxf');
    return Buffer.from(M.FS.readFile('a.dxf')).toString('latin1').split(/\r?\nACAD_PROXY_ENTITY\r?\n/).slice(1).map((q) => {
      const hex = [...q.split(/\r?\n *0\r?\n/)[0].matchAll(/\n *310\r?\n([0-9A-F]+)/g)].map((m) => m[1]).join('');
      return graficosProxy(Buffer.from(hex, 'hex'));
    });
  };
  const red = (v) => Math.round(v * 1e4) / 1e4, resumen = (g) => [...g.lineas.map((l) => [...l.xyz].map((v, i) => red(v - [X, Y, 0][i % 3])).join()), ...g.textos.map((t) => [t.texto, red(t.p[0] - X), red(t.p[1] - Y), red(t.p[2]), t.altura].join())].join(' ');
  const uno = [capa('m', [[X, Y, 600, { punto: '1', codigo: 'EJE Ñ' }]])], d1 = await dibujos(uno), d2 = await dibujos(uno, { estiloCogo: { altura: 25 / 3, aspa: 2.5, desfase: 25 / 12, hueco: 25 / 12, cota: false } });
  ok(d1.length === 1 && resumen(d1[0]) === '-0.2121,-0.2121,600,0.2121,0.2121,600 -0.2121,0.2121,600,0.2121,-0.2121,600 1,0.2721,0.17,600,0.3 600.000,0.2721,-0.15,600,0.3 EJE Ñ,0.2721,-0.47,600,0.3', `COGO: cada punto lleva el dibujo de su aspa y su etiqueta, como Civil 3D: ${resumen(d1[0])}`);
  ok(resumen(d2[0]).endsWith(`1,5.9344,8.3333,600,${25 / 3} EJE Ñ,5.9344,-16.6667,600,${25 / 3}`), 'COGO: el dibujo sigue el estilo elegido; lo que no se ve no se dibuja, pero guarda su sitio');
  const raros = await dibujos([capa('m', [[X, Y, NaN, { punto: '1', codigo: 'a\0b\tc' }], [X, Y, 5, { punto: '2', codigo: '' }]])]);
  ok(resumen(raros[0]).endsWith(',0 1,0.2721,0.17,0,0.3 ab c,0.2721,-0.47,0,0.3') && raros[1].textos.length === 2 && (await dibujos(uno, { insunits: 2 }))[0].lineas.length === 0, 'COGO: sin cota no se escribe; se quitan los signos de control; en pies no lleva dibujo');
  // al volver a abrirlo, el dibujo sale como líneas y textos sueltos: al exportar no deben repetirse
  const ida = await guardar([capa('m', [[X, Y, 600, { punto: '1', codigo: 'A' }], [X + 5, Y, 601, { punto: '2', codigo: 'B' }]], { lineas: [{ xyz: F([[X, Y, 600], [X + 5, Y, 601]]) }] })], { cogo: true });
  const cuantas = (cs) => [cs.reduce((s, q) => s + q.puntos.xyz.length / 3, 0), cs.reduce((s, q) => s + q.lineas.length, 0), cs.reduce((s, q) => s + q.textos.length, 0)].join();
  const sin = (f) => prepararCapas([ida.a], f, local, null, { sinDibujos: true }).capas, vuelta = await guardar(sin(() => true), { cogo: true });
  ok(cuantas(ida.a.capas) === '2,5,6' && cuantas(sin(() => true)) === '2,1,0' && cuantas(vuelta.a.capas) === '2,5,6' && cuantas(sin((q) => q.nombre === 'm')) === '0,5,6', `COGO: abrir y volver a exportar no duplica el dibujo de los puntos (${cuantas(vuelta.a.capas)}); sin sus puntos, el dibujo se conserva`);
  const pp = (n) => prepararDwg([capa('m', Array.from({ length: n }, (_, i) => [X + i, Y, 1, null]))], { cogo: true, insunits: 6 });
  ok(pp(100001).avisos.some((q) => /^Más de 100.000 puntos COGO/.test(q)) && !pp(100).avisos.some((q) => /^Más de/.test(q)), 'COGO: con más de 100.000 puntos no se guarda el dibujo, y se avisa');
  // el estilo propio: se llama como se diga, lo usan todos los puntos y «Standard» (sin nombre en el archivo) no cambia
  const utf16 = (t) => '01' + bin([t.length]) + bin(new Uint8Array(Uint16Array.from(t, (q) => q.charCodeAt(0)).buffer));
  const conNombre = async (op, t) => [...await Promise.all(['AECC_POINT_STYLE', 'AECC_LABEL_COLLECTOR_STYLE'].map((q) => objetos(q, op)))].map((l) => cuantos(l, utf16(t))).join();
  const e2 = { cogo: true, estiloCogo: { nombre: 'Obra Ñ 2' } };
  ok(await conNombre({ cogo: true }, 'Topografia') === '2,2' && await conNombre(e2, 'Obra Ñ 2') === '2,2' && await conNombre(e2, 'Topografia') === '0,0'
    && cuantos(await objetos('AECC_POINT_STYLE', { cogo: true }), '01' + '00000011' + '10' + bd(0.0025) + '00000000' + '00000001') === 2,
  'COGO: el estilo de punto y el de etiqueta llevan el nombre elegido (en el estilo y en su colección) y «Standard» sigue igual');
  const aviso = (nombre) => prepararDwg(capas, { cogo: true, estiloCogo: { nombre } }).avisos.find((q) => /^El estilo de los puntos/.test(q)) || '';
  ok(!aviso('Obra Ñ 2') && /«Topografia»/.test(aviso(' STANDARD ')) && /«a_b»/.test(aviso('a/b')) && /«Topografia»/.test(aviso('')), 'COGO: un nombre de estilo que no vale se cambia y se avisa');
  const roto = await escribirDwg(wasm, n.datos.slice(0, -5)).then(() => '', (e) => e.message);
  ok(roto === 'Escritor de DWG: Dibujo incompleto', `Un dibujo cortado da error, no un DWG a medias: ${roto}`);
}

console.log('Grupos de puntos de Civil 3D (V0.11.0)');
{
  const { prepararDwg, escribirDwg } = await imp('escritores/dwg.js'), { leerDwg } = await imp('lectores/dwg.js'), { gruposDePuntos } = await imp('escritores/grupos.js');
  const { conComodines, cumpleAlguno, gruposDeTexto, patronSencillo, textoDeGrupos } = await imp('nucleo/grupos.js');
  const V = path.join(AQUI, '..', 'fuente', 'vendor'), wasm = fs.readFileSync(path.join(V, 'escritor-dwg', 'escritor-dwg.wasm'));
  const { default: crear } = await import(pathToFileURL(path.join(V, 'libredwg-web', 'libredwg-web.js')).href);
  const rec = { wasm: fs.readFileSync(path.join(V, 'libredwg-web', 'libredwg-web.wasm')), crear }, local = { fam: 'local' };
  const capa = (codigos, x0 = 440000) => ({ nombre: 'p', color: '#ff8800', visible: true, lineas: [], poligonos: [], textos: [], tin: null,
    puntos: { xyz: Float64Array.from(codigos.flatMap((_, i) => [x0 + i, 4470000 + i % 3, 600])), attr: codigos.map((codigo, i) => ({ punto: String(i + 1), codigo })) } });
  const abrir = async (datos) => leerDwg(await escribirDwg(wasm, datos), 'g.dwg', rec);
  const guardar = async (capas, op) => { const p = prepararDwg(capas, { insunits: 6, cogo: true, ...op }); return { ...p, a: await abrir(p.datos) }; };
  const otraVez = (as, op) => { const p = prepararCapas([].concat(as), () => true, local, null, { sinDibujos: true }); return guardar(p.capas, { grupoCodigo: true, grupos: p.grupos, ...op }); };
  const ver = (a) => (a.meta.grupos || []).map((g) => `${g.nombre}:${[...g.numeros].sort((x, y) => x - y).join('.')}${g.patrones ? '=' + g.patrones.join('|') : ''}`).sort().join(' ');

  ok(cumpleAlguno(['CP*'], 'cpa 1') && !cumpleAlguno(['CP*'], 'ACP') && cumpleAlguno(['T?AGUA'], 'T.AGUA') && !cumpleAlguno(['A-1'], 'A-12') && cumpleAlguno(['a(b)+$'], 'A(B)+$') && conComodines("a#b,c'd") === 'a?b?c?d' && patronSencillo('CP*') && !patronSencillo('C#'), 'Patrones de descripción: * y ?, sin distinguir mayúsculas; los signos especiales de Civil 3D pasan a ?');
  const g = await guardar([capa(['BOR', 'bor', 'ÑANDÚ', 'T.AGUA', '', ' BOR ', 'UNO', 'BOR'])], { grupoCodigo: true });
  ok(ver(g.a) === 'BOR:1.2.6.8=BOR T.AGUA:4=T?AGUA UNO:7=UNO ÑANDÚ:3=ÑANDÚ' && g.avisos.some((t) => t === '4 grupos de puntos de Civil 3D.'), `Un grupo por código, también los de un solo punto; el punto sin código no va a ninguno: ${ver(g.a)}`);
  ok(!(await guardar([capa(['A'])], {})).a.meta.grupos && !(await guardar([capa(['', ''])], { grupoCodigo: true })).a.meta.grupos, 'Sin la opción o sin códigos no se crea ninguno');
  const choque = await guardar([capa(['T.A', 'T-A', 'T.A', 'A*', 'AB'])], { grupoCodigo: true });
  ok(ver(choque.a) === 'A*:4 AB:5=AB T-A:2=T-A T.A:1.3', `Si el patrón cogiera también otro código, el grupo va por números: ${ver(choque.a)}`);
  const raros = await guardar([capa(['_All Points', '_Todos los puntos', 'x'.repeat(300)])], { grupoCodigo: true });
  ok(raros.a.meta.grupos.map((q) => q.nombre.length).sort().join() === '20,255,26' && raros.avisos.some((t) => /^Con otro nombre/.test(t)), 'Un código que se llama como el grupo de todos los puntos o demasiado largo cambia de nombre, y se avisa');
  // volver a exportar: los mismos grupos, sin repetir
  const v = await otraVez(g.a);
  ok(ver(v.a) === ver(g.a), 'Al abrir y volver a exportar salen los mismos grupos, una vez cada uno');
  // los de un dibujo real: por números, y con los puntos en dos grupos
  const real = await leerDwg(M('civil3d_prueba.dwg'), 'civil3d_prueba.dwg', rec), rv = await otraVez(real);
  ok(ver(rv.a) === ver(real) && ver(real).startsWith('TERRENO_PRUEBA_puntos:1.2.3.') && !(await otraVez(real, { grupos: null })).a.meta.grupos, 'El grupo de un DWG de Civil 3D se conserva con sus 25 puntos; si no se quiere, no');
  const previos = (o) => new Map(Object.entries(o).map(([nombre, patrones]) => [nombre.toLowerCase(), { nombre, patrones }]));
  const P = (numero, descripcion, ...grupos) => ({ numero, descripcion, grupos }), corto = (r) => r.lista.map((q) => `${q.nombre}=${(q.patrones || q.numeros).join('|')}`).join(' ');
  const varios = gruposDePuntos([P(1, 'CPA', 'Superficie', 'CPA'), P(2, 'CPB', 'Superficie'), P(3, 'CPA'), P(4, 'H')], { porCodigo: true, previos: previos({ Superficie: ['CP*'], CPA: null }) });
  ok(corto(varios) === 'Superficie=CP* CPA=1 CPA (código)=CPA CPB=CPB H=H', `Los del dibujo conservan su regla o sus números; si uno se llama como un código y no tiene sus puntos, salen los dos: ${corto(varios)}`);
  const dos = await otraVez([g.a, (await guardar([capa(['BOR', 'Z'], 440500)], { grupoCodigo: true })).a]);
  ok(/^BOR:1\.2\.6\.8\.9=BOR /.test(ver(dos.a)) && dos.a.meta.grupos.length === 5, `Dos archivos con el mismo grupo lo juntan, con los números definitivos: ${ver(dos.a)}`);
  const coma = await otraVez((await (async () => { const p = prepararDwg([capa(['A, B', 'A', 'B'])], { insunits: 6, cogo: true, grupoCodigo: true }); return abrir(p.datos); })()));
  ok(coma.a.meta.grupos.map((q) => q.nombre).sort().join('/') === 'A/A, B/B', 'Un nombre de grupo con comas no se parte');
  // listas de números muy salteadas
  const salto = (n, cod) => gruposDePuntos(Array.from({ length: n }, (_, i) => P(2 * i + 1, cod(i), 'G')), { previos: previos({ G: null }) }), s1 = salto(255, () => ''), s2 = salto(256, () => ''), s3 = salto(256, () => 'EJE');
  ok(s1.lista[0].numeros.length === 255 && !s2.lista.length && /sin crear.*«G»/.test(s2.avisos.join()) && corto(s3) === 'G=EJE', 'Con más de 255 tramos de números, el grupo va por sus códigos si se puede; si no, no se crea y se avisa');
  const pares = capa(Array.from({ length: 765 }, () => 'X')); pares.puntos.attr.forEach((t, i) => { if (i % 3) Object.assign(t, { origen: 'Civil 3D', grupo: 'G' }); });
  const limite = await guardar([pares], { grupos: previos({ G: null }) });
  ok(limite.a.meta.grupos[0].numeros.length === 510, 'Con 255 tramos, el DWG lleva todos los puntos del grupo');
  // arreglos del repaso
  const ampliado = gruposDePuntos([P(1, 'BOR', 'BOR'), P(2, 'BOR')], { porCodigo: true, previos: previos({ BOR: ['BOR'], Arquetas: ['ARQ*'] }) });
  ok(corto(ampliado) === 'BOR=BOR Arquetas=ARQ*' && !ampliado.avisos.some((t) => /otro nombre/.test(t)), 'Un punto nuevo con el código de un grupo del dibujo no lo repite; un grupo vacío con regla se conserva');
  const salteado = gruposDePuntos(Array.from({ length: 1200 }, (_, i) => (i % 2 ? P(i, 'T.AGUA', 'T.AGUA') : P(i + 5000, 'X'))), { porCodigo: true, previos: previos({ 'T.AGUA': null }) });
  ok(corto(salteado) === 'T.AGUA=T?AGUA X=X' && salteado.avisos.length === 1, 'Un grupo del dibujo que no cabe por números sale por su código, sin avisar de que falta');
  const t0 = performance.now(), grande = Array.from({ length: 200000 }, (_, i) => P(i + 1, 'A', 'A'));
  ok(corto(gruposDePuntos(grande, { porCodigo: true, previos: previos({ A: null }) })).length > 1e6 && performance.now() - t0 < 5000 && /501 códigos distintos/.test(gruposDePuntos(Array.from({ length: 501 }, (_, i) => P(i + 1, 'K' + i)), { porCodigo: true }).avisos.join()), 'Con 200.000 puntos no se para, y con más de 500 códigos no se crean grupos por código');
  const enTexto = (...l) => gruposDeTexto(textoDeGrupos(l)).join('|');
  ok(enTexto('A, B', 'A', 'B') === 'A, B|A|B' && enTexto('«x»', 'y') === '«x»|y' && textoDeGrupos(['A', 'B']) === 'A, B' && !gruposDeTexto(undefined).length, 'Los grupos de un punto se escriben en un texto y se vuelven a separar igual, también con comas');
  const cotas = await guardar([{ ...capa(['A', 'A', 'B', 'C', 'C']), puntos: { xyz: Float64Array.from([0, 10, NaN, 5, 0, 5, 0, 0, NaN, 0, 0, 0, 3, 3, 1]), attr: ['A', 'A', 'B', 'C', 'C'].map((codigo, i) => ({ punto: String(i + 1), codigo })) } }], { grupoCodigo: true });
  ok(ver(cotas.a) === 'A:1.2=A B:3=B C:4.5=C', `Se leen los grupos con puntos sin cota o en el 0,0: ${ver(cotas.a)}`);
  const { fusionarPuntos: fusionar } = await imp('escritores/comun.js'), con = (grupo) => ({ ...capa(['A']), puntos: { xyz: Float64Array.of(1, 2, 3), attr: [{ punto: '1', codigo: 'A', grupo, origen: 'Civil 3D' }] } });
  ok(fusionar([con('Bases'), con('Replanteo, Bases')]).capas[0].puntos.attr[0].grupo === 'Bases, Replanteo', 'Al unir duplicados, el punto queda en los grupos de todos');
  // arreglos del segundo repaso
  ok(enTexto('A', 'A, B', 'C') === 'A|A, B|C' && enTexto('Norte, Sur', 'B, C') === 'Norte, Sur|B, C', 'Un grupo con comas también se separa bien si no es el primero');
  const duda = await guardar([capa(['ARB?', 'ARBX', 'T?'])], { grupoCodigo: true });
  ok(ver(duda.a) === 'ARB?:1 ARBX:2=ARBX T?:3=T?', `Un código con «?» no coge los puntos de otros: ${ver(duda.a)}`);
  const pG = prepararCapas([g.a], () => true, local, null), sinCogo = prepararDwg(pG.capas, { insunits: 6, grupoCodigo: true, grupos: pG.grupos });
  ok(pG.grupos.size === 4 && !sinCogo.avisos.some((t) => /grupo/.test(t)) && !(await abrir(sinCogo.datos)).meta.grupos, 'Sin puntos COGO no se escriben grupos ni se dice que los hay');
  const mdt = { ...capa(['A']), puntos: { xyz: Float64Array.of(1, 2, 3), attr: [{ punto: '9', codigo: 'A', origen: 'MDT' }] } };
  const unido = await guardar(fusionar([mdt, con('Bases')]).capas, { grupos: previos({ Bases: null }) });
  ok(ver(unido.a) === 'Bases:9', `Un punto de Civil 3D unido a otro que no lo es conserva su grupo: ${ver(unido.a)}`);
  const ajeno = await guardar([con('Bases'), { ...capa(['B']), puntos: { xyz: Float64Array.of(9, 9, 9), attr: [{ punto: '20', codigo: 'B', grupo: 'Bases' }] } }], { grupos: previos({ Bases: null }) });
  ok(ver(ajeno.a) === `Bases:${con('Bases').puntos.attr[0].punto}`, `El atributo «grupo» de un punto que no es de Civil 3D no lo mete en un grupo: ${ver(ajeno.a)}`);
  const vacia = await guardar([capa(['A'])], { grupoCodigo: true, grupos: previos({ Arquetas: null, A: null }) });
  ok(ver(vacia.a) === 'A:1=A' && vacia.avisos.some((t) => /no se exporta ninguno.*«Arquetas»\.$/.test(t)), 'Se avisa del grupo que no se puede conservar por no tener puntos ni regla');
  const { DatosCivil } = await imp('lectores/civil.js'), { patronesDeConsulta } = await imp('lectores/cogo.js');
  {
    // la consulta de un grupo, y la misma como si fuera por el nombre del punto (0x10 en vez de 0x50)
    const M = await crear({ wasmBinary: rec.wasm, print() {}, printErr() {} }); M.FS.writeFile('a.dwg', new Uint8Array(await escribirDwg(wasm, prepararDwg([capa(['BOR'])], { insunits: 6, cogo: true, grupoCodigo: true }).datos)));
    const d = M.dwg_read_file('a.dwg').data, cl = Array.from({ length: M.dwg_get_num_classes(d) }, (_, i) => M.dwg_get_class(d, i)?.dxfname), qs = [];
    for (let i = 0; i < M.dwg_get_num_objects(d); i++) { const o = M.dwg_get_object(d, i); if (o && cl[M.dwg_object_get_type(o) - 500] === 'AECC_QUERY_STATEMENT') { const q = M.dwg_object_get_unknown_bits(o); qs.push([Uint8Array.from(q.data), q.numbits]); } }
    const q = qs.find((x) => patronesDeConsulta(...x, { utf16: true })), nombre = q[0].slice(), pos = 18 + 34 + 9 + 10 + 7 + 3 + 1; nombre[pos >> 3] ^= 0x80 >> (pos & 7);
    ok(patronesDeConsulta(...q, { utf16: true }).join() === 'BOR' && patronesDeConsulta(nombre, q[1], { utf16: true }) === null && patronesDeConsulta(...q, { utf16: false }) === null && new DatosCivil('AC1018').op.utf16 === false, 'Una regla por el nombre del punto no se toma por una de la descripción');
  }
  const t1 = performance.now();
  ok(!cumpleAlguno(['*?'.repeat(200) + 'z'], 'a'.repeat(3000)) && performance.now() - t1 < 1000 && cumpleAlguno(['*B*?C*'], 'abxbyc') && !cumpleAlguno(['A?'], 'a') && cumpleAlguno(['*'], ''), 'Un patrón con muchos comodines no bloquea la lectura');
  // muchos grupos seguidos: cada uno con su nombre. Y un grupo vacío
  const n60 = await guardar([capa(Array.from({ length: 300 }, (_, i) => 'C' + i % 60))], { grupoCodigo: true });
  ok(n60.a.meta.grupos.length === 60 && n60.a.meta.grupos.every((q) => q.patrones?.join() === q.nombre && q.numeros.length === 5), '60 grupos: cada uno con su nombre, su regla y sus puntos');
  const vacio = (await abrir(Uint8Array.from([...g.datos, 9, 0, 0, 0, 0, 1, 0, 0, 0, 86, 2, 1, 0, 0, 0, 99, 0, 0, 0])));
  ok(vacio.meta.grupos.some((q) => q.nombre === 'V' && !q.numeros.length) && !vacio.avisos.some((t) => /sin leer/.test(t)), 'Un grupo vacío se lee como vacío');
}

console.log('Dibujo');
{
  const D = await imp('nucleo/dibujo.js'), cerca = (a, b, t = 1e-9) => Math.abs(a - b) <= t;
  ok(D.leerNumero(' 12,5 ') === 12.5 && D.leerNumero('-.5') === -0.5 && Number.isNaN(D.leerNumero('')) && D.leerNumero('1.234,5') === null && D.leerNumero('12a') === null && D.leerNumero('1e5') === null, 'Números escritos: coma o punto; lo dudoso se rechaza');
  const d = D.crearDibujo({ fam: 'etrs', zona: 30 });
  ok(D.siguienteNumero(d, 300) === '301' && D.siguienteNumero(null, 0) === '1', 'Numeración: sigue a la de los archivos abiertos');
  const añadir = (e) => D.poner(d, [...d.elementos, e]);
  añadir({ t: 'p', n: '09', x: 1, y: 2, z: NaN, c: 'A' });
  ok(D.siguienteNumero(d, 300) === '10', 'Numeración: 09 → 10');
  añadir({ t: 'p', n: '8', x: 1, y: 2, z: 3, c: '' }); añadir({ t: 'p', n: 'BASE', x: 5, y: 2, z: 3, c: '' });
  ok(D.siguienteNumero(d) === '9' && D.siguienteNumero({ elementos: ['7', '9', '8'].map((n) => ({ t: 'p', n })) }) === '10', 'Numeración: sigue al último con cifras y se salta los usados');
  añadir({ t: 'l', xyz: [0, 0, 1, 5, 0, 2, 5, 5, NaN], cerrada: true, c: 'A' });
  const a = D.archivoDeDibujo(d);
  ok(a.capas.map((c) => c.nombre).join() === 'A,Dibujo' && a.capas[0].lineas[0].cerrada && a.capas[0].puntos.attr[0].codigo === 'A' && a.meta.indice[1].punto.join() === '1,2' && a.meta.indice[0].linea.join() === '3', 'Una capa por código, con el elemento de cada punto y línea');
  const todos = d.elementos, v0 = d.version;
  D.poner(d, []);
  ok(!d.sucio && d.version > v0 && D.archivoDeDibujo(d).capas.length === 0, 'Un dibujo vacío no tiene nada que guardar');
  D.poner(d, todos);
  const v = D.leerDibujo(JSON.parse(JSON.stringify(D.datosDeDibujo(d))));
  ok(JSON.stringify(v.elementos) === JSON.stringify(d.elementos) && Number.isNaN(v.elementos[0].z) && v.sucio, 'La copia guardada se lee igual');
  ok(D.leerDibujo({ v: 1, crs: { fam: 'local' }, elementos: [{ t: 'p', x: null, y: 1 }, { t: 'l', xyz: [1, 2] }] }) === null && D.leerDibujo(null) === null, 'Una copia estropeada se descarta');
  // perpendicular: línea en L con un tramo vertical en medio, en coordenadas UTM
  const X = 440000, Y = 4470000, L = [X, Y, 100, X + 10, Y, 110, X + 10, Y, 120, X + 10, Y + 10, 130];
  const p = D.pieEnLinea(L, false, X + 4, Y + 3);
  ok(cerca(p.x, X + 4) && cerca(p.y, Y) && cerca(p.z, 104, 1e-6) && cerca(D.alturaSobre(p, X + 4, Y + 3), 3), 'Pie en la línea, con su cota y su lado');
  const [ex, ey] = D.extremoPerpendicular(p, -2.5);
  ok(cerca(ex, X + 4) && cerca(ey, Y - 2.5), 'Extremo de la perpendicular, a la derecha con longitud negativa');
  ok(D.pieEnLinea(L, false, X + 10, Y, 0).tramo === 0 && D.pieEnLinea(L, false, X + 10, Y, 2).tramo === 2, 'En un vértice manda el tramo elegido');
  let mal = 0; // con coordenadas pequeñas el vértice calculado desde cada tramo no sale idéntico
  for (let i = 1; i < 3000; i++) { const q = (k) => (Math.sin(i * k) + 1) * 50, l = [q(1.1), q(2.3), 0, q(3.7), q(4.9), 0, q(5.3), q(6.1), 0]; if (D.pieEnLinea(l, false, l[3], l[4], 0).tramo !== 0 || D.pieEnLinea(l, false, l[3], l[4], 1).tramo !== 1) mal++; }
  ok(mal === 0, 'Y también con coordenadas pequeñas');
  ok(D.longitudPlanta(L, false) === 20 && cerca(D.pieADistancia(L, false, 13).y, Y + 3) && cerca(D.pieADistancia(L, false, 13, true).x, X + 7) && D.pieADistancia(L, false, 20.0005).y === Y + 10 && !D.pieADistancia(L, false, 21) && !D.pieADistancia(L, false, -1), 'Arranque a una distancia de cualquiera de los extremos');
  ok(D.pieEnLinea([0, 0, 1, 0, 0, 9], false, 1, 1) === null, 'Una línea vertical no tiene perpendicular en planta');
  ok(D.mayorNumero([a, { capas: [{ puntos: { attr: [{ punto: '41' }, { nombre: 'N900' }, null] } }] }]) === 41, 'Mayor número entre los archivos abiertos');
}

console.log('Modificar');
{
  const M = await imp('nucleo/modificar.js');
  const L = (cerrada, ...v) => ({ t: 'l', xyz: v.flat(), cerrada, c: 'A' }), s = (l) => Array.from(l.xyz).join();
  const l = L(false, [0, 0, 1], [10, 0, 2], [10, 10, 3], [0, 10, 4]), c = { ...l, cerrada: true }, copia = s(l);
  ok(s(M.ponerVertice(l, 1, [11, 1, 9])) === '0,0,1,11,1,9,10,10,3,0,10,4' && s(M.insertarVertice(c, 4, [0, 5, 2.5])).endsWith('0,10,4,0,5,2.5') && s(M.quitarVertice(l, 0)) === '10,0,2,10,10,3,0,10,4', 'Vértices: mover, poner (también en el tramo que cierra) y quitar');
  ok(M.quitarVertice(L(false, [0, 0, 0], [1, 0, 0]), 0) === null && M.quitarVertice(L(true, [0, 0, 0], [1, 0, 0], [1, 1, 0]), 0) === null, 'Una línea conserva 2 vértices; una cerrada, 3');
  const p = M.partir(l, 2), pc = M.partir(c, 1);
  ok(p.length === 2 && s(p[0]) === '0,0,1,10,0,2,10,10,3' && s(p[1]) === '10,10,3,0,10,4' && p[1].c === 'A' && !M.partir(l, 0) && !M.partir(l, 3), 'Partir por un vértice: dos líneas; por un extremo, no');
  ok(pc.length === 1 && !pc[0].cerrada && s(pc[0]) === '10,0,2,10,10,3,0,10,4,0,0,1,10,0,2', 'Partir una cerrada: una abierta que empieza y acaba ahí');
  const a = L(false, [0, 0, 1], [5, 0, 1]), b1 = [5, 0, 1], b2 = [9, 0, 7];
  ok(['5,0,1,9,0,7', '9,0,7,5,0,1'].every((_, i) => s(M.unir(a, i ? L(false, b2, b1) : L(false, b1, b2))) === '0,0,1,5,0,1,9,0,7'), 'Unir por el final, venga la otra en el sentido que venga: un solo vértice y el sentido de la primera');
  ok([[[0, 0, 1], [-4, 0, 3]], [[-4, 0, 3], [0, 0, 1]]].every((q) => s(M.unir(a, L(false, ...q))) === '-4,0,3,0,0,1,5,0,1'), 'Unir por el principio');
  const u2 = (p, q) => ({ linea: M.unir(p, q), ...M.extremosDeUnion(p, q) }), h = u2(a, L(false, [8, 4, 0], [20, 0, 0])), dz = u2(a, L(false, [5, 0, 2], [9, 0, 7])), nan = u2(L(false, [0, 0, 1], [5, 0, NaN]), L(false, [5, 0, 2], [9, 0, 7]));
  ok(h.hueco === 5 && !h.juntos && !dz.juntos && nan.juntos && h.linea.xyz.length === 12 && dz.linea.xyz.length === 12 && nan.linea.xyz.length === 9 && nan.linea.xyz[5] === 2, 'Unir con hueco pone un tramo; con cotas distintas quedan los dos vértices; sin cota toma la conocida');
  ok(M.cambiarCierre(c).cerrada === false && M.cambiarCierre(L(false, [0, 0, 0], [5, 0, 0], [5, 5, 0], [0, 0, NaN])).xyz.length === 9 && M.cambiarCierre(a) === null, 'Cerrar no repite el vértice si ya acababa donde empieza; con 2 vértices no se puede');
  ok(s(l) === copia, 'Ninguna operación cambia la línea que recibe');
  const at = { nombre: '7', bloque: 'ARBOL', cota: 5, COTA: '5.000' }, n = M.conDatos(at, { n: '8', c: 'PINO', z: 6 }, 5);
  ok(n.nombre === '8' && n.punto === undefined && n.codigo === 'PINO' && n.bloque === 'ARBOL' && n.cota === 6 && n.COTA === '6.000' && M.conDatos(at, { n: '7', c: 'ARBOL', z: 5 }, 5) === at, 'Número, código y cota cambian en el campo que los tenía; lo que no cambia se queda igual');
  // un archivo con un punto COGO, su aspa y sus textos
  const k = { clase: 'AECC_COGO_POINT', handle: 'A1' }, capa = (nombre, puntos, lineas, textos) => ({ nombre, puntos, lineas, textos, poligonos: [], tin: null });
  const f = { capas: [
    capa('P', { xyz: Float64Array.from([1, 1, 5, 2, 2, 6, 3, 3, 7]), attr: [null, { punto: '12', codigo: 'EJE', origen: 'Civil 3D', handle: 'A1' }, null] }, [], []),
    capa('D', { xyz: new Float64Array(0), attr: null }, [{ xyz: Float64Array.from([1.8, 2, 6, 2.2, 2, 6]), cerrada: false, attr: k }, { xyz: Float64Array.from([0, 0, 0, 1, 1, 1]), cerrada: false, attr: null }, { xyz: Float64Array.from([2, 1.8, 6, 2, 2.2, 6]), cerrada: false, attr: k }], ['12', '6.00', 'EJE'].map((texto) => ({ x: 2, y: 2, z: 6, texto, attr: k }))),
  ] };
  const foto = () => JSON.stringify(f.capas.map((q) => [Array.from(q.puntos.xyz), q.puntos.attr, q.lineas.map((x) => Array.from(x.xyz)), q.textos])), antes = foto();
  const attr = f.capas[0].puntos.attr[1], v0 = { n: '12', c: 'EJE', x: 2, y: 2, z: 6 }, v1 = { n: '13', c: 'EJE', x: 4, y: 2, z: 6.5 };
  const ch = [{ ci: 0, lista: 'puntos', i: 1, quita: [{ xyz: [2, 2, 6], attr }], pone: [{ xyz: [4, 2, 6.5], attr: M.conDatos(attr, v1, 6) }] }, ...M.cambiosDelDibujo(f, attr, v0, v1)];
  const r = M.aplicarCambios(f, ch);
  ok(r.mover.get(0).join() === '1' && [...r.rehacer].join() === '1' && Array.from(f.capas[1].lineas[0].xyz).map((v) => +v.toFixed(3)).join() === '3.8,2,6.5,4.2,2,6.5' && f.capas[1].lineas[1].xyz[3] === 1 && f.capas[1].textos.map((t) => t.texto).join() === '13,6.50,EJE' && f.capas[1].textos[0].x === 4, 'El aspa y los textos de un punto COGO van con él');
  ok(M.puntoDeDibujo(f, { attr: k }).i === 1 && M.puntoDeDibujo(f, { attr: null }) === null, 'El aspa sabe de qué punto es');
  M.aplicarCambios(f, ch, true);
  ok(foto() === antes, 'Deshacer lo deja igual que estaba');
  const bo = [{ ci: 0, lista: 'puntos', i: 1, quita: [{ xyz: [2, 2, 6], attr }], pone: [] }, ...M.cambiosDelDibujo(f, attr, v0, null)].sort((p, q) => q.i - p.i);
  M.aplicarCambios(f, bo);
  ok(f.capas[0].puntos.xyz.join() === '1,1,5,3,3,7' && f.capas[0].puntos.attr.length === 2 && f.capas[1].lineas.length === 1 && !f.capas[1].textos.length, 'Borrar un punto COGO quita también su dibujo');
  M.aplicarCambios(f, bo, true);
  ok(foto() === antes, 'Y deshacerlo lo devuelve todo a su sitio');
}

{
  // bloques: lo de dentro de cada inserción va con su punto (aquí, con otro bloque anidado, un atributo y una cara 3D)
  const M = await imp('nucleo/modificar.js'), { leerDxf } = await imp('lectores/dxf.js');
  const par = (...l) => l.map(([c, v]) => `${c}\n${v}`).join('\n');
  const lin = (x) => par([0, 'LINE'], [8, '0'], [10, -1], [20, x], [30, 0], [11, 1], [21, x], [31, 0]);
  const cara = par([0, '3DFACE'], [8, '0'], ...[[0, 0], [1, 0], [1, 1], [1, 1]].flatMap(([x, y], k) => [[10 + k, x], [20 + k, y], [30 + k, 0]]));
  const ins = (n, x, z, m) => par([0, 'INSERT'], [8, 'A'], [2, n], [10, x], [20, 0], [30, z], ...m);
  const dxf = [par([0, 'SECTION'], [2, 'BLOCKS']), par([0, 'BLOCK'], [8, '0'], [2, 'B'], [70, 0], [10, 0], [20, 0], [30, 0]), lin(0), par([0, 'ENDBLK']),
    par([0, 'BLOCK'], [8, '0'], [2, 'P'], [70, 0], [10, 0], [20, 0], [30, 0]), lin(1), lin(2), cara, ins('B', 5, 0, []), par([0, 'ENDBLK'], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES']),
    ...[10, 20].map((x) => ins('P', x, 7, [[66, 1], [0, 'ATTRIB'], [8, 'A'], [10, x], [20, 0], [30, 7], [40, 1], [1, 'N' + x], [2, 'NUMERO'], [0, 'SEQEND']])), par([0, 'ENDSEC'], [0, 'EOF'])].join('\n') + '\n';
  const leido = await leerDxf(new TextEncoder().encode(dxf), 'b.dxf'), a = structuredClone(leido); // como llega del trabajador
  const ca = a.capas.findIndex((c) => c.nombre === 'A'), c = a.capas[ca], foto = () => JSON.stringify(a.capas.map((q) => [Array.from(q.puntos.xyz), q.puntos.attr, q.lineas.map((x) => Array.from(x.xyz)), q.textos.map((t) => [t.x, t.z, t.texto]), q.tin && [Array.from(q.tin.xyz), Array.from(q.tin.tri), q.tin.bloques]])), antes = foto();
  const i = c.puntos.attr.findIndex((x) => x.NUMERO === 'N20'), at = c.puntos.attr[i], v0 = { n: 'N20', c: 'P', x: 20, y: 0, z: 7 };
  const ch = M.cambiosDelDibujo(a, at, v0, { ...v0, n: 'N21', x: 120, z: 8 });
  M.aplicarCambios(a, ch);
  const todas = a.capas.flatMap((q) => q.lineas), xs = todas.map((l) => l.xyz[0]);
  ok(todas.length === 6 && xs.filter((x) => x > 100).length === 3 && xs.filter((x) => x < 20).length === 3 && todas.find((l) => l.xyz[0] > 100).xyz[2] === 8 && c.textos.map((t) => t.texto).sort().join() === 'N10,N21' && a.capas.some((q) => q.puntos.xyz.includes(125)), `Un bloque se mueve entero, con su atributo y lo anidado, y los demás no (${ch.length} cambios)`);
  const tin = () => a.capas.find((q) => q.tin)?.tin;
  ok(Array.from(tin().xyz).join() === '10,0,7,11,0,7,11,1,7,120,0,8,121,0,8,121,1,8' && M.verticesDelDibujo(a, at).join().includes('121,1'), 'Sus caras 3D van con él, y las del otro bloque se quedan');
  M.aplicarCambios(a, ch, true);
  const i1 = c.puntos.attr.findIndex((x) => x.NUMERO === 'N10'), quita = M.cambiosDelDibujo(a, c.puntos.attr[i1], { n: 'N10', c: 'P', x: 10, y: 0, z: 7 }, null);
  M.aplicarCambios(a, quita);
  ok(tin().tri.join() === '0,1,2' && Array.from(tin().xyz).join() === '20,0,7,21,0,7,21,1,7' && JSON.stringify(tin().bloques) === '[{"bloque":2,"v":[0,3],"t":[0,1]}]', 'Al borrar un bloque se quitan sus caras');
  const resto = M.cambiosDelDibujo(a, at, v0, null).filter((q) => q.lista === 'tin'); M.aplicarCambios(a, resto); const sinCaras = !tin(); M.aplicarCambios(a, resto, true);
  M.aplicarCambios(a, quita, true);
  // el cambio apunta solo su trozo, y lo de detrás se corre bien en los dos sentidos
  const g = { capas: [{ lineas: [], poligonos: [], textos: [], puntos: { xyz: new Float64Array(0), attr: null }, tin: { xyz: Float64Array.from({ length: 27 }, (_, i) => i), tri: Uint32Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8), bloques: [{ bloque: 4, v: [3, 6], t: [1, 2] }] } }] }, g0 = JSON.stringify(g);
  const tr = [{ ci: 0, lista: 'tin', i: 3, quita: [{ bloque: 4, v: [3, 6], t: [1, 2], xyz: g.capas[0].tin.xyz.slice(9, 18), tri: Uint32Array.of(0, 1, 2) }], pone: [] }];
  M.aplicarCambios(g, tr); const queda = Array.from(g.capas[0].tin.tri).join() + '/' + Array.from(g.capas[0].tin.xyz).join(); M.aplicarCambios(g, tr, true);
  ok(quita.concat(ch).filter((q) => q.lista === 'tin').every((q) => q.quita[0].xyz.length === 9) && queda === '0,1,2,3,4,5/0,1,2,3,4,5,6,7,8,18,19,20,21,22,23,24,25,26' && JSON.stringify(g) === g0, 'De una superficie se apunta solo el trozo del bloque, y se quita y se repone en su sitio');
  ok(sinCaras, 'Sin ninguna cara, la capa deja de tener superficie');
  ok(foto() === antes && !/bloque del|Symbol/.test(antes) && M.puntoDeDibujo(a, a.capas.flatMap((q) => q.lineas)[5]).i === i, 'Se deshace igual, y cada línea sabe de qué bloque es');
}

{
  // lo que no llega al archivo exportado: con ello sin guardar, no se da por guardado
  const { datosPerdidos } = await imp('escritores/comun.js'), M = await imp('nucleo/modificar.js');
  const capa = (nombre, attr, o) => ({ nombre, puntos: { xyz: new Float64Array(attr.length * 3), attr }, lineas: [], poligonos: [], textos: [], tin: null, ...o });
  const cs = [capa('ARQ', [{ punto: '7', codigo: 'ARQ' }])], n = (c, o, t) => datosPerdidos(c, o, t).length;
  ok(n(cs, { fmt: 'dxf' }) === 1 && n(cs, { fmt: 'dwg' }) === 1 && [{ fmt: 'dxf', numeros: true }, { fmt: 'dxf', bloques: true }, { fmt: 'dwg', cogo: true }, { fmt: 'landxml' }, { fmt: 'shp' }, { fmt: 'kmz' }, { fmt: 'geojson' }].every((o) => !n(cs, o)) && !n([capa('A', [null, { codigo: 'A' }])], { fmt: 'dxf' }), 'Exportar: los números de los puntos se pierden en DXF y DWG sin texto, bloque ni COGO');
  const suelto = [capa('0', [{ codigo: 'ARQ' }], { lineas: [{ xyz: [], attr: { codigo: 'EJE' } }] })];
  ok(n(suelto, { fmt: 'dxf' }) === 2 && n(suelto, { fmt: 'dxf', capaCodigo: true }) === 1 && n(suelto, { fmt: 'dxf', bloques: true }) === 1 && !n(suelto, { fmt: 'shp' }), 'Y los códigos, si no son los de su capa');
  const varios = [capa('A', [], { textos: [{ texto: 'x' }], tin: { xyz: [], tri: [] }, lineas: [{ xyz: [], arco: { r: 1 } }] })];
  ok(n(varios, { fmt: 'landxml' }) === 2 && n(varios, { fmt: 'kmz' }) === 2 && !n(varios, { fmt: 'dxf' }) && n(varios, { fmt: 'dxf' }, true) === 1 && !n([capa('A', [], { textos: [{ texto: '7', attr: { clase: 'AECC_COGO_POINT' } }] })], { fmt: 'landxml' }), 'Textos en LandXML, superficies en KMZ y arcos fuera de DXF y DWG');
  // cambiar solo el código de una línea no obliga a redibujar su capa
  const xyz = Float64Array.of(0, 0, 0, 1, 1, 1), f = { capas: [capa('A', [], { lineas: [{ xyz, cerrada: false, attr: null }] })] }, l = f.capas[0].lineas[0];
  const ch = (x) => M.aplicarCambios(f, [{ ci: 0, lista: 'lineas', i: 0, quita: [l], pone: [x] }]).rehacer.size;
  ok(ch({ ...l, attr: { codigo: 'Q' } }) === 0 && f.capas[0].lineas[0].attr.codigo === 'Q' && ch({ ...l, xyz: Float64Array.from(xyz) }) === 1 && ch({ ...l, cerrada: true }) === 1, 'Cambiar solo los datos de una línea no redibuja su capa');
}

console.log(fallos ? `\n${fallos} comprobación(es) fallida(s).` : '\nTodo correcto.');
process.exit(fallos ? 1 : 0);
