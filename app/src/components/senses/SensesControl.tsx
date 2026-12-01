import { useCallback, useEffect, useState } from 'react';
import { Mic, MicOff, Eye, EyeOff, Volume2, Loader2, AlertTriangle } from 'lucide-react';
import type { SensesState } from '../../hooks/useKoemaSocket';
import { Badge } from '../ui';

function authHeaders(): Record<string, string> {
    const t = window.localStorage.getItem('koema_gateway_token');
    return t ? { 'x-koema-token': t } : {};
}

/** Liga/desliga o mic. Desligar passa de qualquer lugar; ligar é loopback-only
 *  no gateway — não se liga microfone de casa pelo tailnet. */
async function setMic(on: boolean) {
    const r = await fetch('/api/senses/mic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ on }),
    });
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
}

/** Lista de mics vem SÓ sob demanda: na telemetria de 3s seriam 24 devices
 *  × 20 vezes por minuto de peso morto. */
async function listarMics() {
    const r = await fetch('/api/senses', { headers: authHeaders() });
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`);
    return ((d.brain ?? d).audicao?.dispositivos || []) as
        { index: number; nome: string; default: boolean }[];
}

async function trocarMic(device: number) {
    const r = await fetch('/api/senses/mic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ device }),
    });
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
}

/** Olhos: sessão contínua (ligar/desligar/ler texto). */
async function camera(acao: 'on' | 'off' | 'ler', extra: Record<string, unknown> = {}) {
    const r = await fetch('/api/senses/camera', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ acao, ...extra }),
    });
    const d = await r.json();
    const p = d.brain ?? d;
    if (!r.ok || p.error) throw new Error(p.error || `HTTP ${r.status}`);
    return p;
}

async function tirarFoto() {
    const r = await fetch('/api/senses/webcam', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({}),
    });
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
}

/** Barrinha de nível: mostra que o mic CAPTA sem revelar o que foi dito. */
const Nivel = ({ valor, falando }: { valor: number; falando?: boolean }) => (
    <div className="flex items-end gap-[2px] h-4" title={`nível ${valor}/100`}>
        {[0, 1, 2, 3, 4].map((i) => {
            const aceso = valor > i * 18;
            return (
                <span key={i}
                    className={`w-[3px] rounded-sm transition-all ${aceso ? (falando ? 'bg-koema-ok' : 'bg-koema-accent') : 'bg-koema-line/20'}`}
                    style={{ height: `${5 + i * 2.5}px` }} />
            );
        })}
    </div>
);

/** Controle compacto pra TopBar: um clique liga/desliga o mic. */
export const MicToggle = ({ senses }: { senses?: SensesState }) => {
    const a = senses?.audicao;
    const [busy, setBusy] = useState(false);
    const [erro, setErro] = useState('');

    const alternar = useCallback(async () => {
        setBusy(true);
        setErro('');
        try { await setMic(Boolean(a?.mudo)); }   // mudo → ligar
        catch (e) { setErro(String(e)); }
        finally { setBusy(false); }
    }, [a?.mudo]);

    if (!a?.disponivel) {
        return (
            <span title={a?.erro || 'ouvido não inicializado neste boot'}
                className="flex items-center gap-1.5 px-2 py-1 rounded-full border border-koema-line/10 text-koema-muted text-xs">
                <MicOff size={13} /> sem mic
            </span>
        );
    }

    const ligado = !a.mudo && a.stream_aberto;
    return (
        <button onClick={alternar} disabled={busy}
            title={erro || a.erro_preferencia || (ligado
                ? `Microfone ligado — nível ${a.nivel ?? 0}. Clique para desligar.`
                : `Microfone mudo${a.preferencia_persistida ? ' — estado salvo entre reinícios' : ''}. Clique para ligar (só do PC local).`)}
            className={`flex items-center gap-2 px-2.5 py-1 rounded-full border transition-colors ${ligado
                ? 'bg-koema-ok/10 border-koema-ok/30 text-koema-ok'
                : 'bg-koema-line/5 border-koema-line/15 text-koema-muted hover:text-koema-text'}`}>
            {busy ? <Loader2 size={13} className="animate-spin" />
                : ligado ? <Mic size={13} /> : <MicOff size={13} />}
            {ligado && <Nivel valor={a.nivel ?? 0} falando={a.falando} />}
            <span className="text-[11px] font-medium">{ligado ? (a.falando ? 'ouvindo' : 'aberto') : 'mudo'}</span>
        </button>
    );
};

/** Card completo pro Overview: estado + controle de cada sentido. */
export const SensesCard = ({ senses }: { senses?: SensesState }) => {
    const a = senses?.audicao;
    const cam = senses?.webcam;
    const [busy, setBusy] = useState('');
    const [msg, setMsg] = useState('');
    const [mics, setMics] = useState<{ index: number; nome: string; default: boolean }[]>([]);
    // Preview: <img> com cache-buster. Atualizo a cada 1s enquanto ligada —
    // MJPEG seria mais elegante mas exigiria stream no gateway; 1 fps de preview
    // basta pra ele conferir o que ela vê.
    const [previewTick, setPreviewTick] = useState(0);
    const sessao = senses?.webcam?.sessao;
    const olhosLigados = Boolean(sessao?.ligada);
    useEffect(() => {
        if (!olhosLigados) return;
        const id = window.setInterval(() => setPreviewTick(Date.now()), 1000);
        return () => window.clearInterval(id);
    }, [olhosLigados]);

    const acao = async (qual: string, fn: () => Promise<unknown>) => {
        setBusy(qual);
        setMsg('');
        try {
            const d = await fn() as { note?: string; output?: string };
            setMsg(d?.note || d?.output || 'feito');
        } catch (e) { setMsg(String(e)); }
        finally { setBusy(''); }
    };

    const micLigado = Boolean(a?.disponivel && !a?.mudo && a?.stream_aberto);
    const desdeChamada = a?.ultimo_chamado_ts
        ? `${Math.max(0, Math.round(Date.now() / 1000 - a.ultimo_chamado_ts))}s atrás`
        : 'nunca';

    return (
        <div className="glass-panel p-5">
            <div className="flex items-center gap-2 mb-4">
                <Eye size={16} className="text-koema-accent" />
                <h3 className="text-koema-text">Sentidos</h3>
                <span className="k-label ml-auto">
                    {a?.audio_persistido === false ? 'áudio não é gravado em disco' : ''}
                </span>
            </div>

            {/* OUVIR */}
            <div className="flex items-center gap-3 py-3 border-b border-koema-line/10">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${micLigado ? 'bg-koema-ok/10 text-koema-ok' : 'bg-koema-line/5 text-koema-muted'}`}>
                    {micLigado ? <Mic size={17} /> : <MicOff size={17} />}
                </div>
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm text-koema-text">Microfone</span>
                        {a?.disponivel
                            ? <Badge tone={micLigado ? (a?.falando ? 'ok' : 'accent') : 'muted'} dot>
                                {micLigado ? (a?.falando ? 'ouvindo agora' : 'ligado') : 'desligado'}
                            </Badge>
                            : <Badge tone="warn">indisponível</Badge>}
                        {micLigado && <Nivel valor={a?.nivel ?? 0} falando={a?.falando} />}
                    </div>
                    <p className="k-label mt-0.5">
                        {a?.disponivel
                            ? `${a?.trechos_chamados ?? 0} chamadas de ${a?.trechos_ouvidos ?? 0} trechos · último chamado ${desdeChamada} · gatilho: ${(a?.gatilhos || []).slice(0, 3).join('/')}`
                            : (a?.erro || 'ouvido não inicializado neste boot')}
                    </p>
                    {/* QUAL mic está aberto importa: o default desta máquina é o
                        headset do DualSense, que fica no controle e não capta a
                        sala. Sem isso, "nível 9" não diz nada. */}
                    {a?.disponivel && (
                        <div className="flex items-center gap-2 mt-1">
                            <span className="k-label shrink-0">mic:</span>
                            {mics.length === 0 ? (
                                <button onClick={async () => { try { setMics(await listarMics()); } catch (e) { setMsg(String(e)); } }}
                                    className="k-label underline hover:text-koema-text truncate">
                                    {a?.dispositivo || 'default'} — trocar
                                </button>
                            ) : (
                                <select value={a?.dispositivo_index ?? -1}
                                    onChange={(e) => acao('mic', () => trocarMic(Number(e.target.value)))}
                                    className="bg-koema-line/5 rounded px-2 py-0.5 text-[11px] font-mono text-koema-text outline-none max-w-[240px]">
                                    <option value={-1}>default do Windows</option>
                                    {mics.map((m) => (
                                        <option key={m.index} value={m.index}>{m.nome}{m.default ? ' (default)' : ''}</option>
                                    ))}
                                </select>
                            )}
                        </div>
                    )}
                </div>
                {a?.disponivel && (
                    <button onClick={() => acao('mic', () => setMic(Boolean(a?.mudo)))} disabled={busy === 'mic'}
                        className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${micLigado
                            ? 'border-koema-line/15 text-koema-muted hover:text-koema-danger'
                            : 'bg-koema-ok/10 border-koema-ok/30 text-koema-ok'}`}>
                        {busy === 'mic' ? <Loader2 size={12} className="animate-spin" /> : micLigado ? 'desligar' : 'ligar'}
                    </button>
                )}
            </div>

            {/* VER TELA */}
            <div className="flex items-center gap-3 py-3 border-b border-koema-line/10">
                <div className="w-9 h-9 rounded-xl bg-koema-accent/10 text-koema-accent flex items-center justify-center shrink-0">
                    <Eye size={17} />
                </div>
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                        <span className="text-sm text-koema-text">Tela</span>
                        <Badge tone={senses?.tela?.disponivel ? 'ok' : 'muted'} dot>
                            {senses?.tela?.disponivel ? 'ativa' : 'inativa'}
                        </Badge>
                    </div>
                    <p className="k-label mt-0.5">
                        screenshot + OCR por+eng · sentidos: {(senses?.tela?.ativos || []).join(', ') || '—'}
                    </p>
                </div>
            </div>

            {/* OLHOS (sessão contínua) + foto pontual */}
            <div className="py-3">
                <div className="flex items-center gap-3">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${olhosLigados ? 'bg-koema-ok/10 text-koema-ok' : 'bg-koema-line/5 text-koema-muted'}`}>
                        {olhosLigados ? <Eye size={17} /> : <EyeOff size={17} />}
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm text-koema-text">Olhos (webcam)</span>
                            <Badge tone={olhosLigados ? (sessao?.movimento_agora ? 'ok' : 'accent') : 'muted'} dot>
                                {olhosLigados
                                    ? (sessao?.movimento_agora ? 'vendo movimento' : 'ligada')
                                    : 'desligada'}
                            </Badge>
                            {olhosLigados && !sessao?.imagem_com_conteudo && (
                                <Badge tone="warn">quadro escuro</Badge>
                            )}
                        </div>
                        <p className="k-label mt-0.5">
                            {olhosLigados
                                ? `câmera ${sessao?.camera} · ${sessao?.fps} fps · ${sessao?.frames} frames · movimento ${sessao?.movimento}% · ${sessao?.ha_quanto_ligada_s}s ligada · frame só em memória`
                                : (sessao?.erro
                                    || (cam?.ultima_foto
                                        ? `desligada · última foto ${cam.ultima_foto}`
                                        : 'desligada — nada de captura em background'))}
                        </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <button onClick={() => acao('olhos', () => camera(olhosLigados ? 'off' : 'on'))}
                            disabled={busy === 'olhos'}
                            className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${olhosLigados
                                ? 'border-koema-line/15 text-koema-muted hover:text-koema-danger'
                                : 'bg-koema-ok/10 border-koema-ok/30 text-koema-ok'}`}>
                            {busy === 'olhos' ? <Loader2 size={12} className="animate-spin" /> : olhosLigados ? 'desligar' : 'ligar'}
                        </button>
                        {olhosLigados && (
                            <button onClick={() => acao('ler', async () => {
                                const r = await camera('ler');
                                return { note: r.texto ? `leu: ${String(r.texto).slice(0, 120)}` : r.note };
                            })} disabled={busy === 'ler'} title="OCR do que a câmera vê agora"
                                className="px-3 py-1.5 rounded-lg text-xs border border-koema-line/15 text-koema-muted hover:text-koema-text">
                                {busy === 'ler' ? <Loader2 size={12} className="animate-spin" /> : 'ler'}
                            </button>
                        )}
                        <button onClick={() => acao('cam', tirarFoto)} disabled={busy === 'cam'}
                            title="Foto pontual salva em data/vision"
                            className="px-3 py-1.5 rounded-lg text-xs border border-koema-line/15 text-koema-muted hover:text-koema-text">
                            {busy === 'cam' ? <Loader2 size={12} className="animate-spin" /> : 'foto'}
                        </button>
                    </div>
                </div>

                {/* Preview: é o que torna "ter olhos" verificável — você vê o
                    MESMO frame que ela vê. Cache-buster no src força frame novo. */}
                {olhosLigados && (
                    <div className="mt-3 rounded-xl overflow-hidden border border-koema-line/10 bg-black/40 relative">
                        <img src={`/api/senses/frame?t=${previewTick}`} alt="o que a Koema está vendo"
                            className="w-full max-h-64 object-contain"
                            onError={() => { /* frame ainda não pronto */ }} />
                        <span className="absolute top-2 left-2 k-label bg-black/50 px-2 py-0.5 rounded">
                            ao vivo · {sessao?.fps} fps
                        </span>
                    </div>
                )}
                {olhosLigados && sessao?.texto_visto && (
                    <p className="k-label mt-2">
                        texto visto ({sessao.texto_visto_ha_s}s atrás): {sessao.texto_visto}
                    </p>
                )}
            </div>

            {/* FALAR */}
            <div className="flex items-center gap-2 pt-3 border-t border-koema-line/10">
                <Volume2 size={14} className={senses?.voz?.disponivel ? 'text-koema-ok' : 'text-koema-muted'} />
                <span className="k-label">
                    voz {senses?.voz?.disponivel ? `pronta (${senses.voz.voz})` : 'indisponível'}
                </span>
                {msg && (
                    <span className="k-label ml-auto flex items-center gap-1 truncate max-w-[55%]">
                        {msg.startsWith('Error') && <AlertTriangle size={11} className="text-koema-warn" />}
                        {msg}
                    </span>
                )}
            </div>
        </div>
    );
};
