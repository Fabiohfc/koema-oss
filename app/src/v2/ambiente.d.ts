/** Data-hora ISO do build da tela (definida no vite.config.ts / vite.web.config.ts). */
declare const __KOEMA_BUILD__: string;
declare module '*/harness/falhas.mjs' {
    export function classificarFalha(erro: unknown): { tipo: string; titulo: string; orientacao: string; acao: string; podeRepetir: boolean };
}
interface Window {
    koemaOpenBot?: { estado: () => Promise<{ noAr: boolean; motor: string | null; falta: string[] }>; abrir: (id: string) => Promise<{ erro?: string }>; posicionar: (area: unknown) => void; fechar: (id: string) => Promise<unknown>; inicio: () => Promise<unknown>; tema: (tema: unknown) => Promise<unknown> };
    koemaOpenDesign?: { abrir: (id: string, projeto?: string) => Promise<{ erro?: string }>; posicionar: (area: unknown) => void; fechar: (id: string) => Promise<unknown>; inicio: () => Promise<unknown>; tema: (tema: unknown) => Promise<unknown> };
    koemaModulos?: { abrir: (d: unknown) => Promise<{ erro?: string }>; fechar: (id: string) => Promise<unknown>; permissoesMudando: (nome: string) => Promise<unknown>; estado: (fn: (d: { id: string; texto: string }) => void) => () => void; posicionar: (d: unknown) => void; dialogo: (aberto: boolean) => boolean };
}
declare module '*/modulos/hospedeiro.js' {
    export function montaQuadro(alvo: HTMLElement, modulo: unknown): { desmonta: () => void };
}
