// Módulos pesados incrustados en el HTML como bloques inertes:
//   <script type="application/x-htmlcad-modulo" id="mod-NOMBRE" data-tam="BYTES">BASE64 de los datos en gzip</script>
// El navegador no ejecuta ese tipo de script, así que el bloque no cuesta nada al arrancar salvo leerlo.
// En la versión web, un módulo puede ir en un archivo aparte (data-archivo), que se pide la primera vez que hace falta.
// cargarModulo() lo decodifica y descomprime la primera vez que hace falta y guarda el resultado.

const cache = new Map();

const domListo = () => (document.readyState === 'loading'
  ? new Promise((ok) => document.addEventListener('DOMContentLoaded', ok, { once: true }))
  : Promise.resolve());

function base64ABytes(b64) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(b64);
  const bin = atob(b64), n = bin.length, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function descargar(archivo) {
  let r = null;
  try { r = await fetch(archivo); } catch { /* sin conexión */ }
  if (!r?.ok) throw new Error('No se ha podido descargar una parte del programa. Comprueba la conexión y prueba otra vez.');
  return new Uint8Array(await r.arrayBuffer());
}

/** Lista de módulos incrustados: [{ id, tam }] */
export function listarModulos() {
  return [...document.querySelectorAll('script[type="application/x-htmlcad-modulo"]')]
    .map((el) => ({ id: el.id.replace(/^mod-/, ''), tam: +el.dataset.tam || 0 }));
}

/** Devuelve los bytes (Uint8Array) del módulo `id`, descomprimidos. */
export function cargarModulo(id) {
  if (!cache.has(id)) {
    cache.set(id, (async () => {
      await domListo();
      const el = document.getElementById('mod-' + id);
      if (!el) throw new Error(`Este HTML no incluye el módulo «${id}».`);
      let comprimido;
      if (el.dataset.archivo) comprimido = await descargar(el.dataset.archivo);
      else {
        comprimido = base64ABytes(el.textContent.trim());
        el.remove(); // libera la cadena base64 (puede ocupar decenas de MB)
      }
      const flujo = new Blob([comprimido]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Uint8Array(await new Response(flujo).arrayBuffer());
    })());
    cache.get(id).catch(() => cache.delete(id));
  }
  return cache.get(id);
}
