// NAV3 · roda DENTRO do contêiner sem rede: escuta num socket Unix (bind-mount da pasta run) e repassa ao 127.0.0.1:<porta> do Steel (API + visualização ao vivo).
import net from 'node:net';
import fs from 'node:fs';
const [sock, porta] = process.argv.slice(2);
try { fs.unlinkSync(sock); } catch { /* não existia */ }
net.createServer((c) => { const u = net.connect(Number(porta), '127.0.0.1'); c.pipe(u); u.pipe(c); c.on('error', () => u.destroy()); u.on('error', () => c.destroy()); }).listen(sock, () => fs.chmodSync(sock, 0o600));
