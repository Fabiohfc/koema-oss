// AvatarVivo — animação lo-fi orgânica via WebGL mínimo (sem dependência nova).
// DIREÇÃO: só o personagem se move. Ritmo lento 4-8 s, camadas defasadas
// (respiração → cabeça → cabelo), micro-gestos aleatórios 5-12 s.
// ZERO overlays, partículas, textos desenhados, fundo ou cenário.
// Estados = mudança no jeito de se mexer. Transição suave ~400 ms.
// Loop rAF compartilhado; pausa fora da tela e com aba oculta.
// prefers-reduced-motion = <img> estático com CSS respirar.
import { useEffect, useRef, useMemo, useState } from 'react';
import type { EstadoVivo } from './modelo';
import './avatar-vivo.css';

import avKoema from '../../assets/personagens/av_koema_512.png';
import avPredador from '../../assets/personagens/av_predador_512.png';
import avMemoria from '../../assets/personagens/av_memoria_512.png';
import avReunioes from '../../assets/personagens/av_reunioes_512.png';
import avCriar from '../../assets/personagens/av_criar_512.png';
import avAutomacoes from '../../assets/personagens/av_automacoes_512.png';
import avAgentes from '../../assets/personagens/av_agentes_512.png';
import avRevisor from '../../assets/personagens/av_revisor_512.png';
import avPesquisa from '../../assets/personagens/av_pesquisa_512.png';
import avFinancas from '../../assets/personagens/av_financas_512.png';
import avCanais from '../../assets/personagens/av_canais_512.png';
import avTerminal from '../../assets/personagens/av_terminal_512.png';

type BotId = 'koema' | 'predador' | 'memoria' | 'reunioes' | 'criar' | 'automacoes' | 'agentes' | 'revisor' | 'pesquisa' | 'financas' | 'canais' | 'terminal';

const BOTS: BotId[] = ['koema', 'predador', 'memoria', 'reunioes', 'criar', 'automacoes', 'agentes', 'revisor', 'pesquisa', 'financas', 'canais', 'terminal'];

const ASSETS: Record<BotId, string> = {
    koema: avKoema, predador: avPredador, memoria: avMemoria, reunioes: avReunioes,
    criar: avCriar, automacoes: avAutomacoes, agentes: avAgentes, revisor: avRevisor,
    pesquisa: avPesquisa, financas: avFinancas, canais: avCanais, terminal: avTerminal,
};

const ID_MAP: Record<string, BotId> = {
    Predador: 'predador', Memoria: 'memoria', 'Memória': 'memoria',
    Reunioes: 'reunioes', 'Reuniões': 'reunioes', Criar: 'criar',
    'Automações': 'automacoes', Automacoes: 'automacoes', Agentes: 'agentes',
    Revisor: 'revisor', Pesquisa: 'pesquisa', 'Finanças': 'financas',
    Financas: 'financas', Canais: 'canais', Terminal: 'terminal', Koema: 'koema',
};

function botDe(id: string): BotId {
    if (ID_MAP[id]) return ID_MAP[id];
    if ((BOTS as string[]).includes(id)) return id as BotId;
    let h = 2166136261;
    for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return BOTS[h % BOTS.length];
}

function seedDe(bot: BotId): number {
    let h = 2166136261;
    for (const c of bot) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return (h >>> 0) / 0xffffffff;
}

// ─── Shaders ─────────────────────────────────────────────────────────────────
const VERT = `#version 300 es
precision mediump float;
layout(location=0) in vec2 a_pos;
layout(location=1) in vec2 a_uv;

uniform float u_time;
uniform float u_breathFreq;
uniform float u_breathAmp;
uniform float u_headTilt;
uniform float u_headDelay;
uniform float u_windAmp;
uniform float u_windPhase;
uniform float u_microPhase;
uniform float u_squash;
uniform vec2 u_pivot;

out vec2 v_uv;

void main() {
    vec2 p = a_pos;
    vec2 uv = a_uv;

    // Proteção rosto: elipse (0.5, 0.55) rx=0.18 ry=0.22
    vec2 fd = (uv - vec2(0.5, 0.55)) / vec2(0.18, 0.22);
    float faceMask = smoothstep(1.0, 0.5, length(fd));

    vec2 d = uv - u_pivot;
    float distPivot = length(d);

    // Respiração: ombros/peito sobem/descem 1-2%
    float shoulderW = smoothstep(u_pivot.y - 0.05, u_pivot.y + 0.3, uv.y);
    float breathCycle = sin(u_time * u_breathFreq);
    float breathY = shoulderW * breathCycle * u_breathAmp;
    float breathScale = 1.0 + shoulderW * breathCycle * u_breathAmp * 0.6;
    p.y += breathY * (1.0 - faceMask);
    p *= breathScale;

    // Cabeça: rotação suave com atraso (follow-through primário)
    float headW = smoothstep(u_pivot.y + 0.02, u_pivot.y - 0.3, uv.y) * (1.0 - faceMask);
    float headAngle = u_headTilt * sin(u_time * u_breathFreq * 0.8 + u_headDelay) * headW;
    vec2 rd = p - u_pivot;
    float ca = cos(headAngle);
    float sa = sin(headAngle);
    p = u_pivot + vec2(rd.x * ca - rd.y * sa, rd.x * sa + rd.y * ca);

    // Cabelo/capuz: follow-through secundário, mais nas pontas
    float windEdge = smoothstep(0.08, 0.5, abs(d.x)) + smoothstep(u_pivot.y, 0.0, uv.y);
    float windW = distPivot * windEdge * (1.0 - faceMask);
    p.x += sin(uv.y * 10.0 + u_time * 1.8 + u_windPhase) * u_windAmp * windW;
    p.y += cos(uv.x * 8.0 + u_time * 1.5 + u_windPhase) * u_windAmp * 0.4 * windW;

    // Micro-gesto esporádico (orelha/mecha, intervalo 5-12 s via fase)
    float microSignal = smoothstep(0.92, 1.0, sin(u_time * 0.7 + u_microPhase));
    float microW = smoothstep(0.3, 0.5, abs(d.x)) * smoothstep(u_pivot.y, u_pivot.y - 0.2, uv.y) * (1.0 - faceMask);
    p.x += microSignal * microW * 0.008 * sin(u_time * 4.0 + u_windPhase);

    // Squash olhos (sorriso de olhos, não piscada)
    vec2 ed = (uv - vec2(0.5, 0.48)) / vec2(0.14, 0.08);
    float eyeMask = smoothstep(1.0, 0.5, length(ed));
    p.y -= (p.y - 0.48) * eyeMask * u_squash;

    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
    v_uv = uv;
}`;

const FRAG = `#version 300 es
precision mediump float;
uniform sampler2D u_tex;
in vec2 v_uv;
out vec4 outColor;
void main() {
    outColor = texture(u_tex, v_uv);
}`;

// ─── Loop compartilhado ──────────────────────────────────────────────────────
type TickFn = (t: number) => void;
const subscribers = new Set<TickFn>();
// Teto de avatares animados ao mesmo tempo (o Chrome derruba contextos WebGL acima de ~16); o resto fica em imagem parada.
const MAX_VIVOS = 14;
// No Electron publicado o WebGL cria contexto mas o compositor não apresenta o quadro ("ProduceSkia … non-existent mailbox") e nenhum
// webglcontextlost chega: não há como detectar pelo JS. Lá o avatar é a imagem com movimento lo-fi em CSS.
// shortcut: decide pelo user agent; trocar por sonda de apresentação se o Electron voltar a apresentar WebGL.
export const SEM_WEBGL = typeof navigator !== 'undefined' && /Electron\//.test(navigator.userAgent);
let rafId = 0;
let running = false;

function startLoop() {
    if (running) return;
    running = true;
    const tick = (now: number) => {
        if (!running) return;
        const t = now / 1000;
        for (const fn of subscribers) fn(t);
        rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
}

function stopLoop() {
    running = false;
    cancelAnimationFrame(rafId);
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) stopLoop(); else if (subscribers.size > 0) startLoop();
    });
}

// ─── Parâmetros por estado ───────────────────────────────────────────────────
interface StateParams {
    breathFreq: number;
    breathAmp: number;
    headTilt: number;
    headDelay: number;
    windAmp: number;
}

// P2-16: estados com expressão distinguível. Ritmo, inclinação e escala claramente diferentes.
// pensando: inclina e desacelera; trabalhando: vai-e-vem rápido; esperando: sobe e se aproxima (breathAmp maior);
// concluido: suspiro feliz (squash via micro-gesto + breathAmp suave); erro: encolhe (windAmp baixo + headTilt baixo);
// dormindo/encerrado: pende (headDelay longo + breathFreq muito baixa).
const STATE_PARAMS: Record<string, StateParams> = {
    parado:       { breathFreq: 1.2, breathAmp: 0.008, headTilt: 0.03, headDelay: 0.4, windAmp: 0.005 },
    pensando:     { breathFreq: 0.7, breathAmp: 0.005, headTilt: 0.09, headDelay: 1.2, windAmp: 0.003 }, // inclina + desacelera
    trabalhando:  { breathFreq: 2.2, breathAmp: 0.012, headTilt: 0.05, headDelay: 0.2, windAmp: 0.009 }, // vai-e-vem rápido
    esperando:    { breathFreq: 1.5, breathAmp: 0.018, headTilt: 0.04, headDelay: 0.5, windAmp: 0.006 }, // sobe e se aproxima
    concluido:    { breathFreq: 1.0, breathAmp: 0.016, headTilt: 0.02, headDelay: 0.6, windAmp: 0.004 }, // suspiro feliz
    erro:         { breathFreq: 0.6, breathAmp: 0.003, headTilt: 0.01, headDelay: 1.4, windAmp: 0.002 }, // encolhe
    encerrado:    { breathFreq: 0.5, breathAmp: 0.003, headTilt: 0.06, headDelay: 1.8, windAmp: 0.002 }, // pende
    sem_registro: { breathFreq: 0.5, breathAmp: 0.003, headTilt: 0.06, headDelay: 1.8, windAmp: 0.002 }, // pende
    dormindo:     { breathFreq: 0.4, breathAmp: 0.004, headTilt: 0.07, headDelay: 2.0, windAmp: 0.001 }, // pende lento
};

// ─── Renderer ────────────────────────────────────────────────────────────────
class VivoRenderer {
    private gl: WebGL2RenderingContext;
    private program: WebGLProgram;
    private vao: WebGLVertexArrayObject;
    private tex: WebGLTexture;
    private uLocs: Record<string, WebGLUniformLocation>;
    private ready = false;
    private seed: number;
    private cur: StateParams & { squash: number };
    private tgt: StateParams;

    private aoFicarPronto: () => void;
    constructor(canvas: HTMLCanvasElement, src: string, seed: number, aoFicarPronto: () => void = () => {}) {
        this.aoFicarPronto = aoFicarPronto;
        const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false });
        if (!gl) throw new Error('no webgl2');
        this.gl = gl;
        this.seed = seed;

        const vs = this.compile(gl.VERTEX_SHADER, VERT);
        const fs = this.compile(gl.FRAGMENT_SHADER, FRAG);
        const prog = gl.createProgram()!;
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
        this.program = prog;

        this.uLocs = {} as Record<string, WebGLUniformLocation>;
        for (const n of ['u_time', 'u_breathFreq', 'u_breathAmp', 'u_headTilt', 'u_headDelay', 'u_windAmp', 'u_windPhase', 'u_microPhase', 'u_squash', 'u_pivot', 'u_tex']) {
            this.uLocs[n] = gl.getUniformLocation(prog, n)!;
        }

        const N = 24;
        const verts: number[] = [];
        const uvs: number[] = [];
        const idx: number[] = [];
        for (let y = 0; y <= N; y++) for (let x = 0; x <= N; x++) {
            verts.push(x / N, y / N);
            uvs.push(x / N, 1.0 - y / N);
        }
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
            const i = y * (N + 1) + x;
            idx.push(i, i + 1, i + N + 1, i + 1, i + N + 2, i + N + 1);
        }

        const vao = gl.createVertexArray()!;
        gl.bindVertexArray(vao);
        const vb = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, vb);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const ub = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, ub);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
        const ib = gl.createBuffer()!;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
        this.vao = vao;

        const tex = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        this.tex = tex;

        const img = new Image();
        img.onload = () => {
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
            this.ready = true;
        };
        img.src = src;

        const base = STATE_PARAMS.parado;
        this.cur = { ...base, squash: 0 };
        this.tgt = { ...base };
    }

    private compile(type: number, src: string): WebGLShader {
        const s = this.gl.createShader(type)!;
        this.gl.shaderSource(s, src);
        this.gl.compileShader(s);
        if (!this.gl.getShaderParameter(s, this.gl.COMPILE_STATUS)) throw new Error(this.gl.getShaderInfoLog(s) || 'compile');
        return s;
    }

    setState(estado: string) { this.tgt = STATE_PARAMS[estado] ?? STATE_PARAMS.parado; }
    setSquash(v: number) { this.cur.squash = v; }

    render(time: number) {
        if (!this.ready) return;
        const gl = this.gl;
        const k = 0.08;
        this.cur.breathFreq += (this.tgt.breathFreq - this.cur.breathFreq) * k;
        this.cur.breathAmp += (this.tgt.breathAmp - this.cur.breathAmp) * k;
        this.cur.headTilt += (this.tgt.headTilt - this.cur.headTilt) * k;
        this.cur.headDelay += (this.tgt.headDelay - this.cur.headDelay) * k;
        this.cur.windAmp += (this.tgt.windAmp - this.cur.windAmp) * k;

        gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(this.program);
        gl.uniform1f(this.uLocs.u_time, time);
        gl.uniform1f(this.uLocs.u_breathFreq, this.cur.breathFreq);
        gl.uniform1f(this.uLocs.u_breathAmp, this.cur.breathAmp);
        gl.uniform1f(this.uLocs.u_headTilt, this.cur.headTilt);
        gl.uniform1f(this.uLocs.u_headDelay, this.cur.headDelay);
        gl.uniform1f(this.uLocs.u_windAmp, this.cur.windAmp);
        gl.uniform1f(this.uLocs.u_windPhase, this.seed * 6.2832);
        gl.uniform1f(this.uLocs.u_microPhase, this.seed * 12.566);
        gl.uniform1f(this.uLocs.u_squash, this.cur.squash);
        gl.uniform2f(this.uLocs.u_pivot, 0.5, 0.78);
        gl.uniform1i(this.uLocs.u_tex, 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.bindVertexArray(this.vao);
        gl.drawElements(gl.TRIANGLES, 24 * 24 * 6, gl.UNSIGNED_SHORT, 0);
        if (this.aoFicarPronto) { const f = this.aoFicarPronto; this.aoFicarPronto = null as unknown as () => void; f(); } // troca para o canvas só depois do 1º quadro com textura
    }

    // Devolve o contexto na hora: o navegador tem teto de contextos WebGL e, estourado, derruba o mais antigo (o avatar da lateral).
    destroy() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

// ─── Componente ──────────────────────────────────────────────────────────────
export default function AvatarVivo({ id, nome, estado = 'parado', tamanho }: { id: string; nome: string; estado?: EstadoVivo | 'pensando' | 'concluido'; tamanho?: number }) {
    // tamanho fixo em linha (ícone): não depende da ordem de carga do CSS, nunca estica nem vaza do contêiner
    const caixa = tamanho ? { width: tamanho, height: tamanho, minWidth: tamanho, flex: `0 0 ${tamanho}px` } : undefined;
    const bot = botDe(id);
    const seed = useMemo(() => seedDe(bot), [bot]);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rendererRef = useRef<VivoRenderer | null>(null);
    const visibleRef = useRef(true);
    const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Imagem parada quando: movimento reduzido, sem WebGL, contexto perdido ou teto de avatares vivos atingido. Nunca canvas quebrado.
    const [estatico, setEstatico] = useState(reducedMotion || SEM_WEBGL);
    const [semImagem, setSemImagem] = useState(false);
    const [pronto, setPronto] = useState(false); // até a textura do WebGL subir, a imagem parada aparece (primeiro quadro nunca vazio)

    useEffect(() => {
        const canvas = canvasRef.current;
        if (estatico || !canvas) return;
        if (subscribers.size >= MAX_VIVOS) { setEstatico(true); return; }
        let r: VivoRenderer;
        try { r = new VivoRenderer(canvas, ASSETS[bot], seed, () => setPronto(true)); } catch { setEstatico(true); return; }
        rendererRef.current = r;
        const perdeu = (e: Event) => { e.preventDefault(); setEstatico(true); };
        canvas.addEventListener('webglcontextlost', perdeu);
        const tick = (_t: number) => { if (!visibleRef.current) return; r.render(_t); };
        subscribers.add(tick);
        if (subscribers.size === 1) startLoop();
        return () => {
            canvas.removeEventListener('webglcontextlost', perdeu);
            subscribers.delete(tick);
            if (subscribers.size === 0) stopLoop();
            r.destroy();
            rendererRef.current = null;
        };
    }, [bot, seed, estatico]);

    useEffect(() => { rendererRef.current?.setState(estado); }, [estado]);

    useEffect(() => {
        if (estatico) return;
        let timer: ReturnType<typeof setTimeout>;
        const schedule = () => {
            const delay = 3000 + seed * 3000 + Math.random() * 1000;
            timer = setTimeout(() => {
                if (rendererRef.current && visibleRef.current) {
                    rendererRef.current.setSquash(0.15);
                    setTimeout(() => rendererRef.current?.setSquash(0), 250);
                }
                schedule();
            }, delay);
        };
        schedule();
        return () => clearTimeout(timer);
    }, [seed, estatico]);

    useEffect(() => {
        if (!canvasRef.current || estatico) return;
        const io = new IntersectionObserver(([e]) => { visibleRef.current = e.isIntersecting; }, { threshold: 0.1 });
        io.observe(canvasRef.current);
        return () => io.disconnect();
    }, [estatico]);

    useEffect(() => {
        if (!canvasRef.current) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvasRef.current.width = 128 * dpr;
        canvasRef.current.height = 128 * dpr;
    }, [estatico]);

    const ariaEstado = estado === 'esperando' ? 'esperando você' : estado === 'sem_registro' ? 'sem atividade informada' : estado;

    // Fallback nunca quebra: imagem parada; se nem a imagem carregar, a inicial do nome.
    const inicial = (nome || bot || '?')[0]?.toUpperCase() ?? '?';
    if (estatico) {
        return (
            <span className={`av-vivo av-fallback av-${bot} av-${estado}`} style={caixa} role="img" aria-label={`${nome}: ${ariaEstado}`}>
                {semImagem
                    ? <span className="av-fb-placeholder" aria-hidden="true">{inicial}</span>
                    : <img src={ASSETS[bot]} alt="" aria-hidden="true" className="av-fb-img" decoding="async" onError={() => setSemImagem(true)} />}
            </span>
        );
    }

    return (
        <span className={`av-vivo av-${bot} av-${estado} ${pronto ? 'av-pronto' : ''}`} style={caixa} role="img" aria-label={`${nome}: ${ariaEstado}`}>
            {!pronto && (semImagem
                ? <span className="av-fb-placeholder" aria-hidden="true">{inicial}</span>
                : <img src={ASSETS[bot]} alt="" aria-hidden="true" className="av-fb-img" decoding="async" onError={() => setSemImagem(true)} />)}
            <canvas ref={canvasRef} className="av-canvas" />
        </span>
    );
}