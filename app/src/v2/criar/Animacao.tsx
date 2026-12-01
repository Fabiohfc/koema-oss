// Onda 19a · Animação: texto e elementos viram uma sequência curta com quadros-chave (posição, escala, opacidade) numa linha do tempo.
// Prévia respeita "reduzir movimento" (não toca sozinha; mostra o quadro final e a pessoa arrasta o tempo). Exporta HTML e SVG animados
// (CSS @keyframes) e WebM gravado no próprio navegador (canvas + MediaRecorder, nada instalado). GIF não: precisaria de codificador novo.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Download, Pause, Play, Plus, Trash2, Wand2 } from 'lucide-react';
import { comToken } from '../api';
import { cliente } from './cliente';
import { animacaoDeTexto, animacaoHtml, animacaoSvg, definirChave, estadoEm, tirarChave } from './formatos';
import type { DadosAnimacao, ElementoAnim } from './formatos';
import { limparPreenchimento, mensagemErro, pegarPreenchimento } from './modelo';

const api = cliente(comToken);
const baixar = (blob: Blob, nome: string) => { const u = URL.createObjectURL(blob); Object.assign(document.createElement('a'), { href: u, download: nome }).click(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
const reduzido = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function Animacao({ id: idInicial }: { id: string | null }) {
    const pre = useRef(pegarPreenchimento('animacao'));
    const [id, setId] = useState(idInicial), [nome, setNome] = useState(pre.current?.assunto || 'Animação sem nome');
    const [texto, setTexto] = useState(pre.current?.assunto ? `${pre.current.assunto}\n${pre.current.para ? `Para ${pre.current.para.toLowerCase()}` : 'Uma linha por elemento'}` : '');
    const [a, setA] = useState<DadosAnimacao | null>(null), [t, setT] = useState(0), [tocando, setTocando] = useState(false), [sel, setSel] = useState(0);
    const [estado, setEstado] = useState(idInicial ? 'Abrindo…' : 'Ainda não salvo'), [erro, setErro] = useState(''), [aviso, setAviso] = useState(''), [gravando, setGravando] = useState(false);
    const sujo = useRef(false), palco = useRef<HTMLDivElement>(null), [escala, setEscala] = useState(1), semMovimento = reduzido();

    useEffect(() => {
        limparPreenchimento('animacao');
        if (!idInicial) return;
        api.ler<{ nome: string; dados: DadosAnimacao }>(`d/criar/projeto?id=${encodeURIComponent(idInicial)}`).then((p) => { setNome(p.nome); setA(p.dados); setT(p.dados.duracao); setEstado('Salvo'); }).catch((e) => setErro(mensagemErro(e)));
    }, [idInicial]);
    useEffect(() => { const el = palco.current; if (!el || !a) return; const m = () => setEscala(el.getBoundingClientRect().width / a.largura); m(); const o = new ResizeObserver(m); o.observe(el); return () => o.disconnect(); }, [a]);
    const muda = (f: (x: DadosAnimacao) => DadosAnimacao) => { sujo.current = true; setA((x) => (x ? f(x) : x)); };
    useEffect(() => {
        if (!sujo.current || !a) return;
        setEstado('Salvando…');
        const tm = window.setTimeout(async () => {
            try { const r = await api.enviar<{ id: string }>('d/criar/salvar', { ...(id ? { id } : {}), tipo: 'animacao', nome, dados: a }); sujo.current = false; setEstado('Salvo');
                if (!id) { setId(r.id); window.history.replaceState(null, '', `#/criar/animacao/${encodeURIComponent(r.id)}`); } }
            catch (e) { setEstado('Não salvo'); setErro(mensagemErro(e)); }
        }, 800);
        return () => window.clearTimeout(tm);
    }, [a, nome, id]);
    // tocar: só com clique e sem "reduzir movimento"
    useEffect(() => {
        if (!tocando || !a) return;
        let raf = 0; const inicio = performance.now() - (t >= a.duracao ? 0 : t) * 1000;
        const passo = (agora: number) => { const s = (agora - inicio) / 1000; if (s >= a.duracao) { setT(a.duracao); setTocando(false); return; } setT(s); raf = requestAnimationFrame(passo); };
        raf = requestAnimationFrame(passo); return () => cancelAnimationFrame(raf);
    }, [tocando]); // eslint-disable-line react-hooks/exhaustive-deps

    const gerar = () => { const n = animacaoDeTexto(texto); if (!n.elementos.length) { setErro('Escreva pelo menos uma linha.'); return; } sujo.current = true; setA(n); setSel(0); setT(n.duracao); setErro(''); };
    const el = a?.elementos[sel];
    const v = el ? estadoEm(el, t) : null;
    const chave = (campo: 'x' | 'y' | 'escala' | 'opacidade', valor: number) => muda((x) => ({ ...x, elementos: x.elementos.map((e, i) => (i === sel ? definirChave(e, t, { [campo]: valor }) : e)) }));
    const exportar = async (formato: 'html' | 'svg') => {
        if (!a) return; setErro(''); setAviso('');
        try {
            const conteudo = formato === 'html' ? animacaoHtml(a, nome) : animacaoSvg(a);
            baixar(new Blob([conteudo], { type: formato === 'html' ? 'text/html' : 'image/svg+xml' }), `${nome.trim() || 'animacao'}.${formato}`);
            if (id) { const r = await api.enviar<{ arquivo: string }>('d/criar/exportar', { id, formato, conteudo }); setAviso(`Arquivo salvo em ${r.arquivo}`); }
        } catch (e) { setErro(mensagemErro(e)); }
    };
    const webm = async () => {
        if (!a || typeof MediaRecorder === 'undefined') { setErro('Este navegador não grava vídeo.'); return; }
        setGravando(true); setErro('');
        try {
            const c = Object.assign(document.createElement('canvas'), { width: a.largura, height: a.altura }), g = c.getContext('2d')!;
            const desenha = (s: number) => { g.fillStyle = a.fundo; g.fillRect(0, 0, c.width, c.height); g.textBaseline = 'top';
                for (const e of a.elementos) { const st = estadoEm(e, s); g.save(); g.globalAlpha = st.opacidade; g.translate(st.x, st.y); g.scale(st.escala, st.escala); g.fillStyle = e.cor; g.font = `600 ${e.tamanho}px Inter, "Noto Sans", Arial, sans-serif`; g.fillText(e.texto, 0, 0); g.restore(); } };
            const rec = new MediaRecorder(c.captureStream(30), { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm' }), partes: Blob[] = [];
            rec.ondataavailable = (e) => { if (e.data.size) partes.push(e.data); };
            const fim = new Promise((ok) => { rec.onstop = ok; });
            desenha(0); rec.start();
            const ini = performance.now();
            await new Promise<void>((ok) => { const p = () => { const s = (performance.now() - ini) / 1000; desenha(Math.min(s, a.duracao)); if (s >= a.duracao + 0.2) ok(); else requestAnimationFrame(p); }; requestAnimationFrame(p); });
            rec.stop(); await fim;
            baixar(new Blob(partes, { type: 'video/webm' }), `${nome.trim() || 'animacao'}.webm`); setAviso('WebM gravado e baixado (não fica na pasta do projeto).');
        } catch (e) { setErro(mensagemErro(e)); } finally { setGravando(false); }
    };

    return <section className="criar criar-modulo" aria-label="Animação">
        <header className="cm-topo"><a className="k-icone" href="#/criar" aria-label="Voltar ao Criar"><ArrowLeft size={18} /></a>
            <div className="min-w-0 flex-1"><span className="criar-sobretitulo">Animação · <span role="status">{estado}</span></span><label className="sr-only" htmlFor="cm-nome-anim">Nome da animação</label><input id="cm-nome-anim" className="cm-titulo-campo" value={nome} maxLength={120} onChange={(e) => { sujo.current = !!a; setNome(e.target.value); }} /></div></header>
        {erro && <p role="alert" className="criar-erro cm-faixa">{erro}</p>}
        {aviso && <p role="status" className="cm-aviso cm-faixa">{aviso}</p>}
        {!a ? <div className="cm-coluna">
            <label className="cm-campo">Texto: cada linha vira um elemento que entra em sequência<textarea rows={5} value={texto} maxLength={2400} onChange={(e) => setTexto(e.target.value)} placeholder={'Safra 26/27\nMais área plantada\nMenos custo por hectare'} /></label>
            <button className="k-btn k-btn-primary self-start" disabled={!texto.trim() || (!!idInicial && estado === 'Abrindo…')} onClick={gerar}><Wand2 size={15} />Criar animação</button>
        </div> : <div className="cm-anim">
            <div ref={palco} className="cm-palco-anim" style={{ aspectRatio: `${a.largura}/${a.altura}`, background: a.fundo }} aria-label="Prévia da animação" role="img">
                <div style={{ width: a.largura, height: a.altura, transform: `scale(${escala})`, transformOrigin: '0 0' }}>
                    {a.elementos.map((e, i) => { const s = estadoEm(e, t); return <button key={e.id} className={`cm-anim-el ${i === sel ? 'sel' : ''}`} onClick={() => setSel(i)} aria-label={`Selecionar ${e.texto}`}
                        style={{ transform: `translate(${s.x}px, ${s.y}px) scale(${s.escala})`, opacity: tocando ? s.opacidade : Math.max(s.opacidade, i === sel ? 0.25 : 0) /* parado: o selecionado invisível fica achável */, fontSize: e.tamanho, color: e.cor }}>{e.texto}</button>; })}
                </div>
            </div>
            <div className="cm-tempo">
                <button className="k-icone" aria-label={tocando ? 'Pausar' : semMovimento ? 'Ir para o fim (movimento reduzido)' : 'Tocar'} onClick={() => { if (semMovimento) { setT(a.duracao); return; } if (!tocando && t >= a.duracao) setT(0); setTocando(!tocando); }}>{tocando ? <Pause size={16} /> : <Play size={16} />}</button>
                <label className="sr-only" htmlFor="cm-tempo">Tempo</label><input id="cm-tempo" type="range" min={0} max={a.duracao} step={0.1} value={t} onChange={(e) => { setTocando(false); setT(Number(e.target.value)); }} />
                <output>{t.toFixed(1)} s / </output>
                <label className="cm-dur"><span className="sr-only">Duração em segundos</span><input type="number" min={1} max={60} step={0.5} value={a.duracao} onChange={(e) => { const d = Math.min(60, Math.max(1, Number(e.target.value) || 1)); muda((x) => ({ ...x, duracao: d, elementos: x.elementos.map((el2) => ({ ...el2, quadros: el2.quadros.map((k) => ({ ...k, t: Math.min(k.t, d) })) })) })); }} />s</label>
            </div>
            {semMovimento && <p className="criar-suave">Movimento reduzido ligado no sistema: a prévia não toca sozinha. Arraste o tempo para ver cada momento.</p>}
            <ol className="cm-trilhas" aria-label="Linha do tempo">{a.elementos.map((e: ElementoAnim, i) => <li key={e.id} className={i === sel ? 'sel' : ''}>
                <button className="cm-trilha-nome" onClick={() => setSel(i)} aria-pressed={i === sel}>{e.texto}</button>
                <div className="cm-trilha">{e.quadros.map((k) => <button key={k.t} className="cm-chave" style={{ left: `${k.t / a.duracao * 100}%` }} aria-label={`Quadro-chave em ${k.t.toFixed(1)} s`} onClick={() => { setSel(i); setTocando(false); setT(k.t); }} />)}<i className="cm-agulha" style={{ left: `${t / a.duracao * 100}%` }} /></div>
            </li>)}</ol>
            {el && v && <fieldset className="cm-grupo cm-props"><legend>“{el.texto}” em {t.toFixed(1)} s</legend>
                <label>X<input type="number" value={Math.round(v.x)} onChange={(e) => chave('x', Number(e.target.value))} /></label>
                <label>Y<input type="number" value={Math.round(v.y)} onChange={(e) => chave('y', Number(e.target.value))} /></label>
                <label>Escala<input type="number" step={0.1} min={0.1} max={5} value={Math.round(v.escala * 100) / 100} onChange={(e) => chave('escala', Math.min(5, Math.max(0.1, Number(e.target.value))))} /></label>
                <label>Opacidade<input type="range" min={0} max={1} step={0.05} value={v.opacidade} onChange={(e) => chave('opacidade', Number(e.target.value))} /></label>
                <div className="cm-linha"><button className="k-btn k-btn-sm" onClick={() => muda((x) => ({ ...x, elementos: x.elementos.map((e2, i) => (i === sel ? definirChave(e2, t, {}) : e2)) }))}><Plus size={14} />Quadro-chave aqui</button>
                    <button className="k-btn k-btn-sm" disabled={el.quadros.length <= 1 || !el.quadros.some((k) => Math.abs(k.t - t) <= 0.05)} onClick={() => muda((x) => ({ ...x, elementos: x.elementos.map((e2, i) => (i === sel ? tirarChave(e2, t) : e2)) }))}><Trash2 size={14} />Tirar quadro-chave</button></div>
            </fieldset>}
            <div className="cm-linha cm-exportar">
                <button className="k-btn k-btn-sm" onClick={() => { if (window.confirm('Recomeçar a partir de um texto novo? A animação atual será substituída.')) { setA(null); } }}>Recomeçar do texto</button>
                <span className="ml-auto" />
                <button className="k-btn k-btn-sm" onClick={() => void exportar('html')}><Download size={14} />HTML</button>
                <button className="k-btn k-btn-sm" onClick={() => void exportar('svg')}><Download size={14} />SVG</button>
                <button className="k-btn k-btn-sm" disabled={gravando} onClick={() => void webm()}><Download size={14} />{gravando ? 'Gravando…' : 'WebM'}</button>
            </div>
        </div>}
    </section>;
}
