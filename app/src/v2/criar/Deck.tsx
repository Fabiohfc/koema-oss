// Onda 19a · Deck: vários slides em sequência. Cada slide é uma página no formato das lâminas (peça do Design, tipo "deck"):
// mesma pasta, versões e exportação PDF. Slide novo por regra (título e texto) ou pelo gerador de lâminas (motor local).
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, ChevronLeft, ChevronRight, FileDown, ImagePlus, Maximize, Minimize, Paperclip, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { comToken } from '../api';
import { ModeloCriar } from './ModeloCriar';
import type { Destino } from './ModeloCriar';
import { cliente } from './cliente';
import { deckDeTexto, editarSlide, importarPagina, MAX_SLIDES, moverSlide, novoIdSlide, slideDeTexto, soUmaPagina, textosDoSlide } from './formatos';
import type { PecaDeck } from './formatos';
import { limparPreenchimento, mensagemErro, pegarPreenchimento, preenchimento } from './modelo';
import type { CantoLogo, LogoInfo, Sobre, TamanhoLogo } from './modelo';

const api = cliente(comToken);
// shortcut: o mesmo teto de servidor/design/logo.mjs (MAX_LOGO_BYTES), duplicado aqui só para avisar antes de enviar; quem vale é o do servidor.
const LOGO_BYTES_MAX = 200_000;
const CANTOS: { id: CantoLogo; rotulo: string }[] = [{ id: 'sup-esq', rotulo: 'Superior esquerdo' }, { id: 'sup-dir', rotulo: 'Superior direito' }, { id: 'inf-esq', rotulo: 'Inferior esquerdo' }, { id: 'inf-dir', rotulo: 'Inferior direito' }];
const TAMANHOS: { id: TamanhoLogo; rotulo: string }[] = [{ id: 'pequeno', rotulo: 'Pequeno' }, { id: 'medio', rotulo: 'Médio' }];

function Previa({ html, titulo }: { html: string; titulo: string }) {
    const caixa = useRef<HTMLDivElement>(null), [l, setL] = useState(0);
    useEffect(() => { const el = caixa.current; if (!el) return; const m = () => setL(el.getBoundingClientRect().width); m(); const o = new ResizeObserver(m); o.observe(el); return () => o.disconnect(); }, []);
    return <div ref={caixa} className="cm-slide">{html && <iframe srcDoc={html} sandbox="" tabIndex={-1} title={titulo} style={{ transform: `scale(${l / 1920})` }} />}</div>;
}

export default function Deck({ id }: { id: string | null }) {
    const [sobre, setSobre] = useState<Sobre | null>(null);
    const [erro, setErro] = useState(''), [aviso, setAviso] = useState(''), [ocupado, setOcupado] = useState(false);
    // criação: gerar com o motor (onda 31k, D619 item 1) — o pedido vai para o motor de verdade; sem molde pré-escrito.
    const pre = useRef(pegarPreenchimento('deck'));
    const [nome, setNome] = useState(pre.current?.assunto || ''), [sistema, setSistema] = useState('koema');
    const [roteiro, setRoteiro] = useState(''); // "Montar à mão": nunca começa com molde — só o que a pessoa escrever vira slide
    const [motor, setMotor] = useState<{ disponivel: boolean; tipo?: 'local' | 'nuvem'; motivo?: string } | null>(null);
    const [destino, setDestino] = useState('');
    const [origem, setOrigem] = useState<{ modelo?: 'local' | 'nuvem'; destino?: Destino }>({});
    const [semGeracao, setSemGeracao] = useState(false);
    const [mostrarManual, setMostrarManual] = useState(false);
    const [pedidoGerar, setPedidoGerar] = useState(pre.current?.bruto || pre.current?.assunto || '');
    const [anexos, setAnexos] = useState<{ id?: string; nome: string; texto?: string; aviso?: string | null; imagem?: boolean; enviando?: boolean }[]>([]);
    const [buscaTermo, setBuscaTermo] = useState(''); const buscaRaiz = 'work'; // shortcut: só a raiz "work" (a única de fábrica); trocar por seletor se houver mais de uma raiz liberada
    const [candidatos, setCandidatos] = useState<{ caminho: string; modificado: number; bytes: number }[] | null>(null);
    const [fonteRaiz, setFonteRaiz] = useState<{ raiz: string; caminho: string } | null>(null);
    const [gerando, setGerando] = useState(false);
    // edição
    const [peca, setPeca] = useState<PecaDeck | null>(null), [versao, setVersao] = useState(0), [html, setHtml] = useState('');
    const [atual, setAtual] = useState(0), [titulo, setTitulo] = useState(''), [texto, setTexto] = useState(''), [pedidoMotor, setPedidoMotor] = useState('');
    const [notas, setNotas] = useState(''); // onda 31k: proveniência de número/afirmação tirada de arquivo — nunca no slide nem no PPTX
    const [logo, setLogo] = useState<LogoInfo | null>(null), [canto, setCanto] = useState<CantoLogo>('sup-dir'), [tamanho, setTamanho] = useState<TamanhoLogo>('pequeno');
    const [formatoExport, setFormatoExport] = useState<'pdf' | 'pptx'>('pptx');
    const [apresentando, setApresentando] = useState(false);
    const overlayRef = useRef<HTMLDivElement>(null);
    const sistemas = sobre?.sistemas.filter((s) => s.disponivel) || [];

    useEffect(() => { limparPreenchimento('deck'); api.ler<Sobre>('d/sobre').then(setSobre).catch((e) => setErro(mensagemErro(e))); }, []);
    // A tela pergunta ANTES de a pessoa escrever: sem modelo local, sem assinatura e sem fonte, mostra o motivo e empurra para "Montar à mão".
    useEffect(() => { if (!id) api.motorDeck().then(setMotor).catch(() => setMotor({ disponivel: false, motivo: 'não consegui perguntar ao servidor' })); }, [id]);
    const lerArquivoBase64 = (arquivo: File) => new Promise<string>((ok, falha) => {
        const leitor = new FileReader();
        leitor.onload = () => ok(String(leitor.result).split(',')[1] || '');
        leitor.onerror = () => falha(new Error('não consegui ler o arquivo do seu computador'));
        leitor.readAsDataURL(arquivo);
    });
    const anexar = async (arquivos: FileList | null) => {
        if (!arquivos?.length) return;
        for (const arquivo of Array.from(arquivos).slice(0, 5 - anexos.length)) {
            setAnexos((a) => [...a, { nome: arquivo.name, enviando: true }]);
            try {
                const base64 = await lerArquivoBase64(arquivo);
                const r = await api.anexar(arquivo.name, base64);
                setAnexos((a) => a.map((x) => (x.nome === arquivo.name && x.enviando ? { id: r.id, nome: r.nome, texto: r.texto ?? undefined, aviso: /^image\//.test(r.tipo) ? null : r.aviso, imagem: /^image\//.test(r.tipo), enviando: false } : x)));
            } catch (e) { setAnexos((a) => a.map((x) => (x.nome === arquivo.name && x.enviando ? { ...x, enviando: false, aviso: mensagemErro(e) } : x))); }
        }
    };
    const removerAnexo = (nome: string) => setAnexos((a) => a.filter((x) => x.nome !== nome));
    const buscar = async () => {
        if (buscaTermo.trim().length < 2) return;
        setErro(''); setCandidatos(null);
        try { setCandidatos((await api.buscarFontes(buscaRaiz, buscaTermo.trim())).candidatos); } catch (e) { setErro(mensagemErro(e)); }
    };
    const usarCandidato = (caminho: string) => { setFonteRaiz({ raiz: buscaRaiz, caminho }); setCandidatos(null); setBuscaTermo(''); };
    const gerar = async () => {
        if (pedidoGerar.trim().length < 3 || !motor?.disponivel) return;
        setGerando(true); setErro(''); setAviso('Gerando o roteiro com o motor…');
        try {
            const anexosParaEnviar = anexos.map((a) => ({ id: a.id, nome: a.nome, texto: a.texto }));
            // D692: motor.tipo === 'local' só diz que o local EXISTE, não que deve ser usado; forçar isso aqui anula o
            // default do servidor (não-confidencial prefere nuvem). Só forçamos quando 'nuvem' é a ÚNICA opção real.
            const d = await api.gerarDeck(pedidoGerar.trim(), { sistema, modelo: destino || motor.tipo === 'nuvem' ? 'nuvem' : undefined, destino: destino ? JSON.parse(destino) : undefined, anexos: anexosParaEnviar, fonteRaiz: fonteRaiz || undefined });
            setAviso('');
            window.location.hash = `#/criar/deck/${encodeURIComponent(d.id)}`;
        } catch (e) { setErro(mensagemErro(e)); setAviso(''); } finally { setGerando(false); }
    };
    const carregar = useCallback(async (deckId: string) => {
        try {
            const q = `id=${encodeURIComponent(deckId)}`;
            const [p, h] = await Promise.all([api.ler<{ peca: PecaDeck; versao_aberta: number; logo: LogoInfo | null; origem?: { modelo?: 'local' | 'nuvem'; destino?: Destino } }>(`d/peca?${q}`), api.ler<{ html: string }>(`d/html?${q}`)]);
            setSemGeracao((p.origem?.modelo as string) === 'nenhum');
            setOrigem(p.origem?.modelo === 'local' || p.origem?.modelo === 'nuvem' ? p.origem : {});
            setPeca(p.peca); setVersao(p.versao_aberta); setHtml(h.html); setAtual((a) => Math.min(a, p.peca.paginas.length - 1));
            setLogo(p.logo); if (p.logo) { setCanto(p.logo.canto); setTamanho(p.logo.tamanho); }
        } catch (e) { setErro(mensagemErro(e)); }
    }, []);
    useEffect(() => { if (id) void carregar(id); }, [id, carregar]);
    const pagina = peca?.paginas[atual];
    const modeloDoSlide = origem.modelo ?? (sobre?.modelos?.local ? 'local' : undefined);
    const motorDoSlideDisponivel = modeloDoSlide && sobre?.modelos?.[modeloDoSlide];
    useEffect(() => { if (pagina) { const t = textosDoSlide(pagina); setTitulo(t.titulo); setTexto(t.texto); setNotas(pagina.notas || ''); } }, [pagina]);

    // Modo apresentação: teclado só age quando o overlay está ativo; limpeza automática ao desmontar ou sair do fullscreen.
    // O botão "Apresentar" dispara fullscreen num elemento já montado (documentElement) para evitar a corrida
    // setState(true) → render → ref ainda null que fazia requestFullscreen nunca ser chamado.
    const focoAnterior = useRef<HTMLElement | null>(null);
    const sairApresentacao = useCallback(() => {
        setApresentando(false);
        // Só sai do fullscreen se o elemento controlado for o que entrou; evita roubar sessão de outro componente.
        const fsEl = document.fullscreenElement as HTMLElement | null;
        if (fsEl && (fsEl === document.documentElement || fsEl === overlayRef.current)) {
            void document.exitFullscreen().catch(() => {});
        }
        // Restaurar foco no elemento que abriu a apresentação para não perder contexto de navegação.
        try { focoAnterior.current?.focus(); } catch { /* noop */ }
        focoAnterior.current = null;
    }, []);
    const entrarApresentacao = useCallback(() => {
        if (!peca?.paginas.length) return;
        focoAnterior.current = (document.activeElement as HTMLElement | null) ?? null;
        setApresentando(true);
        // Elemento persistente e já montado: documentElement sempre existe e sobrevive à montagem condicional do overlay.
        const alvo = document.documentElement;
        if (alvo?.requestFullscreen) void alvo.requestFullscreen().catch(() => {});
    }, [peca]);
    // Focar o overlay assim que montar e sempre que voltar a apresentar; o wrapper recebe keydown para que o iframe
    // (tabIndex -1) não capture setas/Esc e a navegação por tab fique confinada ao modo apresentação.
    useEffect(() => {
        if (!apresentando) return;
        const el = overlayRef.current;
        if (el) {
            el.focus({ preventScroll: true });
        }
    }, [apresentando]);
    useEffect(() => {
        if (!apresentando) return;
        const total = peca?.paginas.length ?? 0;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { e.preventDefault(); sairApresentacao(); return; }
            if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); setAtual((a) => Math.min(a + 1, total - 1)); return; }
            if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); setAtual((a) => Math.max(a - 1, 0)); return; }
            if (e.key === 'Home') { e.preventDefault(); setAtual(0); return; }
            if (e.key === 'End') { e.preventDefault(); setAtual(total - 1); }
        };
        const onFsChange = () => {
            const fsEl = document.fullscreenElement as HTMLElement | null;
            // Só considera saída quando o fullscreen foi encerrado OU passou para algo fora do nosso controle.
            if (!fsEl || (fsEl !== document.documentElement && fsEl !== overlayRef.current)) setApresentando(false);
        };
        window.addEventListener('keydown', onKey);
        document.addEventListener('fullscreenchange', onFsChange);
        return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFsChange); };
    }, [apresentando, peca, sairApresentacao]);

    /** Toda mudança de estrutura grava uma versão nova (a prévia vem do servidor já com o tema). */
    const gravar = async (nova: PecaDeck, irPara?: number) => {
        if (!id) return; // os botões já ficam desligados enquanto ocupado
        setOcupado(true); setErro(''); setAviso('');
        try { await api.salvar(id, versao, nova as never); if (irPara != null) setAtual(irPara); await carregar(id); }
        catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); }
    };
    const criar = async () => {
        setOcupado(true); setErro('');
        try { const d = await api.enviar<{ id: string }>('d/criar/deck', { peca: deckDeTexto(nome, sistema, roteiro) }); window.location.hash = `#/criar/deck/${encodeURIComponent(d.id)}`; }
        catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); }
    };
    const comPaginas = (ps: PecaDeck['paginas']) => ({ ...peca!, paginas: ps });
    const novoSlide = () => { if (!peca) return; const ps = [...peca.paginas]; ps.splice(atual + 1, 0, slideDeTexto(novoIdSlide(), peca.nome || 'Deck', 'Novo slide', '')); void gravar(comPaginas(ps), atual + 1); };
    const gerarSlide = async () => {
        if (!peca || pedidoMotor.trim().length < 3) return;
        setOcupado(true); setErro(''); setAviso('Gerando o slide no gerador de lâminas…');
        try {
            const g = await api.gerar('lamina', pedidoMotor.trim(), { sistema: peca.sistema, para: '', mensagem: '', proporcao: '16:9', quantidade: 1, modelo: modeloDoSlide, destino: origem.destino });
            if (!('id' in g)) throw new Error('o gerador não devolveu a lâmina');
            const l = await api.ler<{ peca: PecaDeck }>(`d/peca?id=${encodeURIComponent(g.id)}`);
            const ps = [...peca.paginas]; ps.splice(atual + 1, 0, importarPagina(l.peca.paginas[0], novoIdSlide()));
            setPedidoMotor(''); await gravar(comPaginas(ps), atual + 1);
            setAviso('Slide gerado. A lâmina de origem também fica nos seus recentes.');
        } catch (e) { setErro(mensagemErro(e)); setAviso(''); setOcupado(false); }
    };
    const exportar = async () => {
        if (!id) return;
        setOcupado(true); setErro('');
        try {
            const d = await api.exportar(id, versao, formatoExport);
            const a = await api.enviar<{ nome: string; tipo: string; base64: string }>('d/arquivo', { id, nome: (d as { nome?: string }).nome || d.arquivo.split('/').pop() });
            const blob = new Blob([Uint8Array.from(atob(a.base64), (c) => c.charCodeAt(0))], { type: a.tipo }), url = URL.createObjectURL(blob);
            Object.assign(document.createElement('a'), { href: url, download: a.nome }).click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
            setAviso(formatoExport === 'pptx' ? `PPTX salvo em ${d.arquivo}. Abre no PowerPoint ou no Impress com o texto editável.` : `PDF salvo em ${d.arquivo}.`);
        } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); }
    };
    const escolherLogo = (arquivo: File | undefined) => {
        if (!id || !arquivo) return;
        if (arquivo.size > LOGO_BYTES_MAX) { setErro(`Logo com até ${Math.round(LOGO_BYTES_MAX / 1000)} kB.`); return; }
        const leitor = new FileReader();
        leitor.onload = () => {
            const base64 = String(leitor.result).split(',')[1] || '';
            setOcupado(true); setErro('');
            api.definirLogo(id, base64, canto, tamanho).then((r) => { setCanto(r.logo.canto as CantoLogo); setTamanho(r.logo.tamanho as TamanhoLogo); return carregar(id); })
                .catch((e) => setErro(mensagemErro(e))).finally(() => setOcupado(false));
        };
        leitor.onerror = () => setErro('Não consegui ler o arquivo do logo.');
        leitor.readAsDataURL(arquivo);
    };
    const ajustarLogo = (novoCanto: CantoLogo, novoTamanho: TamanhoLogo) => {
        if (!id || !logo) return;
        setCanto(novoCanto); setTamanho(novoTamanho); setOcupado(true); setErro('');
        api.ajustarLogo(id, { canto: novoCanto, tamanho: novoTamanho }).then(() => carregar(id)).catch((e) => setErro(mensagemErro(e))).finally(() => setOcupado(false));
    };
    const removerLogo = () => {
        if (!id) return;
        setOcupado(true); setErro('');
        api.removerLogo(id).then(() => carregar(id)).catch((e) => setErro(mensagemErro(e))).finally(() => setOcupado(false));
    };

    // "Montar à mão" (onda 31k): o editor manual que já existia, com outro nome — nunca é o resultado de um pedido, é a
    // pessoa escrevendo slide por slide. O roteiro nunca começa com molde (ver `roteiro` acima: sempre nasce vazio).
    const formaManual = <div className="cm-coluna">
        <label className="cm-campo">Nome do deck<input value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} placeholder="Resultados do 3º trimestre" /></label>
        <label className="cm-campo">Tema visual<select value={sistema} onChange={(e) => setSistema(e.target.value)}>{sistemas.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}{!sistemas.length && <option value="koema">Koema</option>}</select></label>
        <label className="cm-campo">Roteiro: um slide por linha, “Título — texto”; linha com “-” vira item do slide de cima
            <textarea rows={8} value={roteiro} onChange={(e) => setRoteiro(e.target.value)} placeholder={'Abertura — Por que estamos aqui\nNúmeros — Receita cresceu 12%\n- Margem subiu 2 p.p.\nPróximos passos — O que decidimos hoje'} /></label>
        <p className="criar-suave">Até {MAX_SLIDES} slides. Depois você reordena, edita o texto e gera slides novos com o motor local.</p>
        {erro && <p role="alert" className="criar-erro">{erro}</p>}
        <button className="k-btn k-btn-primary self-start" disabled={ocupado || !roteiro.trim()} onClick={() => void criar()}>{ocupado ? 'Criando…' : 'Criar deck'}</button>
    </div>;

    if (!id) return <section className="criar criar-modulo" aria-label="Novo deck">
        <header className="cm-topo"><a className="k-icone" href="#/criar" aria-label="Voltar ao Criar"><ArrowLeft size={18} /></a><div><span className="criar-sobretitulo">Deck</span><h2>Novo deck</h2></div></header>
        <div className="cm-coluna">
            {motor === null && <p className="criar-espera" role="status">Verificando se há modelo pronto para gerar…</p>}
            {motor && !motor.disponivel && <>
                <p role="status" className="cm-aviso">Ninguém pronto para gerar o deck agora: {motor.motivo}</p>
                <h3 className="criar-sobretitulo">Montar à mão</h3>
                {formaManual}
            </>}
            {motor?.disponivel && <>
                <label className="cm-campo">O que você quer no deck?
                    <textarea rows={4} onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void anexar(e.clipboardData.files); } }} value={pedidoGerar} maxLength={2000} onChange={(e) => setPedidoGerar(e.target.value)} placeholder="Ex.: faça um deck de 5 páginas com o resumo deste relatório" /></label>
                <ModeloCriar valor={destino} mudar={setDestino} />
                <label className="cm-campo">Tema visual<select value={sistema} onChange={(e) => setSistema(e.target.value)}>{sistemas.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}{!sistemas.length && <option value="koema">Koema</option>}</select></label>
                <div className="cm-linha" aria-label="Fontes para o deck">
                    <label className="k-btn k-btn-sm cursor-pointer"><Paperclip size={14} />Anexar arquivo
                        <input type="file" multiple accept=".txt,.md,.csv,.tsv,.json,.log,.pdf,.xlsx,.docx,.pptx,image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={anexos.length >= 5}
                            onChange={(e) => { void anexar(e.target.files); e.target.value = ''; }} /></label>
                    <label className="sr-only" htmlFor="cm-busca-ultimo">Buscar nas pastas liberadas</label>
                    <input id="cm-busca-ultimo" className="cm-entrada" value={buscaTermo} placeholder='Ou busque "o último X" nas pastas liberadas'
                        onChange={(e) => setBuscaTermo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void buscar(); } }} />
                    <button className="k-btn k-btn-sm" disabled={buscaTermo.trim().length < 2} onClick={() => void buscar()}><Search size={14} />Buscar</button>
                </div>
                {candidatos && (candidatos.length
                    ? <ul className="cm-candidatos" aria-label="Resultados da busca">{candidatos.map((c) => <li key={c.caminho}>
                        <span>{c.caminho}</span><button className="k-btn k-btn-sm" onClick={() => usarCandidato(c.caminho)}>Usar este</button></li>)}</ul>
                    : <p className="criar-suave">Nada encontrado em "{buscaRaiz}" com esse nome. Nada foi escolhido sozinho.</p>)}
                {!!anexos.length && <ul className="cm-anexos" aria-label="Arquivos anexados">{anexos.map((a) => <li key={a.nome}>
                    <span>{a.nome}{a.enviando ? ' · enviando…' : a.aviso ? ` · ${a.aviso}` : ''}</span>
                    <button className="k-icone" aria-label={`Remover ${a.nome}`} onClick={() => removerAnexo(a.nome)}><X size={14} /></button></li>)}</ul>}
                {fonteRaiz && <p className="criar-suave">Fonte confirmada: {fonteRaiz.caminho} (de {fonteRaiz.raiz})
                    <button className="k-icone" aria-label="Tirar esta fonte" onClick={() => setFonteRaiz(null)}><X size={14} /></button></p>}
                {erro && <p role="alert" className="criar-erro">{erro}</p>}
                {aviso && <p role="status" className="cm-aviso">{aviso}</p>}
                <button className="k-btn k-btn-primary self-start" disabled={gerando || pedidoGerar.trim().length < 3} onClick={() => void gerar()}>
                    <Sparkles size={14} />{gerando ? 'Gerando…' : 'Gerar deck'}</button>
                <button className="k-btn k-btn-sm self-start" onClick={() => setMostrarManual((m) => !m)}>{mostrarManual ? 'Esconder "montar à mão"' : 'Ou montar à mão'}</button>
                {mostrarManual && formaManual}
            </>}
        </div>
    </section>;

    // Onda 31k (entrega 3): trocar o sistema de design em um clique — o deck inteiro (todas as páginas) acompanha, porque
    // "sistema" é um campo só, no topo da peça; o servidor re-renderiza tudo com os tokens do sistema novo.
    const trocarSistema = (novoSistema: string) => { if (peca && novoSistema !== peca.sistema) void gravar({ ...peca, sistema: novoSistema }); };
    return <section className="criar criar-modulo" aria-label="Deck">
        <header className="cm-topo"><a className="k-icone" href="#/criar" aria-label="Voltar ao Criar"><ArrowLeft size={18} /></a><div className="min-w-0"><span className="criar-sobretitulo">Deck · v{versao}</span><h2 className="cm-titulo">{peca?.nome || 'Deck'}</h2></div>
            <label className="sr-only" htmlFor="cm-deck-tema">Sistema de design</label>
            <select id="cm-deck-tema" className="ml-auto" value={peca?.sistema || 'koema'} disabled={ocupado || !peca} onChange={(e) => trocarSistema(e.target.value)}>
                {sistemas.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}{peca && !sistemas.some((s) => s.id === peca.sistema) && <option value={peca.sistema}>{peca.sistema}</option>}</select>
            <label className="sr-only" htmlFor="cm-deck-formato">Formato da exportação</label>
            <select id="cm-deck-formato" value={formatoExport} onChange={(e) => setFormatoExport(e.target.value as 'pdf' | 'pptx')}><option value="pptx">PPTX (editável)</option><option value="pdf">PDF</option></select>
            <button className="k-btn k-btn-sm" disabled={ocupado || !peca} onClick={() => void exportar()}><FileDown size={15} />Exportar</button>
            <button className="k-btn k-btn-sm" disabled={!peca || !peca.paginas.length} onClick={entrarApresentacao} aria-label="Apresentar"><Maximize size={15} />Apresentar</button></header>
        {erro && <p role="alert" className="criar-erro cm-faixa">{erro}</p>}
        {aviso && <p role="status" className="cm-aviso cm-faixa">{aviso}</p>}
        {semGeracao && peca && <div role="status" className="cm-aviso cm-faixa">
            <p>Este deck foi montado sem IA. Ele não leu nem atualizou seu relatório.</p>
            <button className="k-btn k-btn-primary" onClick={() => {
                const pedido = peca.nome || '';
                preenchimento.atual = { formato: 'deck', assunto: pedido, para: '', bruto: pedido };
                setPedidoGerar(pedido); setFonteRaiz(null); setAnexos([]); setMostrarManual(false);
                window.location.hash = '#/criar/deck';
            }}>Gerar nova versão com fontes</button>
            <p>O original será preservado. Na próxima tela, anexe ou selecione o relatório e os dados da atualização.</p>
        </div>}
        {!peca ? <div className="criar-espera" role="status">Abrindo o deck…</div> : <div className="cm-deck">
            <ol className="cm-slides" aria-label="Slides">
                {peca.paginas.map((p, i) => <li key={p.id} className={i === atual ? 'ativo' : ''}>
                    <button className="cm-slide-nome" aria-current={i === atual ? 'true' : undefined} onClick={() => setAtual(i)}><span>{i + 1}</span>{p.titulo || textosDoSlide(p).titulo || 'Slide'}</button>
                    <span className="cm-slide-acoes">
                        <button className="k-icone" aria-label={`Subir slide ${i + 1}`} disabled={ocupado || i === 0} onClick={() => void gravar(comPaginas(moverSlide(peca.paginas, i, -1)), i - 1)}><ArrowUp size={14} /></button>
                        <button className="k-icone" aria-label={`Descer slide ${i + 1}`} disabled={ocupado || i === peca.paginas.length - 1} onClick={() => void gravar(comPaginas(moverSlide(peca.paginas, i, 1)), i + 1)}><ArrowDown size={14} /></button>
                        <button className="k-icone" aria-label={`Tirar slide ${i + 1}`} disabled={ocupado || peca.paginas.length === 1} onClick={() => { if (window.confirm(`Tirar o slide ${i + 1}? A versão anterior continua guardada.`)) void gravar(comPaginas(peca.paginas.filter((_x, j) => j !== i)), Math.max(0, i - 1)); }}><Trash2 size={14} /></button>
                    </span></li>)}
            </ol>
            <div className="cm-palco">
                <Previa html={pagina ? soUmaPagina(html, pagina.id) : ''} titulo={`Slide ${atual + 1}`} />
                <div className="cm-nav"><button className="k-icone" aria-label="Slide anterior" disabled={atual === 0} onClick={() => setAtual(atual - 1)}><ChevronLeft size={18} /></button><span>{atual + 1} de {peca.paginas.length}</span><button className="k-icone" aria-label="Próximo slide" disabled={atual >= peca.paginas.length - 1} onClick={() => setAtual(atual + 1)}><ChevronRight size={18} /></button></div>
                <div className="cm-editar">
                    <label className="cm-campo">Título do slide<input value={titulo} maxLength={200} onChange={(e) => setTitulo(e.target.value)} /></label>
                    <label className="cm-campo">Texto (“- ” no começo da linha vira item)<textarea rows={3} value={texto} maxLength={2000} onChange={(e) => setTexto(e.target.value)} /></label>
                    <div className="cm-linha"><button className="k-btn k-btn-sm" disabled={ocupado || !pagina || (titulo === textosDoSlide(pagina).titulo && texto === textosDoSlide(pagina).texto)} onClick={() => pagina && void gravar(comPaginas(peca.paginas.map((p, i) => (i === atual ? editarSlide(p, titulo, texto) : p))))}>Salvar texto</button>
                        <button className="k-btn k-btn-sm" disabled={ocupado || peca.paginas.length >= MAX_SLIDES} onClick={novoSlide}><Plus size={14} />Slide de texto</button></div>
                    <label className="cm-campo">Notas desta página (de onde veio cada número; NÃO aparece no slide)
                        <textarea rows={2} value={notas} maxLength={2000} placeholder="Ex.: Receita 12%: relatorio.pdf, pág. 2" onChange={(e) => setNotas(e.target.value)} /></label>
                    <div className="cm-linha"><button className="k-btn k-btn-sm" disabled={ocupado || !pagina || notas === (pagina.notas || '')}
                        onClick={() => pagina && void gravar(comPaginas(peca.paginas.map((p, i) => (i === atual ? { ...p, notas: notas.trim() || undefined } : p))))}>Salvar notas</button></div>
                    <div className="cm-linha"><label className="sr-only" htmlFor="cm-pedido-slide">Pedido para o gerador de lâminas</label><input id="cm-pedido-slide" className="cm-entrada" value={pedidoMotor} maxLength={2000} placeholder="Ou peça um slide ao motor: “gráfico da receita por trimestre”" onChange={(e) => setPedidoMotor(e.target.value)} />
                        <button className="k-btn k-btn-sm" disabled={ocupado || pedidoMotor.trim().length < 3 || peca.paginas.length >= MAX_SLIDES || !motorDoSlideDisponivel} title={!motorDoSlideDisponivel ? 'Motor de lâminas indisponível' : undefined} onClick={() => void gerarSlide()}><Sparkles size={14} />Gerar slide</button></div>
                    <div className="cm-linha" aria-label="Logo do deck">
                        <label className="k-btn k-btn-sm cursor-pointer"><ImagePlus size={14} />{logo ? 'Trocar logo' : 'Pôr logo'}
                            <input type="file" accept="image/png,image/jpeg" className="sr-only" disabled={ocupado} onChange={(e) => { escolherLogo(e.target.files?.[0]); e.target.value = ''; }} /></label>
                        {logo && <><label className="cm-campo">Canto<select value={canto} disabled={ocupado} onChange={(e) => ajustarLogo(e.target.value as CantoLogo, tamanho)}>{CANTOS.map((c) => <option key={c.id} value={c.id}>{c.rotulo}</option>)}</select></label>
                            <label className="cm-campo">Tamanho<select value={tamanho} disabled={ocupado} onChange={(e) => ajustarLogo(canto, e.target.value as TamanhoLogo)}>{TAMANHOS.map((t) => <option key={t.id} value={t.id}>{t.rotulo}</option>)}</select></label>
                            <button className="k-btn k-btn-sm" disabled={ocupado} onClick={removerLogo}><Trash2 size={14} />Remover logo</button></>}
                    </div>
                    <p className="criar-suave">{logo ? 'O logo aparece em todas as lâminas e em toda exportação.' : `Logo opcional, em todas as lâminas. PNG ou JPG, até ${Math.round(LOGO_BYTES_MAX / 1000)} kB.`}</p>
                </div>
            </div>
        </div>}
        {apresentando && peca && (
            <div ref={overlayRef} className="cm-apresentar-overlay" role="dialog" aria-modal="true" aria-label="Modo apresentação" tabIndex={-1}>
                <div className="cm-apresentar-stage">
                    {pagina && <iframe srcDoc={soUmaPagina(html, pagina.id)} sandbox="" tabIndex={-1} aria-hidden="true" title={`Slide ${atual + 1}`} style={{ transform: `scale(${Math.min(window.innerWidth / 1920, window.innerHeight / 1080)})` }} />}
                </div>
                <div className="cm-apresentar-ui">
                    <button className="k-icone" aria-label="Slide anterior" disabled={atual === 0} onClick={() => setAtual((a) => Math.max(a - 1, 0))}><ChevronLeft size={16} /></button>
                    <span className="cm-apresentar-contador">{atual + 1} / {peca.paginas.length}</span>
                    <button className="k-icone" aria-label="Próximo slide" disabled={atual >= peca.paginas.length - 1} onClick={() => setAtual((a) => Math.min(a + 1, peca.paginas.length - 1))}><ChevronRight size={16} /></button>
                    <button className="k-icone" aria-label="Sair da apresentação" onClick={sairApresentacao}><Minimize size={16} /></button>
                </div>
            </div>
        )}
    </section>;
}
