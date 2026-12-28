# libredwg-web: compilación propia para HTMLCAD

`libredwg-web.wasm` y `libredwg-web.js` son una compilación de **libredwg-web 0.9.11** (mlightcad, GPL-3.0,
https://github.com/mlightcad/libredwg-web, etiqueta `v0.9.11`, commit 857217d), sin cambios en LibreDWG.
Solo se añade `binding_htmlcad.cpp` a `bindings/javascript/embind/`: la función `dwg_object_get_unknown_bits(obj)`,
que devuelve `{ numbits, data }` con los bits sin decodificar de un objeto de clase desconocida.
HTMLCAD la usa para leer los puntos COGO de Civil 3D (lectores/cogo.js). La conversión DWG → DXF es idéntica
a la del paquete original (comprobado byte a byte con 4 DWG, 13/12/2026).

Compilado con Emscripten 7.0.5 en Linux, siguiendo los scripts del paquete:

```sh
git clone https://github.com/mlightcad/libredwg-web.git && cd libredwg-web && git checkout v0.9.11
cp <HTMLCAD>/fuente/vendor/libredwg-web/binding_htmlcad.cpp bindings/javascript/embind/
sh ./autogen.sh
mkdir build-wasm && cd build-wasm
emconfigure ../configure CFLAGS="-O2 -sUSE_ZLIB=1 -DNDEBUG" CC=emcc --enable-release --disable-docs \
  --disable-python --disable-bindings --disable-shared --disable-json
emmake make -C src
cd ../bindings/javascript && npm install && node script/build-wasm.mjs   # con em++ como enlazador (emcc → em++)
cp ../../build-wasm/libredwg-web.{js,wasm} <HTMLCAD>/fuente/vendor/libredwg-web/
```

Notas: el enlace falla con `emcc` por símbolos de C++ (typeinfo); se resolvió llamando a `em++` en su lugar.
El puerto zlib de Emscripten 7 se descargó del archivo de versión de GitHub (zlib-1.4.tar.gz).

Además, en `bindings/javascript/script/build-wasm.mjs` se añadió al enlace
`-sINCOMING_MODULE_JS_API=wasmBinary,locateFile,print,printErr,instantiateWasm,onRuntimeInitialized,preRun,postRun,noInitialRun,onAbort`:
Emscripten 7 ya no acepta por defecto `wasmBinary`, y HTMLCAD pasa los bytes del WASM así (sin él, el navegador intenta descargar el .wasm y falla).

## Parche del script de enlace y huellas (V0.4.5, 13/12/2026)

- `build-wasm.patch`: los dos cambios anteriores sobre `bindings/javascript/script/build-wasm.mjs` de la etiqueta `v0.9.11`
  (`em++` como enlazador y `-sINCOMING_MODULE_JS_API=…`). Se aplica con `git apply` en la raíz de libredwg-web.
  Se ha reconstruido a partir de esta descripción y del script original; no se ha vuelto a compilar el WASM con él.
- SHA-256 de los archivos usados en HTMLCAD (para comprobar que no han cambiado):
  - `libredwg-web.wasm`: `a60c267ff8bfe25a296649d294a39d18677c14a547a96aa7eb11671fe58adadf` (V0.8.2; hasta la V0.8.1: `37d77ce072af878004646388f2cfbdbeda9b58a56e489dd644cc8f88f856a833`
  - `libredwg-web.js`: `237c10283d80045a24751ff6ff45d39c00ee4205be52a1fd420640d3145c7a6c`
- Licencia: LibreDWG y libredwg-web son GPL-3.0 (ver `LICENSE` en esta carpeta). Esta compilación está modificada (función añadida y cambios de enlace);
  el código de los cambios es este directorio, y se cita en «Acerca de» de HTMLCAD.

## Memoria inicial (V0.8.2, 28/12/2026)

El WASM reservaba 1 GB al arrancar, que en un iPhone puede no estar disponible. Ahora empieza con 64 MB y crece si hace falta (el máximo, 4 GB, no cambia).
No se ha vuelto a compilar: solo se han cambiado los 3 bytes del mínimo en la sección de memoria del `.wasm` (de 16384 a 1024 páginas de 64 KB).
Al compilarlo de nuevo, dar al enlace `-sINITIAL_MEMORY=67108864` para obtener lo mismo.
