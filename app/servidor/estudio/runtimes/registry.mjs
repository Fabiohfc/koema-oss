// Porta de apps/daemon/src/runtimes/registry.ts (Open Design @ac476788b, Apache-2.0).
// Porte mecânico: só os tipos TS foram removidos; lógica, ramos e mensagens são os do OD.
import { amrAgentDef } from './amr.mjs';
import { claudeAgentDef } from './defs/claude.mjs';
import { codexAgentDef } from './defs/codex.mjs';
import { devinAgentDef } from './defs/devin.mjs';
import { opencodeAgentDef } from './defs/opencode.mjs';
import { byokOpenCodeAgentDef } from './defs/byok-opencode.mjs';
import { hermesAgentDef } from './defs/hermes.mjs';
import { traeCliAgentDef } from './defs/trae-cli.mjs';
import { grokBuildAgentDef } from './defs/grok-build.mjs';
import { kimiAgentDef } from './defs/kimi.mjs';
import { cursorAgentDef } from './defs/cursor-agent.mjs';
import { qwenAgentDef } from './defs/qwen.mjs';
import { qoderAgentDef } from './defs/qoder.mjs';
import { copilotAgentDef } from './defs/copilot.mjs';
import { ampAgentDef } from './defs/amp.mjs';
import { piAgentDef } from './defs/pi.mjs';
import { kiroAgentDef } from './defs/kiro.mjs';
import { kiloAgentDef } from './defs/kilo.mjs';
import { vibeAgentDef } from './defs/vibe.mjs';
import { deepseekAgentDef } from './defs/deepseek.mjs';
import { deepseekHarnessAgentDef } from './defs/deepseek-harness.mjs';
import { aiderAgentDef } from './defs/aider.mjs';
import { antigravityAgentDef } from './defs/antigravity.mjs';
import { codebuddyAgentDef } from './defs/codebuddy.mjs';
import { reasonixAgentDef } from './defs/reasonix.mjs';
import { mimoAgentDef } from './defs/mimo.mjs';
import { atomcodeAgentDef } from './defs/atomcode.mjs';
import { readLocalAgentProfileDefs as readLocalAgentProfileDefsFromFile } from './local-profiles.mjs';

/**
 * The agents this build ships, before anything a particular machine adds.
 *
 * `AGENT_DEFS` below appends whatever local profiles the user has declared, so
 * it answers "what can this machine run" — a different question from "what do
 * we ship", and the wrong list for anything that must hold everywhere. A local
 * profile id is required not to collide with one of these (see
 * `createLocalAgentDef`), so it is always an id we have never heard of.
 */
// porta de apps/daemon/src/runtimes/registry.ts:40
export const SHIPPED_AGENT_DEFS = [
  amrAgentDef,
  claudeAgentDef,
  codexAgentDef,
  devinAgentDef,
  opencodeAgentDef,
  byokOpenCodeAgentDef,
  hermesAgentDef,
  traeCliAgentDef,
  grokBuildAgentDef,
  kimiAgentDef,
  cursorAgentDef,
  qwenAgentDef,
  qoderAgentDef,
  copilotAgentDef,
  ampAgentDef,
  piAgentDef,
  kiroAgentDef,
  kiloAgentDef,
  vibeAgentDef,
  deepseekAgentDef,
  deepseekHarnessAgentDef,
  aiderAgentDef,
  antigravityAgentDef,
  reasonixAgentDef,
  codebuddyAgentDef,
  mimoAgentDef,
  atomcodeAgentDef,
];

// porta de apps/daemon/src/runtimes/registry.ts:70
export function readLocalAgentProfileDefs(
  baseDefs = SHIPPED_AGENT_DEFS,
) {
  return readLocalAgentProfileDefsFromFile(baseDefs);
}

// porta de apps/daemon/src/runtimes/registry.ts:76
export const AGENT_DEFS = [
  ...SHIPPED_AGENT_DEFS,
  ...readLocalAgentProfileDefs(SHIPPED_AGENT_DEFS),
];

// porta de apps/daemon/src/runtimes/registry.ts:81
const ids = new Set();
for (const def of AGENT_DEFS) {
  if (ids.has(def.id)) {
    throw new Error(`Duplicate agent definition id: ${def.id}`);
  }
  ids.add(def.id);
}

// porta de apps/daemon/src/runtimes/registry.ts:89
export function getAgentDef(id) {
  return AGENT_DEFS.find((a) => a.id === id) || null;
}
