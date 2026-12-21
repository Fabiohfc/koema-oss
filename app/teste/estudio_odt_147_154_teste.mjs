import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AGENT_DEFS,
  applyAgentLaunchEnv,
  classifyLeftoverAgentRecord,
  createAgentRuntimeEnv,
  execAgentFile,
  openCompletePromptAsStdin,
  reapLeftoverAgentProcesses,
  readLocalAgentProfileDefs,
  resolveAgentCwd,
  resolveAgentLaunch,
  resolveOpenDesignNodeBin,
  spawnEnvForAgent,
  spawnAgentProcess,
  createOpenDesignToolEnv,
  createAgentRuntimeToolPrompt,
  validateAgentDefinitions,
} from '../servidor/estudio/runtimes/index.mjs';

const temporaryDirectory = () => fs.mkdtempSync(path.join(os.tmpdir(), 'odt-147-154-'));

function withPlatform(platform, callback) {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...descriptor, value: platform });
  try {
    return callback();
  } finally {
    Object.defineProperty(process, 'platform', descriptor);
  }
}

// porta de apps/daemon/tests/runtimes/agent-runtime-env.test.ts:87-234
test('OD147 · ambiente injeta token por corrida e remove o token amplo do daemon', () => {
  const base = { Path: `/usr/bin${path.delimiter}/bin`, OD_API_TOKEN: 'broad' };
  let inheritedBase;
  const env = createAgentRuntimeEnv(
    base,
    'http://127.0.0.1:7456',
    { token: 'run-token' },
    '/opt/node/bin/node',
    (input) => {
      inheritedBase = input;
      return { OD_OPAQUE_CLIENT_CAPABILITY: 'capability' };
    },
  );
  assert.equal(inheritedBase, base);
  assert.equal(env.OD_DAEMON_URL, 'http://127.0.0.1:7456');
  assert.equal(env.OD_TOOL_TOKEN, 'run-token');
  assert.equal(env.OD_API_TOKEN, undefined);
  assert.equal(env.Path, `/opt/node/bin${path.delimiter}/usr/bin${path.delimiter}/bin`);
  assert.equal(env.PATH, undefined);
  assert.equal(env.OD_OPAQUE_CLIENT_CAPABILITY, 'capability');
});

test('OD147 · ambiente sem concessão limpa token antigo e deduplica diretório Node', () => {
  const env = createAgentRuntimeEnv(
    { PATH: `/opt/node/bin${path.delimiter}/usr/bin`, OD_TOOL_TOKEN: 'stale' },
    '',
    null,
    '/opt/node/bin/node',
  );
  assert.equal(env.OD_TOOL_TOKEN, undefined);
  assert.equal(env.PATH, `/opt/node/bin${path.delimiter}/usr/bin`);
});

test('OD147 · PATHEXT não Windows fica intocado', () => {
  const env = withPlatform('linux', () => createAgentRuntimeEnv({ PATHEXT: '.CPL' }));
  assert.equal(env.PATHEXT, '.CPL');
});

test('OD147 · PATHEXT Windows inválido recebe extensões executáveis padrão', () => {
  const env = withPlatform('win32', () => createAgentRuntimeEnv({ PATHEXT: '.CPL' }));
  assert.equal(env.PATHEXT, '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC');
});

test('OD147 · PATHEXT Windows válido é preservado', () => {
  const env = withPlatform('win32', () => createAgentRuntimeEnv({ PATHEXT: '.CUSTOM;.EXE;.CMD' }));
  assert.equal(env.PATHEXT, '.CUSTOM;.EXE;.CMD');
});

test('OD147 · PATHEXT conserva a capitalização da chave Windows herdada', () => {
  const env = withPlatform('win32', () => createAgentRuntimeEnv({ pathext: '.CPL' }));
  assert.match(env.pathext, /\.exe/i);
  assert.equal(env.PATHEXT, undefined);
});

test('OD147 · ambiente fixa o diretório de dados do processo', () => {
  const previous = process.env.OD_DATA_DIR;
  process.env.OD_DATA_DIR = '/tmp/koema-data';
  try {
    const env = createAgentRuntimeEnv({ PATH: '/bin' });
    assert.equal(env.OD_DATA_DIR, '/tmp/koema-data');
  } finally {
    if (previous === undefined) delete process.env.OD_DATA_DIR;
    else process.env.OD_DATA_DIR = previous;
  }
});

test('OD147 · ambiente não herda OD_DATA_DIR obsoleto do agente', (t) => {
  const previous = process.env.OD_DATA_DIR;
  process.env.OD_DATA_DIR = '/daemon/data';
  t.after(() => {
    if (previous === undefined) delete process.env.OD_DATA_DIR;
    else process.env.OD_DATA_DIR = previous;
  });
  const environment = createAgentRuntimeEnv({
    PATH: '/bin',
    OD_DATA_DIR: '/stale/agent/data',
  });
  assert.equal(environment.OD_DATA_DIR, '/daemon/data');
});

test('OD147 · remove token amplo mesmo quando a chave veio em caixa mista', () => {
  const env = createAgentRuntimeEnv({
    PATH: '/bin',
    Od_Api_Token: 'broad-token',
  }, 'http://127.0.0.1:7456', { token: 'run-token' });
  assert.equal(env.OD_TOOL_TOKEN, 'run-token');
  assert.equal(Object.keys(env).some((key) => key.toUpperCase() === 'OD_API_TOKEN'), false);
});

test('OD147 · preserva HTTP_PROXY e NO_PROXY sem fabricar no_proxy', () => {
  const env = createAgentRuntimeEnv({
    PATH: '/bin',
    HTTP_PROXY: 'http://127.0.0.1:9',
    NO_PROXY: '',
  }, 'http://127.0.0.1:7456', { token: 'run-token' });
  assert.equal(env.HTTP_PROXY, 'http://127.0.0.1:9');
  assert.equal(env.NO_PROXY, '');
  assert.equal(env.no_proxy, undefined);
});

test('OD147 · ambiente de mídia mantém OD_DATA_DIR canônico sobre configuração obsoleta', () => {
  const previous = process.env.OD_DATA_DIR;
  process.env.OD_DATA_DIR = '/daemon/data';
  try {
    const runtimeEnv = createAgentRuntimeEnv(
      { PATH: '/bin', OD_DATA_DIR: '/stale/process/data' },
      'http://127.0.0.1:7456',
      null,
      '/opt/node/bin/node',
    );
    const agentEnv = spawnEnvForAgent('amr', runtimeEnv, {
      OD_DATA_DIR: '/configured/stale',
    });
    const toolEnv = createOpenDesignToolEnv({
      daemonUrl: 'http://127.0.0.1:7456',
      hyperFramesBin: '/tools/hyperframes.mjs',
      projectDir: '/tmp/project',
      projectId: 'project-1',
    });
    const childEnv = { ...agentEnv, ...toolEnv };
    assert.equal(childEnv.OD_DATA_DIR, '/daemon/data');
    assert.equal(childEnv.OPENCODE_TEST_HOME, path.join('/daemon/data', 'amr', 'opencode-home'));
    assert.equal(childEnv.OD_PROJECT_ID, 'project-1');
    assert.equal(childEnv.OD_PROJECT_DIR, path.resolve('/tmp/project'));
    assert.equal(childEnv.OD_HYPERFRAMES_BIN, '/tools/hyperframes.mjs');
  } finally {
    if (previous === undefined) delete process.env.OD_DATA_DIR;
    else process.env.OD_DATA_DIR = previous;
  }
});

test('OD147 · Codex recebe raiz de rollouts padrão', () => {
  const defaultEnv = spawnEnvForAgent('codex', { PATH: '/bin' });
  assert.equal(defaultEnv.CODEX_HOME, path.join(os.homedir(), '.codex'));
});

test('OD147 · Codex preserva raiz de rollouts explicitamente configurada', () => {
  const configuredEnv = spawnEnvForAgent('codex', {
    PATH: '/bin',
    CODEX_HOME: '/custom/codex',
  });
  assert.equal(configuredEnv.CODEX_HOME, '/custom/codex');
});

test('OD147 · prompt de ferramentas explica uso seguro do token sem revelar o valor', () => {
  const prompt = createAgentRuntimeToolPrompt('http://127.0.0.1:7456', {
    token: 'secret-run-token',
  });
  assert.match(prompt, /Daemon URL: `http:\/\/127\.0\.0\.1:7456`/);
  assert.match(prompt, /OD_TOOL_TOKEN.*do not print, persist, or override it/);
  assert.doesNotMatch(prompt, /secret-run-token/);
});

test('OD147 · prompt de ferramentas sem concessão não revela token interno', () => {
  const noGrant = createAgentRuntimeToolPrompt('http://127.0.0.1:7456', null);
  assert.match(noGrant, /OD_TOOL_TOKEN.*not available/);
  assert.doesNotMatch(noGrant, /Bearer/);
});

test('OD147 · resolveOpenDesignNodeBin prefere configuração e runtime empacotado', () => {
  assert.equal(resolveOpenDesignNodeBin({
    env: { OD_NODE_BIN: 'C:\\Open Design\\bin\\node.exe' },
    execPath: 'desktop.exe',
    platform: 'win32',
    resourceRoot: null,
  }), 'C:\\Open Design\\bin\\node.exe');
  assert.equal(resolveOpenDesignNodeBin({
    env: {},
    execPath: 'desktop.exe',
    platform: 'win32',
    resourceRoot: 'C:\\Open Design\\resources\\open-design',
    exists: (candidate) => candidate.endsWith('\\bin\\node.exe'),
  }), 'C:\\Open Design\\resources\\open-design\\bin\\node.exe');
  assert.equal(resolveOpenDesignNodeBin({
    env: {},
    execPath: 'node',
    platform: 'linux',
    resourceRoot: null,
    exists: () => false,
  }), 'node');
});

test('OD147 · ferramentas fixam contexto stock e workspace e limpam identidade ambiente', () => {
  const scoped = createOpenDesignToolEnv({
    daemonUrl: 'http://localhost:7456',
    projectId: 'project-a',
    runId: 'run-a',
    conversationId: 'conversation-a',
    analyticsContext: { deviceId: 'device-a', sessionId: 'analytics-a' },
    workspaceScope: {
      projectId: 'project-a',
      workspaceId: 'workspace-a',
      workspaceMemberId: 'member-a',
    },
  });
  assert.equal(scoped.OD_STOCK_RUN_ID, 'run-a');
  assert.equal(scoped.OD_STOCK_SESSION_ID, 'conversation-a');
  assert.equal(scoped.OD_STOCK_ANALYTICS_DEVICE_ID, 'device-a');
  assert.equal(scoped.OD_STOCK_ANALYTICS_SESSION_ID, 'analytics-a');
  assert.equal(scoped.OD_STOCK_ANALYTICS_CLIENT_TYPE, '');
  assert.equal(scoped.OD_STOCK_ANALYTICS_LOCALE, '');
  assert.equal(scoped.OD_WORKSPACE_ID, 'workspace-a');
  assert.equal(scoped.OD_WORKSPACE_MEMBER_ID, 'member-a');
  const standalone = createOpenDesignToolEnv({
    daemonUrl: 'http://localhost:7456',
    projectId: 'unbound',
  });
  assert.equal(standalone.OD_STOCK_RUN_ID, '');
  assert.equal(standalone.OD_STOCK_ANALYTICS_DEVICE_ID, '');
  assert.equal(standalone.OD_WORKSPACE_ID, '');
  assert.equal(standalone.OD_WORKSPACE_MEMBER_ID, '');
  const historical = createOpenDesignToolEnv({
    daemonUrl: 'http://localhost:7456',
    projectId: 'project-a',
    workspaceScope: {
      projectId: 'project-a',
      workspaceId: 'workspace-a',
    },
  });
  assert.equal(historical.OD_WORKSPACE_ID, 'workspace-a');
  assert.equal(historical.OD_WORKSPACE_MEMBER_ID, '');
});

// porta de apps/daemon/tests/runtimes/exec-agent-cwd.test.ts:33-43;
// a regra da onda fixa cwd de execução na raiz do projeto.
test('OD148 · cwd de execução é a raiz absoluta do projeto', () => {
  assert.equal(resolveAgentCwd('/tmp/project'), path.resolve('/tmp/project'));
  assert.equal(resolveAgentCwd('/tmp/project/../project'), path.resolve('/tmp/project'));
  assert.throws(() => resolveAgentCwd('relative'), /absoluto/);
  assert.throws(() => resolveAgentCwd('/tmp/project', '/tmp'), /cwd/);
});

// porta de apps/daemon/tests/runtimes/exec-agent-cwd.test.ts:23-62.
test('OD148 · probes usam cwd neutro, aceitam cwd explícito e encerram no timeout', async () => {
  const directory = temporaryDirectory();
  const calls = [];
  const fakeExecFile = (command, args, options, callback) => {
    calls.push({ command, args, options });
    if (options.timeout) callback(new Error('killed after timeout'), '', '');
    else callback(null, options.cwd, '');
  };
  try {
    const neutral = await execAgentFile(process.execPath, [
      '-e', 'process.stdout.write(process.cwd())',
    ], {}, fakeExecFile);
    assert.equal(neutral.stdout, os.tmpdir());

    const explicit = await execAgentFile(process.execPath, [
      '-e', 'process.stdout.write(process.cwd())',
    ], { cwd: directory }, fakeExecFile);
    assert.equal(explicit.stdout, directory);

    const startedAt = Date.now();
    await assert.rejects(execAgentFile(process.execPath, ['-e', 'hang'], {
      timeout: 750,
    }, fakeExecFile));
    assert.ok(Date.now() - startedAt < 10_000);
    assert.equal(calls[0].options.killSignal, 'SIGKILL');
    assert.equal(calls[1].options.cwd, directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }

  const startedAt = Date.now();
  await assert.rejects(execAgentFile(process.execPath, [
    '-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)",
  ], { timeout: 750 }));
  assert.ok(Date.now() - startedAt < 10_000);
});

// porta de apps/daemon/tests/runtimes/registry-and-args.test.ts:9-12.
test('OD149 · AGENT_DEFS não duplica ids e lookup desconhecido fica ausente', () => {
  assert.equal(validateAgentDefinitions(), true);
  assert.throws(
    () => validateAgentDefinitions([{ id: 'same' }, { id: 'same' }]),
    /Duplicate agent definition id/,
  );
  assert.equal(new Set(AGENT_DEFS.map((agent) => agent.id)).size, AGENT_DEFS.length);
});

// porta de apps/daemon/tests/runtimes/launch.test.ts:22-86.
test('OD150 · resolveAgentLaunch escolhe binário configurado e resolve pelo PATH', (t) => {
  const directory = temporaryDirectory();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const binary = path.join(directory, 'fake-agent');
  fs.writeFileSync(binary, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const launch = resolveAgentLaunch({ id: 'fake', bin: 'fake-agent' }, { PATH: directory });
  assert.equal(launch.selectedPath, binary);
  assert.equal(launch.launchPath, binary);
  assert.deepEqual(launch.childPathPrepend, [directory]);
  assert.equal(resolveAgentLaunch('claude', { CLAUDE_BIN: '/custom/claude' }).launchPath,
    '/custom/claude');
});

// porta de apps/daemon/tests/runtimes/registry-and-args.test.ts:9-112.
test('OD149 · perfis locais herdam adaptador, modelos e argumentos sem env inválido', (t) => {
  const directory = temporaryDirectory();
  const config = path.join(directory, 'agents.local.json');
  const previous = process.env.OD_AGENT_PROFILES_CONFIG;
  fs.writeFileSync(config, JSON.stringify({ agents: [{
    id: 'local-claude',
    name: 'Local Claude',
    baseAgent: 'claude',
    bin: 'local-claude',
    args: ['run'],
    versionArgs: ['--version'],
    helpArgs: ['--help'],
    defaultModel: 'model-a',
    models: [{ id: 'model-a' }, { id: 'model-b' }],
    env: { ROUTE: 'design', RETRIES: 2, 'BAD-NAME': 'ignored' },
  }] }));
  process.env.OD_AGENT_PROFILES_CONFIG = config;
  t.after(() => {
    if (previous === undefined) delete process.env.OD_AGENT_PROFILES_CONFIG;
    else process.env.OD_AGENT_PROFILES_CONFIG = previous;
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const [profile] = readLocalAgentProfileDefs(AGENT_DEFS);
  assert.equal(profile.id, 'local-claude');
  assert.equal(profile.bin, 'local-claude');
  assert.equal(profile.promptViaStdin, true);
  assert.deepEqual(profile.versionArgs, ['--version']);
  assert.deepEqual(profile.helpArgs, ['--help']);
  assert.deepEqual(profile.fallbackModels.map((model) => model.id), [
    'default', 'model-a', 'model-b',
  ]);
  assert.deepEqual(profile.env, { ROUTE: 'design', RETRIES: '2' });
  const defaultArgs = profile.buildArgs('', [], [], {});
  assert.deepEqual(defaultArgs.slice(0, 2), ['run', '-p']);
  assert.equal(defaultArgs[defaultArgs.indexOf('--model') + 1], 'model-a');
  const explicitArgs = profile.buildArgs('', [], [], { model: 'model-b' });
  assert.equal(explicitArgs[explicitArgs.indexOf('--model') + 1], 'model-b');
});

test('OD149 · perfis locais rejeitam ids inválidos, duplicados e adaptadores desconhecidos', (t) => {
  const directory = temporaryDirectory();
  const config = path.join(directory, 'agents.local.json');
  const previous = process.env.OD_AGENT_PROFILES_CONFIG;
  fs.writeFileSync(config, JSON.stringify({ agents: [
    { id: 'claude', bin: 'duplicate' },
    { id: 'bad id', bin: 'bad' },
    { id: 'bad-base', baseAgent: 'missing', bin: 'bad' },
    { id: 'valid', bin: 'valid' },
  ] }));
  process.env.OD_AGENT_PROFILES_CONFIG = config;
  t.after(() => {
    if (previous === undefined) delete process.env.OD_AGENT_PROFILES_CONFIG;
    else process.env.OD_AGENT_PROFILES_CONFIG = previous;
    fs.rmSync(directory, { recursive: true, force: true });
  });
  assert.deepEqual(readLocalAgentProfileDefs(AGENT_DEFS).map((agent) => agent.id), ['valid']);
});

test('OD149 · sandbox ignora perfis do host e usa somente o perfil isolado', (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const old = {
    sandbox: process.env.OD_SANDBOX_MODE,
    data: process.env.OD_DATA_DIR,
    profiles: process.env.OD_AGENT_PROFILES_CONFIG,
  };
  t.after(() => {
    if (old.sandbox === undefined) delete process.env.OD_SANDBOX_MODE;
    else process.env.OD_SANDBOX_MODE = old.sandbox;
    if (old.data === undefined) delete process.env.OD_DATA_DIR;
    else process.env.OD_DATA_DIR = old.data;
    if (old.profiles === undefined) delete process.env.OD_AGENT_PROFILES_CONFIG;
    else process.env.OD_AGENT_PROFILES_CONFIG = old.profiles;
  });

  const hostConfig = path.join(root, 'host-agents.json');
  fs.writeFileSync(hostConfig, JSON.stringify({ agents: [{ id: 'host-profile' }] }));
  process.env.OD_SANDBOX_MODE = '1';
  delete process.env.OD_DATA_DIR;
  process.env.OD_AGENT_PROFILES_CONFIG = hostConfig;
  assert.deepEqual(readLocalAgentProfileDefs(), []);
  process.env.OD_SANDBOX_MODE = 'maybe';
  assert.throws(() => readLocalAgentProfileDefs(), /OD_SANDBOX_MODE/);
  process.env.OD_SANDBOX_MODE = '1';

  const sandboxConfig = path.join(
    root,
    'sandbox',
    'agent-home',
    '.open-design',
    'agents.local.json',
  );
  fs.mkdirSync(path.dirname(sandboxConfig), { recursive: true });
  fs.writeFileSync(sandboxConfig, JSON.stringify({ agents: [{ id: 'sandbox-profile' }] }));
  process.env.OD_DATA_DIR = root;
  assert.deepEqual(
    readLocalAgentProfileDefs().map((profile) => profile.id),
    ['sandbox-profile'],
  );
  const customSandboxConfig = path.join(root, 'sandbox', 'agent-home', 'custom.json');
  fs.writeFileSync(customSandboxConfig, JSON.stringify({ agents: [{ id: 'custom-sandbox' }] }));
  process.env.OD_AGENT_PROFILES_CONFIG = customSandboxConfig;
  assert.deepEqual(
    readLocalAgentProfileDefs().map((profile) => profile.id),
    ['custom-sandbox'],
  );
  process.env.OD_AGENT_PROFILES_CONFIG = hostConfig;
  assert.deepEqual(
    readLocalAgentProfileDefs().map((profile) => profile.id),
    ['sandbox-profile'],
  );
});

test('OD149 · perfil sem argumentos preserva identidade do probe do adaptador base', (t) => {
  const directory = temporaryDirectory();
  const config = path.join(directory, 'agents.local.json');
  const previous = process.env.OD_AGENT_PROFILES_CONFIG;
  fs.writeFileSync(config, JSON.stringify({ agents: [{ id: 'wrapped' }] }));
  process.env.OD_AGENT_PROFILES_CONFIG = config;
  t.after(() => {
    if (previous === undefined) delete process.env.OD_AGENT_PROFILES_CONFIG;
    else process.env.OD_AGENT_PROFILES_CONFIG = previous;
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = {
    id: 'claude',
    bin: 'claude',
    authProbe: { kind: 'session', classifierAgentId: 'claude' },
  };
  const [profile] = readLocalAgentProfileDefs([base]);
  assert.deepEqual(profile.authProbe, {
    kind: 'session',
    classifierAgentId: 'claude',
  });
});

// Casos AMR de amr-acp-integration.test.ts (OD149) portados fielmente em estudio_odt_149_amr_teste.mjs.

test('OD150 · resolveAgentLaunch encontra instalação nvm com PATH mínimo', (t) => {
  const home = temporaryDirectory();
  const directory = path.join(home, '.nvm', 'versions', 'node', '24.11.0', 'bin');
  const binary = path.join(directory, 'codex');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(binary, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const launch = resolveAgentLaunch('codex', {
    PATH: path.join(home, 'empty-path'),
    HOME: home,
    OD_AGENT_HOME: home,
  });
  assert.equal(launch.selectedPath, binary);
  assert.deepEqual(launch.childPathPrepend, [directory]);
  fs.rmSync(home, { recursive: true, force: true });
});

test('OD150 · resolveAgentLaunch encontra Vela empacotada fora do PATH', (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const binary = path.join(root, 'bin', 'vela');
  fs.mkdirSync(path.dirname(binary), { recursive: true });
  fs.writeFileSync(binary, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const launch = resolveAgentLaunch({ id: 'amr', bin: 'vela' }, {
    PATH: '',
    OD_RESOURCE_ROOT: root,
  });
  assert.equal(launch.launchPath, binary);
  assert.deepEqual(launch.childPathPrepend, [path.dirname(binary)]);
});

test('OD150 · resolveAgentLaunch prefere Codex nativo ao wrapper npm', (t) => {
  if (process.platform === 'win32') return;
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const wrapperDirectory = path.join(root, 'node_modules', '.bin');
  const wrapper = path.join(wrapperDirectory, 'codex');
  const nativeDirectory = path.join(
    root,
    'node_modules',
    '@openai',
    `codex-${process.platform}-${process.arch}`,
    'vendor',
    process.platform === 'darwin'
      ? process.arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin'
      : process.arch === 'arm64' ? 'aarch64-unknown-linux-musl' : 'x86_64-unknown-linux-musl',
    'codex',
  );
  const native = path.join(nativeDirectory, 'codex');
  const nativePathDir = path.join(path.dirname(nativeDirectory), 'path');
  fs.mkdirSync(wrapperDirectory, { recursive: true });
  fs.mkdirSync(nativeDirectory, { recursive: true });
  fs.mkdirSync(nativePathDir, { recursive: true });
  fs.writeFileSync(wrapper, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  fs.writeFileSync(native, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const launch = resolveAgentLaunch('codex', { PATH: wrapperDirectory });
  assert.equal(launch.selectedPath, wrapper);
  assert.equal(launch.launchPath, native);
  assert.deepEqual(launch.childPathPrepend, [
    wrapperDirectory,
    nativePathDir,
  ]);
});

// porta de apps/daemon/tests/runtimes/agent-process.test.ts:375-460.
test('OD155 · classifica processo próprio, dono ativo, PID reciclado e identidade incerta', async () => {
  const record = {
    schemaVersion: 1,
    runId: 'run-1',
    pid: 4001,
    processGroupId: process.platform === 'win32' ? null : 4001,
    spawnedAtMs: 1_000_000,
    spawnReturnedAtMs: 1_000_010,
    launchPath: '/bin/agent',
    ownerPid: 3001,
    ownerStartedAtMs: 900_000,
  };
  const identity = (pid, startedAtMs, processGroupId = pid) => ({
    pid,
    startedAtMs,
    startedAtResolutionMs: 1000,
    processGroupId: process.platform === 'win32' ? null : processGroupId,
  });
  const aliveAgent = { selfPid: 1, isAlive: (pid) => pid === 4001 };
  assert.equal(await classifyLeftoverAgentRecord(record, {
    ...aliveAgent,
    readIdentities: async () => new Map([[4001, identity(4001, 1_000_000)]]),
  }), 'reap');
  assert.equal(await classifyLeftoverAgentRecord(record, {
    ...aliveAgent,
    readIdentities: async () => new Map([[4001, identity(4001, 1_060_000)]]),
  }), 'identity_mismatch');
  if (process.platform !== 'win32') {
    assert.equal(await classifyLeftoverAgentRecord(record, {
      ...aliveAgent,
      readIdentities: async () => new Map([[4001, identity(4001, 1_000_000, 777)]]),
    }), 'identity_mismatch');
  }
  assert.equal(await classifyLeftoverAgentRecord(record, {
    selfPid: 3001,
    selfStartedAtMs: 900_000,
  }), 'own');
  assert.equal(await classifyLeftoverAgentRecord(record, {
    selfPid: 1,
    isAlive: () => true,
    readIdentities: async () => new Map([
      [3001, identity(3001, 900_000)], [4001, identity(4001, 1_000_000)],
    ]),
  }), 'owner_alive');
  assert.equal(await classifyLeftoverAgentRecord(record, {
    ...aliveAgent,
    readIdentities: async () => new Map(),
  }), 'unverifiable');
  assert.equal(await classifyLeftoverAgentRecord(record, {
    selfPid: 1,
    isAlive: () => false,
  }), 'gone');
});

test('OD151 · applyAgentLaunchEnv mantém ordem, deduplica e preserva chave Path', () => {
  const original = { Path: ['/usr/bin', '/opt/agent'].join(path.delimiter) };
  const result = applyAgentLaunchEnv(
    original,
    { childPathPrepend: ['/opt/agent'] },
    '/node/bin',
    ['/home/user/.bun/bin', '/usr/bin'],
  );
  assert.equal(result.PATH, undefined);
  assert.deepEqual(result.Path.split(path.delimiter), [
    '/node/bin', '/opt/agent', '/usr/bin', '/home/user/.bun/bin',
  ]);
  assert.equal(original.Path, ['/usr/bin', '/opt/agent'].join(path.delimiter));
});

// porta de apps/daemon/tests/runtimes/agent-runtime-env.test.ts:350-384.
test('OD151 · mantém o ambiente idêntico sem diretórios e acrescenta toolchains ao fim', () => {
  const original = { Path: '/usr/local/bin:/usr/bin', OTHER: 'value' };
  assert.equal(applyAgentLaunchEnv(original, { childPathPrepend: [] }, '', []), original);

  const extended = applyAgentLaunchEnv(
    { PATH: '/usr/bin:/bin' },
    { childPathPrepend: ['/opt/agent/bin'] },
    '/node/bin',
    ['/home/user/.bun/bin', '/usr/bin'],
  );
  assert.deepEqual(extended.PATH.split(path.delimiter), [
    '/node/bin', '/opt/agent/bin', '/usr/bin', '/bin', '/home/user/.bun/bin',
  ]);
});

test.skip(
  'OD151 · PATH Windows — motivo: requer runtime Windows; o caso portátil acima valida chave Path e deduplicação',
  () => {},
);

// porta de apps/daemon/tests/runtimes/agent-process.test.ts:224-269.
test('OD152 · spawnAgentProcess não usa shell e registra processo com cwd e argv', (t) => {
  const directory = temporaryDirectory();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const child = new EventEmitter();
  child.pid = 4321;
  let captured;
  const spawned = spawnAgentProcess({
    command: '/fake/agent',
    args: ['--print', 'value with spaces'],
    env: { PATH: '/bin' },
    cwd: directory,
    stdin: 'ignore',
    runDir: directory,
    runId: 'run-spawn',
  }, (command, args, options) => {
    captured = { command, args, options };
    return child;
  });
  assert.equal(captured.command, '/fake/agent');
  assert.deepEqual(captured.args, ['--print', 'value with spaces']);
  assert.equal(captured.options.cwd, directory);
  assert.equal(captured.options.shell, false);
  assert.equal(spawned.processGroupId, process.platform === 'win32' ? null : 4321);
  assert.equal(fs.existsSync(path.join(directory, 'agent-process-4321.json')), true);
});

test('OD152 · falha ao registrar encerra o processo e identifica o PID', (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const blocker = path.join(root, 'not-a-directory');
  fs.writeFileSync(blocker, '');
  const child = new EventEmitter();
  child.pid = 8765;
  child.kill = (signal) => {
    child.signal = signal;
    return true;
  };
  assert.throws(() => withPlatform('win32', () => spawnAgentProcess({
    command: '/fake/agent',
    args: [],
    env: {},
    cwd: root,
    stdin: 'ignore',
    runDir: path.join(blocker, 'run'),
    runId: 'run-unrecordable',
  }, () => child)), /could not record agent process 8765/);
  assert.equal(child.signal, 'SIGKILL');
});

// porta de apps/daemon/tests/runtimes/agent-process.test.ts:224-238.
test('OD153 · prompt fica privado, completo no descritor e é removido após spawn', (t) => {
  const directory = temporaryDirectory();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const prompt = `${'large prompt '.repeat(20_000)}end`;
  const staged = openCompletePromptAsStdin(directory, prompt);
  process.platform === 'win32' || assert.equal(fs.statSync(staged.filePath).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(staged.fd, 'utf8'), prompt);
  staged.releaseAfterSpawn();
  assert.equal(fs.existsSync(staged.filePath), false);
});

// porta de apps/daemon/tests/runtimes/agent-process.test.ts:355-394.
test('OD154 · remove prompt antigo e só apaga registro após término verificado', async (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runDir = path.join(root, 'runs', 'run-1');
  fs.mkdirSync(runDir, { recursive: true });
  const oldPrompt = path.join(runDir, 'agent-stdin-old.prompt');
  const newPrompt = path.join(runDir, 'agent-stdin-new.prompt');
  fs.writeFileSync(oldPrompt, 'old');
  fs.writeFileSync(newPrompt, 'new');
  const startedAt = Date.now();
  fs.utimesSync(oldPrompt, (startedAt - 60_000) / 1000, (startedAt - 60_000) / 1000);
  fs.utimesSync(newPrompt, (startedAt + 60_000) / 1000, (startedAt + 60_000) / 1000);
  const recordPath = path.join(runDir, 'agent-process-42.json');
  fs.writeFileSync(recordPath, JSON.stringify({
    schemaVersion: 1,
    runId: 'run-1',
    pid: 42,
    ownerPid: 1,
    spawnedAtMs: 100,
    spawnReturnedAtMs: 101,
    ownerStartedAtMs: 50,
  }));

  const result = await reapLeftoverAgentProcesses({
    runsLogDir: path.join(root, 'runs'),
    daemonStartedAtMs: startedAt,
    probes: {
      selfPid: 1,
      isAlive: (pid) => pid === 42,
      readIdentities: async () => new Map([[42, { startedAtMs: 100 }]]),
    },
    terminateVerifiedProcess: async () => ({ verified: true, survived: false, verdict: 'reaped' }),
  });
  assert.equal(result.stagedPromptsRemoved, 1);
  assert.equal(fs.existsSync(oldPrompt), false);
  assert.equal(fs.existsSync(newPrompt), true);
  assert.equal(fs.existsSync(recordPath), false);
  assert.equal(result.reaped[0].pid, 42);
});

test('OD154 · preserva o registro quando o grupo resiste ao encerramento', async (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runDir = path.join(root, 'runs', 'run-2');
  fs.mkdirSync(runDir, { recursive: true });
  const recordPath = path.join(runDir, 'agent-process-99.json');
  fs.writeFileSync(recordPath, JSON.stringify({
    schemaVersion: 1,
    runId: 'run-2',
    pid: 99,
    ownerPid: 1,
    spawnedAtMs: 100,
    spawnReturnedAtMs: 101,
    ownerStartedAtMs: 50,
  }));
  let called = false;
  const result = await reapLeftoverAgentProcesses({
    runsLogDir: path.join(root, 'runs'),
    probes: {
      selfPid: 1,
      isAlive: (pid) => pid === 99,
      readIdentities: async () => new Map([[99, { startedAtMs: 100 }]]),
    },
    terminateVerifiedProcess: async () => {
      called = true;
      return { verified: false, survived: true, verdict: 'identity_mismatch' };
    },
  });
  assert.equal(called, true);
  assert.deepEqual(result.reaped, [{
    runId: 'run-2',
    pid: 99,
    processGroupId: null,
    forced: false,
    survived: true,
  }]);
  assert.deepEqual(result.skipped, []);
  assert.equal(fs.existsSync(recordPath), true);
});

test('OD154 · descarta registro inválido sem tentar encerrar processo', async (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runDir = path.join(root, 'runs', 'run-malformed');
  fs.mkdirSync(runDir, { recursive: true });
  const recordPath = path.join(runDir, 'agent-process-77.json');
  fs.writeFileSync(recordPath, JSON.stringify({
    schemaVersion: 1,
    runId: 'run-malformed',
    pid: 77,
  }));
  const result = await reapLeftoverAgentProcesses({
    runsLogDir: path.join(root, 'runs'),
    terminateVerifiedProcess: async () => assert.fail('registro inválido não pode ser encerrado'),
  });
  assert.deepEqual(result.reaped, []);
  assert.deepEqual(result.skipped, []);
  assert.equal(fs.existsSync(recordPath), false);
});
