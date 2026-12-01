/* eslint-disable react-refresh/only-export-components */
// Sentidos (microfone, câmera, leitura de tela): o estado mora no serviço local, nasce desligado e some quando ele reinicia.
// Aqui ficam a leitura (a cada 5 s), ligar (só com a confirmação do servidor), desligar (na hora) e o indicador da faixa do topo.
// A tela NUNCA liga um sentido sozinha: `liga` só é chamado por clique, e o servidor ainda pede a confirmação pelo texto exato.
import { useEffect } from 'react';
import { Mic, Video, MonitorUp } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useRota, manda, doisTempos, erroLegivel } from './api';
import { avisa, confirma } from './kit';

export type IdSentido = 'microfone' | 'camera' | 'tela';
export interface Sentido { nome: string; ligado: boolean; desde: number | null; indicador: string | null; efeito: string;
    observado: { em_uso: boolean; por: string[]; desde?: number | null; ultima_captura?: { em: number | null; ferramenta: string } | null } | null }
export interface SentidosD { sentidos: Record<IdSentido, Sentido>; escrita: boolean }
export const ICONE_SENTIDO: Record<IdSentido, LucideIcon> = { microfone: Mic, camera: Video, tela: MonitorUp };
export const ORDEM_SENTIDOS: IdSentido[] = ['microfone', 'camera', 'tela'];

const MUDOU = 'koema-sentidos';
/** Leitura viva dos sentidos. Quem liga ou desliga avisa as outras leituras da janela (indicador e Configurações mostram o mesmo). */
export function useSentidos() {
    const r = useRota<SentidosD>('o3/sentidos', 5000);
    useEffect(() => { window.addEventListener(MUDOU, r.denovo); return () => window.removeEventListener(MUDOU, r.denovo); });
    return r;
}
export async function desligaSentido(id: IdSentido, nome: string) {
    try { await manda('o3/sentidos/desligar', { sentido: id }); avisa(`${nome}: desligado.`); }
    catch (e) { avisa(`${nome}: ${erroLegivel(e)}`, true); }
    window.dispatchEvent(new Event(MUDOU));
}
export async function ligaSentido(id: IdSentido, nome: string) {
    try {
        const r = await doisTempos<{ indicador: string }>('o3/sentidos/ligar', { sentido: id }, (resumo) => confirma({ titulo: `Ligar ${nome}?`, linhas: [resumo], rotulo: `Ligar ${nome.toLowerCase()}` }));
        if (r) avisa(`${nome}: ${r.indicador}.`);
    } catch (e) { avisa(`Não deu para ligar ${nome}: ${erroLegivel(e)}`, true); }
    window.dispatchEvent(new Event(MUDOU));
}

/** Faixa do topo: um botão por sentido em uso. Ligado pelo app = um clique desliga, sem diálogo. Em uso por outro programa = leva às
 *  Configurações (o app não tem como cortar o que não ligou). Nada em uso = nada na faixa. */
export function IndicadorSentidos() {
    const d = useSentidos().dado;
    if (!d) return null;
    return <>{ORDEM_SENTIDOS.filter((id) => d.sentidos[id]?.indicador).map((id) => {
        const s = d.sentidos[id], Icone = ICONE_SENTIDO[id], classe = `k-nodrag shrink-0 inline-flex items-center gap-1.5 h-7 px-2 mr-1 rounded-k-sm text-k-xs font-medium border ${s.ligado ? 'text-koema-danger border-koema-danger/35 bg-koema-danger/10 hover:bg-koema-danger/20' : 'text-koema-warn border-koema-warn/35 bg-koema-warn/10'}`;
        const texto = <><Icone size={14} aria-hidden /><span className="hidden lg:inline whitespace-nowrap">{s.nome}: {s.ligado ? s.indicador : 'em uso fora do app'}</span></>;
        return s.ligado
            ? <button key={id} data-sentido={id} className={classe} onClick={() => desligaSentido(id, s.nome)} aria-label={`${s.nome}: ${s.indicador}. Desligar agora`} title={`${s.nome}: ${s.indicador}. Clique para desligar agora.`}>{texto}</button>
            : <a key={id} data-sentido={id} href="#/config/sentidos" className={classe} aria-label={`${s.nome}: ${s.indicador}. Ver em Configurações`} title={`${s.nome}: ${s.indicador}. Não foi ligado por este app; veja em Configurações.`}>{texto}</a>;
    })}</>;
}
