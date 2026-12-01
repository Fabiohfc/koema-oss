export const CORES_INTEGRADAS = {
    fundo: '--k-bg', lateral: '--k-side', superficie: '--k-surface', elevada: '--k-surface-2',
    texto: '--k-text', secundario: '--k-muted', discreto: '--k-faint', destaque: '--k-accent',
    sobreDestaque: '--k-accent-fg', linha: '--k-line', sucesso: '--k-ok', aviso: '--k-warn', erro: '--k-danger',
} as const;

export type TemaIntegrado = { escuro: boolean; cores: Record<keyof typeof CORES_INTEGRADAS, string> };

export function validarTemaIntegrado(entrada: unknown): TemaIntegrado {
    if (!entrada || typeof entrada !== 'object') throw new Error('Tema inválido.');
    const tema = entrada as TemaIntegrado;
    if (typeof tema.escuro !== 'boolean' || !tema.cores || typeof tema.cores !== 'object') throw new Error('Tema inválido.');
    const cores = {} as TemaIntegrado['cores'];
    for (const nome of Object.keys(CORES_INTEGRADAS) as (keyof typeof CORES_INTEGRADAS)[]) {
        const cor = tema.cores[nome];
        if (typeof cor !== 'string' || !/^\d{1,3} \d{1,3} \d{1,3}$/.test(cor) || cor.split(' ').some(canal => Number(canal) > 255)) throw new Error('Cor inválida.');
        cores[nome] = cor;
    }
    return { escuro: tema.escuro, cores };
}
