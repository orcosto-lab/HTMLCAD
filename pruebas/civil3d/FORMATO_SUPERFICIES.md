# Superficies TIN de Civil 3D dentro del DWG (22/12/2026)

Fuentes: pruebas/muestras/civil3d_prueba.dwg (AC1018) y dos dibujos (AC1032) que no se publican: C y E.
Verdad de referencia: los triángulos que Civil 3D deja dibujados en esos mismos archivos (los tres los dibujan).
Todo está en la entidad AECC_TIN_SURFACE (unknown_bits). Lector: `fuente/src/lectores/superficies.js`.

## Estructura
- Nombre y descripción: antes de DWG 2007, dos cadenas seguidas cuya segunda acaba 135 bits antes de los vértices. En 2007 y posteriores, en el flujo de textos: … nombre, descripción, otro dato (vacío).
- Vértices, 256 bits cada uno: int32 marca, int32 un triángulo que lo toca, double x, y, z (sin prefijo). Marca (byte bajo): 0x40 en los 4 primeros, 0x80 en los de puntos y 0 en los que añade un contorno; los otros bytes de los 4 primeros no significan nada.
- Los 4 primeros son esquinas auxiliares: un rectángulo mayor que la superficie, los dos de abajo con la cota mínima y los de arriba con la máxima.
- **No hay recuento de vértices**: acaban donde empieza la tabla de triángulos.
- BL número de triángulos, y cada uno en 256 bits: 3 int32 vértices, 3 int32 triángulos vecinos (-1 = ninguno), int32 marca, int32 -1.
- Marca del triángulo: 1 = no visible (los que tocan las esquinas auxiliares); **8, 16 y 32 = los lados 1-2, 2-3 y 3-1 son de una línea de rotura**.

## Comprobado
| DWG | Vértices | Triángulos | Visibles = dibujados | Aristas de rotura (iguales en los dos triángulos) |
|---|---|---|---|---|
| civil3d_prueba (2004) | 25 | 52 | 32 | — |
| C (2018) | 304 | 610 | 583 | 187 |
| E (2018) | 171 | 344 | 311 | 159 (158 dibujadas como línea) |
| La misma, sin triángulos (2004) | 171 | 344 | 311 (el estilo no dibuja nada; iguales al original) | igual |
| La misma, con curvas y un contorno que oculta (2004) | 182 | 366 | 324 (el estilo solo dibuja curvas) | igual |

Contorno que oculta: Civil 3D vuelve a triangular siguiendo su borde (añade 11 vértices, con marca 0) y marca con 1 los 9 triángulos de dentro. El área baja de 1951,26 a 1936,48 m²: los 14,78 m² de la polilínea del contorno.

## Cómo se usa en HTMLCAD (V0.8.1)
- Los triángulos salen de estos datos y no del dibujo; las curvas, el borde y las etiquetas dibujadas se conservan en su capa.
- Si el estilo también dibuja triángulos y cubren menos área en planta (más de un 0,1 %), se avisa: Civil 3D oculta una parte.
- Las marcas de línea de rotura no se usan todavía.

## Sin probar
- Contornos exteriores y de mostrar, máscaras, triángulos o vértices borrados a mano, superficies de volumen (AECC_TIN_VOLUME_SURFACE) y de rejilla (no se leen), y DWG de 2000, 2007, 2010 y 2013.
