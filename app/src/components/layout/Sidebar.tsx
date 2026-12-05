import { useEffect, useId, useState } from 'react';
import type { RefObject } from 'react';
import Presenca from '../../v2/koema/Presenca';
import { estadoAgora, conectividadeAgora } from '../../v2/koema/estado';
import { PanelLeft, SquarePen, Inbox, X, Settings, Folder, ChevronRight } from 'lucide-react';
import { AGORA, NAV_GROUP_ORDER, itensDoGrupo } from '../../nav';
import type { NavGroup } from '../../nav';
import { useVivo, espera, ha, nomeModelo, estadoModeloLocal } from '../../v2/api';
import { useQuemResponde } from '../../v2/Modelo';
import { Ponto, confirma } from '../../v2/kit';
import { useLoja, novaConversa, abreConversa, apagaConversa, doHarness, carregaSessoes } from '../../v2/conversas';
import { usePrefs } from '../../v2/prefs';
import { emConstrucao, escondidaNoTime, usePortatil } from '../../v2/sala/construcao';

const LS_ORDEM = 'koema.nav.ordem.v1';
const LS_RECOLHIDO = 'koema.nav.recolhido.v1';
const leOrdem = (): Record<string, string[]> => { try { return JSON.parse(localStorage.getItem(LS_ORDEM) || '{}'); } catch { return {}; } };
const gravaOrdem = (m: Record<string, string[]>) => localStorage.setItem(LS_ORDEM, JSON.stringify(m));
const leRecolhido = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(LS_RECOLHIDO) || '{}'); } catch { return {}; } };
const gravaRecolhido = (m: Record<string, boolean>) => localStorage.setItem(LS_RECOLHIDO, JSON.stringify(m));
/** Registra uso de um slug dentro do grupo: move para o topo da lista persistida. */
export const registraUso = (grupo: NavGroup, slug: string) => {
    const m = leOrdem();
    const lista = m[grupo] ? [...m[grupo]] : [];
    const i = lista.indexOf(slug);
    if (i > 0) { lista.splice(i, 1); lista.unshift(slug); m[grupo] = lista; gravaOrdem(m); }
    else if (i < 0) { lista.unshift(slug); m[grupo] = lista; gravaOrdem(m); }
};

/** Lateral (janela larga) e barra de abas (celular). Contador âmbar só quando algo espera a pessoa. */
const contas = (v: ReturnType<typeof useVivo>): Record<string, [number, boolean] | undefined> => {
    // O total do que espera a pessoa mora na caixa "Precisa de você"; o selo de Agentes é a parte que mora lá
    const e = espera(v), tmux = v.agentes?.tmux?.length;
    return { hoje: e.total ? [e.total, true] : undefined, agentes: e.sessoes ? [e.sessoes, true] : tmux ? [tmux, false] : undefined };
};
const Selo = ({ n, ambar }: { n: number; ambar?: boolean }) =>
    <span className={`min-w-[20px] h-5 px-1.5 rounded-full text-k-xs font-semibold flex items-center justify-center ${ambar ? 'bg-koema-warn text-white dark:text-black' : 'bg-koema-line/10 text-koema-muted'}`}>{n}</span>;
const Rotulo = ({ children }: { children: string }) => <p className="k-lateral-legenda">{children}</p>;
const FRENTES_NA_LATERAL = 4;

/** Lateral colada na borda, de cima a baixo: marca + lupa, nova conversa, caixa do que espera, grupos recolhíveis, frentes, conversas recentes e rodapé. */
const Sidebar = ({ ativo, rota, onTabChange, recolhe, gaveta, controleRef }: { ativo: string; rota: string; onTabChange: (slug: string) => void; recolhe: () => void; gaveta?: boolean; controleRef?: RefObject<HTMLButtonElement | null> }) => {
    const v = useVivo(), c = contas(v), a = v.motor?.ativos?.[0], e = espera(v), frentes = v.hoje?.frentes;
    // B1 (D619): versão do time (sem o kernel do dono) esconde área em construção da lateral; o computador do dono a mantém, com uma marca.
    const portatil = usePortatil();
    // onda30e (item 2 da auditoria onda29d): sem modelo local, o rodapé diz quem responde (assinatura ou fonte) em vez de ficar calado nisso.
    const quemR = useQuemResponde();
    const rotuloRodape = v.semConexao ? 'sem conexão: último dado' : a ? `${nomeModelo(a.id)} · ${estadoModeloLocal(a)}`
        // onda30e: não importa se o motor embutido respondeu vazio ([]) ou nem respondeu (null) — nos dois casos ninguém local está pronto;
        // o que muda a frase é se ALGUÉM (assinatura ou fonte) responde, não o detalhe técnico de como o motor embutido falhou.
        : v.motor ? (quemR.assinatura ? `sem modelo carregado · responde pela assinatura ${quemR.assinatura}` : quemR.fonte ? `sem modelo carregado · responde pela fonte "${quemR.fonte}"` : v.motor.ativos ? 'sem modelo carregado' : 'motor fora do ar')
            : v.carregou ? 'motor: sem dados' : '…';
    const { lista, id, chat, antigas, antigasDe, disco } = useLoja();
    const naoLidas = new Set(v.caixa?.sessoes.filter((s) => !s.lida && (s.sessao !== id || ativo !== 'conversa')).map((s) => s.sessao));
    const semDados = v.carregou && v.hoje == null && v.agentes == null;
    const mudadas = lista.filter((x) => naoLidas.has(x.id)).length;
    // D1012: conversa que mudou em segundo plano e ainda não está na lista não entrava na conta; relê a lista uma vez por conjunto novo de ids.
    const faltam = [...naoLidas].filter((s) => !lista.some((x) => x.id === s)).sort().join(',');
    useEffect(() => { if (faltam) void carregaSessoes(); }, [faltam]);
    // onda 18d (P0-1): Configurações › Geral › Ordenar conversas (a lista chega da loja já pelas mais recentes)
    const ordemConversas = usePrefs().ordenarConversas, listaVista = ordemConversas === 'alfabetica' ? [...lista].sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR', { sensitivity: 'base' })) : lista;
    const idTelas = useId();
    const [recolhido, setRecolhido] = useState<Record<string, boolean>>(leRecolhido);
    const [ordem, setOrdem] = useState<Record<string, string[]>>(leOrdem);
    useEffect(() => {
        const syncOrdem = () => setOrdem(leOrdem());
        const syncRecolhido = () => setRecolhido(leRecolhido());
        window.addEventListener('storage', syncOrdem);
        window.addEventListener('storage', syncRecolhido);
        return () => { window.removeEventListener('storage', syncOrdem); window.removeEventListener('storage', syncRecolhido); };
    }, []);
    const alternaGrupo = (g: NavGroup) => {
        const novo = { ...recolhido, [g]: !recolhido[g] };
        setRecolhido(novo); gravaRecolhido(novo);
    };
    const vaiPara = (grupo: NavGroup, slug: string) => {
        registraUso(grupo, slug); setOrdem(leOrdem()); onTabChange(slug);
    };
    const itensOrdenados = (grupo: NavGroup) => {
        const base = itensDoGrupo(grupo).filter((i) => !escondidaNoTime(i.slug, portatil)); // retomada 18/11: mesma régua do menu do time (em construção + só no dono)
        const salva = ordem[grupo] || [];
        const ordenados = salva.map((s) => base.find((i) => i.slug === s)).filter(Boolean) as typeof base;
        const resto = base.filter((i) => !salva.includes(i.slug));
        const lista = [...ordenados, ...resto];
        if (grupo !== 'Criação') return lista;
        const openDesign = lista.find(item => item.slug === 'opendesign');
        const restantes = lista.filter(item => item.slug !== 'opendesign');
        if (openDesign) restantes.splice(restantes.findIndex(item => item.slug === 'criar') + 1, 0, openDesign);
        return restantes;
    };
    const apaga = async (cid: string, titulo: string) => {
        if (!doHarness(cid)) { if (await confirma({ titulo: 'Apagar esta conversa?', linhas: [titulo, 'O arquivo dela é apagado deste computador. Não dá para desfazer.'], rotulo: 'Apagar', perigo: true })) void apagaConversa(cid, true); return; }
        const r = await confirma({ titulo: 'Tirar esta conversa da lista?', linhas: [titulo, 'Tirar da lista: ela some daqui e o registro continua guardado em disco neste computador.', 'Apagar de verdade: o registro é removido do disco. Antes de apagar você vê a lista do que some.'], rotulo: 'Tirar da lista', outra: 'Apagar de verdade…' });
        if (r) void apagaConversa(cid, r === 'outra');
    };
    return (
        <aside className={`k-lateral ${gaveta ? 'flex fixed inset-y-0 left-0 z-[90] max-w-[85vw] shadow-k2' : 'hidden md:flex'} w-[var(--k-sidebar)] shrink-0 flex-col min-h-0 bg-koema-side border-r border-koema-line/[0.09] text-k-md`}>
            <div className="k-drag h-[var(--k-topo)] shrink-0 flex items-center gap-2 pl-3 pr-2 overflow-hidden">
                <Presenca estado={estadoAgora(v)} conectividade={conectividadeAgora(v)} compacta />
                <button ref={controleRef} data-fechar-gaveta={gaveta || undefined} onClick={recolhe} className="k-icone ml-auto shrink-0" aria-label="Recolher a lateral" title="Recolher a lateral (Ctrl B)"><PanelLeft size={16} /></button>
            </div>
            <div className="px-2 space-y-px">
                {/* P2-11: linha Buscar pequena acima de Nova conversa (estilo ChatGPT). Lupa do topo removida. */}
                <button className="k-item !py-1.5 !min-h-[28px]" onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))} title="Buscar (Ctrl K)">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-koema-muted" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
                    <span className="flex-1 truncate text-k-sm">Buscar</span>
                    <kbd className="text-[10px] font-mono text-koema-faint border border-koema-line/15 rounded px-1 leading-4">Ctrl K</kbd>
                </button>
                <button className="k-item" onClick={() => { if (novaConversa()) onTabChange('conversa'); }} title="Nova conversa (Ctrl Shift O)">
                    <SquarePen size={16} strokeWidth={1.9} className="shrink-0 text-koema-muted" /><span className="flex-1 truncate">Nova conversa</span>
                </button>
                <section aria-label="Precisa de você">
                    <button className="k-item" aria-current={ativo === 'hoje' && rota !== '#/hoje/frentes' ? 'page' : undefined} onClick={() => vaiPara('Trabalho', 'hoje')} title={semDados ? 'Sem dados: o serviço local não respondeu' : `${e.faltam.includes('decisões') ? 'decisões: sem dados' : `${e.decisoes} ${e.decisoes === 1 ? 'decisão' : 'decisões'}`}, ${e.faltam.includes('agentes') ? 'agentes: sem dados' : `${e.sessoes} ${e.sessoes === 1 ? 'sessão esperando' : 'sessões esperando'}`}, ${e.faltam.includes('pendências do quadro') ? 'quadro: sem dados' : `${e.pendencias} ${e.pendencias === 1 ? 'pendência' : 'pendências'} do quadro`}, ${e.faltam.includes('conversas') ? 'conversas: sem dados' : `${e.conversa} nas conversas com a Koema`}`}>
                        <Inbox size={16} strokeWidth={1.9} className="shrink-0 text-koema-muted" /><span className="flex-1 truncate">Precisa de você</span>
                        {!v.carregou ? <span className="k-meta">…</span> : semDados ? <span className="text-k-xs text-koema-danger">sem dados</span>
                            : <span data-total aria-label={e.faltam.length ? `${e.total} esperando, sem dados de ${e.faltam.join(', ')}` : undefined} title={e.faltam.length ? `Sem dados de ${e.faltam.join(', ')}: a conta pode estar incompleta` : undefined} className={`min-w-[20px] h-5 px-1.5 rounded-full text-k-xs font-semibold flex items-center justify-center ${e.total || e.faltam.length ? 'bg-koema-warn text-white dark:text-black' : 'text-koema-faint'}`}>{e.total}</span>}
                        {/* onda 18e (P2-13): o número que se sabe fica no selo; ao lado, QUAL fonte falta (antes só "parcial", que não explicava nada) */}
                    </button>
                    {/* numa linha própria, para não cortar o nome "Precisa de você" na lateral */}
                    {v.carregou && !semDados && e.faltam.length > 0 && <p data-parcial className="pl-9 pr-2 -mt-0.5 mb-0.5 text-k-xs text-koema-warn truncate" title={`Não deu para ler ${e.faltam.join(' e ')}: o número conta só o que respondeu`}>{/* onda 18f (P1-4) */}faltou ler {e.faltam.length > 1 ? `${e.faltam.length} fontes` : e.faltam[0] === 'decisões' ? 'as decisões' : e.faltam[0]}</p>}
                </section>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
                <nav aria-label="Telas" className="mt-2 space-y-0.5">
                    {NAV_GROUP_ORDER.map((grupo, indice) => {
                        const itens = itensOrdenados(grupo);
                        if (!itens.length) return null;
                        const fechado = !!recolhido[grupo];
                        const painel = idTelas + '-secoes-' + indice;
                        const atual = rota !== '#/hoje/frentes' && itens.some(i => i.slug === ativo);
                        return <section key={grupo} aria-label={grupo} className="k-lateral-secao">
                            <button type="button" onClick={() => alternaGrupo(grupo)} className="k-lateral-cabeca"
                                aria-expanded={!fechado} aria-controls={painel} aria-describedby={fechado ? painel + '-total' : undefined}>
                                {atual && <span data-lateral-marker aria-hidden="true" />}
                                <span className="k-lateral-cabeca-nome">{grupo}</span>
                                {fechado && <span data-lateral-total className="k-lateral-cabeca-total" aria-hidden="true">{itens.length}</span>}
                                <ChevronRight size={12} className={`transition-transform duration-[var(--k-fast)] ease-[var(--k-ease)] ${fechado ? '' : 'rotate-90'}`} aria-hidden="true" />
                            </button>
                            {fechado && <span className="sr-only" id={painel + '-total'}>{itens.length} destinos</span>}
                            <div id={painel} hidden={fechado} className="space-y-px">{itens.map((item) => {
                                const on = ativo === item.slug && rota !== '#/hoje/frentes', n = c[item.slug], alt = AGORA.indexOf(item) + 1;
                                return <button key={item.slug} onClick={() => vaiPara(grupo, item.slug)} aria-current={on ? 'page' : undefined} title={alt > 0 ? `${item.label} (Alt ${alt})` : undefined} className="k-item">
                                    <item.Icon size={16} strokeWidth={1.9} className="shrink-0 text-koema-muted" />
                                    <span className="flex-1 truncate">{item.label}</span>
                                    {portatil === false && emConstrucao(item.slug) && <span data-em-construcao className="k-meta shrink-0" title="Em construção: ainda não passou no percurso do dono nesta versão">em construção</span>}
                                    {n ? <Selo n={n[0]} ambar={n[1]} /> : null}
                                </button>;
                            })}</div>
                        </section>;
                    })}
                </nav>
                {/* Frentes abertas do quadro (a mesma lista da tela Hoje): as mexidas por último; o resto abre na Hoje. */}
                {!!frentes?.length && <section aria-label="Frentes" className="mt-2 border-t border-koema-line/[0.07]">
                    <Rotulo>Frentes</Rotulo>
                    <div className="space-y-px">
                        {frentes.slice(0, FRENTES_NA_LATERAL).map((f) => <button key={f.id} className="k-item" aria-current={rota === `#/frente/${encodeURIComponent(f.id)}` ? 'page' : undefined} title={`${f.assunto} · mexida ${ha(f.atualizado)}`} onClick={() => onTabChange(`frente/${encodeURIComponent(f.id)}`)}>
                            <Folder size={15} strokeWidth={1.9} className="shrink-0 text-koema-muted" /><span className="flex-1 truncate">{f.assunto}</span></button>)}
                        {frentes.length > FRENTES_NA_LATERAL && <button className="k-item !text-koema-muted" aria-current={rota === '#/hoje/frentes' ? 'page' : undefined} onClick={() => onTabChange('hoje/frentes')}><span className="w-[15px] shrink-0" /><span className="flex-1 truncate">Ver as {frentes.length} frentes</span></button>}
                    </div>
                </section>}
                <section aria-label="Conversas" className="mt-2 border-t border-koema-line/[0.07]">
                <Rotulo>{ordemConversas === 'alfabetica' ? 'Conversas (A a Z)' : 'Recentes'}</Rotulo>
                {/* Onda uso diário (item 8): o total das conversas que mudaram sem você ver; cada uma zera ao ser aberta. */}
                {/* só as conversas da lista abaixo (sessão de automação e conversa tirada da lista não entram na conta: o número bate com os pontos) */}
                {/* onda 18h (P2-6): diz QUAIS mudaram (até 3, cada uma abre a conversa), não só quantas */}
                {mudadas > 0 && <details data-mudancas className="group/mudancas text-k-xs text-koema-accent">
                    <summary className="flex min-h-7 items-center gap-1.5 list-none px-2.5 hover:text-koema-text">
                        <span role="status">{mudadas === 1 ? '1 conversa mudou desde a última leitura' : `${mudadas} mudaram desde a última leitura`}</span>
                        <ChevronRight size={11} className="group-open/mudancas:rotate-90" aria-hidden />
                    </summary>
                    <div className="pl-3.5 pr-2.5 pb-1">
                        {lista.filter((x) => naoLidas.has(x.id)).slice(0, 3).map((x) => <button key={x.id} className="block w-full text-left truncate underline-offset-2 hover:underline" title={x.titulo} onClick={() => onTabChange(`conversa/${encodeURIComponent(x.id)}`)}>· {x.titulo}</button>)}
                        {mudadas > 3 && <span className="block text-koema-muted">e mais {mudadas - 3}, marcadas com ponto na lista</span>}
                    </div>
                </details>}
                <div className="space-y-px" data-lista-conversas={ordemConversas}>
                    {lista.length === 0 ? <p className="px-2.5 py-1 text-k-sm text-koema-faint">Nenhuma conversa guardada ainda.</p>
                        : listaVista.map((x) => {
                            const on = ativo === 'conversa' && x.id === id && chat.length > 0, nova = naoLidas.has(x.id);
                            return <div key={x.id} className="group/c relative">
                                <button className="k-item pr-8" aria-current={on ? 'true' : undefined} title={`${x.titulo} · ${ha(x.em)}`} onClick={() => onTabChange(`conversa/${encodeURIComponent(x.id)}`)}>
                                    <span className={`flex-1 truncate ${nova ? 'font-semibold' : ''}`}>{x.titulo}</span>
                                </button>
                                {nova && <span role="img" aria-label="resposta nova, ainda não lida" className="absolute right-3 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-koema-accent group-hover/c:hidden" />}
                                <button onClick={() => apaga(x.id, x.titulo)} aria-label={`${doHarness(x.id) ? 'Tirar da lista ou apagar' : 'Apagar'} a conversa: ${x.titulo.slice(0, 60)}`} title={doHarness(x.id) ? 'Tirar da lista ou apagar' : 'Apagar'}
                                    className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 rounded-k-sm items-center justify-center text-koema-faint hover:text-koema-text hover:bg-koema-line/10 hidden group-hover/c:flex group-focus-within/c:flex"><X size={14} /></button>
                            </div>;
                        })}
                    {disco === false && <p className="px-2.5 py-1 text-k-xs text-koema-faint">Sem resposta do serviço local: a lista pode estar incompleta.</p>}
                </div>
                {/* Conversas do app antigo: só leitura. */}
                {antigas.length > 0 && <details className="mt-2">
                    <summary className="k-item !text-koema-muted list-none" title={antigasDe ? `Arquivo de ${new Date(antigasDe).toLocaleDateString('pt-BR')}` : undefined}><span className="flex-1 truncate">Antigas</span><span className="text-k-xs text-koema-faint">{antigas.length}</span></summary>
                    <div className="space-y-px">{antigas.map((x) => <button key={x.id} className="k-item" title={`${x.titulo} · ${x.mensagens} mensagens · conversa do app antigo`} onClick={() => { void abreConversa(x.id, true).then((ok) => { if (ok) onTabChange('conversa'); }); }}><span className="flex-1 truncate">{x.titulo}</span></button>)}</div>
                </details>}
                </section>
            </div>
            {/* Rodapé: desktop mostra rótulo completo + engrenagem; mobile mostra só ponto de status + engrenagem (direção Rodada E item 3). */}
            <div className="shrink-0 flex items-center gap-1 px-2 py-1.5 border-t border-koema-line/[0.09]">
                <div className="min-w-0 flex-1 flex items-center gap-2.5 px-2 py-1">
                    <Ponto tom={v.semConexao ? 'neutro' : a ? (a.ocupado ? 'azul' : 'verde') : v.motor && (quemR.assinatura || quemR.fonte) ? 'verde' : v.motor ? 'ambar' : 'neutro'} />
                    <span className="min-w-0 flex-1 hidden md:block">
                        <span className="block truncate text-k-sm font-medium text-koema-text">Este computador</span>
                        <span className="block k-meta break-words">{/* onda 18g (P3-13): quebra em vez de cortar "Motor de demonstração · pro…" */}{rotuloRodape}</span>
                    </span>
                    {/* Mobile: detalhe do status num toque (title/aria-label) */}
                    <span className="md:hidden min-w-0 k-meta break-words" title={rotuloRodape} aria-label={rotuloRodape}>
                        {v.semConexao ? 'sem conexão' : a ? nomeModelo(a.id) : 'motor'}
                    </span>
                </div>
                <button className="k-icone" aria-label="Configurações" title="Configurações (Ctrl ,)" onClick={() => onTabChange('config')}><Settings size={16} /></button>
            </div>
        </aside>
    );
};

// Mobile: navegação vive só na gaveta (direção Rodada E). TabBar não renderiza mais.
export const TabBar = () => null;

export default Sidebar;
