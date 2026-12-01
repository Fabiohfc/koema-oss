// As páginas da Koema carregam credenciais da sessão e são sempre buscadas na rede.
const CACHE_ANTIGO = 'koema-canvas-v2';

self.addEventListener('install', (evento) => {
 evento.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (evento) => {
 evento.waitUntil(caches.delete(CACHE_ANTIGO).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (evento) => {
 const pedido = evento.request;
 if (pedido.mode !== 'navigate' || new URL(pedido.url).origin !== self.location.origin) return;
 evento.respondWith(fetch(pedido).catch(() => new Response(
  '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Koema</title><h1>Sem conexão com a Koema</h1><p>Confira a conexão com o computador e recarregue esta página.</p></html>',
  { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
 )));
});
