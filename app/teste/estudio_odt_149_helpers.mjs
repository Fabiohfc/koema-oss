// Porta de apps/daemon/tests/runtimes/helpers/test-helpers.ts (Open Design @ac476788b, Apache-2.0).
// O barril `src/agents.js` do OD vira os módulos da Koema em servidor/estudio/runtimes.
// Fora: buildLiveArtifactsMcpServersForAgent e os checadores de orçamento de argv,
// que nenhum dos testes OD149 portados importa.
import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from './estudio_odt_149_vitest.mjs';
import { AGENT_DEFS } from '../servidor/estudio/runtimes/registry.mjs';
import { applyAgentLaunchEnv, resolveAgentLaunch } from '../servidor/estudio/runtimes/launch.mjs';
import { detectAgents, detectAgentsStream } from '../servidor/estudio/runtimes/detection.mjs';
import {
  inspectAgentExecutableResolution,
  resolveAgentExecutable,
} from '../servidor/estudio/runtimes/executables.mjs';
import { spawnEnvForAgent } from '../servidor/estudio/runtimes/index.mjs';

export {
  assert,
  AGENT_DEFS,
  applyAgentLaunchEnv,
  chmodSync,
  detectAgents,
  detectAgentsStream,
  inspectAgentExecutableResolution,
  join,
  mkdirSync,
  mkdtempSync,
  resolveAgentExecutable,
  resolveAgentLaunch,
  rmSync,
  spawnEnvForAgent,
  tmpdir,
  writeFileSync,
};

// porta de apps/daemon/tests/runtimes/helpers/test-helpers.ts:53
export function requireAgent(id) {
  const agent = AGENT_DEFS.find((candidate) => candidate.id === id);
  assert.ok(agent, `missing agent definition for ${id}`);
  return agent;
}

// porta de apps/daemon/tests/runtimes/helpers/test-helpers.ts:59
export function minimalAgentDef(partial) {
  const { bin, ...rest } = partial;
  return {
    id: partial.id ?? `test-${bin}`,
    name: partial.name ?? bin,
    bin,
    versionArgs: partial.versionArgs ?? ['--version'],
    fallbackModels: partial.fallbackModels ?? [{ id: 'default', label: 'Default' }],
    buildArgs: partial.buildArgs ?? (() => []),
    streamFormat: partial.streamFormat ?? 'plain',
    ...rest,
  };
}

export const amp = requireAgent('amp');
export const claude = requireAgent('claude');
export const codex = requireAgent('codex');
export const hermes = requireAgent('hermes');
export const kimi = requireAgent('kimi');
export const copilot = requireAgent('copilot');
export const cursorAgent = requireAgent('cursor-agent');
export const kiro = requireAgent('kiro');
export const kilo = requireAgent('kilo');
export const vibe = requireAgent('vibe');
export const devin = requireAgent('devin');
export const pi = requireAgent('pi');
export const deepseek = requireAgent('deepseek');
export const qoder = requireAgent('qoder');
export const qwen = requireAgent('qwen');
export const opencode = requireAgent('opencode');
export const mimo = requireAgent('mimo');
export const grokBuild = requireAgent('grok-build');
export const aider = requireAgent('aider');
export const antigravity = requireAgent('antigravity');
export const codebuddy = requireAgent('codebuddy');

const originalDisablePlugins = process.env.OD_CODEX_DISABLE_PLUGINS;
const originalPath = process.env.PATH;
const originalHome = process.env.HOME;
const originalAgentHome = process.env.OD_AGENT_HOME;
const originalDaemonUrl = process.env.OD_DAEMON_URL;
const originalToolToken = process.env.OD_TOOL_TOKEN;
const originalNpmConfigPrefix = process.env.NPM_CONFIG_PREFIX;
const originalPathExt = process.env.PATHEXT;
const originalVpHome = process.env.VP_HOME;
const originalFetch = globalThis.fetch;
const originalPlatformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');

function restoreEnv(name, value) {
  if (value == null) delete process.env[name];
  else process.env[name] = value;
}

// porta de apps/daemon/tests/runtimes/helpers/test-helpers.ts:115
afterEach(() => {
  restoreEnv('OD_CODEX_DISABLE_PLUGINS', originalDisablePlugins);
  process.env.PATH = originalPath;
  restoreEnv('HOME', originalHome);
  restoreEnv('OD_AGENT_HOME', originalAgentHome);
  restoreEnv('OD_DAEMON_URL', originalDaemonUrl);
  restoreEnv('OD_TOOL_TOKEN', originalToolToken);
  restoreEnv('NPM_CONFIG_PREFIX', originalNpmConfigPrefix);
  restoreEnv('PATHEXT', originalPathExt);
  restoreEnv('VP_HOME', originalVpHome);
  globalThis.fetch = originalFetch;
  if (originalPlatformDescriptor) {
    Object.defineProperty(process, 'platform', originalPlatformDescriptor);
  }
});

// porta de apps/daemon/tests/runtimes/helpers/test-helpers.ts:163
export function withPlatform(platform, run) {
  Object.defineProperty(process, 'platform', {
    configurable: true,
    value: platform,
  });
  return run();
}

// porta de apps/daemon/tests/runtimes/helpers/test-helpers.ts:171
export function withEnvSnapshot(keys, run) {
  const snapshot = new Map(keys.map((key) => [key, process.env[key]]));
  const restore = () => {
    for (const key of keys) {
      const value = snapshot.get(key);
      if (value == null) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };

  let result;
  try {
    result = run();
  } catch (error) {
    restore();
    throw error;
  }
  if (result instanceof Promise) {
    return result.finally(restore);
  }
  restore();
  return result;
}
