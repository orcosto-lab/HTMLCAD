# HTMLCAD

Visor de archivos de topografía y CAD que funciona en el navegador, sin instalar nada. Abre DWG, DXF, modelos digitales del terreno, SIG y puntos en texto, en planta y en 3D.

**[Abrir HTMLCAD](https://orcosto-lab.github.io/HTMLCAD/)** · [Descargar el HTML único](https://github.com/orcosto-lab/HTMLCAD/releases/latest)

![Una superficie con sus puntos abierta en HTMLCAD](captura.png)

Los archivos se leen en tu dispositivo y no se suben a ningún sitio. Solo los mapas de fondo y el Catastro se piden a servicios externos, y son opcionales.

## Qué hace

- **Abre** DWG (2000 a 2018), DXF, LandXML, puntos en TXT o CSV, Shapefile, GML de Catastro, MDT en ASC y GeoTIFF, ortofotos GeoTIFF, GeoJSON, KML/KMZ y GPX.
- **Lee datos de Civil 3D** guardados en el DWG: puntos COGO con su número y descripción, grupos de puntos y superficies TIN.
- **Exporta** a DWG 2018, con los puntos normales o como puntos COGO de Civil 3D con sus grupos de puntos, y a DXF, LandXML, Shapefile, KMZ, GeoJSON, puntos en texto, SVG y PNG.
- **Mide** distancias, polilíneas, áreas y ángulos, en cuadrícula y sobre el elipsoide.
- **Edita puntos** en una hoja de cálculo enlazada con el dibujo.
- **Saca curvas de nivel** de cualquier superficie.
- **En campo:** posición GPS con brújula sobre el dibujo, y anotaciones con fotos.

Los sistemas de coordenadas incluyen los nacionales más usados y el UTM. No hay cambio de datum: ETRS89 y WGS84 se tratan como iguales.

## Cómo usarlo

- **En el ordenador o en Android:** abre la dirección, o descarga el HTML y ábrelo con Chrome, Edge, Brave o Firefox.
- **En iPhone o iPad:** abre la dirección en Safari y pulsa Compartir › «Añadir a pantalla de inicio». Un HTML guardado en el teléfono no funciona, porque la vista previa de iOS no ejecuta programas.
- **Sin cobertura:** la versión web se guarda en el dispositivo la primera vez que se abre. Después solo necesitan conexión los mapas de fondo.

## Limitaciones

- El CAD se trata como datos geométricos: no se reproducen los tipos de línea ni los estilos de texto.
- Al guardar en DWG se crea un dibujo nuevo con lo que se ve; no se modifica el original.
- Los mapas del IGN y el Catastro cubren solo España.

La lista completa está en «Acerca de», dentro del programa.

## Compilar

Hace falta [Node.js](https://nodejs.org) 20 o posterior.

```sh
node construir.mjs
```

El resultado queda en `compilacion/salida`: `HTMLCAD.html` es el archivo único y `web/`, la versión para publicar. Con `--publicar` la versión web se copia además a `docs/`, de donde la sirve GitHub Pages.

## Pruebas

```sh
node pruebas/unitarias.mjs
cd pruebas && npm ci && cd ..
node pruebas/extremo.cjs
```

Hay una prueba de navegador por tema: `extremo-dwg`, `extremo-edicion`, `extremo-movil`, `extremo-iphone`, `extremo-campo`, `extremo-orden` y `extremo-sig`. Usan Chrome, Edge o Brave si están instalados.

## Código

| Carpeta | Contenido |
| --- | --- |
| `fuente/src` | El programa, por módulos: `nucleo`, `lectores`, `escritores`, `visor`, `ui`, `campo` y `app` |
| `fuente/vendor/libredwg-web` | Compilación propia de LibreDWG en WebAssembly, con sus cambios |
| `fuente/vendor/escritor-dwg` | Lo que escribe el DWG, en Rust, y su compilación en WebAssembly |
| `fuente/web` | Lo que se añade a la versión web |
| `pruebas` | Pruebas, muestras y la descripción de los [puntos COGO](pruebas/civil3d/FORMATO_COGO.md) y las [superficies](pruebas/civil3d/FORMATO_SUPERFICIES.md) de Civil 3D dentro del DWG |
| `docs` | La versión publicada, generada al compilar |

## Licencia

[AGPL-3.0 o posterior](LICENSE), sin ninguna garantía. Puedes usarlo, cambiarlo y repartirlo. Si repartes una versión modificada o la ofreces por internet, tienes que dar también su código con esta misma licencia.

Usa [LibreDWG](https://www.gnu.org/software/libredwg/) a través de [libredwg-web](https://github.com/mlightcad/libredwg-web) (GPL-3.0), [acadrust](https://github.com/hakanaktt/acadrust) (MPL-2.0) para guardar en DWG, [three.js](https://threejs.org) (MIT) y [geotiff.js](https://geotiffjs.github.io) (MIT). Los parámetros de las proyecciones proceden de la base de datos EPSG.

AutoCAD, Civil 3D y DWG son marcas de Autodesk, que no tiene relación con este proyecto.
