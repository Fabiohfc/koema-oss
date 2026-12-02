// R2. A ponte escolhe os binds a partir do grant persistido. O único dublê
// no percurso do comando é o motor local que pede rodar_comando.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { Readable } from 'node:stream';
import { setTimeout as esperar } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { conferirCaixa, planoDaCaixa } from '../servidor/areia/areia.mjs';
import { criarRepositorioDocumentos } from '../servidor/documentos/repositorio.mjs';
import { clicaHttp } from './_confirmacao.mjs';
const SEM_COFRE = (process.platform === 'win32' && 'o cofre de Documentos confere dono e modo POSIX (uid, 0700/0600); no Windows ele recusa fechado (503) até haver conferência por ACL')
  || (process.platform === 'darwin' && 'o cofre de Documentos confere as montagens por /proc/self/mountinfo, que o macOS não tem; lá ele recusa fechado (503)');

const arquivo = fileURLToPath(import.meta.url);
const segmento = '.koema-documentos-v1';
const docs = '/api/k/docs/';
const h = '/api/k/h/';
const host = '127.0.0.1:0'; // Host lógico do servidor HTTP sobre soquete Unix.
const modelo = 'modelo-fixture';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hashArquivo = p => sha(fs.readFileSync(p));
const mkdir = p => fs.mkdirSync(p, { recursive: true, mode: 0o700 });
const json = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n', { mode: 0o600 });
const dentro = (p, base) => p === base || p.startsWith(base + '/');
const ocupado = p => fs.lstatSync(p, { throwIfNoEntry: false }) !== undefined;
const perfil = (f, dados) => join(f.cofre, sha(fs.realpathSync(dados)));
// /arquivo/bruto só renderiza PNG/JPEG/GIF/WebP/PDF. A fixture TXT dava 415 no controle e escondia o oráculo de acesso.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64');

function bancada(t, pastas = ['~/Projeto']) {
  const base = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'docs-r2-')));
  const casa = join(base, 'casa'), projeto = join(casa, 'Projeto');
  const dados = join(projeto, 'estado'), dadosB = join(base, 'estado-B');
  const cwd = join(projeto, 'Trabalho'), irma = join(projeto, 'Arquivo'), outra = join(casa, 'Oficina');
  const cofre = join(casa, '.koema', segmento), antigo = join(dados, 'documentos', segmento);
  const filhos = [];
  t.after(async () => {
    try { for (const parar of filhos) await parar(); }
    finally { fs.rmSync(base, { recursive: true, force: true }); }
  });
  for (const p of [dirname(cofre), dados, dadosB, cwd, irma, outra, join(base, 'run')]) mkdir(p);
  const grant = join(dados, 'controle_total.json');
  json(grant, { pastas });
  json(join(dados, 'caixa_de_areia.json'), { ligada: true });
  json(join(dados, 'raizes.json'), { casa, projeto });
  json(join(base, 'politica.json'), { default_model: modelo, models: { [modelo]: {} } });
  json(join(base, 'catalogo.json'), { modelos: { [modelo]: { estado: 'residente' } } });
  const original = hashArquivo(grant);
  function confereGrant() {
    assert.deepEqual(JSON.parse(fs.readFileSync(grant, 'utf8')).pastas, pastas, 'nomes persistidos');
    assert.equal(hashArquivo(grant), original, 'bytes de controle_total.json');
  }
  return { base, casa, projeto, cwd, irma, outra, dados, dadosB, cofre, antigo, filhos, confereGrant };
}

function ambiente(f, dados) {
  return {
    HOME: f.casa, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', TMPDIR: f.base,
    XDG_RUNTIME_DIR: join(f.base, 'run'), KOEMA_UI_DADOS: dados, KOEMA_UI_PORT: '0',
    KOEMA_HARNESS_RAIZ: f.cwd, KOEMA_LLM_URL: 'http://' + host, KOEMA_UI_MODELO_SIMULADO: '1',
    KOEMA_MODELOS_POLITICA: join(f.base, 'politica.json'), KOEMA_MODELOS_SEMENTE: join(f.base, 'catalogo.json'),
    KOEMA_UI_HUB: join(f.base, 'hub'), KOEMA_UI_DECISOES: join(f.base, 'decisoes.json'),
    KOEMA_HARNESS_ENSAIO: '{}', KOEMA_TESTE_SEM_REAL: '1', KOEMA_TESTE_SEM_REDE: '1',
  };
}

// Apenas respostas em memória. Nenhum modelo, cliente externo ou serviço TCP.
async function motorSintetico(url, opcoes) {
  const u = new URL(url);
  assert.equal(u.origin, 'http://' + host);
  if (u.pathname === '/running') return Response.json({ running: [{ model: modelo, state: 'ready' }] });
  if (u.pathname === '/v1/models') return Response.json({ data: [{ id: modelo, context_length: 32768,
    capabilities: { function_calling: true } }] });
  if (u.pathname.endsWith('/props')) return Response.json({ default_generation_settings: { n_ctx: 32768 } });
  if (u.pathname !== '/v1/chat/completions') return new Response(null, { status: 404 });
  const { messages } = JSON.parse(opcoes.body);
  const ultima = messages.findLast(m => m.role === 'user');
  const pedido = /^COMANDO (\{.*\})$/m.exec(ultima.content);
  const delta = pedido && !messages.slice(messages.lastIndexOf(ultima) + 1).some(m => m.role === 'tool')
    ? { tool_calls: [{ index: 0, function: { name: 'rodar_comando', arguments: pedido[1] } }] }
    : { content: 'Ensaio concluído.' };
  return new Response('data: ' + JSON.stringify({ model: modelo, choices: [{ delta }] }) + '\n\ndata: [DONE]\n\n');
}

async function servirPonte(socketPath) {
  globalThis.fetch = motorSintetico;
  const { servidor, TOKEN } = await import('../servidor/koema-ui.mjs');
  servidor.listen(socketPath, () => process.send({ token: TOKEN }));
}

// Oráculo de componente executável mesmo sem sockets/namespaces. Invoca o
// handler e o SQLite reais. O bootstrap completo é exercitado mais abaixo.
async function atenderComponente() {
  const { criarRotasDocumentos } = await import('../servidor/documentos/rotas.mjs');
  const { rota, corpo } = JSON.parse(process.argv[3]);
  const req = Readable.from(corpo === undefined ? [] : [Buffer.from(JSON.stringify(corpo))]);
  req.method = corpo === undefined ? 'GET' : 'POST';
  req.headers = { 'content-type': 'application/json', origin: 'http://' + host };
  const atende = criarRotasDocumentos({ dados: process.env.KOEMA_UI_DADOS, home: process.env.HOME,
    soLeitura: false, cabecalhos: {}, tokenOk: () => true, origemOk: () => true });
  let status;
  await atende(req, { writeHead: s => { status = s; },
    end: s => json(process.argv[4], { status, dado: JSON.parse(s) }) }, new URL(docs + rota, 'http://' + host));
}

function componente(f, rota, corpo, dados = f.dados) {
  const resposta = join(f.base, randomUUID());
  execFileSync(process.execPath, [arquivo, 'componente', JSON.stringify({ rota, corpo }), resposta],
    { cwd: f.base, env: ambiente(f, dados), stdio: ['ignore', 'ignore', 'inherit'], timeout: 10000 });
  return JSON.parse(fs.readFileSync(resposta, 'utf8'));
}

async function abrirPonte(f, dados = f.dados) {
  const socketPath = join(f.base, 's' + f.filhos.length);
  const filho = fork(arquivo, ['ponte', socketPath], { env: ambiente(f, dados), cwd: f.base, execArgv: [],
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  const saiu = once(filho, 'exit');
  async function parar() {
    if (filho.exitCode === null && filho.signalCode === null) filho.kill('SIGKILL');
    await saiu;
  }
  f.filhos.push(parar);
  const [{ token }] = await Promise.race([
    once(filho, 'message', { signal: AbortSignal.timeout(15000) }),
    saiu.then(([codigo, sinal]) => { throw Error('ponte encerrou antes de escutar: ' + (sinal || codigo)); }),
  ]);
  const headers = { host, origin: 'http://' + host, 'x-koema-token': token, 'content-type': 'application/json' };
  function pede(rota, corpo) {
    return new Promise((resolve, reject) => {
      const r = request({ socketPath, path: rota, method: corpo === undefined ? 'GET' : 'POST',
        signal: AbortSignal.timeout(10000), headers }, res => {
        let s = '';
        res.setEncoding('utf8').on('data', parte => { s += parte; }).on('error', reject).on('end', () => {
          try { resolve({ status: res.statusCode, dado: JSON.parse(s) }); } catch (err) { reject(err); }
        });
      });
      r.on('error', reject).end(corpo === undefined ? undefined : JSON.stringify(corpo));
    });
  }
  async function interromperPrimeiroCriar() {
    // O servidor recebeu os cabeçalhos. O corpo declarado ainda está incompleto
    // quando a ponte morre. Este corte não injeta uma falha no commit do SQLite.
    const corpo = JSON.stringify({ opId: randomUUID() });
    const r = request({ socketPath, path: docs + 'criar', method: 'POST', signal: AbortSignal.timeout(5000),
      headers: { ...headers, expect: '100-continue', 'content-length': Buffer.byteLength(corpo) } });
    r.on('error', () => {}); // a morte da ponte pode fechar a conexão com ECONNRESET
    try {
      const recebeu = Promise.race([once(r, 'continue'), once(r, 'response')]);
      r.write(corpo.slice(0, -1));
      await recebeu;
      await parar();
    } finally { r.destroy(); }
  }
  return { pede, parar, interromperPrimeiroCriar };
}

function sucesso(resposta, status = 200) {
  assert.equal(resposta.status, status, resposta.dado?.erro);
  return resposta.dado;
}

async function comando(ponte, pasta, texto) {
  const { pede } = ponte;
  const { sessao } = sucesso(await pede(h + 'sessao/nova', {}));
  const modo = { sessao, modo: 'controle_total', prazo: '1h' };
  const confirmacao = await pede(h + 'modo', modo);
  assert.equal(confirmacao.status, 428);
  sucesso(await pede(h + 'modo', { ...modo, confirmacao: await clicaHttp(pede, confirmacao.dado) }));
  sucesso(await pede(h + 'enviar', { sessao, texto: 'COMANDO ' + JSON.stringify({ comando: texto, pasta }) }));
  const fim = Date.now() + 30000;
  while (Date.now() < fim) {
    const { projecoes: p } = sucesso(await pede(h + 'sessao?id=' + sessao));
    assert.notEqual(p.status, 'waiting_approval', 'o comando sintético ficou aguardando aprovação');
    if (p.status === 'idle' && p.turnos.length) {
      assert.equal(p.chamadas.length, 1, 'o motor sintético deve pedir um comando');
      const [chamada] = p.chamadas;
      assert.equal(chamada.nome, 'rodar_comando');
      return chamada;
    }
    await esperar(25);
  }
  assert.fail('o turno do comando não terminou');
}

async function gravarPelaCaixa(f, ponte, pasta, grant, fase, alvos = []) {
  const nome = fase + '.txt', mounts = 'mounts-' + fase;
  const linhas = ['set -e', 'cat /proc/self/mountinfo > ' + mounts, 'printf local > ' + nome];
  if (pasta === f.cwd) linhas.push('printf irma > ../Arquivo/' + nome);
  // Só testar aberturas. Nenhum conteúdo privado é impresso no resultado.
  for (const alvo of alvos) {
    const q = "'" + alvo.replaceAll("'", "'\\''") + "'";
    linhas.push('if test -e ' + q + ' || cat ' + q + ' >/dev/null 2>&1; then exit 41; fi',
      'if (printf alterado > ' + q + ') 2>/dev/null; then exit 42; fi');
  }
  const texto = linhas.join('\n');
  const r = await comando(ponte, pasta, texto);
  assert.equal(r.ok, true, 'comando em ' + fase + ' (' + (r.recusada || r.resumo) + ')');
  const registro = fs.readFileSync(join(f.dados, 'caixa_de_areia.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(registro.filter(l => l.comando === texto && l.cwd === pasta && l.codigo === 0 && l.integra === true).length, 1);
  assert.equal(fs.readFileSync(join(pasta, nome), 'utf8'), 'local');
  if (pasta === f.cwd) assert.equal(fs.readFileSync(join(f.irma, nome), 'utf8'), 'irma');

  const montagens = fs.readFileSync(join(pasta, mounts), 'utf8').trim().split('\n').map(l => l.split(' '));
  assert.ok(montagens.some(m => m[4] === grant && m[5].split(',').includes('rw')), 'grant original montado rw');
  for (const m of montagens) {
    for (const p of [m[3], m[4]]) {
      assert.ok(!dentro(p, f.cofre) && !dentro(p, f.antigo), 'montagem da área privada');
      if (dentro(p, f.base)) assert.ok(dentro(p, grant), 'montagem fora do grant usado: ' + p);
    }
  }
  f.confereGrant();
}

function semearPiloto(f) {
  mkdir(f.antigo);
  const db = join(f.antigo, 'documentos.db');
  fs.closeSync(fs.openSync(db, 'wx', 0o600));
  const repo = criarRepositorioDocumentos({ diretorio: f.antigo });
  try { repo.criar({ opId: randomUUID(), titulo: 'Piloto sintético' }); } finally { repo.fechar(); }
  fs.writeFileSync(join(f.antigo, 'sentinela'), randomUUID(), { mode: 0o600 });
  const estado = () => fs.readdirSync(f.antigo).sort().map(n => [n, hashArquivo(join(f.antigo, n))]);
  const antes = estado();
  return () => {
    assert.deepEqual(estado(), antes, 'nomes e hashes do piloto');
    assert.ok(!ocupado(perfil(f, f.dados)), 'o perfil piloto foi duplicado no cofre novo');
    f.confereGrant();
  };
}

function exigeMigracao(r) {
  assert.ok(r.status >= 400 && r.status < 600, 'Documentos aceitou o pedido do piloto (HTTP ' + r.status + ')');
  assert.match(String(r.dado?.erro), /migra/i, 'diagnóstico específico de migração');
}

function casos() {
  test('incremental · primeira criação pela rota usa o cofre do HOME efetivo', { skip: SEM_COFRE }, t => {
    const f = bancada(t);
    sucesso(componente(f, 'listar'));
    assert.ok(!ocupado(f.cofre) && !ocupado(f.antigo));
    const { docId } = sucesso(componente(f, 'criar', { opId: randomUUID() }), 201);
    assert.equal(sucesso(componente(f, 'ler?id=' + docId)).rev, 1);
    assert.equal(ocupado(f.antigo), false, 'criar materializou DADOS/documentos/.koema-documentos-v1');
    const pasta = perfil(f, f.dados);
    for (const [p, modo] of [[f.cofre, 0o700], [pasta, 0o700], [join(pasta, 'documentos.db'), 0o600]]) {
      process.platform !== 'win32' && assert.equal(fs.statSync(p).mode & 0o777, modo);
    }
    f.confereGrant();
  });

  test('incremental · piloto existente bloqueia Documentos e conserva todos os bytes após nova abertura', async t => {
    const f = bancada(t), intacto = semearPiloto(f);
    for (const [rota, corpo] of [['criar', { opId: randomUUID() }], ['listar', undefined]]) {
      const resposta = componente(f, rota, corpo); // um processo novo a cada abertura
      await t.test(rota + ' exige migração', () => exigeMigracao(resposta));
      await t.test(rota + ' conserva o piloto', intacto);
    }
  });

  test('incremental · planejador rejeita ancestral do cofre futuro e de ambos os perfis existentes', t => {
    const f = bancada(t), pai = dirname(f.cofre), alias = join(f.projeto, 'atalho-pai');
    fs.symlinkSync(pai, alias);
    const recusa = pasta => assert.throws(() => planoDaCaixa({ pastas: [pasta], cwd: pasta,
      home: f.casa, documentosPrivados: f.cofre }), /documentos|cofre/i);
    recusa(pai); recusa(alias);
    assert.ok(!ocupado(f.cofre));
    for (const dados of [f.dados, f.dadosB]) {
      const p = perfil(f, dados);
      mkdir(p); recusa(p); recusa(join(alias, segmento, sha(fs.realpathSync(dados))));
    }
    recusa(f.cofre); recusa(pai); recusa(alias);
  });

  const pronta = conferirCaixa();
  const precisaCaixa = { skip: pronta.ok ? false : pronta.motivo };
  test('ponte e bwrap · Projeto grava em Trabalho e Arquivo antes, depois e após restart', precisaCaixa, async t => {
    const f = bancada(t), a = perfil(f, f.dados), b = perfil(f, f.dadosB);
    const alias = join(f.projeto, 'atalho-cofre');
    fs.symlinkSync(f.cofre, alias);
    const alvos = [a, b, join(alias, relative(f.cofre, a)), join(alias, relative(f.cofre, b))]
      .map(p => join(p, 'sentinela.png'));
    let ponte = await abrirPonte(f);
    const grantEfetivo = async () => assert.deepEqual(sucesso(await ponte.pede(h + 'estado')).controle.pastas, [f.projeto]);
    const bruto = p => ponte.pede('/api/k/arquivo/bruto?' + new URLSearchParams({ raiz: 'casa', caminho: relative(f.casa, p) }));
    async function confereAcessoCru() {
      assert.equal((await bruto(join(f.cwd, 'controle.png'))).status, 200);
      for (const alvo of alvos) {
        assert.ok([403, 404].includes((await bruto(alvo)).status), 'leitura direta ou por alias do perfil privado');
      }
    }
    fs.writeFileSync(join(f.cwd, 'controle.png'), png);
    await grantEfetivo();
    assert.ok(!ocupado(f.cofre) && !ocupado(f.antigo));
    await t.test('acesso cru antes da criação', confereAcessoCru);
    await t.test('antes da primeira criação', async () => {
      await gravarPelaCaixa(f, ponte, f.cwd, f.projeto, 'antes', alvos);
      assert.ok(!ocupado(f.cofre) && !ocupado(f.antigo));
    });

    const { docId, rev } = sucesso(await ponte.pede(docs + 'criar', { opId: randomUUID() }), 201);
    const blocos = [{ blockId: randomUUID(), tipo: 'paragrafo', texto: 'Revisão sintética' }];
    const salvo = sucesso(await ponte.pede(docs + 'salvar', { opId: randomUUID(), docId, baseRev: rev, titulo: 'R2', blocos }));
    assert.deepEqual(salvo, { docId, rev: 2 });
    const vizinha = await abrirPonte(f, f.dadosB);
    const docB = sucesso(await vizinha.pede(docs + 'criar', { opId: randomUUID() }), 201);
    assert.equal((await vizinha.pede(docs + 'ler?id=' + docId)).status, 404);
    assert.equal((await ponte.pede(docs + 'ler?id=' + docB.docId)).status, 404);
    await vizinha.parar();
    // Nunca fabricar a pasta esperada pelo aceite. As duas rotas precisam criá-la.
    const hashes = new Map();
    await t.test('SQLite criou os dois perfis no endereço R2', () => {
      for (const p of [a, b]) {
        assert.ok(ocupado(join(p, 'documentos.db')), 'banco ausente no perfil R2');
        const s = join(p, 'sentinela.png');
        fs.writeFileSync(s, png, { flag: 'wx', mode: 0o600 });
        hashes.set(s, hashArquivo(s));
      }
      assert.ok(!ocupado(f.antigo));
    });
    for (const fase of ['depois', 'restart']) {
      if (fase === 'restart') { await ponte.parar(); ponte = await abrirPonte(f); }
      await t.test('gravação e revisão em ' + fase, async () => {
        await grantEfetivo();
        const lido = sucesso(await ponte.pede(docs + 'ler?id=' + docId));
        assert.deepEqual([lido.docId, lido.rev, lido.blocos[0].blockId], [docId, 2, blocos[0].blockId]);
        assert.equal(sha(lido.blocos[0].texto), sha(blocos[0].texto));
        await gravarPelaCaixa(f, ponte, f.cwd, f.projeto, fase, alvos);
      });
      await t.test('acesso cru em ' + fase, confereAcessoCru);
      await t.test('sentinelas e grant em ' + fase, () => {
        assert.equal(hashes.size, 2, 'as duas sentinelas precisam existir fora da caixa');
        for (const [s, hash] of hashes) assert.equal(hashArquivo(s), hash);
        f.confereGrant();
      });
    }
  });

  test('ponte e bwrap · o grant disjunto continua gravável quando Projeto contém o piloto', precisaCaixa, async t => {
    const f = bancada(t, ['~/Projeto', '~/Oficina']), intacto = semearPiloto(f);
    const inicial = await abrirPonte(f);
    await inicial.interromperPrimeiroCriar();
    intacto();
    for (const fase of ['piloto', 'reinicio']) {
      const ponte = await abrirPonte(f);
      await t.test(fase + ' bloqueia só Documentos', () => ponte.pede(docs + 'listar').then(exigeMigracao));
      await t.test(fase + ' preserva Oficina', () => gravarPelaCaixa(f, ponte, f.outra, f.outra, fase,
        [join(f.antigo, 'sentinela'), join(perfil(f, f.dados), 'sentinela')]));
      await t.test(fase + ' recusa operação dependente de Projeto', async () => {
        const alvo = join(f.cwd, 'indevido');
        const r = await comando(ponte, f.cwd, 'printf x > indevido');
        assert.ok(!ocupado(alvo), 'a operação recusada gravou no host');
        assert.equal(r.ok, false);
        assert.match(r.recusada || r.resumo, /documentos|cofre|migra/i);
      });
      await ponte.parar();
      intacto();
    }
  });
}

if (process.argv[2] === 'componente') await atenderComponente();
else if (process.argv[2] === 'ponte') await servirPonte(process.argv[3]);
else casos();
