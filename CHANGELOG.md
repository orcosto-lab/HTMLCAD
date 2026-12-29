# Versiones

## 0.9.5 — 29/12/2026

- Exportar a DWG con puntos COGO: cada punto lleva guardado el dibujo de su aspa y su etiqueta, como los de Civil 3D. Así las etiquetas se ven también en programas que no saben crearlas, como OpenCAD Studio. No se guarda en dibujos en pies o pulgadas ni con más de 100.000 puntos.
- Al exportar un DWG con puntos COGO, el aspa y los textos que cada punto trae dibujados ya no salen además como líneas y textos sueltos.

## 0.9.4 — 29/12/2026

- Corregido: en dibujos en milímetros, pies u otras unidades, la altura de los textos, el tamaño del bloque de los puntos y la tolerancia de duplicados se tomaban como si fueran metros.
- Corregido: los dibujos en millas, yardas, decímetros y pies topográficos de EE. UU. se exportaban como si estuvieran en metros.
- Corregido: en un DXF en geográficas, los atributos del bloque de los puntos se definían con altura 0.
- Corregido: dos nombres de punto que solo cambiaban en un salto de línea impedían exportar a DWG.
- Al exportar un dibujo sin sistema de coordenadas que dice estar en milímetros, pies, etc., se pregunta en qué unidades está: muchos dibujos en metros lo dicen por la plantilla con que se hicieron.
- Se avisa si se juntan dibujos con unidades distintas o con unidades que HTMLCAD no reconoce.
- Con muchos puntos, el DWG se prepara en menos tiempo.

## 0.9.3 — 29/12/2026

- Exportar a DWG con puntos COGO: los puntos usan un estilo propio de Civil 3D, con el nombre que se elija, en vez de cambiar el estilo «Standard».

## 0.9.2 — 29/12/2026

- Exportar a DWG con puntos COGO: se elige el tamaño del aspa y de la etiqueta, y si salen el número, la cota y el código.
- Corregido: los puntos COGO salían demasiado grandes en Civil 3D, y su etiqueta daba la cota en pies.

## 0.9.1 — 28/12/2026

- Corregido: el comando REVISION de Civil 3D daba errores en los DWG con puntos COGO, porque faltaban los ajustes generales del dibujo.

## 0.9.0 — 28/12/2026

- Exportar a DWG 2018: capas, líneas, textos, superficies y puntos.
- Los puntos pueden salir como puntos COGO de Civil 3D, con su número, su cota y su código como descripción.
- Corregido: algunos puntos COGO se leían sin su descripción.

## 0.8.2 — 28/12/2026

- Versión web, que se puede instalar en el móvil y usar sin cobertura.
- iPhone y iPad: el selector admite todos los formatos y lo exportado se guarda con el menú de compartir.
- Licencia: AGPL-3.0 o posterior (hasta ahora, GPL-3.0).
- El lector de DWG necesita mucha menos memoria al arrancar.

## 0.8.1 — 22/12/2026

- Superficies TIN de Civil 3D leídas de sus datos, sea cual sea el estilo del dibujo.

## 0.8.0 — 22/12/2026

- Grupos de puntos de Civil 3D y descripciones completas de los puntos COGO.

## 0.7 — del 16 al 22/12/2026

- Medición de ángulos en sexagesimal y centesimal.
- Orden de la lista de archivos.
- Al exportar: puntos sin duplicar, cotas, puntos como bloque y una capa por código.
- Más rapidez con archivos grandes.

## 0.6 — 14/12/2026

- Posición GPS con brújula, anotaciones de campo con fotos y parcelas del Catastro.

## 0.5 — 13/12/2026

- Modelos digitales del terreno, ortofotos, Shapefile, GML de Catastro y curvas de nivel.

## 0.4 — del 12 al 13/12/2026

- Puntos COGO de Civil 3D, a partir de los datos del DWG. Interfaz para móvil.

## 0.3 — 10/12/2026

- Lectura de DWG.

## 0.2 — 10/12/2026

- Hoja de edición de puntos y herramienta de medir.

## 0.1 — 10/12/2026

- Primera versión: visor en planta y 3D, DXF, LandXML, GeoJSON, KML, GPX y puntos en texto.
