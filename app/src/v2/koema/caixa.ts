type Agrupavel = { sessao: string; id: string; tipo: string; titulo: string; motivo?: string; prazo?: number };
export const chaveDaAtencao = (i: Agrupavel) => JSON.stringify([i.sessao, i.id]);

/** Somente as recusas sem prazo e com causa e texto iguais compartilham uma linha. */
export function agruparAvisos<T extends Agrupavel>(itens: T[]): { chave: string; itens: T[] }[] {
    const grupos = new Map<string, { chave: string; itens: T[] }>();
    for (const i of itens) {
        const chave = i.tipo === 'ajuda' && i.motivo === 'recusa_confidencial' && !i.prazo ? JSON.stringify([i.motivo, i.titulo]) : chaveDaAtencao(i);
        const atual = grupos.get(chave);
        if (atual) atual.itens.push(i);
        else grupos.set(chave, { chave, itens: [i] });
    }
    return [...grupos.values()];
}
