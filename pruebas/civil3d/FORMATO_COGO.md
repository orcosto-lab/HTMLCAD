# Puntos COGO de Civil 3D dentro del DWG (análisis de formato, 13/12/2026)

Formato deducido por análisis de archivos y comprobado con Civil 3D 2021. Fuentes: `pruebas/muestras/civil3d_prueba.dwg`
(25 COGO, AC1018) y cuatro dibujos que no se publican: A (447 COGO), B (331), C (399) y D (249).
Herramienta: LibreDWG 0.13.3 nativo, `dwgread -O JSON` (campo unknown_bits de objetos sin clase conocida).

## Dónde están los datos
- Cada AECC_COGO_POINT (entidad) solo guarda su dibujo proxy (una X de 2 líneas) y unos 60-84 bits propios: no lleva número ni coordenadas legibles.
- Todos los puntos están en un único objeto AECC_POINT_NODE (en el dibujo A, 110 345 bits).

## Estructura del AECC_POINT_NODE (sobre unknown_bits)
- bits 0-36: cabecera fija (igual en los dos archivos).
- bit 37: BL = número de puntos (447 / 25).
- 10 bits desconocidos.
- n registros seguidos, cada uno:
  - BD Este, BD Norte, BD Elevación (BD con prefijo 00 + double de 64 bits)
  - BL número de punto (01+8 bits si < 256, 00+32 bits si no)
  - 28 bits: siempre 0000100000000001000100000001 (el último registro termina distinto).
- Resultado: 447/447 y 25/25 puntos con número, E, N, Z exactos frente a Civil 3D.

## Pendiente
- Descripción (RawDescription): vacía en los dos archivos; no se ha localizado. Hace falta un DWG con descripciones.
- Probar formato 2018 (AC1032), puntos sin elevación y números grandes.
- El WASM de @mlightcad/libredwg-web 0.9.11 no expone unknown_bits: para leerlo en HTMLCAD hay que compilar un WASM propio con ese acceso, o leer el objeto de otra forma.

## Formato 2018 y descripciones (dibujo A guardado como AC1032)
- Mismos registros de 236 bits; la cuenta BL está en el bit 35 (no en el 37). Localizarla por valor = nº de entidades AECC_COGO_POINT y empezar los registros 10 bits después.
- Tras los registros: tabla de 44 bits por punto con descripción: BL nº de punto (01+8 bits) + 34 bits con un identificador de la descripción (igual para puntos con el mismo código).
- Las descripciones van como cadenas UTF-16 (BS longitud + caracteres) al final del objeto, en el mismo orden que esa tabla.
- Verificado con Civil 3D (13/12/2026): 447/447 coordenadas y números exactos y 47/47 descripciones iguales.
- Sin probar: números de punto mayores de 255 con descripción (la entrada de la tabla usaría BL de 32 bits) y descripción bruta distinta de la completa (aquí son iguales y solo se guarda una cadena).
- Dibujo B (AC1018, 331 COGO, números 1-331, Z=0, sin descripciones): 331/331 números y E/N/Z correctos (diferencia ≤ 0,05 mm, por el redondeo a 4 decimales del volcado de Civil 3D). La cuenta vuelve a estar en el bit 37: se localiza buscando el valor = nº de COGO. Los números > 255 en los registros se leen bien (76 puntos); con descripción sigue sin probar.

## Descripciones en DWG 2004 (dibujo B con códigos, 13/12/2026)
- La tabla de descripciones es la misma (BL nº de descripciones; por entrada BL nº de punto + 34 bits), pero antes de DWG 2007 cada texto va **dentro de su entrada**, justo después de los 34 bits: BS longitud (incluye el 0 final) + caracteres de 8 bits (página de códigos del dibujo). En 2007 y posteriores los textos van al final del objeto (flujo de cadenas UTF-16).
- La tabla no va en orden de número (241, 257, 1, 242, 258, 2…).
- Verificado con Civil 3D: 331/331 puntos y 36/36 descripciones en el 2004 y en su copia guardada como 2018, con números del 1 al 331 (descripciones en 1-4, 241-264 y 324-331, a los dos lados del 255).

## Textos internos y puntos sin dibujo (dibujo C, AC1032, 399 COGO, 22/12/2026)
- Cada entrada de la tabla es BL nº de punto + BL identificador del texto (34 bits porque siempre ocupa los 32). Con el bit alto (0x80000DC8, …C9, …CA) el texto está en el dibujo. **Sin él, es un texto interno de Civil 3D y el dibujo solo guarda su número**: aquí 36 puntos con 0x0200D21C, que en Civil 3D es «P». Hay 399 entradas y 363 textos.
- Comprobado de dos formas: Civil 3D muestra «P» en los 13 de esos puntos que salen en su lista (limitada a 200), y la consulta del grupo «Superficie» da exactamente sus 296 miembros solo si los 36 son «P».
- Hasta la V0.7.13 se tomaban por puntos sin descripción: era un error. Los puntos **sin** descripción no están en la tabla (dibujo D: 249 puntos, 247 entradas, 2 vacíos).
- Las entidades AECC_COGO_POINT pueden venir sin representación gráfica: solo queda el nodo.

## Dónde están los textos en DWG 2007 y posteriores
- Al final del objeto, antes de las referencias a otros objetos: cadenas seguidas (BS longitud + UTF-16), RS con su tamaño en bits (con 0x8000, otro RS delante con la parte alta) y un bit a 1.
- En el AECC_POINT_NODE del dibujo C: bit a 1 en 136227, tamaño 16864, inicio en 119347; 364 cadenas que llenan justo el hueco: una vacía (otro dato) y las 363 descripciones, en el orden de la tabla.

## Grupos de puntos (22/12/2026)
- Un AECC_POINT_PG por grupo, dueño AECC_POINT_GROUP_NODE. Tras una cabecera variable: BL recuento + un RL (32 bits) por número de punto. El grupo de todos los puntos lleva el texto `AeccImpAllPointsPG`; los demás, `AeccImpPG`.
- Entre sus textos está el usuario de Windows que lo creó: **no** es el nombre del grupo.
- El nombre está en la consulta del grupo (AECC_QUERY_STATEMENT). El grupo apunta a ella en sus referencias, que ocupan el final del objeto: dueño, estilo de etiqueta, estilo de punto, **consulta**, AECC_POINT_NODE, AECC_POINT_GROUP_NODE… (igual en los tres dibujos). Su primer texto es «Consulta de grupo de puntos - NOMBRE».
- Verificado con Civil 3D: el dibujo C tiene los grupos «Superficie» y «_Todos los puntos». Leídos también en civil3d_prueba.dwg y en el dibujo D (2004).
- El recuento no tiene posición fija: se toma la lista más larga de números distintos que cuadra con su recuento, y se quitan los que ya no están en el dibujo.
- Sin probar: grupos renombrados después de crearse y Civil 3D en otro idioma.
- V0.11.0 (31/12/2026): en los que escriben las versiones recientes de Civil 3D, a la lista le siguen 2 bits a 0, BD 0 y la extensión de sus puntos (3 BD mínimos y 3 BD máximos; 1e20 y -1e20 si está vacío). Con eso se localiza la lista exacta, también con uno o ningún punto. Si no aparece, se usa lo de antes.
- Las últimas referencias son siempre consulta, AECC_POINT_NODE, AECC_POINT_GROUP_NODE, ajustes y dos vacías. Buscar solo «la que es una consulta» confundía grupos cuando hay muchas seguidas.
- La regla: en 2007 y posteriores, los textos de la consulta son título, uno vacío, los valores («CP*», «R»…) y los nodos (`AeccQueryNodePARENS`, `…OR`, `…EQ`, `…ATTRID`, `…CONST`; otros en las reglas con exclusiones, tramos o a medida). HTMLCAD da la regla por buena si, aplicada a las descripciones, da los miembros guardados. Visto en el dibujo C: «Superficie» es `CP*, R, P, V, BIO`, con 296 puntos.

## Validación en HTMLCAD (V0.4.5)
- Un registro solo vale si sus 16 primeros bits tras el número son la marca `0000100000000001` (vista en los 5 DWG), sus coordenadas son finitas y su número no se repite. Si falla uno, el nodo no se usa y los puntos se reconstruyen desde su dibujo.
- La cuenta de puntos se busca entre los BL de los bits 16 a 80; se prueban primero los que valen lo mismo que el nº de entidades AECC_COGO_POINT, y luego los demás.
- Descripciones: dos entradas con el mismo identificador de 34 bits deben tener el mismo texto; si no, se descartan todas con aviso.
- Cada punto del nodo se compara con el centro de su cruz dibujada: a más de 1 cm, se desecha y se reconstruye.

## Límites sin probar
- Puntos COGO sin elevación (Z vacía): no hay ningún DWG de prueba; no se sabe cómo la guarda el nodo.
- COGO dentro de bloques: el nodo da coordenadas del dibujo, sin la transformación del bloque; la comparación con la cruz lo detectaría y reconstruiría el punto.
- Descripción bruta distinta de la completa (solo se guarda una cadena en los dibujos probados).

## Listas entre los puntos y las descripciones (V0.9.0, 28/12/2026)

- Lo que va entre los registros y la tabla de descripciones, según la documentación de acadrust (`docs/civil-write.md`, `cogo.rs`) y comprobado con los dibujos de prueba. Los «28 bits» de cada registro son la marca (BS, 18 bits) y el BL 1 con que empieza el siguiente; tras el último punto hay cinco listas, casi siempre vacías (BL 0, 2 bits):
  1. BL n, n × BL número: puntos con estilo propio.
  2. BL n, n × BL número: puntos con etiqueta propia.
  3. BL n, n × { BL número, BL identificador }: formatos de descripción (clave que encajó con el punto).
  4. BL n, n × { BL número, BL identificador }: nombres de punto.
  5. BL n, n × { BL identificador, BL número }: otra vez los nombres.
- En 2007 y posteriores los textos siguen ese orden: una cadena vacía, formatos, nombres, nombres otra vez y descripciones. Detrás pueden ir los de las propiedades de usuario.
- Hasta la V0.8.2 se suponía que las cinco estaban vacías: con algún nombre, estilo o formato se perdían las descripciones o se daba un aviso falso.
- Un punto sin cota se guarda con -1e20. Comprobado solo con puntos escritos por acadrust, no con uno hecho en Civil 3D.
- Un punto bloqueado o con otra opción propia cambia la marca, y HTMLCAD no lo reconoce todavía.
