// Design nativo D2: edição direta (seleção, mover, redimensionar, texto inline), pedir sobre elemento, versões com diferença.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Palette, RefreshCw, Loader2, Download, FileText, ImageIcon, Sparkles, ChevronDown, ChevronUp, AlertTriangle, Move, Type, History, ArrowLeft, MessageSquare, Save, Undo2 } from 'lucide-react';
import { Secao, Vazio, Esqueleto } from './kit';
import { useRota, comToken, manda } from './api';

interface PecaResumo { id: string; nome: string; tipo: string; sistema: string; criada: string; versoes: number }
interface DesignSistema { id: string; nome: string; disponivel?: boolean; origem?: string }
interface DesignCatalogo { elementos: string[]; graficos?: string[]; formas?: string[]; tipos?: string[]; quadro?: { largura: number; altura: number }; limites?: Record<string, number> }
interface DesignSobre { sistemas: DesignSistema[]; catalogo: DesignCatalogo; modelos?: { local: boolean; nuvem: boolean }; exportar?: Record<string, { ok: boolean; motivo?: string }> }
interface GerarResp { id: string; versao: number; tentativas: number; confidencial: boolean }
interface VersaoInfo { n: number; em: string; origem: string; sha256: string }
interface DiffCampo { campo: string; de: unknown; para: unknown }
interface DiffElemento { id: string; tipo: string; campos: DiffCampo[] }
interface DiffPeca { a?: number; b?: number; acrescentados: { id: string; tipo: string; pagina: string }[]; tirados: { id: string; tipo: string; pagina: string }[]; alterados: DiffElemento[]; peca: DiffCampo[]; igual: boolean }
interface PecaJson { formato: number; tipo: string; quadro: { largura: number; altura: number }; sistema: string; paginas: { id: string; titulo?: string; elementos: ElementoJson[] }[]; dados?: Record<string, unknown>; nome?: string }
interface ElementoJson { id: string; tipo: string; caixa: [number, number, number, number]; [k: string]: unknown }

const ERRO_CURTO = (e: unknown) => { const m = e instanceof Error ? e.message : String(e); return m.length > 200 ? m.slice(0, 200) + '…' : m; };
const TIPOS = ['lamina'] as const;
const ESCALAS = [{ id: 'auto', label: 'Ajustar' }, { id: '50', label: '50%' }, { id: '100', label: '100%' }] as const;
const QUADRO = { largura: 1920, altura: 1080 };

const cliqueParaQuadro = (evt: React.MouseEvent | MouseEvent, iframe: HTMLIFrameElement | null, escala: string): { x: number; y: number } | null => {
 if (!iframe) return null;
 const rect = iframe.getBoundingClientRect();
 const scaleX = escala === '50' ? 0.5 : escala === '100' ? 1 : rect.width / QUADRO.largura;
 const scaleY = escala === '50' ? 0.5 : escala === '100' ? 1 : rect.height / QUADRO.altura;
 const x = (evt.clientX - rect.left) / scaleX, y = (evt.clientY - rect.top) / scaleY;
 if (x < 0 || y < 0 || x > QUADRO.largura || y > QUADRO.altura) return null;
 return { x, y };
};

const elementoEm = (peca: PecaJson | null, x: number, y: number): { pagina: string; grupo: string | null; el: ElementoJson } | null => {
 if (!peca) return null;
 for (const pg of peca.paginas) {
 for (const el of pg.elementos) {
 const [ex, ey, ew, eh] = el.caixa;
 if (x >= ex && x <= ex + ew && y >= ey && y <= ey + eh) {
 if (el.tipo === 'grupo' && Array.isArray(el.elementos)) {
 for (const filho of el.elementos as ElementoJson[]) {
 const [fx, fy, fw, fh] = filho.caixa;
 if (x >= ex + fx && x <= ex + fx + fw && y >= ey + fy && y <= ey + fy + fh) return { pagina: pg.id, grupo: el.id, el: filho };
 }
 }
 return { pagina: pg.id, grupo: null, el };
 }
 }
 }
 return null;
};

const aplicarEdicao = (peca: PecaJson, paginaId: string, elementoId: string, grupoId: string | null, fn: (el: ElementoJson) => ElementoJson): PecaJson => ({
 ...peca, paginas: peca.paginas.map((pg) => {
 if (pg.id !== paginaId) return pg;
 return { ...pg, elementos: pg.elementos.map((el) => {
 if (grupoId && el.id === grupoId && el.tipo === 'grupo') return { ...el, elementos: (el.elementos as ElementoJson[]).map((f) => f.id === elementoId ? fn(f) : f) };
 if (!grupoId && el.id === elementoId) return fn(el);
 return el;
 }) };
 }),
});

export default function Design() {
 const sobre = useRota<DesignSobre>('d/sobre', 30000);
 const [pecas, setPecas] = useState<PecaResumo[]>([]);
 const [carregandoPecas, setCarregandoPecas] = useState(true);
 const [selecionada, setSelecionada] = useState<string | null>(null);
 const [htmlPeca, setHtmlPeca] = useState('');
 const [carregandoCanvas, setCarregandoCanvas] = useState(false);
 const [exportando, setExportando] = useState(false);
 const [erro, setErro] = useState('');
 const [pedido, setPedido] = useState('');
 const [breveAberto, setBreveAberto] = useState(false);
 const [briefTipo, setBriefTipo] = useState<string>('lamina');
 const [briefPara, setBriefPara] = useState('');
 const [briefMsg, setBriefMsg] = useState('');
 const [briefSistema, setBriefSistema] = useState('koema');
 const [gerando, setGerando] = useState(false);
 const [escala, setEscala] = useState<string>('auto');
 const iframeRef = useRef<HTMLIFrameElement>(null);
 const [pecaJson, setPecaJson] = useState<PecaJson | null>(null);
 const [versaoAtual, setVersaoAtual] = useState<number>(0);
 const [editandoTexto, setEditandoTexto] = useState<{ id: string; grupo: string | null; valor: string } | null>(null);
 const [selecionado, setSelecionado] = useState<{ pagina: string; id: string; grupo: string | null; caixa: [number, number, number, number] } | null>(null);
 const [salvando, setSalvando] = useState(false);
 const [sujo, setSujo] = useState(false);
 const [pedirTexto, setPedirTexto] = useState('');
 const [pedindo, setPedindo] = useState(false);
 const [versoes, setVersoes] = useState<VersaoInfo[]>([]);
 const [mostrarVersoes, setMostrarVersoes] = useState(false);
 const versoesRef = useRef<HTMLDivElement>(null);
 const [diff, setDiff] = useState<DiffPeca | null>(null);
 const [carregandoVersoes, setCarregandoVersoes] = useState(false);

 const carregarPecas = useCallback(async () => {
 setCarregandoPecas(true);
 try { const r = await comToken('/api/k/d/pecas'); if (!r.ok) throw new Error(`HTTP ${r.status}`); const d = await r.json(); setPecas(d.pecas || []); setErro(''); }
 catch (x) { setErro(ERRO_CURTO(x)); } finally { setCarregandoPecas(false); }
 }, []);
 useEffect(() => { void carregarPecas(); }, [carregarPecas]);

 useEffect(() => {
 if (!selecionada) { setHtmlPeca(''); setPecaJson(null); setVersaoAtual(0); setSelecionado(null); setSujo(false); return; }
 let cancelado = false; setCarregandoCanvas(true);
 (async () => {
 try {
 const [rH, rP] = await Promise.all([comToken(`/api/k/d/html?id=${encodeURIComponent(selecionada)}`), comToken(`/api/k/d/peca?id=${encodeURIComponent(selecionada)}`)]);
 if (!rH.ok || !rP.ok) throw new Error(`HTTP ${rH.status}/${rP.status}`);
 const dH = await rH.json(), dP = await rP.json();
 if (!cancelado) { setHtmlPeca(dH.html || ''); setPecaJson(dP.peca || null); setVersaoAtual(dP.versao_aberta || 0); setSujo(false); setSelecionado(null); }
 } catch (x) { if (!cancelado) setErro(ERRO_CURTO(x)); } finally { if (!cancelado) setCarregandoCanvas(false); }
 })();
 return () => { cancelado = true; };
 }, [selecionada]);

 const exportar = useCallback(async (formato: 'png' | 'pdf') => {
 if (!selecionada) return; setExportando(true); setErro('');
 try {
 const r = await comToken('/api/k/d/exportar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: selecionada, formato }) });
 if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.erro || `HTTP ${r.status}`); }
 const d = await r.json(); // onda 18f (P1-3): baixa o arquivo exportado (a rota d/arquivo devolve o conteúdo; nada de caminho na tela)
 const a = await manda<{ nome: string; tipo: string; base64: string }>('d/arquivo', { id: selecionada, nome: d.nome });
 const bin = Uint8Array.from(atob(a.base64), (ch) => ch.charCodeAt(0)), url = URL.createObjectURL(new Blob([bin], { type: a.tipo }));
 const link = document.createElement('a'); link.href = url; link.download = a.nome; document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 30e3);
 } catch (x) { setErro(ERRO_CURTO(x)); } finally { setExportando(false); }
 }, [selecionada]);

 const gerar = useCallback(async () => {
 const txt = pedido.trim(); if (txt.length < 3) { setErro('Descreva a peça em pelo menos 3 caracteres.'); return; }
 setGerando(true); setErro('');
 try {
 const resp = await manda<GerarResp>('d/gerar', { pedido: txt, brief: { tipo: briefTipo, para_quem: briefPara, mensagem: briefMsg, sistema: briefSistema } });
 setSelecionada(resp.id); setPedido(''); await carregarPecas();
 } catch (x) { const msg = x instanceof Error ? x.message : String(x); const errs = (x as { erros?: { mensagem?: string }[] }).erros; setErro(errs?.length ? errs[0].mensagem || msg : msg); }
 finally { setGerando(false); }
 }, [pedido, briefTipo, briefPara, briefMsg, briefSistema, carregarPecas]);

 const salvar = useCallback(async () => {
 if (!selecionada || !pecaJson) return; setSalvando(true); setErro('');
 try {
 const r = await comToken('/api/k/d/salvar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: selecionada, base: versaoAtual, peca: pecaJson, origem: 'edicao' }) });
 if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.erro || `HTTP ${r.status}`); }
 const d = await r.json(); setVersaoAtual(d.versao); setSujo(false);
 const rH = await comToken(`/api/k/d/html?id=${encodeURIComponent(selecionada)}`); if (rH.ok) { const dH = await rH.json(); setHtmlPeca(dH.html || ''); }
 } catch (x) { setErro(ERRO_CURTO(x)); } finally { setSalvando(false); }
 }, [selecionada, pecaJson, versaoAtual]);

 const pedirAoModelo = useCallback(async () => {
 if (!selecionada || !pedirTexto.trim()) return; setPedindo(true); setErro('');
 try {
 const corpo: Record<string, unknown> = { id: selecionada, texto: pedirTexto.trim() }; if (selecionado) corpo.elemento = selecionado.id;
 const r = await comToken('/api/k/d/pedir', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
 if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.erro || `HTTP ${r.status}`); }
 const d = await r.json(); if (d.peca) { setPecaJson(d.peca); setSujo(true); setVersaoAtual(d.versao || versaoAtual); }
 setPedirTexto('');
 const rH = await comToken(`/api/k/d/html?id=${encodeURIComponent(selecionada)}`); if (rH.ok) { const dH = await rH.json(); setHtmlPeca(dH.html || ''); }
 } catch (x) { setErro(ERRO_CURTO(x)); } finally { setPedindo(false); }
 }, [selecionada, selecionado, pedirTexto, versaoAtual]);

 const carregarVersoes = useCallback(async () => {
 if (!selecionada) return; setCarregandoVersoes(true);
 try { const r = await comToken(`/api/k/d/versoes?id=${encodeURIComponent(selecionada)}`); if (r.ok) { const d = await r.json(); setVersoes(d.versoes || []); } }
 catch { /* silencioso */ } finally { setCarregandoVersoes(false); }
 }, [selecionada]);

 const verDiff = useCallback(async (a: number, b: number) => {
 if (!selecionada) return;
 try { const r = await comToken(`/api/k/d/diferenca?id=${encodeURIComponent(selecionada)}&a=${a}&b=${b}`); if (r.ok) { const d = await r.json(); setDiff(d); } }
 catch { setDiff(null); }
 }, [selecionada]);

 const voltarAVersao = useCallback(async (n: number) => {
 if (!selecionada) return;
 try {
 const r = await comToken(`/api/k/d/peca?id=${encodeURIComponent(selecionada)}&versao=${n}`); if (!r.ok) return;
 const d = await r.json(); if (d.peca) { setPecaJson(d.peca); setSujo(true); }
 const rH = await comToken(`/api/k/d/html?id=${encodeURIComponent(selecionada)}&versao=${n}`); if (rH.ok) { const dH = await rH.json(); setHtmlPeca(dH.html || ''); }
 } catch (x) { setErro(ERRO_CURTO(x)); }
 }, [selecionada]);

 useEffect(() => { if (mostrarVersoes && versoesRef.current) versoesRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [mostrarVersoes]);
 const sistemasDisp = sobre.dado?.sistemas.filter((s) => s.disponivel) || [];
 useEffect(() => { if (sistemasDisp.length && !sistemasDisp.find((s) => s.id === briefSistema)) setBriefSistema(sistemasDisp[0].id); }, [sistemasDisp, briefSistema]);
 const estiloEscala = escala === 'auto' ? { width: '100%', aspectRatio: '1920/1080' } : { width: escala === '50' ? '50%' : '100%', aspectRatio: '1920/1080' };

 const handleCanvasClick = useCallback((evt: React.MouseEvent) => {
 if (!pecaJson) return; const pt = cliqueParaQuadro(evt, iframeRef.current, escala);
 if (!pt) { setSelecionado(null); return; }
 const hit = elementoEm(pecaJson, pt.x, pt.y);
 if (hit) setSelecionado({ pagina: hit.pagina, id: hit.el.id, grupo: hit.grupo, caixa: [...hit.el.caixa] as [number, number, number, number] }); else setSelecionado(null);
 }, [pecaJson, escala]);

 const handleCanvasDblClick = useCallback((evt: React.MouseEvent) => {
 if (!pecaJson) return; const pt = cliqueParaQuadro(evt, iframeRef.current, escala); if (!pt) return;
 const hit = elementoEm(pecaJson, pt.x, pt.y);
 if (hit && (hit.el.tipo === 'titulo' || hit.el.tipo === 'texto')) {
 setEditandoTexto({ id: hit.el.id, grupo: hit.grupo, valor: String(hit.el.texto || '') });
 setSelecionado({ pagina: hit.pagina, id: hit.el.id, grupo: hit.grupo, caixa: [...hit.el.caixa] as [number, number, number, number] });
 }
 }, [pecaJson, escala]);

 const confirmarTexto = useCallback(() => {
 if (!editandoTexto || !pecaJson || !selecionado) return;
 setPecaJson(aplicarEdicao(pecaJson, selecionado.pagina, editandoTexto.id, editandoTexto.grupo, (el) => ({ ...el, texto: editandoTexto.valor })));
 setSujo(true); setEditandoTexto(null);
 }, [editandoTexto, pecaJson, selecionado]);

 useEffect(() => {
 if (!selecionado || !pecaJson || editandoTexto) return;
 const handler = (e: KeyboardEvent) => {
 const passo = e.shiftKey ? 10 : 1; let dx = 0, dy = 0;
 if (e.key === 'ArrowLeft') dx = -passo; else if (e.key === 'ArrowRight') dx = passo; else if (e.key === 'ArrowUp') dy = -passo; else if (e.key === 'ArrowDown') dy = passo; else return;
 e.preventDefault();
 setPecaJson(aplicarEdicao(pecaJson, selecionado.pagina, selecionado.id, selecionado.grupo, (el) => {
 const [x, y, w, h] = el.caixa; return { ...el, caixa: [Math.max(0, Math.min(x + dx, QUADRO.largura - w)), Math.max(0, Math.min(y + dy, QUADRO.altura - h)), w, h] };
 }));
 setSujo(true);
 setSelecionado((s) => s ? { ...s, caixa: [Math.max(0, Math.min(s.caixa[0] + dx, QUADRO.largura - s.caixa[2])), Math.max(0, Math.min(s.caixa[1] + dy, QUADRO.altura - s.caixa[3])), s.caixa[2], s.caixa[3]] } : null);
 };
 window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler);
 }, [selecionado, pecaJson, editandoTexto]);

 if (sobre.carregando) return (<div className="p-4 pb-32 max-w-5xl mx-auto space-y-6"><div className="flex items-center gap-3 mb-6"><Palette size={28} className="text-koema-accent" /><h1 className="text-xl font-semibold text-koema-text">Design</h1></div><div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <Esqueleto key={i} linhas={1} />)}</div></div>);

 return (<div className="p-4 pb-32 max-w-5xl mx-auto space-y-6">
 <div className="flex items-center gap-3 mb-2"><Palette size={28} className="text-koema-accent" /><div><h1 className="text-xl font-semibold text-koema-text">Design</h1><p className="text-k-sm text-koema-muted">Peças visuais · edição direta · versões · exportar PNG/PDF</p></div><button onClick={() => { void sobre.denovo(); void carregarPecas(); }} aria-label="Atualizar" className="ml-auto text-koema-muted hover:text-koema-text transition-colors p-2"><RefreshCw size={18} /></button></div>
 {erro && <div className="glass-panel p-3 text-xs font-mono text-koema-danger whitespace-pre-wrap break-words">{erro}</div>}

 {!selecionada && <Secao titulo="Nova peça" direita={<span className="text-k-xs text-koema-faint">D1 · lâmina de uma página</span>}>
 <div className="space-y-3">
 <label className="block"><span className="text-k-sm text-koema-muted block mb-1">Descreva a peça</span><textarea value={pedido} onChange={(e) => setPedido(e.target.value)} rows={3} placeholder="Ex.: lâmina com título, três KPIs e gráfico de barras da receita trimestral" className="w-full rounded-k-sm bg-koema-line/5 border border-koema-line/20 px-3 py-2 text-k-sm text-koema-text focus:outline-none focus:ring-1 focus:ring-koema-accent resize-y min-h-[72px]" /></label>
 <button type="button" onClick={() => setBreveAberto((v) => !v)} className="flex items-center gap-1 text-k-xs text-koema-muted hover:text-koema-text">{breveAberto ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Resumo do pedido (opcional)</button>
 {breveAberto && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
 <label className="block"><span className="text-k-xs text-koema-muted block mb-1">Tipo</span><select value={briefTipo} onChange={(e) => setBriefTipo(e.target.value)} className="w-full rounded-k-sm bg-koema-line/5 border border-koema-line/20 px-2 py-1.5 text-k-sm text-koema-text">{TIPOS.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
 <label className="block"><span className="text-k-xs text-koema-muted block mb-1">Sistema de design</span><select value={briefSistema} onChange={(e) => setBriefSistema(e.target.value)} className="w-full rounded-k-sm bg-koema-line/5 border border-koema-line/20 px-2 py-1.5 text-k-sm text-koema-text">{sistemasDisp.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}{!sistemasDisp.length && <option value="">— nenhum —</option>}</select></label>
 <label className="block sm:col-span-2"><span className="text-k-xs text-koema-muted block mb-1">Para quem (opcional)</span><input value={briefPara} onChange={(e) => setBriefPara(e.target.value)} maxLength={200} className="w-full rounded-k-sm bg-koema-line/5 border border-koema-line/20 px-2 py-1.5 text-k-sm text-koema-text" /></label>
 <label className="block sm:col-span-2"><span className="text-k-xs text-koema-muted block mb-1">Mensagem única (opcional)</span><input value={briefMsg} onChange={(e) => setBriefMsg(e.target.value)} maxLength={400} className="w-full rounded-k-sm bg-koema-line/5 border border-koema-line/20 px-2 py-1.5 text-k-sm text-koema-text" /></label>
 </div>}
 <div className="flex items-center gap-2 pt-1"><button disabled={gerando || !pedido.trim() || !sistemasDisp.length} onClick={() => void gerar()} className="k-btn k-btn-primary flex items-center gap-1.5 disabled:opacity-50">{gerando ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{gerando ? 'Gerando…' : 'Gerar'}</button>{!sistemasDisp.length && <span className="text-k-xs text-koema-warn flex items-center gap-1"><AlertTriangle size={12} />Nenhum sistema disponível</span>}<p className="text-k-xs text-koema-faint ml-auto">Tem dado interno? Roda só no modelo local.</p></div>
 </div>
 </Secao>}

 {selecionada && <Secao titulo="Canvas" direita={<div className="flex flex-wrap items-center gap-2"><button onClick={() => { setSelecionada(null); setSelecionado(null); }} className="k-btn k-btn-sm flex items-center gap-1"><ArrowLeft size={14} />Voltar</button><select value={escala} onChange={(e) => setEscala(e.target.value)} aria-label="Escala" className="rounded-k-sm bg-koema-line/5 border border-koema-line/20 px-2 py-1 text-k-xs text-koema-text">{ESCALAS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select><button disabled={salvando || !sujo} onClick={() => void salvar()} className="k-btn k-btn-sm flex items-center gap-1.5 disabled:opacity-50">{salvando ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}{salvando ? 'Salvando…' : sujo ? 'Salvar' : 'Salvo'}</button><button disabled={exportando || carregandoCanvas} onClick={() => void exportar('png')} className="k-btn k-btn-sm flex items-center gap-1.5 disabled:opacity-50">{exportando ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />}PNG</button><button disabled={exportando || carregandoCanvas} onClick={() => void exportar('pdf')} className="k-btn k-btn-sm flex items-center gap-1.5 disabled:opacity-50">{exportando ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}PDF</button><button onClick={() => { setMostrarVersoes((v) => !v); if (!mostrarVersoes) void carregarVersoes(); }} className="k-btn k-btn-sm flex items-center gap-1.5"><History size={14} />{mostrarVersoes ? 'Ocultar versões' : 'Versões'}</button></div>}>
 {carregandoCanvas ? (<div className="aspect-video bg-koema-line/5 rounded-k-sm flex items-center justify-center"><Loader2 size={24} className="animate-spin text-koema-muted" /></div>) : htmlPeca ? (
 <div className="relative flex justify-center bg-koema-line/5 rounded-k-sm p-2 overflow-x-auto" onClick={handleCanvasClick} onDoubleClick={handleCanvasDblClick}>
 <iframe ref={iframeRef} srcDoc={htmlPeca} sandbox="" title={`Peça ${selecionada}`} style={estiloEscala} className="border-0 bg-white shadow-sm pointer-events-none" />
 {selecionado && !editandoTexto && (() => {
 const iframe = iframeRef.current; if (!iframe) return null;
 const rect = iframe.getBoundingClientRect(); const parentRect = iframe.parentElement?.getBoundingClientRect(); if (!parentRect) return null;
 const scaleX = escala === '50' ? 0.5 : escala === '100' ? 1 : rect.width / QUADRO.largura;
 const scaleY = escala === '50' ? 0.5 : escala === '100' ? 1 : rect.height / QUADRO.altura;
 const offX = rect.left - parentRect.left, offY = rect.top - parentRect.top;
 const [x, y, w, h] = selecionado.caixa;
 const sx = offX + x * scaleX, sy = offY + y * scaleY, sw = w * scaleX, sh = h * scaleY;
 const cantos = [['tl', sx, sy], ['tr', sx + sw, sy], ['bl', sx, sy + sh], ['br', sx + sw, sy + sh]] as const;
 return (<div className="absolute inset-0 pointer-events-none">
 <div className="absolute border-2 border-koema-accent pointer-events-auto cursor-move" style={{ left: sx, top: sy, width: sw, height: sh }} />
 {cantos.map(([c, cx, cy]) => <div key={c} className="absolute w-3 h-3 bg-koema-accent rounded-full pointer-events-auto cursor-nwse-resize -translate-x-1/2 -translate-y-1/2" style={{ left: cx, top: cy }} />)}
 </div>);
 })()}
 {editandoTexto && selecionado && (() => {
 const iframe = iframeRef.current; if (!iframe) return null;
 const rect = iframe.getBoundingClientRect(); const parentRect = iframe.parentElement?.getBoundingClientRect(); if (!parentRect) return null;
 const scaleX = escala === '50' ? 0.5 : escala === '100' ? 1 : rect.width / QUADRO.largura;
 const scaleY = escala === '50' ? 0.5 : escala === '100' ? 1 : rect.height / QUADRO.altura;
 const offX = rect.left - parentRect.left, offY = rect.top - parentRect.top;
 const [x, y, w, h] = selecionado.caixa;
 return (<div className="absolute" style={{ left: offX + x * scaleX, top: offY + y * scaleY, width: w * scaleX, height: h * scaleY }}>
 <textarea autoFocus value={editandoTexto.valor} onChange={(e) => setEditandoTexto((et) => et ? { ...et, valor: e.target.value } : null)}
 onBlur={confirmarTexto} onKeyDown={(e) => { if (e.key === 'Escape') setEditandoTexto(null); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); confirmarTexto(); } }}
 className="w-full h-full p-1 text-sm bg-white/90 border-2 border-koema-accent rounded outline-none resize-none" />
 </div>);
 })()}
 </div>
 ) : (<div className="aspect-video bg-koema-line/5 rounded-k-sm flex items-center justify-center text-koema-muted text-sm">HTML da peça não disponível</div>)}
 {selecionado && !editandoTexto && <p className="mt-2 text-k-xs text-koema-faint flex items-center gap-2"><Move size={12} />Arraste para mover · <Type size={12} />Duplo-clique para editar texto · Setas movem 1u (Shift+seta 10u)</p>}
 </Secao>}

 {selecionada && pecaJson && <Secao titulo="Pedir" direita={selecionado ? (() => { const el = elementoEm(pecaJson, selecionado.caixa[0] + 1, selecionado.caixa[1] + 1)?.el; const txt = el && (el.tipo === 'titulo' || el.tipo === 'texto') ? String(el.texto || '').slice(0, 40) : ''; return <span className="text-k-xs text-koema-accent truncate max-w-[260px]" title={txt}>{el?.tipo || 'elemento'}{txt ? ` · "${txt}${String(el?.texto || '').length > 40 ? '…' : ''}"` : ''}</span>; })() : <span className="text-k-xs text-koema-faint">Peça inteira</span>}>
 <div className="flex gap-2">
 <input value={pedirTexto} onChange={(e) => setPedirTexto(e.target.value)} placeholder={selecionado ? `Alterar ${selecionado.id}: ex. "mova para a direita", "troque a cor"` : 'Alterar a peça: ex. "adicione um gráfico", "mude o título"'}
 className="flex-1 rounded-k-sm bg-koema-line/5 border border-koema-line/20 px-3 py-2 text-k-sm text-koema-text focus:outline-none focus:ring-1 focus:ring-koema-accent"
 onKeyDown={(e) => { if (e.key === 'Enter') void pedirAoModelo(); }} />
 <button disabled={pedindo || !pedirTexto.trim()} onClick={() => void pedirAoModelo()} className="k-btn k-btn-primary flex items-center gap-1.5 disabled:opacity-50">
 {pedindo ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />}{pedindo ? 'Enviando…' : 'Pedir'}
 </button>
 </div>
 </Secao>}

 {selecionada && mostrarVersoes && <div ref={versoesRef}><Secao titulo={`Versões (${versoes.length})`} direita={<button onClick={() => void carregarVersoes()} className="text-koema-muted hover:text-koema-text p-1"><RefreshCw size={14} /></button>}>
 {carregandoVersoes ? <Esqueleto linhas={3} /> : versoes.length === 0 ? <Vazio titulo="Sem versões" sub="Gere ou edite a peça para criar versões." /> : <>
 <div className="space-y-1">
 {versoes.sort((a, b) => b.n - a.n).map((v) => <div key={v.n} className={`flex items-center gap-3 p-2 rounded-k-sm text-k-sm ${v.n === versaoAtual ? 'bg-koema-accent/10 ring-1 ring-koema-accent' : 'hover:bg-koema-line/5'}`}>
 <span className="font-mono text-koema-muted w-8">v{v.n}</span>
 <span className="flex-1 min-w-0 truncate text-koema-text">{v.origem}</span>
 <span className="text-k-xs text-koema-faint">{new Date(v.em).toLocaleString('pt-BR')}</span>
 {v.n !== versaoAtual && <button onClick={() => void voltarAVersao(v.n)} className="k-btn k-btn-sm flex items-center gap-1"><Undo2 size={12} />Voltar</button>}
 {v.n < versaoAtual && <button onClick={() => void verDiff(v.n, versaoAtual)} className="k-btn k-btn-sm">Diff</button>}
 </div>)}
 </div>
 {diff && !diff.igual && <div className="mt-3 p-3 glass-panel text-k-xs space-y-2">
 <p className="font-medium text-koema-text">Diferença v{diff.a} → v{diff.b}</p>
 {diff.acrescentados.length > 0 && <p className="text-koema-ok">+ {diff.acrescentados.length} elemento(s): {diff.acrescentados.map((e) => `${e.id} (${e.tipo})`).join(', ')}</p>}
 {diff.tirados.length > 0 && <p className="text-koema-danger">− {diff.tirados.length} elemento(s): {diff.tirados.map((e) => `${e.id} (${e.tipo})`).join(', ')}</p>}
 {diff.alterados.length > 0 && <div className="text-koema-text">{diff.alterados.map((a) => <p key={a.id}>~ {a.id}: {a.campos.map((c) => c.campo).join(', ')}</p>)}</div>}
 {diff.peca.length > 0 && <p className="text-koema-muted">Peça: {diff.peca.map((c) => c.campo).join(', ')}</p>}
 </div>}
 {diff?.igual && <p className="mt-2 text-k-xs text-koema-faint">Versões idênticas.</p>}
 </>}
 </Secao></div>}

 {!selecionada && <Secao titulo={`Peças (${pecas.length})`} direita={<button onClick={() => void carregarPecas()} className="text-koema-muted hover:text-koema-text p-1"><RefreshCw size={14} /></button>}>
 {carregandoPecas ? (<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{Array.from({ length: 4 }).map((_, i) => <Esqueleto key={i} linhas={1} />)}</div>) : pecas.length === 0 ? (<Vazio titulo="Nenhuma peça criada ainda" sub="Descreva uma lâmina acima para gerar." />) : (
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
 {pecas.map((p) => (<button key={p.id} onClick={() => setSelecionada(p.id)} className="w-full text-left glass-panel p-3 transition-all hover:bg-koema-line/5">
 <div className="flex items-start gap-3"><div className="mt-1 shrink-0"><FileText size={16} className="text-koema-muted" /></div>
 <div className="min-w-0 flex-1"><p className="font-medium text-koema-text truncate">{p.nome || p.id}</p>
 <div className="flex gap-2 text-k-xs text-koema-muted mt-0.5"><span>{p.tipo}</span><span>·</span><span>{p.sistema}</span><span>·</span><span>v{p.versoes}</span><span>·</span><span>{new Date(p.criada).toLocaleDateString('pt-BR')}</span></div></div></div>
 </button>))}
 </div>)}
 </Secao>}

 {!selecionada && <Secao titulo="Sistemas de design disponíveis">
 <div className="flex flex-wrap gap-2">{(sobre.dado?.sistemas || []).map((s) => <span key={s.id} className={`px-2 py-1 rounded-k-sm text-k-xs ${s.disponivel ? 'bg-koema-line/10 text-koema-text' : 'bg-koema-line/5 text-koema-faint'}`}>{s.nome}{!s.disponivel && ' (indisponível)'}</span>)}{(sobre.dado?.sistemas || []).length === 0 && <span className="text-k-xs text-koema-faint">Nenhum sistema carregado</span>}</div>
 <p className="mt-2 text-k-xs text-koema-faint">Elementos: {(sobre.dado?.catalogo?.elementos || []).join(', ') || '—'}</p>
 </Secao>}
 </div>);
}
