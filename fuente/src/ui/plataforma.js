// Diferencias de iPhone y iPad: su Safari (y cualquier navegador de iOS, que usa el mismo motor) no filtra archivos por
// extensión, guarda mejor con el menú de compartir y borra los datos de las webs que no se usan.
// El iPad se presenta como un Mac: se distingue por la pantalla táctil.
export const esIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** true si se ha abierto desde la pantalla de inicio, como una app. */
export const esAppInstalada = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

if (esIos) document.documentElement.classList.add('ios');
