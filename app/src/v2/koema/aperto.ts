// r24 (B) · aperto de mão da tela com o servidor: a página nasce com a versão do app que a serviu (meta koema-versao); se, depois, o que responde
// na mesma porta for um Koema de OUTRA versão (ex.: servidor antigo de teste que tomou o lugar), a tela se recusa a funcionar pela metade e diz
// a frase de leigo. A regra é a mesma de servidor/plataforma/identidade.mjs (`servidorCerto`); o teste confere que as frases são iguais.
export const FRASE_OUTRO_KOEMA = 'Há outro Koema aberto neste computador; feche-o e abra de novo.';
const ROTA = '/identidade-koema';

/** Versão que o HTML trouxe; vazio = desconhecida (servidor antigo deixa o marcador cru). */
export const versaoDaPagina = (): string => { const v = document.querySelector<HTMLMetaElement>('meta[name="koema-versao"]')?.content || ''; return v && !v.startsWith('__') ? v : ''; };
/** Só recusa quando as DUAS versões são conhecidas e diferem. */
export const servidorCerto = (pagina: string, agora: { versao_app?: string | null } | null | undefined): boolean => !(pagina && agora?.versao_app && pagina !== agora.versao_app);

let aviso: HTMLElement | null = null;
function mostra(): void {
    if (aviso || typeof document === 'undefined') return;
    aviso = document.createElement('div');
    aviso.setAttribute('role', 'alert'); aviso.setAttribute('data-outro-koema', '');
    aviso.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font:16px system-ui;background:#0f1115;color:#f5f5f7';
    aviso.textContent = FRASE_OUTRO_KOEMA;
    document.body.appendChild(aviso);
}
/** Confere uma vez; falha de rede não derruba nada (o resto da tela já mostra "sem conexão"). */
export async function confereServidor(): Promise<boolean> {
    const pagina = versaoDaPagina(); if (!pagina) return true;
    try {
        const r = await fetch(ROTA, { cache: 'no-store' }); if (!r.ok) return true;
        if (servidorCerto(pagina, await r.json())) return true;
        mostra(); return false;
    } catch { return true; }
}
export function vigiaServidor(): void {
    void confereServidor();
    window.addEventListener('focus', () => { void confereServidor(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void confereServidor(); });
}
