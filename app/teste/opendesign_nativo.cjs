const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const pasta = process.env.KOEMA_OD_TESTE;
if (!pasta || !path.isAbsolute(pasta)) throw new Error('KOEMA_OD_TESTE precisa ser uma pasta de ensaio absoluta.');
app.setPath('userData', path.join(pasta, 'perfil'));
const { criarOpenDesign, garantirOpenDesign, enderecoOpenDesign } = require(path.join(pasta, 'host.cjs'));
const espera = ms => new Promise(resolve => setTimeout(resolve, ms));
const escuro = { escuro: true, cores: {
    fundo: '25 26 29', lateral: '19 20 22', superficie: '34 35 39', elevada: '40 41 46',
    texto: '245 245 247', secundario: '178 182 194', discreto: '136 141 155', destaque: '46 148 255',
    sobreDestaque: '255 255 255', linha: '255 255 255', sucesso: '48 209 88', aviso: '255 169 40', erro: '255 99 90',
} };
const claro = { escuro: false, cores: {
    fundo: '255 255 255', lateral: '247 247 248', superficie: '255 255 255', elevada: '247 248 250',
    texto: '15 17 21', secundario: '78 83 94', discreto: '92 97 109', destaque: '0 88 190',
    sobreDestaque: '255 255 255', linha: '15 17 21', sucesso: '10 104 44', aviso: '138 72 0', erro: '180 28 28',
} };
app.whenReady().then(async () => {
    assert.equal(enderecoOpenDesign('http://127.0.0.1:7456/projects/teste'), true);
    for (const endereco of ['file:///etc/passwd', 'http://127.0.0.1:3030', 'http://127.0.0.1:7456.evil.test', 'https://example.com', 'http://x:y@127.0.0.1:7456']) {
        assert.equal(enderecoOpenDesign(endereco), false);
    }
    await garantirOpenDesign();
    const janela = new BrowserWindow({ width: 1440, height: 1000, frame: false, show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true } });
    const host = criarOpenDesign(janela);
    try {
        assert.throws(() => host.tema({ ...escuro, cores: { ...escuro.cores, fundo: '0 0 0); background:url(https://example.com)' } }));
        await host.tema(escuro);
        await host.carregar();
        host.posicionar({ x: 180, y: 70, width: 1260, height: 930 });
        janela.showInactive();
        let texto = '';
        for (let tentativa = 0; tentativa < 60; tentativa++) {
            texto = await host.conteudo.executeJavaScript('document.body.innerText');
            if (/Welcome|Projects|projetos|Open Design|Create|design/i.test(texto) && texto.length > 100) break;
            await espera(500);
        }
        assert.ok(texto.length > 100, texto);
        assert.equal(await host.conteudo.executeJavaScript('getComputedStyle(document.body).backgroundColor'), 'rgb(25, 26, 29)');
        assert.equal(await host.conteudo.executeJavaScript('getComputedStyle(document.querySelector(".entry-main--scroll")).backgroundColor'), 'rgb(25, 26, 29)');
        assert.equal(await host.conteudo.executeJavaScript('getComputedStyle(document.querySelector(".home-hero__title")).color'), 'rgb(245, 245, 247)');
        const privilegios = await host.conteudo.executeJavaScript(`JSON.stringify({require:typeof require,api:typeof window.api,koema:typeof window.koemaApp,host:typeof window.koemaOpenDesign,token:!!document.querySelector('meta[name="koema-token"]')})`);
        assert.deepEqual(JSON.parse(privilegios), { require: 'undefined', api: 'undefined', koema: 'undefined', host: 'undefined', token: false });
        fs.writeFileSync(path.join(pasta, 'inicio.txt'), texto);
        await espera(1500);
        await host.conteudo.executeJavaScript(`(() => {
            const popup = document.querySelector('[data-testid="whats-new-popup"]');
            [...(popup?.querySelectorAll('button') || [])].find(botao => botao.textContent.trim() === 'Close')?.click();
        })()`);
        await espera(200);
        const regioesDeArraste = await host.conteudo.executeJavaScript(`(() => {
            const resultado = [];
            for (const seletor of ['[data-testid="entry-rail-collapse"]','[data-testid="entry-nav-search"]']) {
                for (let elemento = document.querySelector(seletor); elemento; elemento = elemento.parentElement) {
                    if (getComputedStyle(elemento).getPropertyValue('-webkit-app-region') === 'drag') resultado.push(elemento.className);
                }
            }
            return resultado;
        })()`);
        assert.deepEqual(regioesDeArraste, [], 'O sistema não pode interpretar clique nos controles como arraste da janela.');
        const clicar = async seletor => {
            const ponto = await host.conteudo.executeJavaScript(`(() => {
                const elemento = document.querySelector(${JSON.stringify(seletor)});
                if (!elemento) throw new Error('Controle ausente');
                const caixa = elemento.getBoundingClientRect();
                return {x:Math.round(caixa.x + caixa.width/2),y:Math.round(caixa.y + caixa.height/2)};
            })()`);
            host.conteudo.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...ponto });
            host.conteudo.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...ponto });
            await espera(400);
        };
        const lateralAntes = await host.conteudo.executeJavaScript('document.querySelector(\'[data-testid="entry-rail-collapse"]\').getAttribute("aria-expanded")');
        await clicar('[data-testid="entry-rail-collapse"]');
        const lateralDepois = await host.conteudo.executeJavaScript('document.querySelector(\'[data-testid="entry-rail-collapse"]\').getAttribute("aria-expanded")');
        assert.notEqual(lateralAntes, lateralDepois, 'O botão precisa abrir/fechar a lateral original.');
        await clicar('[data-testid="entry-nav-search"]');
        assert.ok(await host.conteudo.executeJavaScript('!!document.querySelector(\'[role="dialog"] [data-testid="project-search-input"]\')'), 'A lupa precisa abrir a busca original.');
        host.conteudo.sendInputEvent({ type: 'keyDown', keyCode: 'ESC' });
        host.conteudo.sendInputEvent({ type: 'keyUp', keyCode: 'ESC' });
        await espera(200);
        fs.writeFileSync(path.join(pasta, 'botoes.json'), JSON.stringify({ lateralAntes, lateralDepois, buscaAbriu: true }, null, 2));
        fs.writeFileSync(path.join(pasta, 'inicio.png'), (await host.conteudo.capturePage()).toPNG());
        await host.tema(claro);
        assert.equal(await host.conteudo.executeJavaScript('getComputedStyle(document.body).backgroundColor'), 'rgb(255, 255, 255)');
        await host.tema(escuro);
        await host.conteudo.executeJavaScript('document.documentElement.setAttribute("data-theme","light")');
        await espera(100);
        assert.equal(await host.conteudo.executeJavaScript('document.documentElement.getAttribute("data-theme")'), 'dark');
        await host.conteudo.loadURL('http://127.0.0.1:7456/projects/kp-5fd7d47c-b7ef-45cc-b2b1-65b0cbdd479a');
        for (let tentativa = 0; tentativa < 60; tentativa++) {
            texto = await host.conteudo.executeJavaScript('document.body.innerText');
            if (texto.includes('Koema · projeto real integrado')) break;
            await espera(500);
        }
        assert.ok(texto.includes('Koema · projeto real integrado'), texto.slice(0, 1000));
        assert.equal(await host.conteudo.executeJavaScript('getComputedStyle(document.body).backgroundColor'), 'rgb(25, 26, 29)');
        await host.conteudo.executeJavaScript('window.provaContinuidade = 42');
        host.ocultar();
        host.posicionar({ x: 180, y: 70, width: 1260, height: 930 });
        assert.equal(await host.conteudo.executeJavaScript('window.provaContinuidade'), 42);
        host.bloquear(true); host.bloquear(false);
        await espera(3000);
        let calculou = false;
        for (const quadro of host.conteudo.mainFrame.framesInSubtree) {
            const resultado = await quadro.executeJavaScript(`(() => {
                const receita = document.querySelector('#receita');
                const botao = [...document.querySelectorAll('button')].find(item => item.textContent.includes('Calcular lucro'));
                if (!receita || !botao) return null;
                receita.value = '180';
                receita.dispatchEvent(new Event('input', {bubbles:true}));
                botao.click();
                return { lucro: document.querySelector('#lucro')?.textContent, corKoema: getComputedStyle(document.documentElement).getPropertyValue('--bg-app') };
            })()`).catch(() => null);
            if (resultado?.lucro?.includes('100')) {
                calculou = true;
                assert.equal(resultado.corKoema, '', 'O tema da casca não pode entrar na arte criada.');
            }
        }
        assert.ok(calculou, 'A prévia original precisa calcular 180 - 80 = 100.');
        fs.writeFileSync(path.join(pasta, 'projeto.txt'), await host.conteudo.executeJavaScript('document.body.innerText'));
        fs.writeFileSync(path.join(pasta, 'projeto.png'), (await host.conteudo.capturePage()).toPNG());
        const preferencias = host.conteudo.getLastWebPreferences();
        assert.equal(preferencias.sandbox, true);
        assert.equal(preferencias.nodeIntegration, false);
        assert.equal(preferencias.contextIsolation, true);
        fs.writeFileSync(path.join(pasta, 'resultado.json'), JSON.stringify({ ok: true, url: host.conteudo.getURL(), privilegios: JSON.parse(privilegios), continuidade: true, projetoOriginal: true, calculoReal: calculou, temaDinamico: true, coresArtePreservadas: true }, null, 2));
        console.log('PASSOU: OpenDesign original em WebContentsView; projeto existente; isolamento da ponte; continuidade ao alternar; fechamento.');
    } finally {
        const destruido = new Promise(resolve => host.conteudo.once('destroyed', resolve));
        host.fechar();
        await destruido;
        assert.equal(host.conteudo.isDestroyed(), true);
        janela.destroy();
    }
    app.exit(0);
}).catch(erro => { console.error(erro); app.exit(1); });
