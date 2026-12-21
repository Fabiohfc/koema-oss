import { app, BrowserWindow, WebContentsView, session, ipcMain, screen, globalShortcut, desktopCapturer, shell, Tray, Menu, nativeImage, utilityProcess, safeStorage, dialog, Notification } from 'electron';
import { avisaCartao } from './atencao';
import { encaixarJanela, numeroJanela } from './janela';
import { criarVista } from '../servidor/modulos/desktop.cjs';
import { portaLivre } from '../servidor/plataforma/portas.mjs';
import { decideConvivencia, ROTA_IDENTIDADE, FRASE_OUTRO_KOEMA } from '../servidor/plataforma/identidade.mjs';
import { decidir } from '../servidor/plataforma/partida.mjs';
import fs from 'fs';
import { consultaMonitor, displayLocal, opcoesMonitores, pngX11, salvarMonitor } from './captura-monitor';
import os from 'os';
import crypto from 'crypto';
import http from 'http';
import { spawn, type ChildProcess } from 'child_process';
import type { Writable } from 'stream';
import path from 'path';
import { getLemonadeStatus, loadLemonadeModel, unloadLemonadeModels } from './lemonade';
import { estadoAutostart, gravaAutostart } from './autostart';
import { criarVinculosAgenda, type VinculoAgenda } from './vinculo-agenda';
import { criarOpenDesign, garantirOpenDesign } from './opendesign';
import { encerrarOpenDesignWindows } from './opendesign-runtime';
import { criarOpenBot, estadoOpenBot, garantirOpenBot, encerrarOpenBot, prepararSaidaOpenBot } from './openbot';
import { criarPortaoSaidaOpenBot } from './openbot-saida';
import { validarTemaIntegrado, type TemaIntegrado } from '../src/integracoes/tema';
import { registrarSelecaoPasta } from './estudio-selecao-pasta';

// Onda 18g (P1-1): o processo principal guarda a chave de confirmação na memória; ele recusa subir com depuração ou anexação. As fuses
// do empacotamento (package.json › build.electronFuses) já desligam --inspect, NODE_OPTIONS e ELECTRON_RUN_AS_NODE no binário; isto é a
// segunda trava (vale também fora do pacote) e tira as chaves de depuração remota do Chromium.
const DEPURA = /^--(inspect(-brk|-port|-publish-uid|-wait)?|remote-debugging-(port|pipe|address)|debug(-brk|-port)?|js-flags)(=|$)/;
if ([...process.execArgv, ...process.argv.slice(1)].some((a) => DEPURA.test(a)) || process.env.ELECTRON_RUN_AS_NODE || process.env.NODE_OPTIONS
    || ['remote-debugging-port', 'remote-debugging-pipe', 'inspect', 'inspect-brk', 'js-flags'].some((c) => app.commandLine.hasSwitch(c))) {
    console.error('Koema: recusado subir com depuração/anexação ligada');
    app.exit(1);
}
// Onda 19e: o nome visível do app passou a ser "Koema". A pasta de dados do Electron era, por engano, a de uma versão mais antiga do
// produto (nome composto abaixo), visível em disco e sem relação com o nome de hoje. Onda 26b (defeito 6): a pasta passa a se chamar
// "Koema" também em disco; quem já tinha a pasta antiga é migrado (move de verdade) na primeira abertura, sem perder janela.json, perfil
// nem registros. Se mover falhar (pasta em uso, outro disco), fica na antiga mesma — nunca perde dado.
// O nome antigo é montado em duas partes de propósito: o texto antigo inteiro não pode aparecer em lugar nenhum do app (há teste).
app.setName('Koema');
if (process.platform === 'win32') app.setAppUserModelId('com.koema.canvas');
{
    const appData = app.getPath('appData');
    const pastaAntiga = path.join(appData, ['Koema', 'Canvas'].join(' '));
    const pastaNova = path.join(appData, 'Koema');
    if (fs.existsSync(pastaAntiga) && !fs.existsSync(pastaNova)) {
        try { fs.renameSync(pastaAntiga, pastaNova); } catch { /* disco diferente ou pasta em uso: segue na antiga, sem perder dado */ }
    }
    app.setPath('userData', fs.existsSync(pastaAntiga) && !fs.existsSync(pastaNova) ? pastaAntiga : pastaNova);
}
// Ícone do app (o avatar da Koema): no pacote vem em resources/; no desenvolvimento, de build/icons.
const icone = (arquivo: string) => (app.isPackaged ? path.join(process.resourcesPath, 'icones', arquivo) : path.join(__dirname, '..', 'build', 'icons', arquivo));
let mainWindow: BrowserWindow | null = null;
let configWindow: BrowserWindow | null = null; // Configurações em janela separada: uma só; fechar fecha de verdade
let tray: Tray | null = null;
let quitting = false;
const hasSingleInstanceLock = app.requestSingleInstanceLock();
// v2: a janela carrega a ponte da interface (servidor/koema-ui.mjs, serviço koema-ui), que serve o build novo,
// responde /api/k/* e repassa o resto ao gateway :3000. O nome da constante ficou para não mexer no resto do arquivo.
const GATEWAY_ORIGIN = 'http://127.0.0.1:3030';
// Ensaio: KOEMA_CANVAS_PORTA aponta a janela para outra ponte local (só a porta muda; o endereço é sempre 127.0.0.1).
// Onda 19e: deixou de ser constante. Se a porta de sempre estiver com outro programa, o app escolhe outra livre ao subir a ponte.
let ORIGEM = /^\d{4,5}$/.test(process.env.KOEMA_CANVAS_PORTA || '') ? `http://127.0.0.1:${process.env.KOEMA_CANVAS_PORTA}` : GATEWAY_ORIGIN;
// Fundo da janela antes do app pintar: os mesmos valores de --k-bg em src/tokens.css (escuro e claro).
const FUNDO = { escuro: '#191a1d', claro: '#ffffff' };
const MIN_W = 420, MIN_H = 480;

// Tamanho, posição e tema da última vez (userData/janela.json). Arquivo ausente ou torto = padrão.
// fecharMinimiza (onda 18d): mora aqui, e não só no navegador, porque vale antes de a interface carregar (e se ela não carregar)
type Guardado = { width?: number; height?: number; x?: number; y?: number; max?: boolean; claro?: boolean; fecharMinimiza?: boolean };
const arqJanela = () => path.join(app.getPath('userData'), 'janela.json');
let guardado: Guardado = {};
let gravando: NodeJS.Timeout | null = null;
function guardaJanela(mais: Guardado = {}) {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    guardado = { ...guardado, ...mainWindow.getNormalBounds(), max: mainWindow.isMaximized(), ...mais };
    try { fs.writeFileSync(arqJanela(), JSON.stringify(guardado)); } catch (e) { log(`janela.json não gravado: ${e}`); }
}
const guardaLogo = () => { if (gravando) clearTimeout(gravando); gravando = setTimeout(() => guardaJanela(), 400); };

function log(message: string) {
    const line = `${new Date().toISOString()} ${message}\n`;
    try {
        fs.mkdirSync(app.getPath('logs'), { recursive: true });
        fs.appendFileSync(path.join(app.getPath('logs'), 'koema-canvas.log'), line);
    } catch {
        console.log(line.trim());
    }
}

function rendererUrlIsTrusted(rawUrl: string) {
    const url = new URL(rawUrl);
    if (!app.isPackaged) return url.origin === 'http://localhost:5176';
    return url.origin === ORIGEM && url.pathname === '/';
}

function trustedRenderer(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
    const dona = [mainWindow, configWindow].find((w) => w && !w.isDestroyed() && event.sender === w.webContents);
    if (!dona || !event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
        throw new Error('IPC rejeitado');
    }
    if (!rendererUrlIsTrusted(event.senderFrame.url)) throw new Error('Origem IPC rejeitada');
    return dona;
}

type CanalCicloAgenda = (acao: 'registrar' | 'revogar', id: string) => Promise<boolean>;
let canalCicloAgenda: CanalCicloAgenda | null = null;
const registrosAgenda = new WeakMap<VinculoAgenda, { canal: CanalCicloAgenda; pronto: Promise<boolean> }>();
const vinculosAgenda = criarVinculosAgenda(vinculo => {
    const registrado = registrosAgenda.get(vinculo);
    registrosAgenda.delete(vinculo);
    if (registrado) void registrado.canal('revogar', vinculo.id);
});

// O que toda janela do app tem em comum: sem barra de menu, links externos no navegador, menu do botão direito, navegação presa à ponte.
function preparaJanela(w: BrowserWindow) {
    w.setMenuBarVisibility(false);
    const dono = w.webContents.id;
    w.webContents.on('did-start-navigation', (e) => {
        if (e.isMainFrame && !e.isSameDocument) vinculosAgenda.invalidar(w);
    });
    w.webContents.on('render-process-gone', () => vinculosAgenda.invalidar(w));
    w.once('closed', () => {
        vinculosAgenda.invalidar(w);
        vistasOpenDesign.get(dono)?.host.fechar(); vistasOpenDesign.delete(dono); pedidosOpenDesign.delete(dono);
        vistasOpenBot.get(dono)?.host.fechar(); vistasOpenBot.delete(dono); pedidosOpenBot.delete(dono);
        temasIntegrados.delete(dono);
        fecharModulo(dono); dialogosModulos.delete(dono); segredos.delete(dono);
        for (const v of vistasModulos.values()) v.host.bloquear(dialogosModulos.size > 0);
        for (const vista of vistasOpenDesign.values()) vista.host.bloquear(dialogosModulos.size > 0);
        for (const vista of vistasOpenBot.values()) vista.host.bloquear(dialogosModulos.size > 0);
    });
    const avisaMax = () => { if (!w.isDestroyed()) w.webContents.send('janela:maximizada', w.isMaximized()); };
    w.on('maximize', avisaMax);
    w.on('unmaximize', avisaMax);
    w.webContents.setWindowOpenHandler(({ url }) => {
        if (url.startsWith('https://')) shell.openExternal(url);
        return { action: 'deny' };
    });
    // Botão direito: menu do sistema com o que cabe no ponto clicado (copiar seleção; recortar e colar em campo de texto).
    w.webContents.on('context-menu', (_e, p) => {
        const itens: Electron.MenuItemConstructorOptions[] = [];
        if (p.isEditable) itens.push({ role: 'cut', label: 'Recortar', enabled: p.editFlags.canCut }, { role: 'copy', label: 'Copiar', enabled: p.editFlags.canCopy }, { role: 'paste', label: 'Colar', enabled: p.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll', label: 'Selecionar tudo' });
        else if (p.selectionText.trim()) itens.push({ role: 'copy', label: 'Copiar' });
        if (itens.length) Menu.buildFromTemplate(itens).popup({ window: w });
    });
    w.webContents.on('will-navigate', (event, url) => {
        if (!rendererUrlIsTrusted(url)) event.preventDefault();
    });
}

// Configurações numa segunda janela, menor, com a mesma moldura própria. Já aberta: vem para a frente na seção pedida.
function abreConfig(secao: string) {
    const url = `${app.isPackaged ? ORIGEM : 'http://localhost:5176'}/?janela=config#/config/${secao}`;
    if (configWindow && !configWindow.isDestroyed()) {
        configWindow.loadURL(url); // só o trecho depois de # muda: a página não recarrega, troca de seção
        if (configWindow.isMinimized()) configWindow.restore();
        configWindow.show(); configWindow.focus();
        return;
    }
    const area = (mainWindow && !mainWindow.isDestroyed() ? screen.getDisplayMatching(mainWindow.getBounds()) : screen.getPrimaryDisplay()).workArea;
    configWindow = new BrowserWindow({
        width: Math.min(900, area.width), height: Math.min(640, area.height), minWidth: Math.min(560, area.width), minHeight: Math.min(420, area.height),
        webPreferences: { preload: path.join(__dirname, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true },
        frame: false, backgroundColor: guardado.claro ? FUNDO.claro : FUNDO.escuro, show: false, title: 'Configurações', icon: icone('256x256.png'),
    });
    preparaJanela(configWindow);
    configWindow.loadURL(url);
    configWindow.once('ready-to-show', () => { configWindow?.show(); configWindow?.focus(); });
    configWindow.on('closed', () => { configWindow = null; if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('janela:config', false); });
    mainWindow?.webContents.send('janela:config', true);
    log(`janela de configurações aberta (${secao})`);
}

function createWindow() {
    try { guardado = JSON.parse(fs.readFileSync(arqJanela(), 'utf8')) || {}; } catch { guardado = {}; }
    const gx = numeroJanela(guardado.x), gy = numeroJanela(guardado.y);
    const area = (gx != null && gy != null ? screen.getDisplayMatching({ x: gx, y: gy,
        width: Math.max(1, numeroJanela(guardado.width) ?? 1280), height: Math.max(1, numeroJanela(guardado.height) ?? 820) }) : screen.getPrimaryDisplay()).workArea;

    mainWindow = new BrowserWindow({
        ...encaixarJanela(guardado, area, { width: MIN_W, height: MIN_H }),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
        },
        // Sem moldura do sistema: a faixa do topo é do app (arrastável por -webkit-app-region) e os botões de janela são dele.
        frame: false,
        backgroundColor: guardado.claro ? FUNDO.claro : FUNDO.escuro,
        transparent: false,
        alwaysOnTop: false,
        show: false, // Don't show until ready
        skipTaskbar: false,
        title: 'Koema',
        icon: icone('256x256.png'),
    });
    preparaJanela(mainWindow);
    if (guardado.max) mainWindow.maximize();
    mainWindow.on('maximize', guardaLogo);
    mainWindow.on('unmaximize', guardaLogo);
    mainWindow.on('resize', guardaLogo);
    mainWindow.on('move', guardaLogo);

    // A interface vem da ponte local. Se ela não responder, a janela (que não tem moldura do sistema) mostra um aviso
    // arrastável em vez de um retângulo vazio, e tenta de novo sozinha a cada 3 s.
    mainWindow.webContents.on('did-fail-load', (_e, codigo, _desc, url, noQuadroPrincipal) => {
        if (!noQuadroPrincipal || codigo === -3 || !url.startsWith(ORIGEM)) return; // -3 = carga cancelada por outra navegação
        log(`interface não carregou (${codigo}); nova tentativa em 3 s`);
        const fundo = guardado.claro ? FUNDO.claro : FUNDO.escuro, texto = guardado.claro ? '#0f1115' : '#f5f5f7';
        mainWindow?.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<title>Koema</title><body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:${fundo};color:${texto};font:14px system-ui,sans-serif;-webkit-app-region:drag;user-select:none;cursor:default"><b>A Koema não conseguiu abrir a interface</b><span style="opacity:.7">O serviço local não respondeu. Tentando de novo a cada 3 segundos…</span><span style="opacity:.5;font-size:12px">Para fechar: ícone da bandeja ou Alt+F4.</span></body>`));
        setTimeout(() => { void carregaOrigemConferida(); }, 3000);
    });
    // Load the React app
    if (!app.isPackaged) {
        mainWindow.loadURL('http://localhost:5176');
        // Open the DevTools if needed: mainWindow.webContents.openDevTools({ mode: 'detach' });
    } else {
        mainWindow.loadURL(ORIGEM);
    }

    mainWindow.once('ready-to-show', () => {
        mainWindow?.show();
        mainWindow?.focus();
    });
    // Onda 19e · conferência do pacote sem tela (máquina sem Xvfb): KOEMA_CANVAS_PRINT=<caminho absoluto>.png faz a janela gravar um retrato
    // de si mesma alguns segundos depois de carregar. Só grava nesse arquivo; sem a variável, nada acontece.
    const print = process.env.KOEMA_CANVAS_PRINT || '';
    if (path.isAbsolute(print) && print.endsWith('.png')) mainWindow.webContents.once('did-finish-load', () => setTimeout(() => {
        mainWindow?.webContents.capturePage().then((img) => { fs.writeFileSync(print, img.toPNG()); log(`retrato da janela gravado em ${print}`); }).catch((e) => log(`retrato não gravado: ${e}`));
    }, Number(process.env.KOEMA_CANVAS_PRINT_MS) || 6000));
    mainWindow.on('close', (event) => {
        guardaJanela();
        if (quitting) return;
        // Configurações › Comportamento do app › "Fechar minimiza" (padrão ligado): esconde na bandeja; desligado: fechar encerra o app
        if (guardado.fecharMinimiza !== false) {
            event.preventDefault();
            mainWindow?.hide();
            log('window hidden; service remains resident');
        } else {
            quitting = true;
            log('janela fechada com "Fechar minimiza" desligado: o app encerra');
            setImmediate(() => app.quit());
        }
    });
}

function toggleWindow() {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) {
        mainWindow.hide();
    } else {
        mainWindow.show();
        mainWindow.focus();
    }
}

if (!hasSingleInstanceLock) {
    app.quit();
}

app.on('second-instance', () => {
    mainWindow?.show();
    mainWindow?.focus();
});

if (hasSingleInstanceLock) app.whenReady().then(async () => {
    // Sem barra de menu à vista; o menu fica só para manter os atalhos (copiar, colar, desfazer, recarregar, zoom).
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu' }, { role: 'viewMenu' }]));
    await sobePonteFilha(); // onda 18h: a chave do app só existe se a ponte for filha deste processo
    createWindow();
    // Bandeja: o recorte fechado do avatar (rosto e flor), que é o que se lê em tamanho pequeno. 32 px no arquivo; o sistema reduz.
    // Sem tela (conferência do pacote com --ozone-platform=headless) não há bandeja: criar uma derruba o processo dentro do GTK.
    if (app.commandLine.getSwitchValue('ozone-platform') === 'headless') { log('sem tela: bandeja e atalho global não são criados'); return; }
    tray = new Tray(nativeImage.createFromPath(icone('32x32.png')));
    tray.setToolTip('Koema');
    tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Abrir a Koema', click: () => toggleWindow() },
        { type: 'separator' },
        {
            label: 'Sair',
            click: () => {
                quitting = true;
                app.quit();
            },
        },
    ]));
    tray.on('double-click', () => toggleWindow());
    log('tray service started');

    // Register Global Shortcut (e.g., CommandOrControl+Shift+Space)
    globalShortcut.register('CommandOrControl+Shift+Space', () => {
        toggleWindow();
    });

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    // Resident service: quitting is explicit from the tray menu.
});

// Pedido de saída (SIGTERM do systemd, "Sair" da bandeja): sem isto o `close` da janela cancelava a saída e o
// serviço só morria no tempo limite do systemd (45 s), na troca e na volta.
const portaoSaidaOpenBot = criarPortaoSaidaOpenBot(prepararSaidaOpenBot, () => app.quit());
app.on('before-quit', (evento) => { quitting = true; portaoSaidaOpenBot(evento); });

app.on('will-quit', () => {
    quitting = true;
    globalShortcut.unregisterAll();
    tray?.destroy();
    log('tray service stopped');
});

// IPC Communication with React
ipcMain.on('hide-window', (event) => {
    trustedRenderer(event);
    mainWindow?.hide();
});

const estadoCartao = { avisado: false }; // shortcut: um estado para o app inteiro; janela de configurações não tem cartão
// Botões de janela da faixa do topo. Fechar esconde para a bandeja (o `close` acima cuida disso).
ipcMain.on('janela', (event, acao: unknown) => {
    // Vale para a janela que pediu (a principal ou a das configurações). Fechar a principal esconde para a bandeja; a das configurações fecha.
    const w = trustedRenderer(event);
    if (acao === 'minimizar') w.minimize();
    else if (acao === 'maximizar') { if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
    else if (acao === 'fechar') w.close();
    else if (acao === 'escuro' || acao === 'claro') { w.setBackgroundColor(FUNDO[acao]); if (w === mainWindow) guardaJanela({ claro: acao === 'claro' }); else guardado.claro = acao === 'claro'; }
    else if (typeof acao === 'string' && /^config:[a-z]{1,20}$/.test(acao)) abreConfig(acao.slice(7));
    else if (acao === 'cartao:pendente' || acao === 'cartao:livre') avisaCartao(w, acao === 'cartao:pendente', Notification, estadoCartao);
});
// Onda 18f/18g/18h (P1-1/P1-3) · confirmação com gesto humano. O token da sessão está no HTML (qualquer processo local o lê), então a ponte
// só libera uma confirmação com a chave do app. Onda 18h: a chave NÃO passa mais por socket (a 6ª auditoria roubou a do socket com
// connect + fork + exec do executável do app). Este processo sorteia a chave, sobe a ponte como FILHA e entrega a chave por um pipe
// herdado (fd 3, KOEMA_UI_CHAVE_FD); ninguém mais pode pedi-la. Ponte já no ar que não é filha deste processo (unidade systemd, terminal)
// não tem chave: liberar é recusado e a tela diz o porquê. Ela só é usada quando: (1) o pedido veio do preload desta janela com o segredo
// da janela; (2) a janela está em foco; (3) o preload viu ativação de usuário (clique real). Limite honesto: um processo do mesmo usuário
// com ptrace (kernel.yama.ptrace_scope=0) lê a memória deste processo ou da ponte; quem troca o app.asar troca este código.
let chaveApp = '';
// Onda 19e · a ponte vem DENTRO do app (resources/servidor) e sobe com o próprio Electron, como processo utilitário: não depende de Node
// instalado, de serviço do sistema nem de pasta de instalação. Processo utilitário não herda descritor extra, então nesse caminho a chave
// vai pelo canal privado entre pai e filho (postMessage → process.parentPort), que nenhum outro processo consegue abrir. O caminho antigo
// (Node de fora + pipe herdado no fd 3) continua valendo quando KOEMA_PONTE_NODE é informado (ensaio e desenvolvimento).
// A porta: a de sempre (ou a fixada na tela Saúde); se outro programa estiver nela, a próxima livre. Ponte da Koema já no ar nessa porta
// (o serviço do sistema, no computador do dono) continua sendo usada como antes, sem chave.
type Filha = { kill: () => boolean; pid?: number };
let ponteFilha: Filha | null = null;
const SCRIPT_PONTE = process.env.KOEMA_PONTE_SCRIPT || path.join(process.resourcesPath, 'servidor', 'koema-ui.mjs');
const ENTRADA_PONTE = path.join(path.dirname(SCRIPT_PONTE), 'plataforma', 'entrada_app.mjs');
const NODE_PONTE = process.env.KOEMA_PONTE_NODE || '';
// D608 · camada 3 de proteção: antes de subir a ponte, confere o sha256 dela (e de tudo que ela carrega em tempo de
// execução) contra o manifesto gravado DENTRO do app.asar no empacotamento (dist-electron/integridade.json — ver
// scripts/protecao/gerar_manifesto_hash.mjs). Build de desenvolvimento (sem manifesto, "npm run build" comum) não
// tem essa checagem: o comportamento de hoje continua igual. O que isto NÃO impede, com franqueza: quem troca o
// app.asar inteiro troca o verificador junto (ver RELATORIO.md, camada 3, para o que mitiga isso).
function confereIntegridadeDaPonte(scriptPonte: string): boolean {
    let manifesto: { algoritmo?: string; arquivos?: Record<string, string> } | null = null;
    try { manifesto = JSON.parse(fs.readFileSync(path.join(__dirname, 'integridade.json'), 'utf8')); }
    catch { return true; } // sem manifesto embutido: build sem camada 3 (desenvolvimento)
    if (!manifesto || manifesto.algoritmo !== 'sha256' || !manifesto.arquivos) return true;
    const raiz = path.dirname(scriptPonte);
    for (const [rel, esperado] of Object.entries(manifesto.arquivos)) {
        let real: string;
        try { real = crypto.createHash('sha256').update(fs.readFileSync(path.join(raiz, ...rel.split('/')))).digest('hex'); }
        catch { return false; } // arquivo do manifesto sumiu da pasta protegida
        if (real !== esperado) return false;
    }
    return true;
}
const SEM_PONTE_FILHA = 'confirmação forte exige a ponte que o próprio app sobe: a ponte no ar foi iniciada fora do app (serviço do sistema). Para confirmar por aqui, pare o serviço koema-ui e abra o app de novo.';
/** 'koema' = a ponte da Koema responde ali; 'outro' = outro programa responde; 'nada' = ninguém escuta. */
const quemResponde = () => new Promise<'koema' | 'outro' | 'nada'>((ok) => {
    const q = http.get(`${ORIGEM}/`, { timeout: 1500 }, (r) => { let t = ''; r.setEncoding('utf8'); r.on('data', (d) => { if (t.length < 4000) t += d; }); r.on('end', () => ok(/name="koema-token"/.test(t) ? 'koema' : 'outro')); r.on('error', () => ok('outro')); });
    q.on('error', () => ok('nada')); q.on('timeout', () => { q.destroy(); ok('outro'); });
});
/** r24 (B): o aperto de mão do servidor na porta (versão do app e id da partida). null = ninguém, outro programa ou servidor antigo sem a rota. */
const identidadeNaPorta = () => new Promise<{ app?: string; versao_app?: string | null; instancia?: string } | null>((ok) => {
    const q = http.get(`${ORIGEM}${ROTA_IDENTIDADE}`, { timeout: 1500 }, (r) => { let t = ''; r.setEncoding('utf8'); r.on('data', (d) => { if (t.length < 2000) t += d; });
        r.on('end', () => { try { ok(r.statusCode === 200 ? JSON.parse(t) : null); } catch { ok(null); } }); r.on('error', () => ok(null)); });
    q.on('error', () => ok(null)); q.on('timeout', () => { q.destroy(); ok(null); });
});
let instanciaNossa = '';
const paginaOutroKoema = () => 'data:text/html;charset=utf-8,' + encodeURIComponent(`<title>Koema</title><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;font:16px system-ui;background:#0f1115;color:#f5f5f7;-webkit-app-region:drag"><p style="max-width:28em;text-align:center">${FRASE_OUTRO_KOEMA}</p>`);
/** r24 (B): só abre a janela no servidor que ESTE app subiu; se outro Koema tomou a porta, diz a frase de leigo em vez de funcionar pela metade. */
async function carregaOrigemConferida() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (instanciaNossa && (await identidadeNaPorta())?.instancia !== instanciaNossa) { log('a porta responde com outro Koema (instância diferente): a janela não foi aberta nele'); void mainWindow.loadURL(paginaOutroKoema()); return; }
    void mainWindow.loadURL(ORIGEM);
}
async function sobePonteFilha() {
    if (!app.isPackaged && !process.env.KOEMA_PONTE_SCRIPT) return; // desenvolvimento: a ponte é a do terminal (sem chave)
    if (!process.env.KOEMA_CANVAS_PORTA) { // a porta fixada na tela Saúde (<dados>/porta.json), se houver
        try { const p = JSON.parse(fs.readFileSync(path.join(decidir().dados, 'porta.json'), 'utf8')).porta; if (Number.isInteger(p) && p > 1023 && p < 65536) ORIGEM = `http://127.0.0.1:${p}`; } catch { /* sem arquivo: a de sempre */ }
    }
    const quem = await quemResponde();
    // r24 (B): um Koema na porta só é aproveitado se for da MESMA versão (o serviço do próprio computador). De outra versão, ou antigo sem aperto de mão
    // (foi o caso do servidor de teste que ficou vivo no maquina-b), é ignorado: o app sobe o seu na próxima porta livre.
    const convivencia = decideConvivencia({ quemResponde: quem, resposta: quem === 'koema' ? await identidadeNaPorta() : null, versaoApp: app.getVersion() });
    if (convivencia === 'usar_este') { log('ponte já no ar (mesma versão) e não é filha deste app: confirmação forte fica recusada'); return; }
    if (quem === 'koema') log('há outro Koema (de outra versão ou antigo) na porta de sempre: o app sobe o seu em outra porta');
    if (!fs.existsSync(SCRIPT_PONTE)) { log(`ponte filha não subiu: falta ${SCRIPT_PONTE}`); return; }
    if (!confereIntegridadeDaPonte(SCRIPT_PONTE)) {
        log('ponte filha não subiu: integridade do pacote protegido não bateu com o manifesto');
        dialog.showErrorBox('Koema', 'O Koema foi alterado e não vai abrir. Instale de novo.');
        app.exit(1);
        return;
    }
    const { porta, preferida } = await portaLivre(Number(new URL(ORIGEM).port) || 3030);
    if (!preferida) log(`a porta de sempre está ocupada por outro programa: o app usa a ${porta}`);
    ORIGEM = `http://127.0.0.1:${porta}`;
    const chave = crypto.randomBytes(32).toString('hex');
    // retomada 18/11: no pacote o package.json mora dentro do app.asar; a ponte não o acha e "Sobre" dizia "Versão null"
    instanciaNossa = crypto.randomBytes(16).toString('hex');
    const env: NodeJS.ProcessEnv = { ...process.env, KOEMA_UI_PORT: String(porta), KOEMA_APP_VERSAO: app.getVersion(), KOEMA_UI_INSTANCIA: instanciaNossa,
        ...(process.platform === 'win32' ? { KOEMA_ASSINATURAS_LOG: path.join(app.getPath('appData'), 'Koema', 'logs', 'assinaturas.log') } : {}) };
    delete env.NODE_OPTIONS; delete env.ELECTRON_RUN_AS_NODE; delete env.KOEMA_UI_CHAVE_FD;
    fs.mkdirSync(app.getPath('logs'), { recursive: true });
    const arqLog = path.join(app.getPath('logs'), 'ponte.log');
    const saiu = (f: Filha, c: number | null) => {
        log(`ponte filha saiu (${c})`); if (ponteFilha !== f) return;
        ponteFilha = null; chaveApp = ''; canalCicloAgenda = null;
        // 75 = a tela Saúde pediu "reiniciar o serviço": sobe de novo e recarrega a janela
        if (c === 75 && !quitting) void sobePonteFilha().then(() => carregaOrigemConferida());
    };
    let f: Filha;
    if (NODE_PONTE) {
        const saida = fs.openSync(arqLog, 'a');
        const n: ChildProcess = spawn(NODE_PONTE, [SCRIPT_PONTE], { env: { ...env, KOEMA_UI_CHAVE_FD: '3' }, stdio: ['ignore', saida, saida, 'pipe'] });
        fs.closeSync(saida);
        (n.stdio[3] as Writable).on('error', (e) => log(`pipe da chave: ${e.message}`)).end(`${chave}\n`);
        n.on('exit', (c) => saiu(n, c)); f = n;
    } else {
        const u = utilityProcess.fork(ENTRADA_PONTE, [], { env, stdio: ['ignore', 'pipe', 'pipe'], serviceName: 'Koema (serviço local)' });
        const registro = fs.createWriteStream(arqLog, { flags: 'a' });
        u.stdout?.pipe(registro, { end: false }); u.stderr?.pipe(registro, { end: false });
        let ordem = 0;
        const pendentes = new Map<number, (ok: boolean) => void>();
        canalCicloAgenda = (acao, id) => new Promise(ok => {
            const n = ++ordem;
            const timer = setTimeout(() => responde(false), 4000);
            const responde = (resultado: boolean) => { clearTimeout(timer); pendentes.delete(n); ok(resultado); };
            pendentes.set(n, responde);
            try { u.postMessage({ agendaCiclo: { acao, id, ordem: n } }); } catch { responde(false); }
        });
        u.on('message', (mensagem: { agendaCiclo?: { ordem: number; ok: boolean } }) => {
            const d = mensagem?.agendaCiclo;
            if (d && Number.isSafeInteger(d.ordem)) pendentes.get(d.ordem)?.(d.ok === true);
        });
        // Canal privado da utilityProcess. Nada acessível ao renderer ou por HTTP.
        u.on('message', (m: { chaveFonte?: { id: number; acao: string; valor: string } }) => {
            const d = m?.chaveFonte;
            if (!d || !Number.isSafeInteger(d.id) || typeof d.valor !== 'string' || d.valor.length > 8192) return;
            let valor: string | null = null;
            try {
                if (safeStorage.isEncryptionAvailable() &&
                    (process.platform !== 'linux' || !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend()))) {
                    if (d.acao === 'cifrar') valor = safeStorage.encryptString(d.valor).toString('base64');
                    else if (d.acao === 'decifrar') valor = safeStorage.decryptString(Buffer.from(d.valor, 'base64'));
                }
            } catch { /* sem proteção: falha fechada, sem registrar entrada ou erro */ }
            try { u.postMessage({ chaveFonte: { id: d.id, valor } }); } catch { /* filha encerrou */ }
        });
        u.once('exit', () => { for (const responde of pendentes.values()) responde(false); });
        u.once('spawn', () => u.postMessage({ chave }));
        u.on('exit', (c) => { registro.end(); saiu(u, c); }); f = u;
    }
    ponteFilha = f; chaveApp = chave;
    for (let i = 0; i < 100 && ponteFilha === f && (await identidadeNaPorta())?.instancia !== instanciaNossa; i++) await new Promise((ok) => setTimeout(ok, 200));
    log(ponteFilha === f ? `ponte filha no ar (pid ${f.pid}, porta ${porta})` : 'ponte filha não ficou no ar: veja ponte.log');
}
app.on('will-quit', () => { try { ponteFilha?.kill(); encerrarOpenDesignWindows(); encerrarOpenBot(); } catch { /* já saiu */ } });
const segredos = new Map<number, string>(); // webContents.id → segredo da janela
// Uma vista por janela. O módulo não recebe o preload da janela nem consegue chamar seus canais.
type VistaModulo = Awaited<ReturnType<typeof criarVista>>;
const vistasModulos = new Map<number, { id: string; host: VistaModulo; nome: string; versao: string; pedidos: number[] }>();
const geracoesModulos = new Map<number, string>();
const dialogosModulos = new Set<number>();
const vistasOpenDesign = new Map<number, { id: string; host: ReturnType<typeof criarOpenDesign> }>();
const pedidosOpenDesign = new Map<number, string>();
const temasIntegrados = new Map<number, TemaIntegrado>();
ipcMain.handle('opendesign:tema', async (event, entrada) => {
    trustedRenderer(event);
    const tema = validarTemaIntegrado(entrada);
    temasIntegrados.set(event.sender.id, tema);
    await vistasOpenDesign.get(event.sender.id)?.host.tema(tema);
});
ipcMain.handle('opendesign:abrir', async (event, id, projeto) => {
    const janela = trustedRenderer(event), dono = event.sender.id;
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) return { erro: 'Pedido inválido.' };
    if (projeto !== undefined && (typeof projeto !== 'string' || !/^kp-[a-f0-9-]{36}$/.test(projeto))) return { erro: 'Projeto inválido.' };
    pedidosOpenDesign.set(dono, id);
    try {
        await garantirOpenDesign(ORIGEM);
        if (janela.isDestroyed() || pedidosOpenDesign.get(dono) !== id) return {};
        let atual = vistasOpenDesign.get(dono);
        if (!atual || atual.host.conteudo.isDestroyed()) {
            atual = { id, host: criarOpenDesign(janela) };
            vistasOpenDesign.set(dono, atual);
            const tema = temasIntegrados.get(dono);
            if (tema) await atual.host.tema(tema);
            await atual.host.carregar();
        }
        if (pedidosOpenDesign.get(dono) !== id) return {};
        if (projeto) await atual.host.abrirProjeto(projeto);
        atual.id = id;
        atual.host.bloquear(dialogosModulos.size > 0);
        return {};
    } catch (erro) {
        const atual = vistasOpenDesign.get(dono);
        if (atual?.id === id) { atual.host.fechar(); vistasOpenDesign.delete(dono); }
        return { erro: (erro as Error).message };
    }
});
ipcMain.on('opendesign:posicionar', (event, area) => {
    trustedRenderer(event);
    const atual = vistasOpenDesign.get(event.sender.id);
    if (atual && atual.id === area?.id && pedidosOpenDesign.get(event.sender.id) === area.id) atual.host.posicionar(area);
});
ipcMain.handle('opendesign:fechar', (event, id) => {
    trustedRenderer(event);
    if (pedidosOpenDesign.get(event.sender.id) !== id) return;
    pedidosOpenDesign.delete(event.sender.id);
    vistasOpenDesign.get(event.sender.id)?.host.ocultar();
});
ipcMain.handle('opendesign:inicio', async event => {
    trustedRenderer(event);
    await vistasOpenDesign.get(event.sender.id)?.host.carregar();
});
// OpenBot (nightly-labs) na aba Agentes: mesmo desenho do OpenDesign (vista própria, partição própria, sem preload), uma por janela.
const vistasOpenBot = new Map<number, { id: string; host: ReturnType<typeof criarOpenBot> }>();
const pedidosOpenBot = new Map<number, string>();
ipcMain.handle('openbot:estado', async event => { trustedRenderer(event); return estadoOpenBot(); });
ipcMain.handle('openbot:tema', async (event, entrada) => {
    trustedRenderer(event);
    const tema = validarTemaIntegrado(entrada);
    temasIntegrados.set(event.sender.id, tema);
    await vistasOpenBot.get(event.sender.id)?.host.tema(tema);
});
ipcMain.handle('openbot:abrir', async (event, id) => {
    const janela = trustedRenderer(event), dono = event.sender.id;
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) return { erro: 'Pedido inválido.' };
    pedidosOpenBot.set(dono, id);
    try {
        // Runtime do OpenBot (nightly-labs) no pacote: resources/openbot-linux; ensaio aponta KOEMA_OPENBOT_RUNTIME para build/openbot-linux.
        await garantirOpenBot({ runtime: process.env.KOEMA_OPENBOT_RUNTIME || path.join(process.resourcesPath, 'openbot-linux'),
            adaptador: path.join(path.dirname(SCRIPT_PONTE), 'koema-openbot-acp.mjs') });
        if (janela.isDestroyed() || pedidosOpenBot.get(dono) !== id) return {};
        let atual = vistasOpenBot.get(dono);
        if (!atual || atual.host.conteudo.isDestroyed()) {
            atual = { id, host: criarOpenBot(janela) };
            vistasOpenBot.set(dono, atual);
            const tema = temasIntegrados.get(dono);
            if (tema) await atual.host.tema(tema);
            await atual.host.carregar();
        }
        if (pedidosOpenBot.get(dono) !== id) return {};
        atual.id = id;
        atual.host.bloquear(dialogosModulos.size > 0);
        return {};
    } catch (erro) {
        const atual = vistasOpenBot.get(dono);
        if (atual?.id === id) { atual.host.fechar(); vistasOpenBot.delete(dono); }
        return { erro: (erro as Error).message };
    }
});
ipcMain.on('openbot:posicionar', (event, area) => {
    trustedRenderer(event);
    const atual = vistasOpenBot.get(event.sender.id);
    if (atual && atual.id === area?.id && pedidosOpenBot.get(event.sender.id) === area.id) atual.host.posicionar(area);
});
ipcMain.handle('openbot:fechar', (event, id) => {
    trustedRenderer(event);
    if (pedidosOpenBot.get(event.sender.id) !== id) return;
    pedidosOpenBot.delete(event.sender.id);
    vistasOpenBot.get(event.sender.id)?.host.ocultar();
});
ipcMain.handle('openbot:inicio', async event => {
    trustedRenderer(event);
    await vistasOpenBot.get(event.sender.id)?.host.carregar();
});
const fecharModulo = (dono: number, id?: string) => {
    const atual = vistasModulos.get(dono);
    if (id && geracoesModulos.get(dono) !== id) return;
    geracoesModulos.delete(dono); atual?.host.fechar(); vistasModulos.delete(dono);
};
ipcMain.handle('modulos:abrir', async (event, d) => {
    const w = trustedRenderer(event), dono = event.sender.id;
    if (!d || typeof d.id !== 'string' || !/^[a-f0-9-]{36}$/.test(d.id)) return { erro: 'Pedido de módulo inválido.' };
    fecharModulo(dono); geracoesModulos.set(dono, d.id);
    try {
        const prefixo = `/m/${d.nome}/${d.versao}/`;
        const hosts: string[] = d.nome?.startsWith('~') ? [] : await new Promise((ok, falha) => {
            if (!chaveApp) return falha(new Error(SEM_PONTE_FILHA));
            // A página não escolhe a lista: ela vem da ponte filha e dos bytes
            // aprovados. A chave só existe no processo principal e no filho.
            const q = http.get(`${ORIGEM}${prefixo}@rede`, { timeout: 5000, headers: { 'x-koema-app': chaveApp, 'x-koema-modulo': prefixo } }, (r) => {
                let texto = ''; r.on('data', (b) => { texto += b; if (texto.length > 8000) q.destroy(); });
                r.on('end', () => { try { const j = JSON.parse(texto); if (r.statusCode !== 200 || !Array.isArray(j.hosts)) throw new Error(); ok(j.hosts); } catch { falha(new Error('Não deu para conferir as permissões do módulo.')); } });
                r.on('error', falha);
            });
            q.on('timeout', () => q.destroy(new Error('Tempo de conferência esgotado.'))); q.on('error', falha);
        });
        const host = await criarVista({ electron: { WebContentsView, session }, janela: w, origem: ORIGEM,
            prefixo, entrada: d.entrada, chave: chaveApp, hosts,
            preload: path.join(path.dirname(SCRIPT_PONTE), 'modulos', 'ponte_preload.cjs'),
            aoEstado: (texto: string) => { if (!w.isDestroyed()) w.webContents.send('modulos:estado', { id: d.id, texto }); } });
        if (geracoesModulos.get(dono) !== d.id || w.isDestroyed()) { host.fechar(); return {}; }
        vistasModulos.set(dono, { id: d.id, host, nome: d.nome, versao: d.versao, pedidos: [] });
        host.bloquear(dialogosModulos.size > 0);
        return {};
    } catch (e) { return { erro: (e as Error).message }; }
});
ipcMain.on('modulos:posicionar', (event, d) => {
    trustedRenderer(event); const v = vistasModulos.get(event.sender.id);
    if (v && v.id === d?.id) { v.host.bloquear(Boolean(d.oculto) || dialogosModulos.size > 0); v.host.posicionar(d); }
});
ipcMain.handle('modulos:fechar', (event, id) => { trustedRenderer(event); fecharModulo(event.sender.id, id); });
ipcMain.handle('modulos:permissoesMudando', (event, nome) => {
    trustedRenderer(event);
    for (const [dono, v] of vistasModulos) if (v.nome === nome) fecharModulo(dono);
});
ipcMain.on('modulos:dialogo', (event, aberto) => {
    try {
        trustedRenderer(event);
        if (aberto) dialogosModulos.add(event.sender.id); else dialogosModulos.delete(event.sender.id);
        for (const v of vistasModulos.values()) v.host.bloquear(dialogosModulos.size > 0);
        for (const vista of vistasOpenDesign.values()) vista.host.bloquear(dialogosModulos.size > 0);
        for (const vista of vistasOpenBot.values()) vista.host.bloquear(dialogosModulos.size > 0);
        event.returnValue = true;
    } catch { event.returnValue = false; }
});
ipcMain.handle('modulo:ler', async (event, d) => {
    const v = [...vistasModulos.values()].find((v) => v.host.wc === event.sender);
    if (!v || !event.senderFrame || event.senderFrame !== event.sender.mainFrame || !v.host.permite(event.senderFrame.url)
        || !d || !(Number.isSafeInteger(d.id) || (typeof d.id === 'string' && d.id.length <= 80)) || typeof d.leitura !== 'string' || !/^[a-z.]{1,80}$/.test(d.leitura)) return { erro: 'Mensagem recusada.' };
    const agora = Date.now(); v.pedidos = v.pedidos.filter((t) => agora - t < 10_000);
    if (v.pedidos.length >= 30) return { erro: 'Espere antes de pedir outra leitura.' }; v.pedidos.push(agora);
    return new Promise((ok) => {
        const q = http.get(`${ORIGEM}${v.host.prefixo}@ler/${d.leitura}`, { timeout: 5000,
            headers: { 'x-koema-app': chaveApp, 'x-koema-modulo': v.host.prefixo } }, (r) => {
            let t = ''; r.on('data', (b) => { t += b; if (t.length > 64_000) q.destroy(); });
            r.on('end', () => { try { const j = JSON.parse(t); ok(r.statusCode === 200 ? { dado: j.dado } : { erro: j.erro || 'Leitura recusada.' }); } catch { ok({ erro: 'Resposta inválida.' }); } });
            r.on('error', () => ok({ erro: 'Leitura indisponível.' }));
        });
        q.on('timeout', () => q.destroy()); q.on('error', () => ok({ erro: 'Leitura indisponível.' }));
    });
});
ipcMain.on('confirmar:segredo', (event) => {
    try {
        const janela = trustedRenderer(event);
        if (event.senderFrame) vinculosAgenda.ativar(janela, event.senderFrame);
    } catch { event.returnValue = ''; return; }
    const s = crypto.randomBytes(32).toString('hex'); segredos.set(event.sender.id, s); event.returnValue = s;
});
ipcMain.handle('confirmar:liberar', async (event, dado: unknown) => {
    const w = trustedRenderer(event);
    const d = (dado && typeof dado === 'object' ? dado : {}) as { pedido?: unknown; segredo?: unknown; token?: unknown; ativo?: unknown };
    const certo = segredos.get(event.sender.id) || '';
    const igual = typeof d.segredo === 'string' && d.segredo.length === certo.length && certo.length > 0 && crypto.timingSafeEqual(Buffer.from(d.segredo), Buffer.from(certo));
    if (!igual) return { erro: 'confirmação recusada: não veio do diálogo desta janela' };
    if (!w.isFocused()) return { erro: 'confirmação recusada: a janela do app não está em foco' };
    if (d.ativo !== true) return { erro: 'confirmação recusada: sem clique de verdade no botão' };
    if (typeof d.pedido !== 'string' || !/^[0-9a-f]{32}$/.test(d.pedido) || typeof d.token !== 'string' || d.token.length > 200) return { erro: 'pedido inválido' };
    const libera = async (chave: string) => {
        // http do Node (e não fetch): o cabeçalho Origin precisa sair exatamente como a ponte confere
        const corpo = JSON.stringify({ pedido: d.pedido }), u = new URL(`${ORIGEM}/api/k/o2/confirmar/liberar`);
        const { status, j } = await new Promise<{ status: number; j: { token?: string; erro?: string } }>((ok, falha) => {
            const q = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', timeout: 8000,
                headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(corpo), origin: ORIGEM, 'x-koema-token': d.token as string, 'x-koema-app': chave } }, (res) => {
                let t = ''; res.on('data', (x) => { t += x; }); res.on('end', () => { let j = {}; try { j = JSON.parse(t); } catch { /* corpo torto */ } ok({ status: res.statusCode || 0, j }); });
            });
            q.on('error', falha); q.on('timeout', () => q.destroy(new Error('sem resposta em 8 s'))); q.end(corpo);
        });
        return { status, j };
    };
    try {
        if (!chaveApp) return { erro: SEM_PONTE_FILHA };
        const { status, j } = await libera(chaveApp);
        log(`confirmação ${status === 200 ? 'liberada' : 'recusada'} pela janela (${status})`);
        return status === 200 && typeof j.token === 'string' ? { token: j.token } : { erro: j.erro || `recusada (${status})` };
    } catch (e) { return { erro: `a ponte não respondeu: ${(e as Error).message}` }; }
});
// Somente operações da Agenda neste canal. O documento é extraído no principal
// e sua vigência é conferida novamente na transação da ponte.
ipcMain.handle('agenda:nativa', async (event, dado: unknown) => {
    const w = trustedRenderer(event), frame = event.senderFrame;
    const vinculo = frame && vinculosAgenda.capturar(w, frame);
    const canal = canalCicloAgenda, chave = chaveApp;
    const recusa = (erro: string) => ({ status: 403, corpo: { erro } });
    const d = (dado && typeof dado === 'object' ? dado : {}) as { passo?: unknown; corpo?: unknown; segredo?: unknown; token?: unknown; ativo?: unknown };
    const esperado = segredos.get(event.sender.id);
    if (!vinculo || !canal || !chave || !esperado || typeof d.segredo !== 'string' || !/^[0-9a-f]{64}$/.test(d.segredo)
        || !crypto.timingSafeEqual(Buffer.from(d.segredo), Buffer.from(esperado)) || typeof d.token !== 'string' || !/^[0-9a-f]{64}$/.test(d.token)) return recusa('Agenda indisponível neste documento.');
    const passo = d.passo;
    if (passo !== 'agendar' && passo !== 'abrir' && passo !== 'liberar') return recusa('Operação de Agenda inválida.');
    if (passo === 'liberar' && (!w.isFocused() || d.ativo !== true)) return recusa('Confirme na janela em foco.');
    if (!d.corpo || typeof d.corpo !== 'object' || Array.isArray(d.corpo)) return recusa('Pedido de Agenda inválido.');
    const json = JSON.stringify(d.corpo);
    if (Buffer.byteLength(json) > 16000) return recusa('Pedido de Agenda grande demais.');
    let registro = registrosAgenda.get(vinculo);
    if (!registro || registro.canal !== canal) {
        registro = { canal, pronto: canal('registrar', vinculo.id) };
        registrosAgenda.set(vinculo, registro);
    }
    if (!(await registro.pronto)) {
        if (registrosAgenda.get(vinculo) === registro) registrosAgenda.delete(vinculo);
        return recusa('A ponte não confirmou este documento da Agenda.');
    }
    const vigente = () => !w.isDestroyed() && vinculosAgenda.vigente(w, vinculo) && canalCicloAgenda === canal;
    if (!vigente() || (passo === 'liberar' && !w.isFocused())) return recusa('A janela ou documento da Agenda mudou.');
    const rota = passo === 'agendar' ? '/api/k/h/tarefa/agendar' : '/api/k/o2/confirmar/' + passo;
    const origem = ORIGEM, u = new URL(rota, origem);
    try {
        const r = await new Promise<{ status: number; corpo: unknown }>((resolve, reject) => {
            const q = http.request(u, { method: 'POST', timeout: 8000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(json), origin: origem,
                'x-koema-token': d.token as string, 'x-koema-app': chave, 'x-koema-origem': vinculo.id, 'x-koema-agenda-documento': vinculo.id } }, res => {
                const partes: Buffer[] = []; let bytes = 0;
                res.on('data', (buf: Buffer) => { bytes += buf.length; if (bytes > 128000) return q.destroy(new Error('resposta grande demais')); partes.push(buf); });
                res.on('error', reject);
                res.on('end', () => { try { resolve({ status: res.statusCode || 500, corpo: JSON.parse(Buffer.concat(partes).toString('utf8')) }); } catch (e) { reject(e); } });
            });
            q.on('error', reject); q.on('timeout', () => q.destroy(new Error('sem resposta'))); q.end(json);
        });
        return vigente() ? r : recusa('O documento da Agenda mudou.');
    } catch { return { status: 503, corpo: { erro: 'A ponte da Agenda não respondeu.' } }; }
});
// Onda 18d (P0-1): Comportamento do app. Sem argumento = só lê; com booleano = grava e devolve o estado de verdade.
ipcMain.handle('app:fecharMinimiza', (event, v: unknown) => {
    trustedRenderer(event);
    if (typeof v === 'boolean') { guardado.fecharMinimiza = v; guardaJanela({ fecharMinimiza: v }); log(`fechar minimiza: ${v ? 'ligado' : 'desligado'}`); }
    return guardado.fecharMinimiza !== false;
});
ipcMain.handle('app:autostart', (event, v: unknown) => {
    trustedRenderer(event);
    if (process.platform !== 'linux') {
        if (typeof v === 'boolean') app.setLoginItemSettings({ openAtLogin: v });
        return { ligado: app.getLoginItemSettings().openAtLogin, arquivo: null };
    }
    // AppImage: o executável estável é o próprio .AppImage (o execPath muda a cada montagem)
    const exec = process.env.APPIMAGE || process.execPath;
    try {
        const e = typeof v === 'boolean' ? gravaAutostart(app.getPath('home'), v, exec) : estadoAutostart(app.getPath('home'));
        if (typeof v === 'boolean') log(`iniciar com o sistema: ${e.ligado ? 'ligado' : 'desligado'} (${e.arquivo})`);
        return { ligado: e.ligado, arquivo: e.arquivo };
    } catch (err) { return { ligado: estadoAutostart(app.getPath('home')).ligado, arquivo: null, erro: (err as Error).message }; }
});
ipcMain.handle('janela:maximizada', (event) => {
    return trustedRenderer(event).isMaximized();
});

ipcMain.handle('get-screens', async (event) => {
    trustedRenderer(event);
    const sources = await desktopCapturer.getSources({ types: ['window', 'screen'] });
    return sources.map(source => ({
        id: source.id,
        name: source.name,
        thumbnail: source.thumbnail.toDataURL()
    }));
});

// Captura manual em Criar, com a escolha de arquivo nativa. Sem mudança nos controles de Reuniões.
const capturasManuais = new WeakSet<BrowserWindow>();
function janelaDeCaptura(event: Electron.IpcMainInvokeEvent) {
    const w = trustedRenderer(event);
    if (w !== mainWindow || new URL(event.senderFrame!.url).hash !== '#/criar') throw new Error('Abra Capturar monitor na tela Criar.');
    return w;
}
// porta de apps/web/src/components/NewProjectPanel.tsx:1159-1171
registrarSelecaoPasta(ipcMain, dialog, () => mainWindow, event => trustedRenderer(event));
ipcMain.handle('captura-monitor:listar', event => {
    janelaDeCaptura(event);
    const pronto = displayLocal() !== null;
    return { pronto, itens: pronto ? opcoesMonitores(screen.getAllDisplays()) : [] };
});
ipcMain.handle('captura-monitor:salvar', async (event, pedido: unknown) => {
    const w = janelaDeCaptura(event), frame = event.senderFrame;
    if (capturasManuais.has(w)) return { estado: 'ocupado' };
    capturasManuais.add(w);
    let mudou = false;
    const invalida = () => { mudou = true; };
    const wc = w.webContents;
    wc.on('did-start-navigation', invalida);
    screen.on('display-added', invalida);
    screen.on('display-removed', invalida);
    screen.on('display-metrics-changed', invalida);
    const vigente = () => {
        if (mudou || w.isDestroyed() || wc.isDestroyed()) return false;
        try { return janelaDeCaptura(event) === w && event.senderFrame === frame; } catch { return false; }
    };
    try {
        return await salvarMonitor(consultaMonitor(pedido), displayLocal(), {
            listar: () => screen.getAllDisplays(), vigente,
            escolher: async () => {
                const s = await dialog.showSaveDialog(w, { title: 'Salvar captura do monitor', defaultPath: 'captura-monitor.png',
                    filters: [{ name: 'Imagem PNG', extensions: ['png'] }], properties: ['createDirectory'] });
                return s.canceled ? null : (s.filePath || null);
            },
            capturar: pngX11,
            decodifica: (bytes, m) => {
                const img = nativeImage.createFromBuffer(bytes);
                const size = img.getSize();
                return !img.isEmpty() && size.width === m.bounds.width && size.height === m.bounds.height;
            },
        });
    } finally {
        capturasManuais.delete(w);
        screen.removeListener('display-added', invalida);
        screen.removeListener('display-removed', invalida);
        screen.removeListener('display-metrics-changed', invalida);
        if (!wc.isDestroyed()) wc.removeListener('did-start-navigation', invalida);
    }
});

// Onda 33r (item 1, Windows) · som do SISTEMA (a voz dos outros numa chamada) pelo que o Electron 40/Chromium
// documentam: `session.setDisplayMediaRequestHandler` com `audio: 'loopback'` — "Specifying a loopback device will
// capture system audio, and is currently only supported on Windows." (docs.electronjs.org/en/latest/api/session,
// seção setDisplayMediaRequestHandler, lido nesta rodada). No Linux (PipeWire) não existe esse caminho — a
// gravação de duas trilhas no Linux é inteira do lado do servidor, por `pw-record`
// (servidor/reunioes_auto/gravador_linux.mjs); aqui só o Windows. NINGUÉM CHAMA `getDisplayMedia` ainda (o modo
// automático nesta rodada só grava de verdade no Linux) — isto fica pronto para quando o Windows entrar, e é por
// isso que não foi provado ao vivo (sem máquina Windows nesta rodada). O vídeo (a tela/janela escolhida) nunca é
// usado nem guardado: só o áudio de loopback importa; o handler escolhe a primeira tela só para satisfazer a API.
// session só existe depois do ready: no nível do módulo o Windows abortava o boot ("Session can only be received when app is ready").
if (process.platform === 'win32') void app.whenReady().then(() => {
    session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
        const sources = await desktopCapturer.getSources({ types: ['screen'] });
        if (!sources[0]) return callback({});
        callback({ video: sources[0], audio: 'loopback' });
    });
});

ipcMain.handle('lemonade:status', (event) => {
    trustedRenderer(event);
    return getLemonadeStatus();
});
ipcMain.handle('lemonade:load', (event, modelName: unknown) => {
    trustedRenderer(event);
    if (typeof modelName !== 'string') throw new Error('Modelo obrigatório');
    return loadLemonadeModel(modelName);
});
ipcMain.handle('lemonade:unload', (event) => {
    trustedRenderer(event);
    return unloadLemonadeModels();
});
