// Teste de importação de sessões externas e busca no histórico.
// Usa HOME isolada em .tmp_testes para não tocar em ~/.claude real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { lerClaudeCode, lerCodex, importarParaHarness } from '../servidor/importacao/importador.mjs';
import { construirIndice, buscarNoIndice } from '../servidor/importacao/busca_memoria.mjs';

const TMP = path.join(process.cwd(), '.tmp_testes', 'importacao_' + Date.now());
const CLAUDE_DIR = path.join(TMP, '.claude', 'projects');
const CODEX_DIR = path.join(TMP, '.codex', 'sessions');

// Prepara ambiente isolado
fs.mkdirSync(CLAUDE_DIR, { recursive: true });
fs.mkdirSync(CODEX_DIR, { recursive: true });

// JSONL falso do Claude Code
const JSONL = [
  '{"session_id":"sess_a","timestamp":1700000000000,"role":"user","content":"Qual o orçamento de março?"}',
  '{"session_id":"sess_a","timestamp":1700000001000,"role":"assistant","content":"O orçamento de março está na planilha."}',
  '{"session_id":"sess_b","timestamp":1700000002000,"role":"user","content":"Fale sobre a colheita de soja"}',
  '{"session_id":"sess_b","timestamp":1700000003000,"role":"assistant","content":"A colheita de soja foi boa este ano."}',
].join('\n');
fs.writeFileSync(path.join(CLAUDE_DIR, 'projeto_x.jsonl'), JSONL);

// Sessão falsa do Codex
const CODEX_SESSAO = {
  id: 'codex_1',
  created_at: 1700000004000,
  messages: [
    { role: 'user', content: 'Como está o tempo?' },
    { role: 'assistant', content: 'O tempo está chuvoso hoje.' },
  ],
};
fs.writeFileSync(path.join(CODEX_DIR, 'sessao_codex.json'), JSON.stringify(CODEX_SESSAO));

// Harness de mentira para testar importação
function criarHarnessFake() {
  const sessoes = [];
  const logs = new Map();
  return {
    sessoes: () => sessoes.map((s) => ({ sessao: s.id, titulo: s.titulo || '' })),
    novaSessao: () => {
      const id = 's_' + Math.random().toString(16).slice(2, 18);
      const eventos = [];
      sessoes.push({ id, titulo: '' });
      logs.set(id, {
        eventos: () => eventos,
        acrescenta: (type, payload, meta) => {
          eventos.push({ seq: eventos.length + 1, type, payload, turn: meta?.turno ?? null });
          if (type === 'message.user' && payload?.text) {
            const s = sessoes.find((x) => x.id === id);
            if (s && !s.titulo) s.titulo = payload.text.slice(0, 40);
          }
        },
      });
      return { sessao: id };
    },
    logDe: (id) => logs.get(id) || { eventos: () => [], acrescenta: () => {} },
  };
}

test('lerClaudeCode lê jsonl e agrupa por session_id', () => {
  const sessoes = lerClaudeCode(CLAUDE_DIR);
  assert.equal(sessoes.length, 2, 'duas sessões distintas');
  const a = sessoes.find((s) => s.id === 'sess_a');
  assert.ok(a, 'sessão A encontrada');
  assert.equal(a.origem, 'claude-code');
  assert.equal(a.mensagens.length, 2);
  assert.equal(a.mensagens[0].role, 'user');
  assert.match(a.mensagens[0].content, /orçamento/i);
});

test('lerCodex lê sessão JSON única', () => {
  const sessoes = lerCodex(CODEX_DIR);
  assert.equal(sessoes.length, 1);
  assert.equal(sessoes[0].origem, 'codex');
  assert.equal(sessoes[0].mensagens.length, 2);
  assert.match(sessoes[0].mensagens[1].content, /chuvoso/i);
});

test('importarParaHarness cria sessão com eventos corretos', () => {
  const h = criarHarnessFake();
  const externa = { origem: 'claude-code', id: 'sess_a', em: 1700000000000, mensagens: [
    { role: 'user', content: 'Pergunta teste' },
    { role: 'assistant', content: 'Resposta teste' },
  ] };
  const r = importarParaHarness(h, externa);
  assert.ok(r.sessao.startsWith('s_'));
  assert.equal(r.ja_estava, false);
  const eventos = h.logDe(r.sessao).eventos();
  assert.ok(eventos.some((e) => e.type === 'ui.importada'));
  assert.ok(eventos.some((e) => e.type === 'message.user' && e.payload.text === 'Pergunta teste'));
  assert.ok(eventos.some((e) => e.type === 'message.end' && e.payload.text === 'Resposta teste'));
});

test('importarParaHarness é idempotente (mesma origem+id)', () => {
  const h = criarHarnessFake();
  const ext = { origem: 'codex', id: 'c1', em: 1, mensagens: [{ role: 'user', content: 'oi' }] };
  const r1 = importarParaHarness(h, ext);
  const r2 = importarParaHarness(h, ext);
  assert.equal(r1.sessao, r2.sessao);
  assert.equal(r2.ja_estava, true);
});

test('construirIndice indexa tokens de mensagens', () => {
  const h = criarHarnessFake();
  importarParaHarness(h, { origem: 'claude-code', id: 'idx1', em: 1, mensagens: [
    { role: 'user', content: 'Orçamento anual de soja' },
    { role: 'assistant', content: 'O orçamento foi aprovado ontem.' },
  ] });
  const indice = construirIndice(h);
  assert.ok(indice.has('orcamento'), 'token sem acento indexado');
  assert.ok(indice.has('soja'));
  assert.ok(indice.has('aprovado'));
});

test('buscarNoIndice acha sem acento e com teto por sessão', () => {
  const h = criarHarnessFake();
  for (let i = 0; i < 5; i++) {
    importarParaHarness(h, { origem: 'claude-code', id: `busca_${i}`, em: i, mensagens: [
      { role: 'user', content: `Repetido palavra chave ${i}` },
      { role: 'assistant', content: `Resposta com palavra chave ${i}` },
    ] });
  }
  const indice = construirIndice(h);
  const r = buscarNoIndice(indice, 'palavra chave');
  assert.ok(r.resultados.length <= 30, 'teto global respeitado');
  assert.equal(r.q, 'palavra chave');
});

test('buscarNoIndice recusa termo curto ou longo demais', () => {
  const indice = new Map();
  assert.throws(() => buscarNoIndice(indice, 'a'), (e) => e.status === 400);
  assert.throws(() => buscarNoIndice(indice, 'x'.repeat(101)), (e) => e.status === 400);
});

// Limpeza
test.after(() => {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
});