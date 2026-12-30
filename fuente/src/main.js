// HTMLCAD — arranque: crea las piezas de la aplicación (app/), las conecta con la página y deja a mano, para las
// pruebas, lo necesario en window.__htmlcad. Cada tema vive en su módulo de app/; aquí no hay lógica propia.
import { cargarModulo, listarModulos } from './modulos.js';
import { Notas } from './campo/notas.js';
import { E, VERSION } from './app/estado.js';
import { fondo, iniciarVista, visor } from './app/vista.js';
import { abrir, iniciarArchivos } from './app/archivos.js';
import { iniciarPanel, pintarPanel } from './app/panel.js';
import { elegirCapa, iniciarSeleccion } from './app/seleccion.js';
import { hoja, iniciarEdicion } from './app/edicion.js';
import { iniciarMedicion, medida } from './app/medicion.js';
import { iniciarDibujo, trazo } from './app/dibujo.js';
import { gps, iniciarGps } from './app/gps.js';
import { iniciarNotas, refrescarNotas } from './app/notas.js';
import { iniciarBarra, pintarBarra } from './app/barra.js';
import { iniciarTeclado } from './app/teclado.js';
import { iniciarWeb } from './app/web.js';
import './estilos.css';

const T0 = performance.now();

// el orden importa: primero el visor y el fondo, que usan todos los demás
iniciarVista();
iniciarSeleccion();
iniciarEdicion();
iniciarMedicion();
iniciarDibujo();
iniciarGps();
iniciarPanel();
iniciarArchivos();
iniciarBarra();
iniciarNotas();
iniciarTeclado();
iniciarWeb();

pintarPanel(); pintarBarra(); elegirCapa(null);
window.__htmlcad = { tScript: T0, cargarModulo, listarModulos, E, visor, abrir, hoja, medida, trazo, version: VERSION, gps, Notas, refrescarNotas, fondo };
refrescarNotas().catch((e) => console.warn('notas:', e));
requestAnimationFrame(() => requestAnimationFrame(() => { window.__htmlcad.tListo = performance.now(); }));
