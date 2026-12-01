/* eslint-disable react-refresh/only-export-components -- a regra de derivação e o gancho de pintura moram junto do desenho */
// Onda ação e extensões (item 5) · Automações em GRAFO: a mesma automação da lista, desenhada como nós e ligações (SVG e HTML próprios,
// sem biblioteca). Direção: para o dono; a única ação é ver o caminho (e mexer nele); o destaque é o grafo. Variação baixa; cor só para estado
// (verde percorrido, vermelho falhou, âmbar fixado, azul rodando); nenhum movimento além do arrasto. A LISTA continua sendo a outra visão do
// mesmo fluxo (e o caminho de teclado e de leitor de tela); as ligações são DERIVADAS da lista (a definição não guarda ligações).
// Arrastar um nó grava só o DESENHO (`f/desenho`): a definição, a versão e a versão ativa não mudam.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Zap, Flag, Maximize2, Minus, Plus, LayoutGrid } from 'lucide-react';
import { pega, posta, useRota } from './api';
import { PASSO_FIM as FIM, destinoSeguinte } from '../../servidor/fluxos/topologia.mjs';

export interface NoG { id: string; classe: 'gatilho' | 'passo' | 'fim'; tipo: string | null; titulo: string; sub?: string; estado?: string | null; ms?: number | null; erro?: string }
export interface LigG { de: string; saida: string; para: string; percorrida?: boolean }
interface DefG { gatilhos: { id: string; tipo: string }[]; passos: { id: string; tipo: string; nome?: string; proximo?: string; params: Record<string, unknown> }[] }
type Pos = Record<string, [number, number]>;

// onda 18h (P2-6): nó mais largo e com duas linhas para a frase do passo ("grava um aviso para a t…" cortava no meio)
const L = 200, A = 70, VAO_X = 56, VAO_Y = 22;
const noDoGatilho = (g: { id?: string }, i: number) => `@gatilho:${typeof g?.id === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(g.id) ? g.id : i + 1}`;
/** A mesma regra do servidor (`servidor/fluxos/grafo.mjs`, `derivarGrafo`): lista → nós e ligações. Serve para o rascunho em memória. */
export function derivar(def: DefG, rotulo: { tipo: (t: string) => string; gatilho: (t: string) => string; frase: (t: string) => string }): { nos: NoG[]; ligacoes: LigG[] } {
    const passos = def.passos, primeiro = passos[0]?.id ?? FIM;
    const nos: NoG[] = [...def.gatilhos.map((g, i) => ({ id: noDoGatilho(g, i), classe: 'gatilho' as const, tipo: g.tipo, titulo: rotulo.gatilho(g.tipo) })),
        ...passos.map((p) => ({ id: p.id, classe: 'passo' as const, tipo: p.tipo, titulo: p.nome || rotulo.tipo(p.tipo), sub: rotulo.frase(p.tipo) })), { id: FIM, classe: 'fim', tipo: 'fim', titulo: 'Fim' }];
    const ligacoes: LigG[] = def.gatilhos.map((g, i) => ({ de: noDoGatilho(g, i), saida: 'dispara', para: primeiro }));
    passos.forEach((p, i) => {
        const destino = destinoSeguinte(passos, i);
        if (destino !== null)
            ligacoes.push({ de: p.id, saida: p.tipo === 'condicao' ? 'verdadeiro' : 'segue', para: destino });
        if (p.tipo !== 'condicao') return;
        if (p.params?.se_falso !== 'pular') return void ligacoes.push({ de: p.id, saida: 'falso', para: FIM });
        const alvo = passos.findIndex((x) => x.id === p.params.pular_ate);
        if (alvo > i) ligacoes.push({ de: p.id, saida: 'falso', para: passos[alvo].id });
    });
    return { nos, ligacoes };
}
/** Leiaute automático: gatilhos empilhados à esquerda, passos em fila na ordem da lista, Fim à direita. */
function organizar(nos: NoG[]): Pos {
    const pos: Pos = {}; let g = 0, p = 0;
    for (const n of nos) pos[n.id] = n.classe === 'gatilho' ? [0, g++ * (A + VAO_Y)] : [(++p) * (L + VAO_X), 0];
    return pos;
}
const COR: Record<string, string> = { certo: 'rgb(var(--k-ok))', chegou: 'rgb(var(--k-ok))', disparou: 'rgb(var(--k-ok))', falhou: 'rgb(var(--k-danger))', fixado: 'rgb(var(--k-warn))', rodando: 'rgb(var(--k-accent))' };
const ROTULO_ESTADO: Record<string, string> = { certo: 'certo', falhou: 'falhou', fixado: 'fixado', pulado: 'pulado', adiado: 'adiado: esperando o modelo', rodando: 'rodando', nao_percorrido: 'não percorrido', cancelado: 'cancelado', disparou: 'disparou', chegou: 'chegou ao fim' };

/** O canvas: nós (botões) e ligações (curvas). `aoMover` ausente = só leitura (não arrasta). */
export function TelaGrafo({ nos, ligacoes, desenho, selecionado, aoSelecionar, aoMover, rotulo }: { nos: NoG[]; ligacoes: LigG[]; desenho: Pos; selecionado?: string | null; aoSelecionar?: (id: string) => void; aoMover?: (pos: Pos) => void; rotulo: string }) {
    const auto = useMemo(() => organizar(nos), [nos]);
    const [solto, setSolto] = useState<Pos>({}), [vista, setVista] = useState({ x: 24, y: 28, z: 1 }), caixa = useRef<HTMLDivElement>(null);
    const [arrasto, setArrasto] = useState<{ id: string | null; x0: number; y0: number; px: number; py: number; moveu: boolean } | null>(null);
    const pos = (id: string): [number, number] => solto[id] ?? desenho[id] ?? auto[id] ?? [0, 0];
    const limites = () => { const xs = nos.map((n) => pos(n.id)[0]), ys = nos.map((n) => pos(n.id)[1]); return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs) + L, y2: Math.max(...ys) + A + 70 }; };
    const ajustar = () => { const c = caixa.current, b = limites(); if (!c || !nos.length) return; const z = Math.max(0.8, Math.min(1, /* onda 18f (P3-13): enquadrar nunca deixa o texto abaixo de ~10 px; o resto se vê arrastando */ (c.clientWidth - 48) / (b.x2 - b.x1), (c.clientHeight - 48) / (b.y2 - b.y1))); setVista({ x: 24 - b.x1 * z, y: 28 - b.y1 * z, z }); };
    useEffect(() => { ajustar(); }, [nos.length]); // eslint-disable-line react-hooks/exhaustive-deps -- abre já enquadrado; depois quem manda é a pessoa
    const baixa = (e: React.PointerEvent, id: string | null) => { if (e.button !== 0) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); const [x, y] = id ? pos(id) : [vista.x, vista.y]; setArrasto({ id, x0: e.clientX, y0: e.clientY, px: x, py: y, moveu: false }); e.stopPropagation(); };
    const move = (e: React.PointerEvent) => {
        if (!arrasto) return; const dx = e.clientX - arrasto.x0, dy = e.clientY - arrasto.y0;
        if (!arrasto.moveu && Math.hypot(dx, dy) < 4) return;
        if (!arrasto.moveu) setArrasto({ ...arrasto, moveu: true });
        if (arrasto.id === null) setVista((v) => ({ ...v, x: arrasto.px + dx, y: arrasto.py + dy }));
        else if (aoMover) setSolto((s) => ({ ...s, [arrasto.id!]: [Math.round(arrasto.px + dx / vista.z), Math.round(arrasto.py + dy / vista.z)] }));
    };
    const solta = () => {
        const a = arrasto; setArrasto(null); if (!a) return;
        if (a.id && !a.moveu) return aoSelecionar?.(a.id);
        if (a.id && a.moveu && aoMover) aoMover(Object.fromEntries(nos.map((n) => [n.id, pos(n.id)]))); // grava o desenho inteiro; a definição não muda
    };
    const zoom = (f: number) => setVista((v) => ({ ...v, z: Math.max(0.6, Math.min(1.6, Math.round(v.z * f * 100) / 100)) }));
    const ancora = (id: string, lado: 'sai' | 'entra'): [number, number] => { const [x, y] = pos(id); return [lado === 'sai' ? x + L : x, y + A / 2]; };
    return <div data-grafo className="relative rounded-k-md border border-koema-line/10 bg-koema-line/[0.03] overflow-hidden select-none" style={{ height: 300 }}>
        <div ref={caixa} role="group" aria-label={rotulo} className="absolute inset-0 touch-none" style={{ cursor: arrasto?.id === null ? 'grabbing' : 'grab' }} onPointerDown={(e) => baixa(e, null)} onPointerMove={move} onPointerUp={solta} onPointerCancel={solta}>
            <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${vista.x}px, ${vista.y}px) scale(${vista.z})` }}>
                <svg className="absolute left-0 top-0 overflow-visible pointer-events-none" width="1" height="1" aria-hidden>
                    {ligacoes.map((l) => { const [x1, y1] = ancora(l.de, 'sai'), [x2, y2] = ancora(l.para, 'entra'), falso = l.saida === 'falso', dy = falso ? 64 : 0, cor = l.percorrida ? 'rgb(var(--k-ok))' : 'rgb(var(--k-line) / .32)';
                        const d = `M ${x1} ${y1} C ${x1 + 46} ${y1 + dy}, ${x2 - 46} ${y2 + dy}, ${x2} ${y2}`, mx = (x1 + x2) / 2, my = (y1 + y2) / 2 + dy * 0.75;
                        return <g key={`${l.de}>${l.saida}>${l.para}`} data-ligacao={`${l.de}>${l.saida}>${l.para}`} data-percorrida={l.percorrida ? 'sim' : 'nao'}>
                            <path d={d} fill="none" stroke={cor} strokeWidth={l.percorrida ? 2.5 : 1.5} strokeDasharray={falso && !l.percorrida ? '5 4' : undefined} />
                            <path d={`M ${x2 - 7} ${y2 - 4} L ${x2} ${y2} L ${x2 - 7} ${y2 + 4}`} fill="none" stroke={cor} strokeWidth={l.percorrida ? 2.5 : 1.5} />
                            {(l.saida === 'verdadeiro' || falso) && <text x={mx} y={my - 5} textAnchor="middle" fontSize="11" fill="rgb(var(--k-muted))">{falso ? 'não' : 'sim'}</text>}</g>; })}
                </svg>
                {nos.map((n) => { const [x, y] = pos(n.id), cor = n.estado ? COR[n.estado] : undefined, apagado = n.estado === 'pulado' || n.estado === 'nao_percorrido';
                    return <button key={n.id} type="button" data-no={n.id} data-estado={n.estado ?? ''} aria-pressed={selecionado === n.id} aria-label={`${n.titulo}${n.estado ? `: ${ROTULO_ESTADO[n.estado] || n.estado}` : ''}`} title={n.erro || n.sub || n.titulo}
                        onPointerDown={(e) => baixa(e, n.id)} onPointerMove={move} onPointerUp={solta} onPointerCancel={solta} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aoSelecionar?.(n.id); } }}
                        className={`absolute text-left px-2.5 py-1.5 rounded-k-md bg-koema-surface shadow-k1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-koema-accent ${apagado ? 'opacity-55' : ''} ${n.classe === 'fim' ? 'flex items-center gap-2' : ''}`}
                        style={{ left: x, top: y, width: n.classe === 'fim' ? 96 : L, height: A, border: `${cor || selecionado === n.id ? 2 : 1}px ${n.estado === 'adiado' ? 'dashed' : 'solid'} ${cor ?? (selecionado === n.id ? 'rgb(var(--k-accent))' : 'rgb(var(--k-line) / .18)')}`, cursor: aoMover ? 'move' : 'pointer' }}>
                        {n.classe === 'fim' ? <><Flag size={14} className="text-koema-muted" aria-hidden /><span className="text-k-sm text-koema-text">Fim</span></> : <>
                            <span className="flex items-center gap-1.5 min-w-0">{n.classe === 'gatilho' && <Zap size={13} className="shrink-0 text-koema-warn" aria-hidden />}<span className="min-w-0 truncate text-k-sm font-medium text-koema-text">{n.titulo}</span></span>
                            <span className="block line-clamp-2 leading-tight text-k-xs text-koema-faint" title={n.sub || undefined}>{n.estado && n.estado !== 'nao_percorrido' ? `${ROTULO_ESTADO[n.estado] || n.estado}${n.ms != null ? ` · ${n.ms < 1000 ? `${n.ms} ms` : `${Math.round(n.ms / 100) / 10} s`}` : ''}` : n.sub || (n.classe === 'gatilho' ? 'dispara' : '')}</span></>}
                    </button>; })}
            </div>
        </div>
        <div className="absolute right-2 bottom-2 flex gap-1 rounded-k-md bg-koema-surface/90 border border-koema-line/10 p-0.5">
            <button className="k-icone" aria-label="Afastar" onClick={() => zoom(1 / 1.2)}><Minus size={14} /></button><button className="k-icone" aria-label="Aproximar" onClick={() => zoom(1.2)}><Plus size={14} /></button>
            <button className="k-icone" aria-label="Ajustar à tela" title="Ajustar à tela" onClick={ajustar}><Maximize2 size={14} /></button>
            {aoMover && <button className="k-icone" aria-label="Organizar" title="Organizar: volta ao leiaute automático (grava o desenho; a automação não muda)" onClick={() => { setSolto({}); aoMover(auto); window.setTimeout(ajustar, 0); }}><LayoutGrid size={14} /></button>}
        </div>
    </div>;
}

interface Pintado { exec: string; versao: number; sha: string; versao_confere: boolean; aviso?: string; modo: string; resultado: string; em_curso: boolean; nos: { id: string; classe: NoG['classe']; tipo: string | null; estado: string | null; ms?: number | null; erro?: string }[]; ligacoes: LigG[]; desenho: { pos: Pos } }
/** A última execução DE VERDADE deste fluxo, consultada a cada segundo: enquanto roda, o caminho acende passo a passo. */
export function usePintura(id: string | null) {
    const h = useRota<{ execucoes: { exec: string; versao?: number; resultado: string; andamento?: unknown[]; passos?: unknown[] }[] }>(id ? `f/historico?id=${encodeURIComponent(id)}&limite=6` : null, 1000);
    const ult = h.dado?.execucoes.find((e) => Number.isInteger(e.versao)), chave = ult ? `${ult.exec}:${ult.resultado}:${(ult.andamento ?? ult.passos ?? []).length}:${JSON.stringify(ult.andamento ?? '').length}` : '';
    const [p, setP] = useState<Pintado | null>(null);
    useEffect(() => { if (!id || !ult) return; let vivo = true; pega<Pintado>(`f/execucao/grafo?id=${encodeURIComponent(id)}&exec=${ult.exec}`).then((d) => { if (vivo) setP(d); }, () => {}); return () => { vivo = false; }; }, [id, chave]); // eslint-disable-line react-hooks/exhaustive-deps
    return ult && p?.exec === ult.exec ? p : null; // execução de outro registro (ou nenhuma) não pinta
}

/** Visão em grafo do EDITOR: o rascunho em memória, com o desenho guardado e a pintura da última execução. */
export function GrafoEditor({ id, def, salvo, selecionado, aoSelecionar, rotulo }: { id: string; def: DefG; salvo: boolean; selecionado: string | null; aoSelecionar: (id: string) => void; rotulo: Parameters<typeof derivar>[1] }) {
    const g = derivar(def, rotulo); // barato (até 50 passos): refeito a cada desenho, sem memória para errar
    const des = useRota<{ pos: Pos }>(salvo ? `f/desenho?id=${encodeURIComponent(id)}` : null), pint = usePintura(salvo ? id : null);
    const [local, setLocal] = useState<Pos | null>(null), [gravado, setGravado] = useState('');
    const estados = new Map((pint?.nos ?? []).map((n) => [n.id, n])), perc = new Set((pint?.ligacoes ?? []).filter((l) => l.percorrida).map((l) => `${l.de}>${l.saida}>${l.para}`));
    const nos = g.nos.map((n) => { const e = estados.get(n.id); return e ? { ...n, estado: e.estado, ms: e.ms, erro: e.erro } : n; });
    const move = (pos: Pos) => { setLocal(pos); if (!salvo) return setGravado('O desenho só é guardado depois de salvar a automação pela primeira vez.');
        posta('f/desenho', { id, pos }).then(async (r) => setGravado(r.ok ? 'Desenho guardado. A automação e a versão ativa não mudaram.' : `O desenho não foi guardado: ${(await r.json().catch(() => ({}))).erro || r.status}`), () => setGravado('O desenho não foi guardado: sem conexão.')); };
    return <div data-grafo-editor>
        <TelaGrafo nos={nos} ligacoes={g.ligacoes.map((l) => ({ ...l, percorrida: perc.has(`${l.de}>${l.saida}>${l.para}`) }))} desenho={local ?? des.dado?.pos ?? {}} selecionado={selecionado} aoSelecionar={aoSelecionar} aoMover={move} rotulo="Grafo da automação" />
        <p role="status" data-grafo-estado className="k-meta mt-1.5 break-words">{pint ? `${pint.em_curso ? 'Rodando agora' : pint.modo === 'teste' ? 'Último teste' : 'Última execução'} (versão ${pint.versao}): ${pint.resultado}${pint.versao_confere ? '' : ' · a versão que rodou mudou no disco'}.` : 'Ainda sem execução para pintar.'} As ligações saem da ordem dos passos: para mudar o caminho, mude a ordem ou a condição. Arrastar só muda o desenho.{gravado ? ` ${gravado}` : ''}</p>
    </div>;
}

/** Uma execução passada, só leitura, desenhada sobre a versão QUE RODOU (a definição vem do servidor, pela versão do registro). */
export function GrafoExecucao({ id, exec, rotulo, vivo }: { id: string; exec: string; rotulo: { tipo: (t: string) => string; gatilho: (t: string) => string }; vivo?: boolean }) {
    const r = useRota<Pintado>(`f/execucao/grafo?id=${encodeURIComponent(id)}&exec=${encodeURIComponent(exec)}`, vivo ? 1000 : undefined), d = r.dado; // `vivo`: execução em curso, relida a cada segundo
    if (!d) return <p className="k-meta">{r.erro ? 'Não deu para abrir o grafo desta execução (o registro não é uma execução com versão).' : 'Abrindo o grafo…'}</p>;
    const nos: NoG[] = d.nos.map((n) => ({ ...n, titulo: n.classe === 'fim' ? 'Fim' : n.classe === 'gatilho' ? rotulo.gatilho(n.tipo || '') : `${n.id}`, sub: n.classe === 'passo' ? rotulo.tipo(n.tipo || '') : undefined }));
    return <div data-grafo-execucao={exec}>
        <p className="k-meta mb-1.5">{d.em_curso ? 'Rodando agora · ' : ''}Versão {d.versao} que rodou (sha {d.sha.slice(0, 8)}){d.versao_confere ? '' : ` · ${d.aviso}`} · só leitura</p>
        <TelaGrafo nos={nos} ligacoes={d.ligacoes} desenho={d.desenho?.pos ?? {}} rotulo={`Grafo da execução ${exec}`} />
        {d.nos.filter((n) => n.erro).map((n) => <p key={n.id} className="text-k-sm text-koema-danger break-words mt-1">{n.id}: {n.erro}</p>)}
    </div>;
}
