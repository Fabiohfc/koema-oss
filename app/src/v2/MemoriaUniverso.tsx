// Direção: encontrar uma lembrança; destaque no caminho da busca. Variação 2, movimento 1, densidade 5.
import { useEffect, useRef, useState } from 'react';
import type { Grafo } from './api';
import { constelacao, caminhoBusca, tokenNota } from './MemoriaUniversoLogica';

export default function MemoriaUniverso({ g, achados, abre }: { g: Grafo; achados: string[]; abre: (id: string) => void }) {
    const canvas = useRef<HTMLCanvasElement>(null), controle = useRef({ zoom: 1, angulo: 0, inclina: 0, foco: -1 });
    const [zoom, setZoom] = useState(100);
    const [pausa, setPausa] = useState(false), [rotulo, setRotulo] = useState('Selecione uma estrela para abrir a lembrança.'), [reduzido, setReduzido] = useState(false);
    const abreRef = useRef(abre); abreRef.current = abre;
    const buscaKey = achados.join('\n');
    useEffect(() => {
        const el = canvas.current; if (!el) return;
        const c = el.getContext('2d'); if (!c) return;
        const media = matchMedia('(prefers-reduced-motion: reduce)'), { pontos, ligacoes } = constelacao(g);
        const acesos = caminhoBusca(g, buscaKey.split('\n'));
        let L = 1, A = 1, frame = 0, visivel = true, morto = false, ultimo = 0, abriu = false;
        let alvo: { i: number; em: number } | null = null;
        let pos: { x: number; y: number; z: number; r: number }[] = [];
        const css = getComputedStyle(document.documentElement);
        const cor = (token: string) => `rgb(${css.getPropertyValue(token).trim().split(' ').join(',')})`;
        let cores = g.nos.map(n => cor(tokenNota(n.tag))), texto = cor('--k-text'), linha = cor('--k-line'), acento = cor('--k-accent');
        const ctl = controle.current; ctl.zoom = zoom / 100;
        const tema = new MutationObserver(() => { cores = g.nos.map(n => cor(tokenNota(n.tag))); texto = cor('--k-text'); linha = cor('--k-line'); acento = cor('--k-accent'); agenda(); });
        tema.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        function pinta(t: number) {
            frame = 0; if (morto) return;
            const dt = Math.min(40, t - (ultimo || t)); ultimo = t;
            if (!media.matches && !pausa && visivel && !document.hidden && !alvo) ctl.angulo += dt * .000025;
            const r = Math.min(L, A) * .34 * ctl.zoom, ca = Math.cos(ctl.angulo), sa = Math.sin(ctl.angulo);
            pos = pontos.map(p => { const x = p.x * ca + p.z * sa, z = p.z * ca - p.x * sa; return { x: L / 2 + x * r, y: A / 2 + (p.y * Math.cos(ctl.inclina) - z * Math.sin(ctl.inclina)) * r, z, r: p.raio * (.8 + (z + 1) * .2) }; });
            const progresso = alvo ? media.matches ? 1 : Math.min(1, (t - alvo.em) / 320) : 0;
            c!.clearRect(0, 0, L, A); c!.save();
            if (alvo && pos[alvo.i]) { const p = pos[alvo.i], k = 1 + progresso * .7; c!.translate(L / 2, A / 2); c!.scale(k, k); c!.translate(-L / 2 - (p.x - L / 2) * progresso, -A / 2 - (p.y - A / 2) * progresso); }
            c!.lineWidth = .7;
            for (const [a, b] of ligacoes) {
                const liga = a === ctl.foco || b === ctl.foco || acesos.has(g.nos[a].id) && acesos.has(g.nos[b].id);
                c!.strokeStyle = liga ? acento : linha; c!.globalAlpha = liga ? .65 : .09;
                c!.beginPath(); c!.moveTo(pos[a].x, pos[a].y); c!.lineTo(pos[b].x, pos[b].y); c!.stroke();
                // Pulso de acesso: só nos caminhos ligados ao foco, por opacidade e posição.
                if (liga && ctl.foco >= 0 && !media.matches && !pausa) { const f = (t % 1400) / 1400; c!.globalAlpha = .7; c!.fillStyle = acento; c!.beginPath(); c!.arc(pos[a].x + (pos[b].x - pos[a].x) * f, pos[a].y + (pos[b].y - pos[a].y) * f, 1.7, 0, Math.PI * 2); c!.fill(); }
            }
            pos.forEach((p, i) => {
                const acesa = acesos.has(g.nos[i].id) || ctl.foco === i;
                c!.fillStyle = cores[i]; c!.globalAlpha = acesa ? .18 : .05 + (p.z + 1) * .025;
                c!.beginPath(); c!.arc(p.x, p.y, p.r * 3, 0, Math.PI * 2); c!.fill();
                c!.globalAlpha = acesa ? 1 : acesos.size ? .25 : .55 + (p.z + 1) * .2;
                c!.beginPath(); c!.arc(p.x, p.y, p.r, 0, Math.PI * 2); c!.fill();
            });
            c!.globalAlpha = 1;
            if (ctl.foco >= 0 && pos[ctl.foco]) { const p = pos[ctl.foco]; c!.fillStyle = texto; c!.font = `500 12px ${css.fontFamily}`; c!.fillText(g.nos[ctl.foco].id.replaceAll('_', ' ').slice(0, 38), Math.max(6, Math.min(L - 250, p.x + 12)), p.y - 12); }
            c!.restore();
            if (alvo && progresso === 1 && !abriu) { abriu = true; abreRef.current(g.nos[alvo.i].id); }
            if (visivel && !document.hidden && (!media.matches && !pausa || alvo && !abriu)) frame = requestAnimationFrame(pinta);
        }
        const agenda = () => { if (!frame && !morto) frame = requestAnimationFrame(pinta); };
        const mede = () => { L = el.clientWidth; A = el.clientHeight; const dpr = Math.min(devicePixelRatio || 1, 2); el.width = L * dpr; el.height = A * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0); agenda(); };
        const move = (ev: PointerEvent) => {
            if (ev.buttons === 1 && el.hasPointerCapture(ev.pointerId)) { ctl.angulo += ev.movementX * .006; ctl.inclina += ev.movementY * .006; agenda(); return; }
            const rect = el.getBoundingClientRect(), x = ev.clientX - rect.left, y = ev.clientY - rect.top;
            let perto = -1, dist = 225;
            pos.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < dist) { dist = d; perto = i; } });
            ctl.foco = perto; if (perto >= 0) setRotulo(g.nos[perto].id.replaceAll('_', ' ')); agenda();
        };
        let inicio = { x: 0, y: 0 };
        const down = (e: PointerEvent) => { move(e); inicio = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); };
        const up = (e: PointerEvent) => { el.releasePointerCapture(e.pointerId); if (Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) < 6 && ctl.foco >= 0) { alvo = { i: ctl.foco, em: performance.now() }; abriu = false; agenda(); } };
        // P1-6: zoom mínimo 100% para garantir legibilidade dos nós.
 const wheel = (e: WheelEvent) => { e.preventDefault(); setZoom(z => Math.round(Math.min(250, Math.max(100, z * Math.exp(-e.deltaY * .001))))); };
        const reduz = () => { setReduzido(media.matches); if (media.matches && frame) { cancelAnimationFrame(frame); frame = 0; } agenda(); };
        const observador = new ResizeObserver(mede), vis = new IntersectionObserver(es => { visivel = es[0].isIntersecting; if (!visivel && frame) { cancelAnimationFrame(frame); frame = 0; } else agenda(); });
        observador.observe(el); vis.observe(el); media.addEventListener('change', reduz); document.addEventListener('visibilitychange', agenda);
        el.addEventListener('pointermove', move); el.addEventListener('pointerdown', down); el.addEventListener('pointerup', up); el.addEventListener('wheel', wheel, { passive: false });
        reduz(); mede();
        return () => { morto = true; tema.disconnect(); cancelAnimationFrame(frame); observador.disconnect(); vis.disconnect(); media.removeEventListener('change', reduz); document.removeEventListener('visibilitychange', agenda); el.removeEventListener('pointermove', move); el.removeEventListener('pointerdown', down); el.removeEventListener('pointerup', up); el.removeEventListener('wheel', wheel); };
    }, [g, buscaKey, pausa, zoom]);
    return <div className="flex flex-col flex-1 min-h-[340px]">
        <div className="flex flex-wrap gap-2 px-4 py-2"><button className="k-btn k-btn-sm" disabled={reduzido} onClick={() => setPausa(!pausa)}>{reduzido ? 'Movimento reduzido' : pausa ? 'Retomar movimento' : 'Pausar movimento'}</button><label className="k-meta">Zoom<input aria-label="Zoom do universo" type="range" min="50" max="250" value={zoom} onChange={e => setZoom(Number(e.target.value))} /></label></div>
        <canvas ref={canvas} className="w-full flex-1 min-h-[280px] touch-pan-y" role="img" aria-label="Universo das lembranças. Arraste para girar. Use a Lista para navegar por teclado." />
        <p className="k-meta px-4 py-2">{rotulo}</p>
    </div>;
}
