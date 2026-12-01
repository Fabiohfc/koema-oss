import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronUp } from 'lucide-react';

export interface ItemEstado { id: string; texto: string; conteudo: ReactNode; emDetalhe?: boolean }

/** Ordem da lista = prioridade. Estados auxiliares e overflow dividem uma dobra. */
export default function BarraEstado({ itens }: { itens: ItemEstado[] }) {
    const barra = useRef<HTMLElement>(null), medida = useRef<HTMLDivElement>(null), medidaEstado = useRef<HTMLSpanElement>(null), botao = useRef<HTMLButtonElement>(null), painel = useRef<HTMLDivElement>(null);
    const [quantos, setQuantos] = useState(0), [aberto, setAberto] = useState(false);
    const prioritarios = itens.filter((i) => !i.emDetalhe);
    const sempreDetalhe = prioritarios.length !== itens.length;
    const assinatura = itens.map((i) => `${i.id}:${i.texto}:${i.emDetalhe ? 1 : 0}`).join('\n');
    useLayoutEffect(() => {
        const medir = () => {
            if (!barra.current || !medida.current) return;
            const css = getComputedStyle(barra.current), gap = parseFloat(css.columnGap) || 0;
            const largura = barra.current.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
            const tamanhos = [...medida.current.children].map((e) => e.getBoundingClientRect().width + 16);
            const total = tamanhos.reduce((s, v) => s + v + gap, -gap);
            const reserva = sempreDetalhe || total > largura ? (medidaEstado.current?.getBoundingClientRect().width || 74) + gap : 0;
            let usados = 0, n = 0;
            for (const tamanho of tamanhos) {
                if (usados + tamanho + reserva > largura) break;
                usados += tamanho + gap; n++;
            }
            setQuantos(n);
        };
        medir();
        const ro = new ResizeObserver(medir); ro.observe(barra.current!); ro.observe(medida.current!);
        return () => ro.disconnect();
    }, [assinatura, sempreDetalhe]);
    useLayoutEffect(() => {
        if (!aberto) return;
        painel.current?.focus();
        const fora = (e: PointerEvent) => { if (!barra.current?.contains(e.target as Node)) setAberto(false); };
        document.addEventListener('pointerdown', fora);
        return () => document.removeEventListener('pointerdown', fora);
    }, [aberto]);
    const fecha = () => { setAberto(false); botao.current?.focus(); };
    const visiveis = prioritarios.slice(0, quantos);
    const ocultos = itens.filter((i) => !visiveis.includes(i));
    return <footer ref={barra} data-barra-estado aria-label="Estado do aplicativo" className="relative flex shrink-0 min-h-7 py-0.5 px-3.5 items-center gap-x-4 text-k-xs text-koema-muted border-t border-koema-line/[0.09] bg-koema-side">
        <div aria-hidden="true" className="invisible absolute inset-0 overflow-hidden pointer-events-none">
            <div ref={medida} className="flex gap-4 whitespace-nowrap w-max">
                {prioritarios.map((i) => <span key={i.id} className="font-semibold">{i.texto}</span>)}
            </div>
            <span ref={medidaEstado} className="k-btn k-btn-sm">Estado <ChevronUp size={12} /></span>
        </div>
        {visiveis.map((i) => <span key={i.id} data-estado-item={i.id} title={i.texto} aria-label={i.texto} tabIndex={0} className="shrink-0 whitespace-nowrap">{i.conteudo}</span>)}
        {ocultos.length > 0 && <button ref={botao} type="button" data-estado-mais aria-expanded={aberto} aria-controls={aberto ? 'estado-completo' : undefined} title={ocultos.map((i) => i.texto).join('\n')} className="ml-auto shrink-0 k-btn k-btn-sm" onClick={() => setAberto((v) => !v)}>Estado <ChevronUp size={12} aria-hidden="true" className={aberto ? 'rotate-180' : ''} /></button>}
        {aberto && ocultos.length > 0 && <div ref={painel} id="estado-completo" role="dialog" aria-label="Estado completo do aplicativo" tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); fecha(); } }} className="absolute bottom-full right-2 mb-2 z-[90] w-[min(28rem,calc(100vw-2rem))] max-h-[60vh] overflow-y-auto k-card p-3 shadow-k2">
            <div className="flex items-center justify-between gap-3 mb-2"><b className="text-koema-text">Estado do aplicativo</b><button className="k-btn k-btn-sm" onClick={fecha}>Fechar</button></div>
            <ul className="space-y-2 leading-relaxed [overflow-wrap:break-word] [word-break:normal]">{ocultos.map((i) => <li key={i.id} title={i.texto} data-estado-item={i.id} tabIndex={i.id === 'central' ? undefined : 0}>{i.conteudo}</li>)}</ul>
        </div>}
    </footer>;
}
