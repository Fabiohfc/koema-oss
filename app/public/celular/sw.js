// D1043 · o app do celular abre sem rede: a casca (página, estilo, código e núcleo) vem da rede quando houver e do cache quando não.
// Os dados não passam por aqui: moram no IndexedDB do aparelho. /hub/ (sincronização) nunca é guardado.
const CACHE = 'koema-celular-v1';
const CASCA = ['/celular/', '/celular/index.html', '/celular/app.js', '/celular/estilo.css', '/celular/nucleo.mjs', '/celular/manifest.webmanifest', '/icone-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CASCA)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('koema-celular-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !CASCA.includes(u.pathname)) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); void caches.open(CACHE).then((x) => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request).then((r) => r || caches.match('/celular/index.html'))));
});
