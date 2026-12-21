// /objetivo em conversa confidencial com motor de nuvem: a falha de privacidade só o dono resolve. O objetivo pausa de forma durável
// (evento no log), não é retomado em partida nova e volta a valer com mensagem nova do dono. limite_execucao continua retomável.
// Caso real: s_49c7 retomou 11 vezes, uma por abertura do app, sempre recusada. Rodar: node --test teste/objetivo_privacidade_teste.mjs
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
const RECUSA = 'Conversa confidencial: só fontes locais. Nada foi enviado para fora desta máquina.';

function mundo(t) {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'objpriv-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  fs.mkdirSync(path.join(casa, 'area'));
  const estado = { local: false }, logs = [], store = path.join(casa, 'objetivos');
  // Cada "partida" é um harness novo sobre o mesmo diretório (o log da sessão é o que sobrevive ao reinício).
  const partida = () => criarHarness({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'area'), home: casa, sincronizadas: { pastas: [], falhas: [] },
    motor: async function* ({ mensagens }) {
      if (!estado.local) throw new Error(RECUSA);
      const juiz = String(mensagens[0]?.content || '').startsWith('Objetivo:');
      yield { tipo: 'texto', delta: juiz ? '{"cumprido": true, "motivo": "feito"}' : 'Etapa feita.' };
    } });
  const h = partida(), s = h.novaSessao().sessao;
  const ponte = criarPonteObjetivo({ cli: CLI, dono: 'app:teste', env: { ...process.env, KOEMA_OBJETIVOS: store }, eventos: (id) => h.logDe(id).eventos(), log: (m) => logs.push(m) });
  h.assinar(s, (m) => ponte.ouvir(s, m.evento));
  const fim = async (hh = h) => { for (let i = 0; i < 5; i++) { await hh.espera(s); for (let j = 0; j < 20; j++) await new Promise(setImmediate); await ponte.pronto(); } };
  const ler = () => JSON.parse(fs.readFileSync(path.join(store, 'objetivos.json'), 'utf8'))[`app-${s}`];
  return { h, s, estado, partida, fim, ler, logs, eventos: (hh = h) => hh.logDe(s).eventos() };
}

test('falha de privacidade pausa o /objetivo de forma durável; nova partida não retoma; mensagem do dono reativa', { skip: !temPython && 'sem python3' }, async (t) => {
  const m = mundo(t);
  m.h.definirObjetivo(m.s, 'Entregar relatório', 'Relatório pronto');
  await m.fim();
  const ev = m.eventos(), pausa = ev.filter((e) => e.type === 'objetivo.pausado');
  assert.equal(ev.findLast((e) => e.type === 'turn.end').payload.falha.tipo, 'privacidade');
  assert.equal(pausa.length, 1, 'uma pausa durável no log');
  assert.equal(pausa[0].payload.motivo, 'privacidade');
  assert.match(pausa[0].payload.nota, /fonte local/); assert.match(pausa[0].payload.nota, /\/objetivo novo/);
  assert.ok(!ev.some((e) => e.type === 'objetivo.juiz'), 'sem juiz: ele também iria para a nuvem');
  assert.equal(ev.filter((e) => e.type === 'turn.start').length, 1, 'nenhuma retomada automática');
  assert.equal(m.h.desde(m.s).projecoes.objetivo.estado, 'pausado');
  assert.match(m.h.desde(m.s).projecoes.objetivo.nota, /Objetivo pausado/);
  assert.equal(m.ler().status, 'pausado', m.logs.join(' | '));

  // Segunda e terceira partidas simuladas: harness novo sobre o mesmo log.
  for (let i = 0; i < 2; i++) {
    const h2 = m.partida();
    assert.deepEqual(h2.retomarObjetivos(), [], `partida ${i + 2}: pausado não retoma`);
    assert.equal(m.eventos(h2).filter((e) => e.type === 'turn.start').length, 1);
    assert.equal(m.eventos(h2).filter((e) => e.type === 'objetivo.pausado').length, 1, 'não duplica a pausa');
  }

  // Dono troca para fonte local e manda mensagem: o objetivo volta a valer (juiz roda e conclui; store reabre e conclui).
  m.estado.local = true;
  m.h.enviar(m.s, 'troquei para o modelo local, continue');
  assert.equal(m.h.desde(m.s).projecoes.objetivo.estado, 'andando');
  await m.fim();
  assert.ok(m.eventos().some((e) => e.type === 'objetivo.juiz' && e.payload.cumprido === true), 'juiz voltou a julgar');
  assert.equal(m.h.desde(m.s).projecoes.objetivo.estado, 'concluido');
  assert.equal(m.ler().status, 'concluido', m.logs.join(' | '));
});

test('log antigo (sem evento de pausa) com recusa de privacidade: a partida pausa em vez de retomar', async (t) => {
  const m = mundo(t);
  m.estado.local = true; m.h.definirObjetivo(m.s, 'A', 'A'); await m.fim();
  m.h.logDe(m.s).acrescenta('task.marked', { proximo: 'B', criterio: 'B', objetivo: true }, { origem: 'tela' });
  const log = m.h.logDe(m.s), turno = m.h.desde(m.s).projecoes.turnos.length + 1;
  log.acrescenta('turn.start', { modo: 'escrita_aprovada', cliente: { id: 'continua_auto', tipo: 'automação' } }, { turno, origem: 'servidor' });
  log.acrescenta('turn.end', { reason: 'error', erro: RECUSA }, { turno }); // sem `falha`, como logs antigos
  const h2 = m.partida();
  assert.deepEqual(h2.retomarObjetivos(), []);
  assert.equal(m.eventos(h2).findLast((e) => e.type === 'objetivo.pausado')?.payload.motivo, 'privacidade');
});

test('falha limite_execucao continua retomável na partida', async (t) => {
  const m = mundo(t);
  m.estado.local = true; m.h.definirObjetivo(m.s, 'A', 'A'); await m.fim();
  m.h.logDe(m.s).acrescenta('task.marked', { proximo: 'B', criterio: 'B', objetivo: true }, { origem: 'tela' });
  const log = m.h.logDe(m.s), turno = m.h.desde(m.s).projecoes.turnos.length + 1;
  log.acrescenta('turn.start', { modo: 'escrita_aprovada' }, { turno, origem: 'tela' });
  log.acrescenta('turn.end', { reason: 'error', erro: 'teto de tempo por turno', falha: { tipo: 'limite_execucao' } }, { turno });
  const h2 = m.partida();
  const r = h2.retomarObjetivos();
  assert.equal(r.length, 1, 'limite_execucao retoma');
  assert.ok(!m.eventos(h2).some((e) => e.type === 'objetivo.pausado'));
  await h2.espera(m.s);
});
