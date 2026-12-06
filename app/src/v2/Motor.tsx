// Motor local: o modelo carregado em destaque; máquina numa linha; modelos e filas de teste resumidos, com o registro dobrado.
import { useAmbiente } from './Ambiente';
import { useState } from 'react';
import { useVivo, useRota, manda, erroLegivel, ha, hora, num, casa, milTokens, nomeModelo } from './api';
import type { Fila } from './api';
import { useModelos, ListaModelos, useQuemResponde } from './Modelo';
import AutomaticoTabela from './AutomaticoTabela';
import { Vazio, Esqueleto, Fonte, Chip, Detalhe, Dobra, useAbertos } from './kit';
import type { Tom } from './kit';

const Num = ({ rotulo, v, un, sem = 'sem dados' }: { rotulo: string; v: string | null; un?: string; sem?: string }) => (
    <div><p className="k-label">{rotulo}</p>
        {v == null ? <p className="mt-1 text-k-sm text-koema-faint">{sem}</p> : <p className="mt-1 text-k-xl font-semibold text-koema-text">{v}{un && <span className="text-k-xs font-medium text-koema-faint ml-1">{un}</span>}</p>}
    </div>
);
/** A ponte mede memória em GiB (base 1024); a tela mostra GB, que é como a pessoa lê. */
const gb = (gib: number | null) => (gib == null ? null : num(gib * 1.073741824));

/** Estado de uma fila em uma frase, pela última linha do registro. Processo aberto não é fila andando:
 *  se a última linha diz que aguarda, a fila espera (âmbar) e a frase diz o motivo. */
export const estadoFila = (f: Fila): [Tom, string, string] => {
    const u = f.linhas.at(-1) || '';
    if (!f.viva) return ['neutro', 'parada', 'Não há processo rodando esta fila.'];
    if (/aguardando maquina parada/i.test(u)) return ['ambar', 'esperando', `Espera o computador ficar livre para começar${[/gpu=(\d+)%/.test(u) && `a placa de vídeo está em ${/gpu=(\d+)%/.exec(u)![1]}%`, /fabio_ativo/.test(u) && 'você está usando o computador'].filter(Boolean).map((x, i) => (i ? ' e ' : ': ') + x).join('')}.`];
    if (/aguardando|espera/i.test(u)) return ['ambar', 'esperando', 'Espera outra fila ou um download terminar.'];
    return ['azul', 'em execução', 'Está rodando agora.'];
};

/** D1028 · gasto hoje e no mês pelo app (só o que cada fonte informou) e a última cota informada por assinatura. */
interface SomaP { respostas: number; tokens: number | null; entrada: number | null; custo_usd: number | null; sem_tokens: number; sem_custo: number }
interface PeriodoD { hoje: SomaP; mes: SomaP; fontes_mes: (SomaP & { nome: string; tipo: string })[]; cotas: { nome: string; em: string; janelas: { janela: string; usado_pct: number; renova_em: string | null }[] }[] }
const usd = (v: number | null) => (v == null ? 'a fonte não informa' : `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
function Gasto() {
    const r = useRota<PeriodoD>('h/uso/periodo');
    if (!r.dado) return r.carregando ? <p role="status" className="text-koema-muted">Somando hoje e o mês…</p> : <p className="text-koema-muted">Sem soma do período: o serviço local não respondeu.</p>;
    const { hoje, mes, fontes_mes, cotas } = r.dado;
    const linha = (rot: string, x: SomaP) => <p className="mt-1 text-koema-text" data-gasto={rot}><span className="font-medium">{rot}</span> · {num(x.respostas)} respostas · {num((x.tokens ?? 0) + (x.entrada ?? 0)) ?? '0'} tokens · <b className="font-semibold">{usd(x.custo_usd)}</b>{x.sem_custo ? <span className="k-meta"> · {x.sem_custo} resposta(s) de nuvem sem valor informado, fora da soma</span> : null}</p>;
    return <div data-gasto-periodo>
        <p className="k-label">Quanto gastei pelo app</p>
        {linha('Hoje', hoje)}{linha('No mês', mes)}
        {fontes_mes.length > 0 && <div className="mt-2">{fontes_mes.map((f) => <p key={f.nome} className="k-meta break-words">{f.nome} no mês: {num((f.tokens ?? 0) + (f.entrada ?? 0)) ?? '0'} tokens · {f.tipo === 'local' ? 'sem cobrança (este computador)' : usd(f.custo_usd)}</p>)}</div>}
        <p className="k-label mt-3">Cota restante das assinaturas</p>
        {!cotas.length ? <p className="mt-1 text-koema-muted">Nenhuma assinatura informou cota ainda: aparece depois da primeira resposta por ela.</p>
            : cotas.map((c) => <div key={c.nome} className="mt-1" data-cota={c.nome}><p className="text-koema-text"><span className="font-medium">{c.nome}</span> <span className="k-meta">(informado em {hm(c.em)})</span></p>
                {c.janelas.map((j) => <p key={j.janela} className="text-koema-text">janela de {j.janela}: <b className="font-semibold">resta {num(Math.max(0, 100 - j.usado_pct), 1)}%</b> <span className="k-meta">(usado {num(j.usado_pct, 1)}% · renova {hm(j.renova_em)})</span></p>)}</div>)}
    </div>;
}
/** Consumo em tokens por modelo. Dinheiro só o que a fonte informa (bloco Gasto); o modelo local não cobra. */
interface ConsumoD { local: { modelos: { id: string; tokens_gerados: number | null; tokens_lidos: number | null }[] } | null; nuvem: { dias: number; por_modelo: Record<string, { respostas: number; entrada: number; saida: number; cache_leitura?: number }>; por_dia: Record<string, number> } | null }
function Consumo() {
    const r = useRota<ConsumoD>('consumo?dias=7');
    if (!r.dado) return r.carregando ? <p role="status" className="px-4 py-3 text-k-sm text-koema-muted">Somando o consumo…</p> : <Vazio erro titulo="Sem dados de consumo" sub="O serviço local não respondeu." />;
    const { local, nuvem } = r.dado, dias = Object.entries(nuvem?.por_dia || {}).sort(([a], [b]) => a.localeCompare(b)), teto = Math.max(1, ...dias.map(([, n]) => n));
    return <div className="px-4 py-3 space-y-4 text-k-sm">
        <Gasto />
        <div><p className="k-label">Modelo local, desde que foi carregado</p>
            {!local?.modelos?.length ? <p className="mt-1 text-koema-muted">Sem medição: nenhum modelo carregado respondeu.</p> : local.modelos.map((m) => <p key={m.id} className="mt-1 text-koema-text break-words"><span className="font-medium">{nomeModelo(m.id)}</span> · escreveu {num(m.tokens_gerados) ?? '—'} tokens · leu {num(m.tokens_lidos) ?? '—'} tokens</p>)}</div>
        <div><p className="k-label">Agentes na nuvem, últimos {nuvem?.dias ?? 7} dias</p>
            {!nuvem || !Object.keys(nuvem.por_modelo).length ? <p className="mt-1 text-koema-muted">Nenhuma resposta registrada no período.</p> : <>
                {Object.entries(nuvem.por_modelo).sort((a, b) => b[1].saida - a[1].saida).map(([id, m]) => <p key={id} className="mt-1 text-koema-text break-words"><span className="font-medium">{id === '<synthetic>' ? 'respostas automáticas, sem modelo' : id}</span> · {num(m.respostas)} respostas · escreveu {num(m.saida)} tokens · leu {num(m.entrada + (m.cache_leitura || 0))} tokens</p>)}
                {dias.length > 1 && <div className="mt-3 flex items-end gap-1.5 h-20" role="img" aria-label={`Tokens por dia: ${dias.map(([d, n]) => `${d.slice(8)}/${d.slice(5, 7)} ${num(n)}`).join(', ')}`}>
                    {dias.map(([d, n]) => <div key={d} className="flex-1 min-w-0 flex flex-col items-center gap-1 h-full justify-end" title={`${d.slice(8)}/${d.slice(5, 7)}: ${num(n)} tokens`}><div className="w-full max-w-[36px] rounded-t bg-koema-accent/70" style={{ height: `${Math.max(3, (100 * n) / teto)}%` }} /><span className="k-meta">{d.slice(8)}/{d.slice(5, 7)}</span></div>)}</div>}
            </>}</div>
        <p className="k-meta">Dinheiro: só o valor que a própria fonte informa (o Claude informa em US$; o Codex informa tokens e cota, sem valor). Nada é estimado por tabela de preço. O modelo local não tem cobrança.</p>
    </div>;
}
/** Processador e memória ao longo do tempo: a série mora na memória do serviço local (zera se ele reiniciar); um ponto novo a cada 10 s com a dobra aberta. */
function Serie() {
    const r = useRota<{ pontos: { ts: number; carga: number; ram_usada_pct: number }[]; nucleos: number }>('serie', 10000);
    if (!r.dado) return r.carregando ? <p role="status" className="px-4 py-3 text-k-sm text-koema-muted">Lendo…</p> : <Vazio erro titulo="Sem dados da máquina" sub="O serviço local não respondeu." />;
    const { pontos: p, nucleos } = r.dado, u = p.at(-1);
    const linha = (v: (x: typeof p[number]) => number) => p.map((x, i) => `${i ? 'L' : 'M'}${(p.length > 1 ? (300 * i) / (p.length - 1) : 150).toFixed(1)},${(60 - 56 * Math.min(1, Math.max(0, v(x)))).toFixed(1)}`).join(' ');
    return <div className="px-4 py-3 text-k-sm">
        <p className="text-koema-text">{u ? <>Memória em uso <b className="font-semibold">{num(u.ram_usada_pct, 0)}%</b> · carga do processador <b className="font-semibold">{num(u.carga, 2)}</b> de {nucleos} núcleos</> : 'Ainda sem pontos.'}</p>
        {p.length > 1 ? <svg viewBox="0 0 300 62" preserveAspectRatio="none" className="mt-2 w-full h-24" role="img" aria-label={`Série de ${p.length} pontos de memória e carga`}>
            <path d={linha((x) => x.ram_usada_pct / 100)} fill="none" strokeWidth="1.5" vectorEffect="non-scaling-stroke" className="stroke-koema-accent" />
            <path d={linha((x) => x.carga / nucleos)} fill="none" strokeWidth="1.5" vectorEffect="non-scaling-stroke" className="stroke-koema-warn" /></svg>
            : <p className="mt-1 text-koema-muted">O gráfico aparece a partir do segundo ponto (10 segundos).</p>}
        <p className="k-meta mt-1"><span className="text-koema-accent">▬</span> memória em uso (0 a 100%) · <span className="text-koema-warn">▬</span> carga do processador (0 a {nucleos} núcleos){p.length > 1 ? ` · desde ${new Date(p[0].ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
    </div>;
}

/** "Verificar com uma inferência real": um pedido curto ao modelo já carregado, só por clique. O resultado fica na tela (respondeu ou não,
 *  quem respondeu, em quanto tempo). Com teste de modelos em fila o servidor recusa e a frase diz por quê. */
interface Verif { ok: boolean; modelo?: string; respondeu?: string | null; ms?: number; erro?: string }
function Verificar({ simulado }: { simulado: boolean }) {
    const [e, setE] = useState<{ indo?: boolean; r?: Verif; recusa?: string; em?: number }>({});
    const roda = async () => {
        setE({ indo: true });
        try { const d = await manda<{ resultado: Verif }>('o2/motor/verificar', {}); setE({ r: d.resultado, em: Date.now() }); }
        catch (x) { setE({ recusa: (x as Error).cause === 423 ? `Não verificado: ${(x as Error).message}. Tente quando a fila terminar.` : `Não verificado: ${erroLegivel(x)}.`, em: Date.now() }); }
    };
    const r = e.r;
    return <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2" data-verificar>
        {/* avaliação da prévia (D): com motor simulado não há inferência real a verificar; o botão fica, desligado, com o motivo */}
        <button className="k-btn" disabled={e.indo || simulado} title={simulado ? 'Motor simulado nesta instância: não há inferência real para verificar' : undefined} onClick={roda}>{e.indo ? 'Verificando…' : 'Verificar com uma inferência real'}</button>
        <p role="status" className={`min-w-0 flex-1 basis-[240px] text-k-sm ${r?.ok ? 'text-koema-ok' : r || e.recusa ? 'text-koema-warn' : 'text-koema-muted'}`}>
            {e.indo ? 'Um pedido curto está no modelo carregado…'
                : r?.ok ? `Respondeu em ${num((r.ms ?? 0) / 1000, 1)} s. Modelo que respondeu: ${r.respondeu || r.modelo}. Conferido às ${hora(e.em!)}.`
                    : r ? `Não respondeu: ${r.erro || 'sem detalhe'}${r.modelo ? ` (modelo ${r.modelo}, ${num((r.ms ?? 0) / 1000, 1)} s)` : ''}. Conferido às ${hora(e.em!)}.`
                        : e.recusa || (simulado ? 'Desligado: esta instância usa um motor SIMULADO (respostas de roteiro). Verificar só faz sentido com o motor real.' : 'Manda um pedido curto ao modelo carregado e mostra se ele respondeu. Usa a placa de vídeo por alguns segundos.')}</p>
    </div>;
}

// D692 · Medição real de tok/s: lê /api/k/modelos/medicoes-reais e mostra ao lado dos modelos instalados.
interface MedicaoR { modelo: string; valor: number; fonte: string; data: string; tipo: string; tarefa?: string }
function MedicaoRealTokS() {
    const [aberta, setAberta] = useState(false);
    const r = useRota<{ medicoes: MedicaoR[] }>('modelos/medicoes-reais');
    if (!r.dado) return null;
    const lista = r.dado.medicoes;
    if (!lista.length) return <Dobra titulo="Velocidade em uso real" resumo="sem medição registrada" aberta={aberta} alterna={() => setAberta((a) => !a)}><Vazio titulo="Sem medição real" sub="Ainda nenhum modelo teve velocidade medida em uso real." /></Dobra>;
    return <Dobra titulo="Velocidade em uso real" n={lista.length} resumo={`${lista.length} modelo${lista.length === 1 ? '' : 's'} com medição`} aberta={aberta} alterna={() => setAberta((a) => !a)}>
        <ul className="px-4 py-3 space-y-1 text-k-sm">{lista.map((m) => <li key={m.modelo} className="k-rowline py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0 flex-1 font-medium text-koema-text truncate">{nomeModelo(m.modelo)}</span>
            <span className="text-koema-accent font-semibold">{num(m.valor, 1)} tok/s</span>
            <span className="k-meta">{m.fonte}{m.tarefa ? ` · ${m.tarefa}` : ''} · {m.data}</span>
        </li>)}</ul>
    </Dobra>;
}

export default function Motor() {
    const { motor: d, carregou, recarrega } = useVivo(), simulado = useAmbiente().motor === 'motor simulado';
    const { aberto, alterna } = useAbertos();
    const mods = useModelos(aberto('mod'));
    const quem = useQuemResponde(); // onda30e (item 2 da auditoria onda29d): sem o motor local, diz quem responde de verdade
    if (!d) return carregou ? <div className="k-card"><Vazio erro titulo="Sem dados do motor" sub="O serviço local que alimenta esta tela não respondeu." acao={<button className="k-btn" onClick={recarrega}>Tentar de novo</button>} /></div> : <Esqueleto />;
    const a = d.ativos?.[0], m = d.maquina, filas = d.filas.map((f) => ({ f, e: estadoFila(f) }));
    const conta = (r: string) => filas.filter((x) => x.e[1] === r).length;
    const quemFala = quem.assinatura ? `A Koema responde pela sua assinatura conectada (${quem.assinatura}).` : quem.fonte ? `A Koema responde pela fonte "${quem.fonte}".` : null;
    return (
        <div className="space-y-4">
            {d.ativos == null ? <div className="k-card"><Vazio erro={!quemFala} titulo={quemFala ? 'Motor local fora do ar; outra fonte responde' : 'Motor local fora do ar'} sub={`O programa que carrega os modelos neste computador não respondeu.${quemFala ? ` ${quemFala}` : ' Ninguém mais está configurado para responder agora.'}`} /></div>
                : !a ? <div className="k-card"><Vazio erro={!quemFala} titulo="Nenhum modelo carregado neste computador" sub={quemFala ?? 'O motor está no ar, sem modelo na memória, e ninguém mais está configurado para responder agora.'} /></div>
                    : <article className="k-hero p-5 sm:p-7">
                        <div className="flex flex-wrap items-center gap-2.5"><span className="k-label !text-koema-accent">Carregado agora</span>{simulado && <Chip tom="ambar">motor simulado</Chip>}
                            <Chip tom={a.ocupado ? 'azul' : 'verde'} ponto>{a.ocupado ? 'respondendo a um pedido' : a.estado === 'ready' ? 'pronto, sem pedido em curso' : a.estado}</Chip></div>
                        <h3 className="mt-4 !text-k-xl text-koema-text break-words">{/^simulado-/.test(a.id) ? nomeModelo(a.id) : a.nome || a.id}</h3>
                        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
                            <Num rotulo="Escreve" v={num(a.tps_geracao, 1)} un="tokens por segundo" sem="ainda sem medição" />
                            <Num rotulo="Lê" v={num(a.tps_leitura)} un="tokens por segundo" sem="ainda sem medição" />
                            <Num rotulo="Cabe na conversa" v={a.contexto ? milTokens(a.contexto) : null} un="mil tokens" />
                            <Num rotulo="Fica na memória" v={a.ttl === 0 ? 'sempre' : a.ttl != null ? `${a.ttl} s parado` : null} />
                        </div>
                        <Verificar simulado={simulado} />
                    </article>}
            {/* a telemetria é DESTE computador, não do modelo simulado: o rótulo diz (avaliação da prévia, D) */}
            {simulado && <p data-telemetria-maquina className="k-meta px-1">Os números abaixo são deste computador; o modelo acima é simulado e não usa a placa de vídeo, então ela não aparece aqui.</p>}
            <dl className="k-card px-4 py-3 flex flex-wrap gap-x-8 gap-y-2 text-k-sm">
                {/* onda 18e (P2-13): no ensaio (motor simulado) a placa de vídeo some: um 100% de outro programa parecia ser do modelo */}
                {!simulado && <div className="flex gap-1.5"><dt className="text-koema-faint">Placa de vídeo em uso</dt><dd className="font-semibold text-koema-text">{m.gpu_pct == null ? 'sem dados' : `${num(m.gpu_pct)}%`}</dd></div>}
                <div className="flex gap-1.5"><dt className="text-koema-faint">Memória livre</dt><dd className="font-semibold text-koema-text">{gb(m.ram_livre_gib) ?? 'sem dados'}{m.ram_total_gib ? ` de ${gb(m.ram_total_gib)} GB` : ''}</dd></div>
                <div className="flex gap-1.5"><dt className="text-koema-faint">Carga do processador</dt><dd className="font-semibold text-koema-text" title="Média de 1 minuto do sistema (loadavg): quantos processos, em média, estavam rodando ou esperando o processador">{m.carga == null ? 'sem dados' : <>{num(m.carga, 1)} processos na fila{m.nucleos ? ` para ${m.nucleos} núcleos` : ''} <span className="k-meta font-normal">(média de 1 min, do sistema)</span></>}</dd></div>
            </dl>
            <div className="space-y-2.5">
                <Dobra titulo="Filas de teste de modelos" n={d.filas.length} tom={conta('esperando') ? 'ambar' : undefined} aberta={aberto('fil')} alterna={() => alterna('fil')}
                    resumo={d.filas.length ? [conta('em execução') && `${conta('em execução')} rodando`, conta('esperando') && `${conta('esperando')} esperando`, conta('parada') && `${conta('parada')} parada${conta('parada') > 1 ? 's' : ''}`].filter(Boolean).join(' · ') : 'nenhuma fila de teste'}>
                    {!filas.length ? <Vazio titulo="Sem fila de teste de modelos" /> : filas.map(({ f, e: [tom, rot, frase] }) => (
                        <div key={f.arquivo} className="k-rowline px-4 py-3">
                            <div className="flex flex-wrap items-center gap-2.5"><Chip tom={tom} ponto>{rot}</Chip><span className="min-w-0 flex-1 truncate font-semibold text-koema-text">{f.arquivo.split('/').at(-2)}</span><span className="k-meta">mexida {ha(f.atualizado)}</span></div>
                            <p className="mt-1.5 text-k-sm text-koema-muted">{frase}</p>
                            <Detalhe rotulo={`Ver registro (${f.linhas.length} linha${f.linhas.length === 1 ? '' : 's'})`}>
                                <p className="k-meta font-mono break-all">{casa(f.arquivo)}{f.pid ? ` · processo ${f.pid}` : ''}</p>
                                <pre className="k-term px-3 py-2 whitespace-pre-wrap break-words">{f.linhas.join('\n')}</pre>
                            </Detalhe>
                        </div>))}
                </Dobra>
                <Dobra titulo="Consumo" resumo="gasto hoje e no mês, cota das assinaturas e tokens por modelo" aberta={aberto('con')} alterna={() => alterna('con')}><Consumo /></Dobra>
                <Dobra titulo="Processador e memória" resumo="uso ao longo do tempo" aberta={aberto('ser')} alterna={() => alterna('ser')}><Serie /></Dobra>
                <Dobra titulo="Modelos instalados" n={d.modelos?.length} aberta={aberto('mod')} alterna={() => alterna('mod')}
                    resumo={d.modelos == null ? 'sem dados dos modelos' : mods.carregando ? `carregando ${mods.carregando}… ${mods.seg} s` : `${d.modelos.filter((x) => x.estado === 'loaded').length} em uso · ${d.modelos.filter((x) => x.estado !== 'loaded').length} guardado${d.modelos.filter((x) => x.estado !== 'loaded').length === 1 ? '' : 's'} · ${d.filas.some((f) => f.viva) ? 'troca travada enquanto a fila de teste roda' : 'escolha qual usar'}`}>
                    <ListaModelos m={mods} />
                </Dobra>
                <MedicaoRealTokS />
                <Dobra titulo="Automático: tabela por avaliação" resumo="bake-off automático, tempo até a 1ª resposta, tok/s e a tabela classe → modelo" aberta={aberto('aut')} alterna={() => alterna('aut')}><AutomaticoTabela /></Dobra>
            </div>
            <Fonte partes={[d.fontes?.llm, d.fontes?.maquina, d.fontes?.filas]} />
        </div>
    );
}
