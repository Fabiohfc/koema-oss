import type { WebContents } from 'electron';
import { validarTemaIntegrado, type TemaIntegrado } from '../src/integracoes/tema';

export function integrarTema(conteudo: WebContents, adaptar: (tema: TemaIntegrado) => string, atributo = 'data-koema-theme') {
    let atual: TemaIntegrado | undefined;
    let chave: string | undefined;
    let fila = Promise.resolve();
    const aplicar = () => {
        fila = fila.catch(() => {}).then(async () => {
            if (!atual || conteudo.isDestroyed() || !conteudo.getURL()) return;
            const antiga = chave;
            chave = await conteudo.insertCSS(adaptar(atual), { cssOrigin: 'user' });
            await conteudo.executeJavaScript(`(() => {
                const atributo = ${JSON.stringify(atributo)};
                const valor = ${JSON.stringify(atual.escuro ? 'dark' : 'light')};
                globalThis.__koemaTemaObservador?.disconnect();
                const atualizar = () => { if (document.documentElement.getAttribute(atributo) !== valor) document.documentElement.setAttribute(atributo, valor); };
                atualizar();
                globalThis.__koemaTemaObservador = new MutationObserver(atualizar);
                globalThis.__koemaTemaObservador.observe(document.documentElement, {attributes:true, attributeFilter:[atributo]});
            })()`);
            if (antiga) await conteudo.removeInsertedCSS(antiga).catch(() => {});
        });
        return fila;
    };
    const carregou = () => { chave = undefined; void aplicar().catch(() => {}); };
    conteudo.on('did-finish-load', carregou);
    return {
        aplicar,
        atualizar(entrada: unknown) { atual = validarTemaIntegrado(entrada); return aplicar(); },
        fechar() { conteudo.removeListener('did-finish-load', carregou); },
    };
}

export function cssTemaOpenDesign(tema: TemaIntegrado) {
    const cor = (nome: keyof TemaIntegrado['cores'], alfa?: number) => `rgb(${tema.cores[nome]}${alfa === undefined ? '' : ` / ${alfa}`})`;
    const variaveis: Record<string, string> = {};
    const grupo = (nomes: string[], valor: string) => { for (const nome of nomes) variaveis[`--${nome}`] = valor; };
    grupo(['bg', 'bg-app', 'entry-ground', 'wash-base', 'code-body-bg'], cor('fundo'));
    grupo(['bg-panel', 'bg-elevated', 'glass-regular', 'glass-clear', 'material-ultrathin', 'material-thin', 'material-regular', 'material-thick', 'code-header-bg'], cor('superficie'));
    grupo(['bg-subtle', 'bg-muted'], cor('elevada'));
    grupo(['text', 'text-strong', 'select-ink', 'vibrancy-label'], cor('texto'));
    grupo(['text-muted', 'text-soft', 'vibrancy-label-secondary', 'vibrancy-label-tertiary'], cor('secundario'));
    grupo(['text-faint', 'vibrancy-label-quaternary'], cor('discreto'));
    grupo(['border', 'material-separator'], cor('linha', .16));
    grupo(['border-soft'], cor('linha', .09));
    grupo(['border-strong', 'border-selected'], cor('linha', .3));
    grupo(['bg-fill', 'vibrancy-fill'], cor('linha', .12));
    grupo(['bg-fill-secondary', 'vibrancy-fill-secondary'], cor('linha', .08));
    grupo(['bg-fill-tertiary', 'vibrancy-fill-tertiary', 'bg-hover'], cor('linha', .05));
    grupo(['accent', 'accent-strong', 'accent-hover', 'blue', 'brand', 'brand-ink', 'brand-text', 'brand-weak'], cor('destaque'));
    grupo(['accent-soft', 'accent-tint', 'brand-soft', 'brand-surface', 'blue-bg'], cor('destaque', .12));
    grupo(['blue-border'], cor('destaque', .3));
    grupo(['accent-contrast'], cor('sobreDestaque'));
    grupo(['green'], cor('sucesso'));
    grupo(['green-bg'], cor('sucesso', .12));
    grupo(['green-border'], cor('sucesso', .3));
    grupo(['red'], cor('erro'));
    grupo(['red-bg'], cor('erro', .12));
    grupo(['red-border'], cor('erro', .3));
    grupo(['amber'], cor('aviso'));
    grupo(['amber-bg'], cor('aviso', .12));
    grupo(['purple'], cor('destaque'));
    grupo(['purple-bg'], cor('destaque', .12));
    grupo(['purple-border'], cor('destaque', .3));
    grupo(['scrim-tint'], cor('fundo', .8));
    grupo(['glass-edge-highlight'], cor('linha', .12));
    return `html:root {
        ${Object.entries(variaveis).map(([nome, valor]) => `${nome}: ${valor} !important;`).join('\n')}
        color-scheme: ${tema.escuro ? 'dark' : 'light'} !important;
    }
    html, body { background-color: var(--bg-app) !important; color: var(--text) !important; }
    .entry-nav-rail { --rail-ink-quiet: var(--text-muted) !important; background-color: ${cor('lateral')} !important; }
    .entry-main--scroll { --entry-content-surface: var(--bg) !important; background: var(--bg) !important; }
    .home-hero__title { color: var(--text-strong) !important; }
    .viewer-toolbar, .composer-shell, .workspace-shell .workspace-tab.is-active,
    .app .df-panel, .app .df-main, .app .df-body { background: var(--bg-panel) !important; color: var(--text) !important; }
    [class*="ChatRoot"], .chat-skin, .chat-composer-fixed-layer {
        --chat-floating-card-bg: var(--bg-panel) !important;
        --chat-floating-card-text: var(--text) !important;
        --chat-confirm-surface: var(--bg-panel) !important;
        --chat-anim-ink: var(--text) !important;
    }
    .msg.user { --chat-user-bubble-ground: var(--bg-subtle) !important; --bub-bg: var(--bg-subtle) !important; }
    .msg.user .user-text { color: var(--text) !important; }
    `;
}
