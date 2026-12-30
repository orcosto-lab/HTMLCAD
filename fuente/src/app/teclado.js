// Teclado de toda la aplicación: Esc (cancelar anotación, cerrar configuración, medición o ficha), Intro y Retroceso
// al medir y al dibujar, las teclas de la hoja de puntos y Mayús (que fija la dirección al medir).
import { $, avisar } from '../ui/comun.js';
import { panelConfig } from './barra.js';
import { cerrarMedida, medida } from './medicion.js';
import { teclaDibujo, trazo } from './dibujo.js';
import { hoja } from './edicion.js';
import { cerrarFicha } from './seleccion.js';
import { cancelarNota, notasUi } from './notas.js';

export const teclas = { mayus: false };

export function iniciarTeclado() {
  addEventListener('keyup', (e) => { if (e.key === 'Shift') teclas.mayus = false; });
  addEventListener('keydown', (e) => {
    if (e.key === 'Shift') teclas.mayus = true;
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && notasUi.apuntando) { cancelarNota(); avisar('Anotación cancelada.'); return; }
    if (e.key === 'Escape' && !$('#config').hidden) { e.preventDefault(); panelConfig(false); $('#bConfig').focus(); return; }
    const enCampo = e.target.closest?.('input, textarea, select, #hoja');
    if (trazo.activo && !e.target.closest?.('#hoja') && teclaDibujo(e, enCampo)) { e.preventDefault(); return; }
    if (medida.activa && !enCampo) {
      if (e.key === 'Escape') { e.preventDefault(); if (medida.v.length) medida.nueva(); else cerrarMedida(); return; }
      if (e.key === 'Enter') { e.preventDefault(); medida.terminar(); return; }
      if (e.key === 'Backspace') { e.preventDefault(); medida.retroceder(); return; }
    }
    if (!enCampo && hoja.abierta && hoja.tecla(e)) return;
    if (e.key === 'Escape' && !enCampo) cerrarFicha();
  });
}
