// Voz (D552 item 14, V1): tela dedicada de voz — estado do motor, botão "Ouvir" (texto→fala) e configuração.
// O ditado (áudio→texto) já vive no compositor da Conversa.tsx (linhas 304-340); esta tela complementa com
// a leitura em voz alta das respostas e o painel de estado. Backend: servidor/voz/ (voz.mjs + rotas.mjs).
// Tudo local: áudio nunca sai desta máquina. Motor simulado em teste; motor real exige RAM ≥ 15 GB livres.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Volume2, RefreshCw, Loader2, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { Secao, Vazio, Esqueleto, Ponto, Chip } from './kit';
import { useRota, comToken, pega } from './api';

interface VozEstado {
    local: boolean;
    nuvem: string;
    microfone: { ligado: boolean };
    transcrever: { disponivel: boolean; motivo: string | null };
    falar: { disponivel: boolean; motivo: string | null };
    fila: { esperando: number; teto: number };
    limites: { audio_bytes: number; audio_segundos: number; texto_caracteres: number; formatos: string[] };
    avisos: string[];
}

// onda30e (item 3 da auditoria onda29d): o servidor SEMPRE devolve JSON (`{mime, audio_base64, bytes, ...}` — nunca bytes crus de áudio;
// todo /api/k/* responde `content-type: application/json`, servidor/onda2/comum.mjs:112). Tocar a resposta exige decodificar o base64
// antes de criar o Blob; ler o corpo direto com `r.blob()` (como era aqui) cria um Blob de TEXTO JSON, e o navegador recusa com
// "Failed to load because no supported source was found." — em inglês, sem dizer por quê. Erro do navegador nunca aparece cru: vira
// uma frase fixa em português.
const ERRO_CURTO = (e: unknown) => {
    const m = e instanceof Error ? e.message : String(e);
    if (/^(NotSupportedError|NotAllowedError|AbortError)/.test(m) || /failed to load|no supported source|media (error|element)/i.test(m)) return 'O navegador não conseguiu tocar o áudio (formato ou permissão de reprodução).';
    return m.length > 200 ? m.slice(0, 200) + '…' : m;
};
/** `{mime, audio_base64}` do servidor (servidor/voz/voz.mjs `falar()`) vira um Blob tocável — nunca o corpo da resposta direto. */
const blobDoAudio = (d: { mime?: unknown; audio_base64?: unknown }): Blob => {
    if (typeof d.audio_base64 !== 'string' || !d.audio_base64) throw new Error('o serviço de voz não devolveu áudio');
    const bin = atob(d.audio_base64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: typeof d.mime === 'string' ? d.mime : 'audio/ogg' });
};

/** Leitura em voz alta de UM texto por vez: pede `/voz/falar`, decodifica a resposta e toca; erro sempre em português.
 *  Usado pela tela de teste abaixo e por `BotaoOuvir` (ainda sem lugar na Conversa — ver o comentário dele). */
function useFalar(e: VozEstado | null | undefined) {
    const [falando, setFalando] = useState(false);
    const [erro, setErro] = useState('');
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const podeFalar = e?.falar.disponivel === true;

    const pararFala = useCallback(() => {
        if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; }
        setFalando(false);
    }, []);

    const ouvirTexto = useCallback(async (texto: string) => {
        if (!podeFalar || !texto.trim()) return;
        setErro('');
        setFalando(true);
        try {
            const r = await comToken('/api/k/voz/falar', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ texto: texto.slice(0, e?.limites.texto_caracteres ?? 2000), onde: 'local' }),
            });
            const d = await r.json().catch(() => null);
            if (!r.ok || !d) throw new Error(typeof (d as { erro?: unknown })?.erro === 'string' ? (d as { erro: string }).erro : `o serviço de voz respondeu erro ${r.status}`);
            const url = URL.createObjectURL(blobDoAudio(d));
            if (!audioRef.current) {
                audioRef.current = new Audio();
                audioRef.current.onended = () => setFalando(false);
                audioRef.current.onerror = () => { setFalando(false); setErro('O navegador não conseguiu tocar o áudio.'); };
            }
            const antiga = audioRef.current.src.startsWith('blob:') ? audioRef.current.src : '';
            audioRef.current.src = url;
            await audioRef.current.play();
            if (antiga) URL.revokeObjectURL(antiga);
        } catch (x) {
            setErro(ERRO_CURTO(x));
            setFalando(false);
        }
    }, [podeFalar, e?.limites.texto_caracteres]);

    // Limpa a última URL do blob ao desmontar
    useEffect(() => () => { if (audioRef.current?.src.startsWith('blob:')) URL.revokeObjectURL(audioRef.current.src); }, []);
    return { falando, erro, ouvirTexto, pararFala, podeFalar };
}

/** Botão "Ouvir" pronto para qualquer texto de resposta — a PRÓPRIA tela de Voz descreve esse botão "sob qualquer resposta da Koema"
 *  (achado da auditoria onda29d: a promessa existia, o botão não). Ligar na Conversa (src/v2/Conversa.tsx, de outro agente — fora do
 *  escopo desta onda): importar `{ BotaoOuvir }` daqui e renderizar `<BotaoOuvir texto={mensagem.texto} />` junto dos controles de cada
 *  resposta da Koema (perto de `src/v2/Conversa.tsx:735`, onde a tela já decide o que mostrar quando não há motor/fonte respondendo —
 *  mesma vizinhança de onde o texto de cada turno é desenhado). Sem `estado` fixo: cada instância lê `/voz/estado` sozinha (30 s); para
 *  muitas respostas na tela, quem ligar pode passar `estado` já lido uma vez por fora, para não multiplicar o polling. */
export function BotaoOuvir({ texto, estado, className = '' }: { texto: string; estado?: VozEstado | null; className?: string }) {
    const auto = useRota<VozEstado>(estado === undefined ? 'voz/estado' : null, 30000);
    const e = estado === undefined ? auto.dado : estado;
    const f = useFalar(e);
    if (estado === undefined && auto.carregando) return null;
    return <span className={`inline-flex items-center gap-1.5 ${className}`}>
        <button type="button" className="k-btn k-btn-sm k-btn-ghost flex items-center gap-1.5 disabled:opacity-50" disabled={!f.podeFalar || f.falando}
            title={f.podeFalar ? 'Ouvir esta resposta em voz alta' : (e?.falar.motivo ?? 'Leitura em voz alta indisponível no momento')} onClick={() => void f.ouvirTexto(texto)}>
            {f.falando ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Volume2 size={13} aria-hidden />}
            <span>{f.falando ? 'Falando…' : 'Ouvir'}</span>
        </button>
        {f.falando && <button type="button" className="k-btn k-btn-sm k-btn-ghost" onClick={f.pararFala}>Parar</button>}
        {f.erro && <span role="alert" className="text-k-xs text-koema-danger">{f.erro}</span>}
    </span>;
}

export default function Voz() {
    const voz = useRota<VozEstado>('voz/estado', 30000);
    const [textoFala, setTextoFala] = useState('');

    const e = voz.dado;
    const carregando = voz.carregando;
    const { falando, erro: erroFala, ouvirTexto, pararFala, podeFalar: podeFalarBase } = useFalar(e);
    const podeFalar = podeFalarBase && !carregando;
    const podeTranscrever = e?.transcrever.disponivel === true && !carregando;
    const micLigado = e?.microfone.ligado === true;

    if (carregando) {
        return (
            <div className="p-4 pb-32 max-w-3xl mx-auto">
                <div className="flex items-center gap-3 mb-6">
                    <Volume2 size={28} className="text-koema-accent" />
                    <h1 className="text-xl font-semibold text-koema-text">Recursos de voz</h1>
                </div>
                <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Esqueleto key={i} linhas={1} />)}</div>
            </div>
        );
    }

    return (
        <div className="p-4 pb-32 max-w-3xl mx-auto space-y-6">
            <div className="flex items-center gap-3 mb-6">
                <Volume2 size={28} className="text-koema-accent" />
                <div>
                    <h1 className="text-xl font-semibold text-koema-text">Recursos de voz</h1>
                    <p className="text-k-sm text-koema-muted">Ditado no compositor · leitura em voz alta · tudo local</p>
                </div>
                <button onClick={() => voz.denovo()} aria-label="Atualizar estado" className="ml-auto text-koema-muted hover:text-koema-text transition-colors p-2">
                    <RefreshCw size={18} />
                </button>
            </div>

            {/* Estado do motor */}
            <Secao titulo="Disponibilidade dos recursos" direita={<Ponto tom={podeFalar && podeTranscrever ? 'verde' : podeFalar || podeTranscrever ? 'ambar' : 'vermelho'} />}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div className="flex items-start gap-2">
                        {podeTranscrever ? <CheckCircle2 size={16} className="text-koema-accent shrink-0 mt-0.5" /> : <XCircle size={16} className="text-koema-danger shrink-0 mt-0.5" />}
                        <div>
                            <p className="font-medium text-koema-text">Transcrever (fala → texto)</p>
                            <p className="text-k-xs text-koema-muted">{podeTranscrever ? 'Disponível' : 'Indisponível no momento'}</p>
                        </div>
                    </div>
                    <div className="flex items-start gap-2">
                        {podeFalar ? <CheckCircle2 size={16} className="text-koema-accent shrink-0 mt-0.5" /> : <XCircle size={16} className="text-koema-danger shrink-0 mt-0.5" />}
                        <div>
                            <p className="font-medium text-koema-text">Falar (texto → voz)</p>
                            <p className="text-k-xs text-koema-muted">{podeFalar ? 'Disponível' : 'Indisponível no momento'}</p>
                        </div>
                    </div>
                    <div className="flex items-start gap-2">
                        <Mic size={16} className={`shrink-0 mt-0.5 ${micLigado ? 'text-koema-accent' : 'text-koema-faint'}`} />
                        <div>
                            <p className="font-medium text-koema-text">Consentimento do microfone</p>
                            <p className="text-k-xs text-koema-muted">{micLigado ? 'Consentimento registrado; não inicia escuta.' : 'Não registrado; veja Permissões de captura abaixo.'}</p>
                        </div>
                    </div>
                    <div className="flex items-start gap-2">
                        <Volume2 size={16} className="shrink-0 mt-0.5 text-koema-muted" />
                        <div>
                            <p className="font-medium text-koema-text">Fila</p>
                            <p className="text-k-xs text-koema-muted">{e?.fila.esperando ?? 0} de {e?.fila.teto ?? 3} · áudio até {e?.limites.audio_segundos ?? 60} s</p>
                        </div>
                    </div>
                </div>
                {e?.avisos.length ? (
                    <div className="mt-3 space-y-1">
                        {e.avisos.map((a, i) => <p key={i} className="flex items-start gap-2 text-k-xs text-koema-warn"><AlertTriangle size={12} className="shrink-0 mt-0.5" />{a}</p>)}
                    </div>
                ) : null}
                <p className="mt-3 text-k-xs text-koema-faint">{e?.nuvem ? e.nuvem.replace(/^não existe:\s*/, '') : 'Áudio nunca sai desta máquina'}</p>
            </Secao>

            {/* Teste de fala (texto → voz) */}
            <Secao titulo="Testar leitura em voz alta">
                <label className="block text-sm text-koema-muted mb-2">
                    Texto para ouvir
                    <textarea value={textoFala} onChange={(ev) => setTextoFala(ev.target.value)} rows={3} maxLength={e?.limites.texto_caracteres ?? 2000}
                        className="glass-input mt-1 w-full resize-y" placeholder="Cole ou digite um trecho para ouvir na voz da Koema…" />
                </label>
                <div className="flex items-center gap-3">
                    <button disabled={!podeFalar || falando || !textoFala.trim()} onClick={() => void ouvirTexto(textoFala)}
                        className="k-btn k-btn-sm flex items-center gap-1.5 disabled:opacity-50">
                        {falando ? <Loader2 size={14} className="animate-spin" /> : <Volume2 size={14} />}
                        {falando ? 'Falando…' : 'Ouvir'}
                    </button>
                    {falando && <button onClick={pararFala} className="k-btn k-btn-sm k-btn-ghost">Parar</button>}
                    {!podeFalar && <span className="text-k-xs text-koema-faint">Leitura em voz alta indisponível no momento.</span>}
                </div>
                {erroFala && <p className="mt-2 text-k-xs text-koema-danger">{erroFala}</p>}
            </Secao>

            <details className="k-detalhe"><summary>Detalhes técnicos da voz</summary>
                <p className="k-meta">Transcrição: faster-whisper turbo · Leitura: Kokoro pf_dora</p>
                <p className="k-meta break-words">{e?.transcrever.motivo}</p><p className="k-meta break-words">{e?.falar.motivo}</p>
                {voz.erro && <p className="k-meta">{String(voz.erro)}</p>}
            </details>
            {/* Guia rápido */}
            <Secao titulo="Como usar">
                <ul className="space-y-2 text-sm text-koema-text">
                    <li className="flex gap-2"><Chip tom="neutro">Ditar</Chip> <span>Botão de microfone no campo de mensagem da Conversa · o texto aparece editável, nada é enviado sozinho.</span></li>
                    <li className="flex gap-2"><Chip tom="neutro">Ouvir</Chip> <span>Teste aqui, acima: lê em voz alta um texto colado ou digitado. Ainda não há um botão "Ouvir" sob as respostas da Koema na Conversa.</span></li>
                    <li className="flex gap-2"><Chip tom="neutro">Microfone</Chip> <span>O ditado começa pelo botão na Conversa. A permissão abaixo só registra consentimento; um clique na faixa do topo revoga esse consentimento.</span></li>
                </ul>
            </Secao>

            {!podeFalar && !podeTranscrever && (
                <Vazio titulo="Motor de voz não disponível" sub="Consulte os detalhes técnicos ou tente atualizar o estado." />
            )}
        </div>
    );
}
// "Ouvir" sob cada resposta da Conversa: uma consulta do estado da voz para a tela inteira (não uma por resposta),
// refeita no máximo a cada 30 s; o botão só aparece quando a leitura em voz alta está disponível neste computador.
let vozDaTela: { em: number; p: Promise<VozEstado> } | null = null;
export function OuvirResposta({ texto, className = '' }: { texto: string; className?: string }) {
    const [e, setE] = useState<VozEstado | null>(null);
    useEffect(() => {
        let fim = false;
        if (!vozDaTela || Date.now() - vozDaTela.em > 30000) vozDaTela = { em: Date.now(), p: pega<VozEstado>('voz/estado') };
        vozDaTela.p.then((x) => { if (!fim) setE(x); }).catch(() => { vozDaTela = null; });
        return () => { fim = true; };
    }, []);
    return e?.falar.disponivel ? <BotaoOuvir texto={texto} estado={e} className={className} /> : null;
}
