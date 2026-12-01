// Onda 26: a ponte fala com o Chrome por WebSocket mesmo sem o pacote `ws` (o app instalado não tem pasta de pacotes ao lado da ponte).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { classeWebSocket } from '../servidor/comum_ws.mjs';

const semPacote = () => Promise.reject(new Error('Cannot find package ws'));
// servidor de eco mínimo (RFC 6455, quadros de texto curtos), só com o Node
const abertos = new Set();
function eco() {
  const s = http.createServer();
  s.on('upgrade', (req, sock) => { abertos.add(sock);
    const chave = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${chave}\r\n\r\n`);
    sock.on('data', (b) => { if ((b[0] & 0x0f) !== 1) return; const n = b[1] & 0x7f, m = b.subarray(2, 6), d = Buffer.from(b.subarray(6, 6 + n).map((x, i) => x ^ m[i % 4])); sock.write(Buffer.concat([Buffer.from([0x81, d.length]), d])); });
    sock.on('error', () => {});
  });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s)));
}

test('sem o pacote ws, a classe vem do WebSocket do Node e conversa de verdade (open, message, close)', async () => {
  const srv = await eco(), W = await classeWebSocket({ importar: semPacote });
  assert.ok(W, 'há WebSocket embutido neste Node');
  const recebido = await new Promise((ok, falha) => {
    const ws = new W(`ws://127.0.0.1:${srv.address().port}/`);
    ws.on('error', falha); ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.enable' })));
    ws.on('message', (raw) => { ws.close(); ok(JSON.parse(String(raw))); });
  });
  assert.deepEqual(recebido, { id: 1, method: 'Runtime.enable' });
  for (const s of abertos) s.destroy(); srv.close(); // o soquete promovido não fecha sozinho: sem isto o teste fica pendurado
});
test('sem pacote e sem embutido devolve null (quem chama explica); erro de conexão chega em on("error")', async () => {
  assert.equal(await classeWebSocket({ importar: semPacote, nativo: null }), null);
  const W = await classeWebSocket({ importar: semPacote });
  await assert.rejects(new Promise((ok, falha) => { const ws = new W('ws://127.0.0.1:9/'); ws.on('error', (e) => falha(e instanceof Error ? e : new Error(String(e)))); ws.on('open', ok); }));
});
test('os dois lugares que falavam com o pacote ws agora passam pelo ajudante', async () => {
  const fs = await import('node:fs');
  for (const f of ['servidor/navegador/navegador.mjs', 'servidor/design/exportar.mjs']) { const t = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'); assert.ok(!/import\('ws'\)/.test(t) && /classeWebSocket\(\)/.test(t), f); }
});
