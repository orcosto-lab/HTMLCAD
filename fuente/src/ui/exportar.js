// Cuadro de exportación: formato, capas, sistema de destino y opciones de cada formato.
import { ESTILO_COGO } from '../escritores/dwg.js';
import { conectarCrs, dialogo, esc, guardarPref, leerPref, selectorCrs } from './comun.js';

export const FORMATOS = {
  csv: { nombre: 'Puntos en texto (CSV/TXT)', ext: 'csv', mime: 'text/csv' },
  dwg: { nombre: 'DWG 2018 (AutoCAD, Civil 3D)', ext: 'dwg', mime: 'image/vnd.dwg' },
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

/** Textos de la etiqueta de los COGO: id de la casilla, dato y texto. */
const TEXTOS_COGO = [['exCgNum', 'numero', 'Número'], ['exCgCota', 'cota', 'Cota'], ['exCgCod', 'codigo', 'Código']];
/** Medidas del estilo de los COGO: id del campo, dato, texto, mínimo e incremento. */
const MEDIDAS_COGO = [['exCgAlt', 'altura', 'Altura de la etiqueta', 0.01, 0.05], ['exCgAspa', 'aspa', 'Tamaño del aspa', 0.01, 0.05],
  ['exCgDes', 'desfase', 'Separación entre el aspa y el texto', 0, 0.01], ['exCgHue', 'hueco', 'Hueco entre textos', 0, 0.01]];

/** Devuelve una promesa con las opciones elegidas o null. unidades: las que dicen tener los datos, si hay que confirmarlas. hayGrupos: si alguno trae grupos de puntos de Civil 3D. */
export function pedirExportacion({ nombre, unidades, haySeleccion, nombreSeleccion, crsVista, nVisibles, es3d, hayGrupos }) {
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
      <div id="exUni"><h3>Unidades de los datos</h3><div class="rejilla">
        <label>Las coordenadas están en <select id="exUnid"><option value="">Elige…</option><option value="metros">metros</option><option value="archivo">${esc(unidades)}</option></select></label>
        <p class="nota">El archivo dice ${esc(unidades)}, pero muchos dibujos en metros lo dicen por la plantilla con que se hicieron. De esto depende el tamaño de los textos y de los puntos, y qué puntos son duplicados. No se convierten las coordenadas.</p>
      </div></div>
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
        <label class="chk" id="exCogoL"><input type="checkbox" id="exCogo"> Puntos como COGO de Civil 3D (número, cota y código como descripción)</label>
        <label class="chk" data-nocogo><input type="checkbox" id="exNum"> Texto con el número de punto</label>
        <label class="chk" data-nocogo><input type="checkbox" id="exCodT"> Texto con el código</label>
        <label class="chk" data-nocogo><input type="checkbox" id="exCota"> Texto con la cota</label>
        <label class="chk" data-nocogo><input type="checkbox" id="exBlq"> Puntos como bloque (aspa con número, cota y código)</label>
        <label class="chk"><input type="checkbox" id="exCapCod"> Una capa por código (puntos y sus líneas)</label>
        <label class="chk" data-cogo><input type="checkbox" id="exGruCod" checked> Un grupo de puntos de Civil 3D por código</label>
        <label class="chk" data-cogo${hayGrupos ? '' : '="no"'}><input type="checkbox" id="exGruOri" checked> Conservar los grupos de puntos que ya hay</label>
        <label>Altura de texto (m) <input id="exAlt" type="number" min="0.01" step="0.1" value="0.5" style="width:6em"></label>
      </div>
      <div id="exCogoE"><h3>Estilo de los puntos COGO</h3><div class="rejilla">
        <label>Nombre del estilo <input id="exCgNom" maxlength="100" style="width:12em"></label>
        ${TEXTOS_COGO.map(([id, , texto]) => `<label class="chk"><input type="checkbox" id="${id}"> ${texto}</label>`).join('')}
        ${MEDIDAS_COGO.map(([id, , texto, min, step]) => `<label>${texto} (m) <input id="${id}" type="number" min="${min}" step="${step}" style="width:6em"></label>`).join('')}
        <p class="nota">Si insertas el DWG en un dibujo que ya tiene un estilo con ese nombre, Civil 3D usa el de ese dibujo.</p>
        <p class="nota">Los textos cambian con la escala de anotación de Civil 3D: estas medidas son con la del dibujo recién abierto. El aspa es fija. Los puntos COGO solo se ven en Civil 3D; para AutoCAD, exporta los puntos normales o como bloque.</p>
      </div></div>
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
    set('#exCota', pref.cotas); set('#exBlq', pref.bloques); set('#exCapCod', pref.capaCodigo); set('#exUnir', pref.unir); set('#exCogo', pref.cogo); set('#exGruCod', pref.grupoCodigo); set('#exGruOri', pref.gruposOrigen); set('#exTol', pref.tolerancia);
    set('#exEsc', pref.escala); set('#exK', pref.k);
    const cg = { ...ESTILO_COGO, ...pref.estiloCogo };
    set('#exCgNom', cg.nombre);
    for (const [id, k] of [...TEXTOS_COGO, ...MEDIDAS_COGO]) set('#' + id, cg[k]);
    if (haySeleccion && pref.que === 'sel') s('#exQue').value = 'sel';
    const ajustar = () => {
      const f = s('#exFmt').value;
      const vista = !!FORMATOS[f].vista;
      s('#exSis').hidden = !!FORMATOS[f].geo || vista; s('#exGeo').hidden = !FORMATOS[f].geo; s('#exQueL').hidden = vista; s('#exDup').hidden = vista; s('#exUni').hidden = vista || !unidades;
      // un punto COGO ya lleva su número, su cota y su descripción: ni textos ni bloque
      const cogo = f === 'dwg' && s('#exCogo').checked;
      s('#exCogoL').hidden = f !== 'dwg'; s('#exCogoE').hidden = !cogo;
      d.querySelectorAll('[data-nocogo]').forEach((x) => { x.hidden = cogo; });
      d.querySelectorAll('[data-cogo]').forEach((x) => { x.hidden = !cogo || x.dataset.cogo === 'no'; });
      s('#exCsv').hidden = f !== 'csv'; s('#exDxf').hidden = f !== 'dxf' && f !== 'dwg'; s('#exSvg').hidden = f !== 'svg'; s('#exPng').hidden = f !== 'png';
    };
    s('#exFmt').onchange = ajustar; s('#exCogo').onchange = ajustar; ajustar();
    // extensión del texto: siempre .txt por defecto (el .csv apenas se usa en topografía)
    s('#exExt').value = 'txt';
    let r = null;
    s('#exOk').onclick = () => {
      const o = {
        enMetros: s('#exUnid').value === 'metros', fmt: s('#exFmt').value, que: s('#exQue').value, nombre: s('#exNombre').value.trim() || 'exportado', ext: s('#exExt').value,
        crs: FORMATOS[s('#exFmt').value].geo ? { fam: 'geo' } : leerCrs(),
        orden: s('#exOrden').value, sep: s('#exSep').value, dec: s('#exDec').value, decimales: Math.max(0, Math.min(9, +s('#exDecs').value || 0)),
        cod: s('#exCod').value, cabecera: s('#exCab').checked, vertices: s('#exVert').checked, renumerar: s('#exRen').checked,
        numeros: s('#exNum').checked, codigos: s('#exCodT').checked, cotas: s('#exCota').checked, altura: +s('#exAlt').value || 0.5,
        bloques: s('#exBlq').checked, cogo: s('#exCogo').checked, capaCodigo: s('#exCapCod').checked, grupoCodigo: s('#exGruCod').checked, gruposOrigen: s('#exGruOri').checked, unir: s('#exUnir').checked, tolerancia: +s('#exTol').value || 1,
        estiloCogo: { nombre: s('#exCgNom').value.trim() || ESTILO_COGO.nombre,
          ...Object.fromEntries(TEXTOS_COGO.map(([id, k]) => [k, s('#' + id).checked])),
          ...Object.fromEntries(MEDIDAS_COGO.map(([id, k, , min]) => { const v = s('#' + id).value; return [k, v !== '' && +v >= min ? +v : ESTILO_COGO[k]]; })) },
        escala: +s('#exEsc').value || 1000, k: +s('#exK').value || 1,
      };
      if (o.fmt === 'svg' && !(o.escala > 0)) { s('#exErr').textContent = 'La escala tiene que ser mayor que 0.'; return; }
      if (!s('#exUni').hidden && !s('#exUnid').value) { s('#exErr').textContent = 'Elige en qué unidades están las coordenadas.'; s('#exUnid').focus(); return; }
      // un nombre acabado en .txt o .csv manda sobre el selector
      const m = o.fmt === 'csv' && /\.(txt|csv)$/i.exec(o.nombre);
      if (m) { o.ext = m[1].toLowerCase(); o.nombre = o.nombre.slice(0, -4) || 'exportado'; }
      if (o.fmt === 'csv' && o.sep === o.dec) { s('#exErr').textContent = 'El separador de columnas y el decimal no pueden ser el mismo.'; return; }
      guardarPref('exportar', { ...o, nombre: undefined, enMetros: undefined, vertices: undefined, renumerar: undefined, ext: undefined });
      r = o; d.close();
    };
    d.addEventListener('close', () => resolver(r));
  });
}
