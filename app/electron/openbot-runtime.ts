import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// OpenBot (nightly-labs/openbot 0.78.0, PolyForm Noncommercial) embarcado na Koema, só em 127.0.0.1:
//  - conta local: o serviço de contas do próprio OpenBot (apps/auth-api, build do fonte) rodando no wrangler local, com
//    AUTH_EXPOSE_DEVELOPMENT_CODE (o código de entrada é derivado do desafio, auth-service.ts:970-976: nenhum e-mail sai);
//  - sinal local: o relé SDP/ICE do OpenBot (remote/api, empacotado com bun build);
//  - servidor: o binário oficial como "servidor neste computador", sem janela (OPENBOT_LOCAL_SERVER_CHILD, src/main/local-server-child.ts);
//  - tela: o cliente web do próprio OpenBot servido pela conta local em /app (docs/web-client.md), embutido pela Koema.
export const PORTA_CONTA = 3120;
export const PORTA_SINAL = 3121;
export const PORTA_SAUDE_SINAL = 3122;
export const ORIGEM_CONTA = `http://127.0.0.1:${PORTA_CONTA}`;
export type PortasOpenBot = { conta: number; sinal: number; saudeSinal: number; agente: number };
/** Portas preferidas: KOEMA_OPENBOT_PORTA_CONTA / _SINAL / _SAUDE_SINAL / _AGENTE (ensaio e prova), senão 3120/3121/3122/3036.
 *  Ocupadas por outro programa, a subida escolhe outras livres (openbot.ts). */
export function portasPreferidas(ambiente: NodeJS.ProcessEnv = process.env): PortasOpenBot {
    const ler = (nome: string, padrao: number) => { const n = Number(ambiente[nome]); return Number.isInteger(n) && n > 1023 && n < 65536 ? n : padrao; };
    const sinal = ler('KOEMA_OPENBOT_PORTA_SINAL', PORTA_SINAL);
    return { conta: ler('KOEMA_OPENBOT_PORTA_CONTA', PORTA_CONTA), sinal, saudeSinal: ler('KOEMA_OPENBOT_PORTA_SAUDE_SINAL', sinal === PORTA_SINAL ? PORTA_SAUDE_SINAL : sinal + 1),
        agente: ler('KOEMA_OPENBOT_PORTA_AGENTE', PORTA_AGENTE_KOEMA) };
}
export const origemConta = (portas: PortasOpenBot) => `http://127.0.0.1:${portas.conta}`;
export const EMAIL_DONO = 'dono@koema.local';
export const ID_AGENTE_KOEMA = 'koema'; // CUSTOM_AGENT_ID_PATTERN do OpenBot: /^[a-z0-9][a-z0-9-]{0,39}$/
export const PORTA_AGENTE_KOEMA = 3036; // servidor/criar/agente_openbot.mjs

/** Mesmo filtro do opendesign-runtime.ts, mais o que vazaria do Electron/AppImage da própria Koema para outro Electron. */
export function ambienteFiltrado(ambiente: NodeJS.ProcessEnv = process.env) {
    return Object.fromEntries(Object.entries(ambiente).filter(([chave]) =>
        !['node_options', 'electron_run_as_node', 'koema_ui_chave_fd', 'ld_library_path', 'ld_preload', 'appdir', 'appimage', 'argv0', 'owd',
            'display', 'wayland_display', 'xdg_config_home', 'xdg_data_home', 'xdg_cache_home', 'xdg_state_home', 'xdg_runtime_dir'].includes(chave.toLowerCase())
        && !/^(?:ELECTRON_|CHROME_|GDK_BACKEND|OPENBOT_|REMOTE_|WRANGLER_|CLOUDFLARE_)/i.test(chave)
        && !/(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i.test(chave))) as NodeJS.ProcessEnv;
}

/** Código de uso único que a conta local aceita (só com AUTH_EXPOSE_DEVELOPMENT_CODE): auth-service.ts:970-976 + validation.ts:5-6. */
export function codigoLocal(desafio: string) {
    const alfabeto = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    const bruto = [...crypto.createHash('sha256').update(`development-code:${desafio}`).digest('base64url').slice(0, 8)]
        .map(letra => alfabeto[letra.charCodeAt(0) & 31]).join('');
    return `${bruto.slice(0, 4)}-${bruto.slice(4)}`;
}

const gravar = (arquivo: string, conteudo: string, modo = 0o600) => {
    fs.writeFileSync(`${arquivo}.tmp`, conteudo, { mode: modo });
    fs.renameSync(`${arquivo}.tmp`, arquivo);
};

/** Linhas que dependem das portas: reescritas a cada partida (as chaves ficam). */
function portasNaConta(arquivo: string, portas: PortasOpenBot) {
    const trocar: Record<string, string> = { REMOTE_SIGNAL_URL: `ws://127.0.0.1:${portas.sinal}/v1/signal`, REMOTE_AUTH_WEBHOOK_URL: `http://127.0.0.1:${portas.sinal}/internal/auth-events` };
    const linhas = fs.readFileSync(arquivo, 'utf8').split('\n').filter(Boolean).map(linha => {
        const chave = linha.slice(0, linha.indexOf('='));
        return chave in trocar ? `${chave}='${trocar[chave]}'` : linha;
    });
    gravar(arquivo, linhas.join('\n') + '\n');
}

/** Chave pública da conta local desta casa (para reconhecer a NOSSA conta numa porta ocupada). */
export function chavePublicaDaConta(casa: string) {
    const arquivo = path.join(casa, '.koema', 'openbot-nl', 'conta', 'conta.env');
    if (!fs.existsSync(arquivo)) return null;
    try { return JSON.parse(lerSegredos(arquivo).REMOTE_TICKET_PUBLIC_JWKS).keys[0].x as string; } catch { return null; }
}

function segredosConta(arquivo: string) {
    if (fs.existsSync(arquivo)) return;
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const meta = { kid: 'koema-local-1', alg: 'ES256', use: 'sig' };
    const aleatorio = () => crypto.randomBytes(32).toString('hex');
    const valores: Record<string, string> = {
        AUTH_EXPOSE_DEVELOPMENT_CODE: 'true', HOSTED_SERVERS_ENABLED: 'false', BILLING_COUNTRY_REQUIRED: 'false',
        SKILLS_ADMIN_TOKEN: aleatorio(), SITE_REPORT_HASH_SECRET: aleatorio(), COMPANY_SIGN_IN_SECRET: aleatorio(), REMOTE_AUTH_WEBHOOK_SECRET: aleatorio(),
        REMOTE_TICKET_KEY_ID: meta.kid,
        REMOTE_TICKET_PRIVATE_JWK: JSON.stringify({ ...privateKey.export({ format: 'jwk' }), ...meta }),
        REMOTE_TICKET_PUBLIC_JWKS: JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), ...meta }] }),
        REMOTE_SIGNAL_URL: `ws://127.0.0.1:${PORTA_SINAL}/v1/signal`, REMOTE_SIGNAL_HOMES: '', REMOTE_SIGNAL_HOME_LOCATIONS: '', REMOTE_SIGNAL_HOME_COUNTRIES: '',
        REMOTE_AUTH_WEBHOOK_URL: `http://127.0.0.1:${PORTA_SINAL}/internal/auth-events`, REMOTE_AUTH_WEBHOOK_URLS: '',
    };
    gravar(arquivo, Object.entries(valores).map(([chave, valor]) => `${chave}='${valor}'`).join('\n') + '\n');
}

function lerSegredos(arquivo: string) {
    return Object.fromEntries(fs.readFileSync(arquivo, 'utf8').split('\n').filter(Boolean)
        .map(linha => { const i = linha.indexOf('='); return [linha.slice(0, i), linha.slice(i + 2, -1)]; }));
}

export type PreparoOpenBot = ReturnType<typeof prepararOpenBot>;

export type ModeloHarness = { id: string; nome: string };

export function prepararOpenBot({ runtime, adaptador, casa, modelos = [{ id: 'koema-atual', nome: 'Koema · modelo padrão do harness' }], ambiente = process.env, plataforma = process.platform, portas = portasPreferidas(ambiente) }: {
    runtime: string; adaptador: string; casa: string; modelos?: ModeloHarness[]; ambiente?: NodeJS.ProcessEnv; plataforma?: NodeJS.Platform; portas?: PortasOpenBot;
}) {
    const ORIGEM_CONTA = origemConta(portas), PORTA_SINAL = portas.sinal, PORTA_SAUDE_SINAL = portas.saudeSinal, PORTA_CONTA = portas.conta, PORTA_AGENTE_KOEMA = portas.agente;
    // Linux e Windows pelo mesmo caminho: o "servidor neste computador" do próprio OpenBot (local-server-child.ts), filho sem janela
    // do binário oficial, que a Koema controla como o app de mesa faria (docs/architecture/servers.md "Servers on this computer").
    // O modo OPENBOT_SERVER não serve: server-mode.ts:36 recusa fora do Linux.
    if (plataforma !== 'linux' && plataforma !== 'win32') throw new Error('O OpenBot integrado abre no Linux e no Windows.');
    const windows = plataforma === 'win32';
    const binario = path.join(runtime, 'app', windows ? 'OpenBot.exe' : 'openbot'), bun = path.join(runtime, windows ? 'bun.exe' : 'bun');
    // cli.js direto: bin/wrangler.js reabre process.execPath, que na Koema é o Electron (sem RunAsNode), e não um Node.
    const wrangler = path.join(runtime, 'conta', 'node_modules', 'wrangler', 'wrangler-dist', 'cli.js');
    const servidorConta = path.join(runtime, 'conta', 'dist', 'server'), sinal = path.join(runtime, 'sinal', 'sinal.js');
    for (const arquivo of [binario, bun, wrangler, path.join(servidorConta, 'wrangler.json'), sinal, adaptador]) {
        if (!fs.existsSync(arquivo)) throw new Error('O OpenBot integrado está incompleto neste pacote. Reinstale a Koema; seus dados não serão apagados.');
    }
    const pasta = path.join(casa, '.koema', 'openbot-nl');
    const dados = path.join(pasta, 'dados'), casaServidor = path.join(pasta, 'casa'), agentesRaiz = path.join(pasta, 'agentes');
    const conta = path.join(pasta, 'conta'), logs = path.join(pasta, 'logs');
    for (const dir of [pasta, dados, casaServidor, agentesRaiz, conta, logs]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    // senha do dono do servidor (local-server-child.ts): fica só aqui, 0600, estável entre partidas
    const arquivoSenha = path.join(pasta, 'servidor.senha');
    if (!fs.existsSync(arquivoSenha)) gravar(arquivoSenha, crypto.randomBytes(32).toString('hex'));
    const senhaDono = fs.readFileSync(arquivoSenha, 'utf8').trim();
    const segredos = path.join(conta, 'conta.env');
    segredosConta(segredos);
    portasNaConta(segredos, portas);
    // wrangler escreve .wrangler/ ao lado da configuração: a configuração vai para a pasta de dados, apontando para o pacote (só leitura).
    const base = JSON.parse(fs.readFileSync(path.join(servidorConta, 'wrangler.json'), 'utf8'));
    const configuracao = path.join(conta, 'wrangler.json');
    gravar(configuracao, JSON.stringify({ ...base, configPath: undefined, userConfigPath: undefined,
        main: path.join(servidorConta, 'index.js'), assets: { ...base.assets, directory: path.join(runtime, 'conta', 'dist', 'client') },
        routes: [], services: [], send_email: [], triggers: { crons: [] }, observability: { enabled: false },
        d1_databases: base.d1_databases.map((banco: Record<string, unknown>) => ({ ...banco, migrations_dir: path.join(runtime, 'conta', 'migrations') })) }));
    // Telemetria do OpenBot desligada antes da primeira partida (analytics-preference-store.ts; application-services.ts:516).
    const analytics = path.join(dados, 'openbot-analytics-preference-v1.json');
    gravar(analytics, JSON.stringify({ version: 1, enabled: false, keepOff: true }));
    // A Koema como agente ACP próprio do OpenBot (custom-agent-store.ts: custom-agents.json, sem variáveis secretas).
    const tokenAgente = path.join(pasta, 'agente.token');
    const agentes = path.join(dados, 'custom-agents.json');
    let anteriores: { id?: string }[] = [];
    if (fs.existsSync(agentes)) {
        const documento = JSON.parse(fs.readFileSync(agentes, 'utf8'));
        if (documento?.version !== 1 || !Array.isArray(documento.agents)) throw new Error('O cadastro de agentes do OpenBot precisa de revisão; ele foi preservado.');
        anteriores = documento.agents;
    }
    const koema = { id: ID_AGENTE_KOEMA, name: 'Koema', command: bun,
        args: [adaptador, '--ponte', `http://127.0.0.1:${PORTA_AGENTE_KOEMA}/`, '--token-arquivo', tokenAgente],
        envNames: [], usagePrompt: null, secret: null };
    gravar(agentes, JSON.stringify({ version: 1, agents: [...anteriores.filter(item => item.id !== ID_AGENTE_KOEMA), koema] }, null, 2));
    // A Koema também como PROVEDOR do OpenBot (endpoint compatível com OpenAI, custom-provider-store.ts), para a tela de boas-vindas
    // do OpenBot ter um provedor pronto numa máquina limpa. O token vai no caminho (cadastro sem chave); o primeiro modelo é o padrão.
    const provedores = path.join(dados, 'openbot-custom-providers-v1.json');
    let outrosProvedores: { id?: string }[] = [];
    if (fs.existsSync(provedores)) {
        const documento = JSON.parse(fs.readFileSync(provedores, 'utf8'));
        if (documento?.version !== 1 || !Array.isArray(documento.providers)) throw new Error('O cadastro de provedores do OpenBot precisa de revisão; ele foi preservado.');
        outrosProvedores = documento.providers;
        fs.copyFileSync(provedores, `${provedores}.backup`);
    }
    const token = fs.existsSync(tokenAgente) ? fs.readFileSync(tokenAgente, 'utf8').trim() : '';
    if (/^[a-f0-9]{64}$/.test(token)) {
        const provedor = { id: ID_AGENTE_KOEMA, name: 'Koema (provedor)', baseUrl: `http://127.0.0.1:${PORTA_AGENTE_KOEMA}/k/${token}/v1`, secret: null, harness: 'opencode',
            models: modelos.map(m => ({ id: m.id, name: m.nome })) };
        gravar(provedores, JSON.stringify({ version: 1, providers: [...outrosProvedores.filter(item => item.id !== ID_AGENTE_KOEMA), provedor] }, null, 2));
    }
    // Motor do OpenCode fixado pelo próprio OpenBot (native-runtime.lock.json, sha256 conferido) já no lugar onde ele o instala
    // (provider-runtime-manager.ts: <user-data-dir>/provider-runtimes/opencode/<alvo>/<versão>): nada é baixado na primeira vez.
    const motores = path.join(runtime, 'opencode');
    if (fs.existsSync(motores)) fs.cpSync(motores, path.join(dados, 'provider-runtimes', 'opencode'), { recursive: true, force: false, errorOnExist: false });
    // No processo utilitário do Electron o yargs do wrangler pula só argv[0] (isBundledElectronApp): a entrada deixa argv = [exe, ...args]
    // e carrega o cli.js como módulo principal (ele só roda quando require.main === module).
    const entradaConta = path.join(conta, 'wrangler-entrada.cjs');
    // --sair-quando-ocioso (migração): no processo utilitário o wrangler termina e o processo não sai sozinho; a entrada encerra quando ele fica ocioso.
    gravar(entradaConta, [
        'const i = process.argv.findIndex(a => a === __filename);',
        'const args = process.argv.slice(i + 1), ocioso = args[0] === "--sair-quando-ocioso";',
        'process.argv = [process.argv[0], ...(ocioso ? args.slice(1) : args)];',
        `require('node:module')._load(${JSON.stringify(wrangler)}, null, true);`,
        // ocioso = só stdio e o próprio intervalo, em duas leituras seguidas
        'let vezes = 0; const resta = () => process.getActiveResourcesInfo().filter(r => r !== "PipeWrap" && r !== "TTYWrap");',
        'if (ocioso) setInterval(() => { vezes = resta().length <= 1 ? vezes + 1 : 0; if (vezes >= 2) process.exit(process.exitCode ?? 0); }, 500);',
        // a Koema saiu sem avisar (o pai mudou): SIGTERM em si mesmo, para o wrangler encerrar o workerd e não deixar a porta presa
        'const pai = process.ppid; setInterval(() => { if (process.ppid !== pai) process.kill(process.pid, "SIGTERM"); }, 2000).unref();',
    ].join('\n') + '\n');
    // sinal com vigia do pai: se a Koema morrer sem avisar (crash, app.exit), o relé sai junto e não segura a porta
    const entradaSinal = path.join(conta, 'sinal-entrada.mjs');
    gravar(entradaSinal, `const pai = process.ppid;\nsetInterval(() => { if (process.ppid !== pai) process.exit(0); }, 2000).unref();\nawait import(${JSON.stringify(pathToFileURL(sinal).href)});\n`);
    const env = ambienteFiltrado(ambiente);
    const valores = lerSegredos(segredos);
    const sinalEnv: NodeJS.ProcessEnv = { PATH: env.PATH, HOME: conta,
        REMOTE_TICKET_PUBLIC_JWKS: valores.REMOTE_TICKET_PUBLIC_JWKS, REMOTE_AUTH_WEBHOOK_SECRET: valores.REMOTE_AUTH_WEBHOOK_SECRET,
        REMOTE_SIGNAL_HOST: '127.0.0.1', REMOTE_SIGNAL_PORT: String(PORTA_SINAL), REMOTE_HEALTH_HOST: '127.0.0.1', REMOTE_HEALTH_PORT: String(PORTA_SAUDE_SINAL),
        REMOTE_TLS_DISABLED: 'true', REMOTE_CONTROL_PLANE_URL: ORIGEM_CONTA, TURN_HOST: '127.0.0.1',
        // segredos de sessão do relé: efêmeros, como scripts/dev-services.ts:420-421
        REMOTE_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), TURN_SHARED_SECRET: crypto.randomBytes(32).toString('hex') };
    return {
        pasta, dados, logs, tokenAgente, sessaoConta: path.join(conta, 'sessao.token'), portas, origem: ORIGEM_CONTA,
        conta: { script: entradaConta, migrar: ['--sair-quando-ocioso', 'd1', 'migrations', 'apply', 'openbot-auth', '--local', '-c', configuracao, '--persist-to', path.join(conta, 'estado')],
            args: ['dev', '-c', configuracao, '--local', '--ip', '127.0.0.1', '--port', String(PORTA_CONTA), '--inspector-port', '0',
                '--persist-to', path.join(conta, 'estado'), '--env-file', segredos, '--show-interactive-dev-session=false'],
            env: { PATH: env.PATH, HOME: conta, WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG_PATH: logs, CI: '1' } as NodeJS.ProcessEnv },
        sinal: { executavel: bun, args: [entradaSinal], env: sinalEnv },
        servidor: { executavel: binario,
            args: [...(windows ? [] : ['--ozone-platform=headless', '--disable-gpu']), `--user-data-dir=${dados}`],
            env: { ...env, HOME: casaServidor, ...(windows ? { USERPROFILE: casaServidor } : {}), OPENBOT_AUTH_API_URL: ORIGEM_CONTA, DO_NOT_TRACK: '1',
                OPENBOT_LOCAL_SERVER_CHILD: '1', OPENBOT_LOCAL_SERVER_ROOT: agentesRaiz, OPENBOT_LOCAL_SERVER_NAME: 'Koema neste computador',
                OPENBOT_LOCAL_SERVER_SECRET: senhaDono, OPENBOT_LOCAL_SERVER_RUNTIMES: path.join(dados, 'provider-runtimes') } as NodeJS.ProcessEnv,
            // canal de controle: stdin no Linux; no Windows o fd 3, porque o Electron troca o stdin (local-server-child.ts:17-26)
            stdio: (windows ? ['ignore', 'pipe', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe']) as ('ignore' | 'pipe')[], fdControle: windows ? 3 : 0 },
    };
}

// --- A Koema no papel do app de mesa do OpenBot (local-servers.ts do OpenBot), com funções puras para teste ---
export type ProntoServidor = { serverId: string; serverName: string; apiUrl: string; fingerprint: string; publicKey: string; ownerMemberId: string };

/** Linha "OPENBOT_LOCAL_SERVER_READY {...}" do filho (local-server-child.ts); só aceita a API em loopback (local-servers.ts:76-83). */
export function linhaPronto(linha: string): ProntoServidor | null {
    if (!linha.startsWith('OPENBOT_LOCAL_SERVER_READY ')) return null;
    try {
        const pronto = JSON.parse(linha.slice('OPENBOT_LOCAL_SERVER_READY '.length));
        const campos = ['serverId', 'serverName', 'apiUrl', 'fingerprint', 'publicKey', 'ownerMemberId'];
        if (!campos.every(campo => typeof pronto[campo] === 'string')) return null;
        const url = new URL(pronto.apiUrl);
        return url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) ? pronto : null;
    } catch { return null; }
}

/** Comando de uma linha JSON no canal de controle (formatLocalServerCommand). */
export const comandoControle = (comando: Record<string, unknown>) => `${JSON.stringify(comando)}\n`;

/** O que responder a um pedido do filho: membros e loja vêm do app de mesa; a Koema não tem diretório nem loja: responde "indisponível". */
export function respostaAoFilho(linha: string): string | null {
    if (linha === 'OPENBOT_LOCAL_SERVER_REQUEST members') return comandoControle({ type: 'members-unavailable' });
    if (linha.startsWith('OPENBOT_LOCAL_SERVER_REQUEST marketplace ')) {
        try { return comandoControle({ type: 'marketplace', id: String(JSON.parse(linha.slice(41)).id), error: 'A loja do OpenBot não está disponível na Koema.' }); }
        catch { return null; }
    }
    return null;
}

type Buscar = (endereco: string, init?: RequestInit) => Promise<Response>;
const jsonConta = async (buscar: Buscar, caminho: string, corpo?: unknown, sessao?: string, origem = ORIGEM_CONTA) => {
    const resposta = await buscar(`${origem}${caminho}`, { method: corpo === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), ...(sessao ? { authorization: `Bearer ${sessao}` } : {}) },
        body: corpo === undefined ? undefined : JSON.stringify(corpo), signal: AbortSignal.timeout(15000) });
    const texto = await resposta.text();
    let dado: Record<string, unknown> = {};
    try { dado = JSON.parse(texto); } catch { /* corpo vazio */ }
    return { status: resposta.status, dado };
};

/** Sessão da conta local do dono (como o app de mesa: /v1/auth/email/start|verify), guardada 0600 e reaproveitada. */
export async function sessaoDaConta(arquivo: string, buscar: Buscar = fetch, esperar = (ms: number) => new Promise(r => setTimeout(r, ms)), origem = ORIGEM_CONTA) {
    const guardada = fs.existsSync(arquivo) ? fs.readFileSync(arquivo, 'utf8').trim() : '';
    if (guardada && (await jsonConta(buscar, '/v2/remote/hosts/', undefined, guardada, origem)).status === 200) return guardada;
    for (let tentativa = 0; tentativa < 15; tentativa++) {
        const inicio = await jsonConta(buscar, '/v1/auth/email/start', { email: EMAIL_DONO }, undefined, origem);
        if (inicio.status === 429) { await esperar(5000); continue; } // um código por minuto (auth-service.ts:38)
        const desafio = String(inicio.dado.challengeId || '');
        if (!desafio) throw new Error(`A conta local do OpenBot não abriu a entrada (${inicio.status}).`);
        const fim = await jsonConta(buscar, '/v1/auth/email/verify', { challengeId: desafio, code: String(inicio.dado.developmentCode || codigoLocal(desafio)) }, undefined, origem);
        const token = String(fim.dado.sessionToken || '');
        if (!token) throw new Error(`A conta local do OpenBot não confirmou a entrada (${fim.status}).`);
        gravar(arquivo, token);
        return token;
    }
    throw new Error('A conta local do OpenBot não liberou a entrada a tempo.');
}

/** Registra o servidor na conta (como LocalServers.publish → /v2/remote/hosts/register) e devolve o comando "publish" com o token de máquina. */
export async function publicarServidor(pronto: ProntoServidor, sessao: string, buscar: Buscar = fetch, origem = ORIGEM_CONTA) {
    const registro = await jsonConta(buscar, '/v2/remote/hosts/register', { hostId: pronto.serverId, name: pronto.serverName,
        ownerMembershipId: pronto.ownerMemberId, devicePublicKey: pronto.publicKey, rotateCredential: true }, sessao, origem);
    const token = String(registro.dado.machineToken || '');
    if (registro.status < 200 || registro.status > 299 || !token) throw new Error(`A conta local não registrou o servidor do OpenBot (${registro.status}).`);
    return comandoControle({ type: 'publish', machineToken: token });
}

// --- Processos do OpenBot: pids em ~/.koema/openbot-nl/run, árvore inteira encerrada (workerd do wrangler, cua-driver do OpenBot) ---
export const pastaExecucao = (casa: string) => path.join(casa, '.koema', 'openbot-nl', 'run');

export function gravarPid(pasta: string, nome: string, pid: number | undefined) {
    if (!pid) return;
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    gravar(path.join(pasta, `${nome}.pid`), String(pid));
}
export function lerPids(pasta: string) {
    if (!fs.existsSync(pasta)) return [] as { nome: string; pid: number }[];
    return fs.readdirSync(pasta).filter(a => a.endsWith('.pid'))
        .map(a => ({ nome: a.slice(0, -4), pid: Number(fs.readFileSync(path.join(pasta, a), 'utf8').trim()) }))
        .filter(item => Number.isInteger(item.pid) && item.pid > 1);
}
export const esquecerPid = (pasta: string, nome: string) => { try { fs.unlinkSync(path.join(pasta, `${nome}.pid`)); } catch { /* já foi */ } };

/** Linux: o pid e todos os descendentes, pela tabela /proc (pai de cada processo em /proc/<pid>/stat). */
export function arvoreLinux(pid: number, raiz = '/proc') {
    const pais = new Map<number, number[]>();
    for (const nome of fs.readdirSync(raiz)) {
        if (!/^\d+$/.test(nome)) continue;
        try {
            const stat = fs.readFileSync(path.join(raiz, nome, 'stat'), 'utf8');
            const pai = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
            pais.set(pai, [...(pais.get(pai) || []), Number(nome)]);
        } catch { /* processo sumiu */ }
    }
    const todos: number[] = [], fila = [pid];
    while (fila.length) { const atual = fila.shift()!; todos.push(atual); fila.push(...(pais.get(atual) || [])); }
    return todos;
}

/** É um processo nosso? Linux: a linha de comando cita o runtime do OpenBot embarcado ou a pasta ~/.koema/openbot-nl. */
export function ehNosso(pid: number, marcas: string[], { raiz = '/proc', plataforma = process.platform,
    executar = (cmd: string, args: string[]) => spawnSync(cmd, args, { windowsHide: true, encoding: 'utf8' }) } = {}) {
    // Windows: sem linha de comando barata; confere o nome da imagem (OpenBot.exe, bun.exe, workerd.exe ou a própria Koema)
    if (plataforma === 'win32') return /"(OpenBot|bun|workerd|koema-canvas|Koema)\.exe"/i.test(String(executar('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']).stdout || ''));
    try { const cmd = fs.readFileSync(path.join(raiz, String(pid), 'cmdline'), 'utf8').replace(/\0/g, ' '); return marcas.some(m => cmd.includes(m)); }
    catch { return false; }
}

/** Encerra árvores: Linux SIGTERM em todos, espera até `ms`, SIGKILL no que sobrou; Windows `taskkill /T /F` (árvore inteira). */
export function encerrarArvores(pids: number[], { plataforma = process.platform, ms = 2000, raiz = '/proc', executar = (cmd: string, args: string[]) => spawnSync(cmd, args, { windowsHide: true }),
    matar = (pid: number, sinal: NodeJS.Signals) => { try { process.kill(pid, sinal); return true; } catch { return false; } } } = {}) {
    if (plataforma === 'win32') { for (const pid of pids) executar('taskkill', ['/PID', String(pid), '/T', '/F']); return pids; }
    const todos = [...new Set(pids.flatMap(pid => { try { return arvoreLinux(pid, raiz); } catch { return [pid]; } }))];
    for (const pid of todos) matar(pid, 'SIGTERM');
    const fim = Date.now() + ms;
    while (Date.now() < fim && todos.some(pid => matar(pid, 0 as unknown as NodeJS.Signals))) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    for (const pid of todos) matar(pid, 'SIGKILL');
    return todos;
}

/** Linux: pids cuja linha de comando contém `marca` (pega o servidor de versões anteriores, que não gravavam pid). */
export function pidsComMarca(marca: string, raiz = '/proc') {
    const achados: number[] = [];
    for (const nome of fs.readdirSync(raiz)) {
        if (!/^\d+$/.test(nome) || Number(nome) === process.pid) continue;
        try { if (fs.readFileSync(path.join(raiz, nome, 'cmdline'), 'utf8').replace(/\0/g, ' ').includes(marca)) achados.push(Number(nome)); } catch { /* sumiu */ }
    }
    return achados;
}
