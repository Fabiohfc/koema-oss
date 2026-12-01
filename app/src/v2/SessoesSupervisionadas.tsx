import { useState } from 'react';
import { erroLegivel, manda, useRota } from './api';

type Projeto = { id: string; nome: string };
const rotuloEvento = { iniciada: 'Iniciada', pausada: 'Pausada', retomada: 'Retomada',
    concluida: 'Concluída', cancelada: 'Cancelada', falhou: 'Com falha', interrompida: 'Interrompida' };
type Evento = { seq: number; tipo: keyof typeof rotuloEvento; tentativa: number; em: number };
type Sessao = { id: string; projeto: string; tarefa: string; worktree: string; estado: string; inicio: number; tentativa?: number;
    eventos?: Evento[]; motivo: string | null; relatorio: { resumo: string; referencias: { nome: string; sha: string }[] } | null };
type Estado = { projetos: Projeto[]; sessoes: Sessao[] };
const campo = 'rounded-k-sm border border-koema-line/20 px-2 py-1.5 bg-koema-surface text-koema-text';
const raiz = 'a/enxame/sessoes/';
const rotulo: Record<string, string> = { rodando: 'Em execução', pausada: 'Pausada', concluida: 'Concluída', cancelada: 'Cancelada', falhou: 'Com falha', interrompida: 'Interrompida' };

export default function SessoesSupervisionadas() {
    const [aberto, abre] = useState(false), [atual, escolhe] = useState<string | null>(null);
    const [projeto, mudaProjeto] = useState(''), [tarefa, mudaTarefa] = useState('');
    const [ocupada, ocupa] = useState(false), [mensagem, avisa] = useState('');
    const { dado, erro, denovo } = useRota<Estado>(aberto ? raiz + 'estado' : null, 2000);
    const s = dado?.sessoes.find(x => x.id === atual);
    async function iniciar() {
        ocupa(true); avisa('');
        try {
            const r = await manda<Sessao>(raiz + 'iniciar', { projeto, tarefa: tarefa.trim() });
            escolhe(r.id); mudaTarefa(''); denovo();
        } catch (e) { avisa(erroLegivel(e)); }
        finally { ocupa(false); }
    }
    async function controlar(acao: 'cancelar' | 'pausar' | 'retomar', s: Sessao) {
        ocupa(true); avisa('');
        try { await manda(raiz + acao, acao === 'cancelar' ? { id: s.id } : { id: s.id, tentativa: s.tentativa }); denovo(); }
        catch (e) { avisa(erroLegivel(e)); }
        finally { ocupa(false); }
    }
    return <details className="k-detalhe" data-sessoes-supervisionadas onToggle={e => abre(e.currentTarget.open)}>
        <summary>Sessões supervisionadas</summary>
        {aberto && <div className="space-y-2 pt-2">
            <p className="k-meta">A tarefa lê um recorte de texto do repositório em uma área isolada. O relatório usa o modelo local. Nenhum arquivo do projeto é alterado. Retomar começa outra tentativa na mesma área, sem continuar a resposta anterior.</p>
            {erro && <p role="alert">Sessões indisponíveis nesta instância.</p>}
            {mensagem && <p role="status" className="text-koema-muted break-words">{mensagem}</p>}
            {dado && dado.projetos.length > 0 ? <form className="grid gap-2" onSubmit={e => { e.preventDefault(); if (!ocupada && projeto && tarefa.trim()) void iniciar(); }}>
                <label className="grid gap-1">Repositório da sessão
                    <select className={campo} value={projeto} required onChange={e => mudaProjeto(e.target.value)}>
                        <option value="">Escolha um repositório cadastrado</option>
                        {dado.projetos.map(x => <option key={x.id} value={x.id}>{x.nome}</option>)}
                    </select>
                </label>
                <label className="grid gap-1">O que revisar
                    <textarea className={campo} rows={2} value={tarefa} required maxLength={1200} onChange={e => mudaTarefa(e.target.value)} />
                </label>
                <button type="submit" className="k-btn k-btn-sm justify-self-start" disabled={ocupada || !projeto || !tarefa.trim()}>Iniciar revisão isolada</button>
            </form> : dado && <p className="k-meta">Cadastre um projeto em Configurações › Repositórios.</p>}
            {!!dado?.sessoes.length && <ul className="space-y-1" aria-label="Sessões de revisão">
                {dado.sessoes.map(x => <li key={x.id} className="flex flex-wrap gap-2 items-center">
                    <button className="k-btn k-btn-sm truncate max-w-full" type="button" aria-pressed={atual === x.id} onClick={() => escolhe(x.id)}>{x.tarefa} · {rotulo[x.estado] ?? x.estado}</button>
                    {x.estado === 'rodando' && !!x.tentativa && x.tentativa < 3 && <button className="k-btn k-btn-sm" type="button" disabled={ocupada} onClick={() => void controlar('pausar', x)}>Pausar sessão</button>}
                    {x.estado === 'pausada' && <button className="k-btn k-btn-sm" type="button" disabled={ocupada} onClick={() => void controlar('retomar', x)}>Retomar sessão</button>}
                    {['rodando', 'pausada'].includes(x.estado) && <button className="k-btn k-btn-sm" type="button" disabled={ocupada} onClick={() => void controlar('cancelar', x)}>Cancelar sessão</button>}
                </li>)}
            </ul>}
            {s && <section aria-label="Relatório da sessão" className="space-y-1 break-words">
                <p className="k-meta">Área {s.worktree} · {rotulo[s.estado] ?? s.estado}</p>
                {s.eventos?.length ? <ol aria-label="Eventos da sessão" className="list-decimal ps-5 k-meta">
                    {s.eventos.map(e => <li key={e.seq}>{rotuloEvento[e.tipo]} · tentativa {e.tentativa}</li>)}
                </ol> : <p className="k-meta">Sem eventos registrados para este turno.</p>}
                {s.motivo && <p>{s.motivo}</p>}
                {s.relatorio && <>
                    <p className="whitespace-pre-wrap">{s.relatorio.resumo}</p>
                    <ul aria-label="Arquivos citados">{s.relatorio.referencias.map(r => <li key={r.nome} className="k-meta" title={r.sha}>{r.nome}</li>)}</ul>
                </>}
            </section>}
        </div>}
    </details>;
}
