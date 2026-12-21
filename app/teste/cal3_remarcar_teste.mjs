// CAL3 · remarcar reserva pelo código, ligando-a à original. Espec: evidencias/retomada-maquina-a/cal3-remarcar/F3.md.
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

const AGORA = Date.UTC(2026, 10, 30, 12, 0);
const H = (hh, mm = 0) => Date.UTC(2026, 10, 30, hh + 3, mm);
const status = (n) => (e) => e.status === n;
function montar(dados = fs.mkdtempSync(path.join(os.tmpdir(), 'cal3-')), { somenteLeitura = false } = {}) {
  let reservas;
  const agenda = criarAgenda({ dir: path.join(dados, 'reunioes_cal'), agora: () => AGORA, gravador: { ocupado: () => false }, ocupadosExtra: () => reservas.ocupados() });
  const tipos = criarTiposEvento({ dados, somenteLeitura });
  reservas = criarReservas({ dados, tipos, agenda, somenteLeitura });
  return { dados, agenda, tipos, reservas };
}
function preparar() {
  const m = montar();
  m.agenda.configurarDisponibilidade({ fuso: 'America/Sao_Paulo', semana: { 1: [['10:00', '12:00']] } });
  const t = m.tipos.criar({ opId: randomUUID(), titulo: 'Consulta sintética', duracao: 30, encontro: 'online' });
  m.tipos.estado({ id: t.id, rev: 1, ativo: true });
  const r = m.reservas.reservar({ opId: randomUUID(), tipo: t.id, inicio: H(10), nome: 'Pessoa' });
  return { ...m, tipo: t.id, r };
}
const livres = (m) => m.reservas.horarios(m.tipo).slots.map((s) => s.inicio);

test('CAL3 S1 · remarcar cria a nova ligada à original e troca os horários', () => {
  const m = preparar();
  const pedido = { opId: randomUUID(), uid: m.r.uid, inicio: H(11) };
  const n = m.reservas.remarcar(pedido);
  assert.match(n.uid, /^r_[0-9a-f]{16}$/);
  assert.notEqual(n.uid, m.r.uid);
  assert.deepEqual([n.inicio, n.fim, n.estado, n.original, n.nome], [H(11), H(11, 30), 'confirmada', m.r.uid, 'Pessoa']);
  assert.deepEqual(m.reservas.remarcar(pedido), n);
  assert.deepEqual(montar(m.dados).reservas.remarcar(pedido), n); // repetição depois de reiniciar: o opId acha a NOVA (a original guarda o opId do reservar)
  assert.throws(() => m.reservas.remarcar({ ...pedido, inicio: H(11, 30) }), status(409));
  const antiga = montar(m.dados).reservas.ver(m.r.uid);
  assert.deepEqual([antiga.estado, antiga.remarcadaPara], ['remarcada', n.uid]);
  assert.equal(montar(m.dados).reservas.ver(n.uid).original, m.r.uid);
  assert.ok(livres(m).includes(H(10)) && !livres(m).includes(H(11)));
  assert.ok(!m.agenda.livres({ dias: 7, duracao: 30 }).slots.some((s) => s.inicio === H(11)));
});

test('CAL3 S1 · recusas: remarcada/cancelada 409, horário ocupado ou o mesmo 409, desconhecida 404, só leitura 403', () => {
  const m = preparar();
  assert.throws(() => m.reservas.remarcar({ opId: randomUUID(), uid: m.r.uid, inicio: H(10) }), status(409)); // o próprio horário
  // opId já usado pelo reservar da original não serve para remarcar: é outra operação, 409 (e nada muda)
  const opOriginal = JSON.parse(fs.readFileSync(path.join(m.dados, 'reservas', 'reservas.json'), 'utf8')).reservas.find((r) => r.uid === m.r.uid).opId;
  assert.throws(() => m.reservas.remarcar({ opId: opOriginal, uid: m.r.uid, inicio: H(10) }), status(409));
  assert.equal(m.reservas.ver(m.r.uid).estado, 'confirmada');
  const outra = m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(11, 30), nome: 'Outra' });
  assert.throws(() => m.reservas.remarcar({ opId: randomUUID(), uid: m.r.uid, inicio: H(11, 30) }), status(409));
  const n = m.reservas.remarcar({ opId: randomUUID(), uid: m.r.uid, inicio: H(10, 30) });
  assert.throws(() => m.reservas.remarcar({ opId: randomUUID(), uid: m.r.uid, inicio: H(11) }), status(409));
  m.reservas.cancelar({ uid: outra.uid });
  assert.throws(() => m.reservas.remarcar({ opId: randomUUID(), uid: outra.uid, inicio: H(11) }), status(409));
  assert.throws(() => m.reservas.remarcar({ opId: randomUUID(), uid: 'r_0000000000000000', inicio: H(11) }), status(404));
  assert.throws(() => m.reservas.remarcar({ opId: 'x', uid: n.uid, inicio: H(11) }), status(400));
  assert.throws(() => montar(m.dados, { somenteLeitura: true }).reservas.remarcar({ opId: randomUUID(), uid: n.uid, inicio: H(11) }), status(403));
  assert.throws(() => m.reservas.cancelar({ uid: m.r.uid }), status(409)); // remarcada não volta a cancelada
});

test('CAL3 · rota, arquivo do CAL2 continua válido e tela', () => {
  const l = [], e = [];
  registrarReservas({ leitura: (c) => l.push(c), escrita: (c) => e.push(c) }, preparar().reservas);
  assert.ok(e.includes('/api/k/reservas/remarcar'));
  const m = preparar();
  const arq = path.join(m.dados, 'reservas', 'reservas.json');
  const d = JSON.parse(fs.readFileSync(arq, 'utf8'));
  assert.equal(Object.hasOwn(d.reservas[0], 'original'), false); // forma do CAL2 sem campos novos
  assert.equal(montar(m.dados).reservas.ver(m.r.uid).estado, 'confirmada');
  const tela = fs.readFileSync(new URL('../src/v2/ReservaLocal.tsx', import.meta.url), 'utf8');
  for (const t of ['Remarcar', 'Confirmar nova data', 'Remarcada de ', 'Reserva remarcada']) assert.ok(tela.includes(t), t);
  // F4b rebase (Inkling): a antiga mostra o código novo e abre a nova (aceite b); a nova mostra de qual veio
  assert.match(tela, /reserva\.estado === 'remarcada' \? 'Reserva remarcada'/);
  assert.match(tela, /\{reserva\.remarcadaPara && <p className="k-meta">Nova reserva: <button type="button"[^>]*onClick=\{\(\) => \{ setCodigo\(reserva\.remarcadaPara!\); void abre\(reserva\.remarcadaPara!\); \}\}>\{reserva\.remarcadaPara\}<\/button>/);
  assert.match(tela, /\{reserva\.original && <p className="k-meta" data-reserva-original=\{reserva\.original\}>\{'Remarcada de '\}<code>\{reserva\.original\}<\/code>/);
});
