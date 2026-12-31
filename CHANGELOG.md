# Versiones

## 0.11.1 — 31/12/2026

Arreglos en los grupos de puntos de Civil 3D, en casos poco habituales:

- Un punto en varios grupos conserva también el que lleva comas en el nombre, y el de un punto duplicado que se une a otro de distinto origen.
- Un código con «?» ya no mete en su grupo los puntos de otro código parecido.
- Una regla por el nombre del punto ya no se toma por una regla por la descripción, y una descripción con espacios al final no saca el punto de su grupo.
- Se avisa de los grupos que no se pueden conservar por no tener puntos en lo exportado, y ya no se anuncian grupos cuando no hay puntos COGO.
- Una regla con muchos comodines no bloquea la apertura del dibujo.

## 0.11.0 — 31/12/2026

- Exportar a DWG con puntos COGO: crea un grupo de puntos de Civil 3D por código. El grupo busca los puntos por su descripción, así que un punto añadido después con ese código le corresponde.
- Los grupos de puntos de un DWG de Civil 3D se conservan al volver a exportar: con su regla si es por descripción (DWG 2007 y posteriores) y, si no, con sus números de punto. No se conservan su descripción ni sus estilos. Un grupo por números muy salteados (más de 255 tramos) no se puede crear, y se avisa.
- Al abrir un DWG se leen todos los grupos de puntos, también los vacíos y los de un solo punto. Antes algunos pequeños no se leían, y con muchos grupos se podía cambiar el nombre de uno por el de otro.

## 0.10.4 — 31/12/2026

- Exportar: si el formato o las opciones elegidas no llevan todos los datos (por ejemplo, un DXF sin los números de los puntos), lo que tenía cambios sin guardar sigue así, conserva su copia automática y se dice qué falta.
- Mover o borrar un bloque se lleva también sus caras 3D.
- Un arco leído de un DXF o un DWG se parte y se une con la misma precisión que los dibujados aquí (1 mm hasta 100 m de radio), y se parte justo por el punto marcado.
- Un arco de 0 a 360° se exporta como círculo.
- El número de punto propuesto cuenta también con los archivos que se abren con «Editar» ya abierto.
- Arrastrar con una cota mal escrita se rechaza, como al marcar con clics; antes el punto se quedaba sin cota.
- «Cerrar línea» no repite el primer vértice si ya se marcó al final, y pide tres distintos.
- Menos trabajo al mover el ratón en «Editar» y al cambiar el código de una línea.

## 0.10.3 — 30/12/2026

- Editar: arcos por tres puntos y círculos por centro y radio, horizontales. Se mueven (también por su centro) y se les cambia la cota y el código sin que dejen de serlo; al partirlos o unirlos pasan a ser polilíneas.
- Los arcos y los círculos, dibujados o leídos de un DXF o un DWG, se exportan a DXF y DWG como tales, y su ficha da el centro y el radio.
- «Perpendicular» pasa al grupo Modificar: se selecciona la línea y sale de ella. En un arco sale según su radio. El contorno de un polígono también se puede seleccionar, solo para esto.

## 0.10.2 — 30/12/2026

- «Editar» entra en «Seleccionar»: se pulsa un punto o una línea y queda resaltado. Las herramientas de modificar trabajan con lo seleccionado y solo se encienden las que valen.
- Cada herramienta de dibujar hace un solo dibujo y vuelve a «Seleccionar». Tras modificar, lo cambiado sigue seleccionado. «Cancelar» deja la herramienta.
- Arrastrar con el ratón solo mueve algo con «Mover» o «Vértices» activados.
- En el móvil, «Editar» ocupa una franja abajo, con solo lo que se usa en cada momento, y deja ver el dibujo.
- Un toque con el dedo se reconoce aunque el dedo se mueva un poco.

## 0.10.1 — 30/12/2026

- «Dibujar» pasa a llamarse «Editar», con dos grupos de herramientas: Dibujar y Modificar.
- Modificar puntos y líneas: mover (con dos clics, arrastrando con el ratón o escribiendo coordenadas), mover, poner y quitar vértices, cambiar número, código y cota, unir, partir, cerrar o abrir y borrar.
- También se modifican los archivos abiertos, sin tocar el del disco. En un texto de puntos se cambian sus celdas, que se guardan desde la hoja.
- Deshacer y rehacer valen para todo lo hecho en «Editar».
- El botón «✎ Editar» de la tabla pasa a llamarse «✎ Editar tabla».

## 0.10.0 — 30/12/2026

- Dibujar: puntos, líneas y polilíneas 3D, con el ratón, con el dedo o escribiendo coordenadas. Toman la cota del punto enganchado o de la superficie.
- Perpendicular desde una línea: se elige la línea, se marca el arranque (o su distancia a un extremo) y sale hasta donde se indique o con la longitud escrita.
- Deshacer, rehacer y borrar. El navegador guarda una copia del dibujo hasta que se exporta, y ofrece recuperarla si la página se cerró.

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
