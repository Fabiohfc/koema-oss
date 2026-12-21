// R1 (D781 aprovada 26/11) · Reuniões: agenda por ICS e gravação automática por reunião ou série, desligada por padrão.
// Espec: evidencias/retomada-maquina-a/r1-reunioes/F3.md. Mundo sintético: ICS fixo, relógio injetado, gravador falso.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lerIcs, eventosDoGraph } from '../servidor/reunioes_cal/ics.mjs';
import { criarAgenda, registrarAgenda } from '../servidor/reunioes_cal/agenda.mjs';
import { criarReuniaoAutomatica } from '../servidor/reunioes_auto/index.mjs';

const T = () => fs.mkdtempSync(path.join(os.tmpdir(), 'r1-agenda-'));
const Z = (s) => Date.parse(s);
const ics = (...ev) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...ev.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const JAN = { de: Z('2026-10-01T00:00:00Z'), ate: Z('2027-01-01T00:00:00Z') };

test('R1 ICS: UTC, TZID, flutuante, desdobra linha, parâmetros, DURATION, padrão 1 h, dia inteiro e cancelado', () => {
  const r = lerIcs(ics(
    ['UID:a', 'SUMMARY:Reunião ', ' de ação', 'DTSTART:20261127T130000Z', 'DTEND:20261127T140000Z'],
    ['UID:b', 'SUMMARY;LANGUAGE=pt:Comitê', 'DTSTART;TZID=America/Sao_Paulo:20261127T100000', 'DURATION:PT30M'],
    ['UID:c', 'SUMMARY:Solta', 'DTSTART:20261128T090000'],
    ['UID:d', 'SUMMARY:Feriado', 'DTSTART;VALUE=DATE:20261130', 'DTEND;VALUE=DATE:20261201'],
    ['UID:e', 'SUMMARY:Cancelada', 'STATUS:CANCELLED', 'DTSTART:20261127T150000Z']), JAN);
  const o = Object.fromEntries(r.ocorrencias.map((x) => [x.serie, x]));
  assert.equal(o.a.titulo, 'Reunião de ação');
  assert.equal(o.a.inicio, Z('2026-11-27T13:00:00Z')); assert.equal(o.a.fim, Z('2026-11-27T14:00:00Z'));
  assert.equal(o.a.id, 'a@2026-11-27T13:00:00.000Z');
  assert.equal(o.b.titulo, 'Comitê'); assert.equal(o.b.inicio, Z('2026-11-27T13:00:00Z')); assert.equal(o.b.fim - o.b.inicio, 30 * 60e3);
  assert.equal(o.c.inicio, new Date(2026, 10, 28, 9, 0).getTime()); assert.equal(o.c.fim - o.c.inicio, 3600e3);
  assert.equal(o.d.dia_inteiro, true);
  assert.equal(o.e, undefined);
  assert.deepEqual(r.ocorrencias.map((x) => x.inicio), [...r.ocorrencias.map((x) => x.inicio)].sort((p, q) => p - q));
});

test('R1 ICS: semanal com BYDAY e COUNT em hora de parede atravessando o horário de verão, EXDATE e RECURRENCE-ID', () => {
  const r = lerIcs(ics(
    ['UID:s', 'SUMMARY:Semanal NY', 'DTSTART;TZID=America/New_York:20261026T100000', 'DTEND;TZID=America/New_York:20261026T110000', 'RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4', 'EXDATE;TZID=America/New_York:20261109T100000'],
    ['UID:s', 'RECURRENCE-ID;TZID=America/New_York:20261116T100000', 'SUMMARY:Semanal NY (mudou)', 'DTSTART;TZID=America/New_York:20261116T120000', 'DTEND;TZID=America/New_York:20261116T130000']), JAN);
  assert.deepEqual(r.ocorrencias.map((x) => [x.titulo, new Date(x.inicio).toISOString()]), [
    ['Semanal NY', '2026-10-26T14:00:00.000Z'], ['Semanal NY', '2026-11-02T15:00:00.000Z'], ['Semanal NY (mudou)', '2026-11-16T17:00:00.000Z']]);
  assert.ok(r.ocorrencias.every((x) => x.serie === 's' && x.recorrente));
});

test('R1 ICS: diária com INTERVAL e UNTIL; FREQ não suportada e TZID desconhecido viram aviso; limite de tamanho', () => {
  const r = lerIcs(ics(
    ['UID:d2', 'SUMMARY:Dia sim dia não', 'DTSTART:20261201T120000Z', 'RRULE:FREQ=DAILY;INTERVAL=2;UNTIL=20261207T120000Z'],
    ['UID:m', 'SUMMARY:Mensal', 'DTSTART:20261203T120000Z', 'RRULE:FREQ=MONTHLY;COUNT=5'],
    ['UID:w', 'SUMMARY:Fuso Windows', 'DTSTART;TZID=E. South America Standard Time:20261204T100000']), JAN);
  assert.deepEqual(r.ocorrencias.filter((x) => x.serie === 'd2').map((x) => new Date(x.inicio).toISOString().slice(0, 10)), ['2026-12-01', '2026-12-03', '2026-12-05', '2026-12-07']);
  assert.equal(r.ocorrencias.filter((x) => x.serie === 'm').length, 1);
  assert.equal(r.ocorrencias.find((x) => x.serie === 'w').inicio, new Date(2026, 11, 4, 10, 0).getTime());
  assert.ok(r.avisos.some((a) => /MONTHLY/.test(a)) && r.avisos.some((a) => /E\. South America/.test(a)));
  assert.throws(() => lerIcs('x'.repeat(2 * 1024 * 1024 + 1), JAN), /2 MB/);
});

test('R1 Graph: calendarView do Microsoft 365 vira o mesmo formato (pronto para ligar quando o TI liberar)', () => {
  const r = eventosDoGraph({ value: [
    { iCalUId: 'g1', subject: 'Forecast', start: { dateTime: '2026-11-27T13:00:00.0000000', timeZone: 'UTC' }, end: { dateTime: '2026-11-27T14:00:00.0000000', timeZone: 'UTC' }, isAllDay: false, isCancelled: false },
    { iCalUId: 'g2', seriesMasterId: 'M', subject: 'Daily', start: { dateTime: '2026-11-27T09:00:00.0000000', timeZone: 'America/Sao_Paulo' }, end: { dateTime: '2026-11-27T09:15:00.0000000', timeZone: 'America/Sao_Paulo' } },
    { iCalUId: 'g3', subject: 'X', isCancelled: true, start: { dateTime: '2026-11-27T10:00:00', timeZone: 'UTC' }, end: { dateTime: '2026-11-27T11:00:00', timeZone: 'UTC' } }] });
  // ordenadas por início, como o leitor ICS (ajuste pós-RED: a expectativa antiga seguia a ordem de entrada, que a espec não pede)
  assert.deepEqual(r.map((x) => [x.serie, x.titulo, new Date(x.inicio).toISOString(), x.recorrente]), [
    ['M', 'Daily', '2026-11-27T12:00:00.000Z', true], ['g1', 'Forecast', '2026-11-27T13:00:00.000Z', false]]);
});

const AGORA = Z('2026-11-27T12:50:00Z');
const ICS_DIA = ics(
  ['UID:m1', 'SUMMARY:Marcada', 'DTSTART:20261127T130000Z', 'DTEND:20261127T140000Z'],
  ['UID:n1', 'SUMMARY:Nao marcada', 'DTSTART:20261127T130000Z', 'DTEND:20261127T140000Z'],
  ['UID:serie', 'SUMMARY:Daily', 'DTSTART:20261127T150000Z', 'DTEND:20261127T151500Z', 'RRULE:FREQ=DAILY;COUNT=3'],
  ['UID:dia', 'SUMMARY:Dia inteiro', 'DTSTART;VALUE=DATE:20261127']);

function gravadorFalso() {
  const g = { comecos: [], paradas: 0, ocupadoFora: false, atual: null };
  g.ocupado = () => g.ocupadoFora || Boolean(g.atual);
  g.comecar = async ({ titulo }) => { g.comecos.push(titulo); g.atual = titulo; return `pasta-${g.comecos.length}`; };
  g.parar = async () => { g.paradas++; g.atual = null; };
  return g;
}
function mundo({ agora = AGORA, buscar, proibido = false } = {}) {
  let t = agora; const dir = T(); const g = gravadorFalso();
  const A = criarAgenda({ dir, agora: () => t, buscar: buscar || (async () => { throw new Error('sem rede no teste'); }), gravador: g, proibidoAgora: () => proibido });
  return { A, g, dir, poe: (ms) => { t = ms; } };
}

test('R1 fontes: arquivo, URL (webcal vira https, mascarada, 0600), local; entradas inválidas 400; falha mantém o último bom', async () => {
  let n = 0; const pedidos = [];
  const { A, dir } = mundo({ buscar: async (url) => { pedidos.push(url); if (n++ > 0) throw new Error('rede caiu'); return ICS_DIA; } });
  await A.adicionarFonte({ tipo: 'arquivo', nome: 'cal.ics', conteudo: ICS_DIA });
  await A.adicionarFonte({ tipo: 'url', url: 'webcal://cal.exemplo.invalid/privado/SEGREDO123/basic.ics' });
  assert.deepEqual(pedidos, ['https://cal.exemplo.invalid/privado/SEGREDO123/basic.ics']);
  const local = path.join(T(), 'exportado.ics'); fs.writeFileSync(local, ICS_DIA);
  await A.adicionarFonte({ tipo: 'local', caminho: local });
  for (const ruim of [{ tipo: 'url', url: 'ftp://x/y.ics' }, { tipo: 'url', url: 'file:///etc/passwd' }, { tipo: 'local', caminho: 'rel/cal.ics' }, { tipo: 'local', caminho: '/etc/passwd' }, { tipo: 'arquivo', conteudo: 'x'.repeat(2 * 1024 * 1024 + 1) }, { tipo: 'outro' }])
    await assert.rejects(() => A.adicionarFonte(ruim), (e) => e.status === 400, JSON.stringify(ruim).slice(0, 60));
  const l = A.listar();
  assert.equal(l.fontes.length, 3);
  assert.ok(!JSON.stringify(l).includes('SEGREDO123'), 'URL privada não pode voltar inteira');
  assert.ok(l.fontes.some((f) => f.tipo === 'url' && f.rotulo === 'https://cal.exemplo.invalid'));
  assert.equal(l.trabalho.estado, 'depende do TI');
  for (const f of fs.readdirSync(dir, { recursive: true }).map((x) => path.join(dir, x)).filter((x) => fs.statSync(x).isFile())) process.platform !== 'win32' && assert.equal(fs.statSync(f).mode & 0o077, 0, f);
  await A.sincronizar();
  const u = A.listar().fontes.find((f) => f.tipo === 'url');
  assert.match(u.erro, /rede caiu/); assert.ok(u.reunioes > 0, 'falha mantém o último resultado bom');
  await A.removerFonte({ id: u.id });
  assert.equal(A.listar().fontes.length, 2);
});

test('R1 marcação: nada grava por padrão; marcar reunião, série e exceção; id inexistente 404', async () => {
  const { A } = mundo();
  await A.adicionarFonte({ tipo: 'arquivo', conteudo: ICS_DIA });
  const r0 = A.listar().reunioes;
  assert.ok(r0.length >= 4 && r0.every((x) => x.gravar === false && x.marcada_por === null));
  A.marcar({ id: 'm1@2026-11-27T13:00:00.000Z', gravar: true });
  A.marcar({ serie: 'serie', gravar: true });
  A.marcar({ id: 'serie@2026-11-28T15:00:00.000Z', gravar: false });
  const r = Object.fromEntries(A.listar().reunioes.map((x) => [x.id, x]));
  assert.equal(r['m1@2026-11-27T13:00:00.000Z'].marcada_por, 'reuniao');
  assert.equal(r['n1@2026-11-27T13:00:00.000Z'].gravar, false);
  assert.equal(r['serie@2026-11-27T15:00:00.000Z'].marcada_por, 'serie');
  assert.equal(r['serie@2026-11-28T15:00:00.000Z'].gravar, false);
  assert.equal(r['serie@2026-11-29T15:00:00.000Z'].gravar, true);
  assert.throws(() => A.marcar({ id: 'nao@existe', gravar: true }), (e) => e.status === 404);
  assert.throws(() => A.marcar({ serie: 'nao', gravar: true }), (e) => e.status === 404);
  assert.throws(() => A.marcar({ id: 'm1@2026-11-27T13:00:00.000Z', gravar: 'sim' }), (e) => e.status === 400);
});

test('R1 agendador: marcada começa no início com o título, para no fim; não marcada e dia inteiro nunca gravam', async () => {
  const { A, g, poe } = mundo();
  await A.adicionarFonte({ tipo: 'arquivo', conteudo: ICS_DIA });
  A.marcar({ id: 'm1@2026-11-27T13:00:00.000Z', gravar: true });
  A.marcar({ id: A.listar().reunioes.find((x) => x.dia_inteiro).id, gravar: true });
  await A.tique(); assert.deepEqual(g.comecos, [], 'antes do início nada grava');
  poe(Z('2026-11-27T13:00:05Z')); await A.tique(); await A.tique();
  assert.deepEqual(g.comecos, ['Marcada'], 'só a marcada, uma vez; dia inteiro nunca');
  poe(Z('2026-11-27T14:00:00Z')); await A.tique();
  assert.equal(g.paradas, 1); assert.equal(g.atual, null);
  poe(Z('2026-11-27T15:00:01Z')); await A.tique();
  assert.deepEqual(g.comecos, ['Marcada'], 'série não marcada não grava');
});

test('R1 agendador: Parar manual não recomeça; ocupado e horário proibido bloqueiam; série marcada grava a próxima', async () => {
  const { A, g, poe } = mundo();
  await A.adicionarFonte({ tipo: 'arquivo', conteudo: ICS_DIA });
  A.marcar({ serie: 'serie', gravar: true });
  poe(Z('2026-11-27T15:00:01Z')); await A.tique();
  assert.deepEqual(g.comecos, ['Daily']);
  await g.parar(); // Parar pela faixa
  poe(Z('2026-11-27T15:05:00Z')); await A.tique();
  assert.deepEqual(g.comecos, ['Daily'], 'parada manual não recomeça');
  g.ocupadoFora = true; poe(Z('2026-11-28T15:00:01Z')); await A.tique();
  assert.deepEqual(g.comecos, ['Daily'], 'ocupado com outra gravação não começa');
  g.ocupadoFora = false; await A.tique();
  assert.deepEqual(g.comecos, ['Daily', 'Daily'], 'série vale para a próxima ocorrência');
  const p = mundo({ proibido: true });
  await p.A.adicionarFonte({ tipo: 'arquivo', conteudo: ICS_DIA });
  p.A.marcar({ id: 'm1@2026-11-27T13:00:00.000Z', gravar: true });
  p.poe(Z('2026-11-27T13:00:05Z')); await p.A.tique();
  assert.deepEqual(p.g.comecos, [], 'horário proibido vale');
});

test('R1 marcas e fontes persistem; agenda reaberta não grava o que não foi marcado', async () => {
  const dir = T(); const g = gravadorFalso();
  const A = criarAgenda({ dir, agora: () => AGORA, buscar: async () => '', gravador: g });
  await A.adicionarFonte({ tipo: 'arquivo', conteudo: ICS_DIA });
  A.marcar({ serie: 'serie', gravar: true });
  const B = criarAgenda({ dir, agora: () => AGORA, buscar: async () => '', gravador: g });
  const r = Object.fromEntries(B.listar().reunioes.map((x) => [x.id, x]));
  assert.equal(r['serie@2026-11-27T15:00:00.000Z'].gravar, true);
  assert.equal(r['m1@2026-11-27T13:00:00.000Z'].gravar, false);
});

test('R1 reunioes_auto: gravação pela agenda aparece no estado com título, Parar encerra, detector não abre outra', async () => {
  const dados = T(); const criadas = []; const transcritas = [];
  const reunioes = {
    iniciarPastaTrilhas: ({ titulo }) => { const id = `r${criadas.length}`; const p = path.join(dados, id); fs.mkdirSync(p); criadas.push(titulo); return { id, pasta: id, pastaAbsoluta: p }; },
    transcreverTrilhas: async (id) => { transcritas.push(id); },
    descartarPastaTrilhas: () => {},
  };
  fs.writeFileSync(path.join(dados, 'auto.json'), JSON.stringify({ modo: 'sempre' }));
  const auto = criarReuniaoAutomatica({ reunioes, arquivoConfig: path.join(dados, 'auto.json'), ensaio: true, plataforma: 'linux', confirmaS: 0 });
  const g = auto.gravadorDaAgenda;
  assert.equal(g.ocupado(), false);
  await g.comecar({ titulo: 'Comitê sintético' });
  const e = auto.estado();
  assert.equal(e.gravando, true); assert.equal(e.estado, 'gravando'); assert.equal(e.origem, 'agenda'); assert.equal(e.titulo, 'Comitê sintético');
  assert.equal(g.ocupado(), true);
  auto.simular({ mic: true, app: 'teams' }); await auto.detector.tique(); await auto.detector.tique();
  assert.deepEqual(criadas, ['Comitê sintético'], 'detector não abre uma segunda gravação');
  await auto.pararAgora();
  assert.equal(auto.estado().gravando, false); assert.deepEqual(transcritas, ['r0']);
  assert.equal(g.ocupado(), false);
});

test('R1 rotas: leitura e escrita registradas; instância só leitura não tem escrita', () => {
  const rot = () => { const r = { l: [], e: [] }; r.leitura = (p) => r.l.push(p); r.escrita = (p) => r.e.push(p); return r; };
  const { A } = mundo();
  const a = rot(); registrarAgenda(a, A, { soLeitura: false });
  assert.deepEqual(a.l, ['/api/k/reunioes/agenda', '/api/k/reunioes/agenda/livres']); // N1 acrescentou horários livres
  assert.deepEqual(a.e.sort(), ['/api/k/reunioes/agenda/disponibilidade', '/api/k/reunioes/agenda/fonte', '/api/k/reunioes/agenda/marcar', '/api/k/reunioes/agenda/remover', '/api/k/reunioes/agenda/sincronizar']);
  const b = rot(); registrarAgenda(b, A, { soLeitura: true });
  assert.deepEqual(b.e, []);
});

test('R1 ligação e tela: agenda ligada na ponte e seção Agenda com botão desligado por padrão', () => {
  const ui = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(ui, /criarAgenda\(/); assert.match(ui, /registrarAgenda\(/); assert.match(ui, /gravadorDaAgenda/);
  const tela = fs.readFileSync(new URL('../src/v2/ReunioesAgenda.tsx', import.meta.url), 'utf8');
  assert.match(tela, /Gravar sozinho/); assert.match(tela, /aria-pressed/); assert.match(tela, /depende do TI/); assert.match(tela, /toda a série/);
  const faixa = fs.readFileSync(new URL('../src/v2/ReunioesAuto.tsx', import.meta.url), 'utf8');
  assert.match(faixa, /Gravando: /);
  // F4b r2 do Inkling (S5): a faixa da gravação tem contador e botão Parar ligado ao parar de verdade
  const gravando = faixa.slice(faixa.indexOf('reuniao-auto-gravando'));
  assert.match(gravando, /\{mmss\(seg\)\}/); assert.match(gravando, /onClick=\{\(\) => void pararAgora\(\)\}>Parar<\/button>/);
  assert.match(faixa, /manda\('reunioes\/auto\/parar'/); assert.match(faixa, /setInterval\(\(\) => setSeg\(/);
});

test('R1 (F4b r2 do Inkling): ICS para em 2000 ocorrências (S1); agenda sincroniza URL a cada 15 min por padrão (S2)', async (t) => {
  const r = lerIcs(ics(['UID:x', 'SUMMARY:Toda hora', 'DTSTART:20260101T000000Z', 'DTEND:20260101T001000Z', 'RRULE:FREQ=DAILY']), { de: Z('2026-01-01T00:00:00Z'), ate: Z('2036-01-01T00:00:00Z') });
  assert.equal(r.ocorrencias.length, 2000);
  let pedidos = 0;
  const { A } = mundo({ buscar: async () => { pedidos++; return ICS_DIA; } });
  await A.adicionarFonte({ tipo: 'url', url: 'https://cal.exemplo.invalid/a.ics' });
  assert.equal(pedidos, 1, 'ao adicionar');
  t.mock.timers.enable({ apis: ['setInterval'] });
  A.iniciar();
  t.mock.timers.tick(15 * 60_000 - 1); await new Promise((ok) => setImmediate(ok)); assert.equal(pedidos, 1, 'antes de 15 min não busca');
  t.mock.timers.tick(1); await new Promise((ok) => setImmediate(ok)); assert.equal(pedidos, 2, 'aos 15 min sincroniza');
  A.parar(); t.mock.timers.tick(15 * 60_000); await new Promise((ok) => setImmediate(ok)); assert.equal(pedidos, 2, 'parar desliga');
});

test('R1 (achado F3 do Inkling): máximo de 10 fontes; janela de 7 dias com a reunião em curso; remover tira o que a fonte trouxe', async () => {
  const { A } = mundo({ agora: Z('2026-11-27T13:30:00Z') });
  const longe = ics(['UID:em-curso', 'SUMMARY:Em curso', 'DTSTART:20261127T130000Z', 'DTEND:20261127T140000Z'],
    ['UID:ja-foi', 'SUMMARY:Já foi', 'DTSTART:20261127T100000Z', 'DTEND:20261127T110000Z'],
    ['UID:dia6', 'SUMMARY:Daqui 6 dias', 'DTSTART:20261203T130000Z', 'DTEND:20261203T140000Z'],
    ['UID:dia8', 'SUMMARY:Daqui 8 dias', 'DTSTART:20261205T130000Z', 'DTEND:20261205T140000Z']);
  await A.adicionarFonte({ tipo: 'arquivo', nome: 'janela', conteudo: longe });
  assert.deepEqual(A.listar().reunioes.map((x) => x.serie), ['em-curso', 'dia6'], 'em curso entra, o que já acabou e o que passa de 7 dias não');
  for (let i = 1; i < 10; i++) await A.adicionarFonte({ tipo: 'arquivo', nome: `f${i}`, conteudo: ics([`UID:u${i}`, 'SUMMARY:x', 'DTSTART:20261128T130000Z']) });
  assert.equal(A.listar().fontes.length, 10);
  await assert.rejects(() => A.adicionarFonte({ tipo: 'arquivo', conteudo: ICS_DIA }), (e) => e.status === 400 && /10/.test(e.message));
  const id = A.listar().fontes.find((f) => f.nome === 'janela').id;
  await A.removerFonte({ id });
  assert.ok(!A.listar().reunioes.some((x) => ['em-curso', 'dia6'].includes(x.serie)), 'reuniões da fonte removida somem');
  await assert.rejects(async () => A.removerFonte({ id }), (e) => e.status === 404);
});

// F4 R1 rebase (Inkling F4c AJUSTAR 5d7d911d): só leitura esconde as escritas; série marcada com exceção desta reunião aparece certa.
test('R1 · GET da agenda diz se há escrita; série marcada com exceção mantém serie_marcada', async () => {
  const leituras = new Map(), escritas = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r1-f4c-'));
  const ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:serie-1\r\nDTSTART:20261201T130000Z\r\nDTEND:20261201T140000Z\r\nRRULE:FREQ=DAILY;COUNT=3\r\nSUMMARY:Daily sintética\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
  const arq = path.join(dir, 'c.ics'); fs.writeFileSync(arq, ics);
  const ag = criarAgenda({ dir: path.join(dir, 'ag'), agora: () => Date.UTC(2026, 11, 1, 12, 0), gravador: { ocupado: () => false } });
  await ag.adicionarFonte({ tipo: 'local', caminho: arq });
  registrarAgenda({ leitura: (c, f) => leituras.set(c, f), escrita: (c) => escritas.push(c) }, ag, { soLeitura: true });
  assert.equal(leituras.get('/api/k/reunioes/agenda')().escrita, false);
  assert.deepEqual(escritas, []);
  const [a, b] = ag.listar().reunioes;
  ag.marcar({ serie: a.serie, gravar: true }); ag.marcar({ id: b.id, gravar: false });
  const r = ag.listar().reunioes;
  assert.deepEqual([r[0].marcada_por, r[0].serie_marcada], ['serie', true]);
  assert.deepEqual([r[1].marcada_por, r[1].serie_marcada], [null, true]);
  const tela = fs.readFileSync(new URL('../src/v2/ReunioesAgenda.tsx', import.meta.url), 'utf8');
  assert.match(tela, /a\?\.escrita !== false && <div className="reuniao-agenda-fonte">/);
  assert.match(tela, /série marcada, esta não grava/);
});
