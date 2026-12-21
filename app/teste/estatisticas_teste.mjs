// Onda 18c (P1-4) · Estatísticas: consumo lido do disco em HOME isolada (fixtures). Duas contas do Claude Code, sessões do Codex,
// motor local de mentira, disco; fonte ausente = null ("sem dado"); nada de rede. Rodar: node --test teste/estatisticas_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarEstatisticas, registrar } from '../servidor/estatisticas.mjs';

const AGORA = Date.parse('2026-11-16T12:00:00Z');
const linha = (id, t, u, extra = {}) => JSON.stringify({ type: 'assistant', timestamp: t, requestId: `r${id}`, message: { id, model: 'claude-teste', usage: u }, ...extra });
function casa() {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'estat-casa-'));
  const p1 = path.join(h, '.claude', 'projects', '-proj-a'); fs.mkdirSync(path.join(p1, 'sessao', 'subagents'), { recursive: true });
  // a mesma resposta repetida (streaming) conta uma vez; linha antiga (fora do período) não entra
  fs.writeFileSync(path.join(p1, 's1.jsonl'), [linha('m1', '2026-11-15T10:00:00Z', { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 5, cache_creation_input_tokens: 7 }),
    linha('m1', '2026-11-15T10:00:00Z', { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 5, cache_creation_input_tokens: 7 }),
    linha('m0', '2026-09-01T10:00:00Z', { input_tokens: 999, output_tokens: 999 }), '{"type":"user"}', 'lixo não json'].join('\n'));
  fs.writeFileSync(path.join(p1, 'sessao', 'subagents', 'a.jsonl'), linha('m2', '2026-11-16T09:00:00Z', { input_tokens: 1, output_tokens: 20 }));
  const p2 = path.join(h, '.claude-8', 'projects', '-proj-b'); fs.mkdirSync(p2, { recursive: true });
  fs.writeFileSync(path.join(p2, 's.jsonl'), linha('n1', '2026-11-14T08:00:00Z', { input_tokens: 3, output_tokens: 30 }, { costUSD: 0.25 }));
  const cx = path.join(h, '.codex', 'sessions', '2026', '11', '15'); fs.mkdirSync(cx, { recursive: true });
  const tc = (n, t) => JSON.stringify({ timestamp: t, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: n } } } });
  fs.writeFileSync(path.join(cx, 'a.jsonl'), [tc(100, '2026-11-15T01:00:00Z'), tc(250, '2026-11-15T02:00:00Z')].join('\n'));
  fs.writeFileSync(path.join(cx, 'b.jsonl'), '{"type":"session_meta"}');
  return h;
}

test('Claude Code por conta: tokens somados sem repetir resposta, período respeitado, fonte e data', async () => {
  const h = casa(), e = criarEstatisticas({ casa: h, agora: () => AGORA });
  const d = await e.detalhado({ dias: 30, espera: 5000 });
  assert.equal(d.calculando, false);
  const [a, b] = d.claude_code.contas;
  assert.equal(a.conta, '~/.claude'); assert.equal(a.tokens_entrada, 11); assert.equal(a.tokens_saida, 120); assert.equal(a.cache_leitura, 5); assert.equal(a.cache_escrita, 7); assert.equal(a.respostas, 2);
  assert.equal(a.custo_usd, null); assert.match(a.custo_motivo, /tabela de preço/); assert.equal(a.data, '2026-11-16T09:00:00.000Z'); assert.ok(a.fonte.endsWith(path.join('.claude', 'projects')));
  assert.equal(b.conta, '~/.claude-8'); assert.equal(b.custo_usd, 0.25, 'custo só quando a transcrição traz costUSD');
  assert.equal(d.claude_code.tokens_saida, 150); assert.equal(d.claude_code.custo_usd, null, 'total de custo não é parcial');
});

test('Codex: sessões por arquivo, tokens = último total do arquivo; motor local e disco com fonte', async () => {
  const h = casa(), e = criarEstatisticas({ casa: h, dados: h, agora: () => AGORA, consumoLocal: async () => ({ modelos: [{ id: 'local-x', tokens_gerados: 42, tokens_lidos: 7 }], fonte: 'motor de mentira' }) });
  const d = await e.detalhado({ espera: 5000 });
  assert.equal(d.codex.sessoes, 2); assert.equal(d.codex.tokens, 250); assert.equal(d.codex.contas[0].conta, '~/.codex');
  assert.deepEqual(d.local.modelos, [{ id: 'local-x', tokens_gerados: 42, tokens_lidos: 7 }]); assert.equal(d.local.fonte, 'motor de mentira');
  assert.ok(d.disco.total_gb > 0); assert.ok(d.disco.dados_app_gb >= 0); assert.ok(d.disco.fonte.includes(h));
  assert.ok(d.cotas.motivo, 'cota sem fonte no disco diz por quê');
});

test('sem as pastas: "sem dado" (null), nunca zero inventado', async () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'estat-vazia-')), d = await criarEstatisticas({ casa: h, agora: () => AGORA }).detalhado({ espera: 5000 });
  assert.equal(d.claude_code, null); assert.equal(d.codex, null); assert.equal(d.local, null);
});

test('cache por arquivo: arquivo novo entra na segunda leitura; rota registrada no caminho que a tela chama', async () => {
  const h = casa(), e = criarEstatisticas({ casa: h, agora: () => AGORA });
  await e.detalhado({ espera: 5000 });
  fs.writeFileSync(path.join(h, '.claude', 'projects', '-proj-a', 's2.jsonl'), linha('m9', '2026-11-16T10:00:00Z', { input_tokens: 0, output_tokens: 1000 }));
  assert.equal((await e.detalhado({ espera: 5000 })).claude_code.contas[0].tokens_saida, 1120);
  const rotas = []; registrar({ leitura: (p) => rotas.push(p) }, e); assert.deepEqual(rotas, ['/api/k/consumo/detalhado']);
  assert.ok(fs.readFileSync(new URL('../src/v2/Sistema.tsx', import.meta.url), 'utf8').includes("'consumo/detalhado'"));
});

// Onda 18d (P1-4 resto): Codex na MESMA régua do Claude Code (dia do evento, não data do arquivo).
test('Codex: tokens por dia do evento; sessão longa que começou antes do período só conta o que caiu dentro; régua declarada', async () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'estat-codex-')), cx = path.join(h, '.codex', 'sessions'); fs.mkdirSync(cx, { recursive: true });
  const tc = (n, t) => JSON.stringify({ ...(t ? { timestamp: t } : {}), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: n } } } });
  // 1000 tokens em setembro (fora dos 30 dias) e +300 em novembro, no MESMO arquivo (mexido hoje): só 300 entram
  fs.writeFileSync(path.join(cx, 'longa.jsonl'), [tc(1000, '2026-09-01T10:00:00Z'), tc(1300, '2026-11-15T10:00:00Z')].join('\n'));
  // sessão só de setembro, mas o arquivo foi tocado hoje: zero no período e não conta como sessão
  fs.writeFileSync(path.join(cx, 'velha.jsonl'), tc(500, '2026-09-02T10:00:00Z'));
  // sem data no evento: entra pela data do arquivo, e isso é dito
  fs.writeFileSync(path.join(cx, 'semdata.jsonl'), tc(40));
  const d = await criarEstatisticas({ casa: h, agora: () => AGORA }).detalhado({ dias: 30, espera: 5000 });
  assert.equal(d.codex.tokens, 340); assert.equal(d.codex.sessoes, 2);
  assert.match(d.codex.regua, /por dia de cada evento/); assert.match(d.codex.regua, /40 tokens sem data/);
  assert.match(d.claude_code?.regua ?? 'por dia de cada resposta', /por dia/);
  assert.ok(fs.readFileSync(new URL('../src/v2/Sistema.tsx', import.meta.url), 'utf8').includes('cd.codex.regua'), 'a tela mostra a régua');
  // onda 18e (P2-8): não afirma "a mesma régua"; diz a unidade de cada linha
  assert.doesNotMatch(d.codex.regua, /mesma régua/); assert.match(d.codex.unidade, /total.*cache/);
  const tela = fs.readFileSync(new URL('../src/v2/Sistema.tsx', import.meta.url), 'utf8');
  for (const t of ['tokens escritos (saída)', 'tokens lidos (entrada + cache)', 'tokens no total (entrada + cache + saída)', 'Unidade diferente da do Claude Code']) assert.ok(tela.includes(t), t);
});
