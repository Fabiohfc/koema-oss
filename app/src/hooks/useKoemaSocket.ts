import { useEffect, useState } from 'react';

export interface SkillMeta {
    id: string;
    name: string;
    description: string;
    category: string;
    usage_count: number;
    last_used_at: number | null;
}

export interface PipelineStatus {
    pipeline: string;
    step: number;
    total: number;
    skill: string;
    status: 'running' | 'done' | 'error' | 'timeout' | 'complete';
    payload?: Record<string, unknown>;
}

export interface ActiveSkillState {
    skill?: string;
    status?: string;
    payload?: Record<string, unknown>;
    [key: string]: unknown;
}

/** Sentidos ao vivo (chega no tick de 3s do TELEMETRY). Nível é energia do
 *  áudio (0-100), nunca conteúdo — dá pra ver que o mic capta sem expor fala. */
export interface SensesState {
    audicao?: {
        disponivel?: boolean; ativo?: boolean; stream_aberto?: boolean; mudo?: boolean;
        preferencia_persistida?: boolean; erro_preferencia?: string;
        nivel?: number; falando?: boolean; ultima_fala_ts?: number;
        trechos_ouvidos?: number; trechos_chamados?: number; ultimo_chamado_ts?: number;
        gatilhos?: string[]; modelo?: string; audio_persistido?: boolean; erro?: string;
        dispositivo?: string; dispositivo_index?: number | null;
        dispositivos?: { index: number; nome: string; canais: number; taxa: number; default: boolean }[];
    };
    tela?: { disponivel?: boolean; ativos?: string[] };
    webcam?: {
        modo?: string; ultima_foto?: string | null; ultima_foto_ts?: string; total_fotos?: number;
        sessao?: {
            ligada?: boolean; camera?: number; fps?: number; frames?: number;
            brilho?: number; imagem_com_conteudo?: boolean; movimento?: number;
            movimento_agora?: boolean; ha_quanto_ligada_s?: number; ultimo_frame_ha_s?: number | null;
            texto_visto?: string; texto_visto_ha_s?: number | null;
            frame_em_disco?: boolean; descreve_cena?: boolean; erro?: string;
        };
    };
    voz?: { disponivel?: boolean; voz?: string; erro?: string };
}

export interface TelemetryState {
    cpu?: number;
    memory?: number;
    senses?: SensesState;
    messages_count?: number;
    skills_count?: number;
    active_missions?: number;
    mood?: string;
    [key: string]: unknown;
}

/** H1: amostra de telemetria (ring buffer client-side, alimentado pelo WS). */
export interface TelemetrySample {
    t: number;
    cpu: number;
    memory: number;
}

export interface PendingApprovalState {
    id?: string;
    intent?: string;
    command?: string;
    screenshotBase64?: string;
    [key: string]: unknown;
}

export interface KoemaState {
    brainConnected: boolean;
    whatsappStatus: string;
    whatsappQR: string | null;
    messages: Array<{ user: string; content: string; timestamp: number }>;
    activeSkills: Record<string, ActiveSkillState>;
    skillRegistry: SkillMeta[];
    pipelineStatus: PipelineStatus | null;
    telemetry: TelemetryState;
    /** Últimas 300 amostras = 15 min (bridge empurra TELEMETRY a cada 3s).
        Vive na sessão do browser, não no disco: histórico persistente exigiria
        série temporal no brain — só se o Fábio quiser. */
    telemetryHistory: TelemetrySample[];
    socket: WebSocket | null;
    lastMessage: { type: string; data: unknown } | null;
    pendingApproval: PendingApprovalState | null;
}

const INITIAL_STATE: KoemaState = {
    brainConnected: false,
    whatsappStatus: 'disconnected',
    whatsappQR: null,
    messages: [],
    activeSkills: {},
    skillRegistry: [],
    pipelineStatus: null,
    telemetry: {},
    telemetryHistory: [],
    socket: null,
    lastMessage: null,
    pendingApproval: null,
};

function clearBrainState(state: KoemaState): KoemaState {
    return {
        ...state,
        brainConnected: false,
        activeSkills: {},
        skillRegistry: [],
        pipelineStatus: null,
        telemetry: {},
        pendingApproval: null,
        lastMessage: null,
    };
}

export function useKoemaSocket() {
    const [state, setState] = useState<KoemaState>(INITIAL_STATE);

    useEffect(() => {
        let disposed = false;
        let reconnectTimer: number | null = null;
        let reconnectAttempts = 0;
        let socket: WebSocket | null = null;

        const clearReconnectTimer = () => {
            if (reconnectTimer !== null) {
                window.clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
        };

        const scheduleReconnect = () => {
            if (disposed) {
                return;
            }

            clearReconnectTimer();
            const delay = Math.min(1000 * (2 ** reconnectAttempts), 10000);
            reconnectAttempts += 1;
            reconnectTimer = window.setTimeout(() => {
                connect();
            }, delay);
        };

        const connect = () => {
            if (disposed) {
                return;
            }

            // Token opcional (localStorage 'koema_gateway_token'): sem ele a
            // conexão recebe apenas status; dados e ações exigem pareamento.
            const gwToken = window.localStorage.getItem('koema_gateway_token');
            // Host da própria página, não 127.0.0.1: acesso via tailnet
            // (celular) precisa apontar o WS pro mesmo host que serviu o HTML.
            const wsProto = window.location.protocol === 'https:' ? 'wss' : 'ws';
            const wsBase = `${wsProto}://${window.location.host}/canvas`;
            const currentSocket = new WebSocket(
                gwToken ? `${wsBase}?token=${encodeURIComponent(gwToken)}` : wsBase
            );
            socket = currentSocket;

            currentSocket.onopen = () => {
                if (disposed || socket !== currentSocket) return;
                reconnectAttempts = 0;
                clearReconnectTimer();
                console.log('Connected to Koema Gateway');
                setState((prev) => ({ ...prev, socket: currentSocket }));
            };

            currentSocket.onmessage = (event) => {
                if (disposed || socket !== currentSocket) return;
                try {
                    const payload = JSON.parse(event.data);
                    const { topic, data } = payload;

                    // H5b: deltas de chat fora do setState (alta frequência —
                    // re-render global por token mataria a UI). ChatView escuta.
                    if (topic === 'chat_stream') {
                        window.dispatchEvent(new CustomEvent('koema-chat-stream', { detail: data }));
                        return;
                    }

                    setState((prev) => {
                        const newState = { ...prev, lastMessage: { type: topic, data } };

                        if (topic === 'initial_state') {
                            return {
                                ...clearBrainState(newState),
                                brainConnected: data.brainConnected === true,
                                whatsappStatus: data.whatsappStatus || 'disconnected',
                                whatsappQR: data.whatsappQR ?? null,
                            };
                        } else if (topic === 'brain_status') {
                            if (data !== 'connected') return clearBrainState(newState);
                            newState.brainConnected = data === 'connected';
                        } else if (topic === 'whatsapp_status') {
                            newState.whatsappStatus = data;
                            if (data === 'connected') {
                                newState.whatsappQR = null;
                            }
                        } else if (topic === 'whatsapp_qr') {
                            newState.whatsappQR = data;
                        } else if (topic === 'whatsapp_message') {
                            newState.messages = [{ ...data, timestamp: Date.now() }, ...prev.messages]
                                .slice(0, 50);
                        } else if (topic === 'action_decision_result') {
                            if (data.resolved === true && newState.pendingApproval?.id === data.id) newState.pendingApproval = null;
                        } else if (topic === 'skill_update') {
                            newState.activeSkills = { ...prev.activeSkills };
                            if (data.status === 'inactive') {
                                delete newState.activeSkills[data.skill];
                            } else {
                                newState.activeSkills[data.skill] = data;
                            }
                        } else if (topic === 'skill_registry') {
                            newState.skillRegistry = data || [];
                        } else if (topic === 'pipeline_update') {
                            newState.pipelineStatus = data.status === 'complete' ? null : data;
                        } else if (topic === 'telemetry_update') {
                            newState.telemetry = data;
                            const cpu = Number(data?.cpu), mem = Number(data?.memory);
                            if (Number.isFinite(cpu) && Number.isFinite(mem)) {
                                newState.telemetryHistory = [
                                    ...prev.telemetryHistory,
                                    { t: Date.now(), cpu, memory: mem },
                                ].slice(-300);
                            }
                        } else if (topic === 'action_approval') {
                            newState.pendingApproval = data;
                        }

                        return newState;
                    });
                } catch (err) {
                    console.error('Failed to parse WebSocket message', err);
                }
            };

            currentSocket.onerror = (event) => {
                if (disposed || socket !== currentSocket) return;
                console.error('Koema Gateway socket error', event);
            };

            currentSocket.onclose = () => {
                if (disposed || socket !== currentSocket) return;
                socket = null;
                console.log('Disconnected from Koema Gateway');
                setState((prev) => ({
                    ...clearBrainState(prev),
                    whatsappStatus: 'disconnected',
                    whatsappQR: null,
                    socket: null,
                }));
                scheduleReconnect();
            };
        };

        // Pareamento de aparelho remoto (26-07): `?token=` na URL entra no
        // localStorage e sai da barra. `/api/gateway-token` abaixo só responde
        // a loopback, então pelo tailnet (celular) este é o único caminho —
        // sem ele o `guard()` do gateway devolve 401 em toda view.
        // Revogar = trocar o `.gateway_token` e reiniciar o gateway (derruba
        // todos os pareados) ou tirar o aparelho da tailnet.
        const urlToken = new URLSearchParams(window.location.search).get('token');
        if (urlToken) {
            window.localStorage.setItem('koema_gateway_token', urlToken);
            const clean = new URL(window.location.href);
            clean.searchParams.delete('token');
            window.history.replaceState(null, '', clean.toString());
        }

        // Busca o token do gateway (endpoint loopback) e guarda antes de
        // conectar — habilita ações (execute_tool, whatsapp reset) sem o
        // usuário colar token na mão. Falha silenciosa = modo view-only.
        fetch('/api/gateway-token')
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => {
                if (j?.token) window.localStorage.setItem('koema_gateway_token', j.token);
            })
            .catch(() => {})
            .finally(() => connect());

        return () => {
            disposed = true;
            clearReconnectTimer();
            socket?.close();
        };
    }, []);

    return state;
}
