// CAL6 · reserva recorrente semanal: uma confirmação, ocorrências individuais, cancelar uma ou as restantes.
// Espec: evidencias/retomada-maquina-a/cal6-serie/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarTiposEvento } from '../servidor/reservas/tipos.mjs';
import { criarReservas } from '../servidor/reservas/reservas.mjs';
import { criarAgenda } from '../servidor/reunioes_cal/agenda.mjs';

const SEM = 7 * 86_400_000;
const status = (n) => (e) => e.status === n;
function preparar({ fuso = 'America/Sao_Paulo', agora0 = Date.UTC(2026, 10, 30, 12, 0), lugares } = {}) {
  const relogio = { t: agora0 }, agora = () => relogio.t;
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'cal6-'));
  let reservas;
  const agenda = criarAgenda({ dir: path.join(dados, 'reunioes_cal'), agora, gravador: { ocupado: () => false }, ocupadosExtra: () => reservas.ocupados() });
  agenda.configurarDisponibilidade({ fuso, semana: { 1: [['10:00', '12:00']] } });
  const tipos = criarTiposEvento({ dados });
  const t = tipos.criar({ opId: randomUUID(), titulo: 'Mentoria sintética', duracao: 30, encontro: 'online', ...(lugares ? { lugares } : {}) });
  tipos.estado({ id: t.id, rev: 1, ativo: true });
  reservas = criarReservas({ dados, tipos, agenda, agora });
  return { relogio, reservas, agenda, tipo: t.id, dados };
}
const H = (hh, mm = 0) => Date.UTC(2026, 10, 30, hh + 3, mm);
const serie = (m, inicio, semanas, extra = {}) => m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio, nome: 'Pessoa', semanas, ...extra });

test('CAL6 S1 · três semanas: uma confirmação, três UIDs, mesma série, tudo fora da lista', () => {
  const m = preparar();
  const pedido = { opId: randomUUID(), tipo: m.tipo, inicio: H(10), nome: 'Pessoa', semanas: 3 };
  const r = m.reservas.reservar(pedido);
  assert.match(r.serie, /^s_[0-9a-f]{16}$/);
  assert.deepEqual(r.reservas.map((x) => x.inicio), [H(10), H(10) + SEM, H(10) + 2 * SEM]);
  assert.equal(new Set(r.reservas.map((x) => x.uid)).size, 3);
  assert.ok(r.reservas.every((x) => x.serie === r.serie && x.estado === 'confirmada'));
  assert.deepEqual(m.reservas.reservar(pedido), r);
  const livres = m.agenda.livresPara({ dias: 21, duracao: 30, horizonteMax: 42 }).slots.map((s) => s.inicio);
  for (const x of r.reservas) assert.ok(!livres.includes(x.inicio));
  const v = m.reservas.ver(r.reservas[1].uid);
  assert.deepEqual(v.ocorrencias.map((o) => [o.uid, o.estado]), r.reservas.map((x) => [x.uid, 'confirmada']));
});

test('CAL6 S1 · tudo ou nada; lugares > 1 recusa; semanas fora de 2–6 recusa', () => {
  const m = preparar();
  const ocup = serie(m, H(10), 3); // fica ocupada só a 3ª semana
  m.reservas.cancelar({ uid: ocup.reservas[0].uid }); m.reservas.cancelar({ uid: ocup.reservas[1].uid });
  const antes = fs.readFileSync(path.join(m.dados, 'reservas', 'reservas.json'), 'utf8');
  assert.throws(() => serie(m, H(10), 3), status(409));
  assert.equal(fs.readFileSync(path.join(m.dados, 'reservas', 'reservas.json'), 'utf8'), antes);
  for (const s of [1, 7, 2.5, '3']) assert.throws(() => serie(m, H(11), s), status(400), String(s));
  const g = preparar({ lugares: 2 });
  assert.throws(() => serie(g, H(10), 2), status(400));
});

test('CAL6 S1 · mesma hora local através do horário de verão (New York, mar/2027)', () => {
  const m = preparar({ fuso: 'America/New_York', agora0: Date.UTC(2027, 2, 1, 12, 0) }); // segunda 01/03/2027 07:00 EST
  const r = m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: Date.UTC(2027, 2, 1, 15, 0), nome: 'P', semanas: 3 });
  assert.deepEqual(r.reservas.map((x) => x.inicio), [Date.UTC(2027, 2, 1, 15, 0), Date.UTC(2027, 2, 8, 15, 0), Date.UTC(2027, 2, 15, 14, 0)]); // 10:00 local nas três
});

test('CAL6 S2 · cancelar só uma e cancelar as restantes, sem tocar outra série nem as passadas', () => {
  const m = preparar();
  const a = serie(m, H(10), 3), b = serie(m, H(11), 3);
  m.reservas.cancelar({ uid: a.reservas[1].uid });
  assert.deepEqual(m.reservas.ver(a.reservas[0].uid).ocorrencias.map((o) => o.estado), ['confirmada', 'cancelada', 'confirmada']);
  m.relogio.t = H(11) + 60_000; // a 1ª de b já começou
  m.reservas.cancelar({ uid: b.reservas[1].uid, restantes: true });
  assert.deepEqual(m.reservas.ver(b.reservas[0].uid).ocorrencias.map((o) => o.estado), ['confirmada', 'cancelada', 'cancelada']);
  assert.deepEqual(m.reservas.ver(a.reservas[0].uid).ocorrencias.map((o) => o.estado), ['confirmada', 'cancelada', 'confirmada']);
  const tela = fs.readFileSync(new URL('../src/v2/ReservaLocal.tsx', import.meta.url), 'utf8');
  for (const t of ['Repetir toda semana', 'Cancelar só esta', 'Cancelar esta e as próximas', 'ocorrências']) assert.ok(tela.includes(t), t);
});

test('CAL6 (triagem Codex #1) · "esta e as próximas" parte da ocorrência escolhida: as anteriores, mesmo no futuro, ficam confirmadas', () => {
  const m = preparar();
  const a = serie(m, H(10), 3);
  m.reservas.cancelar({ uid: a.reservas[1].uid, restantes: true }); // as 3 estão no futuro; clica na 2ª
  assert.deepEqual(m.reservas.ver(a.reservas[0].uid).ocorrencias.map((o) => o.estado), ['confirmada', 'cancelada', 'cancelada'], 'a 1ª, anterior à escolhida, não pode ser cancelada');
  const r = m.reservas.cancelar({ uid: a.reservas[2].uid, restantes: true }); // clicar na última cancela só a última
  assert.deepEqual([r.canceladas.length], [0], 'a 3ª já estava cancelada: nada novo');
});

test('CAL6 (triagem Codex #2) · horizonteMax é inteiro entre 14 e 42: NaN, texto e valores gigantes não desarmam o teto', () => {
  const m = preparar();
  for (const h of [Number.NaN, '42', 99, 13, 0, -1, Infinity, 20.5]) assert.throws(() => m.agenda.livresPara({ dias: 15, duracao: 30, horizonteMax: h }), /horizonteMax|dias de 1 a/, String(h));
  assert.doesNotThrow(() => m.agenda.livresPara({ dias: 42, duracao: 30, horizonteMax: 42 }));
  assert.throws(() => m.agenda.livresPara({ dias: 15, duracao: 30 }), /dias de 1 a 14/, 'o padrão publicado continua recusando 15');
});
