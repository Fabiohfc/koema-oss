// Onda 18c (P1-3) · conectores: certificado validado, sem TLS recusado fora deste computador, LOGIN do IMAP escapado.
// Servidores falsos locais; o certificado autoassinado é gerado com openssl numa pasta temporária. Rodar: node --test teste/conectores_tls_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { criarConectores } from '../servidor/conectores/conectores.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'conectores-tls-'));
const cofre = () => { const m = new Map(); return { nome: 'SIMULADO', simulado: true, guardar: async (i, s) => { m.set(i, s); return { ok: true }; }, ler: async (i) => (m.has(i) ? { ok: true, segredo: m.get(i) } : { ok: false, motivo: 'sem' }), apagar: async () => ({ ok: true }) }; };
const escuta = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
// IMAP falso: guarda cada linha recebida e responde OK a tudo
const imapFalso = (recebido) => (s) => { s.setEncoding('utf8'); s.write('* OK pronto\r\n'); let b = '';
  s.on('data', (c) => { b += c; let i; while ((i = b.indexOf('\r\n')) >= 0) { const l = b.slice(0, i); b = b.slice(i + 2); recebido.push(l); const tag = l.split(' ')[0]; s.write(`${tag} OK feito\r\n`); if (/^\S+ LOGOUT$/.test(l)) s.end(); } });
  s.on('error', () => {}); };
async function email(config, credencial = 'u@t\nsenha') {
  const c = criarConectores({ dadosDir: TMP, cofreInstancia: cofre() });
  c._interno.set('email', { ligado: true, soLeitura: true, config: { imap: config } });
  await c._interno.cofre.guardar('email', credencial);
  return c.email.testarLeitura();
}

test('TLS: servidor com certificado autoassinado é recusado (o certificado é validado)', async () => {
  const r = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(TMP, 'k.pem'), '-out', path.join(TMP, 'c.pem'), '-days', '1', '-subj', '/CN=127.0.0.1'], { stdio: 'ignore' });
  assert.equal(r.status, 0, 'openssl gerou o certificado');
  const recebido = [], srv = tls.createServer({ key: fs.readFileSync(path.join(TMP, 'k.pem')), cert: fs.readFileSync(path.join(TMP, 'c.pem')) }, imapFalso(recebido));
  srv.on('tlsClientError', () => {});
  const porta = await escuta(srv);
  try {
    const res = await email({ host: '127.0.0.1', port: porta, tls: true });
    assert.equal(res.ok, false);
    assert.match(res.erro, /self[- ]signed|certificate/i);
    assert.equal(recebido.length, 0, 'nada (nem o LOGIN) chegou ao servidor');
  } finally { srv.close(); }
});

test('sem TLS: recusado por padrão para servidor de fora, antes de abrir a conexão', async () => {
  for (const host of ['imap.exemplo.test', '10.0.0.5']) {
    const res = await email({ host, port: 143, tls: false });
    assert.equal(res.ok, false);
    assert.match(res.erro, /sem TLS recusada/);
  }
  const c = criarConectores({ dadosDir: TMP, cofreInstancia: cofre() });
  c._interno.set('agenda', { ligado: true, soLeitura: true, config: { caldav: { url: 'http://agenda.exemplo.test/cal/' } } });
  await c._interno.cofre.guardar('agenda', 'u\ns');
  const ag = await c.agenda.ler();
  assert.equal(ag.caldav.ok, false); assert.match(ag.caldav.erro, /sem TLS recusada/);
});

test('LOGIN IMAP: aspas e barra do usuário e da senha saem escapadas; quebra de linha é recusada', async () => {
  const recebido = [], srv = net.createServer(imapFalso(recebido)), porta = await escuta(srv);
  try {
    const res = await email({ host: '127.0.0.1', port: porta, tls: false }, 'jo"ao\\x@t\nse"nha\\ A002 LOGOUT');
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(recebido[0], 'A001 LOGIN "jo\\"ao\\\\x@t" "se\\"nha\\\\ A002 LOGOUT"');
    assert.equal(recebido.filter((l) => l.startsWith('A001')).length, 1);
    const antes = recebido.length;
    const ruim = await email({ host: '127.0.0.1', port: porta, tls: false }, 'u@t\nsenha\r\nA9 DELETE INBOX');
    assert.equal(ruim.ok, false); assert.match(ruim.erro, /quebra de linha/); assert.equal(recebido.length, antes);
  } finally { srv.close(); }
});

// ================= Onda 18e (P1-4) · SMTP com STARTTLS e CalDAV sem Basic auth aberto =================
import { smtpFalso } from './_smtp_falso.mjs';
import { confirmaPelaTela, clica } from './_confirmacao.mjs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
const certIp = () => { // certificado autoassinado com SAN IP:127.0.0.1 (para o processo filho que confia nele)
  const d = fs.mkdtempSync(path.join(TMP, 'cert-'));
  const r = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(d, 'k.pem'), '-out', path.join(d, 'c.pem'), '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' });
  assert.equal(r.status, 0, 'openssl gerou o certificado'); return d;
};
const smtpCom = async (porta, soLeitura = false) => {
  const c = criarConectores({ dadosDir: TMP, cofreInstancia: cofre() });
  c._interno.set('email', { ligado: true, soLeitura, config: { smtp: { host: '127.0.0.1', port: porta, tls: false } } });
  await c._interno.cofre.guardar('email', 'remetente@teste\nsegredo-de-teste'); return c;
};

test('SMTP sem TLS direto e sem STARTTLS no servidor: recusado ANTES do AUTH (a senha não sai)', async () => {
  const f = smtpFalso({ oferece: false }), porta = await f.sobe();
  try {
    const c = await smtpCom(porta);
    const res = await confirmaPelaTela((x) => c.email.enviar(x), { para: 'dest@teste', assunto: 'a', texto: 'b' });
    assert.equal(res.ok, false); assert.match(res.erro, /não oferece STARTTLS/);
    assert.ok(!f.linhas.some((l) => /AUTH|MAIL FROM|segredo|c2VncmVkbw/.test(l)), `nada de AUTH nem mensagem: ${f.linhas.join(' | ')}`);
    assert.deepEqual(f.linhas, ['texto:EHLO local']);
  } finally { f.srv.close(); }
});

test('SMTP com STARTTLS e certificado que não é de confiança: o aperto de mão falha e nada vai em texto além de EHLO/STARTTLS', async () => {
  const d = certIp(), f = smtpFalso({ key: fs.readFileSync(path.join(d, 'k.pem')), cert: fs.readFileSync(path.join(d, 'c.pem')) }), porta = await f.sobe();
  try {
    const c = await smtpCom(porta);
    const res = await confirmaPelaTela((x) => c.email.enviar(x), { para: 'dest@teste', assunto: 'a', texto: 'b' });
    assert.equal(res.ok, false); assert.match(res.erro, /self[- ]signed|certificate/i);
    assert.deepEqual(f.linhas, ['texto:EHLO local', 'texto:STARTTLS']);
  } finally { f.srv.close(); }
});

test('SMTP com STARTTLS e certificado confiável (processo filho): sobe para TLS, AUTH e mensagem só depois; confirmação pelo token do clique', () => {
  const d = certIp();
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./_smtp_starttls_cena.mjs', import.meta.url)), d], { env: { ...process.env, NODE_EXTRA_CA_CERTS: path.join(d, 'c.pem') }, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 0, r.stderr);
  const { r: res, linhas } = JSON.parse(r.stdout.trim().split('\n').at(-1));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(linhas.filter((l) => l.startsWith('texto:')), ['texto:EHLO local', 'texto:STARTTLS'], 'em texto aberto só EHLO e STARTTLS');
  assert.equal(linhas[2], 'tls:EHLO local'); assert.equal(linhas[3], 'tls:AUTH LOGIN');
  assert.ok(linhas.includes(`tls:${Buffer.from('segredo-de-teste').toString('base64')}`), 'a senha foi, mas só dentro do TLS');
});

test('e-mail: o eco do resumo não envia; só o token do clique', async () => {
  const f = smtpFalso({ oferece: false }), porta = await f.sobe();
  try {
    const c = await smtpCom(porta), corpo = { para: 'dest@teste', assunto: 'a', texto: 'b' };
    let e; try { await c.email.enviar(corpo); } catch (x) { e = x; }
    assert.equal(e.status, 428); assert.match(e.extra.resumo, /^Enviar e-mail para dest@teste/);
    await assert.rejects(() => c.email.enviar({ ...corpo, confirmacao: e.extra.resumo }), (x) => x.status === 428);
    assert.equal(f.linhas.length, 0, 'nem conectou');
    const r = await c.email.enviar({ ...corpo, confirmacao: clica(e.extra) }); assert.match(r.erro, /STARTTLS/); // passou da confirmação; parou na trava do TLS
  } finally { f.srv.close(); }
});

test('CalDAV: credencial em http só para este computador escrito por extenso; endereço de fora ou disfarçado é recusado sem conectar', async () => {
  const recebido = [], srv = http.createServer((q, r) => { recebido.push(q.headers.authorization || ''); r.writeHead(207); r.end('<x/>'); });
  const porta = await escuta(srv);
  try {
    const ler = async (url) => { const c = criarConectores({ dadosDir: TMP, cofreInstancia: cofre() }); c._interno.set('agenda', { ligado: true, soLeitura: true, config: { caldav: { url } } }); await c._interno.cofre.guardar('agenda', 'u\ns'); return (await c.agenda.ler()).caldav; };
    for (const url of ['http://agenda.exemplo.test/cal/', 'http://127.0.0.1.exemplo.test/cal/', 'http://10.0.0.5/cal/', 'ftp://127.0.0.1/cal/']) {
      const r = await ler(url); assert.equal(r.ok, false, url); assert.match(r.erro, /credencial em http recusada/, url);
    }
    assert.equal(recebido.length, 0, 'nada saiu');
    const ok = await ler(`http://127.0.0.1:${porta}/cal/`); assert.equal(ok.ok, true, JSON.stringify(ok)); assert.equal(recebido.length, 1);
    const lh = await ler(`http://localhost:${porta}/cal/`); assert.ok(lh.ok || /ECONNREFUSED/.test(lh.erro || ''), JSON.stringify(lh)); // localhost pode resolver para ::1
  } finally { srv.close(); }
});
