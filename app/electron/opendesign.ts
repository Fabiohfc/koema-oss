import { WebContentsView, session, shell, type BrowserWindow } from 'electron';
import http from 'node:http';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { integrarTema, cssTemaOpenDesign } from './tema-integrado';
import { prepararOpenDesignWindows, iniciarOpenDesignWindows, finalizarOpenDesignWindows } from './opendesign-runtime';

export const ORIGEM_OPENDESIGN = 'http://127.0.0.1:7456';

export function enderecoOpenDesign(endereco: string) {
    try {
        const url = new URL(endereco);
        return url.origin === ORIGEM_OPENDESIGN && !url.username && !url.password;
    } catch { return false; }
}

async function confereMotor(): Promise<boolean> {
    return new Promise((resolve) => {
        const pedido = http.get(`${ORIGEM_OPENDESIGN}/api/health`, { timeout: 2000 }, resposta => {
            let texto = '';
            resposta.on('data', parte => {
                texto += parte;
                if (texto.length > 16384) pedido.destroy();
            });
            resposta.on('error', () => resolve(false));
            resposta.on('end', () => {
                try {
                    const estado = JSON.parse(texto);
                    resolve(resposta.statusCode === 200 && estado.ok === true && typeof estado.version === 'string' && !!estado.amrTerminalReporter);
                } catch { resolve(false); }
            });
        });
        pedido.on('timeout', () => pedido.destroy());
        pedido.on('error', () => resolve(false));
    });
}

let partida: Promise<void> | undefined;
let preparoWindows: ReturnType<typeof prepararOpenDesignWindows> | null = null;
export function garantirOpenDesign(baseKoema = 'http://127.0.0.1:3030') {
    partida ??= (async () => {
        if (await confereMotor()) {
            if (preparoWindows) await finalizarOpenDesignWindows(preparoWindows);
            return;
        }
        const preparo = process.platform === 'win32'
            ? prepararOpenDesignWindows({ resources: process.resourcesPath, casa: os.homedir(), baseKoema }) : null;
        if (preparo) { preparoWindows = preparo; iniciarOpenDesignWindows(preparo); }
        else await new Promise<void>((resolve, reject) => {
            execFile(path.join(os.homedir(), '.koema', 'bin', 'od-up'), [], { timeout: 15000 }, erro => erro ? reject(erro) : resolve());
        });
        for (let tentativa = 0; tentativa < 120; tentativa++) {
            if (await confereMotor()) {
                if (preparo) await finalizarOpenDesignWindows(preparo);
                return;
            }
            await new Promise(resolve => setTimeout(resolve, 500));
        }
        throw new Error('O OpenDesign não respondeu. Tente abrir novamente; seus projetos foram preservados.');
    })().finally(() => { partida = undefined; });
    return partida;
}

export function criarOpenDesign(janela: BrowserWindow) {
    const sessao = session.fromPartition('persist:koema-opendesign');
    sessao.setPermissionRequestHandler((_conteudo, permissao, responder, detalhes) => responder(
        permissao === 'clipboard-sanitized-write' && detalhes.isMainFrame && enderecoOpenDesign(detalhes.requestingUrl),
    ));
    sessao.setPermissionCheckHandler((_conteudo, permissao, origem) => permissao === 'clipboard-sanitized-write' && origem === ORIGEM_OPENDESIGN);
    const vista = new WebContentsView({ webPreferences: {
        session: sessao, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
    } });
    const conteudo = vista.webContents;
    const tema = integrarTema(conteudo, cssTemaOpenDesign, 'data-theme');
    const prepararInteracao = () => conteudo.insertCSS('html, body, body * { -webkit-app-region: no-drag !important; }', { cssOrigin: 'user' });
    const carregou = () => { void prepararInteracao().catch(() => {}); };
    conteudo.on('did-finish-load', carregou);
    vista.setVisible(false);
    janela.contentView.addChildView(vista);
    conteudo.setWindowOpenHandler(({ url }) => {
        if (enderecoOpenDesign(url)) void conteudo.loadURL(url).catch(() => {});
        else if (url.startsWith('https://')) void shell.openExternal(url);
        return { action: 'deny' };
    });
    const navegar = (evento: Electron.Event, url: string) => {
        if (!enderecoOpenDesign(url)) evento.preventDefault();
    };
    conteudo.on('will-navigate', navegar);
    conteudo.on('will-redirect', navegar);
    conteudo.on('will-attach-webview', evento => evento.preventDefault());
    let oculto = true;
    let bloqueado = false;
    const visibilidade = () => { if (!conteudo.isDestroyed()) vista.setVisible(!oculto && !bloqueado); };
    return {
        conteudo,
        tema: tema.atualizar,
        carregar: async () => { await conteudo.loadURL(ORIGEM_OPENDESIGN); await prepararInteracao(); await tema.aplicar(); },
        async abrirProjeto(projeto: string) {
            if (!/^kp-[a-f0-9-]{36}$/.test(projeto)) throw new Error('Projeto inválido.');
            const endereco = `${ORIGEM_OPENDESIGN}/projects/${projeto}`;
            if (!conteudo.getURL().startsWith(endereco + '/') && conteudo.getURL() !== endereco) {
                await conteudo.loadURL(endereco); await prepararInteracao(); await tema.aplicar();
            }
        },
        ocultar() { oculto = true; visibilidade(); },
        bloquear(valor: boolean) { bloqueado = valor; visibilidade(); },
        posicionar(area: { x: number; y: number; width: number; height: number; oculto?: boolean }) {
            if (conteudo.isDestroyed() || janela.isDestroyed()) return;
            const limites = janela.getContentBounds();
            const zoom = janela.webContents.getZoomFactor();
            const numero = (valor: unknown) => typeof valor === 'number' && Number.isFinite(valor) ? Math.round(valor * zoom) : 0;
            const esquerda = Math.max(0, Math.min(limites.width, numero(area.x)));
            const topo = Math.max(0, Math.min(limites.height, numero(area.y)));
            const largura = Math.max(0, Math.min(limites.width - esquerda, numero(area.width)));
            const altura = Math.max(0, Math.min(limites.height - topo, numero(area.height)));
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
