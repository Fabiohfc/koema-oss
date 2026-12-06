// D1027 · esforço por assinatura: o nível da conversa vai ao programa (claude --effort, codex model_reasoning_effort) e o que o
// codex diz ter usado ("reasoning effort: low" no começo do stderr) volta como observado no fim do passo. Rodar: node --test teste/d1027_esforco_assinatura_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { FAMILIAS, esforcoObservado } from '../servidor/assinaturas/tabela.mjs';
import { motorAssinatura } from '../servidor/assinaturas/motor.mjs';

test('args: esforço entra só quando pedido', () => {
  const c = FAMILIAS.claude.args(undefined, 's', { esforco: 'high' }), x = FAMILIAS.codex.args(undefined, 's', { esforco: 'low' });
  assert.equal(c[c.indexOf('--effort') + 1], 'high');
  assert.ok(x.includes('model_reasoning_effort=low') && x[x.indexOf('model_reasoning_effort=low') - 1] === '-c');
  assert.ok(!FAMILIAS.claude.args(undefined, 's', {}).includes('--effort'));
  assert.ok(!FAMILIAS.codex.args(undefined, 's', {}).some((a) => a.startsWith('model_reasoning_effort')));
});

test('observado: lê o cabeçalho do codex; claude e lixo não inventam', () => {
  assert.deepEqual(esforcoObservado('codex', 'OpenAI Codex\nmodel: x\nreasoning effort: medium\n'), { nivel: 'medio', valor: 'medium' });
  assert.equal(esforcoObservado('codex', 'reasoning effort: none\n'), null);
  assert.equal(esforcoObservado('codex', ''), null);
  assert.equal(esforcoObservado('claude', 'reasoning effort: high\n'), null);
});

test('motor: o fim do passo leva o esforço pedido e o observado; sem esforço, nada', async () => {
  const pedidos = [];
  const assinaturas = { async *fluxo(corpo, { medida }) { pedidos.push(corpo); if (medida) medida.esforco = corpo.esforco ? { preferencia: corpo.esforco, solicitado: { nivel: 'baixo', valor: 'low' }, observado: { nivel: 'baixo', valor: 'low' } } : null; yield JSON.stringify({ texto: 'ok', chamadas: [] }); } };
  const roda = async (esforco) => { const partes = []; for await (const p of motorAssinatura({ assinaturas, assinatura: 'codex', sessao: 's1', esforco })({ mensagens: [{ role: 'user', content: 'oi' }] })) partes.push(p); return partes.at(-1); };
  const fim = await roda('baixo');
  assert.equal(pedidos[0].esforco, 'baixo');
  assert.deepEqual(fim.esforco, { adaptador: 'assinatura', modelo: 'codex', preferencia: 'baixo', solicitado: { nivel: 'baixo', valor: 'low' }, observado: { nivel: 'baixo', valor: 'low' } });
  const sem = await roda(null);
  assert.equal(Object.hasOwn(pedidos[1], 'esforco'), false);
  assert.equal(sem.esforco, undefined);
});

// Ponta a ponta no executor, com programa FALSO (nada vai à nuvem): o argumento chega ao programa e o cabeçalho do stderr vira observado.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { criarAssinaturas } from '../servidor/assinaturas/assinaturas.mjs';
import { fabricaFalso } from './_programa_falso.mjs';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'd1027-')), BASE = fs.mkdtempSync(path.join('/tmp', 'd1027-base-'));
after(() => { fs.rmSync(BASE, { recursive: true, force: true }); fs.rmSync(TMP, { recursive: true, force: true }); });
const FALSO = `const fs = require('fs'), args = process.argv.slice(2);
let entrada = ''; process.stdin.on('data', (d) => { entrada += d; });
process.stdin.on('end', () => { fs.writeFileSync(__filename + '.args.json', JSON.stringify(args));
  const c = args.find((a) => a.startsWith('model_reasoning_effort=')); if (c) process.stderr.write('OpenAI Codex\\nmodel: falso\\nreasoning effort: ' + c.split('=')[1] + '\\n');
  process.stdout.write('resposta'); });
`;
test('executor: Codex falso recebe model_reasoning_effort e o fim do pedido traz o observado', async () => {
  const bin = (await fabricaFalso(FALSO))(path.join(TMP, 'falso'));
  const a = criarAssinaturas({ lancadores: [{ id: 'codex', nome: 'F codex', bin }], base: BASE, registro: () => {}, graca: 200 });
  const medida = {}; let s = ''; for await (const p of a.fluxo({ assinatura: 'codex', conversa: 'c1', esforco: 'alto', mensagens: [{ role: 'user', content: 'oi' }] }, { medida })) s += p;
  assert.equal(s, 'resposta');
  assert.ok(JSON.parse(fs.readFileSync(`${bin}.args.json`, 'utf8')).includes('model_reasoning_effort=high'));
  assert.deepEqual(medida.esforco, { preferencia: 'alto', solicitado: { nivel: 'alto', valor: 'high' }, observado: { nivel: 'alto', valor: 'high' } });
});

test('rota de saída (caminho direto da tela): esforço só aparece quando o pedido acabou', async () => {
  const bin = (await fabricaFalso(FALSO))(path.join(TMP, 'falso2'));
  const a = criarAssinaturas({ lancadores: [{ id: 'codex', nome: 'F codex', bin }], base: BASE, registro: () => {}, graca: 200 });
  const r = await a.conversar({ assinatura: 'codex', conversa: 'c2', esforco: 'medio', mensagens: [{ role: 'user', content: 'oi' }] });
  await r.terminou;
  const s = a.saida(r.pedido, 0);
  assert.equal(s.acabou, true);
  assert.deepEqual(s.esforco, { preferencia: 'medio', solicitado: { nivel: 'medio', valor: 'medium' }, observado: { nivel: 'medio', valor: 'medium' } });
});

test('modelo observado: só o id curto do cabeçalho do codex', async () => {
  const { modeloObservado } = await import('../servidor/assinaturas/tabela.mjs');
  assert.equal(modeloObservado('codex', 'OpenAI Codex\nmodel: gpt-x.1\nreasoning effort: low\n'), 'gpt-x.1');
  assert.equal(modeloObservado('codex', 'model: um texto qualquer com espaço\n'), null);
  assert.equal(modeloObservado('claude', 'model: a\n'), null);
});
