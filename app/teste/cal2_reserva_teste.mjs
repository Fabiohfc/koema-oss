// CAL2 · reserva local de um tipo de evento: UID persistente, sem dupla confirmação, cancelar pelo código.
// Espec: evidencias/retomada-maquina-a/cal2-reserva/F3.md.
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

const AGORA = Date.UTC(2026, 10, 30, 12, 0); // segunda 30/11/2026 09:00 em São Paulo
const H = (hh, mm = 0) => Date.UTC(2026, 10, 30, hh + 3, mm); // hora local SP -> ms
const status = (n) => (e) => e.status === n;

function montar(dados = fs.mkdtempSync(path.join(os.tmpdir(), 'cal2-')), { somenteLeitura = false } = {}) {
  let reservas;
  const agenda = criarAgenda({ dir: path.join(dados, 'reunioes_cal'), agora: () => AGORA, gravador: { ocupado: () => false }, ocupadosExtra: () => reservas.ocupados() });
  const tipos = criarTiposEvento({ dados, somenteLeitura });
  reservas = criarReservas({ dados, tipos, agenda, somenteLeitura }); // o relógio é o da agenda
  return { dados, agenda, tipos, reservas };
}
function preparar() {
  const m = montar();
  m.agenda.configurarDisponibilidade({ fuso: 'America/Sao_Paulo', semana: { 1: [['10:00', '12:00']] } });
  const t = m.tipos.criar({ opId: randomUUID(), titulo: 'Consulta sintética', duracao: 30, encontro: 'online' });
  m.tipos.estado({ id: t.id, rev: 1, ativo: true });
  return { ...m, tipo: t.id };
}

test('CAL2 S1 · horários só de tipo ativo, na duração do tipo', () => {
  const m = preparar();
  const h = m.reservas.horarios(m.tipo);
  assert.equal(h.fuso, 'America/Sao_Paulo');
  assert.deepEqual(h.slots.map((s) => s.inicio), [H(10), H(10, 30), H(11), H(11, 30)]);
  const r = m.tipos.criar({ opId: randomUUID(), titulo: 'Rascunho', duracao: 30, encontro: 'online' });
  assert.throws(() => m.reservas.horarios(r.id), status(404));
  assert.throws(() => m.reservas.horarios('t_0000000000000000'), status(404));
});

test('CAL2 S2 · reservar dá UID persistente, repetição segura e tira o horário das duas listas', () => {
  const m = preparar();
  const pedido = { opId: randomUUID(), tipo: m.tipo, inicio: H(10), nome: 'Pessoa Fictícia' };
  const r = m.reservas.reservar(pedido);
  assert.match(r.uid, /^r_[0-9a-f]{16}$/);
  assert.deepEqual([r.inicio, r.fim, r.estado], [H(10), H(10, 30), 'confirmada']);
  assert.deepEqual(m.reservas.reservar(pedido), r);
  assert.throws(() => m.reservas.reservar({ ...pedido, nome: 'Outra' }), status(409));
  assert.ok(!m.reservas.horarios(m.tipo).slots.some((s) => s.inicio === H(10)));
  assert.ok(!m.agenda.livres({ dias: 7, duracao: 30 }).slots.some((s) => s.inicio === H(10)));
  const relido = montar(m.dados).reservas.ver(r.uid);
  assert.deepEqual([relido.uid, relido.estado, relido.nome, relido.tipo.titulo], [r.uid, 'confirmada', 'Pessoa Fictícia', 'Consulta sintética']);
  assert.deepEqual([relido.inicio, relido.fim, relido.tipo.encontro], [H(10), H(10, 30), 'online']); // S3: início, fim e encontro do tipo
  // repetição com espaços em volta do nome: os dois lados são aparados, mesmo recibo (não 409)
  const comEspaco = { opId: randomUUID(), tipo: m.tipo, inicio: H(11), nome: '  Ana  ' };
  const a1 = m.reservas.reservar(comEspaco);
  assert.equal(a1.nome, 'Ana');
  assert.deepEqual(m.reservas.reservar(comEspaco), a1);
  process.platform !== 'win32' && assert.equal(fs.statSync(path.join(m.dados, 'reservas', 'reservas.json')).mode & 0o777, 0o600);
});

test('CAL2 S2 · mesmo horário duas vezes: uma confirma, a outra 409; entradas inválidas 400', () => {
  const m = preparar();
  m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(11), nome: 'A' });
  assert.throws(() => m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(11), nome: 'B' }), status(409));
  assert.throws(() => m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(11, 10), nome: 'C' }), status(409)); // fora da grade
  for (const ruim of [{ nome: '' }, { nome: 'x'.repeat(81) }, { nome: 'a\nb' }, { opId: 'x' }, { inicio: 'amanhã' }]) {
    assert.throws(() => m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(11, 30), nome: 'D', ...ruim }), status(400), JSON.stringify(ruim));
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(m.dados, 'reservas', 'reservas.json'), 'utf8')).reservas.length, 1);
});

// F4 CAL2 rebase (Inkling F4b): os dois pedidos disparados juntos pela rota de escrita, não um depois do outro.
test('CAL2 S2 · corrida: dois reservar simultâneos pela rota dão um 200 e um 409, uma reserva só', async () => {
  const m = preparar(), rotas = {};
  registrarReservas({ leitura: () => {}, escrita: (c, h) => { rotas[c] = h; } }, m.reservas);
  const pede = (nome) => Promise.resolve().then(() => rotas['/api/k/reservas/reservar']({ opId: randomUUID(), tipo: m.tipo, inicio: H(10, 30), nome }));
  const r = await Promise.allSettled([pede('Primeira'), pede('Segunda')]);
  assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(r.find((x) => x.status === 'rejected').reason.status, 409);
  assert.equal(JSON.parse(fs.readFileSync(path.join(m.dados, 'reservas', 'reservas.json'), 'utf8')).reservas.length, 1);
});

// F4 CAL2 rebase (Inkling F4a): livresPara valida a própria faixa (tipo de 5 a 240 min; o piso de 15 é só da consulta da tela N1).
test('CAL2 · livresPara recusa dias/duração/passo fora da faixa e aceita tipo de 5 min', () => {
  const m = preparar();
  for (const ruim of [{ dias: 0, duracao: 30 }, { dias: 15, duracao: 30 }, { dias: 7, duracao: 4, passo: 30 }, { dias: 7, duracao: 241, passo: 30 }, { dias: 7, duracao: '30', passo: 30 }, { dias: 7, duracao: 30, passo: 0 }]) {
    assert.throws(() => m.agenda.livresPara(ruim), status(400), JSON.stringify(ruim));
  }
  assert.ok(m.agenda.livresPara({ dias: 7, duracao: 5 }).slots.length > 0);
});

test('CAL2 S3 · cancelar pelo código persiste, libera o horário e só leitura recusa', () => {
  const m = preparar();
  const r = m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(10, 30), nome: 'Pessoa' });
  const c = m.reservas.cancelar({ uid: r.uid });
  assert.equal(c.estado, 'cancelada');
  assert.deepEqual(m.reservas.cancelar({ uid: r.uid }), c);
  assert.equal(montar(m.dados).reservas.ver(r.uid).estado, 'cancelada');
  assert.ok(m.reservas.horarios(m.tipo).slots.some((s) => s.inicio === H(10, 30)));
  for (const uid of ['r_0000000000000000', '../x', undefined]) assert.throws(() => m.reservas.ver(uid), status(404));
  const so = montar(m.dados, { somenteLeitura: true });
  assert.equal(so.reservas.ver(r.uid).estado, 'cancelada');
  assert.throws(() => so.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(11), nome: 'X' }), status(403));
  assert.throws(() => so.reservas.cancelar({ uid: r.uid }), status(403));
});

test('CAL2 · rotas e ponte', () => {
  const l = [], e = [];
  registrarReservas({ leitura: (c) => l.push(c), escrita: (c) => e.push(c) }, preparar().reservas);
  assert.deepEqual(l, ['/api/k/reservas/horarios', '/api/k/reservas/reserva']);
  assert.deepEqual(e, ['/api/k/reservas/reservar', '/api/k/reservas/remarcar', '/api/k/reservas/segurar', '/api/k/reservas/liberar', '/api/k/reservas/cancelar']); // CAL3 remarcar; CAL4 segurar/liberar
  const ponte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(ponte, /registrarReservas\(ONDA2, RESERVAS\)/);
  assert.match(ponte, /ocupadosExtra: \(\) => RESERVAS\.ocupados\(\)/);
});

// F4 CAL2 (Inkling, achado material): arquivo de reservas ilegível não pode aparecer como "tudo livre" na Agenda.
test('CAL2 · arquivo ilegível: 503 nos livres da Agenda, nos horários e no reservar, sem sobrescrever', () => {
  const m = preparar();
  const arq = path.join(m.dados, 'reservas', 'reservas.json');
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, '{quebrado');
  assert.throws(() => m.agenda.livres({ dias: 7, duracao: 30 }), status(503));
  assert.throws(() => m.reservas.horarios(m.tipo), status(503));
  assert.throws(() => m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(10), nome: 'X' }), status(503));
  assert.equal(fs.readFileSync(arq, 'utf8'), '{quebrado');
});
