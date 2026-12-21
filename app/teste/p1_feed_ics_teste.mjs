// P1 · feed ICS privado das tarefas com data, UID estável, negado sem token. Espec: evidencias/retomada-maquina-a/p1-feed-ics/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarFeedAgenda, icsDeTarefas } from '../servidor/tarefas/feed_ics.mjs';

const status = (n) => (e) => e.status === n;
const AGORA = Date.UTC(2026, 10, 27, 9, 0);
const tarefa = (sessao, objetivo, inicio, fim, estado = 'andando') => ({ sessao, objetivo, estado, agenda: { inicio, fim, depende_de: [] } });

test('P1 S1 · ICS: um VEVENT por tarefa com data, UID estável, datas inteiras, escape e dobra', () => {
  const longo = 'Plantio; talhão 3, lote \\ norte\nsegunda linha ' + 'x'.repeat(120);
  const ics = icsDeTarefas([tarefa('s_0000000000000001', 'Preparar amostra', '2026-11-01', '2026-11-03'), tarefa('s_0000000000000002', 'Sem data', null, null),
    tarefa('s_0000000000000003', longo, '2026-11-05', '2026-11-05', 'concluida')], AGORA);
  assert.match(ics, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.match(ics, /UID:tarefa-s_0000000000000001@koema\.local\r\n/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261101\r\nDTEND;VALUE=DATE:20261104\r\n/);
  assert.match(ics, /DTSTAMP:20261127T090000Z/);
  assert.match(ics, /SUMMARY:Plantio\\; talhão 3\\, lote \\\\ norte\\nsegunda/);
  assert.match(ics, /STATUS:COMPLETED/);
  assert.ok(!ics.includes('Sem data'));
  for (const linha of ics.split('\r\n')) assert.ok(Buffer.byteLength(linha) <= 75, linha);
  const mesmo = icsDeTarefas([tarefa('s_0000000000000001', 'Outro título', '2026-11-02', '2026-11-04')], AGORA);
  assert.match(mesmo, /UID:tarefa-s_0000000000000001@koema\.local/);
});

test('P1 S1/S2 · token: gerar uma vez, só o hash no disco, trocar, revogar, negar', () => {
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'p1-'));
  const f = criarFeedAgenda({ dados, listar: () => [tarefa('s_0000000000000001', 'A', '2026-11-01', '2026-11-01')], agora: () => AGORA });
  assert.deepEqual(f.estado(), { ativo: false, desde: null });
  assert.throws(() => f.ics(undefined), status(404));
  const g = f.gerar();
  assert.match(g.token, /^[0-9a-f]{64}$/);
  const arq = fs.readFileSync(path.join(dados, 'agenda-feed.json'), 'utf8');
  assert.ok(!arq.includes(g.token));
  process.platform !== 'win32' && assert.equal(fs.statSync(path.join(dados, 'agenda-feed.json')).mode & 0o777, 0o600);
  assert.match(f.ics(g.token), /UID:tarefa-s_0000000000000001@koema\.local/);
  assert.throws(() => f.ics('0'.repeat(64)), status(404));
  assert.throws(() => f.ics('curto'), status(404));
  const g2 = f.gerar();
  assert.throws(() => f.ics(g.token), status(404));
  assert.ok(f.ics(g2.token));
  f.revogar();
  assert.throws(() => f.ics(g2.token), status(404));
  assert.deepEqual(f.estado().ativo, false);
  const so = criarFeedAgenda({ dados, listar: () => [], agora: () => AGORA, somenteLeitura: true });
  assert.throws(() => so.gerar(), status(403));
});

test('P1 · ponte e tela', () => {
  const ponte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(ponte, /url\.pathname === '\/feed\/agenda\.ics'/);
  const tarefas = fs.readFileSync(new URL('../servidor/tarefas/tarefa.mjs', import.meta.url), 'utf8');
  assert.match(tarefas, /return \{ listarTarefas \}/);
  const tela = fs.readFileSync(new URL('../src/v2/AgendaTarefas.tsx', import.meta.url), 'utf8');
  for (const t of ['Assinar no calendário', 'Gerar link privado', 'Revogar link', 'copie agora']) assert.ok(tela.includes(t), t);
});

test('P1 (triagem Codex #1) · ponte REAL: gerar exige Origin local; o feed só responde com o token certo; revogar nega', async (t) => {
  const { sobe } = await import('./_servidor_vivo.mjs');
  const p = await sobe({ ensaio: true }); t.after(() => p.fecha());
  const estranho = await p.pede('POST', '/api/k/h/agenda/feed', { acao: 'gerar' }, { origin: 'https://evil.test' });
  assert.equal(estranho.status, 403, 'Origin estranho não gera link');
  const g = await p.pede('POST', '/api/k/h/agenda/feed', { acao: 'gerar' }); assert.equal(g.status, 200); const url = g.dado.url; assert.match(url, /\/feed\/agenda\.ics\?t=[A-Za-z0-9_-]{20,}$/);
  const ok = await fetch(url); assert.equal(ok.status, 200); assert.match(ok.headers.get('content-type') || '', /text\/calendar/); assert.match(await ok.text(), /BEGIN:VCALENDAR/);
  const deFora = await fetch(url, { headers: { origin: 'https://evil.test' } }); assert.equal(deFora.status, 403, 'o GET do feed com Origin estranho é negado');
  const errado = await fetch(url.replace(/t=.*$/, `t=${'x'.repeat(43)}`)); assert.ok([401, 403, 404].includes(errado.status), `token errado: ${errado.status}`);
  const sem = await fetch(url.replace(/\?t=.*$/, '')); assert.ok([401, 403, 404].includes(sem.status), `sem token: ${sem.status}`);
  assert.equal((await p.pede('POST', '/api/k/h/agenda/feed', { acao: 'revogar' })).status, 200);
  const depois = await fetch(url); assert.ok([401, 403, 404].includes(depois.status), `depois de revogar: ${depois.status}`);
});
