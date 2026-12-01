/* eslint-disable react-refresh/only-export-components */
// Primitivos da v2: um por conceito (cartão, seção, chip, vazio, esqueleto, erro, fonte, diálogo, aviso, markdown).
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { confirmacaoAberta, confirmacaoClicada, confirmacaoCancelada, podeConfirmarAqui, PRECISA_APP } from './api';

export type Tom = 'neutro' | 'azul' | 'verde' | 'ambar' | 'vermelho' | 'roxo';
const TOM: Record<Tom, string> = {
    neutro: 'text-koema-muted border-koema-line/10 bg-koema-line/[0.05]',
    azul: 'text-koema-accent border-koema-accent/30 bg-koema-accent/10',
    verde: 'text-koema-ok border-koema-ok/30 bg-koema-ok/10',
    ambar: 'text-koema-warn border-koema-warn/35 bg-koema-warn/10',
    vermelho: 'text-koema-text border-koema-danger/55 bg-koema-danger/10', // texto no tom principal: vermelho sobre vermelho a 10% media 4,04:1 no escuro; a cor fica na borda e no ponto
    roxo: 'text-koema-violet border-koema-violet/30 bg-koema-violet/10',
};
const PONTO: Record<Tom, string> = { neutro: 'bg-koema-faint', azul: 'bg-koema-accent', verde: 'bg-koema-ok', ambar: 'bg-koema-warn', vermelho: 'bg-koema-danger', roxo: 'bg-koema-violet' };

export const Ponto = ({ tom = 'neutro', vivo, title }: { tom?: Tom; vivo?: boolean; title?: string }) =>
    <span title={title} className={`k-dot ${PONTO[tom]}`} style={vivo ? { animation: 'k-blink 1.4s ease-in-out infinite' } : undefined} />;

export const Chip = ({ tom = 'neutro', ponto, children, title }: { tom?: Tom; ponto?: boolean; children: ReactNode; title?: string }) =>
    <span title={title} className={`k-badge ${TOM[tom]}`}>{ponto && <Ponto tom={tom} />}{children}</span>;

export const Secao = ({ titulo, n, direita, children }: { titulo: string; n?: ReactNode; direita?: ReactNode; children: ReactNode }) => (
    <section className="min-w-0">
        <header className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-1 mb-2 min-h-[24px]">
            <h2 className="!text-k-md !font-semibold !tracking-normal text-koema-text whitespace-nowrap">{titulo}</h2>
            {n != null && <span className="text-k-sm text-koema-faint whitespace-nowrap">{n}</span>}
            {direita && <span className="ml-auto text-k-xs text-koema-faint text-right">{direita}</span>}
        </header>
        {children}
    </section>
);

/** Título de tela (rodada 10, padronização): a frase que diz o estado da tela, sempre no mesmo tamanho e peso. Uma por tela. */
export const TituloTela = ({ children, className = '', ...resto }: { children: ReactNode; className?: string } & Record<`data-${string}`, string | undefined>) =>
    <h2 {...resto} className={`px-1 !text-k-lg !font-semibold !tracking-normal text-koema-text break-words ${className}`}>{children}</h2>;

/** Campo de formulário (rodada 10, padronização): rótulo visível em cima, controle embaixo, dica curta por último. */
export const Campo = ({ rotulo, dica, children }: { rotulo: string; dica?: string; children: ReactNode }) =>
    <label className="block text-k-sm text-koema-muted">{rotulo}{children}{dica && <span className="block k-meta mt-0.5">{dica}</span>}</label>;

/** Divulgação progressiva: o detalhe técnico (terminal, JSON, hash, caminho, texto inteiro) fica dobrado atrás de um rótulo curto.
 *  Elemento nativo: abre com clique, Enter ou espaço e o leitor de tela anuncia aberto/fechado sem código nosso. */
export const Detalhe = ({ rotulo = 'Ver detalhe', children, className = '' }: { rotulo?: ReactNode; children: ReactNode; className?: string }) => (
    <details className={`k-detalhe ${className}`}><summary>{rotulo}</summary><div className="mt-2 space-y-2">{children}</div></details>
);

/** Lista secundária resumida numa linha (título, contagem, resumo) que abre ao clicar. A tela fica com um bloco dominante só. */
export const Dobra = ({ titulo, n, resumo, aberta, alterna, tom, id, children }: { titulo: string; n?: ReactNode; resumo?: ReactNode; aberta: boolean; alterna: () => void; tom?: 'ambar'; id?: string; children: ReactNode }) => (
    <section className="k-card min-w-0">
        <h2 className="!text-k-md !font-normal !tracking-normal">
            <button id={id} aria-expanded={aberta} onClick={alterna} className="group w-full min-h-[52px] text-left flex items-center gap-3 px-4 py-2.5 hover:bg-koema-line/[0.04]">{/* com o ponteiro em cima o fundo clareia: o terciário cairia a 4,21:1 no escuro, então sobe ao secundário (o token não muda) */}
                <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2"><span className="font-semibold text-koema-text">{titulo}</span>{n != null && <span className={`text-k-sm font-semibold ${tom === 'ambar' ? 'text-koema-warn' : 'text-koema-faint group-hover:text-koema-muted'}`}>{n}</span>}</span>
                    {resumo && !aberta && <span className="block k-meta group-hover:text-koema-muted truncate">{resumo}</span>}
                </span>
                <Seta aberta={aberta} />
            </button>
        </h2>
        {aberta && <div className="border-t border-koema-line/[0.07]">{children}</div>}
    </section>
);

/** Falha de consulta tem ação própria; nunca significa lista vazia. */
export const Falha = ({ titulo, sub, acao, tentar = () => window.location.reload() }: { titulo: string; sub?: ReactNode; acao?: ReactNode; tentar?: () => void }) => (
    <div role="alert" className="px-5 py-7 text-center">
        <p className="text-k-md font-semibold text-koema-danger">{titulo}</p>
        {sub && <p className="text-k-sm text-koema-muted mt-1 max-w-md mx-auto">{sub}</p>}
        <div className="mt-3">{acao || <button className="k-btn" onClick={tentar}>Tentar novamente</button>}</div>
    </div>
);

/** Compatibilidade com telas existentes: erro delega a Falha, vazio só descreve ausência. */
export const Vazio = ({ titulo, sub, erro, acao }: { titulo: string; sub?: ReactNode; erro?: boolean; acao?: ReactNode }) => erro
    ? <Falha titulo={titulo} sub={sub} acao={acao} />
    : <div className="px-5 py-7 text-center">
        <p className="text-k-md font-semibold text-koema-text">{titulo}</p>
        {sub && <p className="text-k-sm text-koema-muted mt-1 max-w-md mx-auto">{sub}</p>}
        {acao && <div className="mt-3">{acao}</div>}
    </div>;

/** Carregando com tempo limite: depois de 8 s sem dado, diz que está demorando e oferece recarregar (nunca fica pulsando para sempre). */
export const Esqueleto = ({ linhas = 4, oQue = 'esta tela' }: { linhas?: number; oQue?: string }) => {
    const [demorou, setDemorou] = useState(false);
    useEffect(() => { const t = window.setTimeout(() => setDemorou(true), 8000); return () => window.clearTimeout(t); }, []);
    if (demorou) return <div className="k-card"><Vazio titulo="Está demorando mais que o normal" sub={`Faz mais de 8 segundos que ${oQue} espera resposta do serviço local. Pode ser só lentidão; os dados aparecem sozinhos se chegarem.`}
        acao={<button className="k-btn" onClick={() => window.location.reload()}>Recarregar</button>} /></div>;
    return (
        <div aria-busy="true" role="status" aria-label="Carregando" className="space-y-3">
            <div className="k-skeleton h-36" />
            {Array.from({ length: linhas - 1 }, (_, i) => <div key={i} className="k-skeleton h-16" />)}
        </div>
    );
};

/** Resumo falado da tela que se atualiza sozinha: invisível, lido pelo leitor de tela só quando o texto muda. */
export const Falado = ({ children }: { children: string }) => <p role="status" aria-live="polite" className="sr-only">{children}</p>;

export const Fonte = ({ partes }: { partes: (string | null | undefined)[] }) => {
    const t = partes.filter(Boolean).join(' · ') || 'indisponível';
    return <details className="k-detalhe px-1 mt-2"><summary>De onde vêm estes dados</summary><p className="k-meta font-mono break-words pb-1">{t}</p></details>;
};

/** Texto que veio de nota, modelo ou agente: sempre Markdown renderizado; HTML embutido é ignorado pelo react-markdown. */
export const Md = ({ children, className = '' }: { children: string; className?: string }) => (
    <div className={`k-md ${className}`}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ children: c }) => <span className="underline">{c}</span> }}>{children}</ReactMarkdown>
    </div>
);

/** HTML seguro em iframe sandbox: para gráficos/diagramas/renderizações que o agente devolve como HTML.
 *  O sandbox bloqueia scripts, formulários e navegação; só permite estilos e mesma origem para CSS inline.
 *  Altura fixa com scroll interno; sem dependência externa (mermaid/katex podem ser injetados via srcdoc se necessário). */
export const HtmlSeguro = ({ html, titulo = 'Conteúdo renderizado', altura = 320 }: { html: string; titulo?: string; altura?: number }) => {
    if (!html || !html.trim()) return null;
    // Sanitização mínima: remove tags script/event handlers antes do srcdoc. O sandbox já isola, mas defesa em profundidade.
    const limpo = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\bon\w+\s*=\s*["'][^"']*["']/gi, '').replace(/\bon\w+\s*=\s*[^\s>]*/gi, '');
    const srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;padding:12px;font-family:system-ui,sans-serif;color:#1a1a1a;background:#fff;overflow:auto}img,svg{max-width:100%;height:auto}</style></head><body>${limpo}</body></html>`;
    return (
        <figure className="k-card p-0 overflow-hidden">
            <figcaption className="px-4 py-2 text-k-xs text-koema-muted border-b border-koema-line/[0.07]">{titulo}</figcaption>
            <iframe
                title={titulo}
                srcDoc={srcdoc}
                sandbox="allow-same-origin allow-popups-to-escape-sandbox"
                style={{ width: '100%', height: altura, border: 'none', display: 'block' }}
                aria-label={titulo}
            />
        </figure>
    );
};

export const Indicador = ({ rotulo, valor, unidade, sub, tom }: { rotulo: string; valor: ReactNode; unidade?: string; sub?: ReactNode; tom?: 'ambar' | 'vermelho' }) => (
    <div className="k-card px-4 py-3.5">
        <p className="k-label">{rotulo}</p>
        <p className={`mt-1.5 text-[28px] leading-none font-semibold tracking-tight ${tom === 'ambar' ? 'text-koema-warn' : tom === 'vermelho' ? 'text-koema-danger' : 'text-koema-text'}`}>
            {valor}{unidade && <span className="text-k-sm font-medium text-koema-faint ml-1">{unidade}</span>}
        </p>
        <p className="k-meta mt-1.5 min-h-[17px]">{sub}</p>
    </div>
);

// ── aviso de resultado (toast)
type Aviso = { id: number; texto: string; erro?: boolean };
let empurra: (a: Aviso) => void = () => {};
export const avisa = (texto: string, erro?: boolean) => empurra({ id: Date.now() + Math.random(), texto, erro });
export const Avisos = () => {
    const [l, setL] = useState<Aviso[]>([]);
    useEffect(() => {
        empurra = (a) => { setL((x) => [...x, a]); window.setTimeout(() => setL((x) => x.filter((y) => y.id !== a.id)), 5200); };
        return () => { empurra = () => {}; };
    }, []);
    return <div className="fixed z-[120] bottom-14 left-1/2 -translate-x-1/2 flex flex-col gap-2 items-center px-4 w-full max-w-lg pointer-events-none">
        {l.map((a) => <div key={a.id} role="status" className={`k-shell !rounded-k-md px-4 py-2.5 text-k-sm font-medium ${a.erro ? 'text-koema-danger' : 'text-koema-text'}`}>{a.texto}</div>)}
    </div>;
};

// ── diálogo de confirmação: foco nasce em Cancelar, Esc e clique fora cancelam. Nenhum gesto aprova sozinho.
/** `outra`: segunda ação, menos enfatizada (o diálogo devolve 'outra'). */
export interface Pergunta { titulo: string; linhas: string[]; rotulo: string; perigo?: boolean; comTexto?: string; outra?: string; cancelar?: string; pedido?: string; agenda?: boolean }
const TECNICO = 'Detalhe técnico: ', CERCA = '────────';
// cabeçalho YAML de um SKILL.md (--- name/description ---) → [rótulo, valor] legíveis; sem cabeçalho, nada
const resumoCabecalho = (l: string[]): [string, string][] => {
    if (l[0]?.trim() !== '---') return [];
    const fim = l.indexOf('---', 1), campos = Object.fromEntries(l.slice(1, fim > 0 ? fim : undefined).map((x) => x.match(/^(\w[\w-]*):\s*(.*)$/)).filter(Boolean).map((m) => [m![1].toLowerCase(), m![2].replace(/^["']|["']$/g, '')]));
    return ([['name', 'Nome'], ['description', 'O que faz'], ['version', 'Versão']] as const).filter(([k]) => campos[k]).map(([k, r]) => [r, campos[k]]);
};
let pergunta: (p: Pergunta) => Promise<string | true | null> = async () => null;
export const confirma = (p: Pergunta) => pergunta(p);
export const Dialogo = () => {
    const [p, setP] = useState<(Pergunta & { resolve: (v: string | true | null) => void }) | null>(null);
    const [texto, setTexto] = useState('');
    const caixa = useRef<HTMLDivElement>(null);
    const antes = useRef<Element | null>(null);
    useEffect(() => {
        pergunta = (q) => new Promise((resolve) => { window.koemaModulos?.dialogo(true); antes.current = document.activeElement; setTexto(''); setP({ ...q, resolve }); });
        return () => { window.koemaModulos?.dialogo(false); pergunta = async () => null; };
    }, []);
    // Onda 18e (P2-7): o diálogo aparecer é o que marca o pedido do servidor como "aberto"; o clique no botão é o que libera o token.
    // Onda 18f (P1-1): só o pedido DESTE diálogo (achado pelo texto dele); "outra" e Cancelar não liberam nada; no navegador fora do
    // ensaio a liberação é recusada pela ponte e o diálogo diz que a ação precisa do app.
    const marcado = useRef<Promise<unknown>>(Promise.resolve());
    const [semApp, setSemApp] = useState<string | null>(null);
    // onda 18g: pedido escolhido sem o resumo no texto do diálogo → o resumo aparece aqui, e o botão só libera depois de ele estar à vista
    const [aprova, setAprova] = useState<string | null>(null), visto = useRef(false);
    useEffect(() => { visto.current = Boolean(aprova); }, [aprova]);
    useEffect(() => {
        if (!p) return;
        setSemApp(null); setAprova(null); visto.current = false;
        marcado.current = confirmacaoAberta(p.pedido, p.agenda).then(async (d) => { if (d && !d.peloId) setAprova(d.resumo); if (d && !(await podeConfirmarAqui())) setSemApp(PRECISA_APP); return d; });
        caixa.current?.querySelector<HTMLElement>(p.comTexto ? 'textarea' : '[data-cancelar]')?.focus();
    }, [p]);
    // Só devolve a vista depois de React retirar o diálogo do documento.
    useEffect(() => { if (!p) window.koemaModulos?.dialogo(false); }, [p]);
    if (!p) return null;
    const fecha = (v: string | true | null) => { if (v !== true) confirmacaoCancelada(); p.resolve(v); setP(null); (antes.current as HTMLElement | null)?.focus?.(); };
    const ok = async () => {
        if (p.comTexto && !texto.trim()) return caixa.current?.querySelector('textarea')?.focus();
        const d = (await marcado.current) as { peloId: boolean } | null;
        if (d && !d.peloId && !visto.current) return; // o resumo do pedido ainda não apareceu: este clique não libera nada
        const erro = await confirmacaoClicada();
        if (erro) return setSemApp(erro); // fica aberto dizendo por quê; Cancelar fecha
        fecha(p.comTexto ? texto.trim() : true);
    };
    // Linha do servidor que começa por "Detalhe técnico: " (código de conferência, nome de serviço, porta) continua no texto confirmado,
    // mas fica atrás de uma dobra: quem decide lê a frase; quem quer conferir abre.
    const todas = p.linhas.flatMap((l) => l.split('\n')), tecnico = todas.filter((l) => l.startsWith(TECNICO)), linhas = todas.filter((l) => !l.startsWith(TECNICO));
    // onda 18d (P2-7): o texto exato que vai ser gravado (entre linhas "────────") fica atrás de "Ver texto exato"; se for um SKILL.md,
    // à vista vai o resumo legível do cabeçalho (nome e descrição). O texto confirmado continua o mesmo, inteiro.
    const partes: (string | string[])[] = [];
    let bloco: string[] | null = null;
    for (const l of linhas) { if (l === CERCA) { if (bloco) { partes.push(bloco); bloco = null; } else bloco = []; } else if (bloco) bloco.push(l); else partes.push(l); }
    if (bloco) partes.push(bloco);
    let n = 0;
    return (
        <div className="k-palette-backdrop !z-[110]" onMouseDown={(e) => { if (e.target === e.currentTarget) fecha(null); }}
            onKeyDown={(e) => {
                if (e.key === 'Escape') { e.stopPropagation(); return fecha(null); } // só o diálogo fecha: o Esc não chega a quem está por baixo (ex.: sair das Configurações)
                if (e.key !== 'Tab') return; // prende o foco dentro do diálogo
                const f = [...(caixa.current?.querySelectorAll<HTMLElement>('button, textarea, summary') ?? [])], i = f.indexOf(document.activeElement as HTMLElement);
                e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
            }}>
            <div ref={caixa} role="alertdialog" aria-modal="true" aria-label={p.titulo} className="k-shell w-full max-w-md p-5 !bg-koema-surface max-h-[85vh] overflow-y-auto">
                <h3 className="text-koema-text">{p.titulo}</h3>
                {partes.map((x, i) => typeof x === 'string' ? <p key={i} className={`mt-2 text-k-sm break-words ${n++ ? 'text-koema-muted' : 'text-koema-text font-medium'}`}>{x.replace(/\/home\/[^/\s]+/g, '~')}</p>
                    : <div key={i} className="mt-2">{resumoCabecalho(x).map(([k, v]) => <p key={k} className="text-k-sm text-koema-text break-words"><span className="text-koema-muted">{k}:</span> {v}</p>)}
                        <details data-texto-exato className="k-detalhe mt-1"><summary>Ver texto exato</summary><pre className="k-term mt-1 px-2.5 py-2 text-k-xs whitespace-pre-wrap break-words max-h-64 overflow-y-auto">{x.join('\n')}</pre></details></div>)}
                {tecnico.length > 0 && <details data-tecnico className="k-detalhe mt-2"><summary>Detalhe técnico</summary>{tecnico.map((l, i) => <p key={i} className="k-meta font-mono break-all">{l.slice(TECNICO.length)}</p>)}</details>}
                {aprova && <p data-aprova-pedido className="mt-2 text-k-sm text-koema-text break-words"><span className="text-koema-muted">Vai ser aprovado: </span>{aprova.replace(/\/home\/[^/\s]+/g, '~')}</p>}
                {semApp && <p role="alert" data-precisa-app className="mt-3 text-k-sm text-koema-danger">{semApp}</p>}
                {p.comTexto && <textarea rows={3} maxLength={2000} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={p.comTexto} aria-label={p.comTexto} className="glass-input mt-3 !py-2 text-k-sm" />}
                <div data-botoes-dialogo className="sticky -bottom-5 -mx-5 px-5 pt-3 pb-5 mt-2 flex flex-wrap justify-end gap-2 !bg-koema-surface">{/* onda 18e (P2-11): botões sempre à vista no estreito, mesmo com o texto aberto */}
                    <button data-cancelar className="k-btn focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-koema-accent" onClick={() => fecha(null)}>{p.cancelar || 'Cancelar'}</button>
                    {p.outra && <button className="k-btn k-btn-ghost" onClick={() => fecha('outra')}>{p.outra}</button>}
                    <button className={`k-btn ${p.perigo ? 'k-btn-danger' : 'k-btn-primary'}`} onClick={ok} disabled={semApp === PRECISA_APP}>{p.rotulo}</button>
                </div>
            </div>
        </div>
    );
};

// Esc com a lista de um <select> aberta fecha SÓ a lista (rodada 10: a lista passou a ser desenhada pela página e o Esc chegava a quem
// está por baixo: saía das Configurações, fechava o menu). Registrado na carga do módulo, antes de qualquer outro ouvinte de tecla do app.
window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    try { if ((e.target as Element | null)?.closest?.('select')?.matches(':open')) e.stopImmediatePropagation(); } catch { /* motor sem :open: a lista é a do sistema e o Esc nem chega aqui */ }
}, true);

/** Esc fecha um painel aberto mesmo quando o foco ficou fora dele (aberto com o mouse). */
export function useEsc(aberto: boolean, fecha: () => void) {
    useEffect(() => {
        if (!aberto) return;
        const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role=alertdialog]')) { e.stopPropagation(); fecha(); } };
        window.addEventListener('keydown', f, true); return () => window.removeEventListener('keydown', f, true);
    }, [aberto, fecha]);
}

/** Linha que abre e fecha no clique (texto longo cortado em 2 linhas; nada de parede de texto). */
export const useAbertos = () => {
    const [s, setS] = useState<Set<string>>(new Set());
    return { aberto: (k: string) => s.has(k), alterna: (k: string) => setS((a) => { const n = new Set(a); if (n.has(k)) n.delete(k); else n.add(k); return n; }) };
};
export const Seta = ({ aberta }: { aberta: boolean }) =>
    <span aria-hidden className={`inline-block text-koema-faint transition-transform ${aberta ? 'rotate-90' : ''}`}>›</span>;
