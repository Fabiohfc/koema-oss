// Preferências deste computador (aparência e conversa). Guardadas no navegador, aplicadas na hora.
// A chave leva a versão: se o formato mudar, sobe o número e o estado antigo é ignorado em vez de sombrear o novo.
import { useSyncExternalStore } from 'react';

export interface Prefs {
    tema: 'escuro' | 'claro' | 'sistema';
    densidade: 'confortavel' | 'compacta';
    fonte: 13 | 14 | 15 | 16;
    lateralRecolhida: boolean;
    inicio: 'conversa' | 'hoje';
    enter: 'envia' | 'quebra';
    // Onda 18d (P0-1): cada uma tem efeito: ordem da lista de conversas (lateral), passos abertos na conversa, aviso de resposta pronta.
    // "Iniciar com o sistema" e "Fechar minimiza" moram no processo do app (Electron); "Confiar nas pastas", no servidor.
    ordenarConversas: 'recentes' | 'alfabetica';
    mostrarEtapasAgente: boolean;
    notifDesktop: boolean;
    notifSom: boolean;
}
const CHAVE = 'koema_prefs_v2';
const PADRAO: Prefs = { tema: 'escuro', densidade: 'confortavel', fonte: 14, lateralRecolhida: false, inicio: 'conversa', enter: 'envia',
    ordenarConversas: 'recentes', mostrarEtapasAgente: true, notifDesktop: true, notifSom: false };
const VALE: { [K in keyof Prefs]: readonly Prefs[K][] } = {
    tema: ['escuro', 'claro', 'sistema'], densidade: ['confortavel', 'compacta'], fonte: [13, 14, 15, 16],
    lateralRecolhida: [false, true], inicio: ['conversa', 'hoje'], enter: ['envia', 'quebra'],
    ordenarConversas: ['recentes', 'alfabetica'], mostrarEtapasAgente: [true, false],
    notifDesktop: [true, false], notifSom: [true, false],
};
function le(): Prefs {
    let g: Record<string, unknown> = {};
    try {
        const bruto = window.localStorage.getItem(CHAVE);
        // sem a chave nova: herda só o tema e a lateral das chaves soltas de antes (koema_theme, koema_lateral)
        g = bruto ? JSON.parse(bruto) : { tema: window.localStorage.getItem('koema_theme') === 'light' ? 'claro' : 'escuro', lateralRecolhida: window.localStorage.getItem('koema_lateral') === '0' };
    } catch { /* armazenamento indisponível ou torto: padrão */ }
    const p = { ...PADRAO } as Record<string, unknown>;
    for (const k of Object.keys(PADRAO) as (keyof Prefs)[]) if ((VALE[k] as readonly unknown[]).includes(g?.[k])) p[k] = g[k];
    return p as unknown as Prefs;
}
let atual = le();
const ouvintes = new Set<() => void>();
const escuroDoSistema = window.matchMedia('(prefers-color-scheme: dark)');
export const temaEscuro = (p: Prefs = atual) => (p.tema === 'sistema' ? escuroDoSistema.matches : p.tema === 'escuro');

/** Põe as preferências no documento: tema, densidade e tamanho do texto (os tokens de tipo derivam do corpo). */
function aplica() {
    const r = document.documentElement, escuro = temaEscuro();
    r.classList.toggle('dark', escuro);
    r.dataset.densidade = atual.densidade;
    r.style.setProperty('--k-fs-md', `${atual.fonte}px`);
    r.style.setProperty('--k-fs-sm', `${atual.fonte - 1}px`);
    r.style.setProperty('--k-fs-xs', `${Math.max(12, atual.fonte - 2)}px`);
    r.style.setProperty('--k-fs-2xl', `${atual.fonte + 1}px`);
    // o fundo da janela do app acompanha o tema (não pisca ao abrir); no navegador `api` não existe
    (window as unknown as { api?: { send: (c: string, d: unknown) => void } }).api?.send('janela', escuro ? 'escuro' : 'claro');
}
aplica();
escuroDoSistema.addEventListener('change', () => { if (atual.tema === 'sistema') { aplica(); ouvintes.forEach((f) => f()); } });

// Outra janela do app (Configurações em janela separada) mudou as preferências: esta aplica na hora.
window.addEventListener('storage', (e) => { if (e.key === CHAVE) { atual = le(); aplica(); ouvintes.forEach((f) => f()); } });

export const prefs = () => atual;
export function mudaPrefs(m: Partial<Prefs>) {
    atual = { ...atual, ...m };
    try { window.localStorage.setItem(CHAVE, JSON.stringify(atual)); } catch { /* vale só nesta sessão */ }
    aplica(); ouvintes.forEach((f) => f());
}
export const usePrefs = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, prefs);
