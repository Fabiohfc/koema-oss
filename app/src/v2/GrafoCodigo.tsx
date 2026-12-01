import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import AtualidadeGrafo from './AtualidadeGrafo';
import { createPortal } from 'react-dom';
import { FileCode2, GitFork, RefreshCw } from 'lucide-react';
import { erroLegivel, pega } from './api';
import { gerarCapturaGrafo, lerCapturaGrafo } from './grafoCaptura';
import { gerarRelatorioGrafo } from './grafoRelatorio';
import type { ArestaGrafo as Aresta, CapturaGrafo, NoGrafo as NoArquivo, PontoGrafo as PontoNo } from './grafoCaptura';

interface Indice { indice: string; commit: string; arquivos: number; arestas: Aresta[]; nos?: NoArquivo[]; parcial: boolean; atualizacao?: { reextraidos: number; reaproveitados: number; persistido: boolean } }
interface Fonte { arquivo: string; linha: number; texto: string; commit: string }
interface Leitura { rodada: string; grafo?: Indice; erro?: string }
interface Origem { indice: string; dado?: Fonte; erro?: string; carregando?: boolean }
interface Abertura extends Origem { botao?: HTMLButtonElement }

const LeitorFixado = lazy(() => import('./sec11/Editor').then(m => ({ default: m.LeitorFixado })));

function CapturaSalva({ dados, fechar }: { dados: CapturaGrafo; fechar: () => void }) {
    return <section aria-label="Captura salva do grafo" className="k-card space-y-3 p-3">
        <header className="flex flex-wrap items-start justify-between gap-2">
            <div>
                <h3 className="text-k-sm font-semibold text-koema-text">Captura salva</h3>
                <p className="k-meta">Somente leitura. Esta captura não abre arquivos do projeto.</p>
            </div>
            <button type="button" className="k-btn k-btn-sm" onClick={fechar}>Fechar captura</button>
        </header>
        <p className="k-meta"><span title={dados.commit} className="font-mono">{dados.commit.slice(0, 12)}</span>
            {' · '}{dados.arquivos} arquivos lidos · {dados.arestas.length} relações{dados.parcial && ' · leitura parcial'}</p>
        {!!dados.nos.length && <ul aria-label="Nós salvos" className="grid gap-2 sm:grid-cols-2">
            {dados.nos.map(n => <li key={n.id} className="k-card min-w-0 p-2">
                <span className="break-all font-mono text-k-sm">{n.arquivo}</span>
                <p className="k-meta">Linhas de referência {n.pontos.map(p => p.linha).join(', ')}</p>
            </li>)}
        </ul>}
        {!dados.arestas.length && <p className="k-meta">Nenhuma relação nesta captura.</p>}
        {!!dados.arestas.length && <ul aria-label="Relações salvas" className="space-y-1 text-k-sm">
            {dados.arestas.map(a => <li key={a.id} className="flex flex-wrap items-baseline gap-x-2">
                <span className="break-all font-mono">{a.origem}:{a.linha}</span>
                <span className="k-meta">{a.tipo} →</span>
                <span className="break-all font-mono">{a.destino}</span>
            </li>)}
        </ul>}
    </section>;
}

function ArquivoIndexado({ fonte, botao, fechar }: { fonte: Fonte; botao?: HTMLButtonElement; fechar: () => void }) {
    const dialogo = useRef<HTMLDialogElement>(null), titulo = useId();
    useEffect(() => {
        const el = dialogo.current;
        el?.showModal();
        return () => {
            el?.close();
            if (botao?.isConnected) botao.focus();
        };
    }, [botao]);
    return createPortal(<dialog ref={dialogo} aria-modal="true" aria-labelledby={titulo}
        className="k-shell fixed inset-0 m-auto w-[min(880px,calc(100%-24px))] max-h-[calc(100dvh-24px)] overflow-auto overscroll-contain !bg-koema-surface p-4 backdrop:bg-black/50"
        onCancel={(e) => { e.preventDefault(); e.stopPropagation(); fechar(); }}>
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <header className="min-w-0 space-y-1">
                <h2 id={titulo} className="break-all font-mono text-k-md font-semibold text-koema-text">{fonte.arquivo}</h2>
                <p className="k-meta flex flex-wrap items-center gap-x-2">
                    <span>Somente leitura</span><span title={fonte.commit} className="font-mono">{fonte.commit.slice(0, 12)}</span><span>Linha {fonte.linha}</span>
                </p>
            </header>
            <button type="button" autoFocus className="k-btn shrink-0" onClick={fechar}>Fechar arquivo</button>
        </div>
        <div className="k-card p-1">
            <Suspense fallback={<p role="status" className="k-meta p-3">Preparando leitor…</p>}>
                <LeitorFixado arquivo={fonte.arquivo} texto={fonte.texto} linha={fonte.linha} />
            </Suspense>
        </div>
    </dialog>, document.body);
}

export default function GrafoCodigo({ repositorio, revisao }: { repositorio: string; revisao: number }) {
    const [tentativa, renovar] = useState(0), [filtro, filtra] = useState('');
    const [leitura, setLeitura] = useState<Leitura | null>(null), [origem, setOrigem] = useState<Origem | null>(null);
    const [abertura, setAbertura] = useState<Abertura | null>(null);
    const [captura, setCaptura] = useState<CapturaGrafo | null>(null);
    const [falhaCaptura, setFalhaCaptura] = useState('');
    const [lendoCaptura, setLendoCaptura] = useState(false);
    const avisoCaptura = useId();
    const versaoCaptura = useRef(0);
    const versaoOrigem = useRef(0), versaoArquivo = useRef(0);
    const rodada = JSON.stringify([repositorio, revisao, tentativa]), q = `repositorio=${encodeURIComponent(repositorio)}`;
    const vigente = leitura?.rodada === rodada ? leitura : null, g = vigente?.grafo;
    const mostrar = g && origem?.indice === g.indice ? origem : null;
    const arquivoAberto = g && abertura?.indice === g.indice ? abertura : null;
    useEffect(() => () => { ++versaoCaptura.current; }, []);
    useEffect(() => {
        let atual = true;
        void pega<Indice>(`git/grafo?${q}`).then(
            (grafo) => { if (atual) setLeitura({ rodada, grafo }); },
            (e) => { if (atual) setLeitura({ rodada, erro: erroLegivel(e) }); },
        );
        return () => { atual = false; ++versaoOrigem.current; ++versaoArquivo.current; };
    }, [q, rodada]);

    const abreOrigem = async (a: Aresta, indice: Indice) => {
        const pedido = ++versaoOrigem.current;
        setOrigem({ indice: indice.indice, carregando: true });
        try {
            const dado = await pega<Fonte>(`git/grafo/origem?${q}&indice=${encodeURIComponent(indice.indice)}&aresta=${encodeURIComponent(a.id)}`);
            if (pedido !== versaoOrigem.current) return;
            if (dado.commit !== indice.commit || dado.arquivo !== a.origem || dado.linha !== a.linha) {
                setOrigem({ indice: indice.indice, erro: 'A origem não corresponde a esta relação. Atualize o grafo.' });
                return;
            }
            setOrigem({ indice: indice.indice, dado });
        } catch (e) {
            if (pedido === versaoOrigem.current) setOrigem({ indice: indice.indice, erro: erroLegivel(e) });
        }
    };

    const fechaArquivo = () => { ++versaoArquivo.current; setAbertura(null); };
    const baixaCaptura = (formato: 'json' | 'md' | 'html') => {
        if (!g?.nos || captura) return;
        setFalhaCaptura('');
        try {
            const dados = {
                commit: g.commit, arquivos: g.arquivos, parcial: g.parcial, nos: g.nos, arestas: g.arestas,
            };
            const blob = formato === 'json' ? gerarCapturaGrafo(dados) : gerarRelatorioGrafo(dados, formato);
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `grafo-${g.commit.slice(0, 12)}.${formato}`;
            try {
                document.body.append(a);
                a.click();
            } finally {
                a.remove();
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
        } catch {
            setFalhaCaptura(formato === 'json' ? 'Captura JSON indisponível neste índice.' : 'Relatório indisponível neste índice.');
        }
    };
    const abreCaptura = async (file: File) => {
        const pedido = ++versaoCaptura.current;
        setFalhaCaptura('');
        setLendoCaptura(true);
        try {
            const encontrada = await lerCapturaGrafo(file);
            if (pedido !== versaoCaptura.current) return;
            fechaArquivo();
            ++versaoOrigem.current;
            setOrigem(null);
            setCaptura(encontrada);
        } catch (e) {
            if (pedido === versaoCaptura.current)
                setFalhaCaptura(`Captura JSON recusada. ${e instanceof Error ? e.message : 'Formato não reconhecido.'}`);
        } finally {
            if (pedido === versaoCaptura.current) setLendoCaptura(false);
        }
    };
    const fechaCaptura = () => {
        ++versaoCaptura.current;
        setCaptura(null);
        setFalhaCaptura('');
        setLendoCaptura(false);
    };
    const abreNo = async (n: NoArquivo, p: PontoNo, indice: Indice, botao: HTMLButtonElement) => {
        const pedido = ++versaoArquivo.current;
        const marca = { indice: indice.indice };
        setAbertura({ ...marca, carregando: true });
        try {
            const dado = await pega<Fonte>(`git/grafo/arquivo?${q}&indice=${encodeURIComponent(indice.indice)}&no=${encodeURIComponent(n.id)}&ponto=${encodeURIComponent(p.id)}`);
            if (pedido !== versaoArquivo.current) return;
            if (dado.commit !== indice.commit || dado.arquivo !== n.arquivo || dado.linha !== p.linha
                || !Number.isSafeInteger(dado.linha) || dado.linha < 1 || typeof dado.texto !== 'string' || dado.linha > dado.texto.split('\n').length) {
                setAbertura({ ...marca, erro: 'O arquivo não corresponde a este nó. Atualize o grafo.' });
                return;
            }
            setAbertura({ ...marca, dado, botao });
        } catch (e) {
            if (pedido === versaoArquivo.current) setAbertura({ ...marca, erro: erroLegivel(e) });
        }
    };

    const text = filtro.trim().toLocaleLowerCase();
    const visiveis = g?.arestas.filter((a) => !text || `${a.origem} ${a.destino}`.toLocaleLowerCase().includes(text)) || [];
    const nosVisiveis = g?.nos?.filter(n => !text || n.arquivo.toLocaleLowerCase().includes(text)) || [];
    return <section data-grafo-codigo aria-label="Grafo de código" className="k-card space-y-4 p-4">
        <header className="flex flex-wrap items-start justify-between gap-2">
            <div>
                <h2 className="flex items-center gap-2 text-k-md font-semibold text-koema-text"><GitFork size={16} aria-hidden />Dependências de código</h2>
                <p className="k-meta mt-1">O que cada arquivo importa ou reexporta no último commit. Não inclui mudanças ainda não commitadas.</p>
            </div>
            <button className="k-btn" type="button" onClick={() => { fechaArquivo(); renovar((n) => n + 1); }} disabled={!vigente || !!captura}><RefreshCw size={14} aria-hidden />Atualizar grafo</button>
        </header>
        <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="k-btn k-btn-sm" aria-describedby={avisoCaptura}
                onClick={() => baixaCaptura('json')} disabled={!g?.nos || !!captura}>Baixar captura JSON</button>
            <button type="button" className="k-btn k-btn-sm" aria-describedby={avisoCaptura}
                onClick={() => baixaCaptura('md')} disabled={!g?.nos || !!captura}>Baixar relatório Markdown</button>
            <button type="button" className="k-btn k-btn-sm" aria-describedby={avisoCaptura}
                onClick={() => baixaCaptura('html')} disabled={!g?.nos || !!captura}>Baixar relatório HTML</button>
            <label className="k-btn k-btn-sm relative focus-within:outline focus-within:outline-2">
                Abrir captura JSON
                <input type="file" accept=".json,application/json" aria-label="Abrir captura JSON" className="sr-only"
                    onChange={e => {
                        const file = e.currentTarget.files?.item(0);
                        e.currentTarget.value = '';
                        if (file) void abreCaptura(file);
                    }} />
            </label>
            <p id={avisoCaptura} className="k-meta">Os downloads incluem os nomes relativos dos arquivos.</p>
        </div>
        {lendoCaptura && <p role="status" className="k-meta">Abrindo captura local…</p>}
        {falhaCaptura && <p role="alert" className="text-k-sm text-koema-warn">{falhaCaptura}</p>}
        {captura && <CapturaSalva dados={captura} fechar={fechaCaptura} />}
        {!captura && !vigente && <p role="status" className="k-meta">Lendo o commit local…</p>}
        {!captura && vigente?.erro && <p role="alert" className="text-k-sm text-koema-warn">{vigente.erro}</p>}
        {!captura && g && <>
            <p role="status" className="k-meta"><span title={g.commit} className="font-mono">{g.commit.slice(0, 12)}</span> · {g.arquivos} arquivos lidos · {g.arestas.length} relações{g.parcial && ' · leitura parcial (limites do recorte)'}</p>
            {g.atualizacao && <p className="k-meta" data-grafo-atualizacao>
                {g.atualizacao.reextraidos} reextraídos · {g.atualizacao.reaproveitados} reaproveitados
            </p>}
            <AtualidadeGrafo key={g.indice} repo={repositorio} indice={g.indice} commit={g.commit} />
            {g.arestas.length > 0 && <label className="block text-k-sm text-koema-muted">
                Filtrar por arquivo
                <input className="k-input mt-1 block w-full" value={filtro} onChange={(e) => filtra(e.target.value)} placeholder="Ex.: src/util.ts" />
            </label>}
            {nosVisiveis.length > 0 && <section aria-label="Nós de arquivo" className="space-y-2">
                <h3 className="text-k-sm font-semibold text-koema-text">Nós de arquivo</h3>
                <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {nosVisiveis.map(n => <li key={n.id} className="min-w-0">
                        <article aria-label={`Nó ${n.arquivo}`} className="k-card h-full space-y-2 p-3">
                            <h4 className="flex items-start gap-2 break-all font-mono text-k-sm text-koema-text">
                                <FileCode2 size={15} aria-hidden className="mt-0.5 shrink-0" />{n.arquivo}
                            </h4>
                            <div className="flex flex-wrap gap-1">
                                {n.pontos.map(p => {
                                    const onde = p.tipo === 'inicio' ? 'no início' : `na linha ${p.linha}`;
                                    return <button key={p.id} type="button" className="k-btn k-btn-sm" aria-haspopup="dialog"
                                        aria-label={`Abrir ${n.arquivo} ${onde}`} onClick={(e) => void abreNo(n, p, g, e.currentTarget)}>Abrir {onde}</button>;
                                })}
                            </div>
                        </article>
                    </li>)}
                </ul>
            </section>}
            {arquivoAberto?.carregando && <p role="status" className="k-meta">Conferindo o arquivo no commit…</p>}
            {arquivoAberto?.erro && <p role="alert" className="text-k-sm text-koema-warn">{arquivoAberto.erro}</p>}
            {arquivoAberto?.dado && <ArquivoIndexado fonte={arquivoAberto.dado} botao={arquivoAberto.botao} fechar={fechaArquivo} />}
            {!visiveis.length && <p className="k-meta">{filtro.trim() ? 'Nenhuma relação para este filtro.' : 'Nenhuma dependência ES relativa explícita no cabeçalho neste recorte.'}</p>}
            {!!visiveis.length && <ul aria-label="Relações de código" className="divide-y divide-koema-line/[0.10]">
                {visiveis.map((a) => <li key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-k-sm">
                    <button type="button" className="max-w-full break-all text-left font-mono text-koema-accent underline" aria-label={`Abrir origem ${a.origem}:${a.linha}`} onClick={() => void abreOrigem(a, g)}>
                        {a.origem}:{a.linha}
                    </button>
                    <span className="k-meta">{a.tipo} →</span><span className="break-all font-mono text-koema-text">{a.destino}</span>
                </li>)}
            </ul>}
            {mostrar?.carregando && <p role="status" className="k-meta">Conferindo a origem no commit…</p>}
            {mostrar?.erro && <p role="alert" className="text-k-sm text-koema-warn">{mostrar.erro}</p>}
            {mostrar?.dado && <div data-fonte-grafo className="k-card space-y-2 p-3">
                <h3 className="flex items-center gap-2 text-k-sm font-semibold text-koema-text"><FileCode2 size={14} aria-hidden />Origem em {mostrar.dado.arquivo}:{mostrar.dado.linha}</h3>
                <pre className="overflow-x-auto font-mono text-k-sm text-koema-text">{mostrar.dado.texto}</pre>
            </div>}
        </>}
    </section>;
}
