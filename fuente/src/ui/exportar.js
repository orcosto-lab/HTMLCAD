// Cuadro de exportación: formato, capas, sistema de destino y opciones de cada formato.
import { conectarCrs, dialogo, esc, guardarPref, leerPref, selectorCrs } from './comun.js';

export const FORMATOS = {
  csv: { nombre: 'Puntos en texto (CSV/TXT)', ext: 'csv', mime: 'text/csv' },
  dxf: { nombre: 'DXF R12 (AutoCAD, Civil 3D…)', ext: 'dxf', mime: 'application/dxf' },
  kmz: { nombre: 'KMZ (Google Earth)', ext: 'kmz', mime: 'application/vnd.google-earth.kmz', geo: true },
  kml: { nombre: 'KML (Google Earth)', ext: 'kml', mime: 'application/vnd.google-earth.kml+xml', geo: true },
  geojson: { nombre: 'GeoJSON', ext: 'geojson', mime: 'application/geo+json', geo: true },
  landxml: { nombre: 'LandXML (puntos, superficies y polilíneas 3D)', ext: 'xml', mime: 'application/xml' },
  shp: { nombre: 'Shapefile (ZIP con .shp, .dbf, .prj…)', ext: 'zip', mime: 'application/zip' },
  svg: { nombre: 'SVG de la vista (dibujo vectorial a escala)', ext: 'svg', mime: 'image/svg+xml', vista: true },
  png: { nombre: 'PNG de la vista (imagen)', ext: 'png', mime: 'image/png', vista: true },
};
const ORDENES = ['PENZD', 'PNEZD', 'PENZ', 'PNEZ', 'ENZD', 'NEZD', 'ENZ', 'NEZ'];

/** Devuelve una promesa con las opciones elegidas o null. */
export function pedirExportacion({ nombre, haySeleccion, nombreSeleccion, crsVista, nVisibles, es3d }) {
  return new Promise((resolver) => {
    const pref = leerPref('exportar', {});
    const d = dialogo(`<h2>Exportar</h2>
      <div class="rejilla">
        <label>Formato <select id="exFmt">${Object.entries(FORMATOS).map(([k, f]) => `<option value="${k}">${f.nombre}</option>`).join('')}</select></label>
        <label id="exQueL">Qué <select id="exQue"><option value="visibles">Capas visibles (${nVisibles})</option>${haySeleccion ? `<option value="sel">Solo la capa «${esc(nombreSeleccion)}»</option>` : ''}</select></label>
        <label>Nombre <input id="exNombre" value="${esc(nombre)}" spellcheck="false"></label>
      </div>
      <div id="exSis"><h3>Sistema de coordenadas de destino</h3>${selectorCrs('exCrs')}<p class="nota">Si es distinto del de los datos, se transforman las coordenadas (sin cambio de datum).</p></div>
      <p class="nota" id="exGeo" hidden>Este formato va siempre en geográficas WGS84 (longitud, latitud).</p>
      <div id="exDup" class="rejilla">
        <label class="chk"><input type="checkbox" id="exUnir"> Quitar puntos duplicados (se suma su información)</label>
        <label>Si distan menos de (mm) <input id="exTol" type="number" min="0.1" step="any" value="1" style="width:5em"></label>
      </div>
      <div id="exCsv" class="rejilla">
        <label>Orden <select id="exOrden">${ORDENES.map((o) => `<option>${o}</option>`).join('')}</select></label>
        <label>Separador <select id="exSep"><option value=",">Coma</option><option value=";">Punto y coma</option><option value="\t">Tabulador</option><option value=" ">Espacio</option></select></label>
        <label>Extensión <select id="exExt"><option value="txt">.txt</option><option value="csv">.csv</option></select></label>
        <label>Decimal <select id="exDec"><option value=".">Punto</option><option value=",">Coma</option></select></label>
        <label>Decimales <input id="exDecs" type="number" min="0" max="9" value="3" style="width:5em"></label>
        <label>Codificación <select id="exCod"><option value="utf-8">UTF-8</option><option value="windows-1252">Windows-1252 (ANSI)</option></select></label>
        <label class="chk"><input type="checkbox" id="exCab"> Fila de cabecera</label>
        <label class="chk"><input type="checkbox" id="exVert"> Incluir vértices de líneas y superficies</label>
        <label class="chk"><input type="checkbox" id="exRen"> Renumerar desde 1</label>
      </div>
      <div id="exDxf" class="rejilla">
        <label class="chk"><input type="checkbox" id="exNum"> Texto con el número de punto</label>
        <label class="chk"><input type="checkbox" id="exCodT"> Texto con el código</label>
        <label class="chk"><input type="checkbox" id="exCota"> Texto con la cota</label>
        <label class="chk"><input type="checkbox" id="exBlq"> Puntos como bloque (aspa con número, cota y código)</label>
        <label class="chk"><input type="checkbox" id="exCapCod"> Una capa por código (puntos y sus líneas)</label>
        <label>Altura de texto (m) <input id="exAlt" type="number" min="0.01" step="0.1" value="0.5" style="width:6em"></label>
      </div>
      <div id="exSvg" class="rejilla">
        <label>Escala 1: <input id="exEsc" type="number" min="1" step="any" value="1000" style="width:7em"></label>
        <p class="nota">${es3d ? 'La vista está en 3D: el SVG sale como se ve, sin escala.' : 'Lo que se ve en pantalla, en el sistema de la vista; 1 m del terreno mide 1000 / escala mm en el papel.'} Superficies y ortofotos no van (usa PNG).</p>
      </div>
      <div id="exPng" class="rejilla">
        <label>Tamaño <select id="exK"><option value="1">Como en pantalla</option><option value="2">×2</option><option value="4">×4</option></select></label>
        <p class="nota">Lo que se ve ahora, con el fondo y la ortofoto si están a la vista.</p>
      </div>
      <p class="nota error" id="exErr"></p>
      <div class="botones"><button data-cerrar>Cancelar</button><button class="principal" id="exOk">Exportar</button></div>`, 'ancho');
    const s = (id) => d.querySelector(id);
    // destino por defecto: el sistema de la vista (si lo hay); si no, el último usado
    const leerCrs = conectarCrs(s('#exCrs'), crsVista && crsVista.fam !== 'local' ? crsVista : (pref.crs || { fam: 'local' }));
    const set = (id, v) => { if (v !== undefined) { const el = s(id); if (el.type === 'checkbox') el.checked = !!v; else el.value = v; } };
    set('#exFmt', pref.fmt); set('#exOrden', pref.orden); set('#exSep', pref.sep); set('#exDec', pref.dec); set('#exDecs', pref.decimales);
    set('#exCod', pref.cod); set('#exCab', pref.cabecera); set('#exNum', pref.numeros); set('#exCodT', pref.codigos); set('#exAlt', pref.altura);
    set('#exCota', pref.cotas); set('#exBlq', pref.bloques); set('#exCapCod', pref.capaCodigo); set('#exUnir', pref.unir); set('#exTol', pref.tolerancia);
    set('#exEsc', pref.escala); set('#exK', pref.k);
    if (haySeleccion && pref.que === 'sel') s('#exQue').value = 'sel';
    const ajustar = () => {
      const f = s('#exFmt').value;
      const vista = !!FORMATOS[f].vista;
      s('#exSis').hidden = !!FORMATOS[f].geo || vista; s('#exGeo').hidden = !FORMATOS[f].geo; s('#exQueL').hidden = vista; s('#exDup').hidden = vista;
      s('#exCsv').hidden = f !== 'csv'; s('#exDxf').hidden = f !== 'dxf'; s('#exSvg').hidden = f !== 'svg'; s('#exPng').hidden = f !== 'png';
    };
    s('#exFmt').onchange = ajustar; ajustar();
    // extensión del texto: siempre .txt por defecto (el .csv apenas se usa en topografía)
    s('#exExt').value = 'txt';
    let r = null;
    s('#exOk').onclick = () => {
      const o = {
        fmt: s('#exFmt').value, que: s('#exQue').value, nombre: s('#exNombre').value.trim() || 'exportado', ext: s('#exExt').value,
        crs: FORMATOS[s('#exFmt').value].geo ? { fam: 'geo' } : leerCrs(),
        orden: s('#exOrden').value, sep: s('#exSep').value, dec: s('#exDec').value, decimales: Math.max(0, Math.min(9, +s('#exDecs').value || 0)),
        cod: s('#exCod').value, cabecera: s('#exCab').checked, vertices: s('#exVert').checked, renumerar: s('#exRen').checked,
        numeros: s('#exNum').checked, codigos: s('#exCodT').checked, cotas: s('#exCota').checked, altura: +s('#exAlt').value || 0.5,
        bloques: s('#exBlq').checked, capaCodigo: s('#exCapCod').checked, unir: s('#exUnir').checked, tolerancia: +s('#exTol').value || 1,
        escala: +s('#exEsc').value || 1000, k: +s('#exK').value || 1,
      };
      if (o.fmt === 'svg' && !(o.escala > 0)) { s('#exErr').textContent = 'La escala tiene que ser mayor que 0.'; return; }
      // un nombre acabado en .txt o .csv manda sobre el selector
      const m = o.fmt === 'csv' && /\.(txt|csv)$/i.exec(o.nombre);
      if (m) { o.ext = m[1].toLowerCase(); o.nombre = o.nombre.slice(0, -4) || 'exportado'; }
      if (o.fmt === 'csv' && o.sep === o.dec) { s('#exErr').textContent = 'El separador de columnas y el decimal no pueden ser el mismo.'; return; }
      guardarPref('exportar', { ...o, nombre: undefined, vertices: undefined, renumerar: undefined, ext: undefined });
      r = o; d.close();
    };
    d.addEventListener('close', () => resolver(r));
  });
}
