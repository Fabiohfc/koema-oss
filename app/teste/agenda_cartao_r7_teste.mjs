// Baseline antes de alterar o produto. SHA-256 de servidor/tarefas/tarefa.mjs
// 684c4778e50ca81dff227a1fa6ee63f0ca04666269e939094d4e8fd0abda4ae9
// Espera 428/0 bytes. Controle 200/+208. Captura 200/+208 (RED).
// Outra sessão 409/0 (RED). Outra superfície 200/+208 (RED). Outra instância 428/0.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { abrirLog } from '../servidor/harness/log.mjs';
import { registrarTarefas } from '../servidor/tarefas/tarefa.mjs';
import { criarRoteador, registrarConfirmacao, novaChaveApp, sha } from '../servidor/onda2/comum.mjs';

const A = 's_0000000000000001', B = 's_0000000000000002';
const T = 1700000000000, rota = '/api/k/h/tarefa/agendar', conf = '/api/k/o2/confirmar';
const datas = { inicio: '2028-02-29', fim: '2028-03-02', depende_de: [], rev: 0 };
const logDe = (dir, id) => join(dir, 'sessoes', id + '.jsonl');
const banco = dir => join(dir, '.koema-agenda-v1', 'coordenacao.db');
const linha = e => JSON.stringify(e) + '\n';

function criarPerfil(t) {
  // realpath: o SQLite devolve location() já resolvido (no macOS /var → /private/var) e a barreira compara com banco(dir).
  const dir = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'agenda-r7-')));
  // Windows não apaga banco aberto (EBUSY): quem abrir o banco no caso registra o fechamento aqui, que roda antes do rm.
  const fechar = [];
  t.after(async () => { for (const f of fechar.splice(0)) await f(); fs.rmSync(dir, { recursive: true, force: true }); });
  for (const nome of ['sessoes', 'trabalho']) fs.mkdirSync(join(dir, nome), { mode: 0o700 });
  for (const id of [A, B]) {
    const eventos = ['session.meta', 'message.user', 'task.marked'].map((type, i) => ({
      session_id: id, seq: i + 1, ts: T + i, type, turn: null,
      origin: i === 0 ? 'servidor' : 'tela', parent_id: null,
      payload: [{ mode: 'leitura' }, { text: 'Tarefa de bancada' }, {}][i],
    }));
    fs.writeFileSync(logDe(dir, id), eventos.map(linha).join(''), { flag: 'wx', mode: 0o600 });
  }
  return { dir, fechar };
}

function ponte(dir) {
  const agora = () => Date.now(), chave = novaChaveApp(), token = randomBytes(32).toString('hex');
  const host = '127.0.0.1', r = criarRoteador({ token, hosts: new Set([host]), agora });
  const vedado = () => { throw new Error('efeito externo na bancada'); };
  const h = criarHarness({ dir, home: dir, raiz: join(dir, 'trabalho'), agora,
    motor: vedado, efeitos: { kernel: vedado, lerQuadro: vedado },
    sincronizadas: { pastas: [], falhas: [] }, controle: { pastas: [] } });
  const estado = join(dir, 'superficie-' + process.pid + '.json');
  const credencial = randomBytes(32).toString('base64url');
  fs.writeFileSync(estado, JSON.stringify({ sessoes: { [sha(credencial)]: { expira: T + 86400000 } } }), { mode: 0o600 });
  const outraTela = { 'x-koema-celular-sessao': credencial };
  registrarTarefas(r, h, { arquivoAgenda: banco(dir), agora });
  registrarConfirmacao(r, conf, { chaveApp: chave, estadoCelular: estado });
  async function pedir(url, corpo, extra = {}, janela = 'janela-r7') {
    const req = Object.assign(Readable.from(corpo ? [Buffer.from(JSON.stringify(corpo))] : []), {
      url, method: corpo ? 'POST' : 'GET', headers: { host, origin: 'http://' + host,
        'x-koema-token': token, 'content-type': 'application/json', ...(janela && { 'x-koema-origem': janela }), ...extra },
    });
    const res = { writeHead(status) { this.status = status; }, end(raw) { this.dado = JSON.parse(raw); } };
    assert.equal(await r.atende(req, res), true, url);
    return res;
  }
  async function emitir(janelaNaLiberacao = 'janela-r7') {
    const previa = await pedir(rota, { sessao: A, ...datas });
    assert.equal(previa.status, 428);
    assert.ok(previa.dado.pedido);
    const c = { pedido: previa.dado.pedido };
    assert.equal((await pedir(conf + '/abrir', c)).status, 200);
    assert.equal((await pedir(conf + '/liberar', c, {}, janelaNaLiberacao)).status, 403);
    const lib = await pedir(conf + '/liberar', c, { 'x-koema-app': chave }, janelaNaLiberacao);
    assert.equal(lib.status, 200);
    assert.ok(lib.dado.token && Number.isSafeInteger(lib.dado.vale_ms) && lib.dado.vale_ms > 2);
    return { confirmacao: lib.dado.token, vence: agora() + lib.dado.vale_ms };
  }
  const gravar = (c, sessao = A, headers) => pedir(rota, { sessao, ...datas, confirmacao: c.confirmacao }, headers);
  return { h, pedir, emitir, gravar, outraTela };
}

async function emissorRemoto(fechar, dir) {
  const p = fork(new URL(import.meta.url), ['--emissor', dir], {
    cwd: dir, env: { HOME: dir, PATH: process.env.PATH }, execArgv: [],
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const saida = once(p, 'exit');
  // o filho roda com cwd na pasta e segura o banco: no Windows ele precisa sair ANTES do rm (EBUSY), e vivo prende o arquivo de teste
  fechar.push(async () => { if (p.exitCode === null && !p.signalCode) p.kill(); await saida; });
  async function chamar(comando) {
    const mensagem = once(p, 'message');
    p.send(comando);
    const [r] = await Promise.race([mensagem, saida.then(() => { throw new Error('emissor terminou cedo'); })]);
    assert.ok(!r.falha, 'falha no emissor sintético');
    return r;
  }
  return { emitir: () => chamar('emitir'), consumir: () => chamar('consumir') };
}

function observar(dir, h) {
  return [A, B].map(id => ({
    bytes: fs.readFileSync(logDe(dir, id)),
    quente: structuredClone(h.logDe(id).desde(0)),
    frio: abrirLog(logDe(dir, id), { sessao: id, criar: false }).desde(0),
  }));
}

async function caso(t, modo) {
  const { dir, fechar } = criarPerfil(t);
  const naRetirada = modo === 'retirada vigente' || modo === 'vence na retirada';
  let mapaDoCartao, horaDaPrimeiraChecagem;
  let relogio = T;
  t.mock.method(Date, 'now', () => {
    if (mapaDoCartao && horaDaPrimeiraChecagem === undefined) horaDaPrimeiraChecagem = relogio;
    return relogio;
  });
  const p = ponte(dir), avisos = [];
  for (const id of [A, B]) p.h.assinar(id, m => { if (m.evento) avisos.push(m.evento); });
  const remoto = modo === 'instância' ? await emissorRemoto(fechar, dir) : null;
  // No desktop, confirmar:liberar atesta o remetente pelo segredo do webContents,
  // foco e ativação. O POST do main leva a chave do app e omite x-koema-origem.
  // Vincular o pedido aberto a esse webContents na liberação é um contrato separado.
  const cartao = await (remoto || p).emitir(naRetirada ? null : undefined);
  if (modo === 'superfície') {
    assert.equal((await p.pedir(conf + '/modo')).dado.http_libera, false);
    const outra = await p.pedir(conf + '/modo', undefined, p.outraTela);
    assert.deepEqual([outra.status, outra.dado.http_libera], [200, true]);
  }
  const antes = observar(dir, p.h);
  for (const s of antes) {
    assert.deepEqual(s.quente.map(e => e.seq), [1, 2, 3]);
    assert.deepEqual(s.frio, s.quente);
    assert.ok(s.bytes.equals(Buffer.from(s.quente.map(linha).join(''))));
  }

  // O retentor já é dono da transação quando o pedido chega. A barreira
  // executa no BEGIN real do handler, após as guardas HTTP e a normalização.
  const retentor = new DatabaseSync(banco(dir));
  fechar.push(() => retentor.close());
  retentor.exec('BEGIN IMMEDIATE');
  const exec = DatabaseSync.prototype.exec, get = Map.prototype.get;
  const marcos = [];
  let consumidor, consultouSobTrava = false, capturou = false;
  relogio = cartao.vence - 1;
  const trava = t.mock.method(DatabaseSync.prototype, 'exec', function(sql) {
    if (this === retentor || this.location() !== banco(dir) || !/^BEGIN IMMEDIATE$/i.test(sql)) {
      return exec.call(this, sql);
    }
    assert.equal(relogio, cartao.vence - 1);
    assert.equal(retentor.isTransaction, true);
    marcos.push('admitido vigente');
    if (modo === 'espera') relogio = cartao.vence + 1;
    retentor.exec('ROLLBACK');
    const r = exec.call(this, sql);
    assert.equal(this.isTransaction, true);
    consumidor = this;
    marcos.push('adquiriu');
    return r;
  });
  const captura = t.mock.method(Map.prototype, 'get', function(k) {
    const registro = get.call(this, k);
    if (k === cartao.confirmacao && consumidor?.isTransaction) consultouSobTrava = true;
    if (naRetirada && k === cartao.confirmacao && registro && consumidor?.isTransaction) mapaDoCartao = this;
    if (modo === 'captura' && k === cartao.confirmacao && registro && !capturou && consumidor?.isTransaction) {
      capturou = true;
      marcos.push('registro capturado');
      relogio = cartao.vence + 1;
    }
    return registro;
  });
  const apagar = Map.prototype.delete;
  const retirada = naRetirada && t.mock.method(Map.prototype, 'delete', function(k) {
    if (k !== cartao.confirmacao) return apagar.call(this, k);
    assert.equal(this, mapaDoCartao);
    assert.equal(consumidor.isTransaction, true);
    assert.equal(horaDaPrimeiraChecagem, cartao.vence - 1);
    assert.equal(relogio, cartao.vence - 1);
    if (modo === 'vence na retirada') relogio = cartao.vence;
    const removeu = apagar.call(this, k);
    assert.equal(removeu, true);
    marcos.push('delete real');
    t.diagnostic(`Prazo em ms relativos ao vencimento | primeira checagem ${horaDaPrimeiraChecagem - cartao.vence} | delete ${relogio - cartao.vence}`);
    return removeu;
  });

  let r, ms;
  try {
    const inicio = performance.now();
    r = await p.gravar(cartao, modo === 'sessão' ? B : A, modo === 'superfície' ? p.outraTela : {});
    ms = performance.now() - inicio;
  } finally {
    if (retirada) retirada.mock.restore();
    captura.mock.restore();
    trava.mock.restore();
  }
  const depois = observar(dir, p.h), positivo = modo === 'controle' || modo === 'retirada vigente';
  const avisosDaTentativa = avisos.length;
  t.diagnostic(marcos.join(' → ') + ' | HTTP ' + r.status + ' | ' + ms.toFixed(1) + ' ms | avisos ' + avisos.length
    + ' | bytes A/B ' + depois.map((s, i) => s.bytes.length - antes[i].bytes.length).join('/')
    + ' | replay ' + depois.map(s => s.frio.map(e => e.seq).join(',')).join(' / '));
  let naOrigem;
  const outroContexto = ['sessão', 'superfície', 'instância'].includes(modo);
  if (outroContexto && depois.every((s, i) => s.bytes.equals(antes[i].bytes))) {
    const res = remoto ? await remoto.consumir() : await p.gravar(cartao);
    naOrigem = res.status;
    t.diagnostic('Reapresentação do mesmo cartão na origem | HTTP ' + naOrigem);
    if (naOrigem === 200) conferirAppend(antes, observar(dir, p.h));
  }
  assert.ok(ms < 2000, 'entrega até resposta em menos de 2 s');
  const esperados = ['admitido vigente', 'adquiriu'];
  if (modo === 'captura') esperados.push('registro capturado');
  if (naRetirada) esperados.push('delete real');
  assert.deepEqual(marcos, esperados);
  assert.ok(consultouSobTrava, 'a ponte consultou o cartão desta requisição sob a transação');
  if (positivo) {
    assert.equal(r.status, 200);
    assert.equal(r.dado.rev, 4);
    const e = conferirAppend(antes, depois);
    assert.deepEqual(avisos, [e]);
  } else {
    assert.deepEqual([r.status, avisosDaTentativa], [428, 0]);
    assert.deepEqual(depois, antes);
    if (outroContexto) assert.equal(naOrigem, 200);
  }
}

function conferirAppend(antes, depois) {
  const e = depois[0].frio.at(-1);
  assert.deepEqual([e.seq, e.session_id, e.type, e.origin, e.payload], [4, A, 'task.schedule', 'tela', datas]);
  assert.ok(depois[0].bytes.equals(Buffer.concat([antes[0].bytes, Buffer.from(linha(e))])));
  assert.deepEqual(depois[0].quente, [...antes[0].frio, e]);
  assert.deepEqual(depois[0].frio, depois[0].quente);
  assert.deepEqual(depois[1], antes[1]);
  return e;
}

if (process.argv[2] === '--emissor') {
  let agora = T, cartao;
  Date.now = () => agora;
  const p = ponte(process.argv[3]);
  process.on('message', async cmd => {
    try {
      if (cmd === 'emitir') { cartao = await p.emitir(); process.send(cartao); }
      else { agora = cartao.vence - 1; process.send({ status: (await p.gravar(cartao)).status }); }
    } catch { process.send({ falha: true }); }
  });
} else {
  for (const modo of ['espera', 'controle', 'captura', 'sessão', 'superfície', 'instância']) {
    test('R7 · ' + modo, { timeout: 10000 }, t => caso(t, modo));
  }
  for (const modo of ['vence na retirada', 'retirada vigente']) {
    test('F4 · ' + modo, { timeout: 10000 }, t => caso(t, modo));
  }
}
