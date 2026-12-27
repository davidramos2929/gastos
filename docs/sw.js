// Guarda la app en el iPhone para que funcione sin conexión.
// IMPORTANTE: al cambiar cualquier archivo, sube el número de VERSION.
const VERSION = 'gastos-v15';
const ARCHIVOS = [
  './', 'index.html', 'styles.css', 'app.js', 'logic.js', 'pdf.js', 'db.js', 'bloqueo.js', 'manifest.webmanifest',
  'iconos/icono-180.png', 'iconos/icono-192.png', 'iconos/icono-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' })))));
});

// La versión nueva se activa al cerrar y volver a abrir la app.
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((nombres) => Promise.all(
    nombres.filter((n) => n.startsWith('gastos-') && n !== VERSION).map((n) => caches.delete(n)))));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION)
    .then((c) => c.match(e.request, { ignoreSearch: true }))
    .then((guardado) => guardado ?? fetch(e.request)));
});
