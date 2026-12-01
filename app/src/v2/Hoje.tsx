import Presenca from './koema/Presenca';
import { conectividadeAgora } from './koema/estado';
import { nomeDaConversa } from './koema/pendencias';
import { agruparAvisos, chaveDaAtencao } from './koema/caixa';
import { useLoja } from './conversas';
// Hoje: o que espera o Fábio agora. Decisão em destaque com aprovar/recusar/comentar pelo kernel; pendências; frentes.
import { useEffect, useState } from 'react';
import { useVivo, posta, ha, hora, agoraMs, semMarca, cortadoNaOrigem, espera, plural, quem, erroLegivel, manda, semNomeTecnico, useRota, doisTempos } from './api';
import type { Decisao, Pendencia, ItemCaixa, ItemArquivado } from './api';
import { Vazio, Esqueleto, Fonte, Md, Seta, Detalhe, Dobra, useAbertos, confirma, avisa } from './kit';

const NOMES = { aprovar: ['Aprovar', 'aprovada'], recusar: ['Recusar', 'recusada'], comentar: ['Comentar', 'comentada'] } as const;
type Acao = keyof typeof NOMES;

async function decide(d: Decisao, acao: Acao, depois: () => void) {
    const [verbo, feito] = NOMES[acao];
    const r = await confirma({
        titulo: `${verbo} ${d.id}?`, rotulo: verbo, perigo: acao === 'recusar', comTexto: acao === 'comentar' ? 'Escreva o comentário' : undefined,
        linhas: [d.titulo, ...(acao === 'comentar' ? [] : [`O que foi proposto: ${semMarca(d.proposta) || 'sem texto'}`]), `Proposta por ${quem(d.origem)} · proposta ${ha(d.criada)}${d.prazo ? ` · prazo ${new Date(d.prazo).toLocaleString('pt-BR')}` : ''}${d.escopo ? ` · escopo: ${d.escopo}` : ''}`, acao === 'comentar' ? 'O comentário fica registrado na decisão; ela continua pendente.' : 'Fica registrada no painel de decisões. Não dá para desfazer por aqui.'],
    });
    if (!r) return;
    try {
        const resp = await posta('decisao', { id: d.id, acao, texto: acao === 'comentar' ? r : undefined, visto: { titulo: d.titulo, proposta: d.proposta } });
        const j = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(j.erro || `erro ${resp.status}`);
        avisa(`${d.id} ${feito}.`);
    } catch (e) { avisa(`${d.id} não foi ${feito}: ${erroLegivel(e)}`, true); }
    depois();
}

// Sem conexão, o que está na tela é dado velho: decidir fica travado até a conexão voltar.
const Acoes = ({ d, depois }: { d: Decisao; depois: () => void }) => { const travado = !!useVivo().semConexao; return (
    <div className="flex flex-wrap items-center gap-2">
        <button disabled={travado} className="k-btn k-btn-primary disabled:opacity-40" onClick={() => decide(d, 'aprovar', depois)}>Aprovar</button>
        <button disabled={travado} className="k-btn disabled:opacity-40" onClick={() => decide(d, 'recusar', depois)}>Recusar</button>
        <button disabled={travado} className="k-btn k-btn-ghost disabled:opacity-40" onClick={() => decide(d, 'comentar', depois)}>Comentar</button>
        {!!d.comentarios?.length && <span className="k-meta">{d.comentarios.length} comentário{d.comentarios.length > 1 ? 's' : ''}</span>}
        {travado && <span className="k-meta basis-full">Sem conexão: decidir volta quando a tela tiver dado atual.</span>}
    </div>
); };

/** De onde veio, até quando vale e o que cobre (espec REA, cartão de aprovação). Prazo e escopo só aparecem se o serviço de decisões os trouxer. */
const Procedencia = ({ d }: { d: Decisao }) => (
    <dl className="flex flex-wrap gap-x-5 gap-y-1 text-k-sm">
        <div className="flex gap-1.5"><dt className="text-koema-faint">Origem</dt><dd className="text-koema-text">{quem(d.origem)}</dd></div>
        <div className="flex gap-1.5"><dt className="text-koema-faint">Proposta</dt><dd className="text-koema-text">{ha(d.criada)}</dd></div>
        {d.prazo ? <div className="flex gap-1.5"><dt className="text-koema-faint">Prazo</dt><dd className={d.prazo < agoraMs() ? 'text-koema-warn font-semibold' : 'text-koema-text'}>{new Date(d.prazo).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}{d.prazo < agoraMs() ? ' · vencido' : ''}</dd></div> : null}
        {d.escopo ? <div className="flex gap-1.5 min-w-0"><dt className="text-koema-faint">Escopo</dt><dd className="text-koema-text break-words min-w-0">{d.escopo}</dd></div> : null}
    </dl>
);

const copia = (t: string) => navigator.clipboard.writeText(t).then(() => avisa('Comando copiado. Cole num terminal.'), () => avisa('Não deu para copiar; selecione o texto à mão.', true));

function grupos(lista: Pendencia[]) {
    const dia = 86400e3, agora = agoraMs(), resto = [...lista];
    const cortes: [string, (p: Pendencia) => boolean][] = [['Hoje', (p) => agora - (p.em || 0) < dia], ['Esta semana', (p) => agora - (p.em || 0) < 7 * dia], ['Mais antigas', () => true]];
    return cortes.map(([nome, cabe]) => { const itens = resto.filter(cabe); itens.forEach((p) => resto.splice(resto.indexOf(p), 1)); return { nome, itens }; }).filter((g) => g.itens.length);
}

/** O que as conversas com a Koema esperam (caixa do harness): cada linha abre a conversa no ponto; adiar tira da contagem por uma hora
 *  e o item volta sozinho. Aviso de regra criada não se adia: confere-se (depois que ela começa a valer) ou revoga-se em Configurações. */
function ItemDaConversa({ i, sessao, depois, tarefa }: { i: ItemCaixa; sessao: string; depois: () => void; tarefa?: boolean }) {
    const faz = (rota: string, corpo: unknown, feito: string) => manda(rota, corpo).then(() => { avisa(feito); depois(); }, (e) => avisa(`Não deu: ${erroLegivel(e)}.`, true));
    const v = useVivo();
    const aguarda = !!i.vale_de && i.vale_de > agoraMs();
    const t = semNomeTecnico(i.tipo === 'aprovacao' ? i.titulo.replace(/^aprovar /, 'A Koema pede aprovação para ') : i.tipo === 'pergunta' ? i.titulo.replace(/^responder: /, 'A Koema pergunta: ') : i.titulo).replace(/\/home\/[^/]+/g, '~').replace('(parar)', 'por você').replace('(erro)', 'porque a resposta falhou');
    return <div className="k-rowline px-4 py-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <Presenca estado={aguarda ? 'silencio' : 'esperando'} conectividade={conectividadeAgora(v)} />
        <span className="min-w-0 flex-1 basis-[200px]"><span className="block text-k-sm font-medium text-koema-text break-words">{t.charAt(0).toUpperCase() + t.slice(1)}</span>
            {/* o prazo vem primeiro e nunca é cortado; o título da conversa é o que encolhe */}
            {(i.prazo || aguarda) && <span className={`block text-k-xs ${i.prazo ? 'font-medium text-koema-warn' : 'text-koema-text'}`}>{i.prazo ? (i.tipo === 'pergunta' ? `Sem resposta, a Koema segue sem esse dado às ${hora(i.prazo)}` : `Sem resposta, fecha negado às ${hora(i.prazo)}`) : `Começa a valer às ${hora(i.vale_de!)}`}</span>}
            <span className="k-meta block break-words">{sessao || 'conversa sem título'} · {ha(i.desde)}</span></span>
        {/* núcleo 2 (item 3): se a conversa é acompanhada como tarefa, o cartão abre a TAREFA no ponto que espera decisão (de lá, um clique leva ao ponto na conversa) */}
        <a className="k-btn k-btn-sm" {...(tarefa && i.tipo !== 'regra_criada' ? { 'data-abre-tarefa': i.sessao } : {})} href={i.tipo === 'regra_criada' ? '#/config/regras' : tarefa ? `#/agentes/tarefas/${i.sessao}` : `#/conversa/${i.sessao}`} draggable={false}>{i.tipo === 'regra_criada' ? 'Ver a regra' : tarefa ? 'Abrir a tarefa' : 'Abrir'}</a>
        {i.tipo === 'regra_criada' ? <button className="k-btn k-btn-sm k-btn-ghost" disabled={aguarda} title={aguarda ? `Dá para marcar como conferida depois que ela começar a valer, às ${hora(i.vale_de!)}. Até lá o aviso fica aqui; revogar já funciona` : 'Tira o aviso desta lista; a regra continua valendo'} onClick={() => void faz('h/regras/conferir', { id: i.ref }, 'Regra conferida: o aviso saiu da lista.')}>Conferi</button>
            : <button className="k-btn k-btn-sm k-btn-ghost" title="Sai da contagem por uma hora e volta sozinho. O prazo da aprovação continua correndo" onClick={() => void faz('h/atencao/adiar', { sessao: i.sessao, item: i.id, ate: Date.now() + 3600e3 }, 'Adiado por uma hora.')}>Adiar 1 h</button>}
    </div>;
}

const linkDoArquivo = (i: { sessao: string; tipo?: string }) => i.tipo === 'tarefa' ? `#/agentes/tarefas/${i.sessao}` : `#/conversa/${i.sessao}`;

function MoverAtencao({ i, restaurar, depois, travado }: { i: Pick<ItemCaixa, 'id' | 'sessao'>; restaurar: boolean; depois: () => void; travado: boolean }) {
    const [ocupado, muda] = useState(false);
    const faz = async () => {
        muda(true);
        try {
            await manda(`h/atencao/${restaurar ? 'restaurar' : 'rearquivar'}`, { sessao: i.sessao, item: i.id });
            avisa(restaurar ? 'Voltou para revisão.' : 'Voltou para Arquivados.');
            depois();
        } catch (e) { avisa(`Não deu: ${erroLegivel(e)}.`, true); }
        finally { muda(false); }
    };
    return <button className="k-btn k-btn-sm k-btn-ghost" disabled={travado || ocupado} onClick={() => void faz()}>{restaurar ? 'Desfazer arquivo' : 'Arquivar novamente'}</button>;
}

function LinhaDeArquivo({ i, nome, restaurar, depois, travado }: { i: (ItemArquivado | ItemCaixa); nome: string; restaurar: boolean; depois: () => void; travado: boolean }) {
    const horario = 'arquivado_em' in i ? i.arquivado_em : i.desde;
    const tipo = i.tipo === 'revisao' && 'tipo_arquivo' in i ? i.tipo_arquivo : i.tipo;
    return <div {...(restaurar ? { 'data-item-arquivado': true } : { 'data-item-revisao': true })} className="k-rowline flex flex-wrap items-center gap-2 px-4 py-2.5">
        <span className="min-w-0 flex-1 basis-[180px]">
            <span className="block text-k-sm font-medium break-words">{i.titulo}</span>
            <span className="k-meta block break-words">{nome || 'Conversa sem título'}{horario ? ` · ${ha(horario)}` : ''}{restaurar ? '' : ' · para revisão, sem reabrir a ação'}</span>
        </span>
        <a className="k-btn k-btn-sm" href={linkDoArquivo({ sessao: i.sessao, tipo })}>Abrir</a>
        <MoverAtencao i={i} restaurar={restaurar} depois={depois} travado={travado} />
    </div>;
}

function AcaoPendencia({ restaurar, corpo, depois, travado }: { restaurar: boolean; corpo: Record<string, unknown>; depois: () => void; travado: boolean }) {
    const [ocupado, muda] = useState(false);
    const rotulo = restaurar ? 'Desfazer' : 'Concluir';
    const faz = async () => {
        muda(true);
        try {
            const r = await doisTempos(`hoje/pendencia/${restaurar ? 'reabrir' : 'concluir'}`, corpo, (resumo) => confirma({
                titulo: restaurar ? 'Reabrir esta pendência?' : 'Marcar esta pendência como feita?', linhas: [resumo], rotulo,
            }));
            if (r) { avisa(restaurar ? 'Pendência de volta ao quadro.' : 'Pendência movida para Arquivados.'); depois(); }
        } catch (e) { avisa(`Não deu: ${erroLegivel(e)}.`, true); }
        finally { muda(false); }
    };
    return <button className="k-btn k-btn-sm k-btn-ghost shrink-0" disabled={travado || ocupado} onClick={() => void faz()}>{rotulo}</button>;
}

export default function Hoje() {
    const v = useVivo(), { hoje, carregou, recarrega } = v;
    const { lista } = useLoja();
    const d = hoje || { decisoes: null, pendencias: null, frentes: null };
    const nome = (sessao: string) => nomeDaConversa(v.caixa?.sessoes.find((x) => x.sessao === sessao)?.titulo, lista.find((x) => x.id === sessao)?.titulo);
    // núcleo 2 (item 3): quais conversas são acompanhadas como tarefa (o cartão delas abre a tarefa)
    const tarefas = useRota<{ tarefas: { sessao: string }[] }>('h/tarefas', 15000), ehTarefa = new Set((tarefas.dado?.tarefas || []).map((t) => t.sessao));
    const { aberto, alterna } = useAbertos();
    const semDados = hoje == null;
    // #/hoje/frentes (lateral, "Ver as N frentes"; visão de uma frente, "Todas as frentes"): abre a lista de frentes e rola até ela
    const [pedeFrentes, setPedeFrentes] = useState(false);
    useEffect(() => {
        const f = () => { if (window.location.hash !== '#/hoje/frentes') return; setPedeFrentes(true); window.setTimeout(() => document.getElementById('frentes')?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }), 80); };
        f(); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f);
    }, [semDados]);
    const [prim, ...resto] = d.decisoes || [];
    const comPrazo = (v.caixa?.itens || []).filter((i) => i.prazo).sort((a, b) => a.prazo! - b.prazo!), semPrazo = (v.caixa?.itens || []).filter((i) => !i.prazo);
    const e = espera(v), pend = d.pendencias;
    const arquivados = v.caixa?.arquivados || [], arqQuadro = hoje?.pendencias_arquivadas || [];
    const arqTotal = (v.caixa?.arquivados_total ?? arquivados.length) + arqQuadro.length;
    const travado = !!v.semConexao || hoje?.escrita === false;
    const linha = (i: ItemCaixa) => i.tipo === 'revisao'
        ? <LinhaDeArquivo key={chaveDaAtencao(i)} i={i} nome={nome(i.sessao)} restaurar={false} depois={recarrega} travado={travado} />
        : <ItemDaConversa key={chaveDaAtencao(i)} i={i} sessao={nome(i.sessao)} depois={recarrega} tarefa={ehTarefa.has(i.sessao)} />;
    return (
        <div className="grid gap-4 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] items-start">
            <div className="min-w-0">
                {/* O que tem hora para fechar vem antes de tudo: pedido de aprovação aberto numa conversa fecha negado sozinho. */}
                {comPrazo.length > 0 && <section aria-label="Com prazo" className="k-card mb-4 border-koema-warn/40">
                    <p className="px-4 pt-3 k-label !text-koema-warn">Com prazo · vence primeiro</p>
                    {comPrazo.map(linha)}
                </section>}
                {/* Bloco dominante da tela: a decisão mais recente, com título, duas linhas e os botões. O texto inteiro fica dobrado. */}
                {prim && <article className="k-hero p-5 sm:p-7">
                            <div className="flex flex-wrap items-center gap-2.5">
                                <span className="k-label !text-koema-accent">{resto.length ? `Decisão mais recente · 1 de ${resto.length + 1}` : 'Decisão pendente'}</span><span className="k-id">{prim.id}</span>
                                <span className="k-meta ml-auto">proposta {ha(prim.criada)}</span>
                            </div>
                            <h3 className="mt-4 !text-k-xl text-koema-text max-w-[30ch]">{prim.titulo}</h3>
                            <p className="mt-2.5 text-k-md text-koema-muted k-clamp2 break-words max-w-[68ch]">{semMarca(prim.proposta) || 'Sem texto de proposta.'}</p>
                            <div className="mt-6"><Acoes d={prim} depois={recarrega} /></div>
                            <Detalhe className="mt-4" rotulo="Ver a proposta inteira e o contexto">
                                <Procedencia d={prim} />
                                <Md className="text-k-sm !text-koema-muted">{prim.proposta || '—'}</Md>
                                {prim.contexto && <div className="k-term !font-sans !text-k-sm p-3"><p className="k-label !text-koema-muted mb-1">Contexto</p><Md className="!text-koema-muted">{prim.contexto}</Md></div>}
                                {prim.comentarios?.map((c, i) => <div key={i} className="k-term !font-sans !text-k-sm p-3"><p className="k-label !text-koema-muted mb-1">Comentário · {ha(c.em)} · {c.origem || '—'}</p><Md>{c.texto}</Md></div>)}
                            </Detalhe>
                            {d.escrita === false && <p className="k-meta mt-2">Instância de verificação: aqui os botões não gravam; o servidor recusa.</p>}
                        </article>}
                {v.caixa && (semPrazo.length > 0 || v.caixa.adiados > 0) && <section aria-label="Nas conversas com a Koema" className="k-card mb-4"><p className="px-4 pt-3 k-label">Nas conversas com a Koema</p>
                    {agruparAvisos(semPrazo).map((g) => g.itens.length === 1 ? linha(g.itens[0]) : <details key={g.chave} data-grupo-aviso className="k-rowline group/aviso">
                        <summary className="list-none flex items-center gap-2.5 px-4 py-2.5 text-koema-text hover:bg-koema-line/[0.04]">
                            <span className="shrink-0 group-open/aviso:rotate-90"><Seta aberta={false} /></span>
                            <span className="min-w-0 flex-1 break-words text-k-sm font-medium">{g.itens[0].titulo}</span>
                            <span className="k-meta font-semibold shrink-0" aria-label={`${g.itens.length} avisos`}>{g.itens.length}</span>
                        </summary>
                        <div className="pl-2">{g.itens.map(linha)}</div>
                    </details>)}
                    {v.caixa.adiados > 0 && <p className="k-rowline k-meta px-4 py-2.5">{plural(v.caixa.adiados, 'item adiado volta', 'itens adiados voltam')} sozinho{v.caixa.adiados > 1 ? 's' : ''} na hora marcada.</p>}
                </section>}
                {resto.length > 0 && <section aria-label="Outras decisões" className="k-card mb-4"><p className="px-4 pt-3 k-label">Outras decisões</p>
                    {resto.map((x) => (
                        <div key={x.id} className="k-rowline">
                            <button className="w-full text-left flex gap-3 items-start px-4 py-3 hover:bg-koema-line/[0.04]" aria-expanded={aberto(x.id)} onClick={() => alterna(x.id)}>
                                <span className="k-id mt-0.5">{x.id}</span>
                                <span className="min-w-0 flex-1">
                                    <span className="block font-semibold text-koema-text">{x.titulo}</span>
                                    <span className="k-meta">proposta {ha(x.criada)}</span>
                                </span>
                                <Seta aberta={aberto(x.id)} />
                            </button>
                            {aberto(x.id) && <div className="px-4 pb-4 space-y-3">
                                <Md className="text-k-sm !text-koema-muted">{[x.proposta, x.contexto].filter(Boolean).join('\n\n')}</Md>
                                {x.comentarios?.map((c, i) => <div key={i} className="k-term !font-sans !text-k-sm p-3"><p className="k-label !text-koema-muted mb-1">Comentário · {ha(c.em)} · {c.origem || '—'}</p><Md>{c.texto}</Md></div>)}
                                <Procedencia d={x} /><Acoes d={x} depois={recarrega} />
                            </div>}
                        </div>))}
                </section>}
                {e.sessoes > 0 && <a href="#/agentes" className="k-card min-h-[52px] flex items-center gap-3 px-4 py-2.5 hover:bg-koema-line/[0.04]">
                    <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2"><span className="font-semibold text-koema-text">Sessões esperando você</span><span className="text-k-sm font-semibold text-koema-warn">{e.sessoes}</span></span>
                        <span className="block k-meta truncate">pararam num aviso e só continuam com uma tecla sua · abrir Agentes</span></span>
                    <span aria-hidden className="text-koema-faint">→</span>
                </a>}
                {!!pend?.length && <section aria-label="Pendências com você" className="k-card mb-4"><p className="px-4 pt-3 k-label">Pendências com você</p>
                    {grupos(pend || []).map((g) => (
                        <div key={g.nome} className="k-rowline">
                            <p className="k-label px-4 pt-3 pb-1">{g.nome} <span className="font-medium normal-case">· {g.itens.length}</span></p>
                            {g.itens.map((p) => {
                                const k = 'p:' + p.em + p.texto.slice(0, 12), ab = !aberto(k);
                                return <div key={k} className="flex flex-wrap items-center gap-2 px-4">
                                <button className="min-w-0 flex-1 basis-[180px] text-left flex items-start gap-2.5 py-2.5 hover:bg-koema-line/[0.04]" aria-expanded={ab} onClick={() => alterna(k)}>
                                    <span className="shrink-0 mt-[3px]"><Seta aberta={ab} /></span>{/* onda 18e (P3-18): seta alinhada à primeira linha do título */}
                                    <span className="min-w-0 flex-1 [&_p:first-child]:mt-0">
                                        {ab ? <Md className="text-k-sm">{p.texto.replace(/^\S+\s*·\s*/, '')}</Md> : <span className="text-k-sm text-koema-text k-clamp2 break-words">{semMarca(p.texto.replace(/^\S+\s*·\s*/, ''))}</span>}
                                        {ab && /`[^`]{4,}`/.test(p.texto) && <span role="button" tabIndex={0} className="k-btn k-btn-sm mt-2" onClick={(ev) => { ev.stopPropagation(); copia(/`([^`]{4,})`/.exec(p.texto)![1]); }} onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.stopPropagation(); copia(/`([^`]{4,})`/.exec(p.texto)![1]); } }}>Copiar o comando</span>}
                                        {ab && cortadoNaOrigem(p.texto) && <span className="k-meta block mt-1">Texto cortado na origem: o quadro guarda só 300 caracteres por pendência.</span>}
                                        {p.em ? <span className="k-meta block mt-0.5">{ha(p.em)}</span> : null}{/* onda 18e (P3-18): sem data, nada (antes um "—" solto) */}
                                    </span>
                                </button>
                                {hoje?.pendencias_escrita && p.em != null && !p.texto.includes('•••') && <AcaoPendencia restaurar={false} corpo={{ texto: p.texto, em: p.em }} depois={recarrega} travado={travado} />}
                                </div>;
                            })}
                        </div>))}
                </section>}
                {!carregou && !v.caixa && <Esqueleto />}
                {carregou && e.total === 0 && e.faltam.length === 0 && <p className="k-meta py-3">Nada espera você agora.</p>}
                {carregou && (semDados || e.faltam.length > 0 || v.semConexao) && <p role="status" className="k-meta py-2">
                    {v.semConexao ? 'Sem conexão: os itens exibidos podem estar desatualizados.' : `Sem dados de ${e.faltam.length ? e.faltam.join(', ') : 'decisões e quadro'}. Os itens disponíveis continuam acima.`}
                    {' '}<button className="underline" onClick={recarrega}>Tentar de novo</button>
                </p>}
            </div>
            {/* O resto do dia, resumido: uma linha por lista, com a contagem; abre ao clicar. */}
            <div className="space-y-2.5 min-w-0">
                <Dobra titulo="Frentes abertas" n={d.frentes?.length} resumo={d.frentes == null ? 'o quadro não pôde ser lido' : d.frentes[0] ? `mexida por último: ${d.frentes[0].assunto}` : 'nenhuma frente aberta'} id="frentes" aberta={aberto('s:fr') !== pedeFrentes} alterna={() => alterna('s:fr')}>
                    {d.frentes == null ? <p className="k-meta px-4 py-2">Frentes indisponíveis: o quadro não respondeu.</p> : d.frentes.length === 0 ? <Vazio titulo="Nenhuma frente aberta" /> : d.frentes.map((f) => {
                        const ab = false; // a linha abre a visão da frente (#/frente/<id>), que mostra o texto inteiro e o que está ligado a ela
                        return <a key={f.id} href={`#/frente/${encodeURIComponent(f.id)}`} draggable={false} className="k-rowline w-full text-left block px-4 py-3 hover:bg-koema-line/[0.04]">
                            <span className="flex gap-2 font-semibold text-koema-text"><span className={`min-w-0 flex-1 break-words ${ab ? '' : 'k-clamp2'}`}>{f.assunto}</span><Seta aberta={ab} /></span>
                            {f.proximo && <span className="mt-1 flex gap-2 text-k-sm text-koema-muted"><span className="text-koema-accent">→</span><span className={ab ? '' : 'k-clamp2'}>{f.proximo}</span></span>}
                            {ab && f.status && <span className="mt-1 block text-k-sm text-koema-faint break-words">{f.status}{cortadoNaOrigem(f.status) && <i className="block not-italic mt-1">Texto cortado na origem: o quadro guarda só 300 caracteres. O resto está na frente {f.id}, no kernel.</i>}</span>}
                            <span className="mt-2 flex items-center gap-2.5">
                                {ab && f.agente && <span className="k-meta min-w-0 truncate" title={f.agente}>{f.agente}</span>}
                                {f.etapas && <span title={`${f.etapas.feitas} de ${f.etapas.total} etapas`} className="h-1.5 w-24 rounded-full bg-koema-line/10 overflow-hidden"><span className="block h-full bg-koema-accent" style={{ width: `${(100 * f.etapas.feitas) / (f.etapas.total || 1)}%` }} /></span>}
                                {f.etapas && <span className="k-meta">{f.etapas.feitas}/{f.etapas.total} etapas</span>}
                                <span className="k-meta ml-auto">{ha(f.atualizado)}</span>
                            </span>
                        </a>;
                    })}
                </Dobra>
                {arqTotal > 0 && <Dobra titulo="Arquivados" n={arqTotal} aberta={aberto('s:arquivo')} alterna={() => alterna('s:arquivo')} resumo="Itens resolvidos, guardados aqui">
                    {arquivados.map((i) => <LinhaDeArquivo key={chaveDaAtencao(i)} i={i} nome={nome(i.sessao)} restaurar depois={recarrega} travado={travado} />)}
                    {arqQuadro.map((p) => <div key={p.id} data-item-arquivado className="k-rowline flex flex-wrap items-center gap-2 px-4 py-2.5">
                        <span className="min-w-0 flex-1 basis-[180px]">
                            <span className="block text-k-sm font-medium break-words">{p.texto}</span>
                            <span className="k-meta block">Pendência feita · {ha(p.arquivado_em)}</span>
                        </span>
                        {hoje?.pendencias_escrita && <AcaoPendencia restaurar corpo={{ id: p.id }} depois={recarrega} travado={travado} />}
                    </div>)}
                    {arqTotal > arquivados.length + arqQuadro.length && <p className="k-meta px-4 py-2">Mostrando os 100 arquivos mais recentes de conversas.</p>}
                </Dobra>}
                {hoje?.pendencias_arquivadas === null && <p className="k-meta px-1" role="status">O histórico de pendências do quadro não respondeu.</p>}
                <Fonte partes={[d.fontes?.decisoes, d.fontes?.quadro]} />
            </div>
        </div>
    );
}
