// OD190 · `od` sem subcomando. Portados: apps/daemon/tests/daemon-startup.test.ts (9), browser-open.test.ts (3),
// sidecar-server.test.ts (1, closeHttpServer → fecharServidor). Demais: derivados de daemon-startup.ts e browser-open.ts por ramo.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { executarCLI } from '../servidor/estudio/cli/index.mjs';
import {
  analisarInicioPadrao, fecharServidor, iniciarCLIpadrao, iniciarRuntimeEstudio, normalizarHost,
} from '../servidor/estudio/cli/inicio_padrao.mjs';
import { abrirNavegador, criarInvocacaoNavegador } from '../servidor/estudio/cli/abrir_navegador.mjs';
import { exigirTokenHost } from '../servidor/seguranca/host_auth.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function filhoFalso() {
  const filho = new EventEmitter();
  filho.stdout = new PassThrough();
  filho.stderr = new PassThrough();
  filho.exitCode = null;
  filho.signalCode = null;
  filho.sinais = [];
  filho.kill = sinal => {
    filho.sinais.push(sinal);
    setImmediate(() => {
      filho.signalCode = sinal;
      filho.emit('exit', null, sinal);
    });
    return true;
  };
  return filho;
}

function processoFalso() {
  const p = new EventEmitter();
  p.saidas = [];
  p.exit = codigo => p.saidas.push(codigo);
  return p;
}

const mudo = { write: () => true };

describe('OD190 · daemon startup CLI parsing (daemon-startup.test.ts)', () => {
  for (const env of [
    { OD_DAEMON_URL: 'http://127.0.0.1:7456', OPEN_DESIGN_RUN_ID: 'active-run' },
    { OD_DAEMON_URL: 'http://127.0.0.1:7456', OD_TOOL_TOKEN: 'test-run-token' },
  ]) {
    test(`shows help for a bare command inside an active agent environment (${Object.keys(env)[1]})`, () => {
      assert.deepEqual(analisarInicioPadrao([], env), { ok: false, tipo: 'ajuda' });
    });
  }

  test('preserves an explicit startup and ordinary shell defaults', () => {
    const env = { OD_DAEMON_URL: 'http://127.0.0.1:7456', OPEN_DESIGN_RUN_ID: 'active-run' };
    assert.deepEqual(analisarInicioPadrao(['--port', '8123', '--no-open'], env), {
      ok: true, config: { host: '127.0.0.1', abrir: false, port: 8123 },
    });
    assert.equal(analisarInicioPadrao([], { OD_DAEMON_URL: env.OD_DAEMON_URL }).ok, true);
  });

  test('parses the documented daemon startup flags', () => {
    assert.deepEqual(analisarInicioPadrao(['--host', '0.0.0.0', '--port', '8123', '--no-open'], {}), {
      ok: true, config: { host: '0.0.0.0', abrir: false, port: 8123 },
    });
  });

  test('uses environment defaults when startup flags are omitted', () => {
    assert.deepEqual(analisarInicioPadrao([], { OD_BIND_HOST: '127.0.0.2', OD_PORT: '7345' }), {
      ok: true, config: { host: '127.0.0.2', abrir: true, port: 7345 },
    });
  });

  test('falls back to loopback when bind host input is blank', () => {
    const esperado = { ok: true, config: { host: '127.0.0.1', abrir: true, port: 7456 } };
    assert.deepEqual(analisarInicioPadrao([], { OD_BIND_HOST: '   ' }), esperado);
    assert.deepEqual(analisarInicioPadrao(['--host', '   '], {}), esperado);
  });

  test('rejects browser snapshot instead of treating it as daemon startup', () => {
    assert.deepEqual(analisarInicioPadrao(['browser', 'snapshot', '--url', 'https://example.test/'], {}), {
      ok: false, tipo: 'erro', mensagem: 'unknown command: od browser',
    });
  });

  test('rejects unknown daemon startup options', () => {
    assert.deepEqual(analisarInicioPadrao(['--url', 'https://example.test/'], {}), {
      ok: false, tipo: 'erro', mensagem: 'unknown option: --url',
    });
  });

  test('rejects flag-shaped values for required daemon startup options', () => {
    assert.deepEqual(analisarInicioPadrao(['--host', '--no-open'], {}), {
      ok: false, tipo: 'erro', mensagem: '--host requires an address',
    });
    assert.deepEqual(analisarInicioPadrao(['--port', '--no-open'], {}), {
      ok: false, tipo: 'erro', mensagem: '--port requires a port',
    });
  });
});

describe('OD190 · parsing, ramos derivados de daemon-startup.ts:33-86', () => {
  test('normalizarHost: vazio, nulo e espaços caem no loopback', () => {
    assert.equal(normalizarHost(undefined), '127.0.0.1');
    assert.equal(normalizarHost(null), '127.0.0.1');
    assert.equal(normalizarHost('  localhost '), 'localhost');
  });

  test('OD_PORT inválido cai em 7456; -p é sinônimo de --port; argumento nulo é ignorado', () => {
    assert.equal(analisarInicioPadrao([], { OD_PORT: 'x' }).config.port, 7456);
    assert.equal(analisarInicioPadrao(['-p', '8124'], {}).config.port, 8124);
    assert.equal(analisarInicioPadrao([undefined, '--no-open'], {}).config.abrir, false);
  });

  test('valor ausente e portas inválidas', () => {
    assert.equal(analisarInicioPadrao(['-p'], {}).mensagem, '-p requires a port');
    assert.equal(analisarInicioPadrao(['--host'], {}).mensagem, '--host requires an address');
    for (const port of ['0', '65536', '12.5', 'x']) {
      assert.equal(analisarInicioPadrao(['--port', port], {}).mensagem, `invalid port: ${port}`);
    }
  });

  test('-h e --help viram ajuda', () => {
    assert.deepEqual(analisarInicioPadrao(['-h'], {}), { ok: false, tipo: 'ajuda' });
    assert.deepEqual(analisarInicioPadrao(['--no-open', '--help'], {}), { ok: false, tipo: 'ajuda' });
  });
});

describe('OD190 · browser open helper (browser-open.test.ts)', () => {
  test('opens URLs on Windows through cmd.exe instead of spawning the shell builtin directly', () => {
    const invocacao = criarInvocacaoNavegador('win32', 'http://127.0.0.1:7456/', {});
    assert.match(invocacao.command, /cmd(?:\.exe)?$/i);
    assert.deepEqual(invocacao.args.slice(0, 3), ['/d', '/s', '/c']);
    assert.ok(invocacao.args[3].includes('start "" "http://127.0.0.1:7456/"'));
    assert.equal(invocacao.options.windowsVerbatimArguments, true);
  });

  test('escapes cmd.exe metacharacters before opening Windows URLs', () => {
    const invocacao = criarInvocacaoNavegador('win32', 'https://example.test/a b?q=%USERPROFILE%&name="A"', {});
    assert.match(invocacao.args[3], /^"start "" /);
    assert.ok(invocacao.args[3].includes('"^%"USERPROFILE"^%"'));
    assert.ok(invocacao.args[3].includes('name=""A""'));
  });

  test('handles opener spawn errors without crashing the daemon', () => {
    const filho = new EventEmitter();
    let desligado = 0;
    filho.unref = () => { desligado++; };
    const avisos = [];
    abrirNavegador('http://127.0.0.1:7456/', { platform: 'linux', spawn: () => filho, warn: m => avisos.push(m) });
    assert.doesNotThrow(() => filho.emit('error', new Error('spawn xdg-open ENOENT')));
    assert.equal(desligado, 1);
    assert.match(avisos[0], /failed to open browser/);
  });
});

describe('OD190 · abrir navegador, ramos derivados de browser-open.ts:19-78', () => {
  test('darwin usa open, linux usa xdg-open, ComSpec manda no Windows', () => {
    assert.equal(criarInvocacaoNavegador('darwin', 'http://x/').command, 'open');
    const linux = criarInvocacaoNavegador('linux', 'http://x/');
    assert.deepEqual([linux.command, linux.args, linux.options], ['xdg-open', ['http://x/'], { detached: true, stdio: 'ignore' }]);
    assert.equal(criarInvocacaoNavegador('win32', 'http://x/', { ComSpec: 'C:\\cmd.exe' }).command, 'C:\\cmd.exe');
    assert.equal(criarInvocacaoNavegador('win32', 'http://x/', { COMSPEC: 'D:\\cmd.exe' }).command, 'D:\\cmd.exe');
  });

  test('spawn que lança vira aviso e null', () => {
    const avisos = [];
    const r = abrirNavegador('http://x/', { platform: 'linux', spawn: () => { throw new Error('EACCES'); }, warn: m => avisos.push(m) });
    assert.equal(r, null);
    assert.match(avisos[0], /failed to open browser: EACCES/);
  });
});

describe('OD190 · fecharServidor (sidecar-server.test.ts + daemon-startup.ts:88-122)', () => {
  test('force-closes when the graceful close timeout expires', async () => {
    const teimoso = spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});setInterval(()=>{},1e3);console.log('ok')"]);
    await new Promise(resolve => teimoso.stdout.once('data', resolve));
    const inicio = Date.now();
    await fecharServidor(teimoso, { closeTimeoutMs: 50 });
    assert.ok(Date.now() - inicio < 1_000);
    assert.equal(teimoso.signalCode, 'SIGKILL');
  });

  test('processo já encerrado retorna sem sinal; vivo recebe SIGTERM', async () => {
    const morto = filhoFalso();
    morto.exitCode = 0;
    await fecharServidor(morto);
    assert.deepEqual(morto.sinais, []);
    const vivo = filhoFalso();
    await fecharServidor(vivo);
    assert.deepEqual(vivo.sinais, ['SIGTERM']);
  });
});

describe('OD190 · iniciarRuntimeEstudio (daemon-startup.ts:124-155)', () => {
  test('host fora do loopback exige token antes de subir a ponte', async () => {
    let subiu = false;
    await assert.rejects(
      iniciarRuntimeEstudio({ host: '0.0.0.0', port: 8132, env: {}, spawn: () => { subiu = true; } }),
      /KOEMA_UI_TOKEN to be set/,
    );
    assert.equal(subiu, false);
  });

  test('host fora do loopback aceita token configurado', () => {
    assert.doesNotThrow(() => exigirTokenHost('0.0.0.0', { KOEMA_UI_TOKEN: 'token-sintetico' }));
  });

  test('token remoto com Unicode é recusado antes de iniciar a ponte', async () => {
    let subiu = false;
    await assert.rejects(
      iniciarRuntimeEstudio({ host: '0.0.0.0', port: 8132, env: { KOEMA_UI_TOKEN: 'tökén-1' }, spawn: () => { subiu = true; } }),
      /printable ASCII/,
    );
    assert.equal(subiu, false);
  });

  test('host fora do loopback aceita a exceção explícita de proxy confiável', () => {
    assert.doesNotThrow(() => exigirTokenHost('0.0.0.0', { KOEMA_UI_DISABLE_API_AUTH: '1' }));
  });

  test('nomes e endereços loopback equivalentes ao OD não exigem token', () => {
    for (const host of ['localhost', '127.0.0.2', '::1', '0:0:0:0:0:0:0:1']) {
      assert.doesNotThrow(() => exigirTokenHost(host, {}), host);
    }
  });

  test('sobe a ponte na porta pedida, registra a escuta e abre o navegador só quando pedido', async () => {
    for (const abrir of [true, false]) {
      const filho = filhoFalso();
      let chamada;
      const abertos = [];
      let saida = '';
      const pronto = iniciarRuntimeEstudio({
        port: 8130, abrir, logEscuta: true, env: { A: '1' }, ponte: '/ponte.mjs',
        spawn: (cmd, args, opcoes) => { chamada = { cmd, args, opcoes }; return filho; },
        abrirUrl: url => abertos.push(url), stdout: { write: v => { saida += v; } }, stderr: mudo,
      });
      filho.stdout.write('confirmação\nKoema em http://127.0.0.1:8130 · build x\n');
      const runtime = await pronto;
      assert.equal(runtime.url, 'http://127.0.0.1:8130');
      assert.deepEqual(chamada.args, ['/ponte.mjs']);
      assert.equal(chamada.opcoes.env.KOEMA_UI_PORT, '8130');
      assert.equal(chamada.opcoes.env.A, '1');
      assert.match(saida, /Estúdio em http:\/\/127\.0\.0\.1:8130/);
      assert.deepEqual(abertos, abrir ? ['http://127.0.0.1:8130'] : []);
      await runtime.stop();
      assert.deepEqual(filho.sinais, ['SIGTERM']);
    }
  });

  test('sem logEscuta não imprime a linha do Estúdio', async () => {
    const filho = filhoFalso();
    let saida = '';
    const pronto = iniciarRuntimeEstudio({ port: 8131, spawn: () => filho, stdout: { write: v => { saida += v; } }, stderr: mudo });
    filho.stdout.write('Koema em http://127.0.0.1:8131\n');
    await pronto;
    assert.doesNotMatch(saida, /Estúdio em/);
  });

  test('passa o host escolhido à ponte para bind no endereço do OD', async () => {
    const filho = filhoFalso();
    let chamada;
    const pronto = iniciarRuntimeEstudio({
      host: '0.0.0.0', port: 8132, env: { KOEMA_UI_TOKEN: 'token-sintetico' },
      ponte: '/ponte.mjs', stdout: mudo, stderr: mudo,
      spawn: (cmd, args, opcoes) => { chamada = { cmd, args, opcoes }; return filho; },
    });
    filho.stdout.write('Koema em http://0.0.0.0:8132\n');
    const runtime = await pronto;
    assert.equal(chamada.opcoes.env.KOEMA_UI_HOST, '0.0.0.0');
    await runtime.stop();
  });

  test('ponte que sai antes de escutar e erro de spawn rejeitam', async () => {
    const saiu = filhoFalso();
    const p1 = iniciarRuntimeEstudio({ port: 8133, spawn: () => saiu, stdout: mudo, stderr: mudo });
    saiu.emit('exit', 1, null);
    await assert.rejects(p1, /saiu antes de escutar \(1\)/);
    const falhou = filhoFalso();
    const p2 = iniciarRuntimeEstudio({ port: 8134, spawn: () => falhou, stdout: mudo, stderr: mudo });
    falhou.emit('error', new Error('ENOENT'));
    await assert.rejects(p2, /ENOENT/);
  });
});

describe('OD190 · iniciarCLIpadrao (daemon-startup.ts:157-186)', () => {
  test('ajuda imprime e retorna 0 sem subir servidor', async () => {
    let ajuda = 0;
    const code = await iniciarCLIpadrao(['--help'], { servidor: () => assert.fail('não sobe'), printHelp: () => { ajuda++; }, env: {} });
    assert.equal(code, 0);
    assert.equal(ajuda, 1);
  });

  test('erro escreve a mensagem, imprime ajuda e retorna 2', async () => {
    let erro = '';
    let ajuda = 0;
    const code = await iniciarCLIpadrao(['--mystery'], {
      servidor: () => assert.fail('não sobe'), env: {}, printHelp: () => { ajuda++; }, stderr: { write: v => { erro += v; } },
    });
    assert.equal(code, 2);
    assert.equal(erro, 'unknown option: --mystery\n');
    assert.equal(ajuda, 1);
  });

  test('porta 3030 é recusada', async () => {
    await assert.rejects(iniciarCLIpadrao([], { portaTeste: 3030, env: {}, servidor: async () => ({}) }), /3030 é reservada/);
  });

  test('delega host/porta/abrir com logEscuta e trata SIGTERM e o segundo sinal como o OD', async () => {
    let visto;
    let paradas = 0;
    const processo = processoFalso();
    const runtime = { url: 'http://127.0.0.1:8135', stop: async () => { paradas++; } };
    const r = await iniciarCLIpadrao(['--no-open'], {
      env: { OD_PORT: '8135' }, processo, servidor: async opcoes => { visto = opcoes; return runtime; },
    });
    assert.equal(r, runtime);
    assert.deepEqual(visto, { host: '127.0.0.1', port: 8135, abrir: false, logEscuta: true });
    processo.emit('SIGTERM');
    await new Promise(setImmediate);
    assert.equal(paradas, 1);
    assert.deepEqual(processo.saidas, [0]);
    processo.emit('SIGINT');
    assert.equal(paradas, 1);
    assert.deepEqual(processo.saidas, [0, 0]);
  });

  test('queda da ponte encerra a CLI com o mesmo código; depois do sinal, não', async () => {
    const filho = filhoFalso();
    const processo = processoFalso();
    await iniciarCLIpadrao([], { env: {}, portaTeste: 8136, processo, servidor: async () => ({ filho, stop: async () => {} }) });
    filho.emit('exit', 7, null);
    assert.deepEqual(processo.saidas, [7]);
    const filho2 = filhoFalso();
    const processo2 = processoFalso();
    await iniciarCLIpadrao([], { env: {}, portaTeste: 8137, processo: processo2, servidor: async () => ({ filho: filho2, stop: async () => {} }) });
    processo2.emit('SIGTERM');
    filho2.emit('exit', null, 'SIGTERM');
    await new Promise(setImmediate);
    assert.deepEqual(processo2.saidas, [0]);
  });

  test('executarCLI: vazio, alias od e só opções caem na inicialização padrão', async () => {
    for (const argv of [[], ['od'], ['--port', '8138', '--no-open']]) {
      let visto;
      await executarCLI(argv, {
        portaTeste: 8138, processo: processoFalso(), stdout: mudo,
        servidor: async opcoes => { visto = opcoes; return { url: 'http://127.0.0.1:8138' }; },
      });
      assert.equal(visto.port, 8138);
    }
    let saida = '';
    assert.equal(await executarCLI(['-h'], { stdout: { write: v => { saida += v; } } }), 0);
    assert.match(saida, /koema-estudio/);
  });
});

async function portaLivre() {
  const s = net.createServer();
  await new Promise(resolve => s.listen(0, '127.0.0.1', resolve));
  const { port } = s.address();
  await new Promise(resolve => s.close(resolve));
  return port;
}

describe('OD190 · ponta a ponta: koema-estudio sem subcomando', () => {
  test('sobe o Estúdio em porta de ensaio, responde a lista de projetos e sai limpo no SIGTERM', { timeout: 60_000, skip: process.platform === 'win32' && 'abridor falso é script #!/bin/sh e o teste usa SIGTERM' }, async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'od190-'));
    const dist = path.join(tmp, 'dist');
    fs.mkdirSync(dist);
    fs.mkdirSync(path.join(tmp, 'home'));
    fs.writeFileSync(path.join(dist, 'index.html'), '<html>tok=__KOEMA_TOKEN__</html>');
    const porta = await portaLivre();
    assert.notEqual(porta, 3030);
    const abridor = path.join(tmp, 'bin');
    fs.mkdirSync(abridor);
    const urlAberta = path.join(tmp, 'url-aberta.txt');
    for (const nome of ['xdg-open', 'open']) { // abrir_navegador.mjs: `open` no macOS, `xdg-open` no Linux
      fs.writeFileSync(path.join(abridor, nome), '#!/bin/sh\nprintf "%s" "$1" > "$KOEMA_TESTE_URL_ABERTA"\n');
      fs.chmodSync(path.join(abridor, nome), 0o755);
    }
    const env = {
      ...process.env, HOME: path.join(tmp, 'home'), KOEMA_UI_DADOS: path.join(tmp, 'dados'),
      KOEMA_UI_DIST: dist, KOEMA_TESTE_URL_ABERTA: urlAberta, PATH: `${abridor}:${process.env.PATH}`,
      OD_PORT: String(porta),
    };
    env.KOEMA_UI_SEM_GPU = '1';
    for (const v of ['OD_DAEMON_URL', 'OPEN_DESIGN_RUN_ID', 'OD_TOOL_TOKEN', 'OD_BIND_HOST']) delete env[v];
    let cli;
    let saida = '', erro = '';
    try {
      cli = spawn(process.execPath, [path.join(RAIZ, 'scripts', 'koema-estudio.mjs')], { env });
      cli.stderr.on('data', d => { erro += d; });
      await new Promise((resolve, reject) => {
        cli.stdout.on('data', d => { saida += d; if (saida.includes('Estúdio em')) resolve(); });
        cli.once('exit', c => reject(new Error(`CLI saiu ${c}: ${saida} ${erro}`)));
      });
      assert.match(saida, new RegExp(`Estúdio em http://127\\.0\\.0\\.1:${porta}`));
      await new Promise((resolve, reject) => {
        const inicio = Date.now();
        const verificar = () => {
          if (fs.existsSync(urlAberta)) return resolve();
          if (Date.now() - inicio > 5_000) return reject(new Error('abridor do navegador não recebeu a URL'));
          setTimeout(verificar, 20);
        };
        verificar();
      });
      assert.equal(fs.readFileSync(urlAberta, 'utf8'), `http://127.0.0.1:${porta}`);
      const html = await (await fetch(`http://127.0.0.1:${porta}/`)).text();
      const token = /tok=([0-9a-f]+)/.exec(html)[1];
      const resposta = await fetch(`http://127.0.0.1:${porta}/api/k/estudio/projetos`, { headers: { 'x-koema-token': token } });
      assert.equal(resposta.status, 200);
      const corpo = await resposta.json();
      assert.deepEqual(corpo.projetos, []);
      assert.ok(corpo.tipos.length > 0);
      const fim = new Promise(resolve => cli.once('exit', (codigo, sinal) => resolve({ codigo, sinal })));
      cli.kill('SIGTERM');
      assert.deepEqual(await fim, { codigo: 0, sinal: null });
      await assert.rejects(fetch(`http://127.0.0.1:${porta}/`));
    } finally {
      if (cli && cli.exitCode === null && cli.signalCode === null) cli.kill('SIGKILL');
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('portão remoto cobre HTTP, repasse e WebSocket pelo IP da rede', { timeout: 120_000 }, t => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'od190-rede-'));
    try {
      const ensaio = path.join(RAIZ, 'teste/estudio_real_lote_z190c.py');
      const resultado = spawnSync('uv', [
        'run', '--offline', '--python', '3.12', '--with', 'playwright',
        'python', ensaio, '--teste',
      ], {
        cwd: RAIZ,
        env: { ...process.env, R10_DIR: tmp, TMPDIR: tmp },
        encoding: 'utf8', timeout: 110_000,
      });
      if (resultado.error?.code === 'ENOENT' || /playwright was not found in the cache/.test(resultado.stderr || '')) {
        t.skip('precisa do uv com playwright no cache');  // runner do CI não tem
        return;
      }
      if (resultado.status === 77) {
        const ultima = resultado.stdout.trim().split('\n').at(-1);
        t.skip(JSON.parse(ultima).skip);
        return;
      }
      assert.equal(resultado.status, 0, `${resultado.stdout}\n${resultado.stderr}`);
      const evidencias = JSON.parse(resultado.stdout.trim().split('\n').findLast(linha => linha.startsWith('{')));
      assert.equal(evidencias.pagina_anonima, 401);
      assert.equal(evidencias.host_forjado_anonimo, 401);
      assert.equal(evidencias.api_anonima, 401);
      assert.equal(evidencias.api_anonima_sem_repasse, true);
      assert.equal(evidencias.pagina_bearer, 200);
      assert.equal(evidencias.meta_token_igual, true);
      assert.equal(evidencias.api_k_token_pagina, 200);
      assert.equal(evidencias.api_k_vazio, 403);
      assert.equal(evidencias.api_k_marcador, 403);
      assert.equal(evidencias.api_status_bearer, 200);
      assert.equal(evidencias.api_status_bearer_repassada, true);
      assert.match(evidencias.websocket_anonimo, /^HTTP\/1\.1 401/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
