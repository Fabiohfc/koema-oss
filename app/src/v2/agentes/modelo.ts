import type { Agentes, Tmux } from '../api';

export type EstadoVivo = 'trabalhando' | 'esperando' | 'parado' | 'encerrado' | 'sem_registro';
export function estadoVivo(valor: string): EstadoVivo {
    if (['busy', 'trabalhando', 'andando'].includes(valor)) return 'trabalhando';
    if (['waiting', 'esperando', 'esperando_voce'].includes(valor)) return 'esperando';
    if (valor === 'ended') return 'encerrado';
    return ['idle', 'parado', 'parou', 'concluida'].includes(valor) ? 'parado' : 'sem_registro';
}
export function identidade(id: string) {
    let hash = 2166136261;
    for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
    return { cor: hash % 5, forma: Math.floor(hash / 5) % 5 };
}
export function ultimaFala(tela: string[]) {
    const fala = [...tela].reverse().find((l) => /^\s*[●•]\s+\S/.test(l) && !/^\s*[●•]\s+(Ran|Explored|Called|Read|Edited|Updated|Searched|Wrote|Bash|Worked)\b/.test(l));
    return fala?.replace(/^\s*[●•]\s+/, '').replace(/^\d+\.\s+/, '').trim() ?? '';
}
export const estadoTerminal = (s: Tmux, agora: number): EstadoVivo => s.precisa ? 'esperando' : agora - s.atividade < 90e3 ? 'trabalhando' : 'parado';
export interface Pessoa {
    id: string; avatarId: string; nome: string; papel: string; grupo: string; estado: EstadoVivo; previa: string; em: number; terminal?: Tmux; dono?: boolean;
}
export function pessoas(d: Agentes, agora: number): Pessoa[] {
    return [
        ...(d.tmux ?? []).map((s): Pessoa => ({ id: `terminal:${s.nome}`, avatarId: s.nome, nome: s.pasta?.split('/').filter(Boolean).pop() || s.nome,
            papel: s.comando || 'Terminal', grupo: 'Terminais abertos', estado: estadoTerminal(s, agora), previa: ultimaFala(s.tela) || s.precisa || 'Sem fala nas últimas linhas.', em: s.atividade, terminal: s })),
        ...d.sessoes.map((s): Pessoa => ({ id: `sessao:${s.id}`, avatarId: s.id, nome: `${s.origem} · ${s.pasta || '~'}`, papel: 'Sessão', grupo: 'Sessões em 24 h', estado: estadoVivo(s.estado), previa: s.fazendo || 'Sem comando registrado.', em: s.atualizado })),
        ...(d.claude ?? []).map((c): Pessoa => ({ id: `claude:${c.id}`, avatarId: c.id, nome: c.projeto, papel: ({ ferramenta: 'usou ferramenta', pedido: 'recebeu pedido', resposta: 'respondeu' } as Record<string, string>)[c.tipo || ''] || c.tipo || 'Claude Code', grupo: 'Conversas recentes', estado: 'parado', dono: c.tipo === 'pedido', previa: c.passo || 'Sem fala registrada.', em: c.atualizado })),
    ];
}
