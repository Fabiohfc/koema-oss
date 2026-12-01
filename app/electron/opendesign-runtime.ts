import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';

export function prepararOpenDesignWindows({ resources, casa, baseKoema, ambiente = process.env }: {
    resources: string; casa: string; baseKoema: string; ambiente?: NodeJS.ProcessEnv;
}) {
    const base = new URL(baseKoema);
    if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || base.username || base.password || base.pathname !== '/') throw new Error('A ponte da Koema deve estar neste computador.');
    const runtime = path.join(resources, 'opendesign-win');
    const executavel = path.join(runtime, 'Open Design.exe');
    const agente = path.join(runtime, 'koema-agent.exe');
    const entrada = path.join(runtime, 'resources', 'app', 'prebundled', 'daemon', 'daemon-cli.mjs');
    const adaptador = path.join(resources, 'servidor', 'koema-opendesign-agent.mjs');
    for (const arquivo of [executavel, agente, entrada, adaptador]) {
        if (!fs.existsSync(arquivo)) throw new Error('O componente integrado de criação está incompleto. Reinstale o pacote completo da Koema; seus projetos não serão apagados.');
    }
    const pasta = path.join(casa, '.koema', 'opendesign');
    const dados = path.join(pasta, 'dados');
    const perfis = path.join(pasta, 'agents.json');
    const marca = path.join(pasta, 'integrado.json');
    fs.mkdirSync(pasta, { recursive: true });
    let anteriores: { id?: string }[] = [];
    if (fs.existsSync(perfis)) {
        const documento = JSON.parse(fs.readFileSync(perfis, 'utf8'));
        anteriores = Array.isArray(documento) ? documento : documento.agents;
        if (!Array.isArray(anteriores)) throw new Error('O cadastro de agentes do OpenDesign precisa de revisão; ele foi preservado.');
    }
    const perfil = { id: 'koema', name: 'Koema · harness integrado', baseAgent: 'codex',
        bin: 'koema-agent', args: [adaptador, '--koema-adapter'],
        versionArgs: [adaptador, '--version'], helpArgs: [adaptador, '--help'],
        defaultModel: 'koema-atual', models: [{ id: 'koema-atual', label: 'Koema · modelo escolhido na conversa' }] };
    const conteudo = JSON.stringify([...anteriores.filter(item => item.id !== 'koema'), perfil], null, 2);
    if (!fs.existsSync(perfis) || fs.readFileSync(perfis, 'utf8') !== conteudo) {
        if (fs.existsSync(perfis)) fs.copyFileSync(perfis, `${perfis}.backup-${Date.now()}`);
        fs.writeFileSync(`${perfis}.tmp`, conteudo, { mode: 0o600 });
        fs.renameSync(`${perfis}.tmp`, perfis);
    }
    const env = Object.fromEntries(Object.entries(ambiente).filter(([chave]) =>
        !['path', 'node_options', 'electron_run_as_node', 'koema_ui_chave_fd'].includes(chave.toLowerCase())
        && !/(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i.test(chave)));
    const caminho = Object.entries(ambiente).find(([chave]) => chave.toLowerCase() === 'path')?.[1] || '';
    return {
        executavel, entrada, dados, perfis, log: path.join(pasta, 'daemon.log'),
        primeiraIntegracao: !fs.existsSync(marca),
        confirmarIntegracao: () => fs.writeFileSync(marca, JSON.stringify({ versao: '0.27.2', agente: 'koema' }), { mode: 0o600 }),
        env: { ...env, PATH: `${runtime};${caminho}`, ELECTRON_RUN_AS_NODE: '1', KOEMA_AGENT_BASE: base.origin,
            OD_DATA_DIR: dados, OD_RESOURCE_ROOT: path.join(runtime, 'resources'), OD_INSTALLATION_DIR: runtime,
            OD_AGENT_PROFILES_CONFIG: perfis, OD_APP_VERSION: '0.27.2', OD_RELEASE_CHANNEL: 'stable' },
    };
}

let processo: ChildProcess | null = null;
export async function finalizarOpenDesignWindows(preparo: ReturnType<typeof prepararOpenDesignWindows>, buscar = fetch) {
    if (!preparo.primeiraIntegracao) return;
    const origem = 'http://127.0.0.1:7456';
    const resposta = await buscar(`${origem}/api/app-config`, { signal: AbortSignal.timeout(5000) });
    if (!resposta.ok) throw new Error('Não foi possível preparar o agente de criação.');
    const documento = await resposta.json();
    const config = documento.config || {};
    const gravado = await buscar(`${origem}/api/app-config`, { method: 'PUT',
        headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(5000),
        body: JSON.stringify({ ...config, agentId: 'koema', agentModels: { ...config.agentModels, koema: { model: 'koema-atual' } },
            telemetry: { metrics: false, content: false } }) });
    if (!gravado.ok) throw new Error('Não foi possível selecionar o agente Koema na integração.');
    const leitura = await buscar(`${origem}/api/app-config`, { signal: AbortSignal.timeout(5000) });
    const atual = leitura.ok ? (await leitura.json()).config : null;
    if (atual?.agentId !== 'koema' || atual?.agentModels?.koema?.model !== 'koema-atual'
        || atual?.telemetry?.metrics !== false || atual?.telemetry?.content !== false) throw new Error('A integração não confirmou o agente e os padrões de privacidade; a configuração poderá ser retomada.');
    preparo.confirmarIntegracao();
    preparo.primeiraIntegracao = false;
}

export function iniciarOpenDesignWindows(preparo: ReturnType<typeof prepararOpenDesignWindows>) {
    if (processo && processo.exitCode == null && !processo.killed) return;
    const registro = fs.openSync(preparo.log, 'a');
    try {
        processo = spawn(preparo.executavel, [preparo.entrada, '--no-open', '--host', '127.0.0.1', '--port', '7456'],
            { env: preparo.env, windowsHide: true, stdio: ['ignore', registro, registro] });
        const filho = processo;
        filho.once('error', erro => {
            fs.appendFileSync(preparo.log, `\nNão foi possível iniciar o componente: ${erro.message}\n`);
            if (processo === filho) processo = null;
        });
        filho.once('exit', () => { if (processo === filho) processo = null; });
    } finally { fs.closeSync(registro); }
}

export function encerrarOpenDesignWindows() {
    try { processo?.kill(); } finally { processo = null; }
}
