// Terminal embutido (rodada 6): tela própria na lateral. Uma tela inteira, e não um painel sob a conversa, porque terminal precisa de
// largura e altura e porque a conversa tem uma coisa só em destaque. Cada terminal do app é uma sessão própria do tmux (prefixo do app):
// fechar a janela não encerra, reabrir reanexa. O que roda vem do catálogo do servidor; as sessões que já existiam aparecem só para leitura.
// Canal: WebSocket com bilhete de uso único (o token e o bilhete vão no cabeçalho de subprotocolo, nunca no endereço).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Terminal as Xterm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import { Plus, X, Search, Copy, ClipboardPaste, Columns2, ChevronUp, ChevronDown } from 'lucide-react';
import { useRota, posta, tokenAtual, casa, plural } from './api';
import { Vazio, Esqueleto, Ponto, confirma, avisa, useEsc } from './kit';
import { novaConversa, rascunha } from './conversas';
import SessaoRemota from './SessaoRemota';

export interface Catalogo { lancadores: { id: string; nome: string; comando: string; instalado: boolean }[]; raizes: string[]; limite: number }
export interface Sessao { nome: string; do_app: boolean; lancador: string | null; pasta: string | null; criada: number | null; anexada: boolean }

// Passe de escrita por terminal: vem na resposta de uma confirmação (abrir ou anexar) e fica só na memória desta janela.
// Com ele, remontar o mesmo terminal (assumir, dividir, tela cheia) não repete o cartão.
const passes = new Map<string, string>();
const lembraPasse = (d: Record<string, unknown>, sessao?: unknown) => { const n = typeof sessao === 'string' ? sessao : d.sessao; if (typeof d.passe === 'string' && typeof n === 'string') passes.set(n, d.passe); };

/** POST em dois tempos da onda 2: sem confirmação o servidor devolve o resumo exato; a pessoa confirma esse texto. */
export async function comConfirmacao(rota: string, corpo: Record<string, unknown>, titulo: string, rotulo: string, perigo = false): Promise<Record<string, unknown> | null> {
    const pede = async (c: unknown) => { const r = await posta(`o2/terminal/${rota}`, c); return { r, d: await r.json().catch(() => ({})) }; };
    try {
        let x = await pede(corpo);
        if (x.r.status === 428) { if (!(await confirma({ titulo, linhas: String(x.d.resumo).split('\n'), rotulo, perigo }))) return null; x = await pede({ ...corpo, confirmacao: x.d.resumo }); }
        if (!x.r.ok) { avisa(`Não deu: ${x.d.erro || `erro ${x.r.status}`}.`, true); return null; }
        lembraPasse(x.d, (corpo as { sessao?: unknown }).sessao);
        return x.d;
    } catch { avisa('Não deu: sem conexão com o serviço local.', true); return null; }
}
const cor = (v: string) => `rgb(${getComputedStyle(document.documentElement).getPropertyValue(v).trim().split(/\s+/).join(',')})`;

/** A tela do terminal: xterm ligado ao canal da sessão. Sessão de fora do app abre em leitura (nada digitado aqui chega nela). */
// Onda 19b: a mesma tela serve à tela cheia e ao painel acoplado à conversa (`compacto`). Busca no histórico (Ctrl+F), endereço clicável,
// copiar (Ctrl+Shift+C) e colar (Ctrl+Shift+V) explícitos; `acoes` = botões a mais na linha de estado (ex.: Dividir).
export function Tela({ s, compacto, acoes }: { s: Sessao; compacto?: boolean; acoes?: ReactNode }) {
    const caixa = useRef<HTMLDivElement>(null), [estado, setEstado] = useState<'ligando' | 'vivo' | 'fim' | 'erro'>('ligando'), [porque, setPorque] = useState('');
    const xt = useRef<Xterm | null>(null), acha = useRef<SearchAddon | null>(null), campoBusca = useRef<HTMLInputElement>(null);
    const [busca, setBusca] = useState(false), [termo, setTermo] = useState(''), [achou, setAchou] = useState<boolean | null>(null);
    const copia = () => { const t = xt.current?.getSelection(); if (!t) return avisa('Selecione um trecho do terminal para copiar.'); navigator.clipboard.writeText(t).then(() => avisa('Copiado.'), () => avisa('Não deu para copiar: o navegador negou a área de transferência.', true)); };
    const cola = () => { if (!s.do_app) return avisa('Este terminal é só leitura: colar não chega nele.', true); navigator.clipboard.readText().then((t) => { if (t) xt.current?.paste(t); xt.current?.focus(); }, () => avisa('Não deu para colar: o navegador negou a área de transferência.', true)); };
    const atalhos = useRef({ copia, cola }); atalhos.current = { copia, cola };
    const procura = (para: 1 | -1) => { if (!termo) return; setAchou(para > 0 ? acha.current?.findNext(termo) ?? false : acha.current?.findPrevious(termo) ?? false); };
    const fechaBusca = () => { setBusca(false); setAchou(null); acha.current?.clearDecorations(); xt.current?.focus(); };
    useEffect(() => { if (busca) campoBusca.current?.focus(); }, [busca]);
    useEffect(() => {
        const cores = () => ({ background: cor('--k-bg'), foreground: cor('--k-text'), cursor: cor('--k-text'), selectionBackground: `${cor('--k-accent').replace('rgb', 'rgba').replace(')', ',0.35)')}` });
        const term = new Xterm({ fontFamily: '"JetBrains Mono Variable", monospace', fontSize: 13, cursorBlink: false, disableStdin: !s.do_app, scrollback: 3000, theme: cores(), minimumContrastRatio: 4.5 /* cor do programa (prompt verde no claro media 3,53:1) sobe até o AA */ });
        // o tema do app mudou (preferência ou claro/escuro do sistema): o terminal acompanha, sem refazer a ligação
        const tema = new MutationObserver(() => { term.options.theme = cores(); }); tema.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        const fit = new FitAddon(), procurador = new SearchAddon(); term.loadAddon(fit); term.loadAddon(procurador);
        // endereço http(s) na tela do terminal vira link: abre fora do app, sem dar à página aberta acesso a esta janela
        term.loadAddon(new WebLinksAddon((_ev: MouseEvent, uri: string) => { window.open(uri, '_blank', 'noopener,noreferrer'); }));
        term.open(caixa.current!); xt.current = term; acha.current = procurador;
        term.attachCustomKeyEventHandler((ev) => {
            if (ev.type !== 'keydown' || !ev.ctrlKey || ev.altKey) return true;
            const k = ev.key.toLowerCase(), faz = (f: () => void) => { ev.preventDefault(); f(); return false; };
            if (!ev.shiftKey && k === 'f') return faz(() => setBusca(true));
            if (ev.shiftKey && k === 'c') return faz(() => atalhos.current.copia());
            if (ev.shiftKey && k === 'v') return faz(() => atalhos.current.cola());
            return true;
        });
        let ws: WebSocket | null = null, fim = false;
        const cabe = () => { try { fit.fit(); } catch { /* a tela ainda não tem tamanho */ } };
        const obs = new ResizeObserver(cabe); obs.observe(caixa.current!);
        (async () => {
            // B5: anexar em modo escrita agora pede cartão (uma vez, ao abrir para digitar — não a cada tecla); em dois
            // tempos como o resto do app: sem confirmação o servidor devolve o resumo exato, e aqui confirma-se esse texto.
            const corpoAnexar = { sessao: s.nome, modo: s.do_app ? 'escrita' : 'leitura', passe: passes.get(s.nome) };
            const pedeAnexar = async (c: Record<string, unknown>) => { const r = await posta('o2/terminal/anexar', c).catch(() => null); return { r, d: r ? await r.json().catch(() => ({})) : {} }; };
            let anexo = await pedeAnexar(corpoAnexar);
            if (anexo.r?.status === 428) {
                if (!(await confirma({ titulo: 'Anexar ao terminal', linhas: String(anexo.d.resumo).split('\n'), rotulo: 'Anexar' }))) { setEstado('erro'); setPorque('anexar cancelado'); return; }
                anexo = await pedeAnexar({ ...corpoAnexar, confirmacao: anexo.d.resumo });
            }
            const { r, d } = anexo;
            if (r?.ok) lembraPasse(d, s.nome);
            if (fim) return;
            // o motivo fica na linha de estado, acima do terminal (rodada 10: só "não ligou" não dizia o que fazer)
            if (!r?.ok) { setEstado('erro'); setPorque(d.erro || 'sem conexão com o serviço local'); return; }
            const tokenB64 = btoa(String.fromCharCode(...new TextEncoder().encode(tokenAtual())))
                .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
            ws = new WebSocket(`ws://${window.location.host}/api/k/o2/terminal/ws`, ['koema-term', `tk64.${tokenB64}`, `bilhete.${d.bilhete}`]);
            // porta de app/src/v2/api.ts:52
            // Ao anexar, o servidor pinta um retrato da tela sem a posição do cursor: programa de tela cheia (Claude Code, Codex) desenharia por cima,
            // torto. Uma coluna a menos e, em seguida, o tamanho certo fazem o programa redesenhar a tela inteira (rodada 10).
            const tamanho = (c: number) => { if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'r', c, l: term.rows })); };
            ws.onopen = () => { setEstado('vivo'); cabe(); tamanho(term.cols - 1); window.setTimeout(() => tamanho(term.cols), 250); if (s.do_app) term.focus(); };
            ws.onmessage = (m) => { const o = JSON.parse(String(m.data)); if (o.t === 's') term.write(o.d); else if (o.t === 'fim') setEstado('fim'); };
            ws.onclose = () => { if (!fim) setEstado((e) => { if (e === 'ligando') setPorque('o serviço local recusou o canal (a ponte reiniciou ou o bilhete de 30 segundos venceu); escolha a aba de novo'); return e === 'vivo' ? 'fim' : e === 'ligando' ? 'erro' : e; }); };
            term.onData((x) => { if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'e', d: x })); });
            term.onResize(({ cols, rows }) => { if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'r', c: cols, l: rows })); });
        })();
        return () => { fim = true; obs.disconnect(); tema.disconnect(); ws?.close(); term.dispose(); xt.current = null; acha.current = null; };
    }, [s.nome, s.do_app]);
    const icone = 'w-7 h-7 shrink-0 rounded-k-sm inline-flex items-center justify-center text-koema-muted hover:text-koema-text hover:bg-koema-line/[0.08]';
    return <div className="flex-1 min-h-0 min-w-0 flex flex-col">
        <div className="shrink-0 px-1 pb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 k-meta">
            <p role="status" className="min-w-0 flex-1 basis-[160px] flex items-center gap-x-2"><Ponto tom={estado === 'vivo' ? 'verde' : estado === 'ligando' ? 'azul' : 'neutro'} vivo={estado === 'ligando'} />
                <span className="min-w-0 break-words">{estado === 'vivo' ? (s.do_app ? 'ligado' : 'ligado, só leitura: o que você digitar aqui não chega nesta sessão') : estado === 'ligando' ? 'ligando…' : estado === 'fim' ? 'sessão encerrada' : `não ligou: ${porque || 'sem resposta do serviço local'}`}</span>
                {s.pasta && <span className="truncate">· {casa(s.pasta)}</span>}</p>
            <span data-terminal-acoes className="flex items-center gap-0.5">
                <button className={icone} aria-label="Buscar no histórico do terminal" aria-expanded={busca} title="Buscar no histórico (Ctrl F)" onClick={() => (busca ? fechaBusca() : setBusca(true))}><Search size={14} /></button>
                <button className={icone} aria-label="Copiar o trecho selecionado" title="Copiar a seleção (Ctrl Shift C)" onClick={copia}><Copy size={14} /></button>
                <button className={icone} aria-label="Colar no terminal" title="Colar (Ctrl Shift V)" disabled={!s.do_app} onClick={cola}><ClipboardPaste size={14} /></button>
                {acoes}
            </span>
            {/* rodada 10C (item C): leva o terminal para a conversa. A Koema lê a tela dele pelo servidor; escrever nele depende do modo da conversa (cartão ou Controle total). */}
            {s.do_app && !compacto && <button data-perguntar className="text-koema-accent underline" title="Abre uma conversa nova já com este terminal citado; a Koema lê a tela dele quando você enviar"
                onClick={() => { if (!novaConversa()) return; rascunha(`Sobre o terminal ${s.nome} (aberto por mim no app${s.pasta ? `, em ${casa(s.pasta)}` : ''}): leia a tela dele e `); window.location.assign('#/conversa'); }}>Perguntar à Koema sobre este terminal</button>}
        </div>
        {busca && <form data-terminal-busca role="search" className="shrink-0 mb-1.5 flex items-center gap-1 h-9 pl-3 pr-1 rounded-full border border-koema-line/[0.14] bg-koema-surface focus-within:border-koema-accent/50"
            onSubmit={(e) => { e.preventDefault(); procura(1); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); fechaBusca(); } }}>
            <Search size={14} className="shrink-0 text-koema-faint" />
            <input ref={campoBusca} value={termo} onChange={(e) => { setTermo(e.target.value); setAchou(null); }} aria-label="Buscar no terminal" placeholder="Buscar no histórico deste terminal" className="min-w-0 flex-1 bg-transparent outline-none text-k-sm text-koema-text placeholder:text-koema-faint"
                onKeyDown={(e) => { if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); procura(-1); } }} />
            {achou === false && <span role="status" data-terminal-nada className="k-meta whitespace-nowrap">nada encontrado</span>}
            <button type="button" className={icone} aria-label="Ocorrência anterior" title="Anterior (Shift Enter)" onClick={() => procura(-1)}><ChevronUp size={14} /></button>
            <button type="submit" className={icone} aria-label="Próxima ocorrência" title="Próxima (Enter)"><ChevronDown size={14} /></button>
            <button type="button" className={icone} aria-label="Fechar a busca" title="Fechar (Esc)" onClick={fechaBusca}><X size={14} /></button>
        </form>}
        <div ref={caixa} data-terminal={s.nome} className="flex-1 min-h-0 overflow-hidden rounded-k-sm border border-koema-line/[0.09] p-2" />
    </div>;
}

/** Um terminal ou dois lado a lado (Dividir). O segundo painel escolhe entre as outras sessões; em janela estreita (ou `empilha`) fica embaixo. */
export function Paineis({ sessoes, s, compacto, empilha }: { sessoes: Sessao[]; s: Sessao; compacto?: boolean; empilha?: boolean }) {
    const [segunda, setSegunda] = useState<string | null>(null), outras = sessoes.filter((x) => x.nome !== s.nome), outra = outras.find((x) => x.nome === segunda);
    const dividir = <button data-dividir className="w-7 h-7 shrink-0 rounded-k-sm inline-flex items-center justify-center text-koema-muted hover:text-koema-text hover:bg-koema-line/[0.08] aria-pressed:bg-koema-line/10 aria-pressed:text-koema-text"
        aria-pressed={segunda !== null} aria-label={segunda !== null ? 'Fechar o segundo painel' : 'Dividir em dois painéis'} title={segunda !== null ? 'Voltar a um painel só' : 'Dividir: dois terminais lado a lado'}
        onClick={() => setSegunda(segunda !== null ? null : outras[0]?.nome ?? '')}><Columns2 size={14} /></button>;
    return <div data-paineis={segunda !== null ? 2 : 1} className={`flex-1 min-h-0 flex gap-2 flex-col ${empilha ? '' : 'lg:flex-row'}`}>
        <Tela key={s.nome} s={s} compacto={compacto} acoes={dividir} />
        {segunda !== null && <div className="flex-1 min-h-0 min-w-0 flex flex-col">
            <label className="shrink-0 pb-1.5 flex items-center gap-2 k-meta">Segundo painel
                <select aria-label="Terminal do segundo painel" value={outra?.nome ?? ''} onChange={(e) => setSegunda(e.target.value)} className="h-7 min-w-0 max-w-full px-2 rounded-k-sm bg-koema-line/[0.07] text-k-xs text-koema-text">
                    {!outra && <option value="">{outras.length ? 'escolha um terminal' : 'nenhum outro terminal aberto'}</option>}
                    {outras.map((x) => <option key={x.nome} value={x.nome}>{x.nome}{x.do_app ? '' : ' (leitura)'}</option>)}
                </select></label>
            {outra ? <Tela key={outra.nome} s={outra} compacto />
                : <div className="flex-1 min-h-0 rounded-k-md border border-dashed border-koema-line/20 flex items-center justify-center"><Vazio titulo={outras.length ? 'Escolha o terminal deste painel' : 'Abra outro terminal para dividir'} sub="Cada painel mostra uma sessão; as duas continuam rodando." /></div>}
        </div>}
    </div>;
}

export default function Terminal() {
    const cat = useRota<Catalogo>('o2/terminal/catalogo'), lista = useRota<{ sessoes: Sessao[] }>('o2/terminal/sessoes', 4000);
    const [ativa, setAtiva] = useState(() => decodeURIComponent(window.location.hash.split('/')[2] || ''));
    useEffect(() => { const muda = () => setAtiva(decodeURIComponent(window.location.hash.split('/')[2] || '')); window.addEventListener('hashchange', muda); return () => window.removeEventListener('hashchange', muda); }, []);
    const [novo, setNovo] = useState(false), [raiz, setRaiz] = useState(''), [sub, setSub] = useState('');
    useEsc(novo, () => setNovo(false));
    const sessoes = lista.dado?.sessoes || [], doApp = sessoes.filter((s) => s.do_app), s = sessoes.find((x) => x.nome === ativa) || (ativa ? undefined : doApp[0]);
    const escolhe = (nome: string) => { setAtiva(nome); window.history.replaceState(null, '', nome ? `#/terminal/${encodeURIComponent(nome)}` : '#/terminal'); };
    if (cat.erro || lista.erro || (cat.dado === null && !cat.carregando)) return <div className="k-card"><Vazio erro titulo="Não consegui consultar os terminais" sub="O serviço local não respondeu a esta consulta." acao={<button className="k-btn" onClick={() => { cat.denovo(); lista.denovo(); }}>Tentar novamente</button>} /></div>;
    if (!cat.dado || !lista.dado) return <Esqueleto linhas={2} oQue="o terminal" />;
    const c = cat.dado, cheio = doApp.length >= c.limite;
    // Rodada 10: um clique no lançador abre (o servidor ainda pede a confirmação dele). Antes eram cinco: menu, lista fechada que nascia em
    // "Shell", escolher, "Abrir" e a confirmação. O Claude Code fica fora do menu, direto na barra; a pasta é a escolhida no menu (padrão: a primeira).
    const direto = c.lancadores.find((l) => l.id === 'claude' && l.instalado), bloqueio = cheio ? `Limite de ${c.limite} terminais do app: encerre um antes` : undefined;
    const abre = async (lancador: string) => {
        const pasta = `${raiz || c.raizes[0]}${sub.trim() ? `/${sub.trim().replace(/^\/+/, '')}` : ''}`;
        // onda 18d (P1-2): marcar a pasta como confiável (preferência ligada) é feito pelo servidor dentro do "abrir", depois desta confirmação
        const d = await comConfirmacao('abrir', { lancador, pasta }, 'Abrir um terminal?', 'Abrir o terminal');
        if (d) { setNovo(false); setSub(''); lista.denovo(); escolhe(String(d.sessao)); }
    };
    const encerra = async (x: Sessao) => { if (await comConfirmacao('encerrar', { sessao: x.nome }, 'Encerrar este terminal?', 'Encerrar', true)) { if (x.nome === s?.nome) escolhe(''); lista.denovo(); } };
    const campo = 'h-8 px-2 rounded-k-sm bg-koema-line/[0.07] text-k-sm text-koema-text max-w-full';
    const linha = 'w-full min-h-8 px-2 py-1.5 rounded-k-sm text-left text-k-sm text-koema-text enabled:hover:bg-koema-line/[0.07] disabled:text-koema-muted disabled:cursor-default';
    return (
        <div className="h-full min-h-[420px] flex flex-col gap-2">
            <div className="shrink-0 flex flex-wrap items-center gap-1.5">
                <div role="tablist" aria-label="Terminais" className="min-w-0 flex flex-wrap items-center gap-1">
                    {sessoes.map((x) => <span key={x.nome} className={`inline-flex items-center h-8 rounded-k-sm ${x.nome === s?.nome ? 'bg-koema-line/10' : 'hover:bg-koema-line/[0.06]'}`}>
                        <button role="tab" aria-selected={x.nome === s?.nome} onClick={() => escolhe(x.nome)} title={x.do_app ? `${x.nome} · aberto pelo app${x.pasta ? ` em ${casa(x.pasta)}` : ''}` : `${x.nome} · sessão que já existia: só leitura`}
                            className={`h-8 pl-2.5 ${x.do_app ? 'pr-1' : 'pr-2.5'} text-k-sm ${x.nome === s?.nome ? 'text-koema-text font-medium' : 'text-koema-muted'}`}>{x.do_app ? c.lancadores.find((l) => l.id === x.lancador)?.nome || x.nome : x.nome}{!x.do_app && <span className="ml-1.5 text-k-xs text-koema-faint">leitura</span>}</button>
                        {x.do_app && <button onClick={() => void encerra(x)} aria-label={`Encerrar o terminal ${x.nome}`} title="Encerrar este terminal" className="w-6 h-6 mr-1 rounded flex items-center justify-center text-koema-muted hover:text-koema-danger hover:bg-koema-danger/10"><X size={13} /></button>}
                    </span>)}
                </div>
                <span className="relative ml-auto flex items-center gap-1.5">
                    {direto && <button className="k-btn k-btn-sm k-btn-primary" disabled={cheio} title={bloqueio || `Abre ${casa(direto.comando)}; o servidor confirma o comando e a pasta antes`} onClick={() => void abre(direto.id)}><Plus size={14} />{direto.nome}</button>}
                    <button className="k-btn k-btn-sm" aria-label="Novo terminal" aria-expanded={novo} aria-haspopup="dialog" disabled={cheio} title={bloqueio} onClick={() => setNovo((v) => !v)}>{direto ? 'Outros' : <><Plus size={14} />Novo terminal</>}</button>
                    {novo && <>
                        <button aria-hidden tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setNovo(false)} />
                        <div role="dialog" aria-label="Novo terminal" className="k-shell absolute z-50 right-0 top-full mt-2 w-[min(360px,calc(100vw-32px))] p-3 text-left space-y-2.5">
                            <ul aria-label="O que abrir" className="-mx-1 max-h-[36vh] overflow-y-auto">
                                {/* Koema não tem linha de comando: o harness roda dentro do app e a tela dele é a Conversa */}
                                <li><button className={linha} onClick={() => { setNovo(false); if (novaConversa()) window.location.assign('#/conversa'); }}>Koema<span className="block k-meta">Conversa nova, na tela Conversa: a Koema roda dentro do app, não no terminal.</span></button></li>
                                {c.lancadores.filter((l) => l !== direto).map((l) => <li key={l.id}><button data-lancador={l.id} className={linha} disabled={!l.instalado} title={l.instalado ? casa(l.comando) : undefined} onClick={() => void abre(l.id)}>{l.nome}
                                    {!l.instalado && <span className="block k-meta">Não instalado nesta máquina: falta {casa(l.comando)}.</span>}</button></li>)}
                            </ul>
                            {c.raizes.length > 1 ? <label className="block text-k-sm text-koema-muted">Em qual pasta
                                <select aria-label="Pasta permitida" className={`${campo} mt-1 w-full`} value={raiz || c.raizes[0]} onChange={(e) => setRaiz(e.target.value)}>{c.raizes.map((r) => <option key={r} value={r}>{casa(r)}</option>)}</select></label>
                                : <p className="text-k-sm text-koema-muted">Abre em <span data-raiz className="text-koema-text break-all">{casa(c.raizes[0])}</span></p>}
                            <label className="block text-k-sm text-koema-muted">Subpasta (opcional)
                                <input aria-label="Subpasta" className={`${campo} mt-1 w-full outline-none focus:outline focus:outline-2 focus:outline-koema-accent`} value={sub} placeholder="ex.: work/projeto" onChange={(e) => setSub(e.target.value)}
                                    onKeyDown={(e) => { const l = direto || c.lancadores.find((x) => x.id === 'claude' && x.instalado) || c.lancadores.find((x) => x.instalado); if (e.key === 'Enter' && l) { e.preventDefault(); void abre(l.id); } }} /></label>{/* Enter no campo abre (lançador da barra, ou Claude Code) */}
                            <p className="k-meta">Um clique abre na pasta acima. O terminal roda com os seus poderes nesta máquina, só dentro das pastas permitidas; o servidor mostra o comando exato antes de abrir.</p>
                            <div className="flex justify-end"><button className="k-btn k-btn-sm" onClick={() => setNovo(false)}>Cancelar</button></div>
                        </div>
                    </>}
                </span>
            </div>
            {s ? <Paineis key={s.nome} sessoes={sessoes} s={s} />
                : <div className="k-card flex-1 flex items-center justify-center"><Vazio titulo={ativa ? 'Esta sessão não está disponível' : sessoes.length ? 'Escolha um terminal acima' : 'Nenhum terminal aberto'} acao={ativa ? <button className="k-btn" onClick={lista.denovo}>Tentar novamente</button> : undefined} sub={`${direto ? `“${direto.nome}” abre direto; “Outros” lista os demais lançadores` : '“Novo terminal” lista os lançadores'} (até ${c.limite} terminais). Ele continua rodando se você fechar a janela; ao voltar, é só escolher de novo. ${sessoes.length - doApp.length ? `${plural(sessoes.length - doApp.length, 'sessão que já existia aparece', 'sessões que já existiam aparecem')} só para leitura.` : ''}`} /></div>}
            <SessaoRemota />
        </div>
    );
}
