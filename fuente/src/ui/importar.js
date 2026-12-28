// Cuadro para leer puntos de un archivo de texto: separador, decimal, cabecera, papel de cada columna y sistema.
import { analizarPuntos, PAPELES } from '../lectores/puntos.js';
import { decodificar, detectarDecimal, lineas, recortarUtf8, trocear } from '../nucleo/texto.js';
import { conectarCrs, dialogo, esc, leerPref, selectorCrs } from './comun.js';

const SEPS = [[',', 'Coma'], [';', 'Punto y coma'], ['\t', 'Tabulador'], [' ', 'Espacio'], ['|', 'Barra |']];

/**
 * Devuelve una promesa con { opciones, paraTodos } o null si se cancela.
 * cabecera: primeros bytes del archivo (para la vista previa); quedan: archivos de texto que faltan.
 */
export function pedirOpcionesPuntos(nombre, bytes, quedan) {
  return new Promise((resolver) => {
    const muestra = recortarUtf8(bytes.subarray(0, 262144)); // sin un carácter cortado a medias al final
    const dec = decodificar(muestra);
    let texto = dec.texto;
    const p = analizarPuntos(texto);
    const crsPrevio = leerPref('crsPuntos', null);
    const d = dialogo(`<h2>Abrir puntos: ${esc(nombre)}</h2>
      <div class="rejilla">
        <label>Separador <select id="ipSep">${SEPS.map(([v, t]) => `<option value="${esc(v)}">${t}</option>`).join('')}</select></label>
        <label>Decimal <select id="ipDec"><option value=".">Punto</option><option value=",">Coma</option></select></label>
        <label>Codificación <select id="ipCod"><option value="">Automática (${dec.cod})</option><option value="utf-8">UTF-8</option><option value="windows-1252">Windows-1252 (ANSI)</option></select></label>
        <label class="chk"><input type="checkbox" id="ipCab"> La primera fila es cabecera</label>
        <label class="chk"><input type="checkbox" id="ipCod2" checked> Una capa por código</label>
      </div>
      <div class="previa"><table id="ipTabla"></table></div>
      <p class="nota">Indica el papel de cada columna. Los atributos se conservan y se pueden exportar.</p>
      <h3>Sistema de coordenadas del archivo</h3>
      ${selectorCrs('ipCrs')}
      <div class="botones">
        ${quedan ? `<label class="chk izq"><input type="checkbox" id="ipTodos"> Usar lo mismo para los ${quedan} archivo${quedan > 1 ? 's' : ''} de texto restante${quedan > 1 ? 's' : ''}</label>` : ''}
        <button data-cerrar>Cancelar</button><button class="principal" id="ipOk">Abrir</button>
      </div>`, 'ancho');
    const sel = (id) => d.querySelector(id);
    sel('#ipSep').value = p.sep; sel('#ipDec').value = p.dec; sel('#ipCab').checked = p.cabecera;
    const leerCrs = conectarCrs(sel('#ipCrs'), crsPrevio || { fam: 'local' });
    let papeles = [...p.papeles], ncol = p.ncol;

    const pintar = () => {
      const sep = sel('#ipSep').value;
      const filas = lineas(texto).filter((l) => l.trim()).slice(0, 10).map((l) => trocear(l, sep).map((v) => v.trim()));
      const n = Math.max(1, ...filas.map((f) => f.length));
      if (n !== ncol) {
        ncol = n;
        papeles = analizarPuntos(texto, { sep, dec: sel('#ipDec').value }).papeles;
        if (papeles.length !== n) papeles = Array.from({ length: n }, (_, i) => papeles[i] || 'A');
      }
      const cab = sel('#ipCab').checked;
      sel('#ipTabla').innerHTML = '<thead><tr>' + Array.from({ length: ncol }, (_, c) => `<th><select data-col="${c}">${Object.entries(PAPELES).map(([k, t]) => `<option value="${k}"${papeles[c] === k ? ' selected' : ''}>${t}</option>`).join('')}</select></th>`).join('') + '</tr></thead><tbody>'
        + filas.map((f, i) => `<tr class="${cab && i === 0 ? 'cab' : ''}">${Array.from({ length: ncol }, (_, c) => `<td>${esc(f[c] ?? '')}</td>`).join('')}</tr>`).join('') + '</tbody>';
    };
    sel('#ipTabla').addEventListener('change', (e) => {
      const c = e.target.dataset.col; if (c === undefined) return;
      const v = e.target.value;
      // un papel único (salvo atributo e ignorar) solo puede estar en una columna
      if (!['A', '-'].includes(v)) papeles = papeles.map((x, i) => (x === v && i !== +c ? 'A' : x));
      papeles[+c] = v; pintar();
    });
    sel('#ipSep').onchange = () => { const s = sel('#ipSep').value; sel('#ipDec').value = detectarDecimal(texto, s); ncol = -1; pintar(); };
    sel('#ipCab').onchange = pintar;
    sel('#ipCod').onchange = () => { texto = decodificar(muestra, sel('#ipCod').value || undefined).texto; pintar(); };
    pintar();

    let r = null;
    sel('#ipOk').onclick = () => {
      if (!papeles.includes('E') || !papeles.includes('N')) { sel('.nota').textContent = 'Falta indicar las columnas Este (X) y Norte (Y).'; sel('.nota').classList.add('error'); return; }
      const sep = sel('#ipSep').value, cab = sel('#ipCab').checked;
      const primera = trocear(lineas(texto).find((l) => l.trim()) || '', sep).map((v) => v.trim());
      const nombres = papeles.map((_, i) => (cab && primera[i] ? primera[i] : 'col' + (i + 1)));
      r = {
        opciones: { sep, dec: sel('#ipDec').value, cabecera: cab, papeles, nombres, porCodigo: sel('#ipCod2').checked, crs: leerCrs(), codificacion: sel('#ipCod').value || undefined },
        paraTodos: !!sel('#ipTodos')?.checked,
      };
      d.close();
    };
    d.addEventListener('close', () => resolver(r));
  });
}
