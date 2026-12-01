// Onda 19e · tipos do que o processo principal usa da camada de plataforma da ponte (os módulos são JavaScript puro, sem dependência).
declare module '*/modulos/desktop.cjs' {
    export function criarVista(opcoes: { electron: { WebContentsView: typeof import('electron').WebContentsView; session: typeof import('electron').session }; janela: import('electron').BrowserWindow; origem: string; prefixo: string; entrada: string; chave: string; preload?: string; hosts?: string[]; aoEstado?: (s: string) => void }): Promise<{
        wc: import('electron').WebContents; prefixo: string; permite: (url: string) => boolean;
        fechar: () => void; posicionar: (b: unknown) => void; bloquear: (v: boolean) => void;
    }>;
}
declare module '*/plataforma/portas.mjs' {
    export function portaLivre(preferida: number, opcoes?: { tentativas?: number; host?: string }): Promise<{ porta: number; preferida: boolean }>;
    export function portaEstaLivre(porta: number, host?: string): Promise<boolean>;
}
declare module '*/plataforma/partida.mjs' {
    export function decidir(opcoes?: { env?: NodeJS.ProcessEnv; casa?: string; plataforma?: string }): { modo: 'ensaio' | 'dono' | 'portatil'; portatil: boolean; dados: string; casaKoema: string; hub: string };
}
declare module '*/plataforma/identidade.mjs' {
    export const ROTA_IDENTIDADE: string;
    export const FRASE_OUTRO_KOEMA: string;
    export function decideConvivencia(o: { quemResponde: 'koema' | 'outro' | 'nada'; resposta: { app?: string; versao_app?: string | null; instancia?: string } | null; versaoApp: string; instanciaNossa?: string | null }): 'livre' | 'outra_porta' | 'nosso' | 'usar_este';
}
