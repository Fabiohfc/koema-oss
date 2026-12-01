// MU-03. A mesma origem e a mesma instância de estatísticas servem cada par de consultas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { PassThrough } from 'node:stream';
import { criarEstatisticas, registrar } from '../servidor/estatisticas.mjs';

import { criarRoteador, registrar as registrarConsumo } from '../servidor/onda1/rotas.mjs';

const gestao = os.tmpdir();
const agora = new Date('2026-11-25T12:00:00Z');
// Oráculo sintético congelado contra o binário anterior, antes do código.
const limites = [
  {
    "dias": 7,
    "inicio": "2026-11-18T00:00:00.000Z",
    "anterior": "2026-11-17T23:59:59.999Z",
    "total": 2
  },
  {
    "dias": 30,
    "inicio": "2026-10-26T00:00:00.000Z",
    "anterior": "2026-10-25T23:59:59.999Z",
    "total": 2
  }
];
const registro = (id, model, timestamp, output_tokens, extra = {}) => ({
  type: 'assistant', timestamp, requestId: 'r-' + id, message: { id, model, usage: { output_tokens } }, ...extra,
});
const a = registro('a', 'A', '2026-11-25T01:00:00Z', 30);
const historico = (antigo = 'D') => [a, a, registro('b', 'B', '2026-11-19T10:00:00Z', 5),
  registro('c', 'C', '2026-11-05T09:00:00Z', 7), registro('d', antigo, '2026-10-11T08:00:00Z', 222)];
const modelos = { 7: { A: 30, B: 5 }, 30: { A: 30, B: 5, C: 7 } };

function banca(t, registros, mtime = agora) {
  const casa = fs.mkdtempSync(path.join(gestao, '.mu03-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const pasta = path.join(casa, '.claude/projects/banca');
  fs.mkdirSync(pasta, { recursive: true });
  function gravar(nome, linhas, data) {
    const arquivo = path.join(pasta, nome);
    fs.writeFileSync(arquivo, linhas.map(r => JSON.stringify(r)).join('\n') + '\n');
    fs.utimesSync(arquivo, data, data);
    return arquivo;
  }
  gravar('historico.jsonl', registros, mtime);
  const est = criarEstatisticas({ casa, agora: () => agora.getTime(), consumoLocal: async () => ({
    modelos: [{ id: 'local', tokens_gerados: 1234, tokens_lidos: 5678 }], desde: 'última carga de cada modelo', fonte: 'fixture',
  }) });
  const get = new Map();
  registrar({ leitura: (p, f) => get.set(p, f) }, est);
  const consulta = dias => get.get('/api/k/consumo/detalhado')(new URLSearchParams({ dias }));
  return { consulta, gravar, est, casa };
}

function conferir(r, dias, esperados) {
  const total = Object.values(esperados).reduce((s, n) => s + n, 0);
  const [conta] = r.claude_code.contas;
  assert.deepEqual([r.calculando, r.dias, r.claude_code.dias, r.claude_code.tokens_saida, conta.tokens_saida],
    [false, dias, dias, total, total], 'janela e totais da rota');
  assert.deepEqual({ ...conta.modelos }, esperados, 'conjunto exato por modelo');
  assert.equal(r.cotas.claude_code, null);
  assert.deepEqual(r.local.modelos, [{ id: 'local', tokens_gerados: 1234, tokens_lidos: 5678 }]);
  assert.equal(r.local.desde, 'última carga de cada modelo');
}

for (const ordem of [[7, 30], [30, 7]]) {
  test('MU-03 cache compartilhado, troca ' + ordem.join(' → '), async t => {
    const { consulta } = banca(t, historico());
    const respostas = [];
    for (const dias of ordem) respostas.push(await consulta(dias));
    for (const [i, dias] of ordem.entries()) conferir(respostas[i], dias, modelos[dias]);
  });
  test('MU-03 concorrência a frio ' + ordem.join(' + '), async t => {
    const { consulta } = banca(t, historico());
    const respostas = await Promise.all(ordem.map(consulta));
    // Verifica a janela do segundo pedido antes dos modelos do primeiro.
    assert.deepEqual(respostas.map(r => [r.claude_code.dias, r.claude_code.tokens_saida]),
      ordem.map(d => [d, d === 7 ? 35 : 42]));
    for (const [i, dias] of ordem.entries()) conferir(respostas[i], dias, modelos[dias]);
  });
}
test('MU-03 222 antigos no próprio modelo A', async t => {
  const { consulta } = banca(t, historico('A'));
  conferir(await consulta(30), 30, modelos[30]);
});
for (const { dias, inicio, anterior, total } of limites) {
  test(`MU-03 ${dias} dias: início inclusivo ${inicio}, exclui ${anterior}`, async t => {
    const { consulta } = banca(t, [registro('sim', 'fronteira', inicio, 2), registro('fora', 'fronteira', anterior, 9)]);
    conferir(await consulta(dias), dias, { fronteira: total });
  });
  test(`MU-03 ${dias} dias: arquivo fechado exatamente no início UTC`, async t => {
    const { consulta } = banca(t, [registro('sim', 'fronteira', inicio, 2)], new Date(inicio));
    conferir(await consulta(dias), dias, { fronteira: total });
  });
}

test('MU-03 enquanto calcula 30, o último resultado de 7 não serve de parcial', async t => {
  const { consulta, gravar, est } = banca(t, [a]);
  const c = registro('c', 'C', '2026-11-05T09:00:00Z', 7);
  const antigo = gravar('c.jsonl', [c], new Date(c.timestamp));
  conferir(await consulta(7), 7, { A: 30 });
  // Só a leitura exclusiva de 30 fica pendente. O timeout é consequência da barreira.
  const original = fs.createReadStream;
  const leitura = new PassThrough();
  t.mock.method(fs, 'createReadStream', (p, ...args) => p === antigo ? leitura : original(p, ...args));
  const parcial = await est.detalhado({ dias: 30, espera: 0 });
  const termina = consulta(30);
  leitura.end(JSON.stringify(c) + '\n');
  const final = await termina;
  assert.equal(parcial.calculando, true);
  assert.deepEqual(parcial.claude_code.contas, []);
  assert.equal(parcial.claude_code.dias, 30);
  conferir(final, 30, { A: 30, C: 7 });
});

for (const [rotulo, extra, esperado] of [['zero', { costUSD: 0 }, 0], ['omitido', {}, null],
  ['negativo', { costUSD: -1 }, null], ['textual', { costUSD: '0.25' }, null]]) {
  test('MU-03 transcrição costUSD ' + rotulo, async t => {
    const { consulta } = banca(t, [registro('taxa', 'M', agora.toISOString(), 1, extra)]);
    const [conta] = (await consulta(30)).claude_code.contas;
    assert.deepEqual([conta.custo_usd, conta.sem_custo], [esperado, esperado === null ? 1 : 0]);
  });
}

test('MU-05 cartão de 7 dias e contadores do motor desde a carga', async t => {
  const { casa, consulta } = banca(t, historico());
  t.mock.method(Date, 'now', () => agora.getTime());
  const respostas = new Map([
    ['/running', JSON.stringify({ running: [{ model: 'local', proxy: 'http://127.0.0.1:22222' }] })],
    ['/metrics', 'llamacpp:tokens_predicted_total 1234\nllamacpp:prompt_tokens_total 5678\n'],
  ]);
  const roteador = criarRoteador();
  registrarConsumo(roteador, { casa, projetos: path.join(casa, '.claude/projects'), llm: 'http://fixture.invalid',
    fetchFn: async url => new Response(respostas.get(new URL(url).pathname)) });
  const r = await roteador.atende('GET', '/api/k/consumo', { q: new URLSearchParams({ dias: '7' }) });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.fromEntries(Object.entries(r.dado.nuvem.por_modelo).map(([m, v]) => [m, v.saida])), modelos[7]);
  for (const dias of [7, 30]) {
    const d = await consulta(dias);
    assert.equal(d.local.desde, r.dado.local.desde);
    const [m] = r.dado.local.modelos;
    assert.deepEqual(d.local.modelos, [{ id: m.id, tokens_gerados: m.tokens_gerados, tokens_lidos: m.tokens_lidos }]);
  }
});
