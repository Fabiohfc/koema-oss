// Atividade: veredito das últimas 24 h em uma frase, ações por hora, e as listas (falhas, eventos, decisões fechadas) dobradas.
import { useState } from 'react';
import Presenca from './koema/Presenca';
import { eventoDaKoema, maisRecentes } from './koema/frentes';
import { useRota, hora, diaMes, num, agoraMs, plural } from './api';
import type { Atividade as Dados, Evento } from './api';
import { Secao, Vazio, Esqueleto, Fonte, Chip, Ponto, Falado, Dobra, Detalhe, useAbertos } from './kit';

/** Teto "redondo" para a escala do gráfico (1, 2, 5 × 10^n). */
const teto = (v: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(1, v))); return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((x) => x >= v) || v; };

function Grafico({ hs }: { hs: { n: number; falhas: number }[] }) {
    const [sel, setSel] = useState(23);
    const max = teto(Math.max(1, ...hs.map((x) => x.n))), n24 = hs.reduce((s, x) => s + x.n, 0), f24 = hs.reduce((s, x) => s + x.falhas, 0), agora = agoraMs();
    return (
        <div className="px-4 pb-4 pt-2" role="img" aria-label={`${n24} ações nas últimas 24 horas, ${f24} falhas; a hora mais cheia teve ${Math.max(...hs.map((x) => x.n))}`}>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
                <div className="relative h-40 w-9 k-meta">{[[0, max], [50, max / 2], [100, 0]].map(([p, v]) => <span key={p} className="absolute right-0 -translate-y-1/2" style={{ top: `${p}%` }}>{num(v)}</span>)}</div>
                <div className="relative h-40">
                    {[0, 50, 100].map((p) => <span key={p} className="absolute inset-x-0 border-t border-koema-line/10" style={{ top: `${p}%` }} />)}
                    <div className="absolute inset-0 flex items-end gap-[3px]">
                        {hs.map((x, i) => <div key={i} role="button" tabIndex={0} aria-label={`De ${hora(agora - (24 - i) * 3600e3)} a ${hora(agora - (23 - i) * 3600e3)}: ${x.n} ações, ${x.falhas} falhas`} onFocus={() => setSel(i)} onMouseEnter={() => setSel(i)} onClick={() => setSel(i)}
                            className={`flex-1 h-full flex flex-col justify-end rounded-t-[3px] ${sel === i ? 'bg-koema-line/10' : ''}`}>
                            <div className={`w-full rounded-t-[3px] overflow-hidden flex flex-col justify-start ${x.n ? 'bg-koema-accent' : 'bg-koema-line/15'}`} style={{ height: x.n ? `${Math.max(2, (100 * x.n) / max)}%` : '2px' }}>
                                {x.falhas > 0 && <div className="w-full bg-koema-danger" style={{ height: `${(100 * x.falhas) / x.n}%`, minHeight: 2 }} />}
                            </div>
                        </div>)}
                    </div>
                </div>
                <span />
                <div className="flex gap-[3px] mt-1.5">{hs.map((_, i) => <span key={i} className="flex-1 text-center k-meta !text-[12px] overflow-visible whitespace-nowrap">{i === 23 ? 'agora' : (23 - i) % 4 === 0 ? `−${23 - i} h` : ''}</span>)}</div>
            </div>
            <p className="mt-2 text-k-sm text-koema-text" aria-live="polite"><b className="font-semibold">De {hora(agora - (24 - sel) * 3600e3)} a {hora(agora - (23 - sel) * 3600e3)}:</b> {num(hs[sel].n)} ações, {num(hs[sel].falhas)} falha{hs[sel].falhas === 1 ? '' : 's'}</p>
<Detalhe className="mt-1" rotulo="Como ler o gráfico">            <p className="k-meta">Cada barra soma 60 minutos; a última termina agora. Altura = ações; vermelho no topo = falhas. Aponte, toque ou use Tab para ler o valor de cada barra. A consulta automática de decisões (uma por minuto) fica fora da conta.</p></Detalhe>
        </div>
    );
}

// Nome de evento do kernel em frase. O código (ex.: cli:decisao:listar) fica dobrado em cada linha; evento sem frase aqui aparece como "Ação do kernel".
// eslint-disable-next-line react-refresh/only-export-components -- o Perfil (Configurações) usa as mesmas frases (rodada 10, M7)
export const FRASE: Record<string, string> = {
    'cli:decisao:listar': 'Consulta automática às decisões pendentes', 'cli:decisao:ver': 'Leitura de uma decisão', 'cli:decisao:propor': 'Nova decisão proposta',
    'cli:decisao:fechar': 'Decisão aprovada ou recusada', 'cli:decisao:comentar': 'Comentário em uma decisão', 'cli:decisao': 'Comando de decisão',
    'cli:hook:prompt': 'Um agente recebeu um pedido', 'cli:hook:stop': 'Um agente terminou uma resposta', 'cli:hook:session-start': 'Um agente abriu uma sessão',
    'hook:travas_sombra': 'Checagem das travas de segurança', 'cli:boot': 'Uma sessão carregou a identidade da Koema', 'mcp:koema_boot': 'Uma sessão carregou a identidade da Koema',
    'mcp:koema_quadro': 'Consulta ou atualização do quadro', 'mcp:koema_tarefa': 'Tarefa do quadro atualizada', 'mcp:koema_decisao': 'Consulta ou proposta de decisão',
    'mcp:koema_route': 'Escolha de habilidade para um pedido', 'cli:route': 'Escolha de habilidade para um pedido', 'mcp:koema_recall': 'Busca na memória',
    'mcp:koema_propose': 'Memória nova proposta', 'mcp:koema_close': 'Sessão encerrada e registrada', 'uso:quarentena': 'Registro de uso em quarentena',
};
const ORIGEM: Record<string, string> = { cli: 'linha de comando', mcp: 'ferramenta de agente', 'claude-code': 'Claude Code', codex: 'Codex', test: 'teste' };
type Bloco = { e: Evento; n: number };
/** eventos iguais em sequência (a consulta automática de decisões, uma por minuto) viram uma linha com a contagem */
const emBlocos = (l: Evento[]) => l.reduce<Bloco[]>((g, e) => { const u = g.at(-1); if (u && u.e.acao === e.acao && u.e.superficie === e.superficie && u.e.ok === e.ok) u.n++; else g.push({ e, n: 1 }); return g; }, []);

const LinhaEvento = ({ e, n, comDia }: Bloco & { comDia?: boolean }) => (
    <details className="k-rowline k-detalhe px-4">
        <summary className="!flex w-full gap-3 !min-h-[40px] !text-k-sm !font-normal">
            <span className="k-meta shrink-0">{diaMes(e.ts)} · {hora(e.ts)}</span>
            {eventoDaKoema(e) && <Presenca estado="silencio" />}
            <span className={`min-w-0 flex-1 break-words ${e.ok ? 'text-koema-text' : 'text-koema-danger font-medium'}`}>{e.ok ? '' : 'Falhou: '}{FRASE[e.acao] || 'Outra ação'}{n > 1 ? ` · ${n} vezes seguidas` : ''}</span>
            <Ponto tom={e.ok ? 'verde' : 'vermelho'} title={e.ok ? 'ok' : 'falhou'} />
        </summary>
        <p className="pb-2.5 pl-[68px] font-mono text-k-xs text-koema-muted break-words">{e.acao} · origem: {ORIGEM[e.superficie || ''] || e.superficie || 'não informada'}{e.ms != null ? ` · ${num(e.ms)} ms` : ''}{comDia ? ` · ${diaMes(e.ts)}` : ''}</p>
    </details>
);

export default function Atividade() {
    const { dado: d, erro } = useRota<Dados>('atividade', 15000);
    const [filtro, setFiltro] = useState('todas');
    const { aberto, alterna } = useAbertos();
    if (!d) return erro ? <div className="k-card"><Vazio erro titulo="Sem dados de atividade" sub="O serviço local que alimenta esta tela não respondeu." acao={<button className="k-btn" onClick={() => window.location.reload()}>Tentar de novo</button>} /></div> : <Esqueleto />;
    const t = d.totais || {}, hs = d.horas || [], n24 = hs.reduce((s, x) => s + x.n, 0), f24 = hs.reduce((s, x) => s + x.falhas, 0);
    const eventos = maisRecentes(d.eventos || [], x => x.ts);
    const antigo = eventos.at(-1)?.ts; // a lista traz os 250 mais recentes: o período é o que eles cobrem, não um número fixo de horas
    const fechadas = (t.aprovada || 0) + (t.recusada || 0);
    const fech24 = (d.historico || []).filter((x) => x.resolvida && agoraMs() - x.resolvida < 86400e3).length;
    const falhas = maisRecentes(d.falhas24 || [], x => x.ts), hist = maisRecentes(d.historico || [], x => x.resolvida).filter((x) => filtro === 'todas' || x.status === filtro);
    const verFalhas = () => { if (!aberto('fal')) alterna('fal'); window.setTimeout(() => document.getElementById('falhas')?.scrollIntoView({ block: 'start' }), 60); };
    return (
        <div className="space-y-4">
            <Secao titulo="Acontecimentos recentes" direita="mais novos primeiro">
                <div className="k-card">
                    {d.eventos == null ? <Vazio erro titulo="Sem dados de eventos" sub="O registro de acontecimentos não respondeu." /> : !eventos.length ? <Vazio titulo="Nenhum evento registrado" /> : <div className="max-h-[420px] overflow-y-auto">{emBlocos(eventos).map((b, i) => <LinhaEvento key={i} {...b} comDia />)}</div>}
                    {antigo != null && <p className="k-meta px-4 py-2">Últimos {num(eventos.length)} eventos, desde {diaMes(antigo)} às {hora(antigo)}. A janela pode diferir das 24 h abaixo.</p>}
                </div>
            </Secao>
            <Falado>{d.horas ? `${num(f24)} falha${f24 === 1 ? '' : 's'} nas últimas 24 horas. ${num(t.pendente || 0)} decis${t.pendente === 1 ? 'ão pendente' : 'ões pendentes'}.` : ''}</Falado>
            {/* Bloco dominante: o veredito das últimas 24 h em uma frase, com a ação. Todos os números desta tela que dizem "24 h" usam a mesma janela. */}
            <article className="k-hero p-5 sm:p-7">
                <span className="k-label">Últimas 24 horas</span>
                <h3 className="mt-3 !text-k-xl text-koema-text">{d.horas == null ? 'Sem registro do que a Koema fez.' : n24 === 0 ? 'Nenhuma ação registrada.' : `A Koema fez ${num(n24)} ações; ${f24 ? plural(f24, 'falhou', 'falharam') : 'nenhuma falhou'}.`}</h3>
                {d.horas && n24 > 0 && <p className="mt-2 text-k-md text-koema-muted">{plural(fech24, 'decisão fechada', 'decisões fechadas')} nesse período{fech24 >= (d.historico?.length || 0) && fech24 > 0 ? ' (ou mais: a lista traz só as últimas)' : ''}.{f24 ? ` Falhas: ${num((100 * f24) / n24, 1)}% das ações, a última às ${falhas[0] ? hora(falhas[0].ts) : '—'}.` : ''}{d.sondagens24 ? ` Fora da conta: ${num(d.sondagens24)} consultas automáticas.` : ''}</p>}
                {f24 > 0 && <div className="mt-5"><button className="k-btn" onClick={verFalhas}>Ver as {num(f24)} falhas</button></div>}
                <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-1 text-k-sm">
                    <div className="flex gap-1.5"><dt className="text-koema-faint">Decisões aguardando você</dt><dd className={`font-semibold ${t.pendente ? 'text-koema-warn' : 'text-koema-text'}`}>{d.totais ? num(t.pendente || 0) : '—'}</dd></div>
                    <div className="flex gap-1.5"><dt className="text-koema-faint">Aprovadas desde o início</dt><dd className="font-semibold text-koema-text">{d.totais ? num(t.aprovada || 0) : '—'}</dd></div>
                    <div className="flex gap-1.5"><dt className="text-koema-faint">Recusadas</dt><dd className="font-semibold text-koema-text">{d.totais ? num(t.recusada || 0) : '—'}</dd></div>
                </dl>
            </article>
            <Secao titulo="Ações por hora" direita="últimas 24 h">
                <div className="k-card">{d.horas == null ? <Vazio erro titulo="Sem dados de eventos" sub="O registro de ações não pôde ser lido." /> : n24 === 0 ? <Vazio titulo="Nenhuma ação nas últimas 24 h" /> : <Grafico hs={hs} />}</div>
            </Secao>
            <div className="space-y-2.5">
                {d.eventos != null && <Dobra id="falhas" titulo="Falhas em 24 h" n={num(falhas.length)} resumo={falhas[0] ? `última às ${hora(falhas[0].ts)}: ${FRASE[falhas[0].acao] || 'outra ação'}` : 'nenhuma falha nas últimas 24 h'} aberta={aberto('fal')} alterna={() => alterna('fal')}>
                    {falhas.length === 0 ? <Vazio titulo="Nenhuma falha nas últimas 24 h" /> : emBlocos(falhas).map((b, i) => <LinhaEvento key={i} {...b} comDia />)}
                </Dobra>}
                <Dobra titulo="Decisões fechadas" n={d.historico ? `${(d.historico || []).length} mais recentes, de ${num(fechadas)}` : undefined} resumo={d.historico?.[0] ? `última: ${d.historico[0].id} ${d.historico[0].status}, ${d.historico[0].titulo}` : 'sem dados de decisões'} aberta={aberto('his')} alterna={() => alterna('his')}>
                    <div className="flex gap-1 px-4 py-2">{[['todas', 'Todas'], ['aprovada', 'Aprovadas'], ['recusada', 'Recusadas']].map(([k, r]) =>
                        <button key={k} aria-pressed={filtro === k} onClick={() => setFiltro(k)} className={`px-2.5 py-1 rounded-full text-k-xs font-medium ${filtro === k ? 'bg-koema-accent/15 text-koema-accent' : 'text-koema-muted hover:bg-koema-line/[0.06]'}`}>{r}</button>)}</div>
                    <div className="max-h-[420px] overflow-y-auto">
                        {d.historico == null ? <Vazio erro titulo="Sem dados de decisões" /> : hist.length === 0 ? <Vazio titulo="Nada neste filtro" /> : hist.map((x) => (
                            <div key={x.id} className="k-rowline grid grid-cols-[auto_minmax(0,1fr)_auto_auto] gap-3 items-center px-4 py-2.5">
                                <span className="k-id">{x.id}</span><span className="truncate text-k-sm text-koema-text" title={x.titulo}>{x.titulo}</span>
                                <Chip tom={x.status === 'aprovada' ? 'verde' : 'neutro'}>{x.status}</Chip><span className="k-meta">{diaMes(x.resolvida)}</span>
                            </div>))}
                    </div>
                </Dobra>
            </div>
            <Fonte partes={[d.fontes?.eventos, d.fontes?.decisoes]} />
        </div>
    );
}
