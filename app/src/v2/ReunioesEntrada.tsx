// Onda 30r (D619): como uma reunião ENTRA no app — "Adicionar reunião" (arquivo) e "Gravar agora" (microfone). As duas
// terminam no mesmo lugar: POST /api/k/reunioes/importar (áudio em base64), que grava e manda transcrever no motor de
// voz local. Áudio nunca sai do computador: tudo aqui é local (POST para a própria ponte) ou fica só no navegador.
import { useEffect, useRef, useState } from 'react';
import { Upload, Mic, Square, Pause, Play } from 'lucide-react';
import { pega, manda } from './api';

export interface MotorVoz { disponivel: boolean; motivo: string | null; microfoneLigado: boolean; carregando: boolean }

/** Antes de a pessoa escolher o arquivo ou apertar gravar: o motor de voz (local, mesmo da ditada) está disponível aqui? */
export function useMotorVoz(sinal = 0): MotorVoz {
    const [m, setM] = useState<MotorVoz>({ disponivel: false, motivo: null, microfoneLigado: false, carregando: true });
    useEffect(() => {
        let fim = false;
        pega<{ transcrever: { disponivel: boolean; motivo: string | null }; microfone: { ligado: boolean } }>('voz/estado')
            .then((d) => { if (!fim) setM({ disponivel: d.transcrever.disponivel, motivo: d.transcrever.motivo, microfoneLigado: d.microfone.ligado, carregando: false }); })
            .catch(() => { if (!fim) setM({ disponivel: false, motivo: 'não consegui consultar o motor de voz local', microfoneLigado: false, carregando: false }); });
        return () => { fim = true; };
    }, [sinal]);
    return m;
}

// 25 MiB = o mesmo teto do servidor (servidor/reunioes.mjs, MAX_BYTES_AUDIO); conferir aqui evita subir o arquivo para só então
// levar um 413. Lista de tipos: a mesma assinatura de bytes que o servidor confere (o nome/mime do navegador é só a dica inicial).
export const MAX_BYTES = 25 * 1024 * 1024;
const MIMES_ACEITOS = ['audio/webm', 'video/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'video/mp4', 'video/quicktime'];

function paraBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const leitor = new FileReader();
        leitor.onerror = () => reject(leitor.error || new Error('não consegui ler o arquivo'));
        leitor.onload = () => resolve(String(leitor.result).split(',')[1] || '');
        leitor.readAsDataURL(blob);
    });
}
async function enviar(arquivo: { nome: string; mime: string; blob: Blob }, origem: 'arquivo' | 'gravacao', titulo: string | null): Promise<string> {
    const base64 = await paraBase64(arquivo.blob);
    const r = await manda<{ pasta: string }>('reunioes/importar', { nome: arquivo.nome, mime: arquivo.mime || 'application/octet-stream', base64, origem, titulo });
    return r.pasta;
}

type Envio = { fase: 'ocioso' | 'enviando' } | { fase: 'erro'; mensagem: string };

/** Botão principal da tela: escolher um arquivo (ou arrastar e soltar). */
export function ReunioesAdicionar({ voz, onCriada }: { voz: MotorVoz; onCriada: (pasta: string) => void }) {
    const [estado, setEstado] = useState<Envio>({ fase: 'ocioso' });
    const [arrastando, setArrastando] = useState(false);
    const input = useRef<HTMLInputElement>(null);

    async function processar(arquivo: File) {
        const mime = arquivo.type.split(';')[0].toLowerCase();
        if (!MIMES_ACEITOS.includes(mime)) { setEstado({ fase: 'erro', mensagem: `Tipo de arquivo não aceito${arquivo.type ? ` (${arquivo.type})` : ''}. Aceitos: áudio ou vídeo comuns — webm, ogg, wav, mp3, m4a, mp4, mov.` }); return; }
        if (arquivo.size > MAX_BYTES) { setEstado({ fase: 'erro', mensagem: `Arquivo de ${Math.round(arquivo.size / 1048576)} MiB: acima do teto de ${Math.round(MAX_BYTES / 1048576)} MiB desta versão. Corte o áudio e tente de novo.` }); return; }
        setEstado({ fase: 'enviando' });
        try { const pasta = await enviar({ nome: arquivo.name, mime: arquivo.type, blob: arquivo }, 'arquivo', null); setEstado({ fase: 'ocioso' }); onCriada(pasta); }
        catch (e) { setEstado({ fase: 'erro', mensagem: e instanceof Error ? e.message : 'não consegui importar o arquivo' }); }
    }

    if (voz.carregando) return null;
    if (!voz.disponivel) return <div className="reuniao-entrada-aviso" role="status">
        <p><strong>Adicionar reunião</strong> ainda não funciona neste computador: {voz.motivo || 'o motor de voz local não está disponível'}.</p>
    </div>;

    return <div className={arrastando ? 'reuniao-entrada arrastando' : 'reuniao-entrada'}
        onDragOver={(e) => { e.preventDefault(); setArrastando(true); }} onDragLeave={() => setArrastando(false)}
        onDrop={(e) => { e.preventDefault(); setArrastando(false); const f = e.dataTransfer.files[0]; if (f) void processar(f); }}>
        <button type="button" className="k-btn reuniao-entrada-botao" disabled={estado.fase === 'enviando'} onClick={() => input.current?.click()}>
            <Upload size={18} aria-hidden="true" />{estado.fase === 'enviando' ? 'Enviando arquivo…' : 'Adicionar reunião'}
        </button>
        <input ref={input} type="file" accept="audio/*,video/*" className="sr-only" aria-label="Escolher arquivo de áudio ou vídeo da reunião"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void processar(f); }} />
        <p className="reuniao-meta">Áudio ou vídeo do computador, até {Math.round(MAX_BYTES / 1048576)} MiB — ou arraste o arquivo aqui.</p>
        {estado.fase === 'erro' && <p role="alert" className="reuniao-entrada-erro">{estado.mensagem}</p>}
    </div>;
}

// D676 (19/11): "Adicionar reunião" sem motor de voz local — a pessoa já tem a transcrição pronta (texto, ou legenda
// .srt/.vtt exportada de outra ferramenta) e só quer guardá-la aqui. Nunca chama o motor de voz (ver servidor/
// reunioes.mjs#receberTexto): funciona em qualquer computador, com ou sem telegram-voz — por isso não recebe `voz`.
export const MAX_BYTES_TEXTO = 2 * 1024 * 1024;
const EXT_TEXTO = ['.txt', '.srt', '.vtt'];
async function enviarTexto(arquivo: { nome: string; blob: Blob }, titulo: string | null): Promise<string> {
    const base64 = await paraBase64(arquivo.blob);
    const r = await manda<{ pasta: string }>('reunioes/importar-texto', { nome: arquivo.nome, base64, titulo });
    return r.pasta;
}
export function ReunioesImportarTexto({ onCriada }: { onCriada: (pasta: string) => void }) {
    const [estado, setEstado] = useState<Envio>({ fase: 'ocioso' });
    const input = useRef<HTMLInputElement>(null);
    async function processar(arquivo: File) {
        const nome = arquivo.name.toLowerCase();
        if (!EXT_TEXTO.some((e) => nome.endsWith(e))) { setEstado({ fase: 'erro', mensagem: `Tipo de arquivo não aceito${arquivo.name ? ` (${arquivo.name})` : ''}. Aceitos: .txt, .srt, .vtt.` }); return; }
        if (arquivo.size > MAX_BYTES_TEXTO) { setEstado({ fase: 'erro', mensagem: `Arquivo de ${Math.round(arquivo.size / 1024)} KiB: acima do teto de ${Math.round(MAX_BYTES_TEXTO / 1048576)} MiB desta versão.` }); return; }
        setEstado({ fase: 'enviando' });
        try { const pasta = await enviarTexto({ nome: arquivo.name, blob: arquivo }, null); setEstado({ fase: 'ocioso' }); onCriada(pasta); }
        catch (e) { setEstado({ fase: 'erro', mensagem: e instanceof Error ? e.message : 'não consegui importar a transcrição' }); }
    }
    return <div className="reuniao-entrada">
        <button type="button" className="k-btn reuniao-entrada-botao" disabled={estado.fase === 'enviando'} onClick={() => input.current?.click()}>
            <Upload size={18} aria-hidden="true" />{estado.fase === 'enviando' ? 'Enviando transcrição…' : 'Importar transcrição (texto)'}
        </button>
        <input ref={input} type="file" accept=".txt,.srt,.vtt,text/plain" className="sr-only" aria-label="Escolher arquivo de transcrição: texto, .srt ou .vtt"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void processar(f); }} />
        <p className="reuniao-meta">Texto, legenda .srt ou .vtt já pronta — sem transcrever; funciona em qualquer computador.</p>
        {estado.fase === 'erro' && <p role="alert" className="reuniao-entrada-erro">{estado.mensagem}</p>}
    </div>;
}

const TETO_TRECHO_MS = 15_000;
const TETO_BYTES_TRECHO = 256 * 1024;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** "Gravar agora": pede o microfone pelo consentimento que a tela Sentidos já guarda; ao parar, vira reunião como o
 *  arquivo importado. shortcut: só o microfone (getUserMedia) — não captura o som que o computador está tocando (a voz
 *  de quem está do outro lado numa chamada). Para isso precisaria capturar a saída de áudio do sistema (ex.: um
 *  dispositivo de loopback do PipeWire/PulseAudio) e MISTURAR com o microfone antes de gravar — não existe hoje. */
export function ReunioesGravar({ voz, onCriada }: { voz: MotorVoz; onCriada: (pasta: string) => void }) {
    const [fase, setFase] = useState<'ocioso' | 'abrindo' | 'gravando' | 'pausado' | 'parando' | 'previa' | 'enviando' | 'erro'>('ocioso');
    const [curto, setCurto] = useState(false);
    const [previa, setPrevia] = useState<{ blob: Blob; url: string } | null>(null);
    const geracao = useRef(0), ocupado = useRef(false), pararEm = useRef<number | undefined>(undefined);
    const urlPrevia = useRef<string | null>(null), inicioMonotono = useRef(0);
    function limparPrevia() {
        if (urlPrevia.current !== null) URL.revokeObjectURL(urlPrevia.current);
        urlPrevia.current = null;
    }
    const [segundos, setSegundos] = useState(0);
    const [nivel, setNivel] = useState(0);
    const [erro, setErro] = useState('');
    const streamRef = useRef<MediaStream | null>(null);
    const gravadorRef = useRef<MediaRecorder | null>(null);
    const pedacosRef = useRef<Blob[]>([]);
    const audioRef = useRef<{ ctx: AudioContext; raf: number } | null>(null);
    const tickRef = useRef<number | undefined>(undefined);
    const inicioRef = useRef(0); const pausadoRef = useRef(0); const pausaDesdeRef = useRef(0);

    function pararMedicao() {
        window.clearInterval(tickRef.current);
        const stream = streamRef.current; streamRef.current = null;
        stream?.getTracks().forEach((t) => t.stop());
        const medidor = audioRef.current; audioRef.current = null;
        if (medidor) {
            cancelAnimationFrame(medidor.raf);
            try { void medidor.ctx.close().catch(() => {}); } catch { /* só o medidor; o microfone já foi solto */ }
        }
        setNivel(0);
    }
    function soltar() {
        limparPrevia();
        geracao.current += 1;
        window.clearTimeout(pararEm.current);
        const g = gravadorRef.current; gravadorRef.current = null;
        if (g && g.state !== 'inactive') g.stop();
        pararMedicao();
        ocupado.current = false;
    }
    useEffect(() => () => soltar(), []); // abandonar nunca envia a gravação
    useEffect(() => {
        if (!voz.carregando && (!voz.microfoneLigado || !voz.disponivel)) { soltar(); setPrevia(null); setFase('ocioso'); }
    }, [voz.carregando, voz.microfoneLigado, voz.disponivel]);

    async function iniciar(trecho: boolean) {
        if (ocupado.current) return;
        ocupado.current = true;
        const id = ++geracao.current;
        setCurto(trecho); setFase('abrindo'); setErro('');
        let stream: MediaStream;
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: !trecho, noiseSuppression: !trecho } }); }
        catch { if (id === geracao.current) { ocupado.current = false; setErro('Não consegui acessar o microfone. Confira a permissão ou tente outro microfone.'); setFase('erro'); } return; }
        if (id !== geracao.current) { stream.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = stream;
        try {
            const ctx = new AudioContext(), fonte = ctx.createMediaStreamSource(stream), analyser = ctx.createAnalyser();
            analyser.fftSize = 256; fonte.connect(analyser);
            const dados = new Uint8Array(analyser.frequencyBinCount);
            const laco = () => { analyser.getByteTimeDomainData(dados); let soma = 0; for (const v of dados) soma += Math.abs(v - 128); setNivel(Math.min(1, soma / dados.length / 40)); if (audioRef.current) audioRef.current.raf = requestAnimationFrame(laco); };
            audioRef.current = { ctx, raf: requestAnimationFrame(laco) };
        } catch { /* medidor de nível é cosmético; sem ele a gravação segue normal */ }
        try {
            const tipo = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
            const gravador = new MediaRecorder(stream, { ...(tipo ? { mimeType: tipo } : {}), audioBitsPerSecond: 32000 });
            pedacosRef.current = [];
            gravador.ondataavailable = (e) => { if (id === geracao.current && e.data.size) pedacosRef.current.push(e.data); };
            inicioMonotono.current = performance.now();
            gravador.start(1000); gravadorRef.current = gravador;
        } catch { soltar(); setErro('Não consegui iniciar o gravador.'); setFase('erro'); return; }
        if (trecho) pararEm.current = window.setTimeout(() => void parar(true), TETO_TRECHO_MS - 500);
        inicioRef.current = Date.now(); pausadoRef.current = 0; setSegundos(0); setFase('gravando');
        tickRef.current = window.setInterval(() => setSegundos(Math.max(0, Math.floor((Date.now() - inicioRef.current - pausadoRef.current) / 1000))), 500);
    }
    function pausar() { gravadorRef.current?.pause(); window.clearInterval(tickRef.current); pausaDesdeRef.current = Date.now(); setFase('pausado'); }
    function retomar() {
        gravadorRef.current?.resume(); pausadoRef.current += Date.now() - pausaDesdeRef.current;
        tickRef.current = window.setInterval(() => setSegundos(Math.max(0, Math.floor((Date.now() - inicioRef.current - pausadoRef.current) / 1000))), 500);
        setFase('gravando');
    }
    async function enviarGravacao(blob: Blob, trecho: boolean, id: number) {
        setFase('enviando');
        try {
            const titulo = (trecho ? 'Trecho de ' : 'Gravação de ') + new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
            const pasta = await enviar({ nome: 'gravacao.webm', mime: blob.type, blob }, 'gravacao', titulo);
            if (id !== geracao.current) return;
            limparPrevia(); setPrevia(null); setFase('ocioso'); onCriada(pasta);
        } catch (e) {
            if (id !== geracao.current) return;
            setErro(e instanceof Error ? e.message : 'não consegui enviar a gravação');
            setFase(trecho ? 'previa' : 'erro');
        } finally { if (id === geracao.current) ocupado.current = false; }
    }
    async function parar(trecho: boolean) {
        const gravador = gravadorRef.current; if (!gravador || gravador.state === 'inactive') return;
        const id = geracao.current;
        window.clearTimeout(pararEm.current);
        setFase('parando');
        const transcorrido = performance.now() - inicioMonotono.current;
        const parado = new Promise<void>((resolve) => { gravador.onstop = () => resolve(); });
        gravador.stop(); await parado;
        if (id !== geracao.current) return;
        pararMedicao(); gravadorRef.current = null;
        const blob = new Blob(pedacosRef.current, { type: gravador.mimeType || 'audio/webm' });
        pedacosRef.current = [];
        if (!blob.size) { ocupado.current = false; setErro('A gravação ficou vazia.'); setFase('erro'); return; }
        if (trecho) {
            ocupado.current = false;
            if (transcorrido > TETO_TRECHO_MS || blob.size > TETO_BYTES_TRECHO) {
                setErro('O áudio passou do limite do trecho. Grave um trecho menor.');
                setFase('erro');
                return;
            }
            limparPrevia();
            const url = URL.createObjectURL(blob);
            urlPrevia.current = url;
            setPrevia({ blob, url });
            setFase('previa');
        } else await enviarGravacao(blob, false, id);
    }
    function descartar() { soltar(); pedacosRef.current = []; setPrevia(null); setFase('ocioso'); setErro(''); }

    if (voz.carregando) return null;
    if (!voz.microfoneLigado) return <div className="reuniao-entrada-aviso" role="status">
        <p><strong>Gravar</strong> precisa do microfone: <a href="#/config/sentidos">ligue o sentido "Microfone" em Configurações</a> e volte aqui.</p>
    </div>;
    if (!voz.disponivel) return <div className="reuniao-entrada-aviso" role="status">
        <p><strong>Gravar</strong> ainda não funciona neste computador: {voz.motivo || 'o motor de voz local não está disponível'} (a gravação precisa transcrever ao final).</p>
    </div>;

    if (previa && (fase === 'previa' || fase === 'enviando')) return <div data-reuniao-previa className="reuniao-entrada-gravar">
        <p className="reuniao-meta">Prévia local. Transcreva para criar a reunião.</p>
        <audio controls preload="metadata" aria-label="Prévia do trecho gravado" src={previa.url} />
        <div className="reuniao-entrada-gravar-botoes">
            <button type="button" className="k-btn" disabled={fase === 'enviando'} onClick={() => {
                if (ocupado.current) return; ocupado.current = true; setErro(''); void enviarGravacao(previa.blob, true, geracao.current);
            }}>Transcrever trecho</button>
            <button type="button" className="reuniao-entrada-descartar" disabled={fase === 'enviando'} onClick={descartar}>Descartar</button>
        </div>
        {erro && <p role="alert" className="reuniao-entrada-erro">{erro}</p>}
    </div>;

    if (fase === 'ocioso' || fase === 'erro') return <div className="reuniao-entrada-gravar">
        <button type="button" className="k-btn" onClick={() => void iniciar(false)}><Mic size={18} aria-hidden="true" />Gravar</button>
        <button type="button" className="k-btn" onClick={() => void iniciar(true)}><Mic size={18} aria-hidden="true" />Gravar trecho (até 15 s)</button>
        <p className="reuniao-meta">Grava só o microfone (não captura o som de uma chamada em andamento).</p>
        {erro && <p role="alert" className="reuniao-entrada-erro">{erro}</p>}
    </div>;

    return <div className="reuniao-entrada-gravar reuniao-entrada-gravando" role="status">
        <div className="reuniao-nivel" aria-hidden="true"><span style={{ transform: `scaleX(${0.08 + nivel * 0.92})` }} /></div>
        <span className="reuniao-cronometro">{fase === 'abrindo' ? 'Abrindo o microfone…' : fase === 'parando' ? 'Fechando a gravação…' : (fase === 'pausado' ? 'Pausado · ' : 'Gravando · ') + mmss(segundos)}</span>
        <div className="reuniao-entrada-gravar-botoes">
            {!curto && fase === 'gravando' ? <button type="button" className="reuniao-icone" aria-label="Pausar" onClick={pausar}><Pause size={18} aria-hidden="true" /></button>
                : fase === 'pausado' ? <button type="button" className="reuniao-icone" aria-label="Retomar" onClick={retomar}><Play size={18} aria-hidden="true" /></button> : null}
            <button type="button" className="k-btn" disabled={fase !== 'gravando' && fase !== 'pausado'} onClick={() => void parar(curto)}><Square size={16} aria-hidden="true" />{fase === 'enviando' ? 'Enviando…' : 'Parar'}</button>
            {fase !== 'enviando' && <button type="button" className="reuniao-entrada-descartar" onClick={descartar}>Descartar</button>}
        </div>
    </div>;
}
