// /objetivo do app também no registro durável comum (koema-objetivo): abrir registra, turno vira passo + batida, juiz conclui,
// teto pausa, dono encerra, e CLI ausente ou lento não quebra a conversa. Usa a cópia do CLI em ../ferramentas com KOEMA_OBJETIVOS temporário.
// Rodar: node --test teste/objetivo_duravel_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { criarPonteObjetivo } from '../servidor/objetivos/duravel.mjs';

const CLI = fileURLToPath(new URL('../../ferramentas/koema-objetivo', import.meta.url));
const temPython = fs.existsSync('/usr/bin/python3') || fs.existsSync('/bin/python3');

function mundo(t, { cli = CLI, prazoMs, juizes = ['{"cumprido": false, "motivo": "falta o resumo"}', '{"cumprido": true, "motivo": "feito"}'] } = {}) {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'objdur-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  fs.mkdirSync(path.join(casa, 'area'));
  const store = path.join(casa, 'objetivos'), logs = [];
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'area'), home: casa, sincronizadas: { pastas: [], falhas: [] },
    motor: async function* ({ mensagens }) {
      const juiz = String(mensagens[0]?.content || '').startsWith('Objetivo:');
      yield { tipo: 'texto', delta: juiz ? (juizes.shift() ?? '{"cumprido": true, "motivo": "ok"}') : 'Etapa feita, segredo=abc123 em /home/x/arquivo.txt' };
    } });
  const ponte = criarPonteObjetivo({ cli, dono: 'app:teste', prazoMs, env: { ...process.env, KOEMA_OBJETIVOS: store }, eventos: (id) => h.logDe(id).eventos(), log: (m) => logs.push(m) });
  const s = h.novaSessao().sessao;
  h.assinar(s, (m) => ponte.ouvir(s, m.evento));
  const fim = async () => { for (let i = 0; i < 5; i++) { await h.espera(s); for (let j = 0; j < 20; j++) await new Promise(setImmediate); await ponte.pronto(); } };
  const ler = () => JSON.parse(fs.readFileSync(path.join(store, 'objetivos.json'), 'utf8'))[`app-${s}`];
  return { h, s, ponte, logs, fim, ler, store };
}

test('abrir /objetivo registra no store; cada turno vira passo e batida; juiz cumprido conclui', { skip: !temPython && 'sem python3' }, async (t) => {
  const m = mundo(t);
  m.h.definirObjetivo(m.s, 'Entregar relatório', 'Relatório pronto');
  await m.fim();
  const o = m.ler();
  assert.ok(o, `objetivo app-${m.s} no store; logs: ${m.logs.join(' | ')}`);
  assert.equal(o.texto, 'Entregar relatório'); assert.equal(o.criterio, 'Relatório pronto');
  assert.equal(o.sessao, ''); assert.equal(o.host, 'app'); assert.equal(o.dono, 'app:teste');
  assert.equal(o.status, 'concluido'); assert.equal(o.resultado, 'cumprido segundo o juiz do app');
  assert.deepEqual(o.passos.map((p) => p.texto), ['turno 1 do app: completed; sem ferramentas', 'turno 2 do app: completed; sem ferramentas']);
  assert.ok(o.passos.every((p) => p.dono === 'app:teste'));
  assert.ok(o.batida > o.aberto_em, 'batida avançou com os turnos');
  assert.ok(!JSON.stringify(o).includes('abc123') && !JSON.stringify(o).includes('arquivo.txt'), 'texto do modelo não vaza para o store');
  assert.equal(m.h.desde(m.s).projecoes.objetivo.estado, 'concluido');
  assert.deepEqual(m.logs, []);
});

test('teto de retomadas pausa; encerrar pelo dono conclui; novo /objetivo substitui o anterior', { skip: !temPython && 'sem python3' }, async (t) => {
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'objdur-')), ev = [], logs = [];
  t.after(() => fs.rmSync(store, { recursive: true, force: true }));
  const ponte = criarPonteObjetivo({ cli: CLI, dono: 'app:teste', env: { ...process.env, KOEMA_OBJETIVOS: store }, eventos: () => ev, log: (x) => logs.push(x) });
  const poe = (type, payload = {}, origin = 'servidor', turn) => { const e = { seq: ev.length + 1, type, payload, origin, turn }; ev.push(e); ponte.ouvir('x', e); };
  const ver = () => JSON.parse(fs.readFileSync(path.join(store, 'objetivos.json'), 'utf8'))['app-x'];
  poe('task.marked', { proximo: 'A', criterio: 'A', objetivo: true }, 'tela');
  poe('turn.start', {}, 'tela', 1); poe('tool.start', { name: 'gravar_arquivo', args: { caminho: '/segredo' } }, 'servidor', 1); poe('turn.end', { reason: 'completed' }, 'servidor', 1);
  poe('task.updated', { estado: 'parou', motivo: 'Teto' });
  await ponte.pronto();
  assert.equal(ver().status, 'pausado', logs.join(' | '));
  assert.equal(ver().passos[0].texto, 'turno 1 do app: completed; ferramentas: gravar_arquivo×1');
  poe('task.marked', { proximo: 'B', criterio: 'B', objetivo: true }, 'tela');
  poe('task.marked', { proximo: 'C', criterio: 'C', objetivo: true }, 'tela');
  await ponte.pronto();
  assert.equal(ver().texto, 'C', 'B foi concluído e C reaberto no lugar');
  poe('task.closed', { nota: 'chega' }, 'tela');
  await ponte.pronto();
  assert.equal(ver().status, 'concluido'); assert.equal(ver().resultado, 'encerrado pelo dono no app');
});

test('CLI ausente ou lento: a conversa segue até o juiz concluir, só fica log', async (t) => {
  const ausente = mundo(t, { cli: path.join(os.tmpdir(), 'nao-existe', 'koema-objetivo') });
  ausente.h.definirObjetivo(ausente.s, 'Entregar relatório', 'Relatório pronto');
  await ausente.fim();
  assert.equal(ausente.h.desde(ausente.s).projecoes.objetivo.estado, 'concluido');
  assert.equal(ausente.h.desde(ausente.s).projecoes.status, 'idle');
  assert.ok(ausente.logs.length && ausente.logs.every((l) => /CLI ausente/.test(l)), ausente.logs.join(' | '));
  const lento = path.join(os.tmpdir(), 'cli-lento.sh'); fs.writeFileSync(lento, '#!/bin/sh\nsleep 5\n', { mode: 0o755 });
  const m = mundo(t, { cli: lento, prazoMs: 100 }), t0 = Date.now();
  m.h.definirObjetivo(m.s, 'Entregar relatório', 'Relatório pronto');
  await m.fim();
  assert.equal(m.h.desde(m.s).projecoes.objetivo.estado, 'concluido');
  assert.ok(m.logs.some((l) => /prazo esgotado/.test(l)), m.logs.join(' | '));
  assert.ok(Date.now() - t0 < 4000, 'o prazo curto corta o CLI travado');
});
