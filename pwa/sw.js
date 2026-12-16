// Acceso directo: la app se abre aunque no haya señal. Siempre busca primero la versión nueva en internet;
// si no hay conexión, usa la última guardada. Los datos no pasan por acá (van a la cuenta, en la nube).
const CACHE = 'app-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith(fetch(r).then((res) => {
    if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put(r, copia)); }
    return res;
  }).catch(() => caches.match(r).then((m) => m || caches.match('/'))));
});
