// Porta de apps/daemon/tests/runtimes/claude-thinking-display-args.test.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
import { afterEach, describe, expect, it } from './estudio_odt_149_vitest.mjs';
import { claudeAgentDef } from '../servidor/estudio/runtimes/defs/claude.mjs';
import { agentCapabilities } from '../servidor/estudio/runtimes/capabilities.mjs';

/**
 * Claude Code redacts extended-thinking text unless the request carries a
 * thinking `display` mode. In headless `-p --output-format stream-json` the
 * CLI resolves that display to `undefined`, keeps the `redact-thinking` beta
 * on the request, and the API answers with `thinking_delta` frames whose
 * `thinking` field is the empty string. `--thinking-display summarized` is the
 * only lever on the CLI surface that restores the text.
 */
// porta de apps/daemon/tests/runtimes/claude-thinking-display-args.test.ts:13
describe('claude buildArgs thinking display', () => {
  afterEach(() => {
    agentCapabilities.delete('claude');
  });

  // porta de apps/daemon/tests/runtimes/claude-thinking-display-args.test.ts:18
  it('asks for summarized thinking when the CLI supports --thinking-display', () => {
    agentCapabilities.set('claude', { thinkingDisplay: true });
    const args = claudeAgentDef.buildArgs('prompt', [], [], {}, {});
    expect(args).toContain('--thinking-display');
    expect(args[args.indexOf('--thinking-display') + 1]).toBe('summarized');
  });

  // porta de apps/daemon/tests/runtimes/claude-thinking-display-args.test.ts:25
  it('omits the flag when the probe did not confirm support', () => {
    agentCapabilities.set('claude', { thinkingDisplay: false });
    const args = claudeAgentDef.buildArgs('prompt', [], [], {}, {});
    expect(args).not.toContain('--thinking-display');
  });

  // porta de apps/daemon/tests/runtimes/claude-thinking-display-args.test.ts:31
  it('omits the flag when no capability probe ran at all', () => {
    const args = claudeAgentDef.buildArgs('prompt', [], [], {}, {});
    expect(args).not.toContain('--thinking-display');
  });
});
