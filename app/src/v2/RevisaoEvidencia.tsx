import { useEffect, useRef, useState } from 'react';
import { comToken, posta, rotuloFerramenta } from './api';
import type { Plano } from './conversas';
import RevisaoDiff from './RevisaoDiff';

type Recibo = { seq: number; turno: number; nome: string; resultado: boolean; sha: string };
type Relatorio = { plano: string; passos: { passo: number; evidencia: Recibo | null }[]; recibos: Recibo[] };

const rota = 'h/plano/evidencias';
const aponta = (r: Recibo) => ({ seq: r.seq, sha: r.sha });
const desfecho = (r: Recibo) => r.resultado ? 'Resultado favorável registrado' : 'Resultado desfavorável registrado';
const textoErro = 'Não foi possível conferir a revisão. Abra o plano atual e tente de novo.';

export default function RevisaoEvidencia({ sessao, plano }: { sessao: string; plano: Plano }) {
    const [aberta, abre] = useState(false), [reler, atualiza] = useState(0);
    const [dado, recebe] = useState<Relatorio | null>(null), [erro, falha] = useState('');
    const [escolha, escolhe] = useState<Record<number, string>>({}), [ocupada, ocupa] = useState(false);
    const leituras = useRef(0);
    useEffect(() => {
        if (!aberta || ocupada) return;
        const epoca = ++leituras.current;
        const controle = new AbortController();
        const q = new URLSearchParams({ id: sessao, plano: plano.id });
        void (async () => {
            try {
                const r = await comToken('/api/k/' + rota + '?' + q, { signal: controle.signal });
                if (!r.ok) throw new Error();
                const corpo: Relatorio = await r.json();
                if (!controle.signal.aborted && epoca === leituras.current) { recebe(corpo); falha(''); }
            } catch {
                if (!controle.signal.aborted && epoca === leituras.current) { recebe(null); falha(textoErro); }
            }
        })();
        return () => controle.abort();
    }, [aberta, reler, sessao, plano.id, ocupada]);

    async function muda(passo: number, recibo: Recibo | null) {
        leituras.current++;
        ocupa(true);
        try {
            const r = await posta(rota, { sessao, plano: plano.id, passo, evidencia: recibo && aponta(recibo) });
            if (!r.ok) throw new Error();
            recebe(await r.json()); falha('');
            escolhe(m => ({ ...m, [passo]: '' }));
        } catch {
            recebe(null);
            falha(textoErro);
        } finally { ocupa(false); }
    }

    return (
        <details className="mt-4 border-y border-koema-line/20 py-1.5" onToggle={e => { if (e.target !== e.currentTarget) return; if (e.currentTarget.open) recebe(null); abre(e.currentTarget.open); }}>
            <summary className="min-h-7 cursor-pointer text-k-sm font-semibold text-koema-text focus-visible:outline-koema-accent">
                Revisão por evidência
            </summary>
            {aberta && <RevisaoDiff key={sessao + '/' + plano.id} sessao={sessao} plano={plano.id} />}
            <p className="k-meta mt-1">Vincular um recibo não aprova o plano nem executa uma ação.</p>
            {erro && <p role="alert" className="mt-2 text-k-sm">{erro} <button type="button" className="text-koema-accent underline" onClick={() => { falha(''); atualiza(n => n + 1); }}>Tentar de novo</button></p>}
            {!dado && !erro && <p className="k-meta mt-2" role="status">Consultando os recibos da sessão…</p>}
            {dado && <>
                <p className="k-meta mt-2" role="status">{dado.passos.filter(p => p.evidencia).length} de {dado.passos.length} passos com evidência vinculada.</p>
                {!dado.recibos.length && <p className="k-meta mt-2">Nenhum resultado de ferramenta para vincular nesta sessão.</p>}
                <ul className="mt-2 divide-y divide-koema-line/15">
                    {dado.passos.map(p => {
                        const r = p.evidencia, disponivel = dado.recibos.find(i => String(i.seq) === escolha[p.passo]);
                        const titulo = 'Passo ' + p.passo;
                        return <li key={p.passo} className="py-2.5 text-k-sm" aria-label={titulo}>
                            <div className="flex flex-wrap items-start gap-x-2">
                                <span className="k-meta shrink-0">{titulo}</span>
                            </div>
                            {r ? <div className="my-1 border-l-2 border-koema-accent/50 pl-2">
                                <p className="font-mono text-k-xs">#{r.seq} · turno {r.turno} · {rotuloFerramenta(r.nome)}</p>
                                <p className="k-meta">{desfecho(r)}</p>
                                <p className="k-meta break-all">SHA-256 {r.sha}</p>
                            </div> : <p className="k-meta my-1">Sem evidência</p>}
                            <div className="flex flex-wrap items-center gap-2">
                                {!!dado.recibos.length && <>
                                    <select aria-label={'Recibo para o ' + titulo.toLowerCase()} className="max-w-full min-w-0 rounded-k-sm bg-koema-line/[0.06] text-k-sm"
                                        disabled={ocupada} value={escolha[p.passo] || ''} onChange={e => escolhe(m => ({ ...m, [p.passo]: e.target.value }))}>
                                        <option value="">Escolher recibo</option>
                                        {dado.recibos.map(i => <option value={i.seq} key={i.seq}>#{i.seq} · {rotuloFerramenta(i.nome)} · {desfecho(i)}</option>)}
                                    </select>
                                    <button className="k-btn" type="button" disabled={ocupada || !disponivel || disponivel.seq === r?.seq}
                                        onClick={() => disponivel && void muda(p.passo, disponivel)}>{r ? 'Substituir recibo' : 'Vincular recibo'}</button>
                                </>}
                                {r && <button className="k-btn" type="button" disabled={ocupada} onClick={() => void muda(p.passo, null)}>Retirar recibo</button>}
                            </div>
                        </li>;
                    })}
                </ul>
            </>}
        </details>
    );
}
