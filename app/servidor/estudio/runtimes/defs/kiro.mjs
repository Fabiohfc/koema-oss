// Porta de apps/daemon/src/runtimes/defs/kiro.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
import { detectAcpModels, DEFAULT_MODEL_OPTION } from './shared.mjs';

// porta de apps/daemon/src/runtimes/defs/kiro.ts:4
export const kiroAgentDef = {
    id: 'kiro',
    name: 'Kiro CLI',
    bin: 'kiro-cli',
    versionArgs: ['--version'],
    fetchModels: async (resolvedBin, env) =>
      detectAcpModels({
        bin: resolvedBin,
        args: ['acp'],
        env,
        timeoutMs: 15_000,
        defaultModelOption: DEFAULT_MODEL_OPTION,
      }),
    fallbackModels: [DEFAULT_MODEL_OPTION],
    buildArgs: () => ['acp'],
    streamFormat: 'acp-json-rpc',
    acpTurnEndCompletesPrompt: true,
    externalMcpInjection: 'acp-merge',
};
