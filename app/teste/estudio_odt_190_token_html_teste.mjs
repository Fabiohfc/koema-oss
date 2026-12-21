// OD190 · substituição HTML do token e comparação de cabeçalho por bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS = ["x$'y-tok", 'x$`y-tok', 'x$&y', 'a$$b'];

async function portaLivre() {
  const servidor = net.createServer();
  await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve));
  const { port } = servidor.address();
  await new Promise(resolve => servidor.close(resolve));
  return port;
}

function metaToken(html) {
  const valor = /<meta name="koema-token" content="([^"]*)"\s*\/>/.exec(html)?.[1];
  assert.ok(valor, 'meta de token presente');
  return valor.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

async function respostaComByteNaoAscii(porta) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(porta, '127.0.0.1');
    const partes = [];
    socket.on('data', parte => partes.push(parte));
    socket.once('error', reject);
    socket.once('close', () => resolve(Buffer.concat(partes).toString('latin1')));
    socket.once('connect', () => socket.write(Buffer.concat([
      Buffer.from(`GET /api/k/estudio/projetos HTTP/1.1\r\nHost: 127.0.0.1:${porta}\r\nx-koema-token: `),
      Buffer.from([0xff]), Buffer.from('\r\nConnection: close\r\n\r\n'),
    ])));
  });
}

test('OD190 · quatro tokens com cifrão chegam idênticos ao meta e autenticam /api/k', { timeout: 90_000 }, async () => {
  for (const [indice, token] of TOKENS.entries()) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'od190-token-'));
    const dist = path.join(tmp, 'dist');
    fs.mkdirSync(dist);
    fs.mkdirSync(path.join(tmp, 'home'));
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><meta name="koema-token" content="__KOEMA_TOKEN__" />');
    const porta = await portaLivre();
    assert.notEqual(porta, 3030);
    const env = {
      ...process.env,
      HOME: path.join(tmp, 'home'),
      KOEMA_UI_DADOS: path.join(tmp, 'dados'),
      KOEMA_UI_DIST: dist,
      KOEMA_UI_TOKEN: token,
      KOEMA_UI_VOZ_INDISPONIVEL: '1',
      KOEMA_UI_SEM_GPU: '1',
    };
    for (const nome of ['OD_DAEMON_URL', 'OPEN_DESIGN_RUN_ID', 'OD_TOOL_TOKEN', 'OD_BIND_HOST']) delete env[nome];
    let cli;
    let saida = '', erro = '';
    try {
      cli = spawn(process.execPath, [path.join(RAIZ, 'scripts/koema-estudio.mjs'), '--host', '127.0.0.1', '--port', String(porta), '--no-open'], { env });
      cli.stdout.on('data', parte => { saida += parte; });
      cli.stderr.on('data', parte => { erro += parte; });
      await new Promise((resolve, reject) => {
        const limite = setTimeout(() => reject(new Error(`servidor não iniciou: ${saida} ${erro}`)), 15_000);
        cli.stdout.on('data', parte => {
          if (saida.includes(`Estúdio em http://127.0.0.1:${porta}`)) { clearTimeout(limite); resolve(); }
        });
        cli.once('exit', codigo => { clearTimeout(limite); reject(new Error(`CLI saiu ${codigo}: ${saida} ${erro}`)); });
      });
      const base = `http://127.0.0.1:${porta}`;
      const html = await (await fetch(`${base}/`)).text();
      assert.equal(metaToken(html), token, `meta idêntico para variante ${indice + 1}`);
      const api = await fetch(`${base}/api/k/estudio/projetos`, { headers: { 'x-koema-token': token } });
      assert.equal(api.status, 200, `API autenticada para variante ${indice + 1}`);
      if (indice === 0) {
        const resposta = await respostaComByteNaoAscii(porta);
        assert.match(resposta, /^HTTP\/1\.1 (401|403)\b/, 'cabeçalho não ASCII recebe recusa, nunca 500');
      }
    } finally {
      if (cli && cli.exitCode === null && cli.signalCode === null) {
        cli.kill('SIGTERM');
        await new Promise(resolve => cli.once('exit', resolve));
      }
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
});
