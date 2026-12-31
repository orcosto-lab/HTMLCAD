// Copia de HTMLCAD en el dispositivo, para abrirlo sin cobertura. construir.mjs pone la huella y la lista de archivos.
// No guarda nada más: los mapas de fondo y el Catastro van siempre a la red, y los dibujos no pasan por aquí.
const PREFIJO = 'htmlcad-web-', COPIA = PREFIJO + '0.10.4-e2bf6f122d63', ARCHIVOS = ["index.html","escritor-dwg-2025b644.bin","manifest.webmanifest","icono-180.png","icono-192.png","icono-512.png"];

// cache: 'reload' para no guardar una mezcla con lo que el navegador tuviera de la versión anterior
self.addEventListener('install', (e) => e.waitUntil(caches.open(COPIA).then((c) => c.addAll(ARCHIVOS.map((f) => new Request(f, { cache: 'reload' }))))));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const n of await caches.keys()) if (n.startsWith(PREFIJO) && n !== COPIA) await caches.delete(n);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), base = new URL('./', self.location).pathname;
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || !u.pathname.startsWith(base)) return;
  const f = u.pathname.slice(base.length) || 'index.html';
  if (!ARCHIVOS.includes(f)) return;
  e.respondWith(caches.open(COPIA).then((c) => c.match(f)).then((r) => r || fetch(e.request)));
});
