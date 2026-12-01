import { useEffect, useRef, useState } from 'react';
import type { Elemento, Peca, Selecao } from './modelo';
import { elementos, pontoNoQuadro } from './modelo';

export default function CanvasLamina({ peca, html, escala, selecao, selecionar, alterar }: {
 peca: Peca; html: string; escala: string; selecao: Selecao | null;
 selecionar: (s: Selecao | null) => void; alterar: (s: Selecao, novo: Partial<Elemento>) => void;
}) {
 const quadro = useRef<HTMLDivElement>(null);
 const [largura, setLargura] = useState(0);
 useEffect(() => {
  const el = quadro.current; if (!el) return;
  const medir = () => setLargura(el.getBoundingClientRect().width);
  medir(); const observer = new ResizeObserver(medir); observer.observe(el);
  return () => observer.disconnect();
 }, []);
 const arraste = useRef<{ x: number; y: number; selecao: Selecao; tamanho: boolean } | null>(null);
 const [texto, setTexto] = useState<string | null>(null);
 const itens = elementos(peca);
 const atual = selecao ? itens.find((s) => s.pagina === selecao.pagina && s.grupo === selecao.grupo && s.elemento.id === selecao.elemento.id) || null : null;
 const caixaAbsoluta = (s: Selecao) => {
  const c = [...s.elemento.caixa];
  const g = s.grupo ? peca.paginas.find((p) => p.id === s.pagina)?.elementos.find((e) => e.id === s.grupo) : null;
  if (g) { c[0] += g.caixa[0]; c[1] += g.caixa[1]; }
  return c;
 };
 const limites = (s: Selecao) => {
  const g = s.grupo ? peca.paginas.find((p) => p.id === s.pagina)?.elementos.find((e) => e.id === s.grupo) : null;
  return { largura: g?.caixa[2] ?? peca.quadro.largura, altura: g?.caixa[3] ?? peca.quadro.altura };
 };
 const mover = (s: Selecao, dx: number, dy: number, tamanho = false) => {
  const [x, y, w, h] = s.elemento.caixa, l = limites(s);
  alterar(s, { caixa: tamanho ? [x, y, Math.max(1, Math.min(l.largura - x, w + dx)), Math.max(1, Math.min(l.altura - y, h + dy))]
   : [Math.max(0, Math.min(l.largura - w, x + dx)), Math.max(0, Math.min(l.altura - h, y + dy)), w, h] });
 };
 const confirmar = () => { if (atual && texto !== null) alterar(atual, { texto }); setTexto(null); };
 return <div className="criar-canvas-area">
  <div className="criar-canvas-scroll">
   <div ref={quadro} className="criar-quadro" style={{ width: escala === 'auto' ? '100%' : `${peca.quadro.largura * Number(escala) / 100}px`, aspectRatio: `${peca.quadro.largura}/${peca.quadro.altura}` }}>
    <iframe srcDoc={html} sandbox="" title={peca.nome || 'Lâmina'} tabIndex={-1} style={{ width: peca.quadro.largura, height: peca.quadro.altura, transform: `scale(${largura / peca.quadro.largura})` }} />
    <div className="criar-elementos" aria-label="Elementos da lâmina">
     {itens.map((s) => {
      const [x, y, w, h] = caixaAbsoluta(s), ativo = atual?.elemento.id === s.elemento.id;
      const style = { left: `${x / peca.quadro.largura * 100}%`, top: `${y / peca.quadro.altura * 100}%`, width: `${w / peca.quadro.largura * 100}%`, height: `${h / peca.quadro.altura * 100}%` };
      return <button key={`${s.pagina}/${s.grupo || ''}/${s.elemento.id}`} className={`criar-elemento ${ativo ? 'selecionado' : ''}`} style={style}
       aria-label={`Selecionar ${s.elemento.tipo}: ${s.elemento.texto || s.elemento.id}`} aria-pressed={ativo}
       onFocus={() => selecionar(s)} onClick={() => selecionar(s)}
       onDoubleClick={() => { if (typeof s.elemento.texto === 'string') setTexto(s.elemento.texto); }}
       onKeyDown={(e) => {
        if (e.key === 'Escape') { selecionar(null); setTexto(null); }
        if (e.key === 'Enter' && typeof s.elemento.texto === 'string') { e.preventDefault(); setTexto(s.elemento.texto); }
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault(); const n = e.shiftKey ? 10 : 1;
        mover(s, e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0, e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0, e.altKey);
       }}
       onPointerDown={(e) => {
        if (e.button !== 0 || !quadro.current) return;
        const p = pontoNoQuadro(e.clientX, e.clientY, quadro.current.getBoundingClientRect(), peca.quadro);
        selecionar(s); arraste.current = { ...p, selecao: s, tamanho: e.altKey }; e.currentTarget.setPointerCapture(e.pointerId);
       }}
       onPointerMove={(e) => {
        const d = arraste.current; if (!d || !quadro.current) return;
        const p = pontoNoQuadro(e.clientX, e.clientY, quadro.current.getBoundingClientRect(), peca.quadro);
        mover(d.selecao, Math.round(p.x - d.x), Math.round(p.y - d.y), d.tamanho);
       }} onPointerUp={() => { arraste.current = null; }} onPointerCancel={() => { arraste.current = null; }} />;
     })}
     {atual && texto !== null && (() => {
      const [x, y, w, h] = caixaAbsoluta(atual);
      return <textarea autoFocus aria-label="Editar texto" value={texto} style={{ left: `${x / peca.quadro.largura * 100}%`, top: `${y / peca.quadro.altura * 100}%`, width: `${w / peca.quadro.largura * 100}%`, height: `${h / peca.quadro.altura * 100}%` }}
       onChange={(e) => setTexto(e.target.value)} onBlur={confirmar} onKeyDown={(e) => { if (e.key === 'Escape') setTexto(null); else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); confirmar(); } }} />;
     })()}
    </div>
   </div>
  </div>
  <p className="criar-ajuda">Clique para selecionar · arraste ou use setas para mover · Alt para redimensionar · Enter para editar texto</p>
 </div>;
}
