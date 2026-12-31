# Escritor de DWG de HTMLCAD

`escritor-dwg.wasm` escribe un DWG 2018 (AC1032) nuevo, con líneas, arcos, círculos y puntos normales, en bloque o COGO de Civil 3D con sus grupos de puntos. Es un programa
pequeño en Rust (`src/lib.rs`, donde está descrito el formato en que recibe el dibujo) sobre **acadrust** 0.7.0
(MPL-2.0, https://github.com/hakanaktt/acadrust), fijado en el commit `5f6815864f8ad59932ea0b7471e2f8e17a231fed` y sin cambios.
Lo llama `fuente/src/escritores/dwg.js`.

Lo que acadrust no escribe se añade aparte: `src/ajustes.rs`, los ajustes generales del dibujo que Civil 3D comprueba con REVISION, y
`src/estilo.rs`, el estilo propio de los puntos COGO (aspa y etiqueta, con su nombre) y la cota en metros, y `src/imagen.rs`, el dibujo
ya hecho de cada punto COGO, que muestran los programas que no saben crear la etiqueta.

- Solo importa `env.ahora` (milisegundos desde 1970), para las fechas del dibujo. No usa red ni archivos.
- `web-time/` sustituye a la biblioteca del mismo nombre, que obligaría a usar wasm-bindgen: solo da la hora.
- En el HTML único va dentro, como los demás módulos. En la versión web es un archivo aparte (`escritor-dwg-HUELLA.bin`, en gzip):
  no pesa al abrir la página, y la copia para usar sin cobertura lo descarga por detrás.

## Compilar

Con Rust 1.100.1 y el destino `wasm32-unknown-unknown`:

```sh
rustup target add wasm32-unknown-unknown
sh compilar.sh
```

`Cargo.lock` fija todas las versiones. SHA-256 del WASM usado:
`847003c8335da709bd3182fec6031858ab56f710c6a6da5173eaa2015be7d754`

## Licencias

El programa es AGPL-3.0 o posterior, como HTMLCAD. acadrust es MPL-2.0 (`LICENSE-MPL-2.0`); su código está en la dirección de arriba.
Las demás bibliotecas que entran en el WASM son MIT, Apache-2.0, BSD-3-Clause, Zlib, 0BSD o Unlicense; la lista exacta está en `Cargo.lock`.
