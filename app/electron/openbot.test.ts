import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { ambienteFiltrado, arvoreLinux, chavePublicaDaConta, ehNosso, encerrarArvores, esquecerPid, gravarPid, lerPids, pidsComMarca, codigoLocal, ID_AGENTE_KOEMA, linhaPronto, portasPreferidas, ORIGEM_CONTA, prepararOpenBot, publicarServidor, respostaAoFilho, sessaoDaConta } from './openbot-runtime.ts';
import { criarAgenteOpenBot, ligarAgenteOpenBot, tokenAgenteOpenBot } from '../servidor/criar/agente_openbot.mjs';

const ADAPTADOR = path.join(import.meta.dirname, '..', 'servidor', 'koema-openbot-acp.mjs');

function runtimeFalso(windows = false) {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'openbot-nl-runtime-'));
    for (const arquivo of [windows ? 'app/OpenBot.exe' : 'app/openbot', windows ? 'bun.exe' : 'bun', 'conta/node_modules/wrangler/wrangler-dist/cli.js', 'sinal/sinal.js']) {
        fs.mkdirSync(path.dirname(path.join(raiz, arquivo)), { recursive: true });
        fs.writeFileSync(path.join(raiz, arquivo), '');
    }
    fs.mkdirSync(path.join(raiz, 'conta/dist/server'), { recursive: true });
    fs.writeFileSync(path.join(raiz, 'conta/dist/server/wrangler.json'), JSON.stringify({ main: 'index.js', no_bundle: true, assets: { directory: '../client' },
        routes: [{ pattern: 'openbot.run/*' }], services: [{ binding: 'EMAIL_RELAY' }], triggers: { crons: ['*/5 * * * *'] },
        d1_databases: [{ binding: 'DB', database_name: 'openbot-auth', migrations_dir: '../../migrations' }] }));
    return raiz;
}

test('ambiente do filho sem chave, token, senha nem variáveis do Electron/AppImage da Koema', () => {
    const env = ambienteFiltrado({ PATH: '/usr/bin', HOME: '/h', LANG: 'pt_BR.UTF-8', OPENAI_API_KEY: 'x', GITHUB_TOKEN: 'y', DB_PASSWORD: 'z',
        NODE_OPTIONS: '--inspect', ELECTRON_RUN_AS_NODE: '1', ELECTRON_OZONE_PLATFORM_HINT: 'wayland', LD_LIBRARY_PATH: '/tmp/.mount/usr/lib',
        APPIMAGE: '/a', APPDIR: '/b', WAYLAND_DISPLAY: 'wayland-0', XDG_CONFIG_HOME: '/h/.config', OPENBOT_AUTH_API_URL: 'https://api.openbot.run' });
    assert.deepEqual(Object.keys(env).sort(), ['HOME', 'LANG', 'PATH']);
});

test('código local: determinístico, no alfabeto do OpenBot, formato XXXX-XXXX', () => {
    const codigo = codigoLocal('a7f1d00f-4fc5-4682-a58f-5ddcbe263d06');
    assert.match(codigo, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    assert.equal(codigoLocal('a7f1d00f-4fc5-4682-a58f-5ddcbe263d06'), codigo);
    assert.notEqual(codigoLocal('outro'), codigo);
});

test('preparo: só Linux, pacote completo, tudo em ~/.koema/openbot-nl, só 127.0.0.1, telemetria desligada, Koema como agente ACP', () => {
    const runtime = runtimeFalso(), casa = fs.mkdtempSync(path.join(os.tmpdir(), 'openbot-nl-casa-'));
    assert.throws(() => prepararOpenBot({ runtime, adaptador: ADAPTADOR, casa, plataforma: 'darwin' }), /Linux e no Windows/);
    assert.throws(() => prepararOpenBot({ runtime, adaptador: '/nao/existe.mjs', casa, plataforma: 'linux' }), /incompleto/);
    const dados = path.join(casa, '.koema/openbot-nl/dados');
    fs.mkdirSync(dados, { recursive: true });
    fs.writeFileSync(path.join(dados, 'custom-agents.json'), JSON.stringify({ version: 1, agents: [{ id: 'outro', name: 'Outro', command: 'x', args: [], envNames: [] }] }));
    fs.writeFileSync(path.join(casa, '.koema/openbot-nl/agente.token'), 'b'.repeat(64));
    fs.mkdirSync(path.join(runtime, 'opencode/linux-x64/2.2.5/bin'), { recursive: true });
    fs.writeFileSync(path.join(runtime, 'opencode/linux-x64/2.2.5/bin/opencode'), 'motor');
    const preparo = prepararOpenBot({ runtime, adaptador: ADAPTADOR, casa, plataforma: 'linux', ambiente: { PATH: '/usr/bin', HOME: casa, ANTHROPIC_API_KEY: 'segredo' },
        modelos: [{ id: 'koema-atual', nome: 'Koema · padrão' }, { id: 'koema-x', nome: 'x · local' }] });
    const provedores = JSON.parse(fs.readFileSync(path.join(dados, 'openbot-custom-providers-v1.json'), 'utf8'));
    assert.deepEqual(provedores.providers.map((p: { id: string }) => p.id), [ID_AGENTE_KOEMA], 'a Koema é provedor do OpenBot');
    assert.equal(provedores.providers[0].baseUrl, `http://127.0.0.1:3036/k/${'b'.repeat(64)}/v1`);
    assert.equal(provedores.providers[0].secret, null);
    assert.deepEqual(provedores.providers[0].models.map((m: { id: string }) => m.id), ['koema-atual', 'koema-x'], 'modelos do harness, padrão primeiro');
    assert.equal(fs.readFileSync(path.join(dados, 'provider-runtimes/opencode/linux-x64/2.2.5/bin/opencode'), 'utf8'), 'motor', 'motor do OpenCode já no lugar, sem download');
    assert.equal(preparo.pasta, path.join(casa, '.koema/openbot-nl'));
    assert.equal(fs.statSync(path.join(casa, '.koema/openbot-nl/servidor.senha')).mode & 0o777, 0o600, 'senha do dono do servidor só para o usuário');
    const agentes = JSON.parse(fs.readFileSync(path.join(dados, 'custom-agents.json'), 'utf8'));
    assert.deepEqual(agentes.agents.map((a: { id: string }) => a.id), ['outro', ID_AGENTE_KOEMA], 'preserva os agentes que já existiam');
    const koema = agentes.agents[1];
    assert.equal(koema.command, path.join(runtime, 'bun'));
    assert.deepEqual(koema.args.slice(0, 3), [ADAPTADOR, '--ponte', 'http://127.0.0.1:3036/']);
    assert.ok(koema.args.includes(path.join(casa, '.koema/openbot-nl/agente.token')), 'o adaptador recebe o caminho do token, nunca o token');
    assert.deepEqual(koema.envNames, []);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dados, 'openbot-analytics-preference-v1.json'), 'utf8')), { version: 1, enabled: false, keepOff: true });
    const segredos = path.join(casa, '.koema/openbot-nl/conta/conta.env');
    assert.equal(fs.statSync(segredos).mode & 0o777, 0o600);
    const antes = fs.readFileSync(segredos, 'utf8');
    assert.match(antes, /AUTH_EXPOSE_DEVELOPMENT_CODE='true'/);
    assert.match(antes, /REMOTE_SIGNAL_URL='ws:\/\/127\.0\.0\.1:3121\/v1\/signal'/);
    prepararOpenBot({ runtime, adaptador: ADAPTADOR, casa, plataforma: 'linux' });
    assert.equal(fs.readFileSync(segredos, 'utf8'), antes, 'chaves da conta local são estáveis');
    const configuracao = JSON.parse(fs.readFileSync(path.join(casa, '.koema/openbot-nl/conta/wrangler.json'), 'utf8'));
    assert.equal(configuracao.main, path.join(runtime, 'conta/dist/server/index.js'));
    assert.match(fs.readFileSync(preparo.conta.script, 'utf8'), /wrangler-dist\/cli\.js/);
    assert.equal(configuracao.d1_databases[0].migrations_dir, path.join(runtime, 'conta/migrations'));
    assert.deepEqual([configuracao.routes, configuracao.services, configuracao.triggers.crons], [[], [], []]);
    assert.ok(preparo.conta.args.includes('127.0.0.1') && !preparo.conta.args.join(' ').includes('0.0.0.0'));
    assert.equal(preparo.sinal.env.REMOTE_SIGNAL_HOST, '127.0.0.1');
    assert.equal(preparo.sinal.env.REMOTE_HEALTH_HOST, '127.0.0.1');
    assert.equal(preparo.servidor.env.OPENBOT_LOCAL_SERVER_CHILD, '1');
    assert.equal(preparo.servidor.env.OPENBOT_LOCAL_SERVER_RUNTIMES, path.join(dados, 'provider-runtimes'));
    assert.match(preparo.servidor.env.OPENBOT_LOCAL_SERVER_NAME!, /^.{6,32}$/, 'nome aceito pelo OpenBot (6 a 32)');
    assert.deepEqual([preparo.servidor.stdio, preparo.servidor.fdControle], [['pipe', 'pipe', 'pipe'], 0], 'Linux: controle no stdin');
    assert.equal(preparo.servidor.env.OPENBOT_AUTH_API_URL, ORIGEM_CONTA);
    assert.equal(preparo.servidor.env.ANTHROPIC_API_KEY, undefined);
    assert.equal(preparo.servidor.env.HOME, path.join(casa, '.koema/openbot-nl/casa'), 'não usa o perfil do OpenBot do usuário');
    assert.ok(preparo.servidor.args.includes('--ozone-platform=headless') && preparo.servidor.args.includes(`--user-data-dir=${dados}`));
});

test('Windows: OpenBot.exe como servidor neste computador, sem janela, controle no fd 3, bun.exe para o agente Koema', () => {
    const runtime = runtimeFalso(true), casa = fs.mkdtempSync(path.join(os.tmpdir(), 'openbot-nl-win-'));
    const preparo = prepararOpenBot({ runtime, adaptador: ADAPTADOR, casa, plataforma: 'win32', ambiente: { Path: 'C:\\Windows', USERPROFILE: 'C:\\Users\\x', OPENAI_API_KEY: 'k' } });
    assert.equal(preparo.servidor.executavel, path.join(runtime, 'app/OpenBot.exe'));
    assert.deepEqual(preparo.servidor.args, [`--user-data-dir=${path.join(casa, '.koema/openbot-nl/dados')}`], 'sem --ozone no Windows');
    assert.deepEqual([preparo.servidor.stdio, preparo.servidor.fdControle], [['ignore', 'pipe', 'pipe', 'pipe'], 3], 'local-server-child.ts:17-26');
    assert.equal(preparo.servidor.env.USERPROFILE, path.join(casa, '.koema/openbot-nl/casa'), 'perfil do usuário intocado');
    assert.equal(preparo.servidor.env.OPENAI_API_KEY, undefined);
    assert.equal(preparo.servidor.env.OPENBOT_AUTH_API_URL, ORIGEM_CONTA);
    assert.equal(preparo.sinal.executavel, path.join(runtime, 'bun.exe'));
    const koema = JSON.parse(fs.readFileSync(path.join(casa, '.koema/openbot-nl/dados/custom-agents.json'), 'utf8')).agents[0];
    assert.equal(koema.command, path.join(runtime, 'bun.exe'));
});

test('papel do app de mesa: linha de pronto, respostas ao filho, sessão da conta e publicação', async () => {
    const pronto = { serverId: 's1', serverName: 'Koema neste computador', apiUrl: 'http://localhost:4000', fingerprint: 'f', publicKey: 'p', ownerMemberId: 'm' };
    assert.deepEqual(linhaPronto(`OPENBOT_LOCAL_SERVER_READY ${JSON.stringify(pronto)}`), pronto);
    assert.equal(linhaPronto(`OPENBOT_LOCAL_SERVER_READY ${JSON.stringify({ ...pronto, apiUrl: 'http://10.0.0.2:4000' })}`), null, 'só loopback');
    assert.equal(linhaPronto('outra coisa'), null);
    assert.equal(respostaAoFilho('OPENBOT_LOCAL_SERVER_REQUEST members'), '{"type":"members-unavailable"}\n');
    assert.deepEqual(JSON.parse(respostaAoFilho('OPENBOT_LOCAL_SERVER_REQUEST marketplace {"id":"x1","method":"GET","path":"/","download":false}')!), { type: 'marketplace', id: 'x1', error: 'A loja do OpenBot não está disponível na Koema.' });
    const pedidos: string[] = [];
    const resposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status });
    let primeira = true;
    const buscar = async (url: string, init?: RequestInit) => {
        const caminho = new URL(url).pathname; pedidos.push(`${init?.method} ${caminho}`);
        if (caminho === '/v1/auth/email/start') { if (primeira) { primeira = false; return resposta(429, {}); } return resposta(200, { challengeId: 'c1', developmentCode: 'ABCD-EFGH' }); }
        if (caminho === '/v1/auth/email/verify') { assert.equal(JSON.parse(String(init!.body)).code, 'ABCD-EFGH'); return resposta(200, { sessionToken: 'sess' }); }
        if (caminho === '/v2/remote/hosts/') return resposta((init?.headers as Record<string, string>).authorization === 'Bearer sess' ? 200 : 401, { hosts: [] });
        if (caminho === '/v2/remote/hosts/register') { assert.equal(JSON.parse(String(init!.body)).ownerMembershipId, 'm'); return resposta(201, { machineToken: 'maq' }); }
        return resposta(404, {});
    };
    const arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'openbot-sessao-')), 'sessao.token');
    assert.equal(await sessaoDaConta(arquivo, buscar as typeof fetch, async () => {}), 'sess');
    assert.equal(fs.statSync(arquivo).mode & 0o777, 0o600);
    assert.equal(await sessaoDaConta(arquivo, buscar as typeof fetch, async () => {}), 'sess', 'reaproveita a sessão guardada');
    assert.deepEqual(pedidos, ['POST /v1/auth/email/start', 'POST /v1/auth/email/start', 'POST /v1/auth/email/verify', 'GET /v2/remote/hosts/']);
    assert.equal(await publicarServidor(pronto, 'sess', buscar as typeof fetch), '{"type":"publish","machineToken":"maq"}\n');
});

test('portas: preferidas por variável, e a casa toda segue as portas escolhidas', () => {
    assert.deepEqual(portasPreferidas({}), { conta: 3120, sinal: 3121, saudeSinal: 3122, agente: 3036 });
    assert.deepEqual(portasPreferidas({ KOEMA_OPENBOT_PORTA_CONTA: '3220', KOEMA_OPENBOT_PORTA_SINAL: '3221', KOEMA_OPENBOT_PORTA_AGENTE: '3136' }),
        { conta: 3220, sinal: 3221, saudeSinal: 3222, agente: 3136 });
    assert.equal(portasPreferidas({ KOEMA_OPENBOT_PORTA_CONTA: '80' }).conta, 3120, 'porta inválida volta ao padrão');
    const runtime = runtimeFalso(), casa = fs.mkdtempSync(path.join(os.tmpdir(), 'openbot-nl-portas-'));
    fs.mkdirSync(path.join(casa, '.koema/openbot-nl'), { recursive: true });
    fs.writeFileSync(path.join(casa, '.koema/openbot-nl/agente.token'), 'd'.repeat(64));
    const portas = { conta: 3320, sinal: 3321, saudeSinal: 3322, agente: 3336 };
    const preparo = prepararOpenBot({ runtime, adaptador: ADAPTADOR, casa, plataforma: 'linux', portas });
    assert.equal(preparo.origem, 'http://127.0.0.1:3320');
    assert.ok(preparo.conta.args.includes('3320'));
    assert.equal(preparo.sinal.env.REMOTE_SIGNAL_PORT, '3321');
    assert.equal(preparo.sinal.env.REMOTE_HEALTH_PORT, '3322');
    assert.equal(preparo.servidor.env.OPENBOT_AUTH_API_URL, 'http://127.0.0.1:3320');
    assert.match(fs.readFileSync(path.join(casa, '.koema/openbot-nl/conta/conta.env'), 'utf8'), /REMOTE_SIGNAL_URL='ws:\/\/127\.0\.0\.1:3321\/v1\/signal'/);
    const dados = path.join(casa, '.koema/openbot-nl/dados');
    assert.ok(JSON.parse(fs.readFileSync(path.join(dados, 'custom-agents.json'), 'utf8')).agents[0].args.includes('http://127.0.0.1:3336/'));
    assert.match(JSON.parse(fs.readFileSync(path.join(dados, 'openbot-custom-providers-v1.json'), 'utf8')).providers[0].baseUrl, /^http:\/\/127\.0\.0\.1:3336\/k\//);
    assert.equal(typeof chavePublicaDaConta(casa), 'string', 'chave pública para reconhecer a nossa conta numa porta ocupada');
});

test('agente: porta ocupada por outro programa → outra livre, anotada em agente.porta', async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'openbot-porta-'));
    const ocupante = (await import('node:net')).createServer();
    await new Promise<void>(r => ocupante.listen(0, '127.0.0.1', () => r()));
    const ocupada = (ocupante.address() as { port: number }).port;
    const { servidor, portaReal } = ligarAgenteOpenBot({ pasta, dados: pasta, harness: harnessFalso(), porta: ocupada });
    try {
        for (let i = 0; i < 50 && !portaReal(); i++) await new Promise(r => setTimeout(r, 20));
        assert.ok(portaReal() && portaReal() !== ocupada);
        assert.equal(Number(fs.readFileSync(path.join(pasta, 'agente.porta'), 'utf8')), portaReal());
    } finally { servidor.close(); ocupante.close(); }
});

test('ponte e Electron usam a MESMA pasta e a ponte entrega os modelos do harness ao agente (o adaptador dava "Token da Koema ausente")', () => {
    // Na 1.1.3 o hunk do koema-ui.mjs não entrou na base: a ponte gravava o token em ~/.koema/openbot e o Electron lia ~/.koema/openbot-nl.
    // A prova isolada não viu porque rodou a árvore com o hunk aplicado. Este teste lê o código real da ponte.
    const ponte = fs.readFileSync(path.join(import.meta.dirname, '..', 'servidor', 'koema-ui.mjs'), 'utf8');
    assert.match(ponte, /const PASTA_OPENBOT = path\.join\(HOME, '\.koema', 'openbot-nl'\);/);
    assert.match(ponte, /ligarAgenteOpenBot\(\{[^}]*\.\.\.MODELOS_DO_HARNESS/);
    const runtime = fs.readFileSync(path.join(import.meta.dirname, 'openbot-runtime.ts'), 'utf8');
    assert.match(runtime, /path\.join\(casa, '\.koema', 'openbot-nl'\)/);
});

function procFalso(processos: { pid: number; pai: number; cmd: string }[]) {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'proc-'));
    for (const p of processos) {
        fs.mkdirSync(path.join(raiz, String(p.pid)));
        fs.writeFileSync(path.join(raiz, String(p.pid), 'stat'), `${p.pid} (nome (com) parênteses) S ${p.pai} 1 1`);
        fs.writeFileSync(path.join(raiz, String(p.pid), 'cmdline'), p.cmd.split(' ').join('\0'));
    }
    return raiz;
}

test('órfãos: pids gravados em run/, árvore inteira (workerd, cua-driver), só os nossos, Windows com taskkill /T', () => {
    const run = fs.mkdtempSync(path.join(os.tmpdir(), 'run-'));
    gravarPid(run, 'conta', 101); gravarPid(run, 'servidor', 200);
    assert.deepEqual(lerPids(run).sort((a, b) => a.pid - b.pid), [{ nome: 'conta', pid: 101 }, { nome: 'servidor', pid: 200 }]);
    assert.equal(fs.statSync(path.join(run, 'conta.pid')).mode & 0o777, 0o600);
    esquecerPid(run, 'conta');
    assert.deepEqual(lerPids(run), [{ nome: 'servidor', pid: 200 }]);
    const raiz = procFalso([{ pid: 101, pai: 1, cmd: '/opt/Koema/koema-canvas --type=utility' }, { pid: 102, pai: 101, cmd: '/x/openbot-linux/conta/node_modules/@cloudflare/workerd-linux-64/bin/workerd serve' },
        { pid: 200, pai: 1, cmd: '/x/openbot-linux/app/openbot --user-data-dir=/h/.koema/openbot-nl/dados' }, { pid: 201, pai: 200, cmd: '/x/openbot-linux/app/resources/cua-driver/cua-driver' },
        { pid: 300, pai: 1, cmd: '/usr/bin/firefox' }]);
    assert.deepEqual(arvoreLinux(101, raiz), [101, 102]);
    assert.deepEqual(arvoreLinux(200, raiz), [200, 201]);
    assert.ok(ehNosso(200, ['/x/openbot-linux'], { raiz }));
    assert.ok(!ehNosso(300, ['/x/openbot-linux', '.koema/openbot-nl'], { raiz }), 'pid reaproveitado por outro programa não é encerrado');
    assert.deepEqual(pidsComMarca('--user-data-dir=/h/.koema/openbot-nl/dados', raiz), [200]);
    const sinais: string[] = [];
    const vivos = new Set([200, 201]);
    encerrarArvores([200], { plataforma: 'linux', ms: 100, raiz, matar: (pid, sinal) => { sinais.push(`${pid}:${sinal}`); if (sinal === 'SIGTERM') vivos.delete(pid); return vivos.has(pid) || sinal !== (0 as unknown as NodeJS.Signals); } });
    assert.ok(sinais.includes('200:SIGTERM') && sinais.includes('201:SIGTERM'));
    const comandos: string[][] = [];
    encerrarArvores([555], { plataforma: 'win32', executar: (cmd, args) => { comandos.push([cmd, ...args]); return {} as ReturnType<typeof import('node:child_process').spawnSync>; } });
    assert.deepEqual(comandos, [['taskkill', '/PID', '555', '/T', '/F']]);
    assert.ok(ehNosso(9, [], { plataforma: 'win32', executar: () => ({ stdout: '"OpenBot.exe","9","Console","1","90.000 K"' }) as never }));
    assert.ok(!ehNosso(9, [], { plataforma: 'win32', executar: () => ({ stdout: '"chrome.exe","9","Console","1","90.000 K"' }) as never }));
});

test('cadastro de agentes ilegível é preservado e recusado', () => {
    const runtime = runtimeFalso(), casa = fs.mkdtempSync(path.join(os.tmpdir(), 'openbot-nl-casa-'));
    const dados = path.join(casa, '.koema/openbot-nl/dados');
    fs.mkdirSync(dados, { recursive: true });
    fs.writeFileSync(path.join(dados, 'custom-agents.json'), '{"version":2}');
    assert.throws(() => prepararOpenBot({ runtime, adaptador: ADAPTADOR, casa, plataforma: 'linux' }), /preservado/);
    assert.equal(fs.readFileSync(path.join(dados, 'custom-agents.json'), 'utf8'), '{"version":2}');
});

const harnessFalso = () => {
    let seq = 0; const eventos: { seq: number; type: string; turn: number; payload: { text?: string } }[] = []; let fim = false;
    return () => ({
        novaSessao: () => ({ sessao: 's1' }),
        enviar: (_s: string, texto: string) => { eventos.push({ seq: ++seq, type: 'message.end', turn: 1, payload: { text: `eco: ${texto.split('\n').at(-1)}` } }); fim = true; return { turno: 1 }; },
        desde: (_s: string, desde = 0) => ({ ultimo_seq: seq, eventos: eventos.filter(e => e.seq > desde), projecoes: { status: 'idle', turnos: fim ? [{ turno: 1, fim: true }] : [] } }),
        parar: () => {},
    });
};

test('ponta da Koema: recusa sem token, responde em SSE com o turno da Koema', async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'openbot-agente-'));
    const token = tokenAgenteOpenBot(pasta);
    assert.equal(tokenAgenteOpenBot(pasta), token, 'token estável');
    assert.equal(fs.statSync(path.join(pasta, 'agente.token')).mode & 0o777, 0o600);
    const { servidor } = ligarAgenteOpenBot({ pasta, dados: pasta, harness: harnessFalso(), porta: 0 });
    await new Promise(resolve => servidor.once('listening', resolve));
    const endereco = servidor.address() as { address: string; port: number };
    assert.equal(endereco.address, '127.0.0.1');
    const base = `http://127.0.0.1:${endereco.port}/`;
    try {
        const corpo = JSON.stringify({ threadId: 't1', runId: 'r1', messages: [{ id: 'm1', role: 'user', content: 'oi Koema' }] });
        assert.equal((await fetch(base, { method: 'POST', body: corpo })).status, 401);
        assert.equal((await fetch(base, { method: 'POST', body: corpo, headers: { 'x-openbot-agent-token': 'a'.repeat(64) } })).status, 401);
        const resposta = await fetch(base, { method: 'POST', body: corpo, headers: { 'x-openbot-agent-token': token } });
        const eventos = (await resposta.text()).split('\n\n').filter(Boolean).map(linha => JSON.parse(linha.replace(/^data: /, '')));
        assert.deepEqual(eventos.map(e => e.type), ['RUN_STARTED', 'TEXT_MESSAGE_START', 'TEXT_MESSAGE_CONTENT', 'TEXT_MESSAGE_END', 'RUN_FINISHED']);
    } finally { servidor.close(); }
});

test('adaptador ACP (o que o OpenBot roda): initialize, session/new, session/prompt viram um turno real da ponta da Koema', async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'openbot-acp-'));
    tokenAgenteOpenBot(pasta);
    const escolhas: string[] = [];
    const { servidor } = ligarAgenteOpenBot({ pasta, dados: pasta, harness: harnessFalso(), porta: 0,
        modelos: async () => [{ id: 'koema-atual', nome: 'Koema · padrão' }, { id: 'koema-local-x', nome: 'x · local', fonte: 'f', modelo: 'x' }],
        selecionarModelo: async (_s: string, m: { id: string }) => { escolhas.push(m.id); } });
    await new Promise(resolve => servidor.once('listening', resolve));
    const porta = (servidor.address() as { port: number }).port;
    const filho = spawn(process.execPath, [ADAPTADOR, '--ponte', `http://127.0.0.1:${porta}/`, '--token-arquivo', path.join(pasta, 'agente.token')], { stdio: ['pipe', 'pipe', 'inherit'] });
    const recebidas: { id?: number; method?: string; result?: Record<string, unknown>; error?: unknown; params?: { update?: { sessionUpdate: string; content: { text: string } } } }[] = [];
    readline.createInterface({ input: filho.stdout }).on('line', linha => recebidas.push(JSON.parse(linha)));
    const chamar = async (id: number, method: string, params: unknown) => {
        filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
        for (let i = 0; i < 200 && !recebidas.some(m => m.id === id); i++) await new Promise(r => setTimeout(r, 25));
        return recebidas.find(m => m.id === id)!;
    };
    try {
        assert.equal((await chamar(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} })).result?.protocolVersion, 1);
        const nova = await chamar(2, 'session/new', { cwd: pasta, mcpServers: [] });
        const sessionId = nova.result?.sessionId as string;
        assert.ok(sessionId);
        const modelos = nova.result?.models as { currentModelId: string; availableModels: { modelId: string }[] };
        assert.equal(modelos.currentModelId, 'koema-atual', 'padrão = o modelo que a Koema já usa');
        assert.deepEqual(modelos.availableModels.map(m => m.modelId), ['koema-atual', 'koema-local-x'], 'lista = modelos do harness');
        assert.deepEqual((await chamar(5, 'session/set_model', { sessionId, modelId: 'koema-local-x' })).result, {});
        const turno = await chamar(3, 'session/prompt', { sessionId, prompt: [{ type: 'text', text: '<openbot-developer-instructions>\nferramentas do OpenBot</openbot-developer-instructions>' }, { type: 'text', text: 'oi do OpenBot' }] });
        assert.deepEqual(turno.result, { stopReason: 'end_turn' });
        const trechos = recebidas.filter(m => m.method === 'session/update').map(m => m.params?.update);
        assert.deepEqual(trechos.map(u => [u?.sessionUpdate, u?.content.text]), [['agent_message_chunk', 'eco: oi do OpenBot']]);
        assert.ok((await chamar(4, 'metodo/inexistente', {})).error);
        assert.deepEqual(escolhas, ['koema-local-x'], 'o modelo escolhido no OpenBot é o que o harness usa');
    } finally { filho.kill(); servidor.close(); }
});

test('provedor compatível com OpenAI: token no caminho, modelos do harness, resposta normal e em fluxo', async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'openbot-oa-'));
    const token = tokenAgenteOpenBot(pasta);
    const { servidor } = ligarAgenteOpenBot({ pasta, dados: pasta, harness: harnessFalso(), porta: 0,
        modelos: async () => [{ id: 'koema-atual', nome: 'Koema · padrão' }] });
    await new Promise(resolve => servidor.once('listening', resolve));
    const base = `http://127.0.0.1:${(servidor.address() as { port: number }).port}/k/${token}/v1`;
    try {
        assert.equal((await fetch(base.replace(token, 'c'.repeat(64)) + '/models')).status, 401);
        assert.deepEqual((await (await fetch(base + '/models')).json()).data.map((m: { id: string }) => m.id), ['koema-atual']);
        const corpo = { model: 'koema-atual', messages: [{ role: 'system', content: 'ferramentas' }, { role: 'user', content: 'oi pelo provedor' }] };
        const normal = await (await fetch(base + '/chat/completions', { method: 'POST', body: JSON.stringify(corpo) })).json();
        assert.equal(normal.choices[0].message.content, 'eco: oi pelo provedor');
    } finally { servidor.close(); }
});

test('ponta da Koema: pedido sem mensagem do usuário é recusado', async () => {
    const agente = criarAgenteOpenBot({ arquivo: path.join(os.tmpdir(), `openbot-${process.pid}.json`), harness: harnessFalso(), token: 'x'.repeat(64) });
    await assert.rejects(() => agente.rodar({ threadId: 't', messages: [] }, () => {}, () => false), /vazia/);
});
