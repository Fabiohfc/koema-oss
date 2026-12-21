// Missão s_668d (03/12, turno 66): o cartão guardava o token do clique sem idade; ele vence em 2 min no servidor, e o clique
// seguinte reenviava o token vencido ("confirmação inválida, vencida ou já usada") até o prazo do cartão acabar.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test, after } from 'node:test';
import { build } from 'esbuild';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cartao-token-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('token do cartão guardado há mais de TOKEN_CARTAO_MS é trocado por um novo', async (t) => {
  const alvo = path.join(dir, 'conversas.cjs');
  await build({ entryPoints: [fileURLToPath(new URL('../src/v2/conversas.ts', import.meta.url))], bundle: true, outfile: alvo, platform: 'node', format: 'cjs', logLevel: 'silent' });
  globalThis.window = { addEventListener() {}, setTimeout, clearTimeout, localStorage: { getItem: () => null }, location: { hash: '#/conversa' } };
  globalThis.document = { querySelector: () => null };
  globalThis.location = { href: 'http://127.0.0.1:24664/' };
  const { respondeAprovacao, TOKEN_CARTAO_MS } = createRequire(import.meta.url)(alvo);
  let liberados = 0; const enviados = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url), corpo = init?.body ? JSON.parse(init.body) : {};
    if (u.includes('liberar')) return Response.json({ token: `cf_${++liberados}`, vale_ms: 120000 });
    if (u.endsWith('/aprovacao/responder')) { enviados.push(corpo.texto); return Response.json({ resumo: 'regra' }, { status: 428 }); } // prévia do "Sempre": o token fica guardado
    return Response.json({}, { status: 404 });
  };
  let agora = 1_000_000; t.mock.method(Date, 'now', () => agora);
  const a = { id: 'a_1', pedido: 'p_1', texto: 'cmd' };
  await respondeAprovacao(a, 'sempre');
  await respondeAprovacao(a, 'sempre');
  assert.deepEqual(enviados, ['cf_1', 'cf_1'], 'token novo é reaproveitado dentro do prazo');
  agora += TOKEN_CARTAO_MS + 1;
  await respondeAprovacao(a, 'sempre');
  assert.equal(enviados.at(-1), 'cf_2', 'token velho não volta ao servidor');
  assert.equal(liberados, 2);
});
