import SessoesSupervisionadas from './SessoesSupervisionadas';
import { useRef, useState } from 'react';
import { erroLegivel, manda, plural, useRota } from './api';

type Modo = 'map-reduce' | 'best-of-n' | 'parallel-refinement' | 'sandbox-probe';
type Missao = { id: string; fatia: string; briefing: string };
type Relatorio = { summary: string; key_findings?: { claim: string; evidence: string }[]; recommended_next_action?: string };
type Clone = { id: string; fatia: string; estado: string; conta: string | null; motivo: string | null; reconciliado: boolean; teve_relatorio: boolean; relatorio: Relatorio | null };
type Lote = { lote: string; estado: string; criado: number; clones: Clone[] };
type Conta = { id: string; nome: string; modelo: string | null; saude: string; observacao: string; aguarde_ate: number | null };
type Visao = { contas: Conta[]; capacidade: number; na_fila: number; rodando: number; retidos: number; lotes: Lote[] };

const MODOS: Record<Modo, string> = { 'map-reduce': 'Dividir e juntar', 'best-of-n': 'Abordagens diferentes', 'parallel-refinement': 'Refinar em paralelo', 'sandbox-probe': 'Sondagem textual' };
const ESTADOS: Record<string, string> = { fila: 'Na fila', rodando: 'Em execução', andando: 'Em andamento', fim: 'Concluído', com_falhas: 'Com falhas', falhou: 'Falhou', cancelado: 'Cancelado', interrompido: 'Interrompido' };
const SAUDE: Record<string, string> = { ocupada: 'Ocupada', reconciliar: 'Vaga aguardando confirmação', login: 'Precisa entrar', gateway: 'Recusada pelo gateway', limite: 'Limite observado' };
const FORMATO = 'rounded-md border border-koema-line/20 bg-koema-surface px-2.5 py-2 text-k-sm text-koema-text w-full';
const missao = (n: number): Missao => ({ id: 'c-' + n, fatia: '', briefing: '' });
const horario = (ts: number) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function PainelEnxame() {
    const [aberto, abre] = useState(false), [form, mostraForm] = useState(false);
    const [modo, mudaModo] = useState<Modo>('map-reduce'), [publico, marca] = useState(false);
    const [missoes, define] = useState([missao(1)]), numero = useRef(1);
    // Mantém só pelo formulário da janela, sem storage. Uma nova tentativa idêntica recebe o mesmo recibo.
    const tentativa = useRef<{ corpo: string; solicitacao: string } | null>(null);
    const [selecionado, selecionar] = useState<string | null>(null);
    const [emAcao, ocupa] = useState(false), [mensagem, avisa] = useState('');
    const { dado, erro, denovo } = useRota<Visao>(aberto ? 'a/enxame/estado' + (selecionado ? '?lote=' + encodeURIComponent(selecionado) : '') : null, 3000);
    const contas = dado?.contas ?? [], lote = dado?.lotes.find(x => x.lote === selecionado);
    const alterar = (id: string, parte: Partial<Missao>) => define(xs => xs.map(x => x.id === id ? { ...x, ...parte } : x));
    const iniciar = async () => {
        ocupa(true); avisa('');
        try {
            const pedido = { publico, modo, clones: missoes };
            const corpo = JSON.stringify(pedido);
            if (tentativa.current?.corpo !== corpo) tentativa.current = { corpo, solicitacao: crypto.randomUUID() };
            const r = await manda<{ lote: string }>('a/enxame/iniciar', { ...pedido, solicitacao: tentativa.current.solicitacao });
            tentativa.current = null;
            selecionar(r.lote); mostraForm(false); define([missao(1)]); numero.current = 1; marca(false); denovo();
            avisa('Lote enviado à fila.');
        } catch (e) { avisa(erroLegivel(e)); }
        finally { ocupa(false); }
    };
    const cancelar = async (id: string) => {
        ocupa(true);
        try { await manda('a/enxame/cancelar', { lote: id }); avisa('Cancelamento solicitado.'); denovo(); }
        catch (e) { avisa(erroLegivel(e)); }
        finally { ocupa(false); }
    };
    const reconciliar = async (lote: string, id: string) => {
        if (!window.confirm('Você verificou que a execução anterior já terminou ou foi encerrada? Isso libera a vaga sem repetir a missão.')) return;
        ocupa(true);
        try { await manda('a/enxame/reconciliar', { lote, id, confirmadoSemAtivo: true }); avisa('Vaga liberada. A missão não foi reenviada.'); denovo(); }
        catch (e) { avisa(erroLegivel(e)); }
        finally { ocupa(false); }
    };
    return <details className="k-detalhe" data-enxame onToggle={e => abre(e.currentTarget.open)}>
        <summary>Enxame</summary>
        {aberto && <div className="space-y-3 p-1 pb-2 text-k-sm">
            <SessoesSupervisionadas />
            {!dado || erro ? <p role="status" className="k-meta">{erro ? 'Enxame indisponível nesta instância.' : 'Lendo fila e assinaturas…'}</p> : <>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                    <p className="k-meta">{dado.rodando} de {dado.capacidade} em execução · {plural(dado.na_fila, 'missão na fila', 'missões na fila')}{dado.retidos > 0 && ' · ' + plural(dado.retidos, 'vaga aguarda confirmação', 'vagas aguardam confirmação')}</p>
                    <button type="button" className="k-btn k-btn-sm" aria-expanded={form} disabled={!contas.length} onClick={() => mostraForm(!form)}>{form ? 'Fechar formulário' : 'Novo lote'}</button>
                </div>
                {mensagem && <p className="k-meta break-words" role="status">{mensagem}</p>}
                {form && <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (publico && !emAcao) void iniciar(); }}>
                    <label className="block max-w-72 text-koema-text">
                        Modo de trabalho
                        <select className={FORMATO} value={modo} onChange={e => mudaModo(e.target.value as Modo)}>{Object.entries(MODOS).map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select>
                    </label>
                    {missoes.map((x, i) => <fieldset key={x.id} className="space-y-1">
                        <legend className="k-label">{'Missão ' + (i + 1)}</legend>
                        <label className="block text-koema-text">Nome da fatia<input className={FORMATO} required maxLength={200} value={x.fatia} onChange={e => alterar(x.id, { fatia: e.target.value })} /></label>
                        <label className="block text-koema-text">Briefing<textarea className={FORMATO} rows={3} required maxLength={12000} value={x.briefing} onChange={e => alterar(x.id, { briefing: e.target.value })} /></label>
                        {missoes.length > 1 && <button type="button" className="k-btn k-btn-sm" onClick={() => define(old => old.filter(v => v.id !== x.id))}>Remover missão</button>}
                    </fieldset>)}
                    <button type="button" className="k-btn k-btn-sm" disabled={missoes.length >= 21} onClick={() => { const m = missao(++numero.current); define(xs => [...xs, m]); }}>Adicionar missão</button>
                    <label className="flex items-start gap-2">
                        <input type="checkbox" className="mt-1" checked={publico} onChange={e => marca(e.target.checked)} />
                        <span>O material é público, sintético ou código do app liberado para estas assinaturas. Não inclui dados da empresa. O briefing fica neste perfil enquanto a missão aguarda. Não inclua chaves ou dados reservados.</span>
                    </label>
                    <button type="submit" className="k-btn" disabled={!publico || emAcao || missoes.some(x => !x.fatia.trim() || !x.briefing.trim())}>{emAcao ? 'Enviando…' : 'Iniciar lote'}</button>
                </form>}
                <details className="k-detalhe">
                    <summary>Saúde e cota das assinaturas</summary>
                    <p className="k-meta">Cota restante não informada. A saúde reflete só o que o app observou.</p>
                    {!contas.length ? <p className="k-meta">Nenhum lançador compatível localizado.</p> : <ul>
                        {contas.map(a => <li className="k-rowline py-1.5" key={a.id}>
                            <span className="text-koema-text">{a.nome}</span>
                            <span className="k-meta block">{SAUDE[a.saude] ?? (a.observacao === 'conectado' ? 'Respondeu neste processo' : 'Ainda não verificada')}{a.aguarde_ate && ' · pausa até ' + horario(a.aguarde_ate)}</span>
                        </li>)}
                    </ul>}
                </details>
                <div className="space-y-2">
                    {!dado.lotes.length ? <p className="k-meta">Nenhum lote neste perfil.</p> :
                        <label className="block text-koema-text">Lotes deste perfil
                            <select className={FORMATO} value={selecionado ?? ''} onChange={e => selecionar(e.target.value || null)}>
                                <option value="">Selecione um lote</option>
                                {dado.lotes.map(l => <option key={l.lote} value={l.lote}>{horario(l.criado)} · {plural(l.clones.length, 'missão', 'missões')} · {ESTADOS[l.estado]}</option>)}
                            </select>
                        </label>}
                    {lote && <div className="space-y-2">
                        {lote.estado === 'andando' && <button type="button" className="k-btn k-btn-sm" disabled={emAcao} onClick={() => void cancelar(lote.lote)}>Cancelar lote</button>}
                        <ul>{lote.clones.map(c => <li key={c.id} className="k-rowline py-2">
                            <p className="text-koema-text break-words">{c.fatia}</p>
                            <p className="k-meta">{ESTADOS[c.estado]}{c.conta && ' · ' + (contas.find(a => a.id === c.conta)?.nome ?? c.conta)}{c.motivo && ' · ' + c.motivo}</p>
                            {c.estado === 'interrompido' && !c.reconciliado && <button className="k-btn k-btn-sm" type="button" disabled={emAcao}
                                onClick={() => void reconciliar(lote.lote, c.id)}>Confirmar fim e liberar vaga</button>}
                            {c.teve_relatorio && !c.relatorio && <p className="k-meta">O relatório não é guardado após reiniciar.</p>}
                            {c.relatorio && <details className="k-detalhe">
                                <summary>Relatório do clone · não conferido</summary>
                                <p className="whitespace-pre-wrap break-words">{c.relatorio.summary}</p>
                                {!!c.relatorio.key_findings?.length && <ul className="space-y-1">{c.relatorio.key_findings.map((x, i) => <li key={i} className="break-words">{x.claim}<span className="k-meta block">{x.evidence}</span></li>)}</ul>}
                                {c.relatorio.recommended_next_action && <p className="k-meta break-words">{c.relatorio.recommended_next_action}</p>}
                            </details>}
                        </li>)}</ul>
                    </div>}
                </div>
            </>}
        </div>}
    </details>;
}
