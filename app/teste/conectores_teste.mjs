// Onda 18 · Teste dos conectores (arquivos, e-mail, agenda) com servidores falsos locais.
// Sem dependência externa: IMAP/SMTP são mocks TCP na própria máquina; ICS é arquivo temporário.
// Cofre simulado (nunca toca no secret-tool real). Roda isolado em .tmp_testes.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { criarConectores, mensagemSmtp } from '../servidor/conectores/conectores.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

const TMP = path.join(process.cwd(), '.tmp_testes', 'conectores_' + process.pid);
fs.mkdirSync(TMP, { recursive: true });

function cofreSimulado() {
  const m = new Map();
  return {
    nome: 'SIMULADO (teste)', simulado: true,
    guardar: async (id, segredo) => { m.set(id, segredo); return { ok: true }; },
    ler: async (id) => (m.has(id) ? { ok: true, segredo: m.get(id) } : { ok: false, motivo: 'a credencial não está no cofre' }),
    apagar: async (id) => { m.delete(id); return { ok: true }; },
  };
}

function subirImapFalso(porta) {
  return new Promise((resolve) => {
    const srv = net.createServer((sock) => {
      sock.setEncoding('utf8');
      sock.write('* OK IMAP4rev1 Service Ready\r\n');
      sock.on('data', (chunk) => {
        for (const linha of chunk.toString().split('\r\n').filter(Boolean)) {
          const m = linha.match(/^(\S+)\s+(.*)$/);
          if (!m) continue;
          const [tag, cmd] = [m[1], m[2].toUpperCase()];
          if (cmd.startsWith('LOGIN')) sock.write(`${tag} OK LOGIN completed\r\n`);
          else if (cmd.startsWith('SELECT')) sock.write(`${tag} OK [READ-ONLY] SELECT completed\r\n`);
          else if (cmd.startsWith('SEARCH')) sock.write(`* SEARCH 1 2 3\r\n${tag} OK SEARCH completed\r\n`);
          else if (cmd.startsWith('LOGOUT')) { sock.write(`${tag} OK LOGOUT completed\r\n`); sock.end(); }
          else sock.write(`${tag} BAD Unknown command\r\n`);
        }
      });
    });
    srv.listen(porta, '127.0.0.1', () => resolve(srv));
  });
}

function subirSmtpFalso(porta) {
  return new Promise((resolve) => {
    const srv = net.createServer((sock) => {
      sock.setEncoding('utf8');
      sock.write('220 smtp.falso.local ESMTP\r\n');
      let estado = 'init';
      sock.on('data', (chunk) => {
        for (const linha of chunk.toString().split('\r\n').filter(Boolean)) {
          if (estado === 'init' && /^EHLO/i.test(linha)) { sock.write('250 smtp.falso.local OK\r\n'); estado = 'ehlo'; }
          else if (estado === 'ehlo' && /^AUTH LOGIN/i.test(linha)) { sock.write('334 VXNlcm5hbWU6\r\n'); estado = 'auth_user'; }
          else if (estado === 'auth_user') { sock.write('334 UGFzc3dvcmQ6\r\n'); estado = 'auth_pass'; }
          else if (estado === 'auth_pass') { sock.write('235 Authentication successful\r\n'); estado = 'authed'; }
          else if (estado === 'authed' && /^MAIL FROM:/i.test(linha)) { sock.write('250 OK\r\n'); estado = 'mail'; }
          else if (estado === 'mail' && /^RCPT TO:/i.test(linha)) { sock.write('250 OK\r\n'); estado = 'rcpt'; }
          else if (estado === 'rcpt' && /^DATA/i.test(linha)) { sock.write('354 Start mail input\r\n'); estado = 'data'; }
          else if (estado === 'data' && /^\.$/.test(linha.trim())) { sock.write('250 OK message accepted\r\n'); estado = 'done'; }
          else if (/^QUIT/i.test(linha)) { sock.write('221 Bye\r\n'); sock.end(); }
          else if (estado === 'data') { /* corpo */ }
          else sock.write('500 Unrecognized\r\n');
        }
      });
    });
    srv.listen(porta, '127.0.0.1', () => resolve(srv));
  });
}

test('conector de arquivos: listar, buscar e ler dentro da raiz liberada', async () => {
  const dir = path.join(TMP, 'arquivos');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'nota.txt'), 'conteúdo de teste');
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'outra.md'), '# markdown');

  const c = criarConectores({ dadosDir: TMP, cofreInstancia: cofreSimulado() });
  const vazio = await c.arquivos.buscar(new URLSearchParams('q=nota'));
  assert.equal(vazio.aviso, 'conector de arquivos desligado');

  c._interno.set('arquivos', { ligado: true, soLeitura: true, config: { raizes: [dir] } });
  const busca = await c.arquivos.buscar(new URLSearchParams('q=nota'));
  assert.ok(busca.itens.length >= 1);
  assert.ok(busca.itens.some((i) => i.nome === 'nota.txt'));

  const leitura = await c.arquivos.ler(new URLSearchParams(`caminho=${path.join(dir, 'nota.txt')}`));
  assert.equal(leitura.tipo, 'texto');
  assert.equal(leitura.conteudo, 'conteúdo de teste');

  await assert.rejects(() => c.arquivos.ler(new URLSearchParams(`caminho=/etc/hostname`)), /fora das pastas liberadas/);
});

test('conector de e-mail: leitura via IMAP falso local', async () => {
  const porta = 19930 + (process.pid % 1000);
  const srv = await subirImapFalso(porta);
  try {
    const c = criarConectores({ dadosDir: TMP, cofreInstancia: cofreSimulado() });
    c._interno.set('email', { ligado: true, soLeitura: true, config: { imap: { host: '127.0.0.1', port: porta, tls: false } } });
    await c._interno.cofre.guardar('email', 'usuario@teste\nsenha123');
    const r = await c.email.testarLeitura();
    assert.equal(r.ok, true, `esperado ok=true, veio: ${JSON.stringify(r)}`);
    assert.ok(r.linhas.length > 0);
  } finally { srv.close(); }
});

test('conector de e-mail: envio recusado em modo só leitura', async () => {
  const c = criarConectores({ dadosDir: TMP, cofreInstancia: cofreSimulado() });
  c._interno.set('email', { ligado: true, soLeitura: true, config: { smtp: { host: '127.0.0.1', port: 9999, tls: false } } });
  await c._interno.cofre.guardar('email', 'u@t\ns');
  await assert.rejects(
    () => c.email.enviar({ para: 'x@y', assunto: 'a', texto: 'b', confirmacao: 'Enviar e-mail para x@y · Assunto: a · Tamanho: 1 caracteres.' }),
    /só leitura/,
  );
});

// Onda 18e (P1-4 e P2-7): o servidor falso daqui não oferece STARTTLS, então o envio é recusado ANTES do AUTH (o caminho feliz com
// STARTTLS está em conectores_tls_teste.mjs); a confirmação é o token do clique, não o eco do resumo.
test('conector de e-mail: SMTP local sem STARTTLS recusa antes do AUTH; confirmação só pelo token', async () => {
  const porta = 19587 + (process.pid % 1000);
  const srv = await subirSmtpFalso(porta);
  try {
    const c = criarConectores({ dadosDir: TMP, cofreInstancia: cofreSimulado() });
    c._interno.set('email', { ligado: true, soLeitura: false, config: { smtp: { host: '127.0.0.1', port: porta, tls: false } } });
    await c._interno.cofre.guardar('email', 'remetente@teste\nsegredo');
    const corpo = { para: 'dest@teste', assunto: 'Olá', texto: 'corpo' };
    const resumo = 'Enviar e-mail para dest@teste · Assunto: Olá · Tamanho: 5 caracteres.';
    await assert.rejects(() => c.email.enviar({ ...corpo, confirmacao: resumo }), (e) => e.status === 428 && e.extra.resumo === resumo && Boolean(e.extra.pedido), 'o eco do resumo não envia');
    const r = await confirmaPelaTela((x) => c.email.enviar(x), corpo);
    assert.equal(r.ok, false); assert.match(r.erro, /não oferece STARTTLS/);
  } finally { srv.close(); }
});

test('conector de agenda: leitura de arquivo ICS', async () => {
  const ics = path.join(TMP, 'agenda.ics');
  fs.writeFileSync(ics, [
    'BEGIN:VCALENDAR', 'VERSION:2.0',
    'BEGIN:VEVENT', 'UID:1@teste', 'DTSTART:20261116T100000Z', 'DTEND:20261116T110000Z', 'SUMMARY:Reunião de teste', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:2@teste', 'DTSTART:20261117T140000Z', 'SUMMARY:Almoço', 'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n'));
  const c = criarConectores({ dadosDir: TMP, cofreInstancia: cofreSimulado() });
  c._interno.set('agenda', { ligado: true, soLeitura: true, config: { ics: { caminho: ics } } });
  const r = await c.agenda.ler();
  assert.equal(r.ics.ok, true);
  assert.equal(r.ics.eventos.length, 2);
  assert.equal(r.ics.eventos[0].summary, 'Reunião de teste');
});

test('todos os conectores nascem desligados e só leitura', () => {
  const c = criarConectores({ dadosDir: path.join(TMP, 'vazio_' + Date.now()), cofreInstancia: cofreSimulado() });
  const lista = c.listar();
  assert.equal(lista.length, 3);
  for (const item of lista) {
    assert.equal(item.ligado, false, `${item.id} deveria nascer desligado`);
    assert.equal(item.soLeitura, true, `${item.id} deveria nascer só leitura`);
  }
});

test.after(() => {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
});
// Onda 18d (P1-3): injeção de cabeçalho e fim de mensagem forjado no corpo.
test('SMTP: recusa CR/LF em para, assunto e remetente; valida endereço; corpo com dot-stuffing', async () => {
  const ok = { de: 'eu@casa.br', para: 'voce@casa.br', assunto: 'Oi', corpo: 'a' };
  for (const campo of ['de', 'para', 'assunto']) {
    for (const quebra of ['\r\nBcc: x@y', '\nBcc: x@y', '\rX']) assert.match(mensagemSmtp({ ...ok, [campo]: ok[campo] + quebra }).erro, /quebra de linha/, `${campo} + ${JSON.stringify(quebra)}`);
  }
  for (const ruim of ['semarroba', 'a@b@c', 'a b@c', '<a@b>', 'a@b,c@d', '']) assert.match(mensagemSmtp({ ...ok, para: ruim }).erro, /endereço/, ruim);
  const m = mensagemSmtp({ ...ok, corpo: '.\nlinha\n.oculta\r\n..dois\nfim.' });
  assert.equal(m.erro, undefined);
  assert.ok(m.texto.endsWith('\r\n\r\n..\r\nlinha\r\n..oculta\r\n...dois\r\nfim.\r\n.'), JSON.stringify(m.texto));
  assert.ok(!/\r\n\.\r\n(?!$)/.test(m.texto.slice(0, -1)), 'nenhuma linha "." sozinha antes do fim');
  // e o envio recusa antes de abrir conexão (porta inexistente: se tentasse, o erro seria de rede, não 400)
  const c = criarConectores({ dadosDir: TMP, cofreInstancia: cofreSimulado() });
  c._interno.set('email', { ligado: true, soLeitura: false, config: { smtp: { host: '127.0.0.1', port: 9, tls: false } } });
  await c._interno.cofre.guardar('email', 'remetente@teste\nsegredo');
  await assert.rejects(() => c.email.enviar({ para: 'dest@teste\r\nBcc: espiao@fora', assunto: 'a', texto: 'b' }), (e) => e.status === 400 && /quebra de linha/.test(e.message));
  await assert.rejects(() => c.email.enviar({ para: 'dest@teste', assunto: 'a\nBcc: x@y', texto: 'b' }), (e) => e.status === 400);
  await assert.rejects(() => c.email.enviar({ para: 'nao-e-email', assunto: 'a', texto: 'b' }), (e) => e.status === 400 && /endereço/.test(e.message));
});
