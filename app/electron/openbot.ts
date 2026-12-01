import { WebContentsView, session, shell, utilityProcess, type BrowserWindow, type UtilityProcess } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { integrarTema } from './tema-integrado';
import type { TemaIntegrado } from '../src/integracoes/tema';
import { criarDiretorioOpenBot, PEDIDO_MEMBROS_OPENBOT } from './openbot-membros';
import { arvoreLinux, chavePublicaDaConta, EMAIL_DONO, ehNosso, pidsComMarca, encerrarArvores, esquecerPid, gravarPid, lerPids, pastaExecucao, linhaPronto, origemConta, portasPreferidas, prepararOpenBot, publicarServidor, respostaAoFilho, sessaoDaConta, type PortasOpenBot, type PreparoOpenBot } from './openbot-runtime';
import { portaLivre } from '../servidor/plataforma/portas.mjs';
import { createInterface } from 'node:readline';
import type { Writable } from 'node:stream';
import { limparFilhosLinux, pedirSaidaServidor, rastrearFilhosLinux } from './openbot-saida';

// Portas desta sessão: as preferidas (env ou 3120/3121/3036) ou outras livres, se outro programa estiver nelas.
let portas: PortasOpenBot = portasPreferidas();
const origemOpenBot = () => origemConta(portas);

export function enderecoOpenBot(endereco: string) {
    try {
        const url = new URL(endereco);
        return url.origin === origemOpenBot() && !url.username && !url.password;
    } catch { return false; }
}

/** Só a conta local e o sinal local, ambos em 127.0.0.1: o cliente web do OpenBot não fala com mais ninguém dentro da Koema. */
export function pedidoPermitido(endereco: string) {
    try {
        const url = new URL(endereco);
        if (['data:', 'blob:', 'devtools:'].includes(url.protocol)) return true;
        if (url.hostname !== '127.0.0.1' || url.username || url.password) return false;
        return (['http:', 'ws:'].includes(url.protocol) && url.port === String(portas.conta))
            || (url.protocol === 'ws:' && url.port === String(portas.sinal));
    } catch { return false; }
}

const responde = (url: string) => fetch(url, { signal: AbortSignal.timeout(3000) }).then(r => r.ok, () => false);
const esperar = async (teste: () => Promise<boolean>, segundos: number, falha: string) => {
    for (let i = 0; i < segundos * 2; i++) { if (await teste()) return; await new Promise(r => setTimeout(r, 500)); }
    throw new Error(falha);
};

type Filho = ChildProcess | UtilityProcess;
const filhos: Filho[] = [];
let servidorPublicado: ChildProcess | null = null;
let servidorGerenciado: { filho: ChildProcess; controle: Writable } | null = null;
let fechando = false;
const exigirPartidaAberta = () => { if (fechando) throw new Error('A Koema está saindo.'); };
// pids de cada componente em ~/.koema/openbot-nl/run/<nome>.pid: a próxima Koema reconhece (e encerra) o que esta deixou
const execucao = () => pastaExecucao(os.homedir());
let marcas: string[] = [process.execPath, path.join('.koema', 'openbot-nl')];
const registrar = (filho: Filho, nome: string) => {
    filhos.push(filho);
    // o processo utilitário só tem pid depois de 'spawn'
    if (filho.pid) gravarPid(execucao(), nome, filho.pid); else (filho as UtilityProcess).once('spawn', () => gravarPid(execucao(), nome, filho.pid));
    (filho as ChildProcess).once('exit', () => {
        const i = filhos.indexOf(filho); if (i >= 0) filhos.splice(i, 1);
        if (filho === servidorPublicado) servidorPublicado = null;
        if (filho === servidorGerenciado?.filho) servidorGerenciado = null;
        esquecerPid(execucao(), nome);
    });
    return filho;
};
/** Encerra as árvores inteiras (o wrangler deixa o workerd, o OpenBot deixa o cua-driver) dos componentes registrados, só os nossos. */
function encerrarRegistrados(nomes?: string[]) {
    const alvo = lerPids(execucao()).filter(item => (!nomes || nomes.includes(item.nome)) && ehNosso(item.pid, marcas));
    encerrarArvores(alvo.map(item => item.pid));
    for (const item of lerPids(execucao())) if (!nomes || nomes.includes(item.nome)) esquecerPid(execucao(), item.nome);
}

export async function estadoOpenBot() {
    return { noAr: !!servidorPublicado && await responde(`${origemOpenBot()}/health/live`), motor: null, falta: [] as string[] };
}
const logDe = (preparo: PreparoOpenBot, nome: string) => fs.createWriteStream(path.join(preparo.logs, `${nome}.log`), { flags: 'a', mode: 0o600 });

function nodeFilho(preparo: PreparoOpenBot, args: string[], nome: string) {
    exigirPartidaAberta();
    // wrangler precisa de Node (no bun o encaminhamento do Miniflare falha); o Node é o do próprio Electron da Koema.
    const filho = utilityProcess.fork(preparo.conta.script, args, { env: preparo.conta.env, stdio: 'pipe', execArgv: ['--no-warnings'], serviceName: `OpenBot · ${nome}` });
    const log = logDe(preparo, nome);
    filho.stdout?.pipe(log); filho.stderr?.pipe(log);
    return registrar(filho, nome) as UtilityProcess;
}
function processo(preparo: PreparoOpenBot, parte: { executavel: string; args: string[]; env: NodeJS.ProcessEnv }, nome: string) {
    exigirPartidaAberta();
    const log = fs.openSync(path.join(preparo.logs, `${nome}.log`), 'a', 0o600);
    try { return registrar(spawn(parte.executavel, parte.args, { env: parte.env, stdio: ['ignore', log, log], windowsHide: true }), nome) as ChildProcess; }
    finally { fs.closeSync(log); }
}

/** Sobe o "servidor neste computador" do OpenBot e faz o que o app de mesa faria: lê a linha de pronto, registra na conta
 *  local e entrega o token de máquina pelo canal de controle; consulta o diretório da conta local quando o filho pede e mantém a loja indisponível.
 *  O host tem saída coordenada e fallback, pois EOF por si só não confirma a saída do servidor. */
async function subirServidor(preparo: PreparoOpenBot, sessao: string) {
    exigirPartidaAberta();
    const { executavel, args, env, stdio, fdControle } = preparo.servidor;
    const filho = registrar(spawn(executavel, args, { env, stdio, windowsHide: true }), 'servidor') as ChildProcess;
    const controle = filho.stdio[fdControle] as Writable | null;
    if (!controle) throw new Error('O OpenBot abriu sem o canal de controle.');
    servidorGerenciado = { filho, controle };
    const canalVigente = () => !fechando && servidorGerenciado?.filho === filho &&
        filho.exitCode === null && filho.signalCode === null && !controle.destroyed && !controle.writableEnded;
    const diretorio = criarDiretorioOpenBot({ origem: preparo.origem, sessao,
        vigente: canalVigente, escrever: linha => { controle.write(linha); } });
    controle.on('error', () => { if (!fechando) console.warn('[openbot] canal de controle indisponível'); });
    const log = logDe(preparo, 'servidor');
    filho.stderr?.pipe(log);
    await new Promise<void>((resolve, reject) => {
        const prazo = setTimeout(() => reject(new Error(`O OpenBot não ficou pronto. Veja ${preparo.logs}.`)), 120000);
        filho.once('exit', codigo => { clearTimeout(prazo); reject(new Error(`O OpenBot fechou ao abrir (código ${codigo}). Veja ${preparo.logs}.`)); });
        createInterface({ input: filho.stdout! }).on('line', async linha => {
            log.write(`${linha.startsWith('OPENBOT_LOCAL_SERVER_') ? linha.slice(0, 200) : linha}\n`);
            if (!canalVigente()) return;
            if (linha === PEDIDO_MEMBROS_OPENBOT) { await diretorio.atender(linha); return; }
            const resposta = respostaAoFilho(linha);
            if (resposta) { controle.write(resposta); return; }
            const pronto = linhaPronto(linha);
            if (!pronto) return;
            publicarServidor(pronto, sessao, fetch, preparo.origem).then(comando => {
                if (!canalVigente()) { clearTimeout(prazo); reject(new Error('O canal do OpenBot foi fechado.')); return; }
                controle.write(comando);
                diretorio.vincular(pronto);
                servidorPublicado = filho;
                clearTimeout(prazo);
                resolve();
            }, erro => { clearTimeout(prazo); reject(erro); });
        });
    });
}

let partida: Promise<void> | undefined;
/** Antes da saída da janela principal. O fallback existente continua no will-quit/exit. */
export function prepararSaidaOpenBot(): Promise<void> | null {
    fechando = true;
    const atual = servidorGerenciado;
    if (!atual || atual.filho.exitCode !== null || atual.filho.signalCode !== null) return null;
    const { filho, controle } = atual;
    if (controle.destroyed || controle.writableEnded) {
        console.info('[openbot] saída do servidor: sem-canal');
        return null;
    }
    const pid = filho.pid;
    const rastros = (() => {
        if (process.platform !== 'linux' || !pid) return [];
        try { return rastrearFilhosLinux(arvoreLinux(pid).filter(id => id !== pid)); } catch { return []; }
    })();
    return pedirSaidaServidor(filho, controle).then(async estado => {
        // Se o pai saiu, a limpeza do will-quit já não encontra os descendentes por ele.
        if (filho.exitCode !== null || filho.signalCode !== null) await limparFilhosLinux(rastros);
        console.info('[openbot] saída do servidor: ' + estado);
    });
}
/** Saída da Koema (will-quit, que o Electron também roda no SIGTERM do systemd) e saída abrupta: árvore inteira de cada filho. */
export const encerrarOpenBot = () => {
    try { encerrarRegistrados(); } catch { /* segue para os identificadores em memória */ }
    for (const filho of [...filhos].reverse()) try { filho.kill(); } catch { /* já saiu */ }
};
process.once('exit', encerrarOpenBot);
export function garantirOpenBot({ runtime, adaptador }: { runtime: string; adaptador: string }) {
    if (fechando) return Promise.reject(new Error('A Koema está saindo.'));
    partida ??= (async () => {
        if ((await estadoOpenBot()).noAr) return;
        exigirPartidaAberta();
        const pasta = path.join(os.homedir(), '.koema', 'openbot-nl');
        const lerArquivo = (nome: string) => { try { return fs.readFileSync(path.join(pasta, nome), 'utf8').trim(); } catch { return ''; } };
        // a ponte já ligou o agente (porta preferida ou outra livre, anotada em agente.porta) antes de abrir a aba
        const preferidas = portasPreferidas();
        const agente = Number(lerArquivo('agente.porta')) || preferidas.agente;
        const token = lerArquivo('agente.token');
        const modelos = await fetch(`http://127.0.0.1:${agente}/modelos`, { headers: { 'x-openbot-agent-token': token }, signal: AbortSignal.timeout(10000) })
            .then(r => r.json()).then(d => d.modelos as { id: string; nome: string }[], () => undefined);
        // conta: na porta preferida só serve a NOSSA (mesma chave pública desta casa); outro programa lá = escolhe outra porta livre
        const nossa = chavePublicaDaConta(os.homedir());
        const chaveNa = (porta: number) => fetch(`http://127.0.0.1:${porta}/.well-known/jwks.json`, { signal: AbortSignal.timeout(3000) })
            .then(r => r.json()).then(d => d?.keys?.[0]?.x as string, () => null);
        const salvas = (() => { try { return JSON.parse(lerArquivo('portas.json')) as PortasOpenBot; } catch { return null; } })();
        let contaNoAr = false, conta = preferidas.conta;
        for (const candidata of [preferidas.conta, salvas?.conta].filter((p): p is number => !!p)) {
            if (nossa && await chaveNa(candidata) === nossa) { conta = candidata; contaNoAr = true; break; }
        }
        const sinalNosso = contaNoAr && !!salvas && await responde(`http://127.0.0.1:${salvas.saudeSinal}/health/ready`);
        // o que sobrou de uma Koema anterior: conta e sinal saudáveis e nossos são reaproveitados; o resto é encerrado ANTES de
        // escolher portas (o servidor precisa de um canal de controle novo, e a migração não fica viva)
        exigirPartidaAberta();
        marcas = [process.execPath, runtime, path.join('.koema', 'openbot-nl')];
        encerrarRegistrados(['servidor', 'conta-migracao', ...(contaNoAr ? [] : ['conta']), ...(sinalNosso ? [] : ['sinal'])]);
        // servidor de uma versão anterior (modo OPENBOT_SERVER da 1.1.3, sem pid gravado): reconhecido pela pasta de dados dele
        if (process.platform === 'linux') encerrarArvores([...pidsComMarca(path.join(pasta, 'dados')),
            ...(sinalNosso ? [] : pidsComMarca(path.join(runtime, 'sinal', 'sinal.js'))), ...(contaNoAr ? [] : pidsComMarca(path.join(pasta, 'conta')))]);
        if (!contaNoAr) conta = (await portaLivre(preferidas.conta)).porta;
        let sinal = sinalNosso ? salvas!.sinal : (await portaLivre(preferidas.sinal)).porta;
        if (sinal === conta) sinal = (await portaLivre(conta + 1)).porta;
        let saudeSinal = sinalNosso ? salvas!.saudeSinal : (await portaLivre(preferidas.saudeSinal === sinal ? sinal + 1 : preferidas.saudeSinal)).porta;
        // portaLivre não reserva: as três têm de ser diferentes entre si
        while (!sinalNosso && (saudeSinal === sinal || saudeSinal === conta)) saudeSinal = (await portaLivre(saudeSinal + 1)).porta;
        exigirPartidaAberta();
        portas = { conta, sinal, saudeSinal, agente };
        fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
        fs.writeFileSync(path.join(pasta, 'portas.json'), JSON.stringify(portas), { mode: 0o600 });
        const preparo = prepararOpenBot({ runtime, adaptador, casa: os.homedir(), modelos, portas });
        if (!contaNoAr) {
            const migrar = nodeFilho(preparo, preparo.conta.migrar, 'conta-migracao');
            const codigo = await new Promise<number>(resolve => migrar.once('exit', resolve));
            if (codigo !== 0) throw new Error(`A conta local do OpenBot não preparou o banco. Veja ${preparo.logs}.`);
            nodeFilho(preparo, preparo.conta.args, 'conta');
            await esperar(() => responde(`${preparo.origem}/health/live`), 120, `A conta local do OpenBot não respondeu. Veja ${preparo.logs}.`);
        }
        if (!sinalNosso) {
            processo(preparo, preparo.sinal, 'sinal');
            await esperar(() => responde(`http://127.0.0.1:${portas.saudeSinal}/health/ready`), 30, `O sinal local do OpenBot não respondeu. Veja ${preparo.logs}.`);
        }
        await subirServidor(preparo, await sessaoDaConta(preparo.sessaoConta, fetch, undefined, preparo.origem));
    })().catch(erro => { if (!fechando) encerrarOpenBot(); throw erro; }).finally(() => { partida = undefined; });
    return partida;
}

export function cssTemaOpenBot(tema: TemaIntegrado) {
    const cor = (nome: keyof TemaIntegrado['cores'], alfa?: number) => `rgb(${tema.cores[nome]}${alfa === undefined ? '' : ` / ${alfa}`})`;
    const variaveis: Record<string, string> = {
        'bg-canvas': cor('fundo'), 'bg-native-canvas': cor('fundo'), 'bg-frame': cor('fundo'), 'bg-sheet': cor('superficie'), 'bg-sheet-inset': cor('fundo'),
        'bg-sidebar': cor('lateral'), 'bg-native-sidebar': cor('lateral'), 'bg-surface': cor('superficie'), 'bg-surface-raised': cor('elevada'),
        'bg-grouped': cor('superficie'), 'bg-control': cor('superficie'), 'bg-control-hover': cor('elevada'), 'bg-control-active': cor('elevada'),
        'tabs-bar-bg': cor('superficie'), 'tabs-pill-bg': cor('elevada'), 'bg-overlay': cor('fundo', .92), 'bg-glass': cor('superficie', .76),
        'text-primary': cor('texto'), 'text-readable': cor('texto'), 'text-secondary': cor('secundario'), 'text-muted': cor('secundario'),
        'text-dim': cor('discreto'), 'text-placeholder': cor('discreto'), 'text-grouped-secondary': cor('secundario'),
        border: cor('linha', .16), 'border-strong': cor('linha', .3), 'border-grouped': cor('linha', .16), 'border-focus': cor('destaque'),
        accent: cor('destaque'), 'accent-hover': cor('destaque'), 'accent-strong': cor('destaque'), 'accent-text': cor('destaque'),
        'accent-soft': cor('destaque', .12), 'text-on-accent': cor('sobreDestaque'),
        danger: cor('erro'), 'danger-text': cor('erro'), 'danger-soft': cor('erro', .12),
        success: cor('sucesso'), 'success-text': cor('sucesso'), 'success-soft': cor('sucesso', .12),
        warning: cor('aviso'), 'warning-text': cor('aviso'), 'warning-soft': cor('aviso', .12),
    };
    return `html:root, html:root[data-openbot-color-scheme] {
        ${Object.entries(variaveis).map(([nome, valor]) => `--openbot-${nome}: ${valor} !important;`).join('\n')}
        color-scheme: ${tema.escuro ? 'dark' : 'light'} !important;
    }
    html, body { background-color: var(--openbot-bg-canvas) !important; color: var(--openbot-text-primary) !important; }`;
}

/** Cliente web do OpenBot entra com a mesma conta local do servidor (browser-api.ts: email/start + email/verify, cookie HttpOnly). */
const ENTRAR_WEB = `(async () => {
    const h = { 'content-type': 'application/json', 'X-OpenBot-Browser': '1' };
    const sessao = await fetch('/api/browser/session', { headers: h, credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).catch(() => null);
    if (sessao && sessao.user) return 'ja';
    let inicio = {};
    // A conta local recusa um segundo código em menos de 60 s (auth-service.ts:38): o servidor acabou de entrar com o mesmo e-mail.
    for (let tentativa = 0; tentativa < 4; tentativa++) {
        const r = await fetch('/api/browser/email/start', { method: 'POST', headers: h, credentials: 'same-origin', body: JSON.stringify({ email: ${JSON.stringify(EMAIL_DONO)} }) });
        inicio = await r.json().catch(() => ({}));
        if (r.status !== 429) break;
        await new Promise(fim => setTimeout(fim, 1000 * Math.min(65, Number(inicio.retryAfterSeconds || r.headers.get('retry-after')) || 30)));
    }
    if (!inicio.challengeId || !inicio.developmentCode) return 'sem-codigo';
    const r = await fetch('/api/browser/email/verify', { method: 'POST', headers: h, credentials: 'same-origin', body: JSON.stringify({ challengeId: inicio.challengeId, code: inicio.developmentCode }) });
    return r.ok ? 'entrou' : 'recusado:' + r.status;
})()`;

/** Primeira vez, sem clique: cria o agente "Koema" e deixa o modelo dele no harness da Koema (padrão = modelo que a Koema já usa).
 *  O OpenBot 0.78 não aceita agente ACP na tela de boas-vindas (SetupProviderPicker.tsx:83): ela exige um provedor próprio já conectado.
 *  Havendo um, a Koema o usa só para passar dessa tela e troca o modelo do agente para o harness. Sem nenhum, devolve 'sem-provedor'. */
const PREPARAR_AGENTE = `(async () => {
    const espera = ms => new Promise(r => setTimeout(r, ms));
    const chave = 'koema:agente-koema-v1';
    try { if (localStorage.getItem(chave)) return 'ja'; } catch {}
    const botoes = () => [...document.querySelectorAll('button')];
    const texto = () => document.body.innerText;
    for (let i = 0; i < 40 && !/Welcome to |Create agent/.test(texto()) && !botoes().some(b => /^Agent model:/.test(b.getAttribute('aria-label') || '')); i++) await espera(500);
    if (/Welcome to /.test(texto())) { // o título leva o nome do servidor ("Welcome to Koema neste computador")
        // o servidor confere os provedores aos poucos depois de subir: espera até 2 min por um já conectado.
        // linha = maior ancestral do rádio com um rádio só; "Reconnect" = já conectado (o selo pode dizer "Update available")
        const linha = r => { let n = r; while (n.parentElement && n.parentElement.querySelectorAll('[role=radio], input[type=radio]').length === 1) n = n.parentElement; return n.textContent || ''; };
        let conectado = null;
        for (let i = 0; i < 240 && !conectado; i++) {
            // primeiro o provedor Koema ("Custom provider · 1 endpoint"), senão um já conectado
            const radios = [...document.querySelectorAll('[role=radio], input[type=radio]')];
            conectado = radios.find(r => /Custom provider[\s\S]*endpoint/.test(linha(r))) || radios.find(r => /Connected|Reconnect/.test(linha(r)));
            if (!conectado) await espera(500);
        }
        if (!conectado) return 'sem-provedor';
        conectado.click(); await espera(800);
        botoes().reverse().find(b => b.textContent.trim() === 'Continue')?.click();
        for (let i = 0; i < 20 && !/Create agent/.test(texto()); i++) await espera(500);
    }
    // Escolhe "Koema · modelo padrão do harness" no seletor do OpenBot (aba Custom). A lista do agente ACP chega depois de o
    // servidor consultar o adaptador: tenta por até 90 s, reabrindo o seletor. Fica com a última ocorrência (o agente ACP Koema).
    const rotuloModelo = () => botoes().find(b => /^Agent model:/.test(b.getAttribute('aria-label') || ''));
    const escolherKoema = async () => {
        for (let t = 0; t < 30; t++) {
            if (/^Agent model: Koema\\//.test(rotuloModelo()?.getAttribute('aria-label') || '')) return true;
            rotuloModelo()?.click(); await espera(1500);
            [...document.querySelectorAll('[role=tab]')].find(x => /^Custom/.test(x.getAttribute('aria-label') || ''))?.click(); await espera(1500);
            const opcoes = [...document.querySelectorAll('[role=dialog] [role=option]')].filter(o => /Koema · modelo padrão/.test(o.textContent));
            if (opcoes.length) { opcoes.at(-1).click(); await espera(1500); }
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await espera(1500);
        }
        return /^Agent model: Koema\\//.test(rotuloModelo()?.getAttribute('aria-label') || '');
    };
    const criar = botoes().find(b => b.textContent.trim() === 'Create agent');
    if (criar) {
        const rotulo = [...document.querySelectorAll('label')].find(l => /^Name/.test(l.textContent.trim()));
        const campo = rotulo?.control || rotulo?.querySelector('input') || document.querySelector('input[name=name]');
        if (campo) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo, 'Koema'); campo.dispatchEvent(new Event('input', { bubbles: true })); await espera(300); }
        await escolherKoema(); // já no formulário: a primeira mensagem do agente também vai para a Koema
        botoes().find(b => b.textContent.trim() === 'Create agent')?.click();
        for (let i = 0; i < 30 && !rotuloModelo(); i++) await espera(500);
    }
    if (!rotuloModelo()) return 'sem-agente';
    if (!await escolherKoema()) return 'sem-modelo-koema';
    try { localStorage.setItem(chave, new Date().toISOString()); } catch {}
    return 'pronto';
})()`;

export function criarOpenBot(janela: BrowserWindow) {
    // Partição própria, sem preload: a página do OpenBot não vê require, api, koema* nem o token da janela.
    const sessao = session.fromPartition('persist:koema-openbot-nl');
    sessao.webRequest.onBeforeRequest((detalhes, responder) => responder({ cancel: !pedidoPermitido(detalhes.url) }));
    sessao.setPermissionRequestHandler((_conteudo, permissao, responder, detalhes) => responder(
        ['clipboard-sanitized-write', 'notifications'].includes(permissao) && detalhes.isMainFrame && enderecoOpenBot(detalhes.requestingUrl)));
    sessao.setPermissionCheckHandler((_conteudo, permissao, origem) => ['clipboard-sanitized-write', 'notifications'].includes(permissao) && origem === origemOpenBot());
    const vista = new WebContentsView({ webPreferences: { session: sessao, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } });
    const conteudo = vista.webContents;
    const tema = integrarTema(conteudo, cssTemaOpenBot, 'data-openbot-color-scheme');
    const prepararInteracao = () => conteudo.insertCSS('html, body, body * { -webkit-app-region: no-drag !important; }', { cssOrigin: 'user' });
    const carregou = () => { void prepararInteracao().catch(() => {}); };
    conteudo.on('did-finish-load', carregou);
    vista.setVisible(false);
    janela.contentView.addChildView(vista);
    conteudo.setWindowOpenHandler(({ url }) => {
        if (enderecoOpenBot(url)) void conteudo.loadURL(url).catch(() => {});
        else if (url.startsWith('https://')) void shell.openExternal(url);
        return { action: 'deny' };
    });
    const navegar = (evento: Electron.Event, url: string) => { if (!enderecoOpenBot(url)) evento.preventDefault(); };
    conteudo.on('will-navigate', navegar);
    conteudo.on('will-redirect', navegar);
    conteudo.on('will-attach-webview', evento => evento.preventDefault());
    let oculto = true, bloqueado = false, agenteKoema = '';
    const visibilidade = () => { if (!conteudo.isDestroyed()) vista.setVisible(!oculto && !bloqueado); };
    return {
        conteudo,
        agenteKoema: () => agenteKoema,
        tema: tema.atualizar,
        carregar: async (endereco = `${origemOpenBot()}/app`) => {
            await conteudo.loadURL(endereco);
            const entrada = await conteudo.executeJavaScript(ENTRAR_WEB);
            if (entrada === 'entrou') await conteudo.loadURL(endereco);
            else if (entrada !== 'ja') throw new Error(`O OpenBot não abriu a sessão local (${entrada}).`);
            // Agente Koema na primeira vez; se não der, o OpenBot fica aberto como está e o motivo vai para o registro.
            agenteKoema = await conteudo.executeJavaScript(PREPARAR_AGENTE).catch((erro: Error) => `erro: ${erro.message}`);
            if (agenteKoema !== 'pronto' && agenteKoema !== 'ja') console.warn(`[openbot] agente Koema não preparado: ${agenteKoema}`);
            await prepararInteracao(); await tema.aplicar();
        },
        ocultar() { oculto = true; visibilidade(); },
        bloquear(valor: boolean) { bloqueado = valor; visibilidade(); },
        posicionar(area: { x: number; y: number; width: number; height: number; oculto?: boolean }) {
            if (conteudo.isDestroyed() || janela.isDestroyed()) return;
            const limites = janela.getContentBounds(), zoom = janela.webContents.getZoomFactor();
            const numero = (valor: unknown) => typeof valor === 'number' && Number.isFinite(valor) ? Math.round(valor * zoom) : 0;
            const esquerda = Math.max(0, Math.min(limites.width, numero(area.x))), topo = Math.max(0, Math.min(limites.height, numero(area.y)));
            const largura = Math.max(0, Math.min(limites.width - esquerda, numero(area.width))), altura = Math.max(0, Math.min(limites.height - topo, numero(area.height)));
            vista.setBounds({ x: esquerda, y: topo, width: largura, height: altura });
            oculto = !!area.oculto || largura === 0 || altura === 0;
            visibilidade();
        },
        fechar() {
            conteudo.removeListener('did-finish-load', carregou);
            tema.fechar();
            if (!janela.isDestroyed()) janela.contentView.removeChildView(vista);
            if (!conteudo.isDestroyed()) conteudo.close();
        },
    };
}
