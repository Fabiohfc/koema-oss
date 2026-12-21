import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  configCritica,
  computeComposite,
  decideRound,
  selectFallbackRound,
  parsearCritica,
  parseCritiqueStream,
  executarCritica,
  criarRegistroDegradado,
  resumirHistoricoConformidade,
} from '../servidor/estudio/critica/critica.mjs';

const panel = (score, role = 'critic') =>
  '<PANELIST role="' + role + '" score="' + score + '">' +
  '<DIM name="' + role + '" score="' + score + '">ok</DIM></PANELIST>';
const round = (n, score, extra = '') =>
  '<CRITIQUE_RUN version="1" scale="10"><ROUND n="' + n + '">' +
  panel(score) + extra + '</ROUND><ROUND_END n="' + n +
  '" composite="' + score + '"/></CRITIQUE_RUN>';

test('OD138 · orquestrador executa rodadas, fecha ship e persiste estado terminal', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od138-')); const project = path.join(dir, 'project'); fs.mkdirSync(project);
  let count = 0; let saved = null;
  const r = await executarCritica({ raizDados: dir, projetoId: 'p', projetoDir: project, sessao: 's', env: { OD_CRITIQUE_ENABLED: '1' },
    harness: () => ({ desde: () => ({ eventos: [{ type: 'message.end', payload: { text: 'brief' } }] }) }),
    rodarRodada: async () => ++count === 1 ? round(1, 6) : round(2, 9, '<SHIP><ARTIFACT mime="text/html"><![CDATA[<main>piece</main>]]></ARTIFACT></SHIP>'),
    gravarArtefato: async a => { saved = a; } });
  assert.equal(count, 2); assert.equal(r.estado, 'shipped'); assert.equal(r.rodadaEscolhida, 2); assert.equal(saved.conteudo, '<main>piece</main>');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'estudio', 'criticas', r.id + '.json'))).estado, 'shipped');
});

test('OD138 · limite de rodada termina como timed_out sem bloquear o registro', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od138-timeout-')); const project = path.join(dir, 'project'); fs.mkdirSync(project);
  const r = await executarCritica({
    raizDados: dir,
    projetoId: 'p',
    projetoDir: project,
    sessao: 's',
    env: { OD_CRITIQUE_ENABLED: '1', OD_CRITIQUE_PER_ROUND_TIMEOUT_MS: '5' },
    harness: () => ({ desde: () => ({ eventos: [] }) }), rodarRodada: () => new Promise(() => {}), gravarArtefato: async () => {} });
  assert.equal(r.estado, 'timed_out');
});

test('OD139 · composite aplica os pesos v1 e redistribui dimensões ausentes', () => {
  assert.equal(computeComposite({ designer: 10, critic: 5, brand: 10, a11y: 10, copy: 10 }), 8);
  assert.equal(computeComposite({ critic: 7 }), 7);
});

test('OD140 · decideRound exige limiar e zero must-fix', () => {
  const cfg = configCritica({ env: { OD_CRITIQUE_ENABLED: '1' } });
  assert.equal(decideRound(8, 0, cfg), 'ship'); assert.equal(decideRound(8, 1, cfg), 'continue'); assert.equal(decideRound(7.99, 0, cfg), 'continue');
});

test('OD141 · fallback escolhe melhor, último ou falha conforme política', () => {
  const r = [{ n: 1, composite: 7 }, { n: 2, composite: 8 }];
  assert.equal(selectFallbackRound(r, 'ship_best').n, 2); assert.equal(selectFallbackRound(r, 'ship_last').n, 2);
  assert.equal(selectFallbackRound(r, 'fail'), null); assert.equal(selectFallbackRound([], 'ship_best'), null);
});

// OD142: o caso provisório saiu; o parser v1 do OD está portado em estudio_odt_critica_parser_teste.mjs (61 casos).

test('OD143 · ship grava o artefato escolhido por callback do projeto', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od143-')); fs.mkdirSync(path.join(dir, 'project')); let written = false;
  const r = await executarCritica({
    raizDados: dir,
    projetoId: 'p',
    projetoDir: path.join(dir, 'project'),
    sessao: 's',
    env: { OD_CRITIQUE_ENABLED: '1' },
    projeto: { critica: { rodadas: 1, habilitada: true } },
    harness: () => ({ desde: () => ({ eventos: [] }) }), rodarRodada: async () => round(1, 9, '<SHIP><ARTIFACT mime="text/html">OK</ARTIFACT></SHIP>'),
    gravarArtefato: async a => { assert.match(a.caminho, /^critica/); assert.equal(a.conteudo, 'OK'); written = true; } });
  assert.equal(written, true); assert.ok(r.artefato.endsWith('.html'));
});

test('OD144 · persistência JSON da corrida é privada e reabre o histórico', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od144-')); fs.mkdirSync(path.join(dir, 'project'));
  const r = await executarCritica({
    raizDados: dir,
    projetoId: 'p',
    projetoDir: path.join(dir, 'project'),
    sessao: 's',
    env: { OD_CRITIQUE_ENABLED: '1' },
    projeto: { critica: { rodadas: 1, habilitada: true } },
    harness: () => ({ desde: () => ({ eventos: [] }) }), rodarRodada: async () => round(1, 5), gravarArtefato: async () => {} });
  const file = path.join(dir, 'estudio', 'criticas', r.id + '.json');
  process.platform === 'win32' || assert.equal(fs.statSync(file).mode & 0o777, 0o600); assert.equal(JSON.parse(fs.readFileSync(file)).rodadas.length, 1);
});

test('OD145 · registro degradado aplica TTL, limpa e remove entrada vencida', () => {
  let now = 0; const r = criarRegistroDegradado({ agora: () => now }); r.marcar('adapter', 'malformed_block', 10);
  assert.equal(r.obter('adapter').motivo, 'malformed_block'); now = 10; assert.equal(r.obter('adapter'), null);
  r.marcar('adapter'); assert.equal(r.limpar('adapter'), true); assert.deepEqual(r.listar(), []);
});

test('OD146 · histórico exige sequência de 14 dias e quebra na falha', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({ date: '2026-12-' + String(i + 1).padStart(2, '0'), shippedRate: .91, cleanParseRate: .96 }));
  assert.equal(resumirHistoricoConformidade(rows).elegivelM3, true); rows[0].shippedRate = .5;
  assert.equal(resumirHistoricoConformidade(rows).elegivelM3, false);
});
