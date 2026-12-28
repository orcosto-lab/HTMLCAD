// Barra de herramientas y panel de configuración: vista planta/3D, sistema de la vista, mapa de fondo y Catastro,
// relleno, velocidades, etiquetas. Las preferencias se guardan en este navegador.
import * as CRS from '../nucleo/crs.js';
import { $, conectarCrs, dialogo, esc, guardarPref, leerPref, selectorCrs } from '../ui/comun.js';
import { AJUSTES, FONDOS, urlXyzValida } from '../visor/fondo.js';
import { E } from './estado.js';
import { fondo, visor } from './vista.js';
import { reconstruir, vistaAutomatica } from './archivos.js';
import { pantallaEstrecha } from './panel.js';
import { exportar } from './exportacion.js';
import { abrirMedida, cerrarMedida, medida } from './medicion.js';
import { acercaDe } from './acerca.js';

const config = { clicCierra: false }; // el clic que cerró el panel no llega al dibujo

export function pintarBarra() {
  $('#bSistema').textContent = 'Sistema: ' + CRS.etiqueta(E.vista) + (E.vistaAuto ? '' : ' (fijado)');
  document.title = E.archivos.length ? E.archivos.map((x) => x.a.nombre).join(', ') + ' · HTMLCAD' : 'HTMLCAD';
  $('#bExportar').disabled = !E.archivos.length;
}

/** Panel de configuración: se abre bajo el botón y se cierra al pulsar fuera o con Esc; los cambios se aplican al momento. */
export function panelConfig(abrir) {
  const p = $('#config'), b = $('#bConfig');
  p.hidden = !abrir; b.classList.toggle('activo', abrir); b.setAttribute('aria-expanded', String(abrir));
  if (abrir) {
    const r = b.getBoundingClientRect();
    p.style.top = r.bottom + 4 + 'px';
    // si no cabe hasta abajo, el panel se desplaza por dentro; en pantallas estrechas va centrado
    p.style.maxHeight = Math.max(120, innerHeight - r.bottom - 12) + 'px';
    p.style.left = (pantallaEstrecha.matches ? Math.max(8, (innerWidth - p.offsetWidth) / 2) : Math.max(4, Math.min(r.left, innerWidth - p.offsetWidth - 4))) + 'px';
  }
}

function ajustesDeFondo() {
  panelConfig(false);
  const d = dialogo(`<h2>Fondos mundiales</h2>
    <p class="nota">HTMLCAD no incluye mapas: pide las teselas de la vista al servicio que elijas, desde tu navegador. Respeta sus condiciones de uso. Las claves se guardan solo en este navegador, nunca en los archivos.</p>
    <div class="rejilla">
      <label>Clave de CARTO <input id="faCarto" spellcheck="false" autocomplete="off" value="${esc(AJUSTES.carto)}"></label>
      <p class="nota">Gratuita en carto.com/basemaps (uso no comercial hasta 5 millones de teselas al mes; comercial, hasta 1 millón).</p>
      <label>URL propia <input id="faUrl" spellcheck="false" autocomplete="off" placeholder="https://…/{z}/{x}/{y}.png?key=…" value="${esc(AJUSTES.url)}"></label>
      <p class="nota">Teselas XYZ en Web Mercator con {z}, {x} y {y}: Esri, MapTiler, Stadia, ortofotos de tu país… El servicio tiene que admitir CORS.</p>
      <label>Atribución <input id="faAt" spellcheck="false" autocomplete="off" placeholder="© Proveedor del mapa" value="${esc(AJUSTES.at)}"></label>
      <label>Zoom máximo <input id="faMax" type="number" min="1" max="22" step="1" value="${AJUSTES.max || 19}" style="width:5em"></label>
    </div>
    <p class="nota error" id="faErr"></p>
    <div class="botones"><button data-cerrar>Cancelar</button><button class="principal" id="faOk">Guardar</button></div>`);
  d.querySelector('#faOk').onclick = () => {
    const url = d.querySelector('#faUrl').value.trim();
    if (url && !urlXyzValida(url)) { d.querySelector('#faErr').textContent = 'La URL tiene que empezar por https:// y llevar {z}, {x} y {y}.'; return; }
    Object.assign(AJUSTES, { carto: d.querySelector('#faCarto').value.trim(), url, at: d.querySelector('#faAt').value.trim(), max: Math.max(1, Math.min(22, parseInt(d.querySelector('#faMax').value, 10) || 19)) });
    guardarPref('fondoAjustes', AJUSTES);
    d.close();
    fondo.reiniciar();
  };
}

function sistemaDeLaVista() {
  const d = dialogo(`<h2>Sistema de la vista</h2>
    <p class="nota">Todos los archivos se muestran en este sistema. Los que tienen otro se transforman (sin cambio de datum); los que no tienen sistema se dibujan tal cual.</p>
    <label class="chk"><input type="radio" name="vm" value="auto" ${E.vistaAuto ? 'checked' : ''}> Automático: el del primer archivo con sistema proyectado</label>
    <label class="chk"><input type="radio" name="vm" value="fijo" ${E.vistaAuto ? '' : 'checked'}> Fijar este:</label>
    ${selectorCrs('vsCrs')}
    <div class="botones"><button data-cerrar>Cancelar</button><button class="principal" id="vsOk">Aceptar</button></div>`);
  const leer = conectarCrs(d.querySelector('#vsCrs'), E.vista);
  d.querySelector('#vsCrs').addEventListener('change', () => { d.querySelector('input[value="fijo"]').checked = true; });
  d.querySelector('#vsOk').onclick = () => {
    const auto = d.querySelector('input[value="auto"]').checked;
    E.vistaAuto = auto;
    const nueva = auto ? vistaAutomatica() : leer();
    d.close();
    if (!CRS.iguales(nueva, E.vista)) { E.vista = nueva; reconstruir(); } else pintarBarra();
  };
}

const ponerRelleno = (v) => { $('#opRelleno').value = v; $('#opRellenoV').textContent = v + ' %'; visor.opacidadRelleno(v / 100); };
// velocidad del giro (3D) y del zoom con la rueda, en % (100 % = la de fábrica de three.js)
const ponerVel = (k, v) => { $(`#op${k}`).value = v; $(`#op${k}V`).textContent = v + ' %'; visor.velocidad({ [k === 'Giro' ? 'giro' : 'zoom']: v / 100 }); };
const opcionesFondo = (mundial) => Object.entries(FONDOS).filter(([, f]) => !!f.mundial === mundial).map(([k, f]) => `<option value="${k}">${f.nombre}</option>`).join('');

export function iniciarBarra() {
  $('#bVista').onclick = () => {
    const es3d = !visor.es3d;
    $('#bVista').innerHTML = `<span class="largo">Vista: </span>${es3d ? '3D' : 'planta'}`;
    $('#selExag').disabled = !es3d;
    visor.modo3d(es3d);
    if (!es3d) fondo.actualizar();
  };
  $('#bAjustar').onclick = () => visor.ajustar();
  $('#selExag').onchange = (e) => { visor.exagerar(+e.target.value); fondo.reiniciar(); };
  $('#bSistema').onclick = sistemaDeLaVista;
  $('#bExportar').onclick = exportar;
  $('#bMedir').onclick = () => (medida.activa ? cerrarMedida() : abrirMedida());
  $('#bAcerca').onclick = acercaDe;

  // mapa de fondo y Catastro (con lo elegido la vez anterior)
  $('#selFondo').innerHTML = `<option value="">Sin fondo</option><optgroup label="España · IGN (sin clave)">${opcionesFondo(false)}</optgroup><optgroup label="Mundial · cualquier UTM">${opcionesFondo(true)}</optgroup>`;
  $('#selFondo').onchange = (e) => { fondo.poner(e.target.value); $('#opFondoF').hidden = !fondo.activo; guardarPref('fondo', e.target.value); };
  $('#chkCatastro').onchange = (e) => { fondo.ponerCatastro(e.target.checked); $('#opFondoF').hidden = !fondo.activo; guardarPref('catastro', e.target.checked); };
  for (const [k, v] of Object.entries(leerPref('fondoAjustes', {}))) if (k in AJUSTES) AJUSTES[k] = v; // solo las claves conocidas
  $('#bFondoAjustes').onclick = ajustesDeFondo;
  $('#opFondo').oninput = (e) => { fondo.opacidad(e.target.value / 100); $('#opFondoF span').textContent = e.target.value + ' %'; };
  $('#opFondoF span').textContent = $('#opFondo').value + ' %';
  const f = leerPref('fondo', '');
  if (f && FONDOS[f]) { $('#selFondo').value = f; fondo.poner(f); }
  if (leerPref('catastro', false)) { $('#chkCatastro').checked = true; fondo.ponerCatastro(true); }
  $('#opFondoF').hidden = !fondo.activo;

  // panel de configuración
  $('#bConfig').onclick = () => panelConfig($('#config').hidden);
  $('#configCerrar').onclick = () => panelConfig(false);
  // el clic fuera del panel lo cierra; sobre el dibujo no identifica ni empieza una medición
  document.addEventListener('pointerdown', (e) => {
    if (!$('#config').hidden && !e.target.closest('#config, #bConfig')) {
      panelConfig(false);
      // sobre el dibujo el clic solo cierra; en otro botón de la barra sigue haciendo lo suyo
      if (e.target.tagName === 'CANVAS') { config.clicCierra = true; e.stopPropagation(); e.preventDefault(); }
    }
  }, true);
  document.addEventListener('click', (e) => { if (config.clicCierra) { config.clicCierra = false; e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('pointerup', (e) => { if (config.clicCierra) { e.stopPropagation(); setTimeout(() => { config.clicCierra = false; }, 0); } }, true);
  window.addEventListener('resize', () => { if (!$('#config').hidden) panelConfig(true); });
  $('#opRelleno').oninput = (e) => { ponerRelleno(+e.target.value); guardarPref('relleno', +e.target.value); };
  ponerRelleno(leerPref('relleno', 22));
  for (const k of ['Giro', 'Zoom']) {
    $(`#op${k}`).oninput = (e) => { ponerVel(k, +e.target.value); guardarPref('vel' + k, +e.target.value); };
    ponerVel(k, leerPref('vel' + k, 50));
  }
  $('#chkEtiq').onchange = (e) => { E.etiquetas = e.target.checked; visor.pintar(); };
}
