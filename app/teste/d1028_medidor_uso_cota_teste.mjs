// D1028 · Medidor: custo e tokens como a assinatura informa (claude: evento `result`; codex: "tokens used"), cota restante
// (claude: `rate_limit_event`; codex: `rate_limits` do arquivo da sessão) e a soma de hoje/do mês. Nada é estimado.
// Rodar: node --test teste/d1028_medidor_uso_cota_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FAMILIAS, usoClaude, cotaClaude, usoCodex, sessaoCodex } from '../servidor/assinaturas/tabela.mjs';
import { criarAssinaturas, cotaDoRollout } from '../servidor/assinaturas/assinaturas.mjs';
import { motorAssinatura } from '../servidor/assinaturas/motor.mjs';
import { usoPorFonte, usoPeriodo } from '../servidor/harness/log.mjs';
import { fabricaFalso } from './_programa_falso.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'd1028-')), BASE = fs.mkdtempSync(path.join('/tmp', 'd1028-base-'));
after(() => { fs.rmSync(BASE, { recursive: true, force: true }); fs.rmSync(TMP, { recursive: true, force: true }); });
const SID = '01a246c3-1000-7bf1-9486-b7b3aed7fcbc';

test('claude: result vira tokens e US$; rate_limit_event vira cota por janela', () => {
  assert.deepEqual(usoClaude({ total_cost_usd: 0.5658, usage: { input_tokens: 2, cache_creation_input_tokens: 70416, cache_read_input_tokens: 12212, output_tokens: 4 } }), { entrada: 82630, saida: 4, custo_usd: 0.5658 });
  assert.deepEqual(usoClaude({ usage: {} }), { entrada: null, saida: null, custo_usd: null });
  const c = cotaClaude({ unifiedWindows: { five_hour: { utilization: 0.12, resetsAt: 1796533800 }, seven_day: { utilization: 0.58, resetsAt: 1796752800 } } });
  assert.deepEqual(c.map((x) => [x.janela, x.usado_pct]), [['5 horas', 12], ['7 dias', 58]]);
  assert.equal(c[0].renova_em, new Date(1796533800e3).toISOString());
  assert.equal(cotaClaude({ status: 'allowed' }), null);
  const mem = {};
  FAMILIAS.claude.le(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.5 } } } }), mem);
  FAMILIAS.claude.le(JSON.stringify({ type: 'result', result: 'ok', total_cost_usd: 0.01, usage: { output_tokens: 3 } }), mem);
  assert.equal(mem.uso.custo_usd, 0.01); assert.equal(mem.cota[0].usado_pct, 50);
});

test('codex: tokens do fim do stderr, sessão do cabeçalho, cota do rollout; sem dado, null', () => {
  assert.deepEqual(usoCodex('codex\nok\ntokens used\n16,098\n'), { tokens: 16098 });
  assert.equal(usoCodex('nada'), null);
  assert.equal(sessaoCodex(`model: x\nsession id: ${SID}\n`), SID);
  const agora = new Date(2026, 11, 5, 12), dir = path.join(TMP, 'cx', 'sessions', '2026', '12', '05');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `rollout-2026-12-05T12-11-58-${SID}.jsonl`), [
    JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: { used_percent: 3, window_minutes: 43200, resets_at: 1799075477 } } } }),
    JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: { used_percent: 7, window_minutes: 43200, resets_at: 1799075477 }, secondary: null } } }), ''].join('\n'));
  assert.deepEqual(cotaDoRollout(path.join(TMP, 'cx'), SID, agora), [{ janela: '30 dias', usado_pct: 7, renova_em: new Date(1799075477e3).toISOString() }]);
  assert.equal(cotaDoRollout(path.join(TMP, 'cx'), '00000000-0000-0000-0000-000000000000', agora), null);
});

const FALSO = `const fs = require('fs'), path = require('path');
process.stdin.on('data', () => {}); process.stdin.on('end', () => {
  const h = process.env.CODEX_HOME || path.join(process.env.HOME, '.codex'), d = new Date(), dir = path.join(h, 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'rollout-x-${SID}.jsonl'), JSON.stringify({ payload: { rate_limits: { primary: { used_percent: 40, window_minutes: 300, resets_at: 1799075477 } } } }) + '\\n');
  process.stderr.write('OpenAI Codex\\nmodel: falso\\nsession id: ${SID}\\n'); process.stdout.write('resposta'); process.stderr.write('tokens used\\n1.234\\n'); });
`;
test('executor + motor: codex falso devolve uso e cota no fim do pedido e no passo do harness', async () => {
  const bin = (await fabricaFalso(FALSO))(path.join(TMP, 'falso'));
  const a = criarAssinaturas({ lancadores: [{ id: 'codex', nome: 'F codex', bin }], base: BASE, registro: () => {}, graca: 200, ambiente: { ...process.env, HOME: TMP, CODEX_HOME: undefined } });
  const medida = {}; let s = ''; for await (const p of a.fluxo({ assinatura: 'codex', conversa: 'c1', mensagens: [{ role: 'user', content: 'oi' }] }, { medida })) s += p;
  assert.equal(s, 'resposta');
  assert.deepEqual(medida.uso, { entrada: null, saida: null, tokens: 1234, custo_usd: null });
  assert.deepEqual(medida.cota.map((c) => [c.janela, c.usado_pct]), [['5 horas', 40]]);
  const assinaturas = { async *fluxo(corpo, { medida: m }) { m.nome = 'Claude Code'; m.uso = { entrada: 100, saida: 5, tokens: null, custo_usd: 0.02 }; m.cota = [{ janela: '5 horas', usado_pct: 12, renova_em: null }]; yield JSON.stringify({ texto: 'ok', chamadas: [] }); } };
  const partes = []; for await (const p of motorAssinatura({ assinaturas, assinatura: 'claude', sessao: 's1' })({ mensagens: [{ role: 'user', content: 'oi' }] })) partes.push(p);
  assert.deepEqual(partes.find((p) => p.tipo === 'medida'), { tipo: 'medida', assinatura: 'Claude Code', tokens: 5, entrada: 100, custo: 0.02, cota: [{ janela: '5 horas', usado_pct: 12, renova_em: null }] });
});

const ev = (ts, type, payload, turn = 1) => ({ ts, type, turn, seq: ts, payload });
test('soma: hoje e mês por fonte, só o informado; cota mais recente por assinatura; mês passado fora', () => {
  const agora = new Date(2026, 11, 5, 15), hoje = new Date(2026, 11, 5, 9).getTime(), dia3 = new Date(2026, 11, 3, 9).getTime(), nov = new Date(2026, 10, 30, 9).getTime();
  const s1 = [ev(nov, 'ui.assinatura', { nome: 'Claude Code', uso: { entrada: 1, saida: 999, custo_usd: 50 } }),
    ev(dia3, 'ui.assinatura', { nome: 'Codex', uso: { tokens: 1000 }, cota: [{ janela: '30 dias', usado_pct: 5 }] }),
    ev(hoje, 'ui.assinatura', { nome: 'Codex', uso: { tokens: 500 }, cota: [{ janela: '30 dias', usado_pct: 7 }] }),
    ev(hoje + 1, 'step.end', { tokens: 10, entrada: 90, custo: 0.25, assinatura: 'Claude Code', cota: [{ janela: '5 horas', usado_pct: 12 }] }, 2),
    ev(hoje + 2, 'step.end', { tokens: 40 }, 3)];
  const harness = { sessoes: () => [{ sessao: 'a' }], logDe: () => ({ eventos: () => s1 }) };
  const r = usoPeriodo(harness, agora);
  assert.equal(r.hoje.respostas, 3); assert.equal(r.hoje.custo_usd, 0.25); assert.equal(r.hoje.sem_custo, 1); // codex sem valor fica fora e é contado
  assert.equal(r.mes.respostas, 4); assert.equal(r.mes.tokens, 1550); assert.equal(r.mes.custo_usd, 0.25);
  assert.deepEqual(Object.fromEntries(r.fontes_mes.map((f) => [f.nome, f.tipo])), { Codex: 'assinatura', 'Claude Code': 'assinatura', 'Este computador': 'local' });
  assert.deepEqual(Object.fromEntries(r.cotas.map((c) => [c.nome, c.janelas[0].usado_pct])), { Codex: 7, 'Claude Code': 12 });
  const linhas = usoPorFonte(s1.slice(1));
  assert.equal(linhas.find((l) => l.nome === 'Claude Code').custo, 0.25);
});
