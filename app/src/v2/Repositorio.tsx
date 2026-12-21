// Tela de Repositório (Onda 18): status, diff por arquivo, log, ramos, commit/push/PR/open sob cartão de aprovação.
// Direção: uma coisa em destaque = estado do repositório; ações perigosas sempre passam pelo cartão existente.
// Tokens: só classes k-*/koema-*; zero cor literal; prefers-reduced-motion em toda transição.
// Onda 19b: a tela abre com a LISTA dos repositórios da pessoa (a mesma de Configurações › Código), cada um com "Abrir"; colar caminho é
// a opção secundária. Dentro do repositório: preparar por arquivo, pull (só avanço rápido) e mudanças guardadas (stash).
import { useMemo, useState } from 'react';
import { GitBranch, GitCommitHorizontal, GitPullRequest, FolderOpen, RefreshCw, FileDiff, Send, ArrowLeft, ArrowDownToLine, Archive, FolderGit2 } from 'lucide-react';
import { useRota, posta, casa, plural, erroLegivel, ha } from './api';
import { Secao, Chip, Ponto, TituloTela, Vazio, Esqueleto, Detalhe, Campo, confirma, avisa } from './kit';
import { IsolamentoTarefas } from './Telas18f';
import { estadoGit } from './sec11/logica';
import GrafoCodigo from './GrafoCodigo';

interface LogItem { hash: string; autor: string; data: string; assunto: string }
interface BranchesResp { ok: boolean; atual?: string; itens?: string[]; erro?: string }
interface StatusResp { ok: boolean; texto?: string; erro?: string }
interface DiffResp { ok: boolean; texto?: string; erro?: string }
interface LogResp { ok: boolean; itens?: LogItem[]; erro?: string }
interface StashResp { ok: boolean; itens?: { n: number; em: number | null; assunto: string }[] }
interface Repo { nome: string; existe: boolean; caminho?: string; ramo?: string | null; sem_commit?: number | null; atras?: number | null; a_frente?: number | null; erro?: string }
type Aba = 'status' | 'diff' | 'log' | 'ramos' | 'guardadas' | 'grafo';

// Onda 18i (P3-4): caminho longo estoura a tela de 390: corta no começo com reticências e mostra o fim (o nome do projeto); inteiro no title.
const fimDoCaminho = (p: string, max = 28) => (p.length > max ? `…${p.slice(-(max - 1))}` : p);
// Onda 19b: um campo só para a tela inteira (antes: bloco cinza `glass-input`, grande e sem borda legível)
const campo = 'w-full mt-1 min-h-[40px] px-3.5 py-2 rounded-k-md border border-koema-line/[0.14] bg-koema-surface text-k-sm text-koema-text outline-none placeholder:text-koema-faint focus:border-koema-accent/60';

async function acaoComCartao(raiz: string, acao: string, corpo: Record<string, unknown>, titulo: string): Promise<false | { url?: unknown }> {
    try {
        const r1 = await posta('git/acao', { raiz, acao, corpo });
        const d1 = await r1.json().catch(() => ({}));
        if (r1.status === 409) { avisa(d1.erro || 'confirmação não bateu', true); return false; }
        if (!d1.precisaConfirmar) {
            if (!r1.ok || !d1.ok) { avisa(d1.erro || `falha em ${acao}`, true); return false; }
            avisa(d1.feito || `${acao} feito`);
            return d1;
        }
        const ok = await confirma({ titulo, linhas: String(d1.resumo).split('\n'), rotulo: 'Confirmar', perigo: acao === 'push' || acao === 'pr', pedido: typeof d1.pedido === 'string' ? d1.pedido : undefined });
        if (!ok) return false;
        const r2 = await posta('git/acao', { raiz, acao, corpo, confirmacao: d1.resumo });
        const d2 = await r2.json().catch(() => ({}));
        if (!r2.ok || !d2.ok) { avisa(d2.erro || `falha em ${acao}`, true); return false; }
        avisa(d2.feito || `${acao} feito`);
        return d2;
    } catch (e) { avisa(erroLegivel(e), true); return false; }
}

/** A entrada da tela: a lista dos repositórios, um "Abrir" em cada; colar caminho fica dobrado embaixo. */
function Escolher({ abre }: { abre: (caminho: string, nome?: string) => void }) {
    const r = useRota<{ repos: Repo[] }>('repos'), [colar, setColar] = useState(false), [caminho, setCaminho] = useState('');
    const repos = [...(r.dado?.repos || [])].sort((a, b) => Number(b.existe) - Number(a.existe)); // os que dá para abrir primeiro
    return (
        <div className="k-coluna-central w-full max-w-[740px] py-6 md:py-10 space-y-6" data-repos-escolher>
            <header className="text-center space-y-2">
                <h2 className="!text-[24px] !font-semibold text-koema-text">Qual repositório vamos abrir?</h2>
                <p className="text-k-sm text-koema-muted">Os projetos da sua lista. Abrir mostra o que mudou e deixa preparar, guardar, puxar e enviar.</p>
            </header>
            {r.carregando && !r.dado ? <Esqueleto linhas={3} oQue="os repositórios" />
                : r.erro && !r.dado ? <Vazio erro titulo="Não consegui ler a lista de repositórios" sub="O serviço local não respondeu a esta consulta." acao={<button className="k-btn" onClick={r.denovo}>Tentar novamente</button>} />
                    : repos.length === 0 ? <div className="rounded-k-lg border border-dashed border-koema-line/20 px-4 py-8 text-center space-y-3" data-repos-vazio>
                        <FolderGit2 size={22} className="mx-auto text-koema-faint" aria-hidden />
                        <p className="text-k-md font-medium text-koema-text">Nenhum repositório na lista</p>
                        <p className="text-k-sm text-koema-muted">Adicione uma pasta de projeto ou clone um endereço em Configurações. Ou abra uma pasta pelo caminho, logo abaixo.</p>
                        <a className="k-btn k-btn-primary" href="#/config/repos">Adicionar repositório</a>
                    </div>
                        : <ul aria-label="Repositórios" className="space-y-2">
                            {repos.map((x) => <li key={x.nome} data-repo={x.nome} className={`flex items-center gap-3 rounded-k-lg border px-4 py-3 ${x.existe ? 'border-koema-line/[0.12] bg-koema-surface' : 'border-dashed border-koema-line/20'}`}>
                                <span className="min-w-0 flex-1">
                                    <b className={`block text-k-md font-semibold break-words ${x.existe ? 'text-koema-text' : 'text-koema-muted'}`}>{x.nome}</b>
                                    {x.existe ? <span className="block k-meta font-mono break-all" title={casa(x.caminho)}>{fimDoCaminho(casa(x.caminho), 40)}</span> : <span className="block k-meta">a pasta não existe mais neste computador</span>}
                                    {(x.ramo || !!x.sem_commit || !!x.a_frente || !!x.atras || x.erro) && <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                        {x.ramo && <Chip tom="azul"><GitBranch className="w-3 h-3 mr-1 inline" aria-hidden />{x.ramo}</Chip>}
                                        {!!x.sem_commit && <Chip tom="ambar">{plural(x.sem_commit, 'mudança', 'mudanças')}</Chip>}
                                        {(!!x.a_frente || !!x.atras) && <Chip title="à frente e atrás do remoto">{x.a_frente || 0}↑ {x.atras || 0}↓</Chip>}
                                        {x.erro && <Chip tom="ambar" title={x.erro}>leitura parcial</Chip>}
                                    </span>}
                                </span>
                                {x.existe && x.caminho ? <button className="k-btn" aria-label={`Abrir o repositório ${x.nome}`} onClick={() => abre(x.caminho!, x.nome)}>Abrir</button> : <span className="k-meta">indisponível</span>}
                            </li>)}
                        </ul>}
            <div className="flex flex-wrap items-center justify-center gap-2">
                <button type="button" className="h-8 px-3.5 rounded-full border border-koema-line/[0.14] text-k-sm text-koema-muted hover:text-koema-text hover:bg-koema-line/[0.05]" aria-expanded={colar} aria-controls="repo-colar" onClick={() => setColar((v) => !v)}>Abrir por caminho</button>
                <a className="h-8 px-3.5 inline-flex items-center rounded-full border border-koema-line/[0.14] text-k-sm text-koema-muted hover:text-koema-text hover:bg-koema-line/[0.05]" href="#/config/repos">Gerenciar a lista</a>
            </div>
            {colar && <form id="repo-colar" className="flex items-center gap-2 h-12 pl-4 pr-1.5 rounded-full border border-koema-line/[0.14] bg-koema-surface focus-within:border-koema-accent/60"
                onSubmit={(e) => { e.preventDefault(); if (caminho.trim()) abre(caminho.trim()); }}>
                <FolderOpen size={16} className="shrink-0 text-koema-faint" aria-hidden />
                <input autoFocus aria-label="Pasta do projeto" value={caminho} onChange={(e) => setCaminho(e.target.value)} placeholder="Cole o endereço da pasta do projeto" spellCheck={false} className="min-w-0 flex-1 bg-transparent outline-none text-k-sm text-koema-text placeholder:text-koema-faint" />
                <button type="submit" className="k-btn k-btn-primary !rounded-full" disabled={!caminho.trim()}>Abrir</button>
            </form>}
            <IsolamentoTarefas />{/* onda 18f (C6) */}
        </div>
    );
}

export default function Repositorio() {
    const [raiz, setRaiz] = useState('');
    const [aba, setAba] = useState<Aba>('status');
    const [repoGrafo, setRepoGrafo] = useState<string | null>(null), [revisaoGrafo, setRevisaoGrafo] = useState(0);
    const [arquivoDiff, setArquivoDiff] = useState('');
    const [msgCommit, setMsgCommit] = useState('');
    const [soPreparado, setSoPreparado] = useState(false);
    const [tituloPr, setTituloPr] = useState(''), [ultimoPr, setUltimoPr] = useState<string | null>(null); // D1040: o link do PR fica na tela, não só no aviso que some
    const [nomeRamo, setNomeRamo] = useState('');
    const [basePr, setBasePr] = useState('main');
    const [alvoOpen, setAlvoOpen] = useState('.');

    const q = (opcao: string, mais = '') => `git/consultar?raiz=${encodeURIComponent(raiz)}&opcao=${opcao}${mais}`;
    const statusQ = useRota<StatusResp>(raiz ? q('status') : null, 8000);
    const branchesQ = useRota<BranchesResp>(raiz ? q('branches') : null, 15000);
    const logQ = useRota<LogResp>(raiz && aba === 'log' ? q('log', '&n=30') : null);
    const diffQ = useRota<DiffResp>(raiz && aba === 'diff' ? q('diff', arquivoDiff ? `&arquivo=${encodeURIComponent(arquivoDiff)}` : '') : null);
    const stashQ = useRota<StashResp>(raiz ? q('stash') : null, 15000);

    const status = useMemo(() => estadoGit(statusQ.dado?.texto), [statusQ.dado?.texto]);
    const carregando = !raiz || statusQ.carregando;
    const erro = statusQ.dado?.erro || (statusQ.erro ? 'sem resposta do serviço local; confira a pasta e tente de novo' : undefined);
    const preparados = status.itens.filter((i) => i.preparado).length, guardadas = stashQ.dado?.itens || [];

    const recarregar = () => { statusQ.denovo(); branchesQ.denovo(); stashQ.denovo(); if (aba === 'log') logQ.denovo(); if (aba === 'diff') diffQ.denovo(); if (aba === 'grafo') setRevisaoGrafo((n) => n + 1); };
    const ramo = status.ramo !== '—' ? status.ramo : undefined;

    const commit = async () => {
        if (!msgCommit.trim()) { avisa('Escreva a mensagem do commit.', true); return; }
        const ok = await acaoComCartao(raiz, 'commit', { mensagem: msgCommit.trim(), ...(soPreparado ? { so_preparado: true } : {}) }, 'Criar commit');
        if (ok) { setMsgCommit(''); setSoPreparado(false); recarregar(); }
    };
    const push = async () => { if (await acaoComCartao(raiz, 'push', { remoto: 'origin', ...(ramo ? { ramo } : {}) }, 'Enviar ao remoto')) recarregar(); };
    const novoRamo = async () => { const nome = nomeRamo.trim(); if (!nome) { avisa('Escreva o nome do ramo.', true); return; } if (await acaoComCartao(raiz, 'ramo', { nome }, 'Abrir ramo')) { setNomeRamo(''); recarregar(); } };
    const pull = async () => { if (await acaoComCartao(raiz, 'pull', { remoto: 'origin', ...(ramo ? { ramo } : {}) }, 'Puxar do remoto')) recarregar(); };
    const prepara = async (arquivo: string, tirar: boolean) => { if (await acaoComCartao(raiz, 'preparar', { arquivo, tirar }, 'Preparar')) statusQ.denovo(); };
    const guarda = async () => { if (await acaoComCartao(raiz, 'stash_guardar', { mensagem: msgCommit.trim() }, 'Guardar as mudanças')) { setMsgCommit(''); recarregar(); } };
    const aplica = async (n: number) => { if (await acaoComCartao(raiz, 'stash_aplicar', { n }, 'Aplicar a mudança guardada')) recarregar(); };
    const pr = async () => {
        if (!tituloPr.trim()) { avisa('Escreva o título do PR.', true); return; }
        const ok = await acaoComCartao(raiz, 'pr', { titulo: tituloPr.trim(), base: basePr.trim() || 'main' }, 'Abrir pull request');
        if (ok) { setTituloPr(''); if (typeof ok.url === 'string' && /^https:\/\//.test(ok.url)) setUltimoPr(ok.url); }
    };
    const abrir = async () => {
        await acaoComCartao(raiz, 'open', { alvo: alvoOpen || '.' }, 'Abrir no editor');
    };

    if (!raiz) return <Escolher abre={(c, nome) => { setAba('status'); setArquivoDiff(''); setRepoGrafo(nome ?? null); setRaiz(c); }} />;

    const abas: Aba[] = ['status', 'diff', 'log', 'ramos', 'guardadas'];
    if (repoGrafo) abas.push('grafo');
    const rotulo: Record<Aba, string> = { grafo: 'Grafo de código', status: 'Status', diff: 'Diff', log: 'Histórico', ramos: 'Ramos', guardadas: guardadas.length ? `Guardadas · ${guardadas.length}` : 'Guardadas' };
    return (
        <div className="k-page space-y-4">
            <header className="flex flex-wrap items-center gap-2 px-1">
                <button className="k-icone" aria-label="Voltar à lista de repositórios" title="Voltar à lista de repositórios" onClick={() => setRaiz('')}><ArrowLeft size={16} /></button>
                <TituloTela>Repositório</TituloTela>
                <Chip title={casa(raiz)}><span data-repo-caminho className="font-mono">{fimDoCaminho(casa(raiz))}</span></Chip>
                <Chip tom={status.ramo !== '—' ? 'azul' : 'neutro'}><GitBranch className="w-3 h-3 mr-1 inline" />{status.ramo}</Chip>
                {(status.ahead > 0 || status.behind > 0) && <Chip tom="ambar">{status.ahead}↑ {status.behind}↓</Chip>}
                <button className="ml-auto k-btn-ghost text-k-sm" aria-label="Atualizar" onClick={recarregar} disabled={carregando}><RefreshCw className={`w-4 h-4 ${carregando ? 'animate-spin motion-reduce:animate-none' : ''}`} /></button>
            </header>

            {erro && <Vazio erro titulo="Não consegui ler o repositório" sub={String(erro)} acao={<span className="flex flex-wrap justify-center gap-2"><button className="k-btn" onClick={recarregar}>Tentar novamente</button><button className="k-btn" onClick={() => setRaiz('')}>Escolher outro</button></span>} />}
            {!erro && carregando && <Esqueleto linhas={4} oQue="o repositório" />}

            {!erro && !carregando && (
                <>
                    <nav className="flex gap-1 px-1 overflow-x-auto" role="tablist">
                        {abas.map((t) => (
                            <button key={t} role="tab" aria-selected={aba === t} onClick={() => setAba(t)}
                                className={`shrink-0 px-3.5 h-8 rounded-full text-k-sm border transition-colors duration-150 motion-reduce:transition-none ${aba === t ? 'border-koema-accent/40 bg-koema-accent/10 text-koema-accent' : 'border-koema-line/[0.12] text-koema-muted hover:text-koema-text'}`}>
                                {rotulo[t]}
                            </button>
                        ))}
                    </nav>

                    {aba === 'grafo' && repoGrafo && <GrafoCodigo key={repoGrafo} repositorio={repoGrafo} revisao={revisaoGrafo} />}

                    {aba === 'status' && (
                        <div className="space-y-3">
                            <Secao titulo="Arquivos alterados" n={`${plural(status.itens.length, 'arquivo', 'arquivos')}${preparados ? ` · ${preparados} preparado${preparados > 1 ? 's' : ''}` : ''}`}>
                                {status.itens.length === 0
                                    ? <p className="k-meta px-1">Nada pendente.</p>
                                    : <ul className="k-card" data-git-arquivos>
                                        {status.itens.map((it, i) => (
                                            <li key={`${it.caminho}-${i}`} data-git-arquivo={it.caminho} className="k-rowline flex flex-wrap items-center gap-x-2 gap-y-1 px-3.5 py-2 text-k-sm">
                                                <Ponto tom={it.preparado && !it.pendente ? 'verde' : it.preparado ? 'azul' : 'ambar'} />
                                                <button className="min-w-0 flex-1 basis-[160px] text-left break-all font-mono text-koema-text hover:text-koema-accent" title="Ver o que mudou neste arquivo" onClick={() => { setArquivoDiff(it.caminho); setAba('diff'); }}>{it.caminho}</button>
                                                <span className="k-meta">{it.novo ? 'novo' : it.preparado && it.pendente ? 'preparado em parte' : it.preparado ? 'preparado' : 'alterado'}</span>
                                                {/* preparar = entra no próximo commit "só o preparado"; tirar = sai do preparado, o arquivo não muda */}
                                                {it.pendente && <button className="k-btn k-btn-sm" aria-label={`Preparar ${it.caminho}`} onClick={() => void prepara(it.caminho, false)}>Preparar</button>}
                                                {it.preparado && <button className="k-btn k-btn-sm k-btn-ghost" aria-label={`Tirar ${it.caminho} do preparado`} onClick={() => void prepara(it.caminho, true)}>Tirar</button>}
                                            </li>
                                        ))}
                                    </ul>}
                            </Secao>
                            <div className="k-card space-y-3 p-4">
                                <Campo rotulo="Mensagem do commit">
                                    <textarea className={`${campo} min-h-[72px] resize-y`} value={msgCommit} onChange={(e) => setMsgCommit(e.target.value)} placeholder="Resumo curto do que mudou" />
                                </Campo>
                                <label className="flex items-center gap-2 text-k-sm text-koema-muted" title="Desmarcado, o commit leva tudo o que mudou">
                                    <input type="checkbox" checked={soPreparado} disabled={!preparados} onChange={(e) => setSoPreparado(e.target.checked)} />Só o que está preparado{preparados ? ` (${preparados})` : ' (nada preparado ainda)'}</label>
                                <div className="flex flex-wrap gap-2">
                                    <button className="k-btn k-btn-primary" onClick={commit} disabled={!msgCommit.trim()}><GitCommitHorizontal className="w-4 h-4" aria-hidden />Commit</button>
                                    <button className="k-btn" onClick={pull} title="Traz o que há de novo no remoto, só por avanço rápido (sem merge nem rebase)"><ArrowDownToLine className="w-4 h-4" aria-hidden />Pull</button>
                                    <button className="k-btn" onClick={push}><Send className="w-4 h-4" aria-hidden />Push</button>
                                    <button className="k-btn" onClick={guarda} disabled={status.itens.length === 0} title="Tira as mudanças da pasta e guarda na pilha (stash); a mensagem acima vira o nome"><Archive className="w-4 h-4" aria-hidden />Guardar</button>
                                </div>
                                <div className="flex flex-wrap items-end gap-2">
                                    <span className="min-w-0 flex-1 basis-[220px]"><Campo rotulo="Novo ramo (a partir de onde você está)"><input className={campo} value={nomeRamo} onChange={(e) => setNomeRamo(e.target.value)} placeholder="ex.: ajuste-titulo" /></Campo></span>
                                    <button className="k-btn" onClick={novoRamo} disabled={!nomeRamo.trim()}><GitBranch className="w-4 h-4" aria-hidden />Abrir ramo</button>
                                </div>
                                <Detalhe rotulo="Pull request e abrir no editor">
                                    <div className="grid gap-3 sm:grid-cols-2 pt-2">
                                        <Campo rotulo="Título do PR"><input className={campo} value={tituloPr} onChange={(e) => setTituloPr(e.target.value)} /></Campo>
                                        <Campo rotulo="Base"><input className={campo} value={basePr} onChange={(e) => setBasePr(e.target.value)} /></Campo>
                                    </div>
                                    <button className="k-btn mt-2" onClick={pr} disabled={!tituloPr.trim()}><GitPullRequest className="w-4 h-4" aria-hidden />Abrir PR</button>
                                    {ultimoPr && <p className="k-meta mt-2 break-all">PR aberto: <a href={ultimoPr} target="_blank" rel="noreferrer" className="text-koema-accent underline">{ultimoPr}</a></p>}
                                    <div className="flex flex-wrap items-end gap-2 mt-3 pt-3 border-t border-koema-line/[0.07]">
                                        <span className="min-w-0 flex-1 basis-[220px]"><Campo rotulo="Abrir no editor (arquivo ou pasta; vazio = o repositório inteiro)">
                                            <input className={campo} value={alvoOpen} onChange={(e) => setAlvoOpen(e.target.value)} placeholder="ex.: src/app.ts" />
                                        </Campo></span>
                                        <button className="k-btn" onClick={abrir}><FolderOpen className="w-4 h-4" aria-hidden />Abrir</button>
                                    </div>
                                </Detalhe>
                            </div>
                        </div>
                    )}

                    {aba === 'diff' && (
                        <div className="space-y-3">
                            <div className="flex flex-wrap gap-2 items-end">
                                <span className="min-w-0 flex-1 basis-[220px]"><Campo rotulo="Arquivo (vazio = tudo o que mudou)">
                                    <input className={campo} value={arquivoDiff} onChange={(e) => setArquivoDiff(e.target.value)} placeholder="caminho/relativo" spellCheck={false} />
                                </Campo></span>
                                <button className="k-btn" onClick={() => diffQ.denovo()}><FileDiff className="w-4 h-4" aria-hidden />Atualizar</button>
                            </div>
                            {diffQ.carregando && <Esqueleto linhas={6} oQue="o diff" />}
                            {!diffQ.carregando && diffQ.erro && <Vazio erro titulo="Diff indisponível" sub={String(diffQ.dado?.erro || 'sem resposta')} />}
                            {!diffQ.carregando && !diffQ.erro && (diffQ.dado?.texto
                                ? <pre data-git-diff className="k-card px-3.5 py-3 text-k-xs font-mono leading-5 whitespace-pre-wrap break-all max-h-[60vh] overflow-auto">{diffQ.dado.texto.split('\n').map((l, i) => <span key={i} className={`block ${/^\+(?!\+\+)/.test(l) ? 'text-koema-ok' : /^-(?!--)/.test(l) ? 'text-koema-danger' : /^@@/.test(l) ? 'text-koema-accent' : 'text-koema-muted'}`}>{l || ' '}</span>)}</pre>
                                : <p className="k-meta px-1">Sem diferenças{arquivoDiff ? ' neste arquivo (arquivo novo ainda não rastreado não aparece no diff)' : ''}.</p>)}
                        </div>
                    )}

                    {aba === 'log' && (
                        <div className="space-y-2">
                            {logQ.carregando && <Esqueleto linhas={6} oQue="o histórico" />}
                            {!logQ.carregando && logQ.erro && <Vazio erro titulo="Histórico indisponível" sub={String(logQ.dado?.erro || 'sem resposta')} />}
                            {!logQ.carregando && !logQ.erro && (logQ.dado?.itens?.length ?? 0) === 0 && <Vazio titulo="Sem commits neste repositório" />}
                            {logQ.dado?.itens?.map((c) => (
                                <div key={c.hash} className="k-card flex flex-col gap-1 px-4 py-3">
                                    <div className="flex items-baseline gap-2 flex-wrap">
                                        <code className="text-k-xs font-mono text-koema-accent">{c.hash}</code>
                                        <span className="text-k-sm font-semibold text-koema-text break-words">{c.assunto}</span>
                                        <span className="ml-auto k-meta whitespace-nowrap">{c.data} · {c.autor}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {aba === 'ramos' && (
                        <div className="space-y-2">
                            {branchesQ.carregando && <Esqueleto linhas={3} oQue="os ramos" />}
                            {!branchesQ.carregando && branchesQ.erro && <Vazio erro titulo="Ramos indisponíveis" sub={String(branchesQ.dado?.erro || 'sem resposta')} />}
                            {!branchesQ.carregando && !branchesQ.erro && (
                                <ul className="space-y-1">
                                    {branchesQ.dado?.itens?.map((b) => (
                                        <li key={b} className="k-card flex items-center gap-2 px-4 py-2.5">
                                            <GitBranch className="w-4 h-4 text-koema-muted" />
                                            <span className={`font-mono text-k-sm ${b === branchesQ.dado?.atual ? 'text-koema-accent font-semibold' : 'text-koema-text'}`}>{b}</span>
                                            {b === branchesQ.dado?.atual && <Chip tom="azul">atual</Chip>}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}

                    {aba === 'guardadas' && (
                        <div className="space-y-2" data-git-guardadas>
                            {guardadas.length === 0
                                ? <div className="rounded-k-lg border border-dashed border-koema-line/20"><Vazio titulo="Nada guardado" sub="“Guardar”, na aba Status, tira as mudanças da pasta e as deixa aqui para aplicar depois." /></div>
                                : <ul className="k-card">{guardadas.map((g) => (
                                    <li key={g.n} className="k-rowline flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                                        <Archive className="w-4 h-4 shrink-0 text-koema-muted" aria-hidden />
                                        <span className="min-w-0 flex-1 basis-[180px] text-k-sm text-koema-text break-words">{g.assunto}</span>
                                        <span className="k-meta whitespace-nowrap">{g.em ? ha(g.em) : ''}</span>
                                        <button className="k-btn k-btn-sm" aria-label={`Aplicar a mudança guardada ${g.n}`} onClick={() => void aplica(g.n)}>Aplicar</button>
                                    </li>))}
                                </ul>}
                        </div>
                    )}
                </>
            )}
            <IsolamentoTarefas />{/* onda 18f (C6) */}
        </div>
    );
}
