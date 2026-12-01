// NAV3 · roda DENTRO do contêiner sem rede. O SELinux nega o contêiner conectar a um socket criado pelo host (EACCES medido), mas o host PODE conectar a um socket criado aqui dentro.
// Então o sentido do túnel é invertido: o host mantém conexões OCIOSAS até `pool.sock`; cada conexão do navegador em 127.0.0.1:<porta> pega uma ociosa e é repassada ao proxy do host.
import net from 'node:net';
import fs from 'node:fs';
const [porta, pool] = process.argv.slice(2), ociosas = [];
try { fs.unlinkSync(pool); } catch { /* não existia */ }
net.createServer((h) => { ociosas.push(h); const sai = () => { const i = ociosas.indexOf(h); if (i >= 0) ociosas.splice(i, 1); }; h.on('close', sai); h.on('error', sai); }).listen(pool, () => fs.chmodSync(pool, 0o600));
net.createServer(async (c) => {
  let h = null; const fim = Date.now() + 4000;
  while (!h && Date.now() < fim) { h = ociosas.shift() ?? null; if (!h) await new Promise((r) => setTimeout(r, 25)); if (h && h.destroyed) h = null; }
  if (!h) return c.destroy();
  h.removeAllListeners('close'); h.removeAllListeners('error');
  c.pipe(h); h.pipe(c); c.on('error', () => h.destroy()); h.on('error', () => c.destroy()); c.on('close', () => h.destroy()); h.on('close', () => c.destroy());
}).listen(Number(porta), '127.0.0.1');
