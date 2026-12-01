// Entrega só invalida a partir do registro que produziu o artefato, não da quantidade de turnos renderizados.
export interface PulsoEntrega { sessao: string; turno: number; seq: number }
export interface EventoEntrega { session_id?: unknown; seq?: unknown; turn?: unknown; origin?: unknown; type?: unknown; payload?: Record<string, unknown> }
const positivo = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const produz = (e: EventoEntrega) => (e.type === 'file.changed' && typeof e.payload?.sha_depois === 'string' && /^[a-f0-9]{64}$/.test(e.payload.sha_depois))
    || (e.type === 'plan.proposed' && typeof e.payload?.id === 'string' && Boolean(e.payload.id));
export function criaGatilhoEntrega(sessao: string, desde: number, notifica: (fim: PulsoEntrega) => void) {
    const turnos = new Map<number, { producao?: number; fim?: number; emitido?: boolean }>();
    const valida = (e: EventoEntrega) => e.session_id === sessao && e.origin === 'servidor' && positivo(e.seq) && positivo(e.turn);
    function registra(e: EventoEntrega, historico: boolean) {
        if (!valida(e) || !positivo(e.seq) || !positivo(e.turn)) return;
        if (historico ? (e.seq > desde || !produz(e)) : e.seq <= desde) return;
        const producao = produz(e);
        if (!producao && e.type !== 'turn.end') return;
        const t = turnos.get(e.turn) || {};
        if (t.emitido) return;
        if (producao) t.producao = Math.min(t.producao ?? e.seq, e.seq);
        else t.fim ??= e.seq;
        turnos.set(e.turn, t);
        if (t.fim !== undefined && t.producao !== undefined && t.producao < t.fim) {
            t.emitido = true;
            notifica({ sessao, turno: e.turn, seq: t.fim });
        }
    }
    return {
        evento: (e: EventoEntrega) => registra(e, false),
        historico: (eventos: EventoEntrega[]) => {
            // A leitura que já acompanha a abertura pode semear um turno iniciado antes do cursor.
            // Um turno já terminado no histórico não dispara releitura nem ocupa o estado do fluxo novo.
            const encerrados = new Set(eventos.filter((e) => valida(e) && positivo(e.seq) && e.seq <= desde && e.type === 'turn.end').map((e) => e.turn));
            for (const e of eventos) if (!encerrados.has(e.turn)) registra(e, true);
        },
    };
}

interface Retrato<T> { sessao: string; dado: T | null; erro: boolean; carregando: boolean }
export function criaLeituraEntrega<T>(carrega: (sessao: string) => Promise<T>) {
    const ouvintes = new Set<() => void>();
    let g = 0, estado: Retrato<T> = { sessao: '', dado: null, erro: false, carregando: false };
    const pinta = (prox: Retrato<T>) => { estado = prox; ouvintes.forEach((f) => f()); };
    const rele = async (sessao: string) => {
        if (!sessao || estado.sessao !== sessao) return;
        const atual = ++g;
        if (!estado.carregando) pinta({ ...estado, carregando: true });
        try {
            const dado = await carrega(sessao);
            if (atual === g) pinta({ sessao, dado, erro: false, carregando: false });
        } catch {
            if (atual === g) pinta({ sessao, dado: estado.dado, erro: true, carregando: false });
        }
    };
    return {
        inscreve: (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; },
        retrato: () => estado,
        abre: (sessao: string) => { pinta({ sessao, dado: null, erro: false, carregando: true }); return rele(sessao); },
        fecha: () => { ++g; pinta({ sessao: '', dado: null, erro: false, carregando: false }); },
        rele,
    };
}
