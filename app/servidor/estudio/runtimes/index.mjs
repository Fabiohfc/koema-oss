// Portas de apps/daemon/src/runtimes/registry.ts (reexportado de registry.mjs),
// launch.ts:15-87, agent-process.ts:94-121,276-315,470-553
// e server.ts:1841-1913.
import { spawn as spawnNode } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { delimiter } from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
// OD149: o registro real (as 27 defs do OD + perfis locais) mora em registry.mjs.
import { AGENT_DEFS, getAgentDef as getRegisteredAgentDef } from './registry.mjs';
import { semPsModulePath } from '../../plataforma/ambiente.mjs';

export { AGENT_DEFS, SHIPPED_AGENT_DEFS, readLocalAgentProfileDefs } from './registry.mjs';

const secretName = /(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i;
const validEnvName = /^[A-Z_][A-Z0-9_]*$/;
const promptPrefix = 'agent-stdin-';
const processRecordPrefix = 'agent-process-';
const processRecordSuffix = '.json';
const DAEMON_PROCESS_STARTED_AT_MS = Math.round(Date.now() - process.uptime() * 1000);

function filterEnvironment(environment = {}) {
  return Object.fromEntries(
    Object.entries(environment).filter(([name, value]) =>
      validEnvName.test(name) && !secretName.test(name) && typeof value === 'string'),
  );
}

function pathKey(environment) {
  return Object.keys(environment).find((key) => key.toLowerCase() === 'path') || 'PATH';
}

function addPathDirectory(environment, directory) {
  if (!directory) return environment;
  const key = pathKey(environment);
  const entries = (environment[key] || '').split(delimiter).filter(Boolean);
  const normalize = (entry) => entry.replace(/[/\\]+$/, '');
  const wanted = normalize(directory);
  const present = entries.some((entry) => {
    const candidate = normalize(entry);
    return process.platform === 'win32'
      ? candidate.toLowerCase() === wanted.toLowerCase()
      : candidate === wanted;
  });
  if (!present) environment[key] = [directory, ...entries].join(delimiter);
  return environment;
}

function normalizePathEntry(entry) {
  return entry.replace(/[/\\]+$/, '');
}

// porta de apps/daemon/src/server.ts:1841.
/** OD147: isolate runtime credentials and the scoped tool token per run. */
export function createAgentRuntimeEnv(
  baseEnv = process.env,
  daemonUrl = '',
  toolTokenGrant = null,
  nodeBin = process.execPath,
  inheritedEnvironment = () => ({}),
) {
  const environment = {
    ...baseEnv,
    OD_DATA_DIR: process.env.OD_DATA_DIR,
    OD_DAEMON_URL: daemonUrl,
    OD_NODE_BIN: nodeBin,
    ...inheritedEnvironment(baseEnv),
  };
  for (const name of Object.keys(environment)) {
    if (name.toUpperCase() === 'OD_API_TOKEN') delete environment[name];
  }
  addPathDirectory(environment, path.dirname(nodeBin));
  if (toolTokenGrant?.token) environment.OD_TOOL_TOKEN = toolTokenGrant.token;
  else delete environment.OD_TOOL_TOKEN;
  if (process.platform === 'win32') {
    const key = Object.keys(environment).find((name) => name.toLowerCase() === 'pathext')
      || 'PATHEXT';
    const current = environment[key] || '';
    if (!/\.exe/i.test(current)) {
      environment[key] = '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC';
    }
  }
  return environment;
}

// porta de apps/daemon/src/runtimes/env.ts:103-217.
export function spawnEnvForAgent(
  agentId,
  baseEnvironment,
  configuredEnvironment = {},
) {
  const environment = {
    ...baseEnvironment,
    ...filterEnvironment(configuredEnvironment),
  };
  if (baseEnvironment.OD_DATA_DIR) {
    environment.OD_DATA_DIR = baseEnvironment.OD_DATA_DIR;
  }
  if (agentId === 'amr' && environment.OD_DATA_DIR) {
    if (!environment.OPENCODE_TEST_HOME) {
      environment.OPENCODE_TEST_HOME = path.join(
        environment.OD_DATA_DIR,
        'amr',
        'opencode-home',
      );
    }
    environment.AMR_CLIENT_SOURCE ||= 'open_design';
    environment.OPENCODE_ENABLE_EXA ||= '1';
    environment.VELA_ENABLE_PARALLEL_MCP ||= '1';
  }
  if (agentId === 'codex' && !environment.CODEX_HOME?.trim()) {
    environment.CODEX_HOME = path.join(os.homedir(), '.codex');
  }
  return environment;
}

// porta de apps/daemon/src/server.ts:1943-2004.
export function createOpenDesignToolEnv({
  daemonUrl,
  hyperFramesBin = '',
  projectDir,
  projectId,
  workspaceScope,
  runId,
  conversationId,
  analyticsContext,
} = {}) {
  const scope = workspaceScope?.projectId === projectId ? workspaceScope : null;
  return {
    OD_BIN: process.env.OD_BIN || '',
    OD_HYPERFRAMES_BIN: hyperFramesBin,
    OD_NODE_BIN: resolveOpenDesignNodeBin(),
    OD_DAEMON_URL: daemonUrl,
    OD_STOCK_RUN_ID: runId ?? '',
    OD_STOCK_SESSION_ID: conversationId ?? '',
    OD_STOCK_ANALYTICS_DEVICE_ID: analyticsContext?.deviceId ?? '',
    OD_STOCK_ANALYTICS_SESSION_ID: analyticsContext?.sessionId ?? '',
    OD_STOCK_ANALYTICS_CLIENT_TYPE: analyticsContext?.clientType ?? '',
    OD_STOCK_ANALYTICS_LOCALE: analyticsContext?.locale ?? '',
    OD_WORKSPACE_ID: scope?.workspaceId ?? '',
    OD_WORKSPACE_MEMBER_ID: scope?.workspaceId
      ? scope.workspaceMemberId ?? ''
      : '',
    OD_PROJECT_ID: projectId && projectDir ? projectId : undefined,
    OD_PROJECT_DIR: projectId && projectDir ? projectDir : undefined,
  };
}

// porta de apps/daemon/src/server.ts:1318-1337.
export function resolveOpenDesignNodeBin({
  env = process.env,
  execPath = process.execPath,
  platform = process.platform,
  resourceRoot = process.env.OD_RESOURCE_ROOT || null,
  exists = fs.existsSync,
} = {}) {
  const configured = env.OD_NODE_BIN?.trim();
  if (configured) return configured;
  const bundledName = platform === 'win32' ? 'node.exe' : 'node';
  const pathApi = platform === 'win32' ? path.win32 : path;
  const bundled = resourceRoot
    ? pathApi.join(resourceRoot, 'bin', bundledName)
    : null;
  if (bundled && exists(bundled)) return bundled;
  return execPath;
}

// porta de apps/daemon/src/server.ts:1921-1941.
export function createAgentRuntimeToolPrompt(daemonUrl, toolTokenGrant = null) {
  const tokenLine = toolTokenGrant?.token
    ? '- `OD_TOOL_TOKEN` is available in your environment for this run. '
      + 'Use it only through project wrapper commands; do not print, persist, or override it.'
    : '- `OD_TOOL_TOKEN` is not available for this run, so `/api/tools/*` '
      + 'wrapper commands may be unavailable.';
  return [
    '## Runtime tool environment',
    '',
    `- Daemon URL: \`${daemonUrl}\` (also available as \`OD_DAEMON_URL\`).`,
    '- `OD_NODE_BIN` is the absolute path to the Node-compatible runtime '
      + 'that started the daemon; packaged installs provide it without system `node` on PATH.',
    '- `OD_HYPERFRAMES_BIN` is Open Design\'s pinned HyperFrames CLI. '
      + 'Use `OD_NODE_BIN` for lightweight commands and the pinned CLI for media scaffold.',
    '- `OD_BIN` is the absolute OpenDesign CLI script. On POSIX use '
      + '`"$OD_NODE_BIN" "$OD_BIN" tools ...`; do not call bare `od`, '
      + 'which may resolve to octal-dump.',
    '- On PowerShell use `& $env:OD_NODE_BIN $env:OD_BIN tools ...`; on cmd.exe use `"%OD_NODE_BIN%" "%OD_BIN%" tools ...`.',
    tokenLine,
    '- Prefer project wrapper commands through `OD_NODE_BIN` + `OD_BIN` over raw HTTP. The wrappers read these environment values automatically.',
    '- For dynamic Skill reads pass --workspace "$OD_WORKSPACE_ID" '
      + '--workspace-member "$OD_WORKSPACE_MEMBER_ID". This pair is pinned '
      + 'to this run, not the UI Workspace; never substitute another member.',
  ].join('\n');
}

// porta de apps/daemon/src/runtimes/launch.ts:15.
/** OD150: resolve the configured executable without invoking a shell. */
export function resolveAgentLaunch(agent, configuredEnv = {}, options = {}) {
  const definition = typeof agent === 'string'
    ? getRegisteredAgentDef(agent)
    : agent;
  if (!definition?.id || !definition.bin) throw new Error('Agente não registrado.');
  const configured = configuredEnv[`${definition.id.toUpperCase()}_BIN`];
  const binary = configured || definition.bin;
  const searchPath = configuredEnv.PATH || configuredEnv.Path || process.env.PATH || '';
  const candidates = path.isAbsolute(binary)
    ? [binary]
    : [
      ...searchPath.split(delimiter).filter(Boolean).map((entry) => path.join(entry, binary)),
      ...nvmAgentCandidates(definition.id, binary, configuredEnv),
    ];
  const skipped = new Set(options.skipPathCandidates || []);
  const pathCandidate = candidates.find((candidate) => {
    if (skipped.has(candidate)) return false;
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
  const packagedVela = resolvePackagedVela(definition.id, binary, configuredEnv);
  const packagedCodex = definition.id === 'codex' ? resolvePackagedCodex(candidates) : null;
  const selectedPath = pathCandidate || packagedVela || packagedCodex
    || (configured ? binary : null);
  const launchPath = packagedCodex || selectedPath;
  const childPathPrepend = selectedPath && path.isAbsolute(selectedPath)
    ? [path.dirname(selectedPath)]
    : [];
  if (definition.id === 'codex' && launchPath) {
    const nativePathDir = codexNativePathDirectory(launchPath);
    if (nativePathDir && fs.existsSync(nativePathDir)) childPathPrepend.push(nativePathDir);
  }
  return {
    selectedPath,
    launchPath,
    launchKind: launchPath !== selectedPath ? 'codex-native' : 'selected',
    childPathPrepend,
    diagnostic: definition.id === 'codex' && selectedPath && launchPath === selectedPath
      && looksLikeCodexWrapper(selectedPath)
      ? `Codex native binary was not found; falling back to wrapper ${selectedPath}.`
      : null,
  };
}

function looksLikeCodexWrapper(filePath) {
  try {
    const header = fs.readFileSync(filePath).subarray(0, 64000).toString('utf8');
    return /node|@openai\/codex|codex-/i.test(header);
  } catch {
    return false;
  }
}

function codexNativePathDirectory(binaryPath) {
  const marker = `${path.sep}vendor${path.sep}`;
  const index = binaryPath.lastIndexOf(marker);
  if (index < 0) return null;
  const vendorRoot = binaryPath.slice(0, index + marker.length - 1);
  return path.join(vendorRoot, path.basename(path.dirname(path.dirname(binaryPath))), 'path');
}

// porta de apps/daemon/src/runtimes/launch.ts:57-183.
function resolvePackagedCodex(candidates) {
  for (const wrapper of candidates) {
    const roots = new Set([wrapper]);
    try {
      roots.add(fs.realpathSync(wrapper));
    } catch {
      // A stale shim is still searched as a package root below.
    }
    for (const seed of roots) {
      let directory = path.dirname(seed);
      while (directory !== path.dirname(directory)) {
        const packageRoot = path.join(
          directory,
          'node_modules',
          '@openai',
          `codex-${process.platform}-${process.arch}`,
        );
        const triple = codexTargetTriple();
        const nativeCandidates = [
          path.join(packageRoot, 'vendor', triple, 'codex', 'codex'),
          path.join(packageRoot, 'vendor', triple, 'codex', 'codex.exe'),
          path.join(packageRoot, 'codex'),
          path.join(packageRoot, 'bin', 'codex'),
          path.join(packageRoot, 'vendor', 'codex'),
          path.join(packageRoot, 'codex.exe'),
          path.join(packageRoot, 'bin', 'codex.exe'),
        ];
        const found = nativeCandidates.find(isExecutableFile);
        if (found) return found;
        directory = path.dirname(directory);
      }
    }
  }
  return null;
}

function codexTargetTriple() {
  if (process.platform === 'darwin' && process.arch === 'arm64') return 'aarch64-apple-darwin';
  if (process.platform === 'darwin' && process.arch === 'x64') return 'x86_64-apple-darwin';
  if (process.platform === 'linux' && process.arch === 'arm64') return 'aarch64-unknown-linux-musl';
  if (process.platform === 'linux' && process.arch === 'x64') return 'x86_64-unknown-linux-musl';
  if (process.platform === 'win32' && process.arch === 'arm64') return 'aarch64-pc-windows-msvc';
  if (process.platform === 'win32' && process.arch === 'x64') return 'x86_64-pc-windows-msvc';
  return `${process.platform}-${process.arch}`;
}

function isExecutableFile(filePath) {
  try {
    if (!fs.statSync(filePath).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function resolvePackagedVela(agentId, binary, environment) {
  if (agentId !== 'amr' || path.basename(binary) !== 'vela') return null;
  const resourceRoot = environment.OD_RESOURCE_ROOT;
  if (!resourceRoot) return null;
  const candidates = [
    path.join(resourceRoot, 'bin', 'vela'),
    path.join(resourceRoot, 'bin', 'vela.exe'),
  ];
  return candidates.find((candidate) => {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }) || null;
}

function nvmAgentCandidates(agentId, binary, environment) {
  if (agentId !== 'codex' || binary !== 'codex') return [];
  const home = environment.OD_AGENT_HOME || environment.HOME || os.homedir();
  const root = path.join(home, '.nvm', 'versions', 'node');
  try {
    return fs.readdirSync(root)
      .sort()
      .reverse()
      .map((version) => path.join(root, version, 'bin', binary));
  } catch {
    return [];
  }
}

// porta de apps/daemon/src/runtimes/launch.ts:40.
/** OD151: preserve PATH key casing, prepend runtime dirs and append toolchains. */
export function applyAgentLaunchEnv(
  environment,
  launch,
  nodeBinDir = path.dirname(process.execPath),
  appendPathDirs = [],
) {
  const toPrepend = [...(nodeBinDir ? [nodeBinDir] : []), ...launch.childPathPrepend];
  if (!toPrepend.length && !appendPathDirs.length) return environment;
  const key = pathKey(environment);
  const current = (environment[key] || '').split(delimiter).filter(Boolean);
  const normalize = (entry) => process.platform === 'win32'
    ? normalizePathEntry(entry).toLowerCase()
    : normalizePathEntry(entry);
  const ordered = [...toPrepend, ...current, ...appendPathDirs];
  const seen = new Set();
  const merged = ordered.filter((entry) => {
    const normalized = normalize(entry);
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
  return { ...environment, [key]: merged.join(delimiter) };
}

// adaptação de apps/daemon/src/server.ts:14994; probes neutros ainda pendentes.
/** OD148: the launched process always inherits the selected project root. */
export function resolveAgentCwd(projectDirectory, requestedCwd = projectDirectory) {
  if (!projectDirectory || !path.isAbsolute(projectDirectory)) {
    throw new Error('Projeto sem diretório absoluto.');
  }
  const root = path.resolve(projectDirectory);
  if (requestedCwd && path.resolve(requestedCwd) !== root) {
    throw new Error('O cwd do agente deve ser a pasta do projeto.');
  }
  return root;
}

export { execAgentFile } from './invocation.mjs';

// porta de apps/daemon/src/runtimes/registry.ts:89 (getAgentDef); perfis locais entram em AGENT_DEFS.
export function getAgentDefinition(agentId) {
  return getRegisteredAgentDef(agentId);
}
export { getAgentDefinition as getAgentDef };

// OD149: perfis locais portados em local-profiles.mjs (readLocalAgentProfileDefs reexportado acima).
export function validateAgentDefinitions(definitions = AGENT_DEFS) {
  const ids = new Set();
  for (const definition of definitions) {
    if (ids.has(definition.id)) throw new Error(`Duplicate agent definition id: ${definition.id}`);
    ids.add(definition.id);
  }
  return true;
}

// porta de apps/daemon/src/runtimes/agent-process.ts:94.
/** OD153: stage every prompt byte on disk before handing it to a child. */
export function openCompletePromptAsStdin(runDir, prompt) {
  if (typeof prompt !== 'string') throw new TypeError('prompt deve ser texto');
  fs.mkdirSync(runDir, { recursive: true });
  const filePath = path.join(runDir, `${promptPrefix}${randomUUID()}.prompt`);
  fs.writeFileSync(filePath, prompt, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
  } catch (error) {
    try { fs.unlinkSync(filePath); } catch { /* limpeza best-effort */ }
    throw error;
  }
  let fdOpen = true;
  const remove = () => {
    try { fs.unlinkSync(filePath); } catch { /* arquivo já removido ou aberto no Windows */ }
  };
  return {
    fd,
    filePath,
    releaseAfterSpawn() {
      if (fdOpen) {
        fdOpen = false;
        try { fs.closeSync(fd); } catch { /* fechamento best-effort */ }
      }
      remove();
    },
    remove,
  };
}

// porta de apps/daemon/src/runtimes/agent-process.ts:276.
/** OD152: spawn without a shell, with complete prompt staging and process record. */
export function spawnAgentProcess(request, spawn = spawnNode) {
  const staged = typeof request.stdin === 'object'
    ? openCompletePromptAsStdin(request.runDir, request.stdin.prompt)
    : null;
  const startedAt = Date.now();
  let child;
  try {
    child = spawn(request.command, [...request.args], {
      env: request.env,
      stdio: [staged ? staged.fd : request.stdin || 'pipe', 'pipe', 'pipe'],
      cwd: request.cwd,
      shell: false,
      detached: process.platform !== 'win32',
      windowsVerbatimArguments: request.windowsVerbatimArguments,
    });
  } finally {
    staged?.releaseAfterSpawn();
  }
  if (staged) {
    child.once('close', staged.remove);
    child.once('error', staged.remove);
  }
  const processGroupId = process.platform !== 'win32' && Number.isInteger(child.pid)
    ? child.pid
    : null;
  const recordPath = path.join(
    request.runDir,
    `${processRecordPrefix}${child.pid}${processRecordSuffix}`,
  );
  try {
    fs.mkdirSync(request.runDir, { recursive: true });
    fs.writeFileSync(recordPath, JSON.stringify({
      schemaVersion: 1,
      runId: request.runId,
      pid: child.pid,
      processGroupId,
      spawnedAtMs: startedAt,
      spawnReturnedAtMs: Date.now(),
      launchPath: request.command,
      ownerPid: process.pid,
      ownerStartedAtMs: Math.round(Date.now() - process.uptime() * 1000),
    }), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  } catch (error) {
    try {
      if (processGroupId !== null) process.kill(-processGroupId, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch { /* processo já encerrou */ }
    throw new Error(
      `Não foi possível registrar o processo do agente `
        + `(could not record agent process ${child.pid}): ${error.message}`,
      {
      cause: error,
      },
    );
  }
  if (typeof child.pid === 'number' && Number.isSafeInteger(child.pid) && child.pid > 0) {
    let released = false;
    let timer = null;
    const removeWhenGroupIsGone = () => {
      if (released) return;
      const groupAlive = processGroupId !== null && (() => {
        try {
          process.kill(-processGroupId, 0);
          return true;
        } catch (error) {
          return error?.code === 'EPERM';
        }
      })();
      if (groupAlive) {
        if (!timer) {
          timer = setTimeout(() => {
            timer = null;
            removeWhenGroupIsGone();
          }, 250);
          timer.unref?.();
        }
        return;
      }
      released = true;
      try { fs.unlinkSync(recordPath); } catch { /* best-effort */ }
    };
    child.once('exit', removeWhenGroupIsGone);
    child.once('close', removeWhenGroupIsGone);
  }
  return { child, processGroupId, promptDeliveredAtSpawn: Boolean(staged) };
}

// porta parcial de apps/daemon/src/runtimes/agent-process.ts:470.
/** OD154: remove abandoned prompt staging and return validated process records.
 * Process termination is injected so callers can apply platform identity checks.
 */
export async function reapLeftoverAgentProcesses({
  runsLogDir,
  daemonStartedAtMs = DAEMON_PROCESS_STARTED_AT_MS,
  termGraceMs = 2000,
  killGraceMs = 1000,
  terminateVerifiedProcess = null,
  probes = {},
}) {
  const result = { reaped: [], skipped: [], stagedPromptsRemoved: 0 };
  let runEntries;
  try {
    runEntries = await fs.promises.readdir(runsLogDir, { withFileTypes: true });
  } catch {
    return result;
  }
  const terminations = [];
  for (const runEntry of runEntries) {
    if (!runEntry.isDirectory()) continue;
    const runDir = path.join(runsLogDir, runEntry.name);
    const names = await fs.promises.readdir(runDir).catch(() => []);
    for (const name of names) {
      const filePath = path.join(runDir, name);
      if (name.startsWith(promptPrefix) && name.endsWith('.prompt')) {
        const stat = await fs.promises.stat(filePath).catch(() => null);
        if (stat && stat.mtimeMs < daemonStartedAtMs) {
          await fs.promises.unlink(filePath).catch(() => {});
          result.stagedPromptsRemoved += 1;
        }
        continue;
      }
      if (!name.startsWith(processRecordPrefix) || !name.endsWith(processRecordSuffix)) continue;
      const record = readAgentProcessRecord(filePath);
      if (!record) {
        await fs.promises.unlink(filePath).catch(() => {});
        continue;
      }
      const verdict = await classifyLeftoverAgentRecord(record, {
        ...processIdentityProbes(),
        ...probes,
      });
      if (verdict !== 'reap') {
        result.skipped.push({ runId: record.runId, pid: record.pid, verdict });
        if (verdict === 'gone' || verdict === 'identity_mismatch') {
          await fs.promises.unlink(filePath).catch(() => {});
        }
        continue;
      }
      terminations.push((async () => {
        let outcome;
        try {
          const terminate = terminateVerifiedProcess || terminateProcessGroupSafely;
          outcome = await terminate(record, { termGraceMs, killGraceMs });
        } catch (error) {
          outcome = { forced: false, survived: true };
          console.warn('[agent-process] could not terminate leftover agent', {
            runId: record.runId,
            pid: record.pid,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        result.reaped.push({
          runId: record.runId,
          pid: record.pid,
          processGroupId: record.processGroupId ?? null,
          forced: Boolean(outcome?.forced),
          survived: Boolean(outcome?.survived),
        });
        if (!outcome?.survived) await fs.promises.unlink(filePath).catch(() => {});
      })());
    }
  }
  await Promise.all(terminations);
  return result;
}

function readAgentProcessRecord(filePath) {
  try {
    const value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!isValidAgentProcessRecord(value)) return null;
    return value;
  } catch {
    return null;
  }
}

function processIdentityProbes() {
  return {
    isAlive: (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (error) {
        return error?.code === 'EPERM';
      }
    },
    readIdentities: readProcessIdentities,
  };
}

async function readProcessIdentities(pids) {
  const wanted = [...new Set(pids.filter((pid) => Number.isSafeInteger(pid) && pid > 0))];
  if (wanted.length === 0) return new Map();
  if (process.platform === 'linux') return readLinuxProcessIdentities(wanted);
  if (process.platform === 'win32') return readWindowsProcessIdentities(wanted);
  return readPosixProcessIdentities(wanted);
}

async function readLinuxProcessIdentities(pids) {
  const bootTime = await readLinuxBootTime();
  const identities = new Map();
  for (const pid of pids) {
    const identity = await readLinuxProcessIdentity(pid, bootTime);
    if (identity) identities.set(pid, identity);
  }
  return identities;
}

async function readPosixProcessIdentities(pids) {
  const stdout = await executeFile('ps', [
    '-o', 'pid=,ppid=,pgid=,lstart=,command=', '-p', pids.join(','),
  ], { ...process.env, LC_ALL: 'C' });
  const identities = new Map();
  for (const line of stdout.split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/, 11);
    if (fields.length < 9 || !/^\d+$/.test(fields[0])) continue;
    const startedAtMs = parsePsStartTime(fields[4], fields[5], fields[6], fields[7]);
    const pid = Number(fields[0]);
    if (!pids.includes(pid) || !Number.isFinite(startedAtMs)) continue;
    identities.set(pid, {
      pid,
      ppid: Number(fields[1]),
      processGroupId: Number(fields[2]),
      startedAtMs,
      startedAtResolutionMs: 1000,
      command: fields.slice(8).join(' '),
    });
  }
  return identities;
}

function parsePsStartTime(monthName, day, time, year) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months.indexOf(monthName);
  if (month < 0) return Number.NaN;
  const [hour, minute, second] = time.split(':').map(Number);
  return new Date(Number(year), month, Number(day), hour, minute, second).getTime();
}

async function readWindowsProcessIdentities(pids) {
  const filter = pids.map((pid) => `ProcessId = ${pid}`).join(' OR ');
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `$items = @(Get-CimInstance Win32_Process -Filter '${filter}')`,
    "$items | Select-Object @{Name='pid';Expression={[int]$_.ProcessId}},",
    "@{Name='ppid';Expression={[int]$_.ParentProcessId}},",
    "@{Name='startedAtMs';Expression={([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()}},",
    "@{Name='command';Expression={$_.CommandLine}} | ConvertTo-Json -Compress",
  ].join(' ');
  const stdout = await executeFile('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command', script,
  ], semPsModulePath());
  const parsed = stdout.trim() ? JSON.parse(stdout) : [];
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const identities = new Map();
  for (const row of rows) {
    const pid = Number(row.pid);
    const startedAtMs = Number(row.startedAtMs);
    if (!pids.includes(pid) || !Number.isFinite(startedAtMs) || startedAtMs <= 0) continue;
    identities.set(pid, {
      pid,
      ppid: Number(row.ppid),
      processGroupId: null,
      startedAtMs,
      startedAtResolutionMs: 1,
      command: String(row.command || ''),
    });
  }
  return identities;
}

function executeFile(command, args, env = process.env) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { encoding: 'utf8', env, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error || (command === 'ps' && error.code === 1 && !stderr.trim())) {
        resolve(stdout);
      } else {
        reject(error);
      }
    });
  });
}

async function readLinuxBootTime() {
  if (process.platform !== 'linux') return null;
  const stat = await fs.promises.readFile('/proc/stat', 'utf8');
  const line = stat.split('\n').find((entry) => entry.startsWith('btime '));
  return line ? Number(line.slice(6)) * 1000 : null;
}

async function readLinuxProcessIdentity(pid, bootTimeMs) {
  if (process.platform !== 'linux' || !Number.isFinite(bootTimeMs)) return null;
  try {
    const raw = await fs.promises.readFile(`/proc/${pid}/stat`, 'utf8');
    const closing = raw.lastIndexOf(')');
    const fields = raw.slice(closing + 2).trim().split(/\s+/);
    const processGroupId = Number(fields[2]);
    const startTicks = Number(fields[19]);
    if (!Number.isFinite(processGroupId) || !Number.isFinite(startTicks)) return null;
    return {
      pid,
      processGroupId,
      startedAtMs: bootTimeMs + startTicks * 10,
      startedAtResolutionMs: 10,
    };
  } catch {
    return null;
  }
}

async function terminateProcessGroupSafely(record, { termGraceMs, killGraceMs }) {
  const groupId = process.platform !== 'win32' ? record.processGroupId : null;
  const target = groupId || record.pid;
  const signalTarget = groupId ? -groupId : record.pid;
  const alive = () => {
    try {
      process.kill(signalTarget, 0);
      return true;
    } catch (error) {
      return error?.code === 'EPERM';
    }
  };
  try {
    process.kill(signalTarget, 'SIGTERM');
  } catch (error) {
    if (error?.code === 'ESRCH') {
      return { verified: true, forced: false, survived: false };
    }
    throw error;
  }
  if (await waitForProcessExit(alive, termGraceMs)) {
    return { verified: true, forced: false, survived: false };
  }
  try {
    process.kill(signalTarget, 'SIGKILL');
  } catch (error) {
    if (error?.code === 'ESRCH') {
      return { verified: true, forced: true, survived: false };
    }
    throw error;
  }
  const exited = await waitForProcessExit(alive, killGraceMs);
  return { verified: true, forced: true, survived: !exited, pid: record.pid, target };
}

async function waitForProcessExit(isAlive, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (isAlive() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return !isAlive();
}

function isValidAgentProcessRecord(record) {
  return Boolean(record
    && record.schemaVersion === 1
    && typeof record.runId === 'string'
    && Number.isSafeInteger(record.pid)
    && Number.isSafeInteger(record.ownerPid)
    && typeof record.spawnedAtMs === 'number'
    && typeof record.spawnReturnedAtMs === 'number'
    && typeof record.ownerStartedAtMs === 'number');
}

// porta de apps/daemon/src/runtimes/agent-process.ts:348-425.
export async function classifyLeftoverAgentRecord(record, probes = {}) {
  const selfPid = probes.selfPid ?? process.pid;
  const selfStartedAtMs = probes.selfStartedAtMs ?? DAEMON_PROCESS_STARTED_AT_MS;
  const isAlive = probes.isAlive || ((pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  });
  const readIdentities = probes.readIdentities || (async () => new Map());
  const withinWindow = (identity, start, end, tolerance = 2000) => (
    identity && typeof identity.startedAtMs === 'number'
      && identity.startedAtMs >= start - (tolerance + (identity.startedAtResolutionMs || 0))
      && identity.startedAtMs <= end + tolerance
  );
  if (record.ownerPid === selfPid
    && Math.abs(record.ownerStartedAtMs - selfStartedAtMs) <= 10000) return 'own';

  const ownerAlive = record.ownerPid !== selfPid && isAlive(record.ownerPid);
  const agentAlive = isAlive(record.pid);
  if (!ownerAlive && !agentAlive) return 'gone';
  let identities;
  try {
    identities = await readIdentities([
      ...(ownerAlive ? [record.ownerPid] : []),
      ...(agentAlive ? [record.pid] : []),
    ]);
  } catch {
    return 'unverifiable';
  }
  if (ownerAlive) {
    const owner = identities.get(record.ownerPid);
    if (!owner) return 'unverifiable';
    if (withinWindow(owner, record.ownerStartedAtMs, record.ownerStartedAtMs, 10000)) {
      return 'owner_alive';
    }
  }
  if (!agentAlive) return 'gone';
  const agent = identities.get(record.pid);
  if (!agent) return 'unverifiable';
  if (!withinWindow(agent, record.spawnedAtMs, record.spawnReturnedAtMs)) {
    return 'identity_mismatch';
  }
  if (process.platform !== 'win32' && record.processGroupId != null
    && agent.processGroupId !== record.processGroupId) return 'identity_mismatch';
  return 'reap';
}

export function classificarRegistroOrfao(registro, vivos = new Set()) {
  if (!registro || !Number.isInteger(registro.pid)) {
    return { estado: 'invalido', recuperavel: false };
  }
  if (vivos.has(registro.pid)) return { estado: 'ativo', recuperavel: false };
  if (registro.estado === 'running' || registro.estado === 'starting') {
    return { estado: 'órfão', recuperavel: true };
  }
  return { estado: registro.estado || 'encerrado', recuperavel: false };
}

export function colherProcessosOrfaos(registros, verificarPid = () => false) {
  return (registros || []).map((registro) => ({
    ...registro,
    classificacao: classificarRegistroOrfao(
      registro,
      verificarPid(registro.pid) ? new Set([registro.pid]) : new Set(),
    ),
  }));
}

export function resolverAgente({ agente, binarios = {}, argumentos = [], env = {}, cwd, raizProjeto }) {
  const definition = typeof agente === 'string' ? getAgentDefinition(agente) : agente;
  if (!definition?.bin || !definition.id) throw new Error('Agente não registrado.');
  const projectCwd = resolveAgentCwd(raizProjeto || cwd || process.cwd(), cwd || raizProjeto);
  const launch = resolveAgentLaunch(definition, {
    ...env,
    [`${definition.id.toUpperCase()}_BIN`]: binarios[definition.id] || env[`${definition.id.toUpperCase()}_BIN`],
  });
  return {
    id: definition.id,
    bin: launch.launchPath || definition.bin,
    args: [...(definition.args || []), ...argumentos.map(String)],
    cwd: projectCwd,
    env: filterEnvironment(env),
    protocolo: definition.protocol || 'plain',
    childPathPrepend: launch.childPathPrepend,
  };
}

export async function aplicarEnvLancamento(lancamento, { envBase = process.env, cofre, credenciais = [] } = {}) {
  const environment = { ...filterEnvironment(envBase), ...filterEnvironment(lancamento.env) };
  for (const name of credenciais) {
    const credential = await cofre?.obter?.(name);
    const envName = credential?.env || name;
    if (credential?.valor && validEnvName.test(envName)) environment[envName] = credential.valor;
  }
  return environment;
}

export function abrirPromptCompletoComoStdin(runDir, prompt) {
  if (typeof runDir === 'string') return openCompletePromptAsStdin(runDir, prompt);
  return new Promise((resolve, reject) => {
    runDir.stdin.once('error', reject);
    runDir.stdin.end(prompt, 'utf8', resolve);
  });
}

export function criarGerenciadorRuntimes({ spawn = spawnNode, cofre, envBase = process.env, harnessChamar } = {}) {
  const runs = new Map();
  async function iniciar({ agente, projeto, prompt, ferramentas = [], argumentos = [], credenciais = [] }) {
    if (!projeto?.dir || !path.isAbsolute(projeto.dir)) throw new Error('Projeto sem diretório absoluto.');
    const toolToken = randomUUID();
    const launch = resolverAgente({ agente, raizProjeto: projeto.dir, argumentos });
    const env = await aplicarEnvLancamento(launch, { envBase, cofre, credenciais });
    const process = spawn(launch.bin, launch.args, {
      cwd: launch.cwd,
      env: { ...env, KOEMA_TOOL_TOKEN: toolToken, KOEMA_TOOLS: JSON.stringify(ferramentas) },
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const id = randomUUID();
    const run = {
      id,
      process,
      agent: launch.id,
      project: projeto.id,
      cwd: launch.cwd,
      toolToken,
      allowedTools: new Set(ferramentas),
      status: 'running',
      stdout: '',
      stderr: '',
    };
    runs.set(id, run);
    process.stdout?.on('data', (chunk) => { run.stdout += chunk.toString(); });
    process.stderr?.on('data', (chunk) => { run.stderr += chunk.toString(); });
    process.once('error', (error) => { run.status = 'failed'; run.stderr = error.message; });
    process.once('exit', (code, signal) => {
      run.status = code === 0 ? 'completed' : 'failed';
      run.exitCode = code;
      run.signal = signal;
    });
    await new Promise((resolve, reject) => {
      process.stdin.once('error', reject);
      process.stdin.end(prompt, 'utf8', resolve);
    });
    return { id, estado: run.status };
  }
  function publicRun(id) {
    const run = runs.get(id);
    if (!run) return null;
    const { process: child, toolToken, allowedTools, ...safe } = run;
    return { ...safe, tokenFerramentas: '[por corrida; oculto]' };
  }
  return {
    iniciar,
    obter: publicRun,
    async chamarFerramenta({ corrida, token, ferramenta, argumentos = {} }) {
      const run = runs.get(corrida);
      if (!run || run.status !== 'running') throw new Error('corrida indisponível');
      if (!token || token !== run.toolToken) throw new Error('token de ferramenta inválido');
      if (!run.allowedTools.has(ferramenta)) throw new Error('ferramenta fora da lista permitida');
      if (typeof harnessChamar !== 'function') throw new Error('harness não conectado; ferramenta recusada');
      return harnessChamar({ projeto: run.project, servidor: 'estudio', ferramenta, argumentos });
    },
    cancelar(id) {
      const run = runs.get(id);
      if (!run) return false;
      run.process.kill('SIGTERM');
      run.status = 'cancelled';
      return true;
    },
    listar() { return [...runs.keys()].map(publicRun); },
    classificarOrfaos: colherProcessosOrfaos,
  };
}
