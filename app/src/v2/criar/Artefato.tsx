import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Code, Download, Eye, ExternalLink, FileDown, History, Link2, Lock, MessageSquare, Pin, PinOff, Save, Sparkles, Trash2, UploadCloud } from 'lucide-react';
import { comToken } from '../api';
import { ModeloCriar } from './ModeloCriar';
import type { Destino } from './ModeloCriar';
import { cliente } from './cliente';
import { limparPreenchimento, mensagemErro, pegarPreenchimento } from './modelo';
import { tratar } from './ponteArtefato';
import type { PedidoCartao } from './ponteArtefato';

interface ArtefatoLer {
    id: string;
    versao: number;
    html: string;
    nome: string;
    modelo?: Destino | string;
    base: string;
    csp?: string;
    sandbox?: string;
    preview_url?: string;
}

interface VersaoArtefato {
    versao: number;
    sha256?: string;
    bytes?: number;
}

interface ItemLista {
    id: string;
    nome: string;
    versao: number;
    atualizado_em?: string;
    fixado?: boolean;
    tipo?: string;
}

interface Permissao { capacidade: string; spec: { fontes?: string[] }; estado: 'pendente' | 'aprovada' | 'negada'; descricao: string }
interface CartaoAberto { chave: number; pedido: PedidoCartao; resolver: (v: boolean) => void }

interface Comentario { id: string; em: string; versao: number | null; autor: string; texto: string; estado: 'aberto' | 'resolvido' }

interface TipoArtefato { tipo: string; nome: string; descricao: string; exemplo: unknown }

const api = cliente(comToken);

function downloadBlob(nome: string, mime: string, dados: string | Uint8Array) {
    const blob = new Blob([dados instanceof Uint8Array ? new Uint8Array(dados) : dados], { type: mime });
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: nome }).click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function Artefato({ id }: { id: string | null }) {
    const pre = useRef(pegarPreenchimento('artefato'));
    const [nome, setNome] = useState(pre.current?.assunto || '');
    const [prompt, setPrompt] = useState(pre.current?.bruto || pre.current?.assunto || '');
    const [destino, setDestino] = useState('');
    const [erro, setErro] = useState('');
    const [aviso, setAviso] = useState('');
    const [ocupado, setOcupado] = useState(false);

    const [dado, setDado] = useState<ArtefatoLer | null>(null);
    const [versoes, setVersoes] = useState<VersaoArtefato[]>([]);
    const [base, setBase] = useState('');
    const [htmlEdit, setHtmlEdit] = useState('');
    const [modo, setModo] = useState<'visual' | 'codigo'>('visual');
    const [conversa, setConversa] = useState<{ papel: 'voce' | 'koema'; texto: string }[]>([]);
    const [pedido, setPedido] = useState('');
    const [lista, setLista] = useState<ItemLista[]>([]);
    const [mostrarHistorico, setMostrarHistorico] = useState(false);
    const [apagando, setApagando] = useState<string | null>(null);
    const [htmlPronto, setHtmlPronto] = useState('');
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const [permissoes, setPermissoes] = useState<Permissao[]>([]);
    const [mostrarPermissoes, setMostrarPermissoes] = useState(false);
    const [cartoes, setCartoes] = useState<CartaoAberto[]>([]);
    const [capArquivos, setCapArquivos] = useState(false);
    const [capPerguntar, setCapPerguntar] = useState(false);
    const [capDados, setCapDados] = useState('');
    const [comentarios, setComentarios] = useState<Comentario[]>([]);
    const [mostrarComentarios, setMostrarComentarios] = useState(false);
    const [novoComentario, setNovoComentario] = useState('');
    const [tipos, setTipos] = useState<TipoArtefato[]>([]);
    const [tipoSel, setTipoSel] = useState('');
    const [conteudoTxt, setConteudoTxt] = useState('');

    useEffect(() => { limparPreenchimento('artefato'); }, []);

    const carregar = useCallback(async (aid: string, versao?: number) => {
        setOcupado(true); setErro('');
        try {
            const q = `id=${encodeURIComponent(aid)}${versao ? `&versao=${versao}` : ''}`;
            const d = await api.ler<ArtefatoLer>(`d/artefatos/ler?${q}`);
            setDado(d);
            setBase(d.base);
            setHtmlEdit(d.html || '');
            if (!d.html && !versao) {
                const releitura = await api.ler<ArtefatoLer>(`d/artefatos/ler?id=${encodeURIComponent(aid)}`);
                setHtmlEdit(releitura.html || '');
                setBase(releitura.base);
            }
            const v = await api.ler<{ versoes: VersaoArtefato[] }>(`d/artefatos/versoes?id=${encodeURIComponent(aid)}`);
            setVersoes(v.versoes || []);
            const cm = await api.ler<{ comentarios: Comentario[] }>(`d/artefatos/comentarios?id=${encodeURIComponent(aid)}`);
            setComentarios(cm.comentarios || []);
            const pm = await api.ler<{ declaradas: Permissao[] }>(`d/artefatos/capacidades?id=${encodeURIComponent(aid)}`);
            setPermissoes(pm.declaradas || []);
        } catch (e) {
            setErro(mensagemErro(e));
        } finally {
            setOcupado(false);
        }
    }, []);

    const carregarLista = useCallback(async () => {
        try {
            const r = await api.ler<{ itens: ItemLista[] }>('d/artefatos/listar');
            setLista(r.itens || []);
        } catch (e) {
            setErro(mensagemErro(e));
        }
    }, []);

    useEffect(() => {
        if (id) void carregar(id);
        else void carregarLista();
    }, [id, carregar, carregarLista]);

    useEffect(() => {
        if (id) return;
        api.ler<{ tipos: TipoArtefato[] }>('d/artefatos/tipos').then((r) => {
            const lista = (r.tipos || []).filter((t) => t.tipo !== 'pagina');
            setTipos(lista);
            if (lista[0]) { setTipoSel((a) => a || lista[0].tipo); setConteudoTxt((a) => a || JSON.stringify(lista[0].exemplo, null, 2)); }
        }).catch((e) => setErro(mensagemErro(e)));
    }, [id]);

    const gerar = async () => {
        if (prompt.trim().length < 3) return;
        setOcupado(true); setErro(''); setAviso('Gerando artefato…');
        try {
            const destinoObj = destino ? JSON.parse(destino) as Destino : undefined;
            const r = await api.enviar<{ id: string; versao: number; html?: string }>('d/artefatos/gerar', {
                prompt: prompt.trim(),
                nome: nome.trim() || 'Artefato interativo',
                destino: destinoObj
            });
            window.location.hash = `#/criar/artefato/${encodeURIComponent(r.id)}`;
        } catch (e) {
            setErro(mensagemErro(e)); setAviso('');
        } finally {
            setOcupado(false);
        }
    };

    const pedirRevisao = async () => {
        if (!dado || pedido.trim().length < 3) return;
        setOcupado(true); setErro('');
        const texto = pedido.trim();
        setConversa((c) => [...c, { papel: 'voce', texto }]);
        try {
            const r = await api.enviar<{ versao: number; html?: string }>('d/artefatos/pedir', {
                id: dado.id,
                prompt: texto,
                base
            });
            setConversa((c) => [...c, { papel: 'koema', texto: `Versão ${r.versao} gerada.` }]);
            setPedido('');
            await carregar(dado.id, r.versao);
        } catch (e) {
            setErro(mensagemErro(e));
        } finally {
            setOcupado(false);
        }
    };

    const salvarEdicao = async () => {
        if (!dado) return;
        setOcupado(true); setErro('');
        try {
            const r = await api.enviar<{ versao: number }>('d/artefatos/salvar', {
                id: dado.id,
                html: htmlEdit,
                base
            });
            setAviso(`Salvo como versão ${r.versao}.`);
            await carregar(dado.id, r.versao);
        } catch (e) {
            setErro(mensagemErro(e));
        } finally {
            setOcupado(false);
        }
    };

    const restaurarVersao = async (v: number) => {
        if (!dado || ocupado) return;
        if (!window.confirm(`Restaurar versão ${v} como nova gravação?`)) return;
        setOcupado(true); setErro('');
        try {
            const antigo = await api.ler<ArtefatoLer>(`d/artefatos/ler?id=${encodeURIComponent(dado.id)}&versao=${v}`);
            const r = await api.enviar<{ versao: number }>('d/artefatos/salvar', {
                id: dado.id,
                html: antigo.html,
                base
            });
            setAviso(`Versão ${v} restaurada como nova versão ${r.versao}.`);
            await carregar(dado.id, r.versao);
        } catch (e) {
            setErro(mensagemErro(e));
        } finally {
            setOcupado(false);
        }
    };

    const urlDe = (aid: string) => `/api/k/d/artefatos/p/${encodeURIComponent(aid)}`;
    const copiarLink = (aid: string) => navigator.clipboard.writeText(`${window.location.origin}${urlDe(aid)}`).then(() => setAviso('Link estável copiado.'), () => setErro('Não deu para copiar; abra o link e copie o endereço.'));
    const fixar = async (aid: string, fixado: boolean) => {
        setErro('');
        try { await api.enviar('d/artefatos/fixar', { id: aid, fixado }); await carregarLista(); } catch (e) { setErro(mensagemErro(e)); }
    };
    const apagar = async (aid: string) => {
        setErro('');
        try { await api.enviar('d/artefatos/apagar', { id: aid, confirmar: aid }); setApagando(null); setAviso('Artefato movido para a lixeira.'); await carregarLista(); } catch (e) { setErro(mensagemErro(e)); }
    };
    // Cartão: capacidade pendente espera aqui a decisão do dono (a página fica aguardando); vários pedidos da mesma capacidade compartilham o mesmo cartão.
    const aprovar = useCallback((pedido: PedidoCartao) => new Promise<boolean>((resolver) => setCartoes((c) => [...c, { chave: Date.now() + Math.random(), pedido, resolver }])), []);
    const decidirCartao = async (c: CartaoAberto, permitir: boolean) => {
        if (!dado) return;
        setErro('');
        try {
            await api.enviar('d/artefatos/capacidade', { id: dado.id, capacidade: c.pedido.capacidade, decisao: permitir ? 'permitir' : 'negar', spec: c.pedido.spec });
            setCartoes((l) => { l.filter((x) => x.pedido.capacidade === c.pedido.capacidade).forEach((x) => x.resolver(permitir)); return l.filter((x) => x.pedido.capacidade !== c.pedido.capacidade); });
            const pm = await api.ler<{ declaradas: Permissao[] }>(`d/artefatos/capacidades?id=${encodeURIComponent(dado.id)}`); setPermissoes(pm.declaradas || []);
        } catch (e) {
            // 409 = a declaração mudou depois que o cartão abriu: fecha o cartão VELHO (a página recebe "não aprovado"), nada é negado em nome da declaração nova, e o próximo pedido abre cartão novo
            if (/declaração mudou/i.test(mensagemErro(e))) { setCartoes((l) => { l.filter((x) => x.pedido.capacidade === c.pedido.capacidade).forEach((x) => x.resolver(false)); return l.filter((x) => x.pedido.capacidade !== c.pedido.capacidade); }); try { const pm = await api.ler<{ declaradas: Permissao[] }>(`d/artefatos/capacidades?id=${encodeURIComponent(dado.id)}`); setPermissoes(pm.declaradas || []); } catch { /* o erro abaixo já avisa */ } }
            setErro(mensagemErro(e));
        }
    };
    const mudarPermissao = async (capacidade: string, permitir: boolean, spec?: unknown) => {
        if (!dado) return;
        setErro('');
        try { await api.enviar('d/artefatos/capacidade', { id: dado.id, capacidade, decisao: permitir ? 'permitir' : 'negar', spec }); const pm = await api.ler<{ declaradas: Permissao[] }>(`d/artefatos/capacidades?id=${encodeURIComponent(dado.id)}`); setPermissoes(pm.declaradas || []); } catch (e) { setErro(mensagemErro(e)); }
    };
    // Ponte: a página (iframe) pede banco por postMessage; só responde ao iframe DESTE visualizador, sempre com o id do artefato aberto.
    useEffect(() => {
        if (!dado) return undefined;
        const ouvir = (e: MessageEvent) => {
            if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
            const alvo = e.source as Window;
            const inicio = Date.now(); // o runtime da página desiste em 8 s: pedido velho não executa depois
            void tratar(dado.id, e.data, api, { aprovar, aindaVale: () => Date.now() - inicio < 8000 }).then((r) => { if (r) alvo.postMessage({ koema: 2, ...r }, '*'); });
        };
        window.addEventListener('message', ouvir);
        return () => window.removeEventListener('message', ouvir);
    }, [dado, aprovar]);

    const comentar = async () => {
        if (!dado || !novoComentario.trim()) return;
        setErro('');
        try { await api.enviar('d/artefatos/comentar', { id: dado.id, texto: novoComentario.trim(), versao: dado.versao }); setNovoComentario(''); const cm = await api.ler<{ comentarios: Comentario[] }>(`d/artefatos/comentarios?id=${encodeURIComponent(dado.id)}`); setComentarios(cm.comentarios || []); } catch (e) { setErro(mensagemErro(e)); }
    };
    const acaoComentario = async (cid: string, acao: 'resolver' | 'reabrir' | 'apagar') => {
        if (!dado) return;
        setErro('');
        try { await api.enviar('d/artefatos/comentario', { id: dado.id, comentario: cid, acao }); const cm = await api.ler<{ comentarios: Comentario[] }>(`d/artefatos/comentarios?id=${encodeURIComponent(dado.id)}`); setComentarios(cm.comentarios || []); } catch (e) { setErro(mensagemErro(e)); }
    };
    const escolherTipo = (t: string) => { setTipoSel(t); setConteudoTxt(JSON.stringify(tipos.find((x) => x.tipo === t)?.exemplo ?? {}, null, 2)); };
    const criarDoTipo = async () => {
        let conteudo: unknown;
        try { conteudo = JSON.parse(conteudoTxt); } catch { setErro('O conteúdo não é um JSON válido: confira vírgulas e aspas.'); return; }
        setOcupado(true); setErro('');
        try {
            const r = await api.enviar<{ id: string }>('d/artefatos/publicar', { tipo: tipoSel, nome: nome.trim() || (tipos.find((x) => x.tipo === tipoSel)?.nome ?? 'Artefato'), conteudo });
            window.location.hash = `#/criar/artefato/${encodeURIComponent(r.id)}`;
        } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); }
    };
    const publicarPronto = async () => {
        if (!htmlPronto.trim()) return;
        setOcupado(true); setErro('');
        try {
            const capacidades: Record<string, unknown> = {};
            if (capArquivos) capacidades.arquivos = {};
            if (capPerguntar) capacidades.perguntar = {};
            if (capDados.trim()) capacidades.dados = { fontes: capDados.split(/[\s,]+/).filter(Boolean) };
            const r = await api.enviar<{ id: string }>('d/artefatos/publicar', { nome: nome.trim() || 'Página publicada', html: htmlPronto, ...(Object.keys(capacidades).length ? { capacidades } : {}) });
            window.location.hash = `#/criar/artefato/${encodeURIComponent(r.id)}`;
        } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); }
    };

    const exportar = async (formato: 'html' | 'zip') => {
        if (!dado) return;
        setOcupado(true); setErro('');
        try {
            const r = await api.enviar<{ html?: string; zip_base64?: string; nome: string; mime: string }>('d/artefatos/exportar', {
                id: dado.id,
                versao: dado.versao,
                formato
            });
            if (formato === 'html' && r.html) downloadBlob(r.nome, r.mime, r.html);
            else if (formato === 'zip' && r.zip_base64) {
                const bin = Uint8Array.from(atob(r.zip_base64), (c) => c.charCodeAt(0));
                downloadBlob(r.nome, r.mime, bin);
            }
        } catch (e) {
            setErro(mensagemErro(e));
        } finally {
            setOcupado(false);
        }
    };

    if (!id) {
        return <section className="criar criar-modulo" aria-label="Novo artefato interativo">
            <header className="cm-topo"><a className="k-icone" href="#/criar" aria-label="Voltar ao Criar"><ArrowLeft size={18} /></a><div><span className="criar-sobretitulo">Artefato interativo</span><h2>Novo protótipo</h2></div></header>
            <div className="cm-coluna">
                <label className="cm-campo">Nome do artefato<input value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} placeholder="Calculadora de juros, Filtro de dados…" /></label>
                <label className="cm-campo">O que este artefato deve fazer?<textarea rows={5} value={prompt} maxLength={4000} onChange={(e) => setPrompt(e.target.value)} placeholder="Descreva a interação, os dados e o comportamento esperado." /></label>
                <ModeloCriar valor={destino} mudar={setDestino} />
                {erro && <p role="alert" className="criar-erro">{erro}</p>}
                {aviso && <p role="status" className="cm-aviso">{aviso}</p>}
                <button className="k-btn k-btn-primary self-start" disabled={ocupado || prompt.trim().length < 3} onClick={() => void gerar()}><Sparkles size={14} />{ocupado ? 'Gerando…' : 'Gerar artefato'}</button>
                <div className="cm-grupo" data-tipos><legend>Criar a partir de um tipo</legend>
                    <label className="cm-campo">Tipo<select value={tipoSel} onChange={(e) => escolherTipo(e.target.value)}>{tipos.map((t) => <option key={t.tipo} value={t.tipo}>{t.nome}</option>)}</select></label>
                    {tipoSel && <p className="k-meta">{tipos.find((t) => t.tipo === tipoSel)?.descricao}</p>}
                    <label className="cm-campo">Conteúdo (JSON)<textarea rows={8} spellCheck={false} value={conteudoTxt} onChange={(e) => setConteudoTxt(e.target.value)} /></label>
                    <button className="k-btn k-btn-sm self-start" disabled={ocupado || !tipoSel || !conteudoTxt.trim()} onClick={() => void criarDoTipo()}><Sparkles size={14} />Criar a partir do tipo</button>
                </div>
                <div className="cm-grupo"><legend>Publicar HTML pronto</legend>
                    <label className="cm-campo">HTML da página<textarea rows={4} value={htmlPronto} onChange={(e) => setHtmlPronto(e.target.value)} placeholder="Cole aqui o HTML de uma página já pronta; o nome vem do campo acima." /></label>
                    <fieldset className="cm-campo" data-declarar><legend className="k-meta">A página poderá pedir (cada uma só funciona depois de você permitir no cartão)</legend>
                        <label className="cm-linha"><input type="checkbox" checked={capArquivos} onChange={(e) => setCapArquivos(e.target.checked)} />Guardar arquivos</label>
                        <label className="cm-linha"><input type="checkbox" checked={capPerguntar} onChange={(e) => setCapPerguntar(e.target.checked)} />Perguntar à Koema</label>
                        <label className="cm-campo">Ler dados de outros artefatos (artefato:id/coleção, separados por espaço)<input value={capDados} onChange={(e) => setCapDados(e.target.value)} placeholder="artefato:20261129-tarefas/tarefas" /></label>
                    </fieldset>
                    <button className="k-btn k-btn-sm self-start" disabled={ocupado || !htmlPronto.trim()} onClick={() => void publicarPronto()}><UploadCloud size={14} />Publicar</button>
                </div>
                <div className="cm-grupo" data-galeria><legend>Meus artefatos</legend>
                    {lista.length === 0 ? <p className="k-meta">Nenhum artefato publicado ainda.</p> : <ul className="cm-anexos">{lista.map((l) => <li key={l.id} data-artefato={l.id}>
                        <span className="inline-flex items-center gap-1.5">{l.fixado ? <Pin size={13} aria-label="Fixado" /> : null}{l.nome} · v{l.versao}{l.tipo && l.tipo !== 'pagina' ? <span className="k-meta" data-tipo-artefato>{tipos.find((t) => t.tipo === l.tipo)?.nome ?? l.tipo}</span> : null}</span>
                        <span className="cm-linha">
                            <a className="k-btn k-btn-sm" href={`#/criar/artefato/${encodeURIComponent(l.id)}`}>Abrir</a>
                            <a className="k-btn k-btn-sm" href={urlDe(l.id)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} />Link</a>
                            <button className="k-btn k-btn-sm" onClick={() => void copiarLink(l.id)}><Link2 size={13} />Copiar link</button>
                            <button className="k-btn k-btn-sm" onClick={() => void fixar(l.id, !l.fixado)}>{l.fixado ? <PinOff size={13} /> : <Pin size={13} />}{l.fixado ? 'Desafixar' : 'Fixar'}</button>
                            {apagando === l.id
                                ? <><button className="k-btn k-btn-sm" data-confirmar-apagar onClick={() => void apagar(l.id)}>Confirmar apagar</button><button className="k-btn k-btn-sm" onClick={() => setApagando(null)}>Cancelar</button></>
                                : <button className="k-btn k-btn-sm" onClick={() => setApagando(l.id)}><Trash2 size={13} />Apagar</button>}
                        </span>
                    </li>)}</ul>}
                </div>
            </div>
        </section>;
    }

    return <section className="criar criar-modulo" aria-label="Artefato interativo">
        <header className="cm-topo">
            <a className="k-icone" href="#/criar" aria-label="Voltar ao Criar"><ArrowLeft size={18} /></a>
            <div className="min-w-0"><span className="criar-sobretitulo">Artefato · v{dado?.versao ?? '—'}</span><h2 className="cm-titulo">{dado?.nome || 'Artefato'}</h2></div>
            <div className="cm-linha ml-auto">
                <button className="k-btn k-btn-sm" disabled={ocupado || !dado} onClick={() => setModo(modo === 'visual' ? 'codigo' : 'visual')}>{modo === 'visual' ? <Code size={14} /> : <Eye size={14} />}{modo === 'visual' ? 'Código' : 'Visual'}</button>
                <button className="k-btn k-btn-sm" disabled={ocupado || !dado || htmlEdit === (dado?.html || '')} onClick={() => void salvarEdicao()}><Save size={14} />Salvar</button>
                <button className="k-btn k-btn-sm" disabled={ocupado || !dado} onClick={() => setMostrarHistorico((v) => !v)}><History size={14} />Versões</button>
                <button className="k-btn k-btn-sm" data-abrir-permissoes disabled={!dado} onClick={() => setMostrarPermissoes((v) => !v)}><Lock size={14} />Permissões ({permissoes.length})</button>
                <button className="k-btn k-btn-sm" data-abrir-comentarios disabled={!dado} onClick={() => setMostrarComentarios((v) => !v)}><MessageSquare size={14} />Comentários ({comentarios.filter((c) => c.estado === 'aberto').length})</button>
                <button className="k-btn k-btn-sm" disabled={ocupado || !dado} onClick={() => void exportar('html')}><FileDown size={14} />HTML</button>
                <button className="k-btn k-btn-sm" disabled={ocupado || !dado} onClick={() => void exportar('zip')}><Download size={14} />ZIP</button>
                {dado && <a className="k-btn k-btn-sm" data-url-estavel href={urlDe(dado.id)} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />Link estável</a>}
                {dado && <button className="k-btn k-btn-sm" onClick={() => void copiarLink(dado.id)}><Link2 size={14} />Copiar link</button>}
            </div>
        </header>
        {erro && <p role="alert" className="criar-erro cm-faixa">{erro}</p>}
        {aviso && <p role="status" className="cm-aviso cm-faixa">{aviso}</p>}
        {!dado ? <div className="criar-espera" role="status">Abrindo artefato…</div> : <div className={`cm-artefato${mostrarHistorico || cartoes.length > 0 || mostrarPermissoes || mostrarComentarios ? ' com-paineis' : ''}`}>
            {(mostrarHistorico || cartoes.length > 0 || mostrarPermissoes || mostrarComentarios) && <div className="cm-artefato-paineis" data-paineis>
            {mostrarHistorico && <div className="cm-artefato-historico"><strong>Versões</strong><ul>{versoes.map((v) => <li key={v.versao}><span>v{v.versao}{v.bytes ? ` · ${(v.bytes / 1024).toFixed(1)} kB` : ''}</span><button className="k-btn k-btn-sm" disabled={ocupado || v.versao === dado.versao} onClick={() => void restaurarVersao(v.versao)}>Restaurar</button></li>)}</ul></div>}
            {cartoes.length > 0 && <div className="cm-artefato-historico" role="alertdialog" aria-label="Pedido de permissão" data-cartao-capacidade={cartoes[0].pedido.capacidade}>
                <strong>A página quer sua permissão</strong>
                <p>{cartoes[0].pedido.descricao}</p>
                {Array.isArray((cartoes[0].pedido.spec as { fontes?: string[] })?.fontes) && <ul>{(cartoes[0].pedido.spec as { fontes: string[] }).fontes.map((f) => <li key={f}><code>{f}</code></li>)}</ul>}
                <span className="cm-linha"><button className="k-btn k-btn-sm" data-permitir onClick={() => void decidirCartao(cartoes[0], true)}>Permitir</button><button className="k-btn k-btn-sm" data-negar onClick={() => void decidirCartao(cartoes[0], false)}>Negar</button></span>
            </div>}
            {mostrarPermissoes && <div className="cm-artefato-historico" data-permissoes><strong>Permissões desta página</strong>
                {permissoes.length === 0 ? <p className="k-meta">Esta página não pede nenhuma permissão.</p> : <ul>{permissoes.map((p) => <li key={p.capacidade} data-permissao={p.capacidade} data-estado={p.estado}><span>{p.descricao}{Array.isArray(p.spec?.fontes) && <span data-fontes> {p.spec.fontes.map((f) => <code key={f}>{f}</code>).reduce<React.ReactNode[]>((acc, x, i) => (i ? [...acc, ', ', x] : [x]), [])}</span>}<span className="k-meta"> · {p.estado === 'aprovada' ? 'permitida' : p.estado === 'negada' ? 'negada' : 'aguardando você'}</span></span>
                    <span className="cm-linha"><button className="k-btn k-btn-sm" disabled={p.estado === 'aprovada'} onClick={() => void mudarPermissao(p.capacidade, true, p.spec)}>Permitir</button><button className="k-btn k-btn-sm" disabled={p.estado === 'negada'} onClick={() => void mudarPermissao(p.capacidade, false)}>{p.estado === 'aprovada' ? 'Revogar' : 'Negar'}</button></span></li>)}</ul>}
            </div>}
            {mostrarComentarios && <div className="cm-artefato-historico" data-comentarios><strong>Comentários</strong>
                {comentarios.length === 0 ? <p className="k-meta">Nenhum comentário ainda.</p> : <ul>{comentarios.map((c) => <li key={c.id} data-comentario={c.id} data-estado={c.estado}><span>{c.texto}{c.versao ? <span className="k-meta"> · v{c.versao}</span> : null}{c.estado === 'resolvido' ? <span className="k-meta"> · resolvido</span> : null}</span>
                    <span className="cm-linha">{c.estado === 'aberto' ? <button className="k-btn k-btn-sm" onClick={() => void acaoComentario(c.id, 'resolver')}>Resolver</button> : <button className="k-btn k-btn-sm" onClick={() => void acaoComentario(c.id, 'reabrir')}>Reabrir</button>}<button className="k-btn k-btn-sm" onClick={() => void acaoComentario(c.id, 'apagar')}>Apagar comentário</button></span></li>)}</ul>}
                <form className="cm-linha" onSubmit={(e) => { e.preventDefault(); void comentar(); }}><label className="sr-only" htmlFor="af-comentario">Novo comentário</label><input id="af-comentario" className="cm-entrada" value={novoComentario} maxLength={2000} placeholder="Comente esta versão…" onChange={(e) => setNovoComentario(e.target.value)} /><button type="submit" className="k-btn k-btn-sm" disabled={!novoComentario.trim()}>Comentar</button></form>
            </div>}
            </div>}
            {modo === 'visual' ? <div className="cm-artefato-preview"><iframe ref={iframeRef} title={dado.nome} sandbox="allow-scripts" referrerPolicy="no-referrer" src={dado.preview_url || undefined} /></div> : <label className="cm-campo cm-artefato-codigo"><span className="sr-only">Código HTML editável</span><textarea value={htmlEdit} onChange={(e) => setHtmlEdit(e.target.value)} spellCheck={false} /></label>}
            <div className="cm-artefato-conversa">
                <div className="cm-artefato-mensagens" role="log" aria-live="polite">
                    {conversa.map((c, i) => <div key={i} className={`criar-fala ${c.papel}`}><span className="criar-assinatura">{c.papel === 'voce' ? 'Você' : 'Koema'}</span><p>{c.texto}</p></div>)}
                    {ocupado && <div className="criar-trabalhando" role="status"><span className="criar-pontos" aria-hidden="true"><i /><i /><i /></span><span>Processando…</span></div>}
                </div>
                <form className="cm-linha" onSubmit={(e) => { e.preventDefault(); void pedirRevisao(); }}>
                    <label className="sr-only" htmlFor="af-pedido">Pedir revisão</label>
                    <input id="af-pedido" className="cm-entrada" value={pedido} maxLength={2000} placeholder="Peça ajustes no artefato…" onChange={(e) => setPedido(e.target.value)} disabled={ocupado} />
                    <button type="submit" className="k-btn k-btn-sm" disabled={ocupado || pedido.trim().length < 3}><MessageSquare size={14} />Enviar</button>
                </form>
            </div>
        </div>}
    </section>;
}
