// Gateway de mentira (rodada 10): responde só as duas leituras que a tela repassa (/api/status e /api/plugins), com dados inventados.
// Existe para o ensaio não tocar no gateway de verdade (:3000). GW_PORTA (padrão 3065) · GW_BRAIN (padrão "disconnected").
import http from 'node:http';
http.createServer((req, res) => {
  console.log(req.method, req.url); // o teste lê este registro para provar que /api/whatsapp/reset nunca é pedido
  const ok = (d) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
  if (req.url === '/api/status') return ok({ gateway: 'online', brain: process.env.GW_BRAIN || 'disconnected', whatsapp: 'disconnected', canvasSockets: 0 });
  if (req.url === '/api/plugins') return ok({ plugins: [
    { name: 'Integração de ensaio A', kind: 'serviço inventado', port: 7001, up: true, version: '1.2.3' },
    { name: 'Integração de ensaio B', kind: 'canal inventado', port: null, up: false, version: null },
    { name: 'Integração de ensaio C', kind: 'painel inventado', port: 7003, up: true, version: null }] });
  res.writeHead(404); res.end('{}');
}).listen(Number(process.env.GW_PORTA || 3065), '127.0.0.1');
