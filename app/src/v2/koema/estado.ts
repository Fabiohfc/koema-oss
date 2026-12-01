import type { Proj } from '../conversas';
import type { Vivo } from '../api';

export type EstadoKoema = 'pensando' | 'trabalhando' | 'esperando' | 'silencio';
export const rotulos: Record<EstadoKoema, string> = {
    pensando: 'pensando', trabalhando: 'trabalhando', esperando: 'esperando você', silencio: 'em silêncio',
};
/** Só a projeção do harness comprova atividade; motor ocupado pode pertencer a outro aplicativo. */
export function estadoConversa(h?: Proj | null, pensando = '', ferramenta = false): EstadoKoema {
    if (!h) return 'silencio';
    if (h.status === 'waiting_approval' || h.perguntas?.some(p => p.estado === 'pendente') || h.plano.atual?.estado === 'proposto') return 'esperando';
    if (h.status !== 'running') return 'silencio';
    return pensando || !ferramenta ? 'pensando' : 'trabalhando';
}
export function estadoAgora(v: Pick<Vivo, 'caixa' | 'semConexao'>): EstadoKoema | null {
    // Sem observação atual, a atividade é desconhecida; nunca anunciar repouso.
    if (v.semConexao || !v.caixa) return null;
    if (v.caixa.total > 0 || v.caixa.sessoes.some(s => s.estado === 'waiting_approval')) return 'esperando';
    return v.caixa.sessoes.some(s => s.estado === 'running') ? 'trabalhando' : 'silencio';
}
/** Gravação e vozes por identificar não provam execução do transcritor. */
export function estadoReuniao(d?: { transcrevendo?: boolean } | null, erro = false): EstadoKoema {
    return !erro && d?.transcrevendo === true ? 'trabalhando' : 'silencio';
}

export type ConectividadeKoema = 'conectada' | 'sem_servico_central' | 'sem_motor' | 'verificando';
export const rotulosConexao: Record<ConectividadeKoema, string> = {
    conectada: 'conectada', sem_servico_central: 'sem o serviço principal: decisões e pendências não atualizam agora', sem_motor: 'sem motor', verificando: 'verificando conexão',
};
/** O central alimenta decisões/quadro. Motor indisponível difere de motor sem modelo. */
export function conectividadeAgora(v: Pick<Vivo, 'semConexao' | 'carregou' | 'hoje' | 'motor'>, central?: { gateway?: string } | null): ConectividadeKoema {
    if (central === null) return 'sem_servico_central';
    if (central && central.gateway !== 'online') return 'sem_servico_central';
    if (!v.carregou) return 'verificando';
    if (v.semConexao || !v.hoje || (v.hoje.decisoes == null && v.hoje.pendencias == null)) return 'sem_servico_central';
    if (!v.motor || v.motor.ativos == null) return 'sem_motor';
    return 'conectada';
}

