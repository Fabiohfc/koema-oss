// RED pré-código. A fronteira da tela é a API do compositor e sua projeção de sessão.
// Cada cenário carrega a ponte da cópia num processo com casa de dono sintética.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { duplexPair, Readable } from 'node:stream';
import { after, mock, test } from 'node:test';
import { setImmediate as drenar } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const arquivo = fileURLToPath(import.meta.url);
const servidorDaCopia = process.env.KOEMA_TEST_SERVER_COPY
  || fs.mkdtempSync(path.join(os.tmpdir(), 'onda1-r4-servidor-'));
if (!process.env.KOEMA_TEST_SERVER_COPY) {
  fs.cpSync(fileURLToPath(new URL('../servidor/', import.meta.url)), servidorDaCopia, { recursive: true });
  for (const pacote of ['@babel/parser', 'postcss', 'nanoid', 'picocolors', 'source-map-js']) {
    fs.cpSync(path.resolve(path.dirname(arquivo), '../node_modules', pacote),
      path.join(servidorDaCopia, 'node_modules', pacote), { recursive: true });
  }
  after(() => fs.rmSync(servidorDaCopia, { recursive: true, force: true }));
}
const PONTE = process.env.KOEMA_TEST_PONTE || 'http://127.0.0.1:24664';
const MOTOR = process.env.KOEMA_LLM_URL || 'http://127.0.0.1:24666';
const A = 'fixture-a', B = 'fixture-b';
const TEXTO = 'Resposta da fixture.';
const TETO = 120_000;
const epoca = Date.UTC(2026, 0, 1);

// ClientRequest e os dois servidores HTTP do Node trocam bytes por streams pareados.
// Assim o motor recebe um IncomingMessage com o corpo efetivo, sem abrir porta ou usar DNS.
async function requisitar(servidor, entrada, opcoes) {
  const pedido = new Request(entrada, opcoes);
  const corpo = pedido.body ? Buffer.from(await pedido.arrayBuffer()) : undefined;
  return new Promise((resolve, reject) => {
    const req = http.request(pedido.url, {
      method: pedido.method, headers: Object.fromEntries(pedido.headers), signal: pedido.signal,
      createConnection() {
        const [cliente, par] = duplexPair();
        cliente.once('close', () => par.destroy());
        par.once('close', () => cliente.destroy());
        servidor.emit('connection', par);
        return cliente;
      },
    }, res => resolve(new Response(Readable.toWeb(res), { status: res.statusCode, headers: res.headers })));
    req.on('error', reject);
    req.end(corpo);
  });
}

function criarFixture(comB, estadoA) {
  const f = { estadoA, visivel: true, ocupado: false, consultas: [], posts: [], inesperadas: [],
    reterProxima: false, pendente: null, abortouGet: false };
  const ids = comB ? [B, A] : [A];
  f.servidor = http.createServer(async (req, res) => {
    const rota = req.url;
    const json = dado => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(dado)); };
    if (req.method === 'GET') {
      f.consultas.push({ rota, em: performance.now(), estadoA: f.estadoA, visivel: f.visivel, ocupado: f.ocupado });
      if (rota === '/v1/models') return json({ data: ids.filter(id => id !== A || f.visivel).map(id => ({
        id, context_length: 32768, capabilities: { function_calling: true }, architecture: { input_modalities: ['text'] },
      })) });
      if (rota === '/running') {
        const responder = () => json({ running: ids.map(model => ({ model, state: model === B ? 'ready' : f.estadoA, proxy: MOTOR })) });
        // A primeira leitura sempre chega ao seletor. Reter a seguinte permite mudar
        // a elegibilidade ou acionar Parar entre a seleção e a resposta do GET.
        if (f.reterProxima && f.consultas.filter(c => c.rota === rota).length > 1) {
          f.reterProxima = false;
          f.pendente = responder;
          res.on('close', () => { if (!res.writableEnded) f.abortouGet = true; });
          return;
        }
        return responder();
      }
      if (rota === '/slots') return json([{ is_processing: f.ocupado }]);
      if (ids.some(id => rota === '/upstream/' + id + '/props' && (id === B || f.estadoA === 'ready')))
        return json({ default_generation_settings: { n_ctx: 32768 } });
    }
    if (req.method === 'POST' && rota === '/v1/chat/completions') {
      const post = { estadoA: f.estadoA, model: '(ausente)' };
      f.posts.push(post); // conta já na entrada, inclusive se o envio acabar cortado
      const partes = [];
      for await (const parte of req) partes.push(parte);
      const payload = JSON.parse(Buffer.concat(partes).toString('utf8'));
      if (Object.hasOwn(payload, 'model')) post.model = payload.model;
      // A mesma resposta bem-sucedida, mesmo se o cliente omitir model ou mandar B.
      const frame = { model: payload.model ?? ids[0], choices: [{ delta: { content: TEXTO }, finish_reason: 'stop' }] };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.end('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n');
    }
    f.inesperadas.push([req.method, rota]);
    res.writeHead(404); res.end();
  });
  return f;
}

async function avancar(ms) {
  // Entrega as respostas HTTP e continuações entre disparos. Um salto único até
  // 120 s esconderia polls, resets do orçamento e despachos tardios.
  while (ms > 0) {
    const passo = Math.min(100, ms);
    mock.timers.tick(passo);
    await drenar();
    ms -= passo;
  }
}

async function iniciar(f) {
  // A partida sonda a existência de programas opcionais. Fora das duas raízes
  // da fixture esses caminhos são invisíveis, inclusive os runtimes empacotados.
  const existe = fs.existsSync;
  mock.method(fs, 'existsSync', p => process.permission.has('fs.read', p) && existe(p));
  mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: epoca });
  mock.method(performance, 'now', () => Date.now() - epoca);
  mock.method(AbortSignal, 'timeout', ms => {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(new DOMException('Prazo do GET', 'TimeoutError')), ms);
    return ctl.signal;
  });
  mock.method(globalThis, 'fetch', (entrada, opcoes) => {
    if (new URL(entrada.url ?? entrada).origin !== MOTOR) {
      f.inesperadas.push(['fetch', 'fora da fixture']);
      throw new Error('origem fora da fixture');
    }
    return requisitar(f.servidor, entrada, opcoes);
  });

  const { servidor, TOKEN } = await import(pathToFileURL(path.join(servidorDaCopia, 'koema-ui.mjs')));
  const { PARTIDA } = await import(pathToFileURL(path.join(servidorDaCopia, 'plataforma/partida.mjs')));
  assert.equal(PARTIDA.modo, 'dono');
  assert.equal(PARTIDA.casa, process.cwd());
  const api = async (rota, dados) => {
    const res = await requisitar(servidor, PONTE + '/api/k/' + rota, {
      method: dados ? 'POST' : 'GET',
      headers: { origin: PONTE, 'content-type': 'application/json', 'x-koema-token': TOKEN },
      body: dados && JSON.stringify(dados),
    });
    const resultado = await res.json();
    assert.equal(res.status, 200, rota + ' · ' + (resultado.erro ?? res.status));
    return resultado;
  };
  const { sessao } = await api('h/sessao/nova', {});
  await api('modelos/modo', { conversa: sessao, modo: A });
  const pin = async () => (await api('modelos/modo?conversa=' + sessao)).modo;
  assert.equal(await pin(), A);
  // É a rota que src/v2/conversas.ts usa para um envio de texto sem anexo.
  const envio = await api('h/fila/adicionar', { sessao, texto: 'Uma mensagem sintética.' });
  assert.equal(envio.sessao, sessao);
  assert.ok(Number.isInteger(envio.turno));
  await drenar();
  assert.ok(f.consultas.some(c => c.rota === '/running'), 'a ponte deve consultar a fixture do motor');
  const ler = () => api('h/sessao?id=' + sessao + '&desde=0');
  const finalizar = async estado => {
    const { projecoes: p, eventos } = await ler();
    assert.deepEqual(p.turnos.map(t => [t.turno, t.estado]), [[envio.turno, estado]]);
    for (const tipo of ['turn.start', 'message.user', 'turn.end']) {
      assert.deepEqual(eventos.filter(e => e.type === tipo).map(e => [e.session_id, e.turn]), [[sessao, envio.turno]], tipo);
    }
    assert.deepEqual(p.chamadas, []);
    assert.equal(p.status, 'idle');
    assert.equal((await api('h/estado')).ocupado, false);
    assert.equal(await pin(), A);
    assert.deepEqual(f.inesperadas, []);
    return p;
  };
  return { api, ler, finalizar, sessao, turno: envio.turno };
}

async function envioUnico(f, espera) {
  const s = await iniciar(f);
  await avancar(1500);
  const durante = await s.ler();
  const estadoDurante = durante.projecoes.turnos.find(t => t.turno === s.turno)?.estado;
  const polls = f.consultas.filter(c => c.rota === '/running' && c.em > 0);
  f.estadoA = 'ready';
  await avancar(2000);
  const historico = await s.api('modelos/historico');
  const decisoes = historico.eventos.filter(e => e.conversa === s.sessao && e.turno === s.turno);
  // Oráculos independentes: modelo escolhido pela ponte e corpo lido pelo servidor da fixture.
  assert.deepEqual({
    ...(espera && { estadoDurante, repetiuRunningEmCarga: polls.length > 0 }),
    escolhido: decisoes.map(d => d.modelo_pedido), posts: f.posts,
  }, {
    ...(espera && { estadoDurante: 'rodando', repetiuRunningEmCarga: true }),
    escolhido: [A], posts: [{ estadoA: 'ready', model: A }],
  });
  const p = await s.finalizar('completed');
  assert.deepEqual(p.mensagens.map(m => [m.turno, m.papel, m.texto]),
    [[s.turno, 'user', 'Uma mensagem sintética.'], [s.turno, 'assistant', TEXTO]]);
}

async function aguardarGetRetido(f) {
  f.reterProxima = true;
  const s = await iniciar(f);
  for (let i = 0; i < 11 && !f.pendente; i++) await avancar(100);
  assert.ok(f.pendente, 'a fixture deve receber o GET seguinte à observação inicial de starting');
  assert.equal((await s.ler()).projecoes.status, 'running');
  assert.deepEqual(f.posts, []);
  return s;
}

async function revalidar(guarda) {
  const f = criarFixture(guarda === 'ocupado', 'starting');
  const s = await aguardarGetRetido(f);
  f.estadoA = 'ready';
  if (guarda === 'ocupado') f.ocupado = true;
  else f.visivel = false;
  f.pendente();
  await avancar(2000);
  const rota = guarda === 'ocupado' ? '/slots' : '/v1/models';
  assert.deepEqual({ releu: f.consultas.some(c => c.rota === rota && c.estadoA === 'ready'), posts: f.posts },
    { releu: true, posts: [] }, 'conferir a guarda modificada antes de despachar A ou B');
  await s.finalizar('error');
}

async function parar() {
  const f = criarFixture(false, 'starting');
  const s = await aguardarGetRetido(f);
  const parada = await s.api('h/parar', { sessao: s.sessao });
  await drenar();
  const cortouGet = f.abortouGet;
  const fechouAntesDeReady = (await s.ler()).projecoes.status === 'idle';
  const leituras = f.consultas.length;
  f.estadoA = 'ready';
  f.pendente(); // até uma resposta pronta que cruze o corte não pode gerar
  await avancar(TETO + 1000);
  assert.deepEqual({ parado: parada.parado, cortouGet, fechouAntesDeReady, leiturasTardias: f.consultas.length - leituras, posts: f.posts },
    { parado: true, cortouGet: true, fechouAntesDeReady: true, leiturasTardias: 0, posts: [] });
  await s.finalizar('interrupted');
}

async function prazo() {
  const f = criarFixture(false, 'starting');
  const s = await iniciar(f);
  const inicio = f.consultas.find(c => c.rota === '/running').em;
  await avancar(1500);
  const ativoEmCarga = (await s.ler()).projecoes.status === 'running';
  await avancar(inicio + TETO - performance.now());
  const naBorda = await s.ler();
  const t = naBorda.projecoes.turnos[0];
  const leituras = f.consultas.length;
  f.estadoA = 'ready';
  await avancar(2000);
  assert.deepEqual({ ativoEmCarga, estadoNoTeto: t.estado, statusNoTeto: naBorda.projecoes.status,
    releuAposPrazo: f.consultas.length > leituras, posts: f.posts },
  { ativoEmCarga: true, estadoNoTeto: 'error', statusNoTeto: 'idle', releuAposPrazo: false, posts: [] });
  assert.match([t.erro, t.falha?.titulo].join(' '), /(?:prazo|expir|tempo|demor)/i, 'a causa observável deve explicar o prazo de carga');
  const polls = f.consultas.filter(c => c.rota === '/running');
  assert.ok(polls.length > 2);
  for (let i = 2; i < polls.length; i++) {
    const intervalo = polls[i].em - polls[i - 1].em;
    assert.ok(intervalo > 0 && intervalo <= 1000, 'intervalo entre polls de carga: ' + intervalo);
  }
  await s.finalizar('error');
}

const casos = {
  'M01-R4 · B sempre pronto e primeiro, A fixado passa de starting a ready': () => envioUnico(criarFixture(true, 'starting'), true),
  'Controle R3 · A passa de starting a ready sem concorrente': () => envioUnico(criarFixture(false, 'starting'), true),
  'Controle pronto · A é elegível e responde pelo caminho local': () => envioUnico(criarFixture(false, 'ready'), false),
  'Revalidação · A pronto perdeu a visibilidade': () => revalidar('visibilidade'),
  'Revalidação · B ficou ocupado durante a carga de A': () => revalidar('ocupado'),
  'Parar · aborta o GET em curso e vence o ready tardio': parar,
  'Prazo · starting persistente termina em até 120 s virtuais': prazo,
};

if (process.argv[2] === '--caso') {
  await casos[process.argv[3]]();
  process.exit(0);
} else {
  let proximaPorta = 45_000 + (process.pid % 200) * 50;
  for (const nome of Object.keys(casos)) test(nome, () => {
    const ponte = `http://127.0.0.1:${proximaPorta++}`;
    const motor = `http://127.0.0.1:${proximaPorta++}`;
    const casa = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'onda1-r4-')));
    try {
      const em = nome => path.join(casa, nome);
      fs.mkdirSync(em('Koema-area'));
      const modelos = Object.fromEntries([B, A].map(id => [id, { nome: id, estado: 'residente' }]));
      fs.writeFileSync(em('catalogo.json'), JSON.stringify({ modelos }));
      fs.writeFileSync(em('politica.json'), JSON.stringify({ default_model: B, models: modelos, evaluations: [] }));
      const r = spawnSync(process.execPath, ['--permission', '--allow-fs-read=' + servidorDaCopia,
        '--allow-fs-read=' + arquivo, '--allow-fs-read=' + casa, '--allow-fs-write=' + casa, arquivo, '--caso', nome], {
        cwd: casa, timeout: 12_000, stdio: ['ignore', 'ignore', 'inherit'],
        killSignal: process.platform === 'win32' ? 'SIGTERM' : 'SIGKILL',
        env: { HOME: casa, USERPROFILE: casa, TMPDIR: casa, // USERPROFILE: a casa do os.homedir() no Windows XDG_RUNTIME_DIR: casa, PATH: em('sem-programas'),
          KOEMA_UI_CASA_REAL: '1', KOEMA_UI_AMBIENTE: 'ensaio', KOEMA_UI_PORT: new URL(ponte).port,
          KOEMA_TEST_PONTE: ponte, KOEMA_LLM_URL: motor,
          KOEMA_MODELOS_POLITICA: em('politica.json'), KOEMA_MODELOS_SEMENTE: em('catalogo.json'),
          KOEMA_UI_SEM_DECISAO: '1', KOEMA_GATEWAY_PORT: '9', KOEMA_INBOX_PORTA: '9',
          KOEMA_TEST_SERVER_COPY: servidorDaCopia,
          KOEMA_HARNESS_ENSAIO: JSON.stringify({ contexto: { livro: false, entregaAtiva: false } }),
        },
      });
      if (r.error) throw r.error;
      assert.equal(r.status, 0, r.signal ? 'fixture interrompida por ' + r.signal : nome);
    } finally {
      fs.rmSync(casa, { recursive: true, force: true });
    }
  });
}
