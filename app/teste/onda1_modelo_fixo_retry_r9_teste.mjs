#!/usr/bin/env node
// Ponte e motor HTTP em streams pareados, com casa descartável por cenário.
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
  || fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'onda1-r9-servidor-'))); // macOS: /var é link; --allow-fs-read compara o caminho real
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

function criarFixture({ frio = false, isolarRetry = false, transitorio = true, ferramenta = true } = {}) {
  const f = { estadoA: frio ? 'starting' : 'ready', visivel: true, posts: [], consultas: [],
    inesperadas: [], liberarFerramenta: null, medicoes: 0 };
  f.servidor = http.createServer(async (req, res) => {
    const json = dado => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(dado)); };
    const ids = isolarRetry && f.posts.length < 2 ? [A, B] : [B, A];
    if (req.method === 'GET') {
      f.consultas.push({ rota: req.url, em: performance.now() });
      if (req.url === '/v1/models') return json({ data: ids.filter(id => id !== A || f.visivel).map(id => ({
        id, context_length: 32768, capabilities: { function_calling: id !== A || !f.semFerramentas },
      })) });
      if (req.url === '/running') {
        if (f.aoRunning) f.aoRunning();
        if (f.inacessivel) { res.writeHead(503); return res.end(); }
        const responder = () => json({ running: ids.map(model => ({ model, state: model === A ? f.estadoA : 'ready', proxy: MOTOR })) });
        if (f.reterRunning) { f.responder = () => { f.responder = null; responder(); }; return; }
        return responder();
      }
      if (req.url === '/slots') return json([{ is_processing: false }]);
      if (req.url === '/metrics') {
        // A ferramenta de leitura real "motor" chega aqui uma vez por proxy.
        if (++f.medicoes === 1) { f.liberarFerramenta = () => res.end(''); return; }
        return res.end('');
      }
      if (ids.some(id => req.url === '/upstream/' + id + '/props' && (id !== A || f.estadoA === 'ready'))) {
        const props = () => json({ default_generation_settings: { n_ctx: 32768 } });
        if (f.reterProps) { f.liberarProps = props; return; }
        return props();
      }
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      const n = f.posts.length, post = { fase: f.estadoA };
      f.posts.push(post);
      const partes = [];
      for await (const parte of req) partes.push(parte);
      const corpo = JSON.parse(Buffer.concat(partes).toString('utf8'));
      post.modelo = corpo.model;
      post.resultados = corpo.messages.filter(m => m.role === 'tool');
      if (ferramenta && n === 1 && transitorio) {
        res.writeHead(503); return res.end();
      }
      const chamada = ferramenta && n === 0;
      const delta = chamada ? { tool_calls: [{ index: 0, function: { name: 'motor', arguments: '{}' } }] } : { content: TEXTO };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      return res.end('data: ' + JSON.stringify({ model: corpo.model, choices: [{ delta, finish_reason: chamada ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n');
    }
    f.inesperadas.push([req.method, req.url]); res.writeHead(404); res.end();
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
  mock.method(performance, 'now', () => Date.now() - epoca + (f.adianto || 0));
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
  const enviar = () => api('h/fila/adicionar', { sessao, texto: 'Mensagem sintética.' });
  const ler = () => api('h/sessao?id=' + sessao + '&desde=0');
  const lerSemToken = () => requisitar(servidor, PONTE + '/api/k/h/sessao?id=' + sessao, { headers: { origin: PONTE } });
  const fluxo = signal => requisitar(servidor, PONTE + '/api/k/h/fluxo?id=' + sessao, {
    signal, headers: { origin: PONTE, 'x-koema-token': TOKEN },
  });
  return { api, sessao, pin, enviar, ler, lerSemToken, fluxo, dados: PARTIDA.dados };
}

async function retry({ perder, isolarRetry = false, transitorio = true }) {
  const f = criarFixture({ frio: !isolarRetry, isolarRetry, transitorio });
  const s = await iniciar(f);
  const { turno } = await s.enviar();
  await avancar(500);
  f.estadoA = 'ready';
  await avancar(600);
  assert.ok(f.liberarFerramenta, 'a ferramenta autorizada chegou à barreira');
  const antes = await s.ler();
  assert.deepEqual(antes.projecoes.chamadas.map(c => [c.turno, c.nome, c.ok]), [[turno, 'motor', null]]);
  const config = await s.api('modelos/modo', { conversa: s.sessao, modo: B });
  assert.equal(config.modo, B);
  assert.equal(await s.pin(), B);
  if (perder === 'passo') f.visivel = false;
  f.liberarFerramenta();
  await drenar();
  const apos = await s.ler();
  const chamadas = apos.projecoes.chamadas;
  assert.deepEqual(chamadas.map(c => [c.turno, c.nome, c.ok]), [[turno, 'motor', true]]);
  const resultado = { role: 'tool', tool_call_id: chamadas[0].call_id, content: chamadas[0].saida };
  if (transitorio && perder !== 'passo') {
    assert.deepEqual(apos.eventos.filter(e => e.type === 'model.retry').map(e => [e.turn, e.payload.tentativa, e.payload.tipo]),
      [[turno, 2, 'temporaria']], 'barreira após o 503 sem delta e antes do retry');
    assert.equal(f.posts.length, 2);
    assert.deepEqual(f.posts[1].resultados, [resultado]);
  }
  const contagem = f.posts.length;
  if (perder === 'retry') f.visivel = false;
  await avancar(2500);
  const fim = await s.ler();
  const encerramentos = fim.eventos.filter(e => e.type === 'turn.end');
  if (perder) {
    assert.equal(f.posts.length, perder === 'retry' ? contagem : 1, 'perda de elegibilidade impede TODO POST subsequente');
    assert.match(fim.projecoes.turnos[0].erro, /catálogo|vis[íi]vel|eleg[íi]vel/i);
  }
  const esperados = perder === 'passo' ? 1 : transitorio && !perder ? 3 : 2;
  assert.deepEqual(f.posts.map(p => [p.modelo, p.fase]), Array.from({ length: esperados }, () => [A, 'ready']));
  for (const p of f.posts.slice(1)) assert.deepEqual(p.resultados, [resultado]);
  assert.deepEqual(encerramentos.map(e => [e.turn, e.payload.reason]), [[turno, perder ? 'error' : 'completed']]);
  for (const tipo of ['message.user', 'turn.start', 'tool.start', 'tool.end'])
    assert.deepEqual(fim.eventos.filter(e => e.type === tipo).map(e => e.turn), [turno]);
  assert.equal(f.medicoes, 2);
  assert.equal(await s.pin(), B);
  await avancar(120_001);
  assert.equal(f.posts.length, esperados);
  if (!perder) {
    assert.equal((await s.enviar()).turno, turno + 1);
    await avancar(1000);
    const novo = await s.ler();
    assert.deepEqual(novo.projecoes.turnos.map(t => t.estado), ['completed', 'completed']);
    assert.deepEqual(f.posts.slice(esperados).map(p => p.modelo), [B]);
    assert.equal(f.medicoes, 2);
    assert.equal(novo.projecoes.chamadas.length, 1);
  }
  assert.deepEqual(f.inesperadas, []);
}

async function recibo(frio, cancelar = false) {
  const f = criarFixture({ frio, ferramenta: false });
  const s = await iniciar(f);
  f.reterRunning = cancelar;
  const { turno } = await s.enviar();
  await avancar(1500);
  const aberto = (await s.ler()).projecoes.turnos[0];
  if (cancelar) {
    assert.ok(f.responder);
    await s.api('h/parar', { sessao: s.sessao });
    f.responder();
  } else f.estadoA = 'ready';
  await avancar(2000);
  const fim = await s.ler();
  assert.equal(fim.projecoes.turnos.length, 1);
  const t = fim.projecoes.turnos[0], r = t.recibo_local;
  if (frio && !cancelar) assert.deepEqual(aberto.carga && [aberto.carga.modelo, aberto.carga.estado], [A, 'starting']);
  assert.equal(t.turno, turno);
  assert.equal(t.estado, cancelar ? 'interrupted' : 'completed');
  assert.deepEqual(f.posts.map(p => p.modelo), cancelar ? [] : [A]);
  assert.ok(r, 'a sessão reaberta projeta o recibo medido');
  const negada = await s.lerSemToken();
  assert.equal(negada.status, 403);
  assert.doesNotMatch(await negada.text(), /recibo_local|espera_ms/);
  assert.deepEqual(Object.keys(r).sort(), ['versao', 'total_ms', 'espera_ms', 'desfecho', 'pedido_ms', 'cabecalhos_ms', 'primeira_atividade', 'primeiro_texto', 'fim_fluxo'].sort()); // lista fechada, só campos tipados M06/M07
  assert.equal(r.versao, 1);
  assert.equal(r.desfecho, cancelar ? 'sem_observacao' : frio ? 'pronto' : 'pronto_imediato');
  assert.ok(cancelar ? r.espera_ms === null : frio ? r.espera_ms >= 1500 : r.espera_ms === 0);
  assert.ok(cancelar ? r.pedido_ms === null : r.pedido_ms >= r.espera_ms);
  assert.ok(Number.isInteger(r.total_ms) && r.total_ms >= (r.pedido_ms ?? 0));
}

async function fronteira(caso) {
  const f = criarFixture({ frio: true, ferramenta: false });
  const s = await iniciar(f);
  // Tempo transcorrido no turno antes da primeira resposta de /running.
  // Desacoplar o monotônico da fila de callbacks também permite entregar ready em D+1.
  const limiteTurno = (await s.api('h/estado')).limites.ms;
  const restante = caso === 'turno' ? 1700 : caso === 'empate' ? TETO : limiteTurno;
  f.aoRunning = () => { f.adianto = limiteTurno - restante; delete f.aoRunning; };
  const { turno } = await s.enviar();
  await drenar();
  if (caso === 'tardio' || caso === 'turno') f.reterRunning = true;
  if (caso === 'inacessivel' || caso === 'recuperar') f.inacessivel = true;
  await avancar(1000);
  if (caso === 'tardio') {
    assert.ok(f.responder);
    f.adianto += TETO - performance.now() + 1;
    f.estadoA = 'ready'; f.responder();
  }
  if (caso === 'recuperar') { f.inacessivel = false; f.estadoA = 'ready'; }
  if (caso === 'ausente') f.estadoA = 'stopped';
  await avancar(Math.min(restante, TETO) - 1000);
  const fim = await s.ler(), t = fim.projecoes.turnos[0];
  const motivo = { turno: 'prazo_turno', empate: 'prazo_turno', tardio: 'prazo_carga', inacessivel: 'motor_inacessivel',
    ausente: 'indisponivel', recuperar: 'pronto' }[caso];
  assert.equal(t.recibo_local?.desfecho, motivo);
  assert.deepEqual([t.turno, t.estado, f.posts.map(p => p.modelo)],
    [turno, caso === 'recuperar' ? 'completed' : 'error', caso === 'recuperar' ? [A] : []]);
  assert.equal(fim.eventos.filter(e => e.type === 'turn.end').length, 1);
  const n = f.consultas.length;
  f.estadoA = 'ready'; f.responder?.();
  await avancar(1000);
  assert.equal(f.consultas.length, n);
}

async function mudarGuarda(caso) {
  const f = criarFixture({ frio: true, ferramenta: false }), s = await iniciar(f);
  const { turno } = await s.enviar();
  await avancar(600);
  assert.deepEqual(f.posts, []);
  assert.equal((await s.ler()).projecoes.turnos[0].carga?.estado, 'starting');
  if (caso === 'fila') {
    const pasta = path.join(process.cwd(), 'work', 'bakeoff_fixture');
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(path.join(pasta, 'fila.log'), '');
  }
  if (caso === 'capacidade') f.semFerramentas = true;
  if (caso === 'fonte') {
    const fonte = { id: 'fonte-fixture', nome: 'Fonte de ensaio', local: false, ligada: true,
      tipo: 'local', protocolo: 'openai', modelos: ['fora'], base: 'https://fixture.invalid/v1' };
    fs.mkdirSync(s.dados, { recursive: true });
    fs.writeFileSync(path.join(s.dados, 'fontes.json'), JSON.stringify({ fontes: { [fonte.id]: fonte } }));
    const escolha = await s.api('fontes/conversa/escolher', { sessao: s.sessao, fonte: fonte.id, modelo: 'fora' });
    assert.equal(escolha.local, false);
  }
  if (caso === 'cancelar') f.reterProps = true;
  f.estadoA = 'ready';
  await avancar(1000);
  if (caso === 'cancelar') {
    assert.ok(f.liberarProps);
    await s.api('h/parar', { sessao: s.sessao });
    await drenar();
    assert.equal((await s.ler()).projecoes.status, 'idle');
    f.liberarProps();
  }
  await avancar(TETO + 1000);
  const fim = await s.ler(), t = fim.projecoes.turnos[0];
  assert.deepEqual(f.posts, []);
  assert.deepEqual(f.inesperadas, []);
  assert.deepEqual(fim.eventos.filter(e => e.type === 'turn.end').map(e => [e.turn, e.payload.reason]),
    [[turno, caso === 'cancelar' ? 'interrupted' : 'error']]);
  if (caso === 'capacidade') assert.equal(t.falha.tipo, 'modelo_inelegivel');
  if (caso === 'fila') assert.match(t.erro, /fila/);
  if (caso === 'fonte') assert.match(t.erro, /fonte|autoriza/);
}

async function fluxoAoVivo() {
  const f = criarFixture({ frio: true, ferramenta: false }), s = await iniciar(f);
  f.reterRunning = true;
  const { turno } = await s.enviar();
  await drenar();
  assert.ok(f.responder);
  await s.api('modelos/modo', { conversa: s.sessao, modo: B });
  f.reterRunning = false; f.responder();
  await avancar(600);
  assert.equal(await s.pin(), B, 'o GET inicial não pode sobrescrever a configuração mais recente');
  const ctl = new AbortController(), visto = [];
  const res = await s.fluxo(ctl.signal);
  const leitura = (async () => {
    let resto = '';
    try {
      for await (const parte of res.body.pipeThrough(new TextDecoderStream())) {
        const frames = (resto + parte).split('\n\n'); resto = frames.pop();
        for (const frame of frames) if (frame.startsWith('event: evento\n')) visto.push(JSON.parse(frame.slice(frame.indexOf('data: ') + 6)));
      }
    } catch (err) { if (!ctl.signal.aborted) throw err; }
  })();
  f.estadoA = 'ready';
  await avancar(1500);
  ctl.abort(); await leitura;
  assert.deepEqual(f.posts.map(p => p.modelo), [A]);
  assert.deepEqual(visto.filter(e => e.type === 'turn.end').map(e => [e.turn, e.payload.reason]), [[turno, 'completed']],
    'a janela conectada recebe o terminal do turno uma vez');
  assert.deepEqual(visto.filter(e => e.type === 'model.carga').map(e => e.payload.estado), ['starting', 'ready']);
  assert.equal(await s.pin(), B);
}

const casos = {
  ...Object.fromEntries(['turno', 'empate', 'tardio', 'inacessivel', 'ausente', 'recuperar'].map(caso =>
    ['M03/R5 · ' + caso, () => fronteira(caso)])),
  'R9 · retry isolado com A elegível': () => retry({ isolarRetry: true }),
  'R9 · contador congelado depois da falha de A': () => retry({ isolarRetry: true, perder: 'retry' }),
  'R7 · próximo passo e novo turno com pin alterado': () => retry({ transitorio: false }),
  'R7 · guarda entre ferramenta e segundo POST': () => retry({ perder: 'passo', transitorio: false }),
  'R8 · B primeiro desde starting, ferramenta e retry do mesmo turno': () => retry({}),
  'R9 · B primeiro desde starting, guarda nova no retry': () => retry({ perder: 'retry' }),
  'R5 · recibo com espera e projeção reaberta': () => recibo(true),
  'R5 · pronto imediato mede zero': () => recibo(false),
  'R5 · parar antes da observação deixa marcos ausentes': () => recibo(true, true),
  'M04/M05 · trocar pin durante GET e receber terminal no SSE': fluxoAoVivo,
  ...Object.fromEntries(['fila', 'capacidade', 'fonte', 'cancelar'].map(caso => ['M04/M05 · ' + caso, () => mudarGuarda(caso)])),
};

if (process.argv[2] === '--caso') {
  await casos[process.argv[3]]();
  process.exit(0);
} else {
  let proximaPorta = 55_000 + (process.pid % 200) * 50;
  for (const nome of Object.keys(casos)) test(nome, () => {
    const ponte = `http://127.0.0.1:${proximaPorta++}`;
    const motor = `http://127.0.0.1:${proximaPorta++}`;
    const casa = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'onda1-r9-')));
    try {
      const em = nome => path.join(casa, nome);
      fs.mkdirSync(em('Koema-area'));
      const modelos = Object.fromEntries([B, A].map(id => [id, { nome: id, estado: 'residente' }]));
      fs.writeFileSync(em('catalogo.json'), JSON.stringify({ modelos }));
      fs.writeFileSync(em('politica.json'), JSON.stringify({ default_model: B, models: modelos, evaluations: [] }));
      const r = spawnSync(process.execPath, ['--permission', '--allow-fs-read=' + servidorDaCopia,
        '--allow-fs-read=' + arquivo, '--allow-fs-read=' + casa, '--allow-fs-write=' + casa, arquivo, '--caso', nome], {
        cwd: casa, timeout: 12_000, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', // stderr na mensagem: a falha sob carga (suíte 1.1.117) não deixou rastro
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
      assert.equal(r.status, 0, (r.signal ? 'fixture interrompida por ' + r.signal : nome) + (r.stderr ? '\n' + r.stderr.slice(-1500) : ''));
    } finally {
      fs.rmSync(casa, { recursive: true, force: true });
    }
  });
}
