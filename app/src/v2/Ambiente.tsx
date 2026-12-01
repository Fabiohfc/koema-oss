// Avaliação da prévia (C) · selo de ambiente: modo da instância (produção / prévia / ensaio), origem dos dados (reais / demonstração),
// motor (real / simulado) e a data-hora exata do build. Em produção o selo é mínimo (só a versão, na barra de estado e em Sobre);
// em prévia e ensaio fica à vista o tempo todo, na faixa do topo. Tudo lido da ponte; nada é suposto pela tela.
import { useRota } from './api';

const doisDig = (n: number) => String(n).padStart(2, '0');
export const BUILD = typeof __KOEMA_BUILD__ === 'string' ? __KOEMA_BUILD__ : '';
/** "13/11 09:40:12" no fuso desta máquina; o ISO inteiro vai no título. */
export const buildCurto = () => { const d = new Date(BUILD); return Number.isNaN(d.getTime()) ? 'build sem data' : `${doisDig(d.getDate())}/${doisDig(d.getMonth() + 1)} ${doisDig(d.getHours())}:${doisDig(d.getMinutes())}:${doisDig(d.getSeconds())}`; };

export function useAmbiente() {
    // Conselho 3 (9b): a tela só repete o que o servidor diz em /api/k/o2/ambiente (modo, procedência dos dados, motor). Nada é deduzido de
    // porta nem de pasta; campo que o servidor não informa aparece como "não informado" (nunca como demonstração nem como real).
    const { dado: d, carregando } = useRota<{ modo?: string; procedencia?: string | null; motor?: string }>('o2/ambiente');
    const MODO: Record<string, string> = { producao: 'produção', previa: 'prévia', ensaio: 'ensaio' }, DADOS: Record<string, string> = { real: 'dados reais', demonstracao: 'dados de demonstração', sintetico: 'dados sintéticos de teste', copia_real: 'cópia de dados reais' };
    const MOTOR: Record<string, string> = { real: 'motor real', simulado: 'motor simulado' };
    return { carregando, modo: MODO[d?.modo ?? ''] ?? null, dados: DADOS[d?.procedencia ?? ''] ?? 'procedência dos dados: não informada', motor: MOTOR[d?.motor ?? ''] ?? 'motor: não informado' };
}

/** Faixa do topo: em prévia e ensaio, sempre à vista; em produção, nada aqui (a versão fica na barra de estado e em Sobre). */
export function SeloAmbiente() {
    const a = useAmbiente();
    if (a.carregando || a.modo === 'produção') return null;
    // P3-18: selo mostra só modo + procedência. Motor e build ficam na barra inferior e no tooltip (detalhe num clique), sem duplicar.
    const partes = [a.modo ?? 'ambiente: não informado', a.dados].filter(Boolean) as string[];
    return <span data-selo-ambiente role="note" aria-label={`Ambiente: ${partes.join(', ')}. Motor e build na barra inferior.`} title={`${partes.join(' · ')} · ${a.motor} · build ${BUILD || 'sem data'}`}
        className="k-nodrag shrink min-w-0 mx-1 px-2 h-6 inline-flex items-center gap-1.5 rounded-full border border-koema-warn/50 text-k-xs text-koema-warn whitespace-nowrap overflow-hidden">
        <b className="font-semibold uppercase tracking-wide">{a.modo ?? '?'}</b><span className="hidden md:inline truncate">· {a.dados}</span></span>;
}
