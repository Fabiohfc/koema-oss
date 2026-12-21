const fs = require('node:fs');
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
Object.defineProperty(app, 'isPackaged', { configurable: true, value: true });

const pastaEscolhida = process.env.KOEMA_TESTE_PASTA;
const print = process.env.KOEMA_TESTE_PRINT;
const dump = process.env.KOEMA_TESTE_DUMP;
const ipcLog = process.env.KOEMA_TESTE_IPC_LOG;
let chamadas = 0;
const ipcRegistrado = ipcMain.handle.bind(ipcMain);

dialog.showOpenDialog = async (...args) => {
    chamadas += 1;
    fs.appendFileSync(ipcLog, JSON.stringify({ etapa: 'dialog', opcoes: args.at(-1), caminho: pastaEscolhida }) + '\n');
    return { canceled: false, filePaths: [pastaEscolhida] };
};
ipcMain.handle = (canal, callback) => ipcRegistrado(canal, async (evento, ...args) => {
    if (canal === 'estudio:selecionar-pasta') {
        fs.appendFileSync(ipcLog, JSON.stringify({ etapa: 'ipc', canal, rota: new URL(evento.senderFrame.url).hash, pedido: args[0] }) + '\n');
    }
    return callback(evento, ...args);
});
BrowserWindow.prototype.show = function () { this.showInactive(); };
BrowserWindow.prototype.focus = function () {};

const loadURLOriginal = BrowserWindow.prototype.loadURL;
BrowserWindow.prototype.loadURL = function (url, ...args) {
    if (String(url).startsWith(`http://127.0.0.1:${process.env.KOEMA_CANVAS_PORTA}`)) {
        this.webContents.once('did-finish-load', () => void executarCorrida(this));
    }
    return loadURLOriginal.call(this, url, ...args);
};

async function avaliar(janela, expression, userGesture = false) {
    return janela.webContents.debugger.sendCommand('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture,
    });
}

async function esperar(janela, expression, descricao) {
    const fim = Date.now() + 30000;
    while (Date.now() < fim) {
        const resposta = await avaliar(janela, expression);
        if (resposta.result?.value) return resposta.result.value;
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`timeout aguardando ${descricao}`);
}

async function cliqueReal(janela, seletor) {
    await avaliar(janela, `(() => { const e = ${seletor}; e.scrollIntoView({ block: 'center' }); })()`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const obterPonto = `(() => { const e = ${seletor}; if (!e) return null;
        const r = e.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`;
    const ponto = await avaliar(janela, obterPonto);
    if (!ponto.result.value) throw new Error(`alvo de clique ausente: ${seletor}`);
    const { x, y } = ponto.result.value;
    await janela.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await janela.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await janela.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function executarCorrida(janela) {
    try {
        janela.webContents.debugger.attach('1.3');
        await avaliar(janela, "location.hash = '#/criar/estudio'");
        const importarExistente = "[...document.querySelectorAll('summary')].find(e => e.textContent.trim() === 'Importar projeto existente')";
        await esperar(janela, `Boolean(${importarExistente})`, 'seção Importar projeto existente');
        await cliqueReal(janela, importarExistente);
        const botaoPasta = "[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Abrir pasta como projeto')";
        await esperar(janela, `Boolean(${botaoPasta})`, 'botão Abrir pasta como projeto');
        await avaliar(janela, "typeof window.koemaEstudio?.selecionarPasta === 'function'");
        await cliqueReal(janela, botaoPasta);
        const caminho = await esperar(janela, "location.hash.startsWith('#/criar/estudio/') ? location.hash : ''", 'importação concluída');
        const campo = await esperar(
            janela,
            "Boolean(document.querySelector('textarea[aria-label=\"Pedido para o Estúdio\"]'))",
            'campo de rascunho',
        );
        const preencherRascunho = `(() => {
            const e = document.querySelector('textarea[aria-label="Pedido para o Estúdio"]');
            const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
            const texto = 'Rascunho sintético O123: revisar a página importada.';
            set.call(e, texto);
            e.dispatchEvent(new InputEvent('input', {
                bubbles: true, inputType: 'insertText', data: texto,
            }));
            return e.value;
        })()`;
        await avaliar(janela, preencherRascunho, true);
        await new Promise((resolve) => setTimeout(resolve, 1200));
        const lerEstado = `({
            hash: location.hash,
            rascunho: document.querySelector('textarea[aria-label="Pedido para o Estúdio"]')?.value || '',
            titulo: document.querySelector('main')?.innerText.slice(0, 700) || '',
        })`;
        const estado = await avaliar(janela, lerEstado);
        const imagem = await janela.webContents.capturePage();
        fs.writeFileSync(print, imagem.toPNG());
        const chamadasModelo = fs.existsSync(dump)
            ? fs.readFileSync(dump, 'utf8').split('\n').filter(Boolean).length
            : 0;
        const resultado = {
            etapa: 'resultado', caminho, campo: Boolean(campo),
            estado: estado.result.value, chamadasDialogo: chamadas, chamadasModelo,
        };
        fs.appendFileSync(ipcLog, JSON.stringify(resultado) + '\n');
        if (chamadas !== 1 || chamadasModelo !== 0 || !estado.result.value.rascunho.includes('Rascunho sintético O123')) {
            throw new Error('as verificações da corrida Electron não passaram');
        }
        console.log('OD123_ELECTRON_OK', JSON.stringify({ caminho, ...estado.result.value, chamadasDialogo: chamadas, chamadasModelo }));
        setTimeout(() => app.quit(), 500);
    } catch (error) {
        const estado = await avaliar(janela, "({ hash: location.hash, texto: document.body.innerText.slice(0, 1500) })")
            .catch(() => ({ result: { value: null } }));
        const imagem = await janela.webContents.capturePage().catch(() => null);
        if (imagem) fs.writeFileSync(print.replace(/\.png$/, '_falha.png'), imagem.toPNG());
        fs.appendFileSync(ipcLog, JSON.stringify({ etapa: 'falha', erro: String(error), estado: estado.result.value }) + '\n');
        console.error('OD123_ELECTRON_FALHA', error.stack || error);
        setTimeout(() => app.exit(1), 500);
    }
}

require('../dist-electron/main.js');
