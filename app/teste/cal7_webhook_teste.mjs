// CAL7 · webhook de reserva assinado (HMAC-SHA256), ligar/desligar, só destino local. Espec: evidencias/retomada-maquina-a/cal7-webhook/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto, { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { criarTiposEvento } from '../servidor/reservas/tipos.mjs';
import { criarReservas } from '../servidor/reservas/reservas.mjs';
import { criarWebhook, registrarWebhook } from '../servidor/reservas/webhook.mjs';
import { criarAgenda } from '../servidor/reunioes_cal/agenda.mjs';

const H = (hh, mm = 0) => Date.UTC(2026, 10, 30, hh + 3, mm);
const status = (n) => (e) => e.status === n;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function receptor() {
  const recebidos = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { recebidos.push({ corpo: b, assinatura: req.headers['x-koema-assinatura'] }); res.end('ok'); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { recebidos, url: `http://127.0.0.1:${srv.address().port}/gancho`, fechar: () => new Promise((r) => srv.close(r)) };
}
function preparar({ somenteLeitura = false, dados = fs.mkdtempSync(path.join(os.tmpdir(), 'cal7-')) } = {}) {
  const agora = () => Date.UTC(2026, 10, 30, 12, 0);
  let reservas;
  const agenda = criarAgenda({ dir: path.join(dados, 'reunioes_cal'), agora, gravador: { ocupado: () => false }, ocupadosExtra: () => reservas.ocupados() });
  agenda.configurarDisponibilidade({ fuso: 'America/Sao_Paulo', semana: { 1: [['10:00', '12:00']] } });
  const tipos = criarTiposEvento({ dados });
  const t = tipos.criar({ opId: randomUUID(), titulo: 'Consulta sintética', duracao: 30, encontro: 'online' });
  tipos.estado({ id: t.id, rev: 1, ativo: true });
  const webhook = criarWebhook({ dados, somenteLeitura, agora });
  reservas = criarReservas({ dados, tipos, agenda, agora, somenteLeitura, aoMudar: webhook.emitir });
  return { dados, reservas, webhook, tipo: t.id };
}
const assinaturaOk = (segredo, r) => r.assinatura === 'sha256=' + crypto.createHmac('sha256', Buffer.from(segredo, 'hex')).update(r.corpo).digest('hex');

test('CAL7 S1 · só destino local; segredo volta uma vez; arquivo 0600; só leitura 403', () => {
  const m = preparar();
  for (const url of ['http://example.com/x', 'https://127.0.0.1:9/x', 'http://127.0.0.1.evil.test:9/x', 'http://user:pw@127.0.0.1:9/x', 'file:///etc/passwd', 'http://10.0.0.1:9/', 'x'.repeat(501)]) {
    assert.throws(() => m.webhook.configurar({ url, ativo: true }), status(400), url);
  }
  const c = m.webhook.configurar({ url: 'http://localhost:9/gancho', ativo: false });
  assert.match(c.segredo, /^[0-9a-f]{64}$/);
  const d = m.webhook.configurar({ url: 'http://[::1]:9/gancho', ativo: true });
  assert.equal(d.segredo, undefined);
  const g = m.webhook.estado();
  assert.deepEqual([g.url, g.ativo, g.segredo_definido, g.segredo], ['http://[::1]:9/gancho', true, true, undefined]);
  process.platform !== 'win32' && assert.equal(fs.statSync(path.join(m.dados, 'reservas', 'webhook.json')).mode & 0o777, 0o600);
  assert.throws(() => preparar({ somenteLeitura: true, dados: m.dados }).webhook.configurar({ url: 'http://127.0.0.1:9/', ativo: true }), status(403));
});

test('CAL7 S2 · ativo entrega RESERVA_CONFIRMADA assinada com o UID; desligado não entrega; cancelar entrega', async () => {
  const rec = await receptor();
  try {
    const m = preparar();
    const { segredo } = m.webhook.configurar({ url: rec.url, ativo: true });
    const r = m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(10), nome: 'Pessoa Fictícia' });
    await espera(300);
    assert.equal(rec.recebidos.length, 1);
    const ev = JSON.parse(rec.recebidos[0].corpo);
    assert.deepEqual([ev.evento, ev.uid, ev.estado, ev.inicio], ['RESERVA_CONFIRMADA', r.uid, 'confirmada', H(10)]);
    assert.equal(Object.hasOwn(ev, 'nome'), false);
    assert.ok(assinaturaOk(segredo, rec.recebidos[0]));
    assert.equal(m.webhook.estado().ultima.status, 200);
    m.reservas.cancelar({ uid: r.uid });
    await espera(300);
    assert.equal(JSON.parse(rec.recebidos[1].corpo).evento, 'RESERVA_CANCELADA');
    m.webhook.configurar({ url: rec.url, ativo: false });
    const r2 = m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(11), nome: 'Outra' });
    await espera(300);
    assert.ok(!rec.recebidos.some((x) => JSON.parse(x.corpo).uid === r2.uid));
  } finally { await rec.fechar(); }
});

test('CAL7 S2 · série entrega uma por ocorrência; remarcar entrega RESERVA_REMARCADA; receptor fora não derruba a reserva', async () => {
  const rec = await receptor();
  try {
    const m = preparar();
    m.webhook.configurar({ url: rec.url, ativo: true });
    const s = m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(10), nome: 'P', semanas: 2 });
    const r = m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(11), nome: 'Q' });
    m.reservas.remarcar({ opId: randomUUID(), uid: r.uid, inicio: H(11, 30) });
    await espera(400);
    const evs = rec.recebidos.map((x) => JSON.parse(x.corpo));
    assert.deepEqual(evs.filter((e) => e.serie === s.serie).map((e) => e.uid).sort(), s.reservas.map((x) => x.uid).sort());
    const rem = evs.find((e) => e.evento === 'RESERVA_REMARCADA');
    assert.equal(rem.original, r.uid);
  } finally { await rec.fechar(); }
  const m = preparar();
  m.webhook.configurar({ url: 'http://127.0.0.1:9/fora', ativo: true });
  const r = m.reservas.reservar({ opId: randomUUID(), tipo: m.tipo, inicio: H(10), nome: 'P' });
  assert.equal(r.estado, 'confirmada');
  await espera(400);
  assert.ok(m.webhook.estado().ultima.erro);
  assert.equal(m.reservas.ver(r.uid).estado, 'confirmada');
});

test('CAL7 · rotas, ponte e tela', () => {
  const l = [], e = [];
  registrarWebhook({ leitura: (c) => l.push(c), escrita: (c) => e.push(c) }, preparar().webhook);
  assert.deepEqual([l, e], [['/api/k/reservas/webhook'], ['/api/k/reservas/webhook']]);
  const ponte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(ponte, /aoMudar: WEBHOOK_RESERVAS\.emitir/);
  assert.match(ponte, /registrarWebhook\(ONDA2, WEBHOOK_RESERVAS\)/);
  const tela = fs.readFileSync(new URL('../src/v2/TiposEvento.tsx', import.meta.url), 'utf8');
  for (const t of ['Webhook local', 'Salvar webhook', 'copie agora']) assert.ok(tela.includes(t), t);
});

test('CAL7 (triagem Codex #1/#2) · o destino é sempre um IP loopback LITERAL (localhost não é resolvido na hora de conectar) e a porta 80 explícita é aceita', async () => {
  const { urlLocal } = await import('../servidor/reservas/webhook.mjs');
  assert.equal(urlLocal('http://localhost:8080/gancho'), 'http://127.0.0.1:8080/gancho', 'localhost vira 127.0.0.1');
  assert.equal(urlLocal('http://LOCALHOST:9000/a?b=1'), 'http://127.0.0.1:9000/a?b=1');
  assert.equal(urlLocal('http://127.0.0.1:8080/g'), 'http://127.0.0.1:8080/g'); assert.equal(urlLocal('http://[::1]:8080/g'), 'http://[::1]:8080/g');
  for (const ok of ['http://127.0.0.1:80/gancho', 'http://localhost:80/gancho', 'http://[::1]:80/gancho']) assert.doesNotThrow(() => urlLocal(ok), ok);
  for (const ruim of ['http://127.0.0.1/gancho', 'http://localhost/gancho', 'http://localhost.:8080/g', 'http://127.0.0.2:8080/g', 'https://localhost:8080/g', 'http://u:p@localhost:8080/g', 'http://exemplo.com:8080/g']) assert.throws(() => urlLocal(ruim), (e) => e.status === 400, ruim);
});
