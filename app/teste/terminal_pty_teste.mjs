// Terminal sem tmux sobre node-pty (servidor/plataforma/terminal_app.mjs): abre, ecoa pelo canal WS, redimensiona, harness lê sem ANSI, encerra.
// node --test teste/terminal_pty_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { criarTerminalLinha, tmuxDoTerminal } from '../servidor/plataforma/terminal_app.mjs';
import { abrirConfirmacao, liberarConfirmacao } from '../servidor/onda2/comum.mjs';

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const confirmado = async (fn, c) => { try { return await fn(c); } catch (e) { if (e.status !== 428) throw e; abrirConfirmacao(e.extra.pedido); return fn({ ...c, confirmacao: liberarConfirmacao(e.extra.pedido).token }); } };
class Socket extends EventEmitter { writable = true; dados = []; write(d) { this.dados.push(Buffer.from(d)); return true; } end(d) { if (d) this.write(d); this.writable = false; this.emit('close'); } texto() { return Buffer.concat(this.dados).toString(); } }
const quadroCliente = (obj) => { const b = Buffer.from(JSON.stringify(obj)), m = Buffer.from([1, 2, 3, 4]); return Buffer.concat([Buffer.from([0x81, 0x80 | b.length]), m, Buffer.from(b.map((x, i) => x ^ m[i % 4]))]); };
const espera = async (cond, n = 60) => { for (let i = 0; i < n && !cond(); i++) await pausa(50); return cond(); };

// Windows: o roteiro é de sh (aspas vazias somem do eco, `stty size`, pane_current_command = sh); lá o shell do pty é o cmd.exe, com outra
// sintaxe. O passo próprio da CI já não roda este arquivo no Windows; o prepararAbrir abaixo vale nos dois.
test('pty · shell de verdade: eco, resize, capture-pane sem ANSI e encerramento', { skip: process.platform === 'win32' && 'roteiro de sh (eco sem aspas, stty size); no Windows o shell do pty é o cmd.exe' }, async (t) => {
  process.env.SHELL = '/bin/sh'; // shell previsível (sem rc do usuário)
  const pasta = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kpty-'))), token = 'c'.repeat(64), host = '127.0.0.1:45671';
  const terminal = criarTerminalLinha({ token, hosts: new Set([host]), raizes: [pasta], prefixo: 'kpty-' });
  if (terminal.catalogo().modo !== 'pty') return t.skip('@lydell/node-pty não carregou nesta máquina');
  assert.ok(!/tela cheia/.test(terminal.catalogo().lancadores[0].nome));
  await assert.rejects(() => terminal.abrir({ lancador: 'nada', pasta }), (e) => e.status === 409);
  await assert.rejects(() => terminal.abrir({ lancador: 'shell', pasta: path.dirname(pasta) }), (e) => e.status === 403);
  const { sessao } = await confirmado(terminal.abrir, { lancador: 'shell', pasta });
  const bilhete = await confirmado(terminal.anexar, { sessao, modo: 'escrita' });
  const socket = new Socket();
  terminal.atendeUpgrade({ url: bilhete.caminho, headers: { host, origin: `http://${host}`, 'sec-websocket-key': Buffer.alloc(16).toString('base64'), 'sec-websocket-protocol': `koema-term, tk.${token}, bilhete.${bilhete.bilhete}` } }, socket);
  assert.match(socket.dados[0].toString(), /101 Switching/);
  try {
    socket.emit('data', quadroCliente({ t: 'e', d: 'echo o""i\r' })); // a saída "oi" não aparece no eco do comando
    assert.ok(await espera(() => socket.texto().includes('oi\\r\\n')), 'não veio "oi" do pty'); // JSON: \r\n escapado
    socket.emit('data', quadroCliente({ t: 'r', c: 120, l: 40 }));
    socket.emit('data', quadroCliente({ t: 'e', d: 'stty size\r' }));
    assert.ok(await espera(() => socket.texto().includes('40 120')), 'resize não chegou ao pty');
    const backend = tmuxDoTerminal(() => assert.fail('não deve chamar tmux'), { usarLinha: () => true });
    assert.equal(await backend(['send-keys', '-t', `=${sessao}:`, '-l', '--', 'echo k""p']), '');
    assert.equal(await backend(['send-keys', '-t', `=${sessao}:`, 'Enter']), '');
    let tela = '';
    await espera(() => { backend(['capture-pane', '-p', '-t', `=${sessao}:`]).then((x) => { tela = x; }); return /\nkp\r?\n/.test(tela); });
    assert.match(tela, /\nkp\r?\n/);
    assert.ok(!tela.includes('\x1b'), 'capture-pane devolveu sequência ANSI');
    assert.match(await backend(['list-sessions', '-F', '#{session_name}\t#{@kapp_lancador}\t#{pane_current_command}']), new RegExp(`${sessao}\tshell\tsh`));
  } finally { socket.end(); terminal.fechar(); }
  for (let i = 0; i < 40 && (await terminal.sessoes()).length; i++) await pausa(50);
  assert.equal((await terminal.sessoes()).length, 0);
});

// r25b · achado no Windows do time (01/12): a ferramenta terminal_abrir da conversa chama prepararAbrir; o adaptador sem tmux não tinha.
for (const modo of ['pty', 'linha']) test(`${modo} · prepararAbrir (contrato do harness): resumo, executar de uso único`, async (t) => {
  process.env.SHELL = '/bin/sh';
  const pasta = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kprep-')));
  const terminal = criarTerminalLinha({ token: 'd'.repeat(64), hosts: new Set(), raizes: [pasta], prefixo: 'kprep-', ...(modo === 'linha' ? { pty: null } : {}) });
  if (terminal.catalogo().modo !== modo) return t.skip(`modo ${modo} indisponível aqui`);
  assert.equal(typeof terminal.prepararAbrir, 'function');
  await assert.rejects(() => terminal.prepararAbrir({ lancador: 'shell', pasta: path.dirname(pasta) }), (e) => e.status === 403);
  const p = await terminal.prepararAbrir({ lancador: 'shell', pasta });
  assert.equal(p.pasta, pasta); assert.match(p.resumo, new RegExp(pasta.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const r = await p.executar();
  assert.match(r.sessao, /^kprep-/);
  await assert.rejects(() => p.executar(), (e) => e.status === 409);
  assert.equal((await terminal.sessoes()).length, 1);
  terminal.fechar(); for (let i = 0; i < 40 && (await terminal.sessoes()).length; i++) await pausa(50);
});
