// D1034 · bake-off automático: mede, grava a avaliação na pasta da política, e só então a tabela aceita o clique.
// Motor simulado (fetch falso com SSE), arquivos em pasta temporária. Rodar: node --test teste/d1034_bakeoff_auto_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clica } from './_confirmacao.mjs';
import { criarModelos } from '../servidor/modelos/loja.mjs';
import { criarBakeoffAuto, normaliza } from '../servidor/modelos/bakeoff_auto.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'd1034-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
import SUITE from '../servidor/modelos/suite_auto.mjs';
const certo = (prompt) => SUITE.cases.find((c) => c.prompt === prompt).expected;
const med = (v) => ({ valor: v, fonte: 't', data: '2026-12-06' });
const ficha = (estado) => ({ nome: 'x', motor: 'local', estado, capacidades: { contexto: med(32768), ferramentas: null, visao: null }, medidas: { tok_s: null, notas: {} } });

// Motor falso: lento = 40 ms por resposta, rapido = 5 ms; `erra` responde errado em extração.
function motor({ erra = false } = {}) {
  const atraso = { lento: 40, rapido: 5 };
  return async (url, op) => {
    if (url.endsWith('/v1/models')) return Response.json({ data: [{ id: 'lento' }, { id: 'rapido' }] });
    if (url.endsWith('/running')) return Response.json({ running: [] });
    const b = JSON.parse(op.body), txt = erra && b.model === 'rapido' && /Extraia/.test(b.messages[0].content) ? 'não sei' : `**${certo(b.messages[0].content)}**.`;
    await new Promise((ok) => setTimeout(ok, atraso[b.model]));
    const linhas = [{ model: b.model, choices: [{ delta: { reasoning_content: 'pensa' } }] }, { model: b.model, choices: [{ delta: { content: txt } }] },
      { model: b.model, choices: [{ delta: {}, finish_reason: 'stop' }], timings: { predicted_per_second: b.model === 'rapido' ? 30 : 12 } }];
    return new Response(linhas.map((l) => `data: ${JSON.stringify(l)}\n\n`).join('') + 'data: [DONE]\n\n', { status: 200 });
  };
}
function montar(nome, opcoes = {}) {
  const dir = path.join(TMP, nome), pol = path.join(dir, 'pol', 'routing-policy.json');
  fs.mkdirSync(path.dirname(pol), { recursive: true });
  fs.writeFileSync(pol, JSON.stringify({ version: 1, default_model: opcoes.padrao ?? 'lento', models: { [opcoes.padrao ?? 'lento']: {} }, minimum_speedup: 1.15, max_evaluation_age_days: 30, evaluations: [] }));
  fs.mkdirSync(path.join(dir, 'cat'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'cat', 'catalogo.json'), JSON.stringify({ modelos: { lento: ficha('residente'), rapido: ficha('sob_demanda') } }));
  const buscar = motor(opcoes), loja = criarModelos({ dir: path.join(dir, 'cat'), politica: pol, buscar, llm: 'http://127.0.0.1:1' });
  return { loja, pol, b: criarBakeoffAuto({ loja, buscar, llm: 'http://127.0.0.1:1', arquivo: path.join(dir, 'cat', 'bakeoff_auto.json') }) };
}

test('normaliza tira negrito, ponto final e caixa', () => { assert.equal(normaliza(' **Recife**. '), 'recife'); assert.equal(normaliza('`number`'), 'number'); });

test('rodada mede os dois, grava avaliações válidas e a tabela passa a aceitar o mais rápido pelo clique', async () => {
  const { loja, pol, b } = montar('ok');
  const r = await b.rodar({ motivo: 'teste' });
  assert.deepEqual(r.modelos, ['rapido', 'lento'], 'candidato primeiro, padrão por último');
  assert.equal(r.erros.length, 0, r.erros.join(';'));
  assert.equal(r.feitos.length, 8);
  for (const f of r.feitos) { assert.equal(f.pass_rate, 1); assert.ok(f.ttft_median_seconds > 0); assert.ok(f.tok_s_median > 0); }
  const p = JSON.parse(fs.readFileSync(pol, 'utf8'));
  assert.equal(p.evaluations.length, 8); assert.ok('rapido' in p.models, 'candidato medido entra na política');
  const ext = loja.telaPolitica().classes.find((c) => c.id === 'extracao');
  assert.equal(ext.opcoes.find((o) => o.modelo === 'rapido').ok, true, JSON.stringify(ext.opcoes));
  const corpo = { classe: 'extracao', modelo: 'rapido' };
  let e; try { loja.editarPolitica(corpo); } catch (x) { e = x; }
  assert.equal(e.status, 428);
  loja.editarPolitica({ ...corpo, confirmacao: clica(e.extra) });
  assert.equal(JSON.parse(fs.readFileSync(pol, 'utf8')).tabela.extracao, 'rapido');
  assert.equal(loja.integridade().length, 0, 'política gravada pelo app: sem aviso de alteração por fora');
  assert.equal(b.situacao().ultimo.feitos.length, 8, 'a rodada fica registrada');
});

test('resposta errada não vira avaliação aceita: a tabela recusa o modelo', async () => {
  const { loja, b } = montar('erra', { erra: true });
  await b.rodar();
  const ext = loja.telaPolitica().classes.find((c) => c.id === 'extracao');
  assert.equal(ext.opcoes.find((o) => o.modelo === 'rapido').ok, false);
  assert.throws(() => loja.editarPolitica({ classe: 'extracao', modelo: 'rapido' }), (x) => x.status === 422);
});

test('sozinho: só roda vencido e ocioso', async () => {
  const { loja } = montar('tique');
  let ocioso = false;
  const b2 = criarBakeoffAuto({ loja, buscar: motor(), llm: 'http://127.0.0.1:1', ocioso: async () => ocioso });
  assert.equal(await b2.tique(), null, 'ocupado: não roda');
  ocioso = true;
  const r = await b2.tique(); assert.ok(r?.feitos.length, 'ocioso e vencido: roda');
  assert.equal(await b2.tique(), null, 'acabou de rodar: espera o intervalo');
});

test('padrão mais rápido: a tabela fica no padrão POR AVALIAÇÃO, com o placar no motivo', async () => {
  const { loja, b } = montar('padrao', { padrao: 'rapido' });
  await b.rodar();
  const c = loja.telaPolitica().classes.find((x) => x.id === 'conversa');
  assert.equal(c.modelo, 'rapido'); assert.equal(c.placar.vencedor, 'rapido');
  assert.match(c.placar.resumo, /rapido é o mais rápido medido em conversa \(.* contra .* de lento; 100% em 3 casos/);
  assert.equal(c.opcoes.find((o) => o.modelo === 'lento').ok, false, 'o mais lento não pode ser apontado');
});

test('tempo do turno: 1ª resposta do 1º passo, tokens somados e tok/s sobre a geração; igual para assinatura', async () => {
  const { projetar } = await import('../servidor/harness/log.mjs');
  const e = (seq, type, payload) => ({ session_id: 's_0000000000000001', seq, ts: 1000 + seq * 1000, type, turn: 1, origin: 'servidor', payload });
  const p = projetar([e(1, 'turn.start', {}), e(2, 'step.end', { passo: 1, tokens: 30, primeira_ms: 400, ms: 2400 }), e(3, 'step.end', { passo: 2, tokens: 20, primeira_ms: 900, ms: 1900 }),
    e(4, 'step.end', { passo: 3, tokens: null, vazio: true, ms: 50 }), e(5, 'step.end', { passo: 3, tokens: 50, primeira_ms: 300, ms: 2800, assinatura: 'Claude Code' }), e(6, 'turn.end', { reason: 'completed' })]);
  const t = p.turnos[0].tempo;
  assert.deepEqual(t, { passos: 3, primeira_ms: 400, tokens: 100, gera_ms: 2000 + 1000 + 2500, ms: 2400 + 1900 + 2800, fonte: 'Claude Code' });
});
