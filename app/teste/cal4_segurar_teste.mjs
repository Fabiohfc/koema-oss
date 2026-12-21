// CAL4 · segurar o horário escolhido por um prazo e reabri-lo quando vence. Espec: evidencias/retomada-maquina-a/cal4-segurar/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarTiposEvento } from '../servidor/reservas/tipos.mjs';
import { criarReservas, registrarReservas } from '../servidor/reservas/reservas.mjs';
import { criarAgenda } from '../servidor/reunioes_cal/agenda.mjs';

const H = (hh, mm = 0) => Date.UTC(2026, 10, 30, hh + 3, mm);
const status = (n) => (e) => e.status === n;
function preparar({ somenteLeitura = false } = {}) {
  const relogio = { t: Date.UTC(2026, 10, 30, 12, 0) }, agora = () => relogio.t;
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'cal4-'));
  let reservas;
  const agenda = criarAgenda({ dir: path.join(dados, 'reunioes_cal'), agora, gravador: { ocupado: () => false }, ocupadosExtra: () => reservas.ocupados() });
  agenda.configurarDisponibilidade({ fuso: 'America/Sao_Paulo', semana: { 1: [['10:00', '12:00']] } });
  const tipos = criarTiposEvento({ dados });
  const t = tipos.criar({ opId: randomUUID(), titulo: 'Consulta sintética', duracao: 30, encontro: 'online' });
  tipos.estado({ id: t.id, rev: 1, ativo: true });
  reservas = criarReservas({ dados, tipos, agenda, agora, somenteLeitura });
  return { relogio, reservas, agenda, tipo: t.id, dados };
}
const B = randomUUID(), C = randomUUID();
const ve = (m, cliente) => m.reservas.horarios(m.tipo, cliente).slots.map((s) => s.inicio);

test('CAL4 S1 · segurar tira o horário só dos outros, por 5 minutos', () => {
  const m = preparar();
  const s = m.reservas.segurar({ cliente: B, tipo: m.tipo, inicio: H(10) });
  assert.deepEqual([s.inicio, s.fim, s.expiraEm], [H(10), H(10, 30), m.relogio.t + 5 * 60_000]);
  assert.ok(ve(m, B).includes(H(10)));
  assert.ok(!ve(m, C).includes(H(10)));
  assert.ok(!ve(m, undefined).includes(H(10)));
  assert.ok(m.agenda.livres({ dias: 7, duracao: 30 }).slots.some((x) => x.inicio === H(10))); // a Agenda do dono não desconta hold
  assert.throws(() => m.reservas.segurar({ cliente: C, tipo: m.tipo, inicio: H(10) }), status(409));
  assert.throws(() => m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(10), nome: 'C', cliente: C }), status(409));
  assert.throws(() => m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(10), nome: 'Sem cliente' }), status(409));
  m.relogio.t += 5 * 60_000 + 1;
  assert.ok(ve(m, C).includes(H(10)), 'vencido, volta para os outros');
  assert.doesNotThrow(() => m.reservas.segurar({ cliente: C, tipo: m.tipo, inicio: H(10) }));
});

test('CAL4 S1 · um hold por cliente, liberar, confirmar consome', () => {
  const m = preparar();
  m.reservas.segurar({ cliente: B, tipo: m.tipo, inicio: H(10) });
  m.reservas.segurar({ cliente: B, tipo: m.tipo, inicio: H(11) });
  assert.ok(ve(m, C).includes(H(10)) && !ve(m, C).includes(H(11)));
  m.reservas.liberar({ cliente: B });
  assert.ok(ve(m, C).includes(H(11)));
  m.reservas.segurar({ cliente: B, tipo: m.tipo, inicio: H(11) });
  const r = m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(11), nome: 'B', cliente: B });
  assert.equal(r.estado, 'confirmada');
  assert.ok(!ve(m, B).includes(H(11)) && !ve(m, C).includes(H(11)));
  m.reservas.segurar({ cliente: C, tipo: m.tipo, inicio: H(10, 30) });
  assert.throws(() => m.reservas.remarcar({ opId: randomUUID(), uid: r.uid, inicio: H(10, 30), cliente: B }), status(409));
});

// F4 rebase r2 (Inkling): remarcar também consome o hold do próprio cliente; e recusa (teto) não consome a escolha.
test('CAL4 S1 · remarcar consome o próprio hold; recusa por teto não consome', () => {
  const m = preparar();
  const r = m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(10), nome: 'B' });
  m.reservas.segurar({ cliente: B, tipo: m.tipo, inicio: H(11) });
  const n = m.reservas.remarcar({ opId: randomUUID(), uid: r.uid, inicio: H(11), cliente: B });
  assert.equal(n.estado, 'confirmada');
  assert.equal(m.reservas.liberar({ cliente: B }).liberado, false); // já consumido
  // teto: completa a lista até 500 com reservas canceladas sintéticas e tenta remarcar segurando outro horário
  const arq = path.join(m.dados, 'reservas', 'reservas.json'), d = JSON.parse(fs.readFileSync(arq, 'utf8'));
  const base = d.reservas.find((x) => x.uid === n.uid);
  while (d.reservas.length < 500) d.reservas.push({ ...base, uid: 'r_' + randomUUID().replace(/-/g, '').slice(0, 16), opId: randomUUID(), estado: 'cancelada', original: undefined });
  fs.writeFileSync(arq, JSON.stringify(d), { mode: 0o600 });
  m.reservas.segurar({ cliente: B, tipo: m.tipo, inicio: H(11, 30) });
  assert.throws(() => m.reservas.remarcar({ opId: randomUUID(), uid: n.uid, inicio: H(11, 30), cliente: B }), status(409));
  assert.ok(!ve(m, C).includes(H(11, 30))); // a escolha de B continua segura
  assert.equal(m.reservas.liberar({ cliente: B }).liberado, true);
});

test('CAL4 S1 · validação, teto e só leitura', () => {
  const m = preparar();
  for (const ruim of [{ cliente: 'x' }, { cliente: undefined }, { inicio: 'x' }, { inicio: H(10, 10) }]) {
    assert.throws(() => m.reservas.segurar({ cliente: B, tipo: m.tipo, inicio: H(10), ...ruim }), (e) => [400, 409].includes(e.status), JSON.stringify(ruim));
  }
  assert.throws(() => m.reservas.segurar({ cliente: B, tipo: 't_0000000000000000', inicio: H(10) }), status(404));
  const so = preparar({ somenteLeitura: true });
  assert.throws(() => so.reservas.segurar({ cliente: B, tipo: so.tipo, inicio: H(10) }), status(403));
  assert.throws(() => so.reservas.liberar({ cliente: B }), status(403));
});

// F4b rebase (Inkling): o teto de 200 holds vivos, de verdade; trocar o próprio não conta; vencido libera vaga.
test('CAL4 S1 · teto de 200 holds vivos', () => {
  const m = preparar();
  const semana = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, [['00:00', '23:30']]]));
  m.agenda.configurarDisponibilidade({ fuso: 'America/Sao_Paulo', semana });
  const clientes = [];
  for (let i = 0; i < 200; i++) {
    const cli = randomUUID(), livre = ve(m, cli)[0];
    m.reservas.segurar({ cliente: cli, tipo: m.tipo, inicio: livre });
    clientes.push(cli);
  }
  const outro = randomUUID();
  assert.throws(() => m.reservas.segurar({ cliente: outro, tipo: m.tipo, inicio: ve(m, outro)[0] }), status(409)); // 201º
  assert.ok(m.reservas.segurar({ cliente: clientes[0], tipo: m.tipo, inicio: ve(m, clientes[0])[1] }).expiraEm); // trocar o próprio passa
  m.relogio.t += 5 * 60_000 + 1; // todos vencem
  assert.ok(m.reservas.segurar({ cliente: outro, tipo: m.tipo, inicio: ve(m, outro)[0] }).expiraEm);
});

// F4a rebase (Inkling): repetir um reservar já confirmado devolve o recibo e NÃO apaga outro hold que o cliente fez depois
// (o hold do horário confirmado já foi consumido na 1ª vez; um hold vivo nessa hora é outra escolha do cliente).
test('CAL4 S1 · repetição do reservar não mexe em hold novo do cliente', () => {
  const m = preparar();
  m.reservas.segurar({ cliente: B, tipo: m.tipo, inicio: H(10) });
  const pedido = { opId: randomUUID(), tipo: m.tipo, inicio: H(10), nome: 'Pessoa', cliente: B };
  const r = m.reservas.reservar(pedido);
  m.reservas.segurar({ cliente: B, tipo: m.tipo, inicio: H(11) }); // nova escolha
  assert.deepEqual(m.reservas.reservar(pedido), r);
  assert.ok(!ve(m, C).includes(H(11))); // H(11) continua segura para B
});

test('CAL4 · rotas, ponte e tela', () => {
  const l = [], e = [];
  registrarReservas({ leitura: (c) => l.push(c), escrita: (c) => e.push(c) }, preparar().reservas);
  assert.ok(e.includes('/api/k/reservas/segurar') && e.includes('/api/k/reservas/liberar'));
  const ponte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(ponte, /\.\.\.\(ENSAIO && Number\(process\.env\.KOEMA_UI_RESERVA_TTL_MS\) >= 1000 \? \{ ttlMs: Number\(process\.env\.KOEMA_UI_RESERVA_TTL_MS\) \} : \{\}\)/); // TTL curto só em ensaio (fora dele, 5 min)
  const tela = fs.readFileSync(new URL('../src/v2/ReservaLocal.tsx', import.meta.url), 'utf8');
  for (const t of ['reservas/segurar', 'reservas/liberar', 'Horário seguro para você até ', 'acabou de ser escolhido por outra pessoa']) assert.ok(tela.includes(t), t);
  // F4b rebase r1 (Inkling): ensaio = KOEMA_UI_DADOS; a lista recarrega a cada 15 s; desistir e fechar a aba liberam o hold
  assert.match(ponte, /const ENSAIO = Boolean\(process\.env\.KOEMA_UI_DADOS\);/);
  assert.match(tela, /useRota<\{ fuso: string; slots: Slot\[\] \}>\(`reservas\/horarios\?tipo=\$\{encodeURIComponent\(tipo\)\}&cliente=\$\{cliente\}`, 15_000\)/);
  assert.match(tela, /const desiste = \(\) => \{[^}]*manda\('reservas\/liberar', \{ cliente \}\)/);
  assert.match(tela, /window\.addEventListener\('pagehide', libera\)/);
  assert.match(tela, /comToken\('\/api\/k\/reservas\/liberar', \{ method: 'POST', keepalive: true,/);
  assert.match(tela, /return \(\) => \{ window\.removeEventListener\('pagehide', libera\); libera\(\); \};/);
});
