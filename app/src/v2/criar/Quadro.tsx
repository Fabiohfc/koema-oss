// Onda 19a · Quadro: notas e ligações num quadro branco. Arrastar, ligar, editar texto, zoom e deslocamento, salvamento automático
// e exportação PNG/SVG. Implementação própria em SVG + HTML (nenhuma dependência nova): o SVG de exportação vem de formatos.ts.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Download, Link2, Minus, Plus, StickyNote, Trash2 } from 'lucide-react';
import { comToken } from '../api';
import { cliente } from './cliente';
import { bordaNota, CORES_NOTA, quadroSvg, quadroVazio } from './formatos';
import type { DadosQuadro, Nota } from './formatos';
import { limparPreenchimento, mensagemErro, pegarPreenchimento } from './modelo';

const api = cliente(comToken);
const baixar = (blob: Blob, nome: string) => { const u = URL.createObjectURL(blob); Object.assign(document.createElement('a'), { href: u, download: nome }).click(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
const svgParaPng = (svg: string) => new Promise<Blob>((ok, falha) => {
    const img = new Image(), w = Number(/width="(\d+(?:\.\d+)?)"/.exec(svg)?.[1] || 800), h = Number(/height="(\d+(?:\.\d+)?)"/.exec(svg)?.[1] || 600);
    img.onload = () => { const c = document.createElement('canvas'); c.width = Math.ceil(w); c.height = Math.ceil(h); c.getContext('2d')!.drawImage(img, 0, 0); c.toBlob((b) => (b ? ok(b) : falha(new Error('o navegador não gerou o PNG'))), 'image/png'); };
    img.onerror = () => falha(new Error('o SVG do quadro não abriu')); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
});
const b64 = async (b: Blob) => { const s = new Uint8Array(await b.arrayBuffer()); let t = ''; for (let i = 0; i < s.length; i += 0x8000) t += String.fromCharCode(...s.subarray(i, i + 0x8000)); return btoa(t); };

export default function Quadro({ id: idInicial }: { id: string | null }) {
    const pre = useRef(pegarPreenchimento('quadro'));
    const [id, setId] = useState(idInicial), [nome, setNome] = useState(pre.current?.assunto || 'Quadro sem nome');
    const [q, setQ] = useState<DadosQuadro>(() => quadroVazio(pre.current?.assunto || ''));
    const [sel, setSel] = useState<string | null>(null), [selLig, setSelLig] = useState<number | null>(null), [ligando, setLigando] = useState<string | null | false>(false);
    const [editando, setEditando] = useState<string | null>(null);
    const [estado, setEstado] = useState(idInicial ? 'Abrindo…' : 'Ainda não salvo'), [erro, setErro] = useState(''), [exportado, setExportado] = useState('');
    const sujo = useRef(false), area = useRef<HTMLDivElement>(null);
    const arraste = useRef<{ tipo: 'nota' | 'vista'; id?: string; x: number; y: number; ox: number; oy: number } | null>(null);

    useEffect(() => {
        limparPreenchimento('quadro');
        if (!idInicial) return;
        api.ler<{ nome: string; dados: DadosQuadro }>(`d/criar/projeto?id=${encodeURIComponent(idInicial)}`).then((p) => { setNome(p.nome); setQ({ ...quadroVazio(), ...p.dados }); setEstado('Salvo'); }).catch((e) => setErro(mensagemErro(e)));
    }, [idInicial]);
    const muda = (f: (a: DadosQuadro) => DadosQuadro) => { sujo.current = true; setQ(f); };
    // salvamento automático: 800 ms depois da última mudança; o primeiro cria o projeto e põe o id no endereço sem recarregar a tela
    useEffect(() => {
        if (!sujo.current) return;
        setEstado('Salvando…');
        const t = window.setTimeout(async () => {
            try { const r = await api.enviar<{ id: string }>('d/criar/salvar', { ...(id ? { id } : {}), tipo: 'quadro', nome, dados: q }); sujo.current = false; setEstado('Salvo');
                if (!id) { setId(r.id); window.history.replaceState(null, '', `#/criar/quadro/${encodeURIComponent(r.id)}`); } }
            catch (e) { setEstado('Não salvo'); setErro(mensagemErro(e)); }
        }, 800);
        return () => window.clearTimeout(t);
    }, [q, nome, id]);

    const z = q.vista.zoom;
    const noQuadro = (cx: number, cy: number) => { const r = area.current!.getBoundingClientRect(); return { x: (cx - r.left - q.vista.x) / z, y: (cy - r.top - q.vista.y) / z }; };
    const novaNota = () => {
        const r = area.current?.getBoundingClientRect(), c = r ? noQuadro(r.left + r.width / 2, r.top + r.height / 2) : { x: 120, y: 120 };
        const n: Nota = { id: `n${Date.now().toString(36)}`, x: Math.round(c.x - 110 + (q.notas.length % 5) * 16), y: Math.round(c.y - 60 + (q.notas.length % 5) * 16), w: 220, h: 120, texto: 'Nova ideia', cor: CORES_NOTA[q.notas.length % CORES_NOTA.length] };
        muda((a) => ({ ...a, notas: [...a.notas, n] })); setSel(n.id); setEditando(n.id);
    };
    const tirar = () => {
        if (selLig != null) { muda((a) => ({ ...a, ligacoes: a.ligacoes.filter((_l, i) => i !== selLig) })); setSelLig(null); return; }
        if (!sel) return; muda((a) => ({ ...a, notas: a.notas.filter((n) => n.id !== sel), ligacoes: a.ligacoes.filter((l) => l.de !== sel && l.para !== sel) })); setSel(null);
    };
    const clicarNota = (nid: string) => {
        setSelLig(null);
        if (ligando === false) { setSel(nid); return; }
        if (!ligando) { setLigando(nid); setSel(nid); return; }
        if (ligando !== nid && !q.ligacoes.some((l) => l.de === ligando && l.para === nid)) muda((a) => ({ ...a, ligacoes: [...a.ligacoes, { de: ligando, para: nid }] }));
        setLigando(false); setSel(nid);
    };
    const zoom = (f: number, cx?: number, cy?: number) => {
        const r = area.current?.getBoundingClientRect(); if (!r) return;
        const px = cx ?? r.left + r.width / 2, py = cy ?? r.top + r.height / 2, nz = Math.min(3, Math.max(0.25, z * f)), k = nz / z;
        setQ((a) => ({ ...a, vista: { zoom: nz, x: px - r.left - (px - r.left - a.vista.x) * k, y: py - r.top - (py - r.top - a.vista.y) * k } }));
    };
    /** Todas as notas à vista (zoom até 100%); também roda ao abrir um quadro que não cabe na tela. */
    const enquadrar = () => {
        const r = area.current?.getBoundingClientRect(); if (!r || !q.notas.length) { setQ((a) => ({ ...a, vista: { x: 0, y: 0, zoom: 1 } })); return; }
        const x0 = Math.min(...q.notas.map((n) => n.x)), y0 = Math.min(...q.notas.map((n) => n.y)), x1 = Math.max(...q.notas.map((n) => n.x + n.w)), y1 = Math.max(...q.notas.map((n) => n.y + n.h));
        const nz = Math.max(0.25, Math.min(1, (r.width - 32) / (x1 - x0), (r.height - 32) / (y1 - y0)));
        setQ((a) => ({ ...a, vista: { zoom: nz, x: (r.width - (x1 - x0) * nz) / 2 - x0 * nz, y: Math.max(16, (r.height - (y1 - y0) * nz) / 2) - y0 * nz } }));
    };
    const enquadrado = useRef(false);
    useEffect(() => {
        const r = area.current?.getBoundingClientRect(); if (enquadrado.current || !r || estado === 'Abrindo…' || !q.notas.length) return;
        enquadrado.current = true;
        if (Math.max(...q.notas.map((n) => n.x + n.w)) * z + q.vista.x > r.width || Math.max(...q.notas.map((n) => n.y + n.h)) * z + q.vista.y > r.height) enquadrar();
    }); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        const el = area.current; if (!el) return;
        const roda =(e: WheelEvent) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY); };
        el.addEventListener('wheel', roda, { passive: false }); return () => el.removeEventListener('wheel', roda);
    });
    const exportar = async (formato: 'png' | 'svg') => {
        setErro('');
        try {
            const svg = quadroSvg(q), arq = `${nome.trim() || 'quadro'}.${formato}`;
            const blob = formato === 'svg' ? new Blob([svg], { type: 'image/svg+xml' }) : await svgParaPng(svg);
            baixar(blob, arq);
            if (id) { const r = await api.enviar<{ arquivo: string }>('d/criar/exportar', { id, formato, ...(formato === 'svg' ? { conteudo: svg } : { base64: await b64(blob) }) }); setExportado(r.arquivo); }
        } catch (e) { setErro(mensagemErro(e)); }
    };
    const porId = new Map(q.notas.map((n) => [n.id, n]));
    return <section className="criar criar-modulo" aria-label="Quadro">
        <header className="cm-topo"><a className="k-icone" href="#/criar" aria-label="Voltar ao Criar"><ArrowLeft size={18} /></a>
            <div className="min-w-0 flex-1"><span className="criar-sobretitulo">Quadro · <span role="status">{estado}</span></span><label className="sr-only" htmlFor="cm-nome-quadro">Nome do quadro</label><input id="cm-nome-quadro" className="cm-titulo-campo" value={nome} maxLength={120} onChange={(e) => { sujo.current = true; setNome(e.target.value); }} /></div></header>
        <div className="cm-ferramentas" role="toolbar" aria-label="Ferramentas do quadro">
            <button className="k-btn k-btn-sm" onClick={novaNota}><StickyNote size={14} />Nota</button>
            <button className="k-btn k-btn-sm" aria-pressed={ligando !== false} onClick={() => setLigando(ligando === false ? (sel || null) : false)}><Link2 size={14} />{ligando === false ? 'Ligar' : ligando ? 'Clique na nota de destino' : 'Clique na nota de origem'}</button>
            <button className="k-btn k-btn-sm" disabled={!sel && selLig == null} onClick={tirar}><Trash2 size={14} />Tirar</button>
            <span className="cm-sep" />
            <span className="cm-grupo-zoom"><button className="k-icone" aria-label="Diminuir zoom" onClick={() => zoom(1 / 1.2)}><Minus size={15} /></button>
                <button className="k-btn k-btn-sm cm-zoom" aria-label="Enquadrar todas as notas" title="Enquadrar todas as notas" onClick={enquadrar}>{Math.round(z * 100)}%</button>
                <button className="k-icone" aria-label="Aumentar zoom" onClick={() => zoom(1.2)}><Plus size={15} /></button></span>
            <span className="cm-sep" />
            <button className="k-btn k-btn-sm" disabled={!q.notas.length} onClick={() => void exportar('png')}><Download size={14} />PNG</button>
            <button className="k-btn k-btn-sm" disabled={!q.notas.length} onClick={() => void exportar('svg')}><Download size={14} />SVG</button>
        </div>
        {erro && <p role="alert" className="criar-erro cm-faixa">{erro}</p>}
        {exportado && <p role="status" className="cm-aviso cm-faixa">Arquivo salvo em <code>{exportado}</code></p>}
        <div ref={area} className={`cm-quadro ${arraste.current?.tipo === 'vista' ? 'movendo' : ''}`} aria-label="Quadro branco: arraste o fundo para mover, role para o zoom"
            onPointerDown={(e) => { if (e.target !== e.currentTarget) return; setSel(null); setSelLig(null); setEditando(null); arraste.current = { tipo: 'vista', x: e.clientX, y: e.clientY, ox: q.vista.x, oy: q.vista.y }; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { const d = arraste.current; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y;
                if (d.tipo === 'vista') setQ((a) => ({ ...a, vista: { ...a.vista, x: d.ox + dx, y: d.oy + dy } }));
                else muda((a) => ({ ...a, notas: a.notas.map((n) => (n.id === d.id ? { ...n, x: Math.round(d.ox + dx / z), y: Math.round(d.oy + dy / z) } : n)) })); }}
            onPointerUp={() => { arraste.current = null; }} onPointerCancel={() => { arraste.current = null; }}>
            <div className="cm-quadro-mundo" style={{ transform: `translate(${q.vista.x}px, ${q.vista.y}px) scale(${z})` }}>
                <svg className="cm-ligacoes" width="1" height="1" aria-hidden="true"><defs><marker id="cm-seta" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="currentColor" /></marker></defs>
                    {q.ligacoes.map((l, i) => { const a = porId.get(l.de), b = porId.get(l.para); if (!a || !b) return null; const p = bordaNota(a, { x: b.x + b.w / 2, y: b.y + b.h / 2 }), r = bordaNota(b, { x: a.x + a.w / 2, y: a.y + a.h / 2 });
                        return <g key={i} className={selLig === i ? 'sel' : ''} onPointerDown={(e) => { e.stopPropagation(); setSelLig(i); setSel(null); }}><line x1={p.x} y1={p.y} x2={r.x} y2={r.y} className="cm-lig-toque" /><line x1={p.x} y1={p.y} x2={r.x} y2={r.y} markerEnd="url(#cm-seta)" /></g>; })}
                </svg>
                {q.notas.map((n) => <div key={n.id} role="button" tabIndex={0} aria-pressed={sel === n.id} aria-label={`Nota: ${n.texto}`} className={`cm-nota ${sel === n.id ? 'sel' : ''} ${ligando === n.id ? 'origem' : ''}`}
                    style={{ left: n.x, top: n.y, width: n.w, height: n.h, background: n.cor }}
                    onPointerDown={(e) => { if (editando === n.id) return; e.stopPropagation(); clicarNota(n.id); if (ligando === false) { arraste.current = { tipo: 'nota', id: n.id, x: e.clientX, y: e.clientY, ox: n.x, oy: n.y }; area.current?.setPointerCapture(e.pointerId); } }}
                    onDoubleClick={() => setEditando(n.id)}
                    onKeyDown={(e) => {
                        if (editando === n.id) return;
                        if (e.key === 'Enter') { e.preventDefault(); setEditando(n.id); return; }
                        if (e.key === 'Delete') { e.preventDefault(); setSel(n.id); muda((a) => ({ ...a, notas: a.notas.filter((x) => x.id !== n.id), ligacoes: a.ligacoes.filter((l) => l.de !== n.id && l.para !== n.id) })); return; }
                        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
                        e.preventDefault(); const k = e.shiftKey ? 40 : 8; muda((a) => ({ ...a, notas: a.notas.map((x) => (x.id === n.id ? { ...x, x: x.x + d[0] * k, y: x.y + d[1] * k } : x)) }));
                    }}>
                    {editando === n.id ? <textarea autoFocus aria-label="Texto da nota" value={n.texto} maxLength={2000} onChange={(e) => muda((a) => ({ ...a, notas: a.notas.map((x) => (x.id === n.id ? { ...x, texto: e.target.value } : x)) }))}
                        onBlur={() => setEditando(null)} onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); setEditando(null); } }} />
                        : <p>{n.texto}</p>}
                </div>)}
            </div>
            {!q.notas.length && <div className="cm-quadro-vazio"><p>Quadro vazio. Comece com uma nota.</p><button className="k-btn k-btn-sm" onClick={novaNota}><StickyNote size={14} />Primeira nota</button></div>}
        </div>
        <p className="criar-ajuda">Duplo clique ou Enter edita · arraste para mover (setas também) · “Ligar” e clique em duas notas · role para o zoom · arraste o fundo para andar</p>
    </section>;
}
