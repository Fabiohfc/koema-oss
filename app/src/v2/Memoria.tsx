// Memória: busca textual no hub (só leitura), leitor de nota com Markdown renderizado e grafo rotulado das notas mais ligadas.
import { maisRecentes } from './koema/frentes';
import MemoriaOrigem from './MemoriaOrigem';
import MemoriaUniverso from './MemoriaUniverso';
import { tokenNota } from './MemoriaUniversoLogica';
const corNota = (tag?: string) => `rgb(var(${tokenNota(tag)}))`;
import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { pega, useRota, num, ha, tipoNota, pedidoMemoria, semMarca, semCabecalho } from './api';
import type { Grafo, Nota, Resultado } from './api';
import { Vazio, Chip, Md, Fonte } from './kit';

const dataBr = (d?: string | null) => (d ? d.split('-').reverse().join('/') : null);
const curto = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const nomeNota = (id: string) => id.replace(/^(project|feedback|reference|instinct|user|hardware|episode|index)_/, '').replace(/_/g, ' ');

export default function Memoria() {
    // Grafo: só as notas da raiz (padrão) ou também as notas de habilidade (outra rota, mesma forma)
    const [comSkills, setComSkills] = useState(false);
    const gr = useRota<Grafo & { total_skills?: number; total_raiz?: number }>(comSkills ? 'grafo/skills' : 'grafo');
    const g = gr.dado && { ...gr.dado, total_notas: gr.dado.total_notas ?? ((gr.dado.total_skills || 0) + (gr.dado.total_raiz || 0)) }, erroGrafo = gr.erro;
    const recentes = useRota<{ notas: { id: string; origem: string; tag: string; data: string | null; desc: string; modificado: number }[]; total: number }>('memoria/recentes?limite=40');
    const saude = useRota<{ conflitos: number; nota_mais_recente: number | null; git: { ultimo_commit: number | null; arquivos_sem_commit: number } | null; backup: { ultima_linha: string; em: number | null } | null }>('memoria/saude');
    const [ampla, setAmpla] = useState(false); // busca ampla: inclui as notas de habilidade e pontua por relevância; não é conferida
    const [q, setQ] = useState(pedidoMemoria.q);
    const [achado, setRes] = useState<{ q: string; r: { resultados: Resultado[]; total_notas: number } | 'erro' } | null>(null);
    const res = !q.trim() ? null : achado?.q === q ? achado.r : 'buscando'; // campo vazio não mostra resultado velho
    const [nota, setNota] = useState<Nota | null>(null);
    // O grafo é desenho: não se percorre por teclado e fica miúdo em tela estreita. A lista traz as mesmas notas, em ordem de ligações.
    const [modo, setModo] = useState<'grafo' | 'lista'>('grafo');
    const artigo = useRef<HTMLElement>(null);
    // Em uma coluna (janela padrão e celular) a nota abre abaixo da lista: leva a tela e o foco até ela.
    useEffect(() => { if (nota) { artigo.current?.scrollIntoView({ block: 'start' }); artigo.current?.focus({ preventScroll: true }); } }, [nota]);
    const origem = useRef<HTMLElement | null>(null); // quem abriu a nota: o foco volta para lá ao fechar
    // onda 18f (P2-12): a nota aberta mostra o mesmo tipo da lista de onde veio (se a leitura da nota não trouxer o tipo)
    const tagConhecida = (id: string) => g?.nos.find((n) => n.id === id)?.tag ?? (achado && achado.r !== 'erro' ? achado.r.resultados.find((x) => x.id === id)?.tag : undefined) ?? recentes.dado?.notas.find((x) => x.id === id)?.tag;
    const abre = (id: string, deSkills = g?.nos.some((n) => n.id === id && (n as { origem?: string }).origem === 'skills')) => { if (!artigo.current) origem.current = document.activeElement as HTMLElement | null; return pega<Nota>(deSkills ? `memoria/nota?origem=skills&id=${encodeURIComponent(id)}` : 'nota?id=' + encodeURIComponent(id)).then((n) => setNota({ ...n, tag: n.tag || tagConhecida(id) })).catch((e: Error) => setNota({ id, erro: true, semServico: e.cause !== 404 })); };
    const fecha = () => { setNota(null); const id = nota?.id; window.setTimeout(() => { if (origem.current?.isConnected) origem.current.focus(); else if (id) document.querySelector<HTMLElement>(`[data-nota="${CSS.escape(id)}"]`)?.focus(); }, 60); }; // a lista é remontada ao voltar: acha a linha pelo id

    useEffect(() => { const f = () => setQ(pedidoMemoria.q); window.addEventListener('koema-busca-memoria', f); return () => window.removeEventListener('koema-busca-memoria', f); }, []);
    useEffect(() => {
        if (!q.trim()) return;
        let vale = true;
        const t = window.setTimeout(() => pega<{ resultados: Resultado[]; total_notas: number }>((ampla ? 'memoria/recall?limite=20&q=' : 'memoria?q=') + encodeURIComponent(q)).then((r) => { if (vale) setRes({ q, r }); }).catch(() => { if (vale) setRes({ q, r: 'erro' }); }), 220);
        return () => { vale = false; window.clearTimeout(t); };
    }, [q, ampla]);

    const poucasLigacoes = !g || g.arestas.length < 3;
    const notasRecentes = maisRecentes(recentes.dado?.notas || [], x => x.modificado);
    const tipos = g ? [...new Set(g.nos.map((x) => x.tag))].sort((a, b) => tipoNota(a).nome.localeCompare(tipoNota(b).nome)) : [];
    // P2-13: Memória Jarvis. Universo em destaque (ocupando a tela), lista recente recolhível.
    // No 390: universo em cima. Contagem única do grafo. Clusters por cor já estão no MemoriaUniverso.
    const [listaRecolhida, setListaRecolhida] = useState(false);
    // onda 18e (P1-3): no estreito a página rola inteira; altura presa (h-full/min-h-0) só no largo. Antes a coluna encolhia e o conteúdo vazava por baixo da nota aberta
    return (
        <div className="flex flex-col gap-3 lg:grid lg:gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.9fr)] lg:h-full lg:min-h-0">
            {/* Mobile: universo primeiro (em cima). Desktop: universo à esquerda (destaque). */}
            <section className="k-card relative flex flex-col min-w-0 min-h-[320px] max-h-[70vh] lg:max-h-none lg:min-h-0 order-first lg:order-first flex-1">
                <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3">
                    <h2 className="!text-k-md !font-semibold !tracking-normal text-koema-text">Universo neural</h2>{/* onda 18i (P3-9): um nome só para o mesmo painel */}
                    <label className="ml-auto flex items-center gap-1.5 text-k-xs text-koema-muted" title="Inclui as notas de habilidade no desenho, em outra cor"><input type="checkbox" checked={comSkills} onChange={(e) => setComSkills(e.target.checked)} />com habilidades</label>
                    <span className="inline-flex gap-1" role="group" aria-label="Como ver as notas mais ligadas">{([['grafo', 'Grafo'], ['lista', 'Lista']] as const).map(([k, r]) =>
                        <button key={k} aria-pressed={modo === k} onClick={() => setModo(k)} className={`px-3 min-h-[32px] rounded-full text-k-xs font-medium ${modo === k ? 'bg-koema-accent/15 text-koema-text' : 'text-koema-muted hover:bg-koema-line/[0.06]'}`}>{r}</button>)}</span>
                    {poucasLigacoes && <p className="k-meta basis-full">Poucas ligações por enquanto. As mudanças recentes estão na lista ao lado; o universo cresce conforme as notas se ligam.</p>}
                    {g && <p className="k-meta basis-full">{num(g.nos.length)} de {num(g.total_notas)} {g.total_notas === 1 ? 'nota' : 'notas'} · {num(g.total_ligacoes)} {g.total_ligacoes === 1 ? 'ligação' : 'ligações'} na memória. {modo === 'grafo' ? 'Aponte ou clique numa nota para abrir. Por teclado ou em tela estreita, use a Lista.' : 'Em ordem de ligações; Enter abre a nota.'}</p>}
                </header>
                {!g ? (erroGrafo ? <Vazio erro titulo="Sem dados do grafo" sub="O serviço local que alimenta esta tela não respondeu." acao={<button className="k-btn" onClick={gr.denovo}>Tentar novamente</button>} /> : <div className="k-skeleton m-4 flex-1" aria-busy="true" aria-label="Carregando o grafo" />)
                    : g.nos.length === 0 ? <Vazio titulo="A memória ainda não tem notas ligadas" />
                        : modo === 'lista' ? <ol className="flex-1 min-h-0 overflow-y-auto mt-2 border-t border-koema-line/10" aria-label="Notas mais ligadas, em ordem de ligações">
                            {[...g.nos].sort((a, b) => b.grau - a.grau).map((n, i) => <li key={n.id} className="k-rowline">
                                <button data-nota={n.id} onClick={() => abre(n.id)} className="w-full text-left flex items-center gap-3 px-4 py-2.5 min-h-[44px] hover:bg-koema-line/[0.04]">
                                    <span className="k-meta w-6 text-right shrink-0">{i + 1}</span>
                                    <span className="k-dot shrink-0" style={{ background: corNota(n.tag) }} />
                                    <span className="min-w-0 flex-1"><span className="block truncate font-medium text-koema-text">{nomeNota(n.id)}</span><span className="block k-meta">{tipoNota(n.tag).nome}</span></span>
                                    <span className="k-meta whitespace-nowrap">{n.grau} ligações</span>
                                </button></li>)}
                        </ol>
                        : <><MemoriaUniverso g={g} achados={res && typeof res === 'object' ? res.resultados.map(x => x.id) : []} abre={abre} />
                            <footer className="flex flex-wrap gap-1.5 px-4 py-3 border-t border-koema-line/10">{tipos.map((t) => <Chip key={t}><span className="k-dot" style={{ background: corNota(t) }} />{tipoNota(t).nome}</Chip>)}</footer></>}
            </section>

            {/* Painel lateral: busca + recentes (recolhível no desktop, sempre visível no mobile). */}
            <div className={`flex flex-col lg:min-h-0 min-w-0 gap-3 lg:border-l lg:border-koema-line/10 lg:pl-4 ${listaRecolhida ? 'lg:max-w-[44px] lg:overflow-hidden' : ''}`}>
                <div className="flex items-center gap-2 lg:hidden px-4 pt-2">
                    <button className="k-btn k-btn-sm flex-1" onClick={() => setListaRecolhida(!listaRecolhida)}>{listaRecolhida ? 'Mostrar lista' : 'Recolher lista'}</button>
                </div>
                <label className="k-card flex items-center gap-2.5 px-3.5 h-11 shrink-0 focus-within:!border-koema-accent/50">
                    <Search size={16} className="text-koema-faint shrink-0" />
                    <input id="campo-mem" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar na memória da Koema" aria-label="Buscar na memória" className="flex-1 min-w-0 bg-transparent outline-none text-koema-text placeholder:text-koema-faint" />
                </label>
                <label className="shrink-0 -mt-1 px-1 flex items-center gap-2 text-k-sm text-koema-muted" title="Procura também nas notas de habilidade e ordena por relevância. O resultado não é conferido: abra a nota antes de confiar.">
                    <input type="checkbox" checked={ampla} onChange={(e) => setAmpla(e.target.checked)} />Busca ampla (inclui habilidades; resultado não conferido)</label>
                <MemoriaOrigem />
                {/* Sem busca, em janela de uma coluna (inclusive a janela padrão do app, 956 px), a dica vira uma linha: as notas ficam à vista. */}
                <div className={`k-card overflow-y-auto lg:flex-1 lg:min-h-0 ${res == null ? '' : 'flex-1 min-h-[160px]'}`}>
                    {res == null ? (recentes.erro && !recentes.dado ? <Vazio erro titulo="Não consegui consultar as memórias recentes" acao={<button className="k-btn" onClick={recentes.denovo}>Tentar novamente</button>} /> : !recentes.dado ? <><div className="hidden lg:block"><Vazio titulo="Busque no hub de memória" sub="Digite um tema: frente, pessoa, decisão, arquivo. Ou abra uma das notas mais ligadas ao lado." /></div>
                        <p className="lg:hidden px-4 py-3 text-k-sm text-koema-muted">Digite um tema: frente, pessoa, decisão, arquivo. Ou abra uma das notas mais ligadas abaixo.</p></>
                        : <>{/* P0-3: contagem única vinda do grafo (total_notas); recentes é só amostra. */}
                                <p className="px-4 pt-3 pb-1 k-meta">Memórias recentes · {num(g?.total_notas ?? recentes.dado.total)} {(g?.total_notas ?? recentes.dado.total) === 1 ? 'nota' : 'notas'} na memória</p>
                            <div className="max-h-[40vh] lg:max-h-none overflow-y-auto lg:overflow-visible">{!notasRecentes.length && <Vazio titulo="Nenhuma memória recente" sub="Use a busca ou explore as notas ao lado." />}{notasRecentes.map((x) => <button key={x.origem + x.id} data-nota={x.id} onClick={() => abre(x.id, x.origem === 'skills')} className={`k-rowline w-full text-left block px-4 py-2.5 hover:bg-koema-line/[0.04] ${nota?.id === x.id ? 'bg-koema-accent/10' : ''}`}>
                                <span className="flex items-baseline gap-2"><span className="k-dot shrink-0 self-center" style={{ background: corNota(x.tag) }} /><span className="min-w-0 flex-1 truncate font-medium text-koema-text">{nomeNota(x.id)}</span><span className="k-meta whitespace-nowrap">{ha(x.modificado)}</span></span>
                                {x.desc && <span className="block pl-[18px] text-k-sm text-koema-muted truncate">{semMarca(x.desc)}</span>}
                            </button>)}</div></>)
                        : res === 'buscando' ? <Vazio titulo="Buscando…" />
                            : res === 'erro' ? <Vazio erro titulo="A busca não respondeu" sub="O serviço local que alimenta esta tela não respondeu." />
                                : res.resultados.length === 0 ? <Vazio titulo="Nada encontrado" sub={q.trim().length < 2 ? 'A busca precisa de pelo menos 2 letras.' : `Procurei em ${num(res.total_notas)} notas. Tente menos palavras.`} />
                                    : res.resultados.map((x) => (
                                        <button key={x.id} onClick={() => abre(x.id, (x as { origem?: string }).origem === 'skills')} className={`resultado k-rowline w-full text-left block px-4 py-3 hover:bg-koema-line/[0.04] ${nota?.id === x.id ? 'bg-koema-accent/10' : ''}`}>
                                            <span className="block font-semibold text-koema-text break-words">{nomeNota(x.id)}</span>
                                            <span className="mt-0.5 text-k-sm text-koema-muted k-clamp2">{semMarca(semCabecalho(x.desc || x.trecho)).replace(/^(?:date|tags):.*?(?=\s[A-ZÀ-Ú#])/, '')}</span>
                                            <span className="mt-1.5 flex items-center gap-2"><Chip><span className="k-dot" style={{ background: corNota(x.tag) }} />{tipoNota(x.tag).nome}</Chip>{x.data && <span className="k-meta">{dataBr(x.data)}</span>}</span>
                                        </button>))}
                </div>
                {saude.dado && <p className="shrink-0 px-1 text-k-sm text-koema-muted">{saude.dado.conflitos > 0 && <b className="font-semibold text-koema-warn">{saude.dado.conflitos} {saude.dado.conflitos === 1 ? 'nota em conflito' : 'notas em conflito'} de sincronização. </b>}
                    {saude.dado.backup?.em ? `Cópia de segurança ${ha(saude.dado.backup.em)}.` : 'Sem registro de cópia de segurança.'}{saude.dado.git?.arquivos_sem_commit ? ` ${num(saude.dado.git.arquivos_sem_commit)} ${saude.dado.git.arquivos_sem_commit === 1 ? 'nota mexida' : 'notas mexidas'} desde a última versão guardada.` : ''}</p>}
                <Fonte partes={['sua memória (as notas da Koema neste computador)', ampla ? 'busca ampla por relevância, só leitura, não conferida' : 'busca textual, só leitura', saude.dado?.backup?.ultima_linha]} />
            </div>
            {nota && <article ref={artigo} tabIndex={-1} aria-label={`Nota ${nomeNota(nota.id)}`} onKeyDown={(e) => { if (e.key === 'Escape') fecha(); }} className="k-card flex flex-col min-w-0 min-h-[320px] lg:min-h-0 outline-none scroll-mt-2 lg:col-span-2">
                <header className="flex flex-wrap items-center gap-2.5 px-4 py-3 border-b border-koema-line/10">
                    <Chip><span className="k-dot" style={{ background: corNota(nota.tag) }} />{tipoNota(nota.tag).nome}</Chip>
                    <b className="font-semibold text-koema-text break-all min-w-0 flex-1">{nomeNota(nota.id)}</b>
                    {nota.data && <span className="k-meta">{dataBr(nota.data)}</span>}
                    <button className="k-btn k-btn-sm" onClick={fecha} title="Fecha a nota (Esc)">Fechar nota</button>
                </header>
                <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
                    {nota.erro ? (nota.semServico ? <Vazio erro titulo="Não deu para abrir a nota" sub="O serviço local que lê a memória não respondeu. A nota pode existir; tente de novo quando a conexão voltar." /> : <Vazio erro titulo="Nota não encontrada" sub="Ela pode ter sido renomeada ou não estar na raiz do hub." />)
                        : <Md className="max-w-[72ch]">{semCabecalho(nota.texto || '').replace(/\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => `**${b || a}**`)}</Md>}
                </div>
                {!!nota.links?.length && <footer className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-t border-koema-line/10 max-h-24 overflow-y-auto">
                    <span className="k-label mr-1">Ligada a</span>
                    {nota.links.slice(0, 14).map((l) => <button key={l} onClick={() => abre(l)} className="k-badge text-koema-accent border-koema-accent/30 bg-koema-accent/10 hover:bg-koema-accent/20">{curto(nomeNota(l), 40)}</button>)}
                </footer>}
            </article>}
        </div>
    );
}
