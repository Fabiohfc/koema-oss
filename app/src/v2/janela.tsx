/* eslint-disable react-refresh/only-export-components */
// Janela do app (Electron): só o processo principal novo responde a estes canais. No navegador, e na janela antiga com
// moldura do sistema, a resposta não vem: os botões de janela não aparecem e a faixa do topo é só uma barra.
import { useEffect, useState } from 'react';
import { Minus, Square, Copy, X } from 'lucide-react';

type ApiJanela = { send: (canal: string, dado?: unknown) => void; invoke: (canal: string, dado?: unknown) => Promise<unknown> | undefined; receive: (canal: string, f: (...a: unknown[]) => void) => void };
export const api = (window as unknown as { api?: ApiJanela }).api;
export const estadoJanela = api?.invoke?.('janela:maximizada');
/** Esta janela (ou aba) é só das Configurações: aberta por "Abrir em janela separada". Não tem conversa nem lateral. */
export const SO_CONFIG = new URLSearchParams(window.location.search).get('janela') === 'config';

// O processo principal avisa quando a janela das Configurações abre e fecha: com ela aberta, a engrenagem traz essa janela.
let fora = false;
api?.receive('janela:config', (aberta) => { fora = !!aberta; });
export const configFora = () => fora;

/** Abre as Configurações numa segunda janela (uma só; se já existe, vem para a frente). No navegador, numa aba. */
export function abreConfigSeparada(secao: string) {
    if (estadoJanela) api?.send('janela', `config:${secao}`);
    else window.open(`/?janela=config#/config/${secao}`, 'koema-config');
}

export function BotoesJanela() {
    const [max, setMax] = useState(false);
    useEffect(() => { estadoJanela?.then((m) => setMax(!!m)); api?.receive('janela:maximizada', (m) => setMax(!!m)); }, []);
    const b = 'w-11 self-stretch flex items-center justify-center text-koema-muted hover:text-koema-text hover:bg-koema-line/10';
    return <div className="flex self-stretch ml-1">
        <button className={b} onClick={() => api?.send('janela', 'minimizar')} aria-label="Minimizar" title="Minimizar"><Minus size={15} /></button>
        <button className={b} onClick={() => api?.send('janela', 'maximizar')} aria-label={max ? 'Restaurar' : 'Maximizar'} title={max ? 'Restaurar' : 'Maximizar'}>{max ? <Copy size={12} className="-scale-x-100" /> : <Square size={12} />}</button>
        <button className={`${b} hover:!bg-koema-danger hover:!text-white`} onClick={() => api?.send('janela', 'fechar')} aria-label={SO_CONFIG ? 'Fechar as configurações' : 'Fechar para a bandeja'} title={SO_CONFIG ? 'Fechar' : 'Fechar (a Koema segue na bandeja)'}><X size={16} /></button>
    </div>;
}
