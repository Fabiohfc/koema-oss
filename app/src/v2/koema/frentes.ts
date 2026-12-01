import type { Evento } from '../api';
import type { Proj, NoTurno, No } from '../conversas';

/** Ordena uma cópia: a projeção recebida continua intacta. Sem data vai ao fim. */
export function maisRecentes<T>(itens: readonly T[], data: (item: T) => number | null | undefined): T[] {
    return [...itens].sort((a, b) => (data(b) ?? 0) - (data(a) ?? 0));
}
/** Só chamadas das ferramentas nomeadas da Koema comprovam a atribuição; origem genérica não basta. */
export function eventoDaKoema(e: Pick<Evento, 'acao'>): boolean {
    return /^mcp:koema_/.test(e.acao);
}

const caminhoNormal = (s: string) => s.replace(/\\/g, '/').replace(/\/+$/, '');
/** A árvore confirma execução, a chamada confirma ferramenta e caminho. Aprovação ou histórico não animam. */
export function atividadeArquivo(h: Proj | null, arvore: NoTurno[], pasta: string, arquivo?: string): 'lendo' | 'gravando' | null {
    if (!h || h.status !== 'running' || !pasta) return null;
    const turno = [...h.turnos].reverse().find(t => t.estado === 'rodando');
    if (!turno) return null;
    const ids = new Set<string>();
    const visita = (n: No) => { if (n.resultado === 'rodando') ids.add(n.id); n.filhos.forEach(visita); };
    arvore.filter(n => n.turno === turno.turno).forEach(visita);
    const base = caminhoNormal(pasta), alvo = arquivo ? caminhoNormal(arquivo) : null;
    for (const c of h.chamadas) {
        if (c.turno !== turno.turno || c.ok !== null || !ids.has(c.call_id)) continue;
        const modo = c.nome === 'ler_arquivo' ? 'lendo' : ['gravar_arquivo', 'editar_arquivo', 'mover_arquivo'].includes(c.nome || '') ? 'gravando' : null;
        const args = c.args as { caminho?: unknown } | null;
        if (!modo || typeof args?.caminho !== 'string') continue;
        const atual = caminhoNormal(args.caminho);
        if (alvo ? atual === alvo : atual.startsWith(base + '/')) return modo;
    }
    return null;
}
