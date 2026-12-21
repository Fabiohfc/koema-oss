// CAL5 · assentos: lotação por horário e saída individual sem apagar o grupo. Espec: evidencias/retomada-maquina-a/cal5-assentos/F3.md.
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
function montar(dados = fs.mkdtempSync(path.join(os.tmpdir(), 'cal5-'))) {
  const agora = () => Date.UTC(2026, 10, 30, 12, 0);
  let reservas;
  const agenda = criarAgenda({ dir: path.join(dados, 'reunioes_cal'), agora, gravador: { ocupado: () => false }, ocupadosExtra: () => reservas.ocupados() });
  const tipos = criarTiposEvento({ dados });
  reservas = criarReservas({ dados, tipos, agenda, agora });
  return { dados, agenda, tipos, reservas };
}
function preparar(lugares = 2) {
  const m = montar();
  m.agenda.configurarDisponibilidade({ fuso: 'America/Sao_Paulo', semana: { 1: [['10:00', '12:00']] } });
  const t = m.tipos.criar({ opId: randomUUID(), titulo: 'Oficina sintética', duracao: 30, encontro: 'online', lugares });
  m.tipos.estado({ id: t.id, rev: 1, ativo: true });
  return { ...m, tipo: t.id, t };
}
const slot = (m, inicio, cliente) => m.reservas.horarios(m.tipo, cliente).slots.find((s) => s.inicio === inicio);
const reserva = (m, inicio, nome, extra = {}) => m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio, nome, ...extra });

test('CAL5 S1 · lugares no tipo: 1–20, padrão 1, forma antiga preservada', () => {
  const m = montar();
  const um = m.tipos.criar({ opId: randomUUID(), titulo: 'Individual', duracao: 30, encontro: 'online' });
  assert.equal(Object.hasOwn(um, 'lugares'), false); // forma do CAL1 intacta quando é 1
  const dois = m.tipos.criar({ opId: randomUUID(), titulo: 'Dupla', duracao: 30, encontro: 'online', lugares: 2 });
  assert.equal(dois.lugares, 2);
  m.tipos.estado({ id: dois.id, rev: 1, ativo: true });
  assert.equal(m.tipos.ver(dois.id).lugares, 2);
  for (const l of [0, 21, 1.5, '2']) assert.throws(() => m.tipos.criar({ opId: randomUUID(), titulo: 'x', duracao: 30, encontro: 'online', lugares: l }), status(400), String(l));
});

test('CAL5 S2 · dois assentos no mesmo grupo, lotação e saída individual', () => {
  const m = preparar(2);
  assert.deepEqual([slot(m, H(10)).lugares, slot(m, H(10)).ocupados], [2, 0]);
  const a = reserva(m, H(10), 'A');
  assert.match(a.grupo, /^g_[0-9a-f]{16}$/);
  assert.deepEqual([slot(m, H(10)).ocupados], [1]);
  const b = reserva(m, H(10), 'B');
  assert.equal(b.grupo, a.grupo);
  assert.notEqual(b.uid, a.uid);
  assert.equal(slot(m, H(10)), undefined, 'lotado some');
  assert.throws(() => reserva(m, H(10), 'C'), status(409));
  assert.ok(!m.agenda.livres({ dias: 7, duracao: 30 }).slots.some((s) => s.inicio === H(10)));
  m.reservas.cancelar({ uid: b.uid });
  const va = montar(m.dados).reservas.ver(a.uid);
  assert.deepEqual([va.estado, va.grupo, va.lugares, va.ocupados], ['confirmada', a.grupo, 2, 1]);
  assert.equal(slot(m, H(10)).ocupados, 1);
  const c = reserva(m, H(10), 'C');
  assert.equal(c.grupo, a.grupo);
});

test('CAL5 S2 · hold segura um lugar; outro tipo sobreposto tira o horário; remarcar leva só o assento', () => {
  const m = preparar(2);
  const X = randomUUID(), Y = randomUUID();
  reserva(m, H(10), 'A');
  m.reservas.segurar({ cliente: X, tipo: m.tipo, inicio: H(10) });
  assert.equal(slot(m, H(10), Y), undefined, 'último lugar seguro por X');
  assert.ok(slot(m, H(10), X));
  const outro = m.tipos.criar({ opId: randomUUID(), titulo: 'Individual', duracao: 30, encontro: 'online' });
  m.tipos.estado({ id: outro.id, rev: 1, ativo: true });
  m.reservas.reservar({ opId: randomUUID(), tipo: outro.id, inicio: H(11), nome: 'Z' });
  assert.equal(slot(m, H(11)), undefined);
  const b = reserva(m, H(10, 30), 'B');
  const grupo10 = JSON.parse(fs.readFileSync(path.join(m.dados, 'reservas', 'reservas.json'), 'utf8')).reservas.find((r) => r.inicio === H(10)).grupo;
  const n = m.reservas.remarcar({ opId: randomUUID(), uid: b.uid, inicio: H(10), cliente: X });
  assert.equal(n.grupo, m.reservas.ver(n.uid).grupo);
  assert.equal(n.grupo, grupo10); // F4b rebase: o assento entra no grupo JÁ existente do novo horário
  assert.notEqual(n.grupo, b.grupo);
  assert.equal(m.reservas.ver(b.uid).estado, 'remarcada'); // só o assento B saiu do horário antigo
  assert.equal(slot(m, H(10, 30), Y).ocupados ?? 0, 0); // o horário antigo voltou inteiro
  assert.equal(slot(m, H(10), Y), undefined);
});

// F4b rebase (Inkling): arquivo antigo sem `lugares` vale 1; e a agenda dá à reserva os horários sem descontar reservas (semExtras),
// enquanto a Agenda N1 do dono continua descontando qualquer assento confirmado.
test('CAL5 · tipo antigo sem lugares vale 1; livresPara semExtras não desconta reservas, a Agenda N1 sim', () => {
  const m = preparar(2);
  const arqT = path.join(m.dados, 'reservas', 'tipos.json'), dt = JSON.parse(fs.readFileSync(arqT, 'utf8'));
  const antigo = { ...dt.tipos[0], id: 't_' + 'b'.repeat(16) }; delete antigo.lugares;
  dt.tipos.push(antigo); fs.writeFileSync(arqT, JSON.stringify(dt), { mode: 0o600 });
  const t1 = m.reservas.horarios(antigo.id).slots.find((s) => s.inicio === H(10, 30));
  assert.equal(t1.lugares ?? 1, 1);
  reserva(m, H(10), 'A');
  assert.ok(m.agenda.livresPara({ dias: 7, duracao: 30, semExtras: true }).slots.some((s) => s.inicio === H(10)));
  assert.ok(!m.agenda.livresPara({ dias: 7, duracao: 30 }).slots.some((s) => s.inicio === H(10)));
  assert.ok(!m.agenda.livres({ dias: 7, duracao: 30 }).slots.some((s) => s.inicio === H(10)));
});

test('CAL5 · capacidade 1 continua igual ao CAL2 e tela', () => {
  const m = preparar(1);
  const r = reserva(m, H(10), 'A');
  assert.equal(slot(m, H(10)), undefined);
  const d = JSON.parse(fs.readFileSync(path.join(m.dados, 'reservas', 'reservas.json'), 'utf8')).reservas[0];
  assert.match(d.grupo, /^g_/); // grupo também para capacidade 1 (um assento só)
  assert.equal(r.estado, 'confirmada');
  const tela = fs.readFileSync(new URL('../src/v2/TiposEvento.tsx', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/v2/ReservaLocal.tsx', import.meta.url), 'utf8');
  for (const t of ['Lugares por horário', 'lugares livres', 'Assento ']) assert.ok(tela.includes(t), t);
  // F4c rebase (Inkling): a reserva mostra "Assento … no grupo …" sempre que tem grupo, também com 1 lugar (S3)
  assert.match(tela, /\{reserva\.grupo && <p className="k-meta" data-reserva-grupo=\{reserva\.grupo\}>\{'Assento '\}<code>\{reserva\.uid\}<\/code> no grupo <code>\{reserva\.grupo\}<\/code>/);
  // F4b rebase r3 (Inkling): por horário, "N de M lugares livres" só quando M > 1, com N = M − ocupados
  assert.match(tela, /\{quando\(s\.inicio\)\}\{\(s\.lugares \?\? 1\) > 1 \? ` · \$\{\(s\.lugares \?\? 1\) - \(s\.ocupados \?\? 0\)\} de \$\{s\.lugares\} lugares livres` : ''\}/);
});

// F4 rebase (Inkling F4a/F4b): lacunas de S1/S2 cobertas.
test('CAL5 · opId com outros lugares 409; lugares 1 gravado à mão vale; corrida pelo último lugar; reinício mantém o grupo', async () => {
  const m = montar();
  m.agenda.configurarDisponibilidade({ fuso: 'America/Sao_Paulo', semana: { 1: [['10:00', '12:00']] } });
  const pedido = { opId: randomUUID(), titulo: 'Oficina sintética', duracao: 30, encontro: 'online', lugares: 2 };
  const t = m.tipos.criar(pedido);
  assert.deepEqual(m.tipos.criar(pedido), t); // mesmo opId e mesmos dados: mesmo registro
  assert.equal(m.tipos.listar().length, 1); // sem duplicar
  assert.throws(() => m.tipos.criar({ ...pedido, lugares: 3 }), (e) => e.status === 409);
  m.tipos.estado({ id: t.id, rev: 1, ativo: true });
  // arquivo de tipos com lugares: 1 explícito (editado à mão) continua válido
  const arqT = path.join(m.dados, 'reservas', 'tipos.json'), dt = JSON.parse(fs.readFileSync(arqT, 'utf8'));
  dt.tipos.push({ ...dt.tipos[0], id: 't_' + 'a'.repeat(16), lugares: 1 }); fs.writeFileSync(arqT, JSON.stringify(dt), { mode: 0o600 });
  assert.equal(m.tipos.listar().length, 2);
  const mm = { ...m, tipo: t.id };
  reserva(mm, H(10), 'A');
  const rotas = {};
  registrarReservas({ leitura: () => {}, escrita: (c, h) => { rotas[c] = h; } }, m.reservas);
  const pede = (nome) => Promise.resolve().then(() => rotas['/api/k/reservas/reservar']({ opId: randomUUID(), tipo: t.id, inicio: H(10), nome }));
  const r = await Promise.allSettled([pede('B'), pede('C')]);
  assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(r.find((x) => x.status === 'rejected').reason.status, 409);
  const outra = montar(m.dados); // reinício
  const lista = JSON.parse(fs.readFileSync(path.join(m.dados, 'reservas', 'reservas.json'), 'utf8')).reservas;
  assert.equal(new Set(lista.map((x) => x.grupo)).size, 1);
  assert.deepEqual([outra.reservas.ver(lista[1].uid).ocupados, outra.reservas.ver(lista[1].uid).lugares], [2, 2]);
});

// F4a rebase (Inkling): reserva do MESMO tipo que se sobrepõe mas começa em outro instante (grade mudou) também tira o horário:
// é outro encontro do dono no mesmo período; dois grupos não coexistem. Assentos só se somam no mesmo início.
test('CAL5 · mesmo tipo sobreposto com outro início tira o horário (não vira assento)', () => {
  const m = preparar(2);
  reserva(m, H(10), 'A');
  m.agenda.configurarDisponibilidade({ fuso: 'America/Sao_Paulo', semana: { 1: [['10:15', '12:15']] } }); // grade desloca 15 min
  assert.equal(slot(m, H(10, 15)), undefined); // 10:15–10:45 cruza 10:00–10:30
  assert.ok(slot(m, H(10, 45)));
});
