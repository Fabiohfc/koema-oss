// D1034 · Automático: a tabela classe → modelo e o bake-off automático que a alimenta. A tabela só sai do padrão pelo clique,
// e o servidor recusa modelo sem avaliação medida que vale agora (ganho mínimo sobre o padrão, 100% na suíte).
import { useEffect, useRef, useState } from 'react';
import { useRota, doisTempos, erroLegivel, num, nomeModelo } from './api';
import { Chip, Vazio, avisa, confirma } from './kit';

interface Opcao { modelo: string; ok: boolean; resumo?: string; motivo?: string }
interface Classe { id: string; nome: string; editavel: boolean; fixo: string | null; modelo: string; opcoes: Opcao[]; placar: { vencedor: string; resumo: string } | null }
interface Politica { padrao: string; avaliacoes_cadastradas: number; erro_avaliacoes: string | null; classes: Classe[] }
interface Feito { model: string; task: string; pass_rate: number; median_seconds: number; ttft_median_seconds: number | null; tok_s_median: number | null }
interface Rodada { desde: string; ate?: string; motivo: string; modelos: string[]; feitos: Feito[]; erros: string[] }
interface Situacao { rodando: Rodada | null; ultimo: Rodada | null; proxima: string; intervalo_horas: number; suite: { nome: string; casos: number } }

const TAREFA: Record<string, string> = { general: 'conversa', coding: 'código', reasoning: 'número', extraction: 'extração' };
const quando = (iso?: string) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export default function AutomaticoTabela() {
    const pol = useRota<Politica>('modelos/politica'), sit = useRota<Situacao>('modelos/bakeoff-auto', 20_000);
    const [indo, setIndo] = useState<string | null>(null);
    const fimVisto = useRef<string | undefined>(undefined), fim = sit.dado?.ultimo?.ate, recarrega = pol.denovo;
    useEffect(() => { if (fimVisto.current !== undefined && fim !== fimVisto.current) recarrega(); fimVisto.current = fim ?? ''; }, [fim, recarrega]); // rodada nova: a tabela relê as avaliações
    if (!pol.dado) return pol.erro ? <Vazio erro titulo="Política de modelos indisponível" sub="O servidor não leu o arquivo de política." /> : null;
    const p = pol.dado, s = sit.dado, r = s?.rodando ?? s?.ultimo ?? null;
    const medir = async () => { setIndo('medir'); try { if (await doisTempos('modelos/bakeoff-auto/rodar', {}, (resumo) => confirma({ titulo: 'Medir os modelos agora?', linhas: resumo.split('\n'), rotulo: 'Medir' }))) sit.denovo(); } catch (e) { avisa(erroLegivel(e), true); } finally { setIndo(null); } };
    const trocar = async (c: Classe, modelo: string) => {
        setIndo(c.id);
        try {
            const d = await doisTempos<{ feito: string }>('modelos/politica', { classe: c.id, modelo }, (resumo) => confirma({ titulo: `Mudar a tabela do Automático (${c.nome})?`, linhas: resumo.split('\n'), rotulo: 'Mudar' }));
            if (d) { avisa(d.feito); pol.denovo(); }
        } catch (e) { avisa(erroLegivel(e), true); } finally { setIndo(null); }
    };
    return <div className="px-4 py-3 space-y-4 text-k-sm">
        <section aria-label="Bake-off automático" className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-koema-text">Bake-off automático</span>
                {s?.rodando ? <Chip tom="azul" ponto>medindo agora: {s.rodando.modelos.map(nomeModelo).join(', ')}</Chip> : <Chip tom="verde">roda sozinho a cada {s?.intervalo_horas ?? 24} h, com a máquina ociosa</Chip>}
                <button className="k-btn ml-auto" disabled={Boolean(s?.rodando) || indo === 'medir'} onClick={medir}>{s?.rodando ? 'Medindo…' : 'Medir agora'}</button>
            </div>
            <p className="k-meta">Suíte {s?.suite.nome} ({s?.suite.casos} casos: 3 por tarefa, 3 repetições cada). Última rodada: {quando(s?.ultimo?.ate)} ({s?.ultimo?.motivo ?? 'nenhuma'}). Próxima: {s?.proxima?.includes('T') ? quando(s.proxima) : s?.proxima}.</p>
            {r && r.feitos.length > 0 && <table className="w-full text-left">
                <thead><tr className="k-meta"><th className="py-1">Modelo</th><th>Tarefa</th><th>Acerto</th><th>Tempo (mediana)</th><th>1ª resposta</th><th>tok/s</th></tr></thead>
                <tbody>{r.feitos.map((f) => <tr key={`${f.model}-${f.task}`} className="k-rowline">
                    <td className="py-1 pr-2">{nomeModelo(f.model)}</td><td>{TAREFA[f.task] ?? f.task}</td>
                    <td className={f.pass_rate === 1 ? 'text-koema-ok' : 'text-koema-warn'}>{num(f.pass_rate * 100)}%</td>
                    <td>{num(f.median_seconds, 2)} s</td><td>{f.ttft_median_seconds == null ? '—' : `${num(f.ttft_median_seconds, 2)} s`}</td><td>{f.tok_s_median == null ? '—' : num(f.tok_s_median, 1)}</td>
                </tr>)}</tbody>
            </table>}
            {r?.erros.map((e) => <p key={e} className="text-koema-warn">{e}</p>)}
        </section>
        <section aria-label="Tabela do Automático" className="space-y-1">
            <div className="font-medium text-koema-text">Tabela do Automático <span className="k-meta">· padrão {nomeModelo(p.padrao)} · {p.avaliacoes_cadastradas} avaliações cadastradas{p.erro_avaliacoes ? ` · ${p.erro_avaliacoes}` : ''}</span></div>
            <ul className="space-y-1">{p.classes.map((c) => {
                const ok = c.opcoes.filter((o) => o.ok), presa = c.opcoes.find((o) => o.modelo === c.modelo);
                return <li key={c.id} className="k-rowline py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="min-w-[9rem] font-medium">{c.nome}</span>
                    <span className="text-koema-accent">{nomeModelo(c.modelo)}</span>
                    <span className="k-meta min-w-0 flex-1">{c.fixo ? `fixo: ${c.fixo}` : c.modelo === p.padrao ? (c.placar?.vencedor === p.padrao ? `por avaliação: ${c.placar.resumo}` : c.placar ? `padrão; mais rápido medido: ${c.placar.resumo}` : 'padrão, sem avaliação comparável') : presa?.resumo ?? ''}</span>
                    {c.editavel && <select aria-label={`Modelo para ${c.nome}`} className="k-input !w-auto" value={c.modelo} disabled={indo === c.id} onChange={(e) => trocar(c, e.target.value)}>
                        {c.opcoes.map((o) => <option key={o.modelo} value={o.modelo} disabled={!o.ok}>{nomeModelo(o.modelo)}{o.ok ? (o.modelo === p.padrao ? ' (padrão)' : ` · ${o.resumo}`) : ` · sem avaliação: ${o.motivo}`}</option>)}
                    </select>}
                    {c.editavel && ok.length <= 1 && c.placar?.vencedor !== p.padrao && <span className="k-meta w-full">Nenhum outro modelo tem avaliação que vale agora para {c.nome}.</span>}
                </li>;
            })}</ul>
        </section>
    </div>;
}
