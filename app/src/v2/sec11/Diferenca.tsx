// Onda 19b · arquivos alterados: a diferença em duas vistas (unificada ou lado a lado), aceitar/rejeitar por arquivo e a diferença da
// sessão inteira. Rejeitar passa pela confirmação do servidor (o texto exato do que volta), como o "Desfazer turno".
// Por trecho (hunk) NÃO existe: rejeitar um trecho deixaria o arquivo diferente do que o turno registrou, e o "Desfazer turno" passaria a
// recusá-lo como "mudou por fora". Fica para uma rodada que guarde a versão por trecho.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { pega, doisTempos, erroLegivel, casa, plural } from '../api';
import { confirma, avisa, useEsc } from '../kit';
import { relerConversa } from '../conversas';
import { ladoALado, type LinhaDif } from './logica';

export interface Dif { linhas: LinhaDif[]; mais: number; menos: number; cortado: boolean }
type Vista = 'unificada' | 'lado';
const CHAVE = 'koema_dif_vista', ouvintes = new Set<() => void>();
let vista: Vista = (() => { try { return window.localStorage.getItem(CHAVE) === 'lado' ? 'lado' : 'unificada'; } catch { return 'unificada'; } })();
const trocaVista = (v: Vista) => { vista = v; try { window.localStorage.setItem(CHAVE, v); } catch { /* vale só nesta sessão */ } ouvintes.forEach((f) => f()); };
const useVista = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => vista, () => vista);

/** Chave das duas vistas; a escolha vale para todas as diferenças abertas e fica guardada nesta janela. */
export const ChaveVista = () => {
    const v = useVista(), b = (id: Vista, rotulo: string) => <button type="button" role="radio" aria-checked={v === id} data-vista={id} onClick={() => trocaVista(id)}
        className={`h-6 px-2.5 rounded-full text-k-xs ${v === id ? 'bg-koema-line/[0.14] text-koema-text font-medium' : 'text-koema-muted hover:text-koema-text'}`}>{rotulo}</button>;
    return <span role="radiogroup" aria-label="Como ver a diferença" className="inline-flex items-center gap-0.5 p-0.5 rounded-full border border-koema-line/[0.12]">{b('unificada', 'Unificada')}{b('lado', 'Lado a lado')}</span>;
};

const corL = (t: string) => (t === '+' ? 'text-koema-ok' : t === '-' ? 'text-koema-danger' : 'text-koema-faint');
/** As linhas da diferença na vista escolhida. Lado a lado rola dentro da própria caixa em tela estreita (a página não rola de lado). */
export function VistaDiferenca({ d, alto = 'max-h-72' }: { d: Dif; alto?: string }) {
    const v = useVista();
    if (d.linhas.length === 0) return <p className="k-meta px-2.5 py-1.5">Sem diferença: o arquivo está igual à versão de antes.</p>;
    if (v === 'unificada') return <pre data-dif="unificada" className={`${alto} overflow-auto px-2.5 py-1.5 font-mono text-k-xs leading-5`}>{d.linhas.map((l, i) => <span key={i} className={`block whitespace-pre-wrap break-all ${corL(l.t)}`}>
        <span aria-hidden="true" className="select-none">{l.t === '…' ? '⋯' : l.t} </span><span className="sr-only">{l.t === '+' ? 'entrou: ' : l.t === '-' ? 'saiu: ' : ''}</span>{l.s}</span>)}</pre>;
    const lado = (s: string | null, cor: string, fundo: string, rotulo: string) => <td className={`w-1/2 align-top px-2 whitespace-pre-wrap break-all ${s === null ? 'bg-koema-line/[0.03]' : fundo} ${cor}`}>{s !== null && rotulo && <span className="sr-only">{rotulo}</span>}{s}</td>;
    return <div data-dif="lado" className={`${alto} overflow-auto`}>
        <table className="w-full min-w-[520px] table-fixed border-collapse font-mono text-k-xs leading-5">
            <thead className="sr-only"><tr><th>Antes</th><th>Depois</th></tr></thead>
            <tbody>{ladoALado(d.linhas).map((p, i) => p.pulo ? <tr key={i}><td colSpan={2} aria-hidden="true" className="px-2 text-center text-koema-faint select-none">⋯</td></tr>
                : <tr key={i}>{lado(p.e, p.e === p.d ? 'text-koema-faint' : 'text-koema-danger', p.e === p.d ? '' : 'bg-koema-danger/[0.07]', p.e === p.d ? '' : 'saiu: ')}{lado(p.d, p.e === p.d ? 'text-koema-faint' : 'text-koema-ok', p.e === p.d ? '' : 'bg-koema-ok/[0.08]', p.e === p.d ? '' : 'entrou: ')}</tr>)}</tbody>
        </table>
    </div>;
}

/** Aceitar ou rejeitar UM arquivo do turno. Aceitar só registra; rejeitar devolve o arquivo (o servidor diz antes o que volta). */
export function DecideArquivo({ sessao, turno, caminho, nome, decisao, pode }: { sessao: string; turno: number; caminho: string; nome: string; decisao?: string; pode: boolean }) {
    const [ocupado, setOcupado] = useState(false);
    if (decisao) return <span data-decisao={decisao} className="k-meta">{decisao === 'aceito' ? 'aceito por você' : 'rejeitado: voltou ao que era'}</span>;
    if (!pode) return null;
    const decide = async (d: 'aceitar' | 'rejeitar') => {
        setOcupado(true);
        try {
            const r = await doisTempos<{ decisao: string }>('h/arquivo/decidir', { sessao, turno, caminho, decisao: d }, (resumo) => confirma({ titulo: 'Rejeitar a mudança deste arquivo?', linhas: resumo.split('\n').slice(1), rotulo: 'Rejeitar', perigo: true }));
            if (r) { avisa(d === 'aceitar' ? `Mudança aceita em ${nome}.` : `Rejeitado: ${nome} voltou ao que era.`); relerConversa(); }
        } catch (e) { avisa(`Não deu: ${erroLegivel(e)}.`, true); }
        setOcupado(false);
    };
    return <span className="inline-flex items-center gap-1">
        <button type="button" className="k-btn k-btn-sm !h-6" disabled={ocupado} aria-label={`Aceitar a mudança em ${nome}`} title="Fica como a Koema deixou" onClick={() => void decide('aceitar')}>Aceitar</button>
        <button type="button" className="k-btn k-btn-sm k-btn-danger !h-6" disabled={ocupado} aria-label={`Rejeitar a mudança em ${nome}`} title="Devolve só este arquivo ao que era antes do turno" onClick={() => void decide('rejeitar')}>Rejeitar</button>
    </span>;
}

interface DaSessao { arquivos: ({ caminho: string; desde_turno: number; erro?: string; existia?: boolean; apagado?: boolean } & Partial<Dif>)[]; total: number; cortado: boolean; mais: number; menos: number }
/** "Diff da sessão inteira": cada arquivo que a conversa gravou, da versão de antes da primeira escrita ao que está no disco agora. */
export function DiferencaDaSessao({ sessao, raiz }: { sessao: string; raiz: string }) {
    const [aberto, setAberto] = useState(false), [d, setD] = useState<DaSessao | string | null>(null);
    useEsc(aberto, () => setAberto(false));
    useEffect(() => {
        if (!aberto) return;
        setD(null); pega<DaSessao>(`h/diferenca_sessao?id=${sessao}`).then(setD, (e) => setD(`Não deu para abrir a diferença da sessão: ${erroLegivel(e)}.`));
    }, [aberto, sessao]);
    const nome = (c: string) => (raiz && c.startsWith(raiz) ? c.slice(raiz.length + 1) : casa(c));
    return <>
        <button type="button" data-dif-sessao className="k-btn k-btn-sm" aria-haspopup="dialog" title="Tudo o que esta conversa mudou nos arquivos, do começo até agora" onClick={() => setAberto(true)}>Diff da sessão</button>
        {aberto && <>
            <button aria-hidden tabIndex={-1} className="fixed inset-0 z-[90] bg-black/40 cursor-default" onClick={() => setAberto(false)} />
            <section role="dialog" aria-modal="true" aria-label="Diferença da sessão inteira" data-dif-sessao-painel className="k-shell fixed z-[95] inset-x-3 top-[6vh] bottom-[6vh] mx-auto max-w-[980px] flex flex-col text-left">
                <header className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 border-b border-koema-line/10">
                    <h2 className="min-w-0 flex-1 basis-[200px] !text-k-md !font-semibold text-koema-text">O que esta conversa mudou</h2>
                    <ChaveVista />
                    <button className="k-icone" aria-label="Fechar a diferença da sessão" title="Fechar (Esc)" onClick={() => setAberto(false)}><X size={16} /></button>
                </header>
                <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">
                    {d === null ? <p role="status" className="k-meta">Comparando os arquivos…</p> : typeof d === 'string' ? <p role="alert" className="text-k-sm text-koema-danger">{d}</p> : <>
                        <p className="k-meta" role="status">{plural(d.total, 'arquivo', 'arquivos')} · {d.mais} {d.mais === 1 ? 'linha' : 'linhas'} a mais, {d.menos} a menos, contra a versão de antes da primeira escrita desta conversa{d.cortado ? ` · mostrando os ${d.arquivos.length} primeiros` : ''}</p>
                        {d.arquivos.length === 0 && <p className="text-k-sm text-koema-muted">Esta conversa ainda não gravou arquivo.</p>}
                        {d.arquivos.map((a) => <article key={a.caminho} data-dif-arquivo className="rounded-k-md border border-koema-line/15">
                            <p className="flex flex-wrap items-baseline gap-x-2 px-2.5 py-1.5 border-b border-koema-line/15"><b className="font-mono text-k-xs font-medium text-koema-text break-all">{nome(a.caminho)}</b>
                                <span className="k-meta">{a.erro ? a.erro : `${a.existia ? '' : 'criado · '}${a.apagado ? 'apagado depois · ' : ''}+${a.mais} −${a.menos} · desde a resposta ${a.desde_turno}`}</span></p>
                            {!a.erro && a.linhas && <VistaDiferenca d={a as Dif} alto="max-h-80" />}
                        </article>)}
                    </>}
                </div>
            </section>
        </>}
    </>;
}
