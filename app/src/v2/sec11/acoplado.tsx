// Onda 19b · terminal acoplado à conversa: ao lado em janela larga, embaixo em janela estreita, com divisor arrastável. A tela cheia
// (#/terminal) continua existindo; o painel reusa o mesmo componente dela. O xterm só é baixado quando o painel abre (lazy).
import { lazy, Suspense, useEffect, useRef, useSyncExternalStore, type ReactNode, type PointerEvent as Ponteiro } from 'react';
import { SquareTerminal } from 'lucide-react';
import { prende } from './logica';

const PainelTerminal = lazy(() => import('./PainelTerminal'));
const CHAVE = 'koema_terminal_acoplado';
interface Estado { aberto: boolean; sessao: string; w: number; h: number }
// preferência só desta janela (aberto e tamanho); sem ela, o painel nasce fechado
const guardado = (): Partial<Estado> => { try { return JSON.parse(window.localStorage.getItem(CHAVE) || '{}'); } catch { return {}; } };
let estado: Estado = { aberto: false, sessao: '', w: 460, h: 300, ...(typeof window === 'undefined' ? {} : guardado()) };
const ouvintes = new Set<() => void>();
const muda = (p: Partial<Estado>) => {
    estado = { ...estado, ...p };
    try { window.localStorage.setItem(CHAVE, JSON.stringify({ aberto: estado.aberto, w: estado.w, h: estado.h })); } catch { /* vale só nesta sessão */ }
    ouvintes.forEach((f) => f());
};
export const useAcoplado = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => estado, () => estado);
/** Abre o painel ao lado da conversa; com `sessao`, já nessa sessão. */
export const abreTerminal = (sessao?: string) => muda({ aberto: true, ...(sessao ? { sessao } : {}) });
export const fechaTerminal = () => muda({ aberto: false });
export const escolheSessao = (sessao: string) => muda({ sessao });

export const BotaoTerminal = () => {
    const a = useAcoplado();
    return <button data-terminal-acoplar className="k-btn k-btn-sm" aria-pressed={a.aberto} title={a.aberto ? 'Fechar o terminal ao lado da conversa' : 'Abrir um terminal ao lado da conversa'}
        onClick={() => (a.aberto ? fechaTerminal() : abreTerminal())}><SquareTerminal size={13} />Terminal</button>;
};

/** Envolve a conversa: ela à esquerda (ou em cima) e, com o painel aberto, o terminal ao lado (ou embaixo) com divisor arrastável. */
export function ComTerminal({ children, chamadas }: { children: ReactNode; chamadas: { nome: string | null; args?: unknown; resumo?: string }[] }) {
    const a = useAcoplado(), caixa = useRef<HTMLDivElement>(null);
    const largo = () => window.matchMedia('(min-width: 1024px)').matches;
    useEffect(() => {
        if (!a.aberto || !caixa.current) return;
        // A preferência de uma janela larga também precisa caber depois de redimensionar
        // a janela ou de abrir a lateral; a conversa conserva espaço para o compositor.
        const obs = new ResizeObserver(() => {
            const r = caixa.current!.getBoundingClientRect();
            const w = prende(estado.w, r.width), h = prende(estado.h, r.height, 180, 220);
            if (w !== estado.w || h !== estado.h) muda({ w, h });
        });
        obs.observe(caixa.current);
        return () => obs.disconnect();
    }, [a.aberto]);
    const mede = (x: number, y: number) => {
        const r = caixa.current?.getBoundingClientRect(); if (!r) return;
        if (largo()) muda({ w: prende(r.right - x, r.width) }); else muda({ h: prende(r.bottom - y, r.height, 180, 220) });
    };
    const arrasta = (ev: Ponteiro<HTMLDivElement>) => {
        ev.preventDefault();
        const alvo = ev.currentTarget, move = (m: PointerEvent) => mede(m.clientX, m.clientY);
        const fim = () => { alvo.removeEventListener('pointermove', move); alvo.removeEventListener('pointerup', fim); alvo.removeEventListener('pointercancel', fim); };
        alvo.setPointerCapture(ev.pointerId); alvo.addEventListener('pointermove', move); alvo.addEventListener('pointerup', fim); alvo.addEventListener('pointercancel', fim);
    };
    const tecla = (ev: React.KeyboardEvent) => {
        const passo = ({ ArrowLeft: 24, ArrowUp: 24, ArrowRight: -24, ArrowDown: -24 } as Record<string, number>)[ev.key]; if (!passo) return;
        ev.preventDefault(); const r = caixa.current!.getBoundingClientRect();
        if (largo()) muda({ w: prende(a.w + passo, r.width) }); else muda({ h: prende(a.h + passo, r.height, 180, 220) });
    };
    return <div ref={caixa} data-com-terminal={a.aberto ? 'aberto' : 'fechado'} className="h-full min-h-0 flex flex-col lg:flex-row">
        <div className="flex-1 min-w-0 min-h-0">{children}</div>
        {a.aberto && <>
            <div role="separator" tabIndex={0} aria-label="Redimensionar o terminal (setas ajustam)" aria-orientation={largo() ? 'vertical' : 'horizontal'} data-divisor onPointerDown={arrasta} onKeyDown={tecla}
                className="shrink-0 touch-none bg-koema-line/[0.09] hover:bg-koema-accent/50 focus-visible:bg-koema-accent/60 outline-none h-1.5 cursor-row-resize lg:h-auto lg:w-1.5 lg:cursor-col-resize" />
            <aside aria-label="Terminal ao lado da conversa" data-terminal-acoplado style={{ ['--tw' as string]: `${a.w}px`, ['--th' as string]: `${a.h}px` }}
                className="shrink-0 min-h-0 min-w-0 flex flex-col bg-koema-bg p-2.5 h-[var(--th)] lg:h-auto lg:w-[var(--tw)]">
                <Suspense fallback={<p role="status" className="k-meta p-2">Abrindo o terminal…</p>}><PainelTerminal chamadas={chamadas} /></Suspense>
            </aside>
        </>}
    </div>;
}
