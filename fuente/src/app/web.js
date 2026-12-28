// Versión web (la que se publica en una dirección https): se guarda en el dispositivo para abrirse sin cobertura.
// El HTML único no lleva el manifiesto y aquí no hace nada.
import { avisar } from '../ui/comun.js';

export async function iniciarWeb() {
  if (!document.querySelector('link[rel="manifest"]') || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing, primera = !navigator.serviceWorker.controller;
      sw?.addEventListener('statechange', () => {
        if (sw.state !== 'installed') return;
        // la versión nueva no entra con la página abierta, para no perder lo que haya sin guardar
        avisar(primera ? 'HTMLCAD ya se puede abrir sin cobertura en este dispositivo.' : 'Hay una versión nueva de HTMLCAD: ciérralo del todo y vuelve a abrirlo para usarla.', '', 8000);
      });
    });
  } catch (e) { console.warn('sin copia para usar sin cobertura:', e); }
}
