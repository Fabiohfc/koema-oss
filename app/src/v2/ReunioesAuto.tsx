// Onda 33r (itens 2/3) · modo automático: "a pessoa está no computador e já entra gravando" — com consentimento e
// controle (nasce desligado; três modos; nunca grava certos programas/horários; "não gravar esta"; aviso pronto
// para colar no chat). A gravação de verdade é toda do lado do servidor (pw-record, Linux); aqui só mostra o estado
// e manda configuração — nenhum áudio passa pelo navegador neste caminho.
import { useEffect, useState } from 'react';
import { Mic, X } from 'lucide-react';
import { manda } from './api';

export type ModoAuto = 'desligado' | 'perguntar' | 'sempre';
export interface ConfigAuto { modo: ModoAuto; programas_proibidos: string[]; horarios_proibidos: { inicio: string; fim: string }[]; apagar_audio_depois: boolean }
export interface AutoEstado { estado: 'ocioso' | 'confirmando' | 'perguntando' | 'gravando'; gravando: boolean; pasta: string | null; desde: number | null; origem?: 'agenda' | 'detector' | null; titulo?: string | null; app_detectado: string | null; config: ConfigAuto }

// Mesma lista de servidor/reunioes_auto/apps_chamada.mjs (ids iguais; só o nome para mostrar na tela).
const PROGRAMAS = [['teams', 'Microsoft Teams'], ['meet', 'Google Meet'], ['zoom', 'Zoom'], ['webex', 'Webex'], ['whatsapp', 'WhatsApp'], ['slack', 'Slack']] as const;
const AVISO_PADRAO = 'Aviso: esta reunião está sendo gravada e transcrita localmente neste computador, só para gerar notas. Avise se alguém não concordar.';

/** Manda ao servidor os nomes das janelas abertas agora (sinal (b) do detector) — usa o IPC que o Electron já expõe
 *  (`get-screens`, electron/preload.ts); nada novo lá. Fora do app (navegador comum), `window.api` não existe e o
 *  sinal simplesmente não acende — sem isso quebrar nada. */
function useEnviarJanelas(ligado: boolean) {
    useEffect(() => {
        if (!ligado) return;
        const api = (window as unknown as { api?: { invoke: (c: string) => Promise<{ name: string }[]> } }).api;
        if (!api?.invoke) return;
        let fim = false;
        const manda1 = () => { api.invoke('get-screens').then((fontes) => { if (!fim) void manda('reunioes/auto/janelas', { nomes: fontes.map((f) => f.name) }); }).catch(() => {}); };
        manda1();
        const t = window.setInterval(manda1, 7000);
        return () => { fim = true; window.clearInterval(t); };
    }, [ligado]);
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Faixa flutuante enquanto confirma/grava — sem roubar o foco (não é diálogo modal). */
export function ReunioesAutoAviso({ e, onAbrirReuniao }: { e: AutoEstado; onAbrirReuniao: (pasta: string) => void }) {
    const [seg, setSeg] = useState(0);
    useEffect(() => {
        if (!e.gravando || !e.desde) { setSeg(0); return; }
        const t = window.setInterval(() => setSeg(Math.max(0, Math.floor((Date.now() - e.desde!) / 1000))), 500);
        return () => window.clearInterval(t);
    }, [e.gravando, e.desde]);
    if (e.estado === 'ocioso') return null;
    async function naoGravarEsta() { await manda('reunioes/auto/nao-gravar-esta', {}); }
    async function pararAgora() { await manda('reunioes/auto/parar', {}); if (e.pasta) onAbrirReuniao(e.pasta); }
    if (e.estado === 'perguntando') return <div className="reuniao-auto-faixa" role="alert">
        <Mic size={16} aria-hidden="true" /><span>Parece que começou uma chamada — gravar esta reunião?</span>
        <button type="button" className="k-btn" onClick={() => void manda('reunioes/auto/confirmar', {})}>Gravar</button>
        <button type="button" className="reuniao-entrada-descartar" onClick={() => void manda('reunioes/auto/recusar', {})}>Não desta vez</button>
    </div>;
    if (e.estado === 'confirmando') return <div className="reuniao-auto-faixa" role="status">
        <Mic size={16} aria-hidden="true" /><span>Conferindo se é uma chamada…</span>
        <button type="button" className="reuniao-entrada-descartar" onClick={() => void naoGravarEsta()}>Não gravar esta</button>
    </div>;
    return <div className="reuniao-auto-faixa reuniao-auto-gravando" role="status">
        <Mic size={16} aria-hidden="true" /><span><strong>{e.titulo ? `Gravando: ${e.titulo}` : 'Gravando esta reunião'}</strong> · {mmss(seg)}</span>
        <button type="button" className="k-btn" onClick={() => void pararAgora()}>Parar</button>
        <button type="button" className="reuniao-entrada-descartar" onClick={() => void naoGravarEsta()}>Não gravar esta</button>
    </div>;
}

/** Painel de configuração (fica atrás de um clique: "Gravação automática"). */
export function ReunioesAutoConfig({ config, microfoneLigado, onMudou }: { config: ConfigAuto; microfoneLigado: boolean; onMudou: () => void }) {
    const [aberto, setAberto] = useState(false);
    const [copiado, setCopiado] = useState(false);
    const [novoIni, setNovoIni] = useState('12:00'); const [novoFim, setNovoFim] = useState('13:00');
    const [erro, setErro] = useState('');
    async function salvar(parcial: Partial<ConfigAuto>) {
        try { await manda('reunioes/auto/configurar', { ...config, ...parcial }); setErro(''); onMudou(); }
        catch (e) { setErro(e instanceof Error ? e.message : 'não consegui salvar'); }
    }
    function alternaPrograma(id: string) {
        const lista = config.programas_proibidos.includes(id) ? config.programas_proibidos.filter((p) => p !== id) : [...config.programas_proibidos, id];
        void salvar({ programas_proibidos: lista });
    }
    function copiarAviso() {
        navigator.clipboard?.writeText(AVISO_PADRAO).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 4000); }).catch(() => {});
    }
    return <section className="reuniao-auto-config">
        <button type="button" className="reuniao-resumo-alterna" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>Gravação automática</button>
        {aberto && <div className="reuniao-auto-config-corpo">
            <p className="reuniao-meta">Quando você entrar numa chamada (microfone em uso por outro programa, ou um programa de chamada conhecido aberto), eu começo a gravar o seu microfone e o som do computador — nada sai deste computador.</p>
            {!microfoneLigado && <p className="reuniao-meta" role="alert">Precisa do mesmo consentimento do microfone que "Gravar" usa — <a href="#/config/sentidos">ligue o sentido "Microfone" em Configurações</a> antes de ativar.</p>}
            <fieldset disabled={!microfoneLigado} className="reuniao-auto-modos">
                <legend className="sr-only">Modo automático</legend>
                {([['desligado', 'Desligado'], ['perguntar', 'Perguntar a cada chamada'], ['sempre', 'Gravar sempre']] as const).map(([v, rotulo]) => (
                    <label key={v}><input type="radio" name="modo-auto" value={v} checked={config.modo === v} onChange={() => void salvar({ modo: v })} /> {rotulo}</label>
                ))}
            </fieldset>
            <div className="reuniao-auto-bloco">
                <p className="reuniao-meta">Nunca gravar quando o programa for:</p>
                <div className="reuniao-auto-programas">{PROGRAMAS.map(([id, nome]) => (
                    <label key={id}><input type="checkbox" checked={config.programas_proibidos.includes(id)} onChange={() => alternaPrograma(id)} /> {nome}</label>
                ))}</div>
            </div>
            <div className="reuniao-auto-bloco">
                <p className="reuniao-meta">Nunca gravar neste horário:</p>
                <ul className="reuniao-auto-horarios">{config.horarios_proibidos.map((h, i) => (
                    <li key={i}>{h.inicio}–{h.fim} <button type="button" className="reuniao-icone" aria-label={`Remover horário ${h.inicio} a ${h.fim}`} onClick={() => void salvar({ horarios_proibidos: config.horarios_proibidos.filter((_, j) => j !== i) })}><X size={14} aria-hidden="true" /></button></li>
                ))}</ul>
                <div className="reuniao-auto-novo-horario">
                    <label>De <input type="time" value={novoIni} onChange={(e) => setNovoIni(e.target.value)} /></label>
                    <label>até <input type="time" value={novoFim} onChange={(e) => setNovoFim(e.target.value)} /></label>
                    <button type="button" className="k-btn" onClick={() => void salvar({ horarios_proibidos: [...config.horarios_proibidos, { inicio: novoIni, fim: novoFim }] })}>Adicionar</button>
                </div>
            </div>
            <label className="reuniao-auto-retencao"><input type="checkbox" checked={config.apagar_audio_depois} onChange={(e) => void salvar({ apagar_audio_depois: e.target.checked })} /> Apagar o áudio bruto depois de transcrito (a transcrição e o resumo continuam)</label>
            <p className="reuniao-meta">Vozes reconhecidas: nome que você der fica guardado só neste computador; pode apagar quando quiser (tela da reunião, "Quem está falando").</p>
            <button type="button" className="k-btn" onClick={copiarAviso}>{copiado ? 'Aviso copiado!' : 'Copiar aviso para o chat da reunião'}</button>
            {erro && <p role="alert" className="reuniao-entrada-erro">{erro}</p>}
        </div>}
    </section>;
}

export { useEnviarJanelas };
