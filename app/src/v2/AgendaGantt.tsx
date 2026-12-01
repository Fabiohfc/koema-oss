import { useId, useMemo, useState } from 'react';
import type { Tarefa } from './Tarefas';

const MS_DIA = 86_400_000;
const DIAS = 31;
const COL = 24;
const LIN = 68;
const datecode = (n: number) => new Date(n * MS_DIA).toISOString().slice(0, 10);
function dia(iso: string | null | undefined): number | null {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const n = Date.parse(iso + 'T00:00:00Z') / MS_DIA;
    return Number.isInteger(n) && datecode(n) === iso ? n : null;
}
const MIN = dia('1900-01-01')!;
const MAX = dia('9999-12-31')!;
const rotulo = (n: number) => datecode(n).split('-').reverse().join('/');
function tarefaDatada(t: Tarefa) {
    const a = dia(t.agenda?.inicio), b = dia(t.agenda?.fim);
    return a === null || b === null || a < MIN || b > MAX || a > b ? [] : [{ t, a, b }];
}

function Grade({ tarefas }: { tarefas: Tarefa[] }) {
    const eixo = useMemo(() => tarefas.flatMap(tarefaDatada), [tarefas]);
    const faixa = eixo.reduce<{ min: number; max: number } | null>((f, { a, b }) =>
        f ? { min: Math.min(f.min, a), max: Math.max(f.max, b) } : { min: a, max: b }, null);
    const [escolhida, janela] = useState<number | null>(null);
    const [digitada, digitar] = useState<string | null>(null);
    const marker = 'ag-seta-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
    const startId = useId();
    if (!faixa) return <p className="k-meta">Nenhuma tarefa datada para mostrar.</p>;
    const inicio = escolhida ?? faixa.min;
    const fim = Math.min(MAX, inicio + DIAS - 1);
    const dias = fim - inicio + 1;
    const rows = eixo.filter(({ a, b }) => a <= fim && b >= inicio).map(({ t, a, b }, i) => ({
        t, a, b, i, x: (Math.max(a, inicio) - inicio) * COL, w: (Math.min(b, fim) - Math.max(a, inicio) + 1) * COL,
    }));
    const pos = new Map(rows.map(r => [r.t.sessao, r]));
    const datadas = new Set(eixo.map(r => r.t.sessao));
    const relacoes = rows.flatMap(para => (para.t.agenda?.depende_de || []).map(d => ({
        para, d, de: d.indisponivel ? undefined : pos.get(d.sessao),
    })));
    function vai(n: number) {
        janela(Math.min(MAX, Math.max(MIN, n))); digitar(null);
    }

    return <div data-agenda-gantt className="ag-gantt">
        <div className="ag-gantt-controle">
            <button className="k-btn" type="button" disabled={inicio <= faixa.min}
                onClick={() => vai(Math.max(faixa.min, inicio - DIAS))}>Janela anterior</button>
            <button className="k-btn" type="button" disabled={fim >= faixa.max}
                onClick={() => vai(inicio + DIAS)}>Próxima janela</button>
            <form onSubmit={e => {
                e.preventDefault();
                const n = dia(digitada ?? datecode(inicio));
                if (n !== null && n >= MIN && n <= MAX) vai(n);
            }}>
                <label htmlFor={startId}>Início da janela</label>
                <input id={startId} type="date" required min="1900-01-01" max="9999-12-31"
                    value={digitada ?? datecode(inicio)} onChange={e => digitar(e.target.value)} />
                <button className="k-btn" type="submit">Ir para a data</button>
            </form>
        </div>
        <p className="k-meta" role="status">{rotulo(inicio)} a {rotulo(fim)}</p>
        {!rows.length ? <p className="k-meta">Nenhuma tarefa datada nesta janela.</p> : <>
            <div className="ag-gantt-scroll" data-gantt-scroll tabIndex={0} role="region" aria-label="Barras de tarefas por data">
                <div className="ag-gantt-grade" style={{ width: 230 + dias * COL }}>
                    <div className="ag-gantt-eixo" aria-hidden="true">
                        {Array.from({ length: dias }, (_, i) => <span key={i} style={{ width: COL }}
                            title={rotulo(inicio + i)}>{datecode(inicio + i).slice(8)}</span>)}
                    </div>
                    <ol className="ag-gantt-linhas">
                        {rows.map(r => <li key={r.t.sessao} style={{ height: LIN }}>
                            <div className="ag-gantt-titulo">
                                <strong title={r.t.objetivo}>{r.t.objetivo}</strong>
                                <span>{rotulo(r.a)}{r.b !== r.a ? ' a ' + rotulo(r.b) : ''}</span>
                                {r.a < inicio && <span>Começou antes desta janela</span>}
                                {r.b > fim && <span>Continua depois desta janela</span>}
                            </div>
                            <div className="ag-gantt-pista" style={{ backgroundSize: COL + 'px 100%' }} aria-hidden="true">
                                <span data-gantt-barra={r.t.sessao} className="ag-gantt-barra"
                                    data-cortada-inicio={r.a < inicio || undefined} data-cortada-fim={r.b > fim || undefined}
                                    style={{ left: r.x, width: r.w }} />
                            </div>
                        </li>)}
                        <li className="ag-gantt-vetores">
                            <svg width={dias * COL} height={rows.length * LIN} focusable="false" role="img"
                                aria-label="Setas mostram a direção das dependências entre barras">
                                <defs><marker id={marker} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
                                    <path d="M 0,0 L 10,5 L 0,10 Z" />
                                </marker></defs>
                                {relacoes.map(({ de, para, d }) => {
                                    if (!de || de === para) return null;
                                    const x0 = de.x + de.w - 2, y0 = de.i * LIN + LIN / 2;
                                    const x1 = para.x + 3, y1 = para.i * LIN + LIN / 2;
                                    const y = y1 - Math.sign(y1 - y0) * (LIN / 2 - 6);
                                    const forma = `M ${x0} ${y0} V ${y} H ${x1} V ${y1}`;
                                    return <g key={para.t.sessao + ':' + d.sessao}>
                                        <path className="ag-gantt-contorno" d={forma} />
                                        <path data-gantt-de={de.t.sessao} data-gantt-para={para.t.sessao} d={forma} markerEnd={`url(#${marker})`} />
                                    </g>;
                                })}
                            </svg>
                        </li>
                    </ol>
                </div>
            </div>
            {!!relacoes.length && <ul className="ag-gantt-vinculos" aria-label="Dependências das tarefas nesta janela">
                {relacoes.map(({ para, d, de }) => <li key={para.t.sessao + ':' + d.sessao}>
                    {para.t.objetivo} depende de {d.titulo || 'outra tarefa'}{de ? '.' :
                        d.indisponivel ? ' (indisponível).' : datadas.has(d.sessao) ? ' (fora da janela).' : ' (sem data).'}
                </li>)}
            </ul>}
        </>}
    </div>;
}

export default function AgendaGantt({ tarefas }: { tarefas: Tarefa[] }) {
    const [aberto, abrir] = useState(false);
    return <details className="ag-gantt-dobra" onToggle={e => abrir(e.currentTarget.open)}>
        <summary>Linha do tempo</summary>
        {aberto && <Grade tarefas={tarefas} />}
    </details>;
}
