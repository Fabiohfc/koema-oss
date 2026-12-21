// Porta de packages/contracts/src/analytics/events/mappers.ts:183-245 (Open Design @ac476788b, Apache-2.0).
// Só o mapeamento id do agente → cli_provider_id; a Koema não envia telemetria, mas o id
// de cada agente registrado continua com nome próprio (agent-tracking-ids.test.ts).

// porta de packages/contracts/src/analytics/events/mappers.ts:184
// Daemon agent id (apps/daemon/src/agents.ts) → CSV cli_provider_id.
export function agentIdToTracking(agentId) {
  switch (agentId) {
    case 'claude':
      return 'claude_code';
    case 'codex':
      return 'codex_cli';
    case 'devin':
      return 'devin_for_terminal';
    case 'gemini':
      return 'gemini_cli';
    case 'opencode':
      return 'opencode';
    case 'hermes':
      return 'hermes';
    case 'kimi':
      return 'kimi_cli';
    case 'cursor-agent':
      return 'cursor_agent';
    case 'qwen':
      return 'qwen_code';
    case 'qoder':
      return 'qoder_cli';
    case 'copilot':
      return 'github_copilot_cli';
    case 'pi':
      return 'pi';
    case 'kilo':
      return 'kilo';
    case 'kiro':
      return 'kiro';
    case 'vibe':
      return 'vibe';
    case 'amp':
      return 'amp';
    case 'aider':
      return 'aider';
    case 'trae-cli':
      return 'trae_cli';
    case 'grok-build':
      return 'grok_build';
    case 'antigravity':
      return 'antigravity';
    case 'codebuddy':
      return 'codebuddy';
    case 'reasonix':
      return 'reasonix';
    case 'mimo':
      return 'mimo';
    case 'atomcode':
      return 'atomcode';
    case 'byok-opencode':
      return 'byok_opencode';
    case 'deepseek':
      return 'deepseek';
    case 'deepseek-harness':
      return 'deepseek_harness';
    case 'amr':
      return 'amr';
    default:
      return 'other';
  }
}
