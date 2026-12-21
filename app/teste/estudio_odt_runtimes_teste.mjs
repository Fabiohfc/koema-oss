import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AGENT_DEFS,
  applyAgentLaunchEnv,
  createAgentRuntimeEnv,
  openCompletePromptAsStdin,
  reapLeftoverAgentProcesses,
  resolveAgentCwd,
  resolveAgentLaunch,
  spawnAgentProcess,
  validateAgentDefinitions,
} from '../servidor/estudio/runtimes/index.mjs';

function temporaryDirectory() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'estudio-odt-runtime-'));
}

test('OD147 · createAgentRuntimeEnv entrega token por corrida e remove credencial ampla', () => {
  const env = createAgentRuntimeEnv(
    { PATH: '/bin', OD_API_TOKEN: 'broad', OD_TOOL_TOKEN: 'stale' },
    'http://127.0.0.1:7456',
    { token: 'fresh' },
    '/opt/node/bin/node',
  );
  assert.equal(env.OD_DAEMON_URL, 'http://127.0.0.1:7456');
  assert.equal(env.OD_TOOL_TOKEN, 'fresh');
  assert.equal(env.OD_API_TOKEN, undefined);
  assert.equal(env.PATH, `/opt/node/bin${path.delimiter}/bin`);
});

test('OD147 · createAgentRuntimeEnv não vaza token antigo sem concessão', () => {
  const env = createAgentRuntimeEnv({ OD_TOOL_TOKEN: 'stale', OD_API_TOKEN: 'broad' });
  assert.equal(env.OD_TOOL_TOKEN, undefined);
  assert.equal(env.OD_API_TOKEN, undefined);
});

test('OD147 · createAgentRuntimeEnv mescla ambiente injetado e preserva Path existente', () => {
  const base = { Path: `/usr/local/bin${path.delimiter}/bin` };
  let received;
  const env = createAgentRuntimeEnv(
    base,
    'http://127.0.0.1:7456',
    null,
    '/opt/node/node',
    (input) => {
      received = input;
      return { OD_OPAQUE_CLIENT_CAPABILITY: 'capability' };
    },
  );
  assert.equal(received, base);
  assert.equal(env.Path, `/opt/node${path.delimiter}/usr/local/bin${path.delimiter}/bin`);
  assert.equal(env.PATH, undefined);
  assert.equal(env.OD_OPAQUE_CLIENT_CAPABILITY, 'capability');
});

test('OD147 · createAgentRuntimeEnv não duplica o diretório de Node no PATH', () => {
  const env = createAgentRuntimeEnv(
    { PATH: `/opt/node${path.delimiter}/bin` },
    '',
    null,
    '/opt/node/node',
  );
  assert.equal(env.PATH, `/opt/node${path.delimiter}/bin`);
});

test('OD148 · cwd do agente usa a raiz absoluta do projeto e recusa outra pasta', () => {
  assert.equal(resolveAgentCwd('/tmp/project'), path.resolve('/tmp/project'));
  assert.throws(() => resolveAgentCwd('/tmp/project', '/tmp'), /cwd/);
  assert.throws(() => resolveAgentCwd('relative'), /absoluto/);
});

test('OD149 · AGENT_DEFS tem ids únicos e lookup de agente desconhecido é nulo', () => {
  assert.equal(validateAgentDefinitions(), true);
  assert.throws(() => validateAgentDefinitions([{ id: 'x' }, { id: 'x' }]), /Duplicate/);
  assert.deepEqual(AGENT_DEFS.map((agent) => agent.id).slice(0, 27), [
    'amr', 'claude', 'codex', 'devin', 'opencode', 'byok-opencode', 'hermes', 'trae-cli',
    'grok-build', 'kimi', 'cursor-agent', 'qwen', 'qoder', 'copilot', 'amp', 'pi', 'kiro',
    'kilo', 'vibe', 'deepseek', 'deepseek-harness', 'aider', 'antigravity', 'reasonix',
    'codebuddy', 'mimo', 'atomcode',
  ]);
});

test('OD150 · resolveAgentLaunch escolhe binário executável e prepara PATH do wrapper', (t) => {
  const directory = temporaryDirectory();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const binary = path.join(directory, 'fake-agent');
  fs.writeFileSync(binary, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const launch = resolveAgentLaunch({ id: 'fake', bin: 'fake-agent' }, { PATH: directory });
  assert.equal(launch.launchPath, binary);
  assert.deepEqual(launch.childPathPrepend, [directory]);
});

test('OD151 · applyAgentLaunchEnv ordena e deduplica PATH, preservando Path', () => {
  const env = applyAgentLaunchEnv(
    { Path: ['/usr/bin', '/opt/agent'].join(path.delimiter) },
    { childPathPrepend: ['/opt/agent'] },
    '/node/bin',
    ['/home/user/.bun/bin', '/usr/bin'],
  );
  assert.equal(env.PATH, undefined);
  assert.deepEqual(env.Path.split(path.delimiter), [
    '/node/bin', '/opt/agent', '/usr/bin', '/home/user/.bun/bin',
  ]);
});

test('OD152 · spawnAgentProcess usa argv sem shell e mantém cwd do projeto', (t) => {
  const directory = temporaryDirectory();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const fakeChild = new EventEmitter();
  fakeChild.pid = 4321;
  let captured;
  const result = spawnAgentProcess({
    command: '/fake/agent',
    args: ['--print', 'one value'],
    env: { PATH: '/bin' },
    cwd: directory,
    stdin: 'ignore',
    runDir: directory,
    runId: 'run-1',
  }, (command, args, options) => {
    captured = { command, args, options };
    return fakeChild;
  });
  assert.equal(captured.command, '/fake/agent');
  assert.deepEqual(captured.args, ['--print', 'one value']);
  assert.equal(captured.options.cwd, directory);
  assert.equal(captured.options.shell, false);
  assert.equal(result.processGroupId, process.platform === 'win32' ? null : 4321);
  assert.equal(fs.existsSync(path.join(directory, 'agent-process-4321.json')), true);
});

test('OD152 · spawnAgentProcess encerra o agente se não puder gravar o registro', (t) => {
  const directory = temporaryDirectory();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const occupiedPath = path.join(directory, 'agent-process-undefined.json');
  fs.mkdirSync(occupiedPath);
  const fakeChild = new EventEmitter();
  fakeChild.pid = undefined;
  let killed;
  fakeChild.kill = (signal) => { killed = signal; return true; };
  assert.throws(() => spawnAgentProcess({
    command: '/fake/agent',
    args: [],
    env: {},
    cwd: directory,
    stdin: 'ignore',
    runDir: directory,
    runId: 'run-record-failure',
  }, () => fakeChild), /registrar o processo/);
  assert.equal(killed, 'SIGKILL');
});

test('OD153 · openCompletePromptAsStdin grava prompt completo com permissão privada', (t) => {
  const directory = temporaryDirectory();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const staged = openCompletePromptAsStdin(directory, 'first\nsecond');
  try {
    assert.equal(fs.readFileSync(staged.filePath, 'utf8'), 'first\nsecond');
    process.platform === 'win32' || assert.equal(fs.statSync(staged.filePath).mode & 0o777, 0o600);
    assert.equal(path.dirname(staged.filePath), directory);
  } finally {
    staged.releaseAfterSpawn();
  }
  assert.equal(fs.existsSync(staged.filePath), false);
});

test('OD153 · spawnAgentProcess entrega descritor já completo e remove o staging', (t) => {
  const directory = temporaryDirectory();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const prompt = `${'long prompt '.repeat(24_000)}fim`;
  const fakeChild = new EventEmitter();
  let delivered;
  const result = spawnAgentProcess({
    command: '/fake/agent',
    args: [],
    env: {},
    cwd: directory,
    stdin: { prompt },
    runDir: directory,
    runId: 'run-delayed-reader',
  }, (_command, _args, options) => {
    delivered = fs.readFileSync(options.stdio[0], 'utf8');
    return fakeChild;
  });
  assert.equal(result.promptDeliveredAtSpawn, true);
  assert.equal(delivered, prompt);
  assert.deepEqual(fs.readdirSync(directory).filter((name) => name.endsWith('.prompt')), []);
});

test('OD154 · reapLeftoverAgentProcesses limpa prompt antigo e mantém o recém-criado', async (t) => {
  const directory = temporaryDirectory();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const runDir = path.join(directory, 'runs', 'run-1');
  fs.mkdirSync(runDir, { recursive: true });
  const stale = path.join(runDir, 'agent-stdin-stale.prompt');
  const fresh = path.join(runDir, 'agent-stdin-fresh.prompt');
  fs.writeFileSync(stale, 'old');
  fs.writeFileSync(fresh, 'new');
  const daemonStartedAtMs = Date.now();
  fs.utimesSync(stale, daemonStartedAtMs / 1000 - 60, daemonStartedAtMs / 1000 - 60);
  fs.utimesSync(fresh, daemonStartedAtMs / 1000 + 60, daemonStartedAtMs / 1000 + 60);
  const result = await reapLeftoverAgentProcesses({
    runsLogDir: path.join(directory, 'runs'),
    daemonStartedAtMs,
  });
  assert.equal(result.stagedPromptsRemoved, 1);
  assert.equal(fs.existsSync(stale), false);
  assert.equal(fs.existsSync(fresh), true);
});
