import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executarCli } from '../scripts/criar-projeto.mjs';

test('CLI usa a API real da aplicação e não aprova o próprio pedido', async contexto => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-projeto-'));
  contexto.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const arquivo = path.join(dir, 'pedido.json');
  fs.writeFileSync(arquivo, JSON.stringify({ id: 'projeto', pedido: 'Executar teste', agente: 'codex', modelo: 'teste' }));
  const chamadas = [], saida = [];
  const fetchImpl = async (url, init) => {
    chamadas.push({ url: String(url), init });
    if (new URL(url).pathname === '/') return new Response(`<meta name="koema-token" content="${'a'.repeat(64)}">`);
    return new Response(JSON.stringify({ pedido: 'confirmacao-id', resumo: 'Confirme na interface' }), { status: 428 });
  };
  const resultado = await executarCli(['executar', '--input', arquivo], { fetchImpl, saida: valor => saida.push(valor) });
  assert.equal(resultado, 2);
  assert.equal(chamadas.length, 2);
  assert.match(chamadas[1].url, /\/api\/k\/d\/projetos\/executar$/);
  assert.equal(chamadas[1].init.headers.origin, 'http://127.0.0.1:3030');
  assert.equal(chamadas.some(item => item.url.includes('confirmar/liberar')), false);
  assert.equal(JSON.parse(saida[0]).status, 428);
});

test('CLI recusa host externo antes de buscar token', async () => {
  let chamado = false;
  await assert.rejects(executarCli(['listar', '--base', 'https://fora.invalid'], {
    fetchImpl: async () => { chamado = true; }, saida() {},
  }), /127.0.0.1/);
  assert.equal(chamado, false);
});
