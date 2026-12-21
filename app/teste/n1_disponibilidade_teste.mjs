// N1 · horários livres na Agenda (cal-diy: disponibilidade em fuso selecionado, com exceção pontual e horário de verão).
// Espec: evidencias/retomada-maquina-a/n1-disponibilidade/F3.md. Mundo sintético, relógio injetado.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { horariosLivres } from '../servidor/reunioes_cal/disponibilidade.mjs';
import { criarAgenda, registrarAgenda } from '../servidor/reunioes_cal/agenda.mjs';

const Z = (s) => Date.parse(s), iso = (ms) => new Date(ms).toISOString();
const base = { excecoes: {}, ocupados: [], duracaoMin: 60, passoMin: 60 };

test('N1 horário de verão: 09:00 em Nova York é 13:00Z antes da troca (30/10) e 14:00Z depois (02/11)', () => {
  const s = horariosLivres({ ...base, de: Z('2026-10-30T00:00:00Z'), ate: Z('2026-11-04T00:00:00Z'), agora: Z('2026-10-30T00:00:00Z'),
    fuso: 'America/New_York', semana: { 1: [['09:00', '10:00']], 5: [['09:00', '10:00']] } });
  assert.deepEqual(s.map((x) => iso(x.inicio)), ['2026-10-30T13:00:00.000Z', '2026-11-02T14:00:00.000Z']);
  assert.ok(s.every((x) => x.fim - x.inicio === 3600e3));
});

test('N1 ocupado tira o slot que cruza; o que encosta fica; dia inteiro não ocupa; nada antes de agora', () => {
  const s = horariosLivres({ ...base, duracaoMin: 30, passoMin: 30, fuso: 'America/Sao_Paulo', semana: { 1: [['09:00', '11:00']] },
    de: Z('2026-11-30T00:00:00Z'), ate: Z('2026-12-01T00:00:00Z'), agora: Z('2026-11-30T12:10:00Z'),
    ocupados: [{ inicio: Z('2026-11-30T13:00:00Z'), fim: Z('2026-11-30T13:30:00Z') }, { inicio: Z('2026-11-30T03:00:00Z'), fim: Z('2026-12-01T03:00:00Z'), dia_inteiro: true }] });
  // 09:00 SP = 12:00Z (já passou às 12:10Z), 09:30, [10:00 ocupado], 10:30
  assert.deepEqual(s.map((x) => iso(x.inicio)), ['2026-11-30T12:30:00.000Z', '2026-11-30T13:30:00.000Z']);
});

test('N1 exceção pontual: dia fechado some; horário da exceção substitui o do dia', () => {
  const comum = { ...base, fuso: 'UTC', semana: { 1: [['09:00', '12:00']], 2: [['09:00', '12:00']] }, de: Z('2026-11-30T00:00:00Z'), ate: Z('2026-12-02T00:00:00Z'), agora: 0 };
  const s = horariosLivres({ ...comum, excecoes: { '2026-11-30': [], '2026-12-01': [['14:00', '15:00']] } });
  assert.deepEqual(s.map((x) => iso(x.inicio)), ['2026-12-01T14:00:00.000Z']);
});

function agendaCom(t = Z('2026-11-30T11:00:00Z')) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n1-agenda-'));
  const g = { ocupado: () => false, comecar: async () => {}, parar: async () => {} };
  return { A: criarAgenda({ dir, agora: () => t, gravador: g, buscar: async () => '' }), dir };
}
const ICS = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:x', 'SUMMARY:Comitê', 'DTSTART:20261130T130000Z', 'DTEND:20261130T133000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:f', 'SUMMARY:Feriado', 'DTSTART;VALUE=DATE:20261130', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');

test('N1 agenda: livres usa as reuniões dos calendários como ocupado; configuração persiste 0600; padrão seg–sex 09–18', async () => {
  const { A, dir } = agendaCom();
  await A.adicionarFonte({ tipo: 'arquivo', conteudo: ICS });
  const pad = A.livres({ dias: 1, duracao: 30 });
  assert.deepEqual(pad.config.semana['1'], [['09:00', '18:00']]); assert.equal(pad.config.semana['6'], undefined);
  A.configurarDisponibilidade({ fuso: 'America/Sao_Paulo', semana: { 1: [['09:00', '11:00']] }, excecoes: {} });
  const l = A.livres({ dias: 1, duracao: 30 });
  assert.equal(l.fuso, 'America/Sao_Paulo');
  assert.deepEqual(l.slots.map((x) => iso(x.inicio)), ['2026-11-30T12:00:00.000Z', '2026-11-30T12:30:00.000Z', '2026-11-30T13:30:00.000Z']);
  process.platform !== 'win32' && assert.equal(fs.statSync(path.join(dir, 'disponibilidade.json')).mode & 0o077, 0);
  const B = criarAgenda({ dir, agora: () => Z('2026-11-30T11:00:00Z'), gravador: { ocupado: () => false }, buscar: async () => '' });
  assert.equal(B.livres({ dias: 1, duracao: 30 }).fuso, 'America/Sao_Paulo', 'reabre com a configuração gravada');
});

test('N1 configuração inválida é 400 e não grava', () => {
  const { A } = agendaCom();
  const ruins = [{ fuso: 'Lua/Base', semana: {}, excecoes: {} }, { fuso: 'UTC', semana: { 1: [['9h', '10:00']] }, excecoes: {} },
    { fuso: 'UTC', semana: { 1: [['11:00', '10:00']] }, excecoes: {} }, { fuso: 'UTC', semana: { 1: [['09:00', '11:00'], ['10:00', '12:00']] }, excecoes: {} },
    { fuso: 'UTC', semana: { 8: [['09:00', '10:00']] }, excecoes: {} }, { fuso: 'UTC', semana: {}, excecoes: { '2026-02-30': [] } }];
  for (const c of ruins) assert.throws(() => A.configurarDisponibilidade(c), (e) => e.status === 400, JSON.stringify(c));
  for (const q of [{ dias: 1, duracao: 5 }, { dias: 1, duracao: 300 }, { dias: 30, duracao: 30 }]) assert.throws(() => A.livres(q), (e) => e.status === 400, JSON.stringify(q));
  assert.equal(A.livres({ dias: 1, duracao: 30 }).config.fuso, A.livres({ dias: 1, duracao: 30 }).fuso);
});

test('N1 rotas e tela', () => {
  const rot = () => { const r = { l: [], e: [] }; r.leitura = (p) => r.l.push(p); r.escrita = (p) => r.e.push(p); return r; };
  const { A } = agendaCom();
  const a = rot(); registrarAgenda(a, A, { soLeitura: false });
  assert.ok(a.l.includes('/api/k/reunioes/agenda/livres')); assert.ok(a.e.includes('/api/k/reunioes/agenda/disponibilidade'));
  const b = rot(); registrarAgenda(b, A, { soLeitura: true });
  assert.ok(b.l.includes('/api/k/reunioes/agenda/livres')); assert.ok(!b.e.length);
  const tela = fs.readFileSync(new URL('../src/v2/ReunioesLivres.tsx', import.meta.url), 'utf8');
  assert.match(tela, /Horários livres/); assert.match(tela, /Ver no fuso/); assert.match(tela, /timeZone/);
  // rebase sobre R1 r3: em só leitura a Agenda passa escrita=false e os editores de expediente e exceção somem (a lista continua)
  assert.match(tela, /\{escrita && rasc && c && <div className="reuniao-agenda-fonte" data-expediente>/);
  assert.match(tela, /\{escrita && c && <div className="reuniao-agenda-fonte" data-excecao>/);
  const agenda = fs.readFileSync(new URL('../src/v2/ReunioesAgenda.tsx', import.meta.url), 'utf8');
  assert.match(agenda, /<ReunioesLivres escrita=\{a\?\.escrita !== false\} \/>/);
});
