// Cuadro «Acerca de»: qué es HTMLCAD, ayuda de los botones, cómo activar el GPS en el móvil, formatos, limitaciones
// y componentes de terceros con sus licencias.
import { dialogo } from '../ui/comun.js';
import { VERSION } from './estado.js';

export function acercaDe() {
  const d = dialogo(`<h2>HTMLCAD <small>${VERSION}</small></h2>
    <p>Visor de archivos de topografía y CAD en un único HTML. Todo el procesado es local: los archivos no salen del equipo. Solo los mapas de fondo y las parcelas del Catastro se piden a servicios externos, y solo si los eliges. La posición del GPS y las anotaciones de campo (con sus fotos) no salen del dispositivo: las notas se guardan en este navegador hasta que las borres.</p>
    <p>Software libre bajo la <b>Licencia Pública General Affero de GNU (AGPL), versión 3 o posterior</b>, sin ninguna garantía. Autoría: orcosto-lab (github.com/orcosto-lab).</p>
    <h3>Botones</h3>
    <dl class="ayuda">
      <dt>☰</dt><dd>Muestra u oculta el panel de capas, con los archivos abiertos.</dd>
      <dt>Abrir…</dt><dd>Abre uno o varios archivos. También se pueden arrastrar a la ventana.</dd>
      <dt>Vista</dt><dd>Cambia entre planta y 3D. Arrastra para mover la vista (en 3D, para girarla; con el botón derecho o con dos dedos se desplaza) y usa la rueda del ratón, o pellizca en el móvil, para acercar o alejar.</dd>
      <dt>Ajustar</dt><dd>Encuadra todo lo abierto. También con doble clic en el dibujo.</dd>
      <dt>⚙ Configuración</dt><dd>Exageración de la Z en 3D, velocidad del giro y del zoom, relleno de los polígonos, etiquetas de los puntos, mapa de fondo, parcelas del Catastro y claves de los servicios de mapas.</dd>
      <dt>Sistema</dt><dd>Sistema de coordenadas de la vista: automático (el del primer archivo) o fijado a mano.</dd>
      <dt>GPS</dt><dd>Tu posición con el GPS del dispositivo. El primer toque la muestra y la sigue (botón azul); si has movido la vista, otro toque vuelve a seguirla; el siguiente la apaga. La ficha de arriba a la izquierda da las coordenadas, la precisión y la cota del MDT si hay uno abierto.</dd>
      <dt>Notas</dt><dd>Anotaciones de campo: puntos con código, nota y fotos, en tu posición del GPS o tocando el dibujo. Se ven como banderitas en el archivo «Anotaciones de campo»; toca una para ver su ficha y sus fotos. Desde aquí también se exportan todas (ZIP con CSV, DXF, KMZ y fotos) o se borran.</dd>
      <dt>Editar</dt><dd>Se entra en <b>Seleccionar</b>: pulsa un punto o una línea y queda resaltado; pulsa en vacío para soltarlo. Cada herramienta hace una sola cosa y vuelve a «Seleccionar»; «Cancelar» o Esc la dejan.<br><b>Dibujar</b> crea puntos, líneas, polilíneas 3D, arcos (por tres puntos) y círculos (centro y radio) con un clic (con enganche a puntos y vértices) o escribiendo sus coordenadas. Los arcos y los círculos son horizontales. La cota sale del punto enganchado o de la superficie; donde no hay, la escrita o la del vértice anterior. Lo creado va al archivo «Dibujo», con una capa por código, y se guarda con «Exportar…»; mientras tanto, este navegador tiene una copia que ofrece recuperar si la página se cierra.<br><b>Modificar</b> cambia lo seleccionado, del dibujo o de los archivos abiertos: moverlo (marca el destino, arrastra con el ratón o escribe las coordenadas; una línea se coge antes por donde la señales), mover, poner y quitar vértices, cambiar número, código y cota, unir, partir, cerrar o abrir líneas y borrar. «Perpendicular» saca una de la línea seleccionada: marca el arranque (o escribe su distancia al extremo) y hasta dónde llega (o su longitud); se mide y se traza en planta. Un arco o un círculo, al partirlo o unirlo, pasa a ser una polilínea. Un punto o un vértice toman la cota de aquello a lo que se enganchan; en otro sitio conservan la suya. El archivo del disco no se toca: guarda los cambios con «Exportar…» o, en un texto de puntos, desde su hoja. De lo modificado en un archivo abierto no hay copia automática. Los polígonos, los textos y las superficies no se modifican.</dd>
      <dt>Medir</dt><dd>Distancias, polilíneas, áreas y ángulos (tres clics; se da el menor de los dos, en sexagesimal, centesimal o ambas). Cada medición deja su etiqueta en el dibujo (D, P, A o el ángulo) hasta cerrar Medir, con enganche a puntos y vértices, usando las coordenadas originales con todos sus decimales. La medición se puede guardar como capa y exportar.</dd>
      <dt>Tabla</dt><dd>Atributos de la capa o del archivo elegido en el panel, con una pestaña por tipo (Puntos, Líneas, Polígonos…). Al pulsar una fila se marca el elemento en el dibujo.</dd>
      <dt>✎ Editar tabla</dt><dd>En la cabecera de la tabla. Abre la hoja de edición de los puntos de un archivo de texto; con una capa de otro formato, crea un documento de puntos nuevo con sus puntos (el original no se toca).</dd>
      <dt>Exportar…</dt><dd>Guarda lo abierto en otro formato (ver «Formatos»). Puede quitar los puntos duplicados (p. ej. el DXF y el TXT de un mismo taquimétrico, uniendo su información) y, en DXF, poner textos de número, código y cota, exportar los puntos como bloque con atributos y una capa por código.</dd>
      <dt>⛶</dt><dd>Pantalla completa (en el móvil, además, fija la vista en horizontal). Solo aparece si el navegador lo permite.</dd>
      <dt>Acerca de · ?</dt><dd>Esta ayuda.</dd>
    </dl>
    <p class="nota"><b>Panel de capas.</b> Con dos o más archivos, arriba se elige cómo ordenarlos (llegada, nombre, fecha del archivo, puntos, elementos o formato) y ↑/↓ invierte el orden. En cada archivo: ▾ pliega su lista de capas, la casilla lo muestra u oculta entero, el nombre abre todos sus elementos en la tabla (un • indica cambios sin guardar), ⚠ enseña los avisos de la lectura, ⌖ lo encuadra, ✕ lo cierra y el botón de debajo cambia su sistema de coordenadas. En cada capa: casilla de visibilidad, color, nombre (la abre en la tabla) y «Curvas» en las superficies, para sacar curvas de nivel. <b>En el dibujo</b>, un clic o un toque sobre un elemento abre su ficha con coordenadas y atributos.</p>
    <h3>Activar el GPS en el móvil</h3>
    <p>El navegador tiene que tener permiso para usar la ubicación. La posición no sale del dispositivo. Los nombres de los ajustes cambian algo según la marca y la versión del sistema.</p>
    <p><b>Android (Chrome o Brave)</b></p>
    <ol class="lista">
      <li>Enciende la ubicación del móvil (en los ajustes rápidos, deslizando desde arriba) y, en Ajustes › Ubicación, deja activada la ubicación precisa o la mejora de precisión.</li>
      <li>En Ajustes › Aplicaciones › Chrome (o Brave) › Permisos › Ubicación, elige «Permitir solo mientras se usa la aplicación» y activa «Usar ubicación precisa».</li>
      <li>Abre HTMLCAD, pulsa «GPS» y responde «Permitir» al aviso del navegador.</li>
      <li>Si antes pulsaste «Bloquear», toca el icono que hay a la izquierda de la dirección (candado o ⓘ) › Permisos › Ubicación › Permitir, o ve a ⋮ › Configuración › Configuración de sitios › Ubicación, y recarga la página.</li>
    </ol>
    <p><b>iPhone o iPad (Safari)</b>, desde la dirección https:// de HTMLCAD (ver «HTMLCAD en iPhone y iPad»)</p>
    <ol class="lista">
      <li>En Ajustes › Privacidad y seguridad › Localización, activa la localización y, en «Sitios web de Safari», elige «Al usar la app» con «Ubicación exacta» activada.</li>
      <li>Abre HTMLCAD en Safari, pulsa «GPS» y responde «Permitir». La brújula pide otro permiso (movimiento y orientación): acéptalo para ver hacia dónde miras.</li>
      <li>Si lo denegaste, en Safari toca «aA» (o el icono de la izquierda de la dirección) › Ajustes del sitio web › Ubicación › Permitir, o ve a Ajustes › Apps › Safari › Ubicación, y recarga la página.</li>
    </ol>
    <p class="nota">Los navegadores solo dan la ubicación a páginas seguras: abiertas desde una dirección https:// o como archivo en un navegador que lo admita. Si el HTML se abre desde el disco del móvil y no aparece la posición, prueba con Chrome o Brave. En el iPhone, la vista previa de la app Archivos no da la ubicación: hay que abrirlo en Safari desde una dirección https://. Para mejorar la precisión, espera unos segundos a cielo abierto; si el rumbo de la brújula no cuadra, muévela dibujando un 8 en el aire para calibrarla.</p>
    <h3>HTMLCAD en iPhone y iPad</h3>
    <ol class="lista">
      <li>Un HTML guardado en el iPhone no funciona: la vista previa de Archivos no ejecuta programas. Hay que abrir HTMLCAD en Safari desde su dirección https://.</li>
      <li>En Safari, pulsa Compartir › «Añadir a pantalla de inicio» y ábrelo siempre desde ese icono. Ábrelo una vez con conexión: después funciona sin cobertura, salvo los mapas de fondo y el Catastro.</li>
      <li>Para guardar lo exportado, «Guardar o enviar…» › «Guardar en Archivos».</li>
      <li>Safari puede borrar las anotaciones de una web que no se usa en unos días. En la app de la pantalla de inicio se conservan mejor, pero expórtalas al terminar cada trabajo.</li>
    </ol>
    <h3>Formatos</h3>
    <p><b>Abre:</b> puntos en texto (TXT, CSV, DAT, XYZ, PNT), DWG (2000 a 2018, con LibreDWG), DXF (R12 a 2018, texto y binario), LandXML (puntos, superficies, ejes, parcelas), GeoJSON, KML/KMZ, GPX, Shapefile (con su .dbf, .prj y .cpg, o en ZIP), GML de Catastro (parcelas y edificios), MDT en ESRI ASCII Grid y GeoTIFF, y ortofotos GeoTIFF (solo como fondo).<br><b>Exporta:</b> puntos en texto (PENZD, PNEZD…), DWG 2018 (con puntos normales o COGO de Civil 3D y sus grupos de puntos), DXF R12, KMZ/KML, GeoJSON, LandXML, Shapefile (ZIP), SVG y PNG de la vista.<br><b>Curvas de nivel</b> de cualquier superficie (MDT o TIN), con la equidistancia y las maestras que se elijan.</p>
    <h3>Edición y medición</h3>
    <p>La hoja de edición de puntos procede de <b>NoteCAD</b> (orcosto-lab). Los puntos de otros formatos se editan como un documento nuevo; el archivo original no se modifica. La herramienta Medir da valores en cuadrícula y sobre el elipsoide (corregidos con el factor de escala de la proyección).</p>
    <h3>Limitaciones</h3>
    <ul class="lista"><li>El CAD se trata como datos geométricos: no se reproducen sombreados, tipos de línea ni estilos de texto.</li>
    <li>No hay cambio de datum ni de cotas: ETRS89, WGS84 y SIRGAS se tratan como iguales (diferencias por debajo de 1 m).</li>
    <li>Los fondos del IGN y el Catastro cubren solo España (UTM 28-31 Norte). OpenStreetMap no admite uso intensivo; CARTO y los servicios propios necesitan tu clave o tu URL.</li>
    <li>GPS: la precisión es la del GPS del dispositivo (unos 3-5 m en un móvil, no la de una antena RTK). La posición se lleva al sistema del dibujo como ETRS89/WGS84: con un dibujo en ED50 sale desplazada unos 150-200 m. El rumbo viene de la brújula del móvil (error habitual de 5-15°, más junto a coches o estructuras metálicas) o, en marcha, del GPS; se corrige la convergencia de meridianos pero no la declinación magnética (0-2° en la Península).</li></ul>
    <h3>Código fuente</h3>
    <p>HTMLCAD es software libre (AGPL-3.0 o posterior). El código está en <a href="https://github.com/orcosto-lab/HTMLCAD" target="_blank" rel="noopener">github.com/orcosto-lab/HTMLCAD</a>.</p>
    <h3>Componentes de terceros</h3>
    <ul class="lista"><li><b>three.js</b> 0.187.0 — licencia MIT. © 2010-2026 three.js authors.</li>
    <li><b>acadrust</b> 0.7.0 (hakanaktt, MPL-2.0): escritura de DWG. Sin cambios, compilado a WebAssembly con el programa de <code>fuente/vendor/escritor-dwg</code>. Código: <a href="https://github.com/hakanaktt/acadrust" target="_blank" rel="noopener">github.com/hakanaktt/acadrust</a>.</li>
    <li><b>LibreDWG</b> (GNU, GPL-3.0) a través de <b>libredwg-web</b> 0.9.11 (mlightcad, GPL-3.0): lectura de DWG. <b>Compilación modificada</b> para HTMLCAD: se añade la función <code>dwg_object_get_unknown_bits</code> (lectura de los puntos COGO de Civil 3D) y se cambian dos opciones de enlace; LibreDWG no se modifica. Los cambios están en el código fuente de HTMLCAD (<code>fuente/vendor/libredwg-web</code>).</li>
    <li><b>geotiff.js</b> 3.0.5 — licencia MIT (© 2015 EOX IT Services), con sus dependencias: pako (MIT y Zlib), lerc (Apache-2.0, Esri), zstddec (MIT y BSD-3-Clause), @petamoriken/float16 (MIT), quick-lru (MIT) y xml-utils (CC0). Lectura de GeoTIFF; va comprimido dentro del HTML y solo se carga al abrir un TIFF.</li>
    <li>Mapas: © Instituto Geográfico Nacional de España (CC BY 4.0); © colaboradores de OpenStreetMap.</li>
    <li>Parámetros de las proyecciones nacionales: base de datos EPSG.</li></ul>
    <div class="botones"><button class="principal" data-cerrar>Cerrar</button></div>`, 'ancho');
  d.scrollTop = 0; // el foco va a «Cerrar», al final: la ayuda tiene que verse desde el principio
}
