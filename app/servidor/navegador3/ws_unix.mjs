// NAV3 · WebSocket por socket Unix (CDP do Steel sem porta TCP no host). Cliente mínimo (RFC 6455: texto, ping/pong, fechar, fragmentos, máscara do cliente) e servidor de teste.
import net from 'node:net';
import crypto from 'node:crypto';
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function quadro(op, payload, mascarar) {
  const n = payload.length, cab = [0x80 | op];
  if (n < 126) cab.push((mascarar ? 0x80 : 0) | n); else if (n < 65536) cab.push((mascarar ? 0x80 : 0) | 126, n >> 8, n & 255);
  else { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); cab.push((mascarar ? 0x80 : 0) | 127, ...b); }
  if (!mascarar) return Buffer.concat([Buffer.from(cab), payload]);
  const m = crypto.randomBytes(4), out = Buffer.from(payload); for (let i = 0; i < n; i++) out[i] ^= m[i & 3];
  return Buffer.concat([Buffer.from(cab), m, out]);
}
function leitor(aoMensagem, aoOp) {
  let buf = Buffer.alloc(0), frag = [];
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0, op = buf[0] & 15, mask = (buf[1] & 0x80) !== 0; let n = buf[1] & 127, i = 2;
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); i = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); i = 10; }
      if (buf.length < i + (mask ? 4 : 0) + n) return;
      let dados = buf.subarray(i + (mask ? 4 : 0), i + (mask ? 4 : 0) + n);
      if (mask) { const m = buf.subarray(i, i + 4); dados = Buffer.from(dados); for (let k = 0; k < dados.length; k++) dados[k] ^= m[k & 3]; }
      buf = buf.subarray(i + (mask ? 4 : 0) + n);
      if (op >= 8) { aoOp(op, dados); continue; }
      frag.push(dados); if (fin) { const todo = Buffer.concat(frag); frag = []; aoMensagem(todo.toString('utf8')); }
    }
  };
}
export function conectarWsUnix({ socketPath, caminho = '/', timeoutMs = 8000 }) {
  return new Promise((ok, falha) => {
    const s = net.connect(socketPath), chave = crypto.randomBytes(16).toString('base64'), ouvintes = { message: [], close: [], error: [] };
    const emite = (e, v) => ouvintes[e].forEach((f) => f(v));
    const t = setTimeout(() => { s.destroy(); falha(new Error('WS: timeout')); }, timeoutMs);
    let aberto = false, cabeca = Buffer.alloc(0);
    const le = leitor((m) => emite('message', m), (op, d) => { if (op === 9) s.write(quadro(10, d, true)); else if (op === 8) { s.end(quadro(8, Buffer.alloc(0), true)); } });
    s.on('connect', () => s.write(`GET ${caminho} HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${chave}\r\nSec-WebSocket-Version: 13\r\n\r\n`));
    s.on('data', (c) => {
      if (aberto) return le(c);
      cabeca = Buffer.concat([cabeca, c]); const fim = cabeca.indexOf('\r\n\r\n'); if (fim < 0) return;
      const h = cabeca.subarray(0, fim).toString();
      if (!/^HTTP\/1\.1 101/.test(h)) { clearTimeout(t); s.destroy(); return falha(new Error('WS: handshake recusado: ' + h.split('\r\n')[0])); }
      const esperado = crypto.createHash('sha1').update(chave + GUID).digest('base64');
      if (!h.includes(esperado)) { clearTimeout(t); s.destroy(); return falha(new Error('WS: Sec-WebSocket-Accept inválido')); }
      aberto = true; clearTimeout(t); const resto = cabeca.subarray(fim + 4); cabeca = Buffer.alloc(0);
      ok({ on(e, f) { ouvintes[e]?.push(f); return this; }, send: (txt) => s.write(quadro(1, Buffer.from(txt, 'utf8'), true)), close: () => { try { s.end(quadro(8, Buffer.alloc(0), true)); } catch { /* fechado */ } } });
      if (resto.length) le(resto);
    });
    s.on('error', (e) => { clearTimeout(t); if (!aberto) falha(e); else emite('error', e); });
    s.on('close', () => emite('close'));
  });
}
/** Servidor mínimo (teste): responde a cada mensagem de texto com `resp(...)`. */
export function servidorWsUnix(caminho, aoMensagem) {
  return new Promise((ok) => {
    const srv = net.createServer((s) => {
      let cab = Buffer.alloc(0), aberto = false; let le;
      s.on('data', (c) => {
        if (aberto) return le(c);
        cab = Buffer.concat([cab, c]); const fim = cab.indexOf('\r\n\r\n'); if (fim < 0) return;
        const k = /Sec-WebSocket-Key: (.+)\r\n/i.exec(cab.toString())[1].trim();
        s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(k + GUID).digest('base64')}\r\n\r\n`);
        aberto = true; le = leitor((m) => aoMensagem(m, (r) => s.write(quadro(1, Buffer.from(r, 'utf8'), false))), () => {});
        const resto = cab.subarray(fim + 4); if (resto.length) le(resto);
      });
      s.on('error', () => {});
    });
    srv.listen(caminho, () => ok({ fechar: () => srv.close() }));
  });
}
