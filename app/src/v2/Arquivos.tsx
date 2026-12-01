// Arquivos: navegar, ler e buscar dentro das pastas liberadas (hoje só ~/work; a lista muda por arquivo de configuração, não pela tela).
// Segredo conhecido sai mascarado; item bloqueado aparece com cadeado e não abre.
// Escrita (rodada 10, F34): editar, criar, mover e lixeira só dentro das pastas que o serviço liberou para escrita
// (KOEMA_UI_RAIZES_ESCRITA). Cada mudança passa pela confirmação do servidor (o texto exato do que será feito) e pode ser desfeita daqui.
// Sem pasta liberada, os botões continuam na tela, desligados, e a tela diz o motivo.
// Onda 19b (seção 11): vários arquivos abertos em abas, cada um com a sua edição (marca de não salvo na aba); editor com cores de sintaxe,
// buscar/substituir e desfazer (CodeMirror, baixado só quando um arquivo abre); abrir rápido com Ctrl+P; prévia de imagem, CSV e PDF;
// arrastar um arquivo da lista para a conversa.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLoja, rascunha } from './conversas';
import PresencaArquivo from './koema/PresencaArquivo';
import { Folder, FileText, Lock, Search, ChevronRight, X, MessageSquare } from 'lucide-react';
import { pega, useRota, bytes, ha, num, plural, casa, doisTempos, erroLegivel, saida } from './api';
import { Vazio, Md, Detalhe, avisa, confirma } from './kit';
import { tipoPrevia } from './sec11/logica';
import { PreviaImagem, PreviaPdf, PreviaCsv } from './sec11/Previa';
import AbrirRapido from './sec11/AbrirRapido';
import type { CacheEditor } from './sec11/Editor';

const Editor = lazy(() => import('./sec11/Editor'));

interface Entrada { nome: string; tipo: string; tamanho: number | null; modificado: number | null; bloqueado?: boolean }
interface Pasta { raiz: string; caminho: string; absoluto: string; entradas: Entrada[]; total: number; cortado: boolean }
interface Arquivo { caminho: string; absoluto: string; tamanho: number; modificado: number; binario: boolean; texto: string | null; cortado: boolean; mascarado?: boolean; sha256?: string | null }
interface Achado { caminho: string; tipo: string; por: string; linha?: number; trecho?: string }
interface Busca { resultados: Achado[]; visitados: number; parou: string | null }
interface Feito { feito: string; desfazer?: { rota: string; corpo: Record<string, unknown> } }
type Estado<T> = { d?: T; erro?: string; lendo?: boolean };
/** Uma aba: o arquivo aberto, a edição dela (null = só lendo) e a versão do disco que a tela conhece (sobe a cada releitura). */
interface Aba extends Estado<Arquivo> { id: string; raiz: string; caminho: string; edita: string | null; versao: number; cru?: boolean }
const pergunta = (titulo: string, rotulo: string, perigo?: boolean) => (resumo: string) => confirma({ titulo, linhas: resumo.split('\n'), rotulo, perigo });
const DESCARTAR = { titulo: 'Descartar as mudanças?', linhas: ['O que você escreveu neste arquivo e ainda não salvou será perdido.'], rotulo: 'Descartar', perigo: true };
const TIPO_ARRASTO = 'application/x-koema-arquivo';
const suja = (a?: Aba | null) => !!a && a.edita !== null && a.edita !== (a.d?.texto ?? '');

/** Recusa do servidor em uma linha, à vista até a próxima ação ou até fechar (não é aviso que some). */
const Recusa = ({ texto, fecha }: { texto: string; fecha: () => void }) => <p role="alert" data-recusa className="flex items-start gap-2 rounded-k-sm border border-koema-danger/30 px-3 py-2 text-k-sm text-koema-danger break-words">
    <span className="min-w-0 flex-1">Recusado pelo serviço local: {texto}.</span>
    <button className="k-icone shrink-0 !w-6 !h-6" aria-label="Fechar o aviso de recusa" onClick={fecha}><X size={14} /></button></p>;

export default function Arquivos() {
    const estadosEditor = useRef<CacheEditor>(new Map());
    const conversa = useLoja();
    const raizes = useRota<{ raizes: { nome: string; existe: boolean }[] }>('arquivos/raizes'), esc = useRota<{ raizes: string[]; escrita: boolean }>('o2/arquivo/raizes');
    const [raizSel, setRaiz] = useState(''), [caminho, setCaminho] = useState(''), [vez, setVez] = useState(0);
    const [lida, setLida] = useState<(Estado<Pasta> & { chave: string }) | null>(null);
    const [abas, setAbas] = useState<Aba[]>([]), [ativa, setAtiva] = useState<string | null>(null), [feitos, setFeitos] = useState<Feito[]>([]);
    const [recusa, setRecusa] = useState<string | null>(null); // onda uso diário: recusa do servidor (ex.: 403 de guarda) fica à vista até a próxima ação
    const [q, setQ] = useState(''), [conteudo, setConteudo] = useState(false), [busca, setBusca] = useState<(Estado<Busca> & { q: string }) | null>(null);
    const [rapido, setRapido] = useState(false), [arrasto, setArrasto] = useState<string | null>(null);
    const aberto = abas.find((a) => a.id === ativa) ?? null, arq = aberto?.d, edita = aberto?.edita ?? null, sujo = suja(aberto), algumSujo = abas.some(suja);
    const r0 = raizes.dado?.raizes.find((x) => x.existe)?.nome, raiz = raizSel || r0 || '', chave = `${raiz}\n${caminho}`;
    const pasta: Estado<Pasta> = lida?.chave === chave ? lida : { lendo: true }; // resposta de outra pasta não vale para esta
    useEffect(() => {
        if (!raiz) return;
        let vale = true;
        pega<Pasta>(`arquivos?raiz=${encodeURIComponent(raiz)}&caminho=${encodeURIComponent(caminho)}`).then((d) => { if (vale) setLida({ chave, d }); }, (e: Error) => { if (vale) setLida({ chave, erro: e.message }); });
        return () => { vale = false; };
    }, [raiz, caminho, chave, vez]);
    // Sair da tela com edição não salva (em qualquer aba): o roteador (App) devolve o endereço e pergunta por aqui.
    useEffect(() => {
        if (!algumSujo) return;
        saida.de = window.location.hash;
        saida.pede = async (destino) => { if (await confirma(DESCARTAR)) { saida.pede = null; window.location.hash = destino; } };
        return () => { saida.pede = null; };
    }, [algumSujo]);
    // Ctrl+P abre o "abrir rápido" (o navegador imprimiria a página); Esc fecha a aba que só está sendo lida
    useEffect(() => {
        const f = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') { e.preventDefault(); setRapido(true); }
        };
        window.addEventListener('keydown', f, true); return () => window.removeEventListener('keydown', f, true);
    }, []);
    const muda = (id: string, p: Partial<Aba>) => setAbas((l) => l.map((a) => (a.id === id ? { ...a, ...p } : a)));
    const le = (id: string, r: string, c: string) => pega<Arquivo>(`arquivo?raiz=${encodeURIComponent(r)}&caminho=${encodeURIComponent(c)}`)
        .then((d) => setAbas((l) => l.map((a) => (a.id === id ? { ...a, d, erro: undefined, lendo: false, versao: a.versao + 1 } : a))), (e: Error) => muda(id, { erro: e.message, lendo: false }));
    /** Abre o arquivo numa aba (ou vai para a aba dele, se já estiver aberto). */
    const abre = (c: string) => {
        const id = `${raiz}\n${c}`; setRecusa(null); setAtiva(id);
        if (abas.some((a) => a.id === id)) return;
        setAbas((l) => (l.some((a) => a.id === id) ? l : [...l, { id, raiz, caminho: c, lendo: true, edita: null, versao: 0 }]));
        void le(id, raiz, c);
    };
    const tira = (id: string) => { estadosEditor.current.delete(id); setAbas((l) => { const i = l.findIndex((a) => a.id === id), resto = l.filter((a) => a.id !== id); setAtiva((at) => (at === id ? (resto[Math.min(i, resto.length - 1)]?.id ?? null) : at)); return resto; }); };
    /** Fechar a aba pergunta antes, se houver mudança não salva nela. */
    const fecha = async (id: string) => { if (suja(abas.find((a) => a.id === id)) && !(await confirma(DESCARTAR))) return; tira(id); };
    const entra = (c: string) => { setCaminho(c); setBusca(null); setQ(''); };
    const procura = () => {
        const t = q.trim(); if (t.length < 2) return;
        setBusca({ q: t, lendo: true });
        pega<Busca>(`arquivos/busca?raiz=${encodeURIComponent(raiz)}&caminho=${encodeURIComponent(caminho)}&q=${encodeURIComponent(t)}&limite=100${conteudo ? '&conteudo=1' : ''}`).then((d) => setBusca({ q: t, d }), (e: Error) => setBusca({ q: t, erro: e.message }));
    };
    const partes = caminho ? caminho.split('/') : [], junta = (base: string, nome: string) => (base ? `${base}/${nome}` : nome);
    const linha = 'k-rowline w-full text-left flex items-center gap-2.5 px-3.5 py-2 min-h-[40px] hover:bg-koema-line/[0.04]';

    // ── escrita: onde pode, por que não pode, e as quatro ações (todas com a confirmação do servidor)
    const liberadas = esc.dado?.raizes ?? [], raizDe = (abs?: string) => liberadas.find((r) => !!abs && (abs === r || abs.startsWith(`${r}/`)));
    const semEscrita = (abs?: string) => (!esc.dado ? (esc.carregando ? 'Verificando se a escrita está liberada…' : 'Sem resposta do serviço local: não dá para saber se a escrita está liberada.')
        : !esc.dado.escrita ? 'Esta instância é só de leitura: editar, criar, mover e lixeira ficam desligados.'
            : !liberadas.length ? 'Escrita desligada: nenhuma pasta foi liberada para escrita neste serviço (a variável KOEMA_UI_RAIZES_ESCRITA está vazia). Liberar uma pasta é decisão sua, na configuração do serviço; esta tela não muda isso.'
                : !abs ? 'Abrindo a pasta…' : !raizDe(abs) ? `Esta pasta é só de leitura. Escrita liberada em: ${liberadas.map(casa).join(', ')}.` : null);
    const absPasta = pasta.d?.absoluto, semP = semEscrita(absPasta), pastaEhRaiz = !!absPasta && liberadas.includes(absPasta);
    const faz = async (rota: string, corpo: Record<string, unknown>, titulo: string, rotulo: string, perigo?: boolean) => {
        setRecusa(null);
        try { const r = await doisTempos<Feito>(`o2/arquivo/${rota}`, corpo, pergunta(titulo, rotulo, perigo)); if (!r) return null; setFeitos((f) => [r, ...f].slice(0, 20)); setVez((v) => v + 1); return r; }
        catch (e) { setRecusa(erroLegivel(e)); avisa(`Não deu: ${erroLegivel(e)}.`, true); return null; }
    };
    const pedeNome = (titulo: string, frase: string, exemplo: string) => confirma({ titulo, linhas: [frase], rotulo: 'Continuar', comTexto: exemplo });
    const cria = async (nova: boolean) => {
        const nome = await pedeNome(nova ? 'Nova pasta' : 'Novo arquivo', `Nome ${nova ? 'da pasta' : 'do arquivo'}, dentro de ${casa(absPasta)}.`, nova ? 'nome-da-pasta' : 'nome.md');
        if (typeof nome !== 'string') return;
        if (/[/\\]/.test(nome)) return avisa('O nome não pode ter barra: o item é criado dentro da pasta aberta.', true);
        if (await faz('criar', nova ? { caminho: `${absPasta}/${nome}`, pasta: true } : { caminho: `${absPasta}/${nome}`, conteudo: '' }, nova ? 'Criar a pasta?' : 'Criar o arquivo?', 'Criar')) { avisa(nova ? 'Pasta criada.' : 'Arquivo criado.'); if (!nova) abre(junta(caminho, nome)); }
    };
    const depois = (ehPasta: boolean) => (ehPasta ? entra(partes.slice(0, -1).join('/')) : aberto && tira(aberto.id)); // o item saiu do lugar: a tela sai de cima dele
    const move = async (abs: string, ehPasta: boolean) => {
        const base = raizDe(abs)!, para = await pedeNome(ehPasta ? 'Mover ou renomear a pasta' : 'Mover ou renomear o arquivo', `Só um nome troca o nome no mesmo lugar. Com barra, é o caminho novo a partir de ${casa(base)}.`, 'novo-nome ou pasta/novo-nome');
        if (typeof para !== 'string') return;
        const destino = para.includes('/') ? `${base}/${para.replace(/^\/+/, '')}` : `${abs.slice(0, abs.lastIndexOf('/'))}/${para}`;
        if (await faz('mover', { de: abs, para: destino }, 'Mover?', 'Mover')) { avisa('Movido.'); depois(ehPasta); }
    };
    const joga = async (abs: string, ehPasta: boolean) => { if (await faz('lixeira', { caminho: abs }, 'Mandar para a lixeira?', 'Mandar para a lixeira', true)) { avisa('Foi para a lixeira. Dá para desfazer na lista de mudanças.'); depois(ehPasta); } };
    const salva = async () => {
        if (!aberto || !arq || !sujo) return;
        if (await faz('editar', { caminho: arq.absoluto, conteudo: edita, sha256_visto: arq.sha256 }, 'Salvar as mudanças?', 'Salvar')) { avisa('Salvo. A versão anterior ficou na lixeira.'); muda(aberto.id, { edita: null }); void le(aberto.id, aberto.raiz, aberto.caminho); }
    };
    /** Sai da edição da aba ativa (pergunta se houver mudança) e devolve o editor ao texto do disco. */
    const cancela = async () => { if (!aberto) return; if (sujo && !(await confirma(DESCARTAR))) return; muda(aberto.id, { edita: null, versao: aberto.versao + 1 }); };
    const desfaz = async (f: Feito) => {
        try { if (!(await doisTempos(f.desfazer!.rota.replace('/api/k/', ''), f.desfazer!.corpo, pergunta('Desfazer?', 'Desfazer')))) return; }
        catch (e) { return avisa(`Não deu para desfazer: ${erroLegivel(e)}.`, true); }
        setFeitos((l) => l.filter((x) => x !== f)); setVez((v) => v + 1); avisa('Desfeito.');
        abas.filter((a) => !suja(a)).forEach((a) => { muda(a.id, { edita: null }); void le(a.id, a.raiz, a.caminho); }); // o disco mudou: as abas sem edição releem
    };
    const feito = (f: Feito, i: number) => <p key={i} className="flex items-start gap-2 py-1"><span className="min-w-0 flex-1 break-all text-koema-muted">{f.feito.replace(/\/home\/[^/\s]+/g, '~')}</span>
        {f.desfazer && <button className="k-btn k-btn-sm shrink-0" onClick={() => void desfaz(f)}>Desfazer</button>}</p>;
    /** Leva o arquivo para a conversa: o caminho entra citado no campo de mensagem (a Koema lê o arquivo quando você enviar). */
    const levaAConversa = (abs: string) => { rascunha(`Sobre o arquivo ${abs}: `); window.location.assign('#/conversa'); };

    if (!raizes.dado) return raizes.carregando ? <p role="status" className="p-4 text-koema-muted">Lendo as pastas liberadas…</p> : <div className="k-card"><Vazio erro titulo="Sem resposta do serviço local" sub="Não deu para ler a lista de pastas liberadas." acao={<button className="k-btn" onClick={raizes.denovo}>Tentar de novo</button>} /></div>;
    if (!r0) return <div className="k-card"><Vazio titulo="Nenhuma pasta liberada" sub="Nenhuma pasta disponível para leitura. A configuração de pastas ainda é feita no serviço; o atalho abre Serviços e registros." acao={<a className="k-btn k-btn-primary" href="#/config/sistema">Configurar pastas</a>} /></div>;
    const nomeAberto = aberto?.caminho.split('/').at(-1) || '', md = /\.(md|markdown)$/i.test(nomeAberto), previa = tipoPrevia(nomeAberto);
    const semA = arq ? semEscrita(arq.absoluto) : null; // mexer no arquivo aberto (mover, lixeira)
    const semEditar = !arq ? null : semA || (arq.binario ? 'Arquivo que não é texto não é editado aqui.' : arq.cortado ? 'O arquivo passa de 512 KB: abre só o começo, então não é editado aqui.'
        : arq.mascarado ? 'Há um segredo mascarado neste texto: salvar gravaria a máscara no lugar dele, então a edição fica desligada.' : null);
    // o que aparece no corpo: prévia (imagem, PDF, tabela do CSV, Markdown formatado) ou o editor (sempre que edita, ou em "ver o texto")
    const comEditor = !!arq && !arq.binario && (edita !== null || aberto?.cru || (!md && previa !== 'csv'));
    return (
        <div className="grid gap-4 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(300px,400px)_minmax(0,1fr)] lg:h-full lg:min-h-0">
            {conversa.id && <PresencaArquivo sessao={conversa.id} pasta={`${raiz}/${caminho}`} arquivo={aberto ? `${aberto.raiz}/${aberto.caminho}` : undefined} />}
            {rapido && <AbrirRapido raiz={raiz} abre={abre} fecha={() => setRapido(false)} />}
            <div className={`flex-col min-h-0 min-w-0 gap-2.5 ${aberto ? 'hidden lg:flex' : 'flex'}`}>
                <form className="flex items-center gap-2 px-3.5 h-10 shrink-0 rounded-full border border-koema-line/[0.14] bg-koema-surface focus-within:border-koema-accent/50" onSubmit={(e) => { e.preventDefault(); procura(); }}>
                    <Search size={15} className="text-koema-faint shrink-0" />
                    <input type="search" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setBusca(null); }} maxLength={100} placeholder={`Buscar em ${caminho ? partes.at(-1) : raiz}`} aria-label="Buscar arquivos" className="flex-1 min-w-0 bg-transparent outline-none text-koema-text placeholder:text-koema-faint" />
                    <label className="shrink-0 flex items-center gap-1.5 text-k-xs text-koema-muted" title="Procura também dentro dos arquivos de texto (mais lento)"><input type="checkbox" checked={conteudo} onChange={(e) => setConteudo(e.target.checked)} />no conteúdo</label>
                </form>
                <nav aria-label="Pasta atual" className="flex flex-wrap items-center gap-x-0.5 px-1 text-k-sm text-koema-muted">
                    {(raizes.dado.raizes.filter((x) => x.existe).length > 1 ? raizes.dado.raizes.filter((x) => x.existe).map((x) => x.nome) : [raiz]).map((n) =>
                        <button key={n} onClick={() => { setRaiz(n); entra(''); }} className={`px-1.5 py-0.5 rounded-k-sm hover:bg-koema-line/[0.06] ${n === raiz ? 'text-koema-text font-medium' : ''}`}>{n}</button>)}
                    {partes.map((p, i) => <span key={i} className="flex items-center min-w-0"><ChevronRight size={12} className="shrink-0 text-koema-faint" />
                        <button onClick={() => entra(partes.slice(0, i + 1).join('/'))} className={`px-1.5 py-0.5 rounded-k-sm hover:bg-koema-line/[0.06] truncate max-w-[180px] ${i === partes.length - 1 ? 'text-koema-text font-medium' : ''}`}>{p}</button></span>)}
                </nav>
                <div data-acoes-pasta className="flex flex-wrap items-center gap-2 px-1">
                    <button className="k-btn k-btn-sm" data-abrir-rapido-botao title="Abrir um arquivo pelo nome (Ctrl P)" onClick={() => setRapido(true)}>Abrir rápido</button>
                    <button className="k-btn k-btn-sm" disabled={!!semP} onClick={() => cria(false)}>Novo arquivo</button>
                    <button className="k-btn k-btn-sm" disabled={!!semP} onClick={() => cria(true)}>Nova pasta</button>
                    {caminho && <><button className="k-btn k-btn-sm" disabled={!!semP || pastaEhRaiz} onClick={() => void move(absPasta!, true)}>Mover esta pasta</button>
                        <button className="k-btn k-btn-sm k-btn-danger" disabled={!!semP || pastaEhRaiz} onClick={() => void joga(absPasta!, true)}>Pasta para a lixeira</button></>}
                </div>
                {!aberto && abas.length > 0 && <button data-voltar-abas className="k-btn k-btn-sm self-start" onClick={() => setAtiva(abas.at(-1)!.id)}>Voltar a {abas.at(-1)!.caminho.split('/').at(-1)}{abas.length > 1 ? ` (${abas.length} abertos)` : ''}</button>}
                {recusa && !aberto && <Recusa texto={recusa} fecha={() => setRecusa(null)} />}
                <div className="k-card overflow-y-auto lg:flex-1 lg:min-h-0 max-h-[70vh] lg:max-h-none">
                    {busca ? (busca.lendo ? <Vazio titulo="Buscando…" sub={conteudo ? 'Procurar dentro dos arquivos pode levar alguns segundos.' : undefined} /> : busca.erro ? <Vazio erro titulo="A busca não respondeu" sub={busca.erro} acao={<button className="k-btn" onClick={procura}>Tentar novamente</button>} />
                        : <>
                            <p className="px-3.5 py-2 k-meta flex items-center gap-2" role="status"><span className="flex-1">{plural(busca.d!.resultados.length, 'resultado', 'resultados')} para “{busca.q}” · {num(busca.d!.visitados)} arquivos olhados{busca.d!.parou ? ` · busca incompleta (${busca.d!.parou}): entre numa pasta para buscar só nela` : ''}</span>
                                <button className="k-btn k-btn-sm k-btn-ghost" onClick={() => { setBusca(null); setQ(''); }}>Limpar</button></p>
                            {busca.d!.resultados.length === 0 ? <Vazio titulo="Nada encontrado" sub="Tente outra palavra, ou marque “no conteúdo” para procurar dentro dos arquivos." />
                                : busca.d!.resultados.map((a, i) => <button key={i} className={`${linha} !items-start`} onClick={() => (a.tipo === 'pasta' ? entra(a.caminho) : abre(a.caminho))}>
                                    {a.tipo === 'pasta' ? <Folder size={15} className="mt-0.5 shrink-0 text-koema-muted" /> : <FileText size={15} className="mt-0.5 shrink-0 text-koema-muted" />}
                                    <span className="min-w-0 flex-1"><span className="block text-koema-text break-all">{a.caminho}</span>
                                        {a.trecho && <span className="block text-k-sm text-koema-muted k-clamp2 break-words">linha {a.linha}: {a.trecho}</span>}</span>
                                </button>)}
                        </>)
                        : pasta.lendo ? <Vazio titulo="Abrindo a pasta…" /> : pasta.erro ? <Vazio erro titulo="Não deu para abrir a pasta" sub={pasta.erro} acao={<button className="k-btn" onClick={() => setVez((v) => v + 1)}>Tentar novamente</button>} />
                            : pasta.d!.entradas.length === 0 ? <Vazio titulo="Pasta vazia" />
                                : <>{pasta.d!.entradas.map((e) => e.bloqueado
                                    ? <div key={e.nome} className={`${linha} hover:!bg-transparent`} title="Arquivo protegido: o app não abre arquivos de senha e chave"><Lock size={15} className="shrink-0 text-koema-faint" /><span className="min-w-0 flex-1 truncate text-koema-faint">{e.nome}</span><span className="k-meta">protegido</span></div>
                                    // arquivo (não pasta) pode ser arrastado: solta na faixa "levar à conversa", que aparece durante o arrasto
                                    : <button key={e.nome} draggable={e.tipo !== 'pasta'} data-entrada={e.nome}
                                        onDragStart={(ev) => { const abs = `${pasta.d!.absoluto}/${e.nome}`; ev.dataTransfer.setData(TIPO_ARRASTO, abs); ev.dataTransfer.setData('text/plain', abs); ev.dataTransfer.effectAllowed = 'copy'; setArrasto(abs); }} onDragEnd={() => setArrasto(null)}
                                        className={`${linha} ${aberto?.id === `${raiz}\n${junta(caminho, e.nome)}` ? 'bg-koema-line/[0.07]' : ''}`} onClick={() => (e.tipo === 'pasta' ? entra(junta(caminho, e.nome)) : abre(junta(caminho, e.nome)))}>
                                        {e.tipo === 'pasta' ? <Folder size={15} className="shrink-0 text-koema-muted" /> : <FileText size={15} className="shrink-0 text-koema-muted" />}
                                        <span className="min-w-0 flex-1 truncate text-koema-text">{e.nome}</span>
                                        <span className="k-meta whitespace-nowrap">{e.tipo === 'pasta' ? '' : `${bytes(e.tamanho)} · `}{e.modificado ? ha(e.modificado) : ''}</span>
                                    </button>)}
                                    {pasta.d!.cortado && <p className="px-3.5 py-2 k-meta">Mostrando {num(pasta.d!.entradas.length)} de {num(pasta.d!.total)} itens. Use a busca para achar o resto.</p>}</>}
                </div>
                {arrasto && <div data-soltar-conversa role="region" aria-label="Soltar para levar à conversa" className="shrink-0 flex items-center justify-center gap-2 h-14 rounded-k-lg border-2 border-dashed border-koema-accent/50 bg-koema-accent/[0.06] text-k-sm text-koema-text"
                    onDragOver={(ev) => { if (ev.dataTransfer.types.includes(TIPO_ARRASTO)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; } }}
                    onDrop={(ev) => { const abs = ev.dataTransfer.getData(TIPO_ARRASTO); if (!abs) return; ev.preventDefault(); setArrasto(null); levaAConversa(abs); }}>
                    <MessageSquare size={15} aria-hidden />Solte aqui para levar à conversa</div>}
                {feitos.length > 0 && <div data-feitos className="k-card shrink-0 px-3.5 py-1.5 text-k-sm">
                    {feito(feitos[0], 0)}
                    {feitos.length > 1 && <Detalhe rotulo={feitos.length === 2 ? 'Ver a mudança anterior' : `Ver as ${feitos.length - 1} mudanças anteriores`}>{feitos.slice(1).map((f, i) => feito(f, i + 1))}</Detalhe>}
                </div>}
                <p className="k-meta px-1 max-w-prose whitespace-normal [word-break:normal] [overflow-wrap:normal]" data-escrita={semP ? 'nao' : 'sim'}>Leitura dentro de: {raizes.dado.raizes.filter((x) => x.existe).map((x) => x.nome).join(', ')}. {semP ?? 'Escrita liberada nesta pasta: cada mudança pede confirmação e nada é apagado (o que sai vai para a lixeira da própria pasta, .koema-lixeira).'}</p>
            </div>
            {aberto ? <article aria-label={`Arquivo ${aberto.caminho}`} className="k-card flex flex-col min-w-0 min-h-[320px] lg:min-h-0" onKeyDown={(e) => { if (e.key === 'Escape' && edita === null && !e.defaultPrevented && !(e.target as HTMLElement).closest('.cm-panels')) void fecha(aberto.id); }}>
                {/* abas: um arquivo por aba; o ponto marca mudança não salva; fechar pergunta se houver */}
                <div role="tablist" aria-label="Arquivos abertos" className="flex items-stretch overflow-x-auto border-b border-koema-line/10">
                    {/* janela estreita: a lista de pastas fica atrás do arquivo; este botão volta a ela sem fechar as abas */}
                    <button className="lg:hidden shrink-0 h-9 px-3 border-r border-koema-line/10 text-k-sm text-koema-accent" onClick={() => setAtiva(null)}>Pastas</button>
                    {abas.map((a) => { const n = a.caminho.split('/').at(-1), s = suja(a); return <span key={a.id} data-aba={n} data-suja={s || undefined} className={`shrink-0 max-w-[220px] inline-flex items-center border-r border-koema-line/10 ${a.id === ativa ? 'bg-koema-line/[0.07]' : 'hover:bg-koema-line/[0.04]'}`}>
                        <button role="tab" aria-selected={a.id === ativa} title={`${a.raiz}/${a.caminho}${s ? ' · mudanças não salvas' : ''}`} onClick={() => setAtiva(a.id)} className={`min-w-0 h-9 pl-3 pr-1 flex items-center gap-1.5 text-k-sm ${a.id === ativa ? 'text-koema-text font-medium' : 'text-koema-muted'}`}>
                            {s && <span aria-hidden className="w-2 h-2 shrink-0 rounded-full bg-koema-warn" />}<span className="truncate">{n}</span>{s && <span className="sr-only"> (não salvo)</span>}</button>
                        <button className="w-6 h-6 mr-1 shrink-0 rounded flex items-center justify-center text-koema-muted hover:text-koema-text hover:bg-koema-line/10" aria-label={`Fechar ${n}`} title={a.edita === null ? 'Fechar (Esc)' : 'Fechar'} onClick={() => void fecha(a.id)}><X size={13} /></button>
                    </span>; })}
                </div>
                {arq && <div data-acoes-arquivo className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-koema-line/10">
                    {edita === null ? <>
                        <button className="k-btn k-btn-sm" disabled={!!semEditar} onClick={() => muda(aberto.id, { edita: arq.texto || '' })}>Editar</button>
                        <button className="k-btn k-btn-sm" disabled={!!semA} onClick={() => move(arq.absoluto, false)}>Mover ou renomear</button>
                        <button className="k-btn k-btn-sm k-btn-danger" disabled={!!semA} onClick={() => joga(arq.absoluto, false)}>Lixeira</button>
                        {(md || previa === 'csv') && !arq.binario && <button className="k-btn k-btn-sm k-btn-ghost" aria-pressed={!!aberto.cru} onClick={() => muda(aberto.id, { cru: !aberto.cru })}>{aberto.cru ? (md ? 'Ver formatado' : 'Ver a tabela') : 'Ver o texto'}</button>}
                        <button className="k-btn k-btn-sm k-btn-ghost" data-levar-conversa title="O caminho do arquivo entra no campo de mensagem da conversa" onClick={() => levaAConversa(arq.absoluto)}><MessageSquare size={13} aria-hidden />Levar à conversa</button>
                        <span className="k-meta ml-auto whitespace-nowrap hidden sm:inline">{bytes(arq.tamanho)} · {ha(arq.modificado)}</span>
                        {/* o motivo geral já está sob a lista (à vista em janela larga); o que é só deste arquivo aparece sempre */}
                        {semEditar && <span className={`k-meta basis-full min-w-0 break-all ${semEditar === semP ? 'lg:hidden' : ''}`}>{semEditar}</span>}
                    </> : <>
                        <button className="k-btn k-btn-sm k-btn-primary" disabled={!sujo} title="Salvar (Ctrl S)" onClick={salva}>Salvar</button>
                        <button className="k-btn k-btn-sm" onClick={() => void cancela()}>Cancelar edição</button>
                        <span className="k-meta min-w-0 basis-full max-w-prose whitespace-normal [word-break:normal] [overflow-wrap:normal]" role="status">{sujo ? 'Mudanças não salvas.' : 'Sem mudanças.'} Salvar pede confirmação e guarda a versão anterior na lixeira. Ctrl F busca e substitui; Ctrl Z desfaz.</span>
                    </>}
                </div>}
                {recusa && <div className="px-4 pt-2"><Recusa texto={recusa} fecha={() => setRecusa(null)} /></div>}
                <div className="flex-1 min-h-0 overflow-auto flex flex-col">
                    {aberto.lendo ? <Vazio titulo="Abrindo…" /> : aberto.erro ? <Vazio erro titulo="Não deu para abrir" sub={aberto.erro} acao={<button className="k-btn" onClick={() => { muda(aberto.id, { lendo: true, erro: undefined }); void le(aberto.id, aberto.raiz, aberto.caminho); }}>Tentar novamente</button>} />
                        : previa === 'imagem' ? <PreviaImagem raiz={aberto.raiz} caminho={aberto.caminho} />
                            : previa === 'pdf' ? <PreviaPdf raiz={aberto.raiz} caminho={aberto.caminho} tamanho={arq!.tamanho} />
                                : arq!.binario ? <Vazio titulo="Este arquivo não é texto" sub={`${bytes(arq!.tamanho)}. O app mostra texto, imagem, CSV e PDF.`} />
                                    : comEditor ? <Suspense fallback={<pre tabIndex={0} className="px-4 py-3 font-mono text-k-sm text-koema-text whitespace-pre-wrap break-words select-text">{arq!.texto}</pre>}>
                                        <Editor key={aberto.id} estados={estadosEditor.current} id={aberto.id} nome={nomeAberto} valor={arq!.texto || ''} versao={aberto.versao} editavel={edita !== null} rotulo={`Conteúdo de ${nomeAberto}`} onMuda={(t) => { if (edita !== null) muda(aberto.id, { edita: t }); }} onSalvar={() => void salva()} /></Suspense>
                                        : previa === 'csv' ? <PreviaCsv texto={arq!.texto || ''} />
                                            : <div className="px-5 py-4"><Md className="max-w-[78ch]">{arq!.texto || ''}</Md></div>}
                </div>
                <footer className="px-4 py-2 border-t border-koema-line/10 k-meta break-all">{aberto.raiz}/{aberto.caminho}{arq?.cortado ? ' · mostrando só o começo (o arquivo passa de 512 KB)' : ''}</footer>
            </article> : <section className="hidden lg:flex items-center justify-center min-h-0 rounded-k-lg border border-dashed border-koema-line/20"><Vazio titulo="Escolha um arquivo" sub="Cada arquivo abre numa aba, com cores de sintaxe. Ctrl P abre pelo nome; imagem, CSV e PDF têm prévia; editar, mover e lixeira ficam no topo do arquivo aberto." /></section>}
        </div>
    );
}
