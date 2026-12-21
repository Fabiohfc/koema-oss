// Porta de apps/daemon/src/runtimes/defs/vibe.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
import { detectAcpModels, DEFAULT_MODEL_OPTION } from './shared.mjs';

// porta de apps/daemon/src/runtimes/defs/vibe.ts:4
export const vibeAgentDef = {
    id: 'vibe',
    name: 'Mistral Vibe CLI',
    bin: 'vibe-acp',
    versionArgs: ['--version'],
    fetchModels: async (resolvedBin, env) =>
      detectAcpModels({
        bin: resolvedBin,
        args: [],
        env,
        timeoutMs: 15_000,
        defaultModelOption: DEFAULT_MODEL_OPTION,
      }),
    fallbackModels: [DEFAULT_MODEL_OPTION],
    buildArgs: () => [],
    streamFormat: 'acp-json-rpc',
    externalMcpInjection: 'acp-merge',
};
