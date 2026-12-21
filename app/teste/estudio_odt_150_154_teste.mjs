import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  classifyLeftoverAgentRecord,
  reapLeftoverAgentProcesses,
  resolveAgentLaunch,
  spawnAgentProcess,
} from '../servidor/estudio/runtimes/index.mjs';
import { BYOK_SENSEAUDIO_TOOLS } from '../servidor/estudio/runtimes/byok.mjs';

function temporaryDirectory() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'odt-150-154-'));
}

function executable(directory, name, contents = '#!/bin/sh\nexit 0\n') {
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, name);
  fs.writeFileSync(file, contents, { mode: 0o755 });
  return file;
}

test('OD150 · lança o executável encontrado no PATH sem shell', (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const binary = executable(path.join(root, 'bin'), 'agent');
  const launch = resolveAgentLaunch(
    { id: 'test-agent', bin: 'agent' },
    { PATH: path.dirname(binary) },
  );
  assert.equal(launch.selectedPath, binary);
  assert.equal(launch.launchPath, binary);
  assert.deepEqual(launch.childPathPrepend, [path.dirname(binary)]);
  assert.equal(launch.diagnostic, null);
});

test('OD150 · fallback Codex nativo mantém o wrapper selecionado e prepara PATH', (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const wrapper = executable(path.join(root, 'node_modules', '.bin'), 'codex');
  // mesma tabela de launch.mjs (codexNativeTargetTriple): no macOS ARM do CI é aarch64-apple-darwin
  const triple = {
    'darwin-arm64': 'aarch64-apple-darwin', 'darwin-x64': 'x86_64-apple-darwin',
    'linux-arm64': 'aarch64-unknown-linux-musl', 'linux-x64': 'x86_64-unknown-linux-musl',
    'win32-arm64': 'aarch64-pc-windows-msvc', 'win32-x64': 'x86_64-pc-windows-msvc',
  }[`${process.platform}-${process.arch}`] ?? `${process.platform}-${process.arch}`;
  const native = executable(
    path.join(root, 'node_modules', '@openai', `codex-${process.platform}-${process.arch}`,
      'vendor', triple, 'codex'),
      process.platform === 'win32' ? 'codex.exe' : 'codex',
  );
  fs.writeFileSync(wrapper, '#!/usr/bin/env node\n// @openai/codex wrapper\n');
  const launch = resolveAgentLaunch(
    { id: 'codex', bin: 'codex' },
    { PATH: path.dirname(wrapper) },
  );
  assert.equal(launch.selectedPath, wrapper);
  assert.equal(launch.launchPath, native);
  assert.equal(launch.launchKind, 'codex-native');
});

test('OD150 · usa override absoluto mesmo quando não está no PATH', (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const override = executable(root, 'codex-native');
  const launch = resolveAgentLaunch(
    { id: 'codex', bin: 'codex' },
    { CODEX_BIN: override, PATH: '' },
  );
  assert.equal(launch.selectedPath, override);
  assert.equal(launch.launchPath, override);
  assert.equal(launch.launchKind, 'selected');
  assert.deepEqual(launch.childPathPrepend, [root]);
});

test('OD150 · informa erro para agente não registrado', () => {
  assert.throws(
    () => resolveAgentLaunch('missing-agent'),
    /Agente não registrado/,
  );
});

test('OD150 · mantém override configurado ausente como caminho tentado', () => {
  const launch = resolveAgentLaunch(
    { id: 'custom', bin: 'custom' },
    { CUSTOM_BIN: '/nonexistent/custom-agent', PATH: '' },
  );
  assert.equal(launch.selectedPath, '/nonexistent/custom-agent');
  assert.equal(launch.launchPath, '/nonexistent/custom-agent');
  assert.deepEqual(launch.childPathPrepend, ['/nonexistent']);
});

// porta de apps/daemon/tests/runtimes/executable-fallback.test.ts:140-178.
test('OD150 · não relança wrapper npm órfão rejeitado pela detecção', (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const orphanDirectory = path.join(root, 'orphan');
  const workingDirectory = path.join(root, 'working');
  const orphan = executable(orphanDirectory, 'dsh', '#!/missing/interpreter\n');
  const working = executable(workingDirectory, 'dsh');
  const definition = { id: 'deepseek-harness', bin: 'dsh' };

  // A detecção do OD prova a falha ao executar o shim e passa esse caminho
  // como skipPathCandidates. A resolução seguinte ainda respeita a ordem PATH.
  const launch = resolveAgentLaunch(
    definition,
    { PATH: [orphanDirectory, workingDirectory].join(path.delimiter) },
    { skipPathCandidates: [orphan] },
  );

  assert.equal(launch.selectedPath, working);
  assert.equal(launch.launchPath, working);
  assert.notEqual(launch.selectedPath, orphan);
  assert.deepEqual(launch.childPathPrepend, [workingDirectory]);
});

test('OD152 · registra spawn destacado e entrega prompt completo por stdin', (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const child = new EventEmitter();
  child.pid = 43210;
  child.kill = () => true;
  let options;
  const result = spawnAgentProcess({
    command: process.execPath,
    args: ['fake-agent.mjs'],
    env: {},
    cwd: root,
    stdin: { prompt: 'linha 1\nlinha 2' },
    runDir: path.join(root, 'run'),
    runId: 'run-1',
  }, (_command, _args, received) => {
    options = received;
    return child;
  });
  assert.equal(options.shell, false);
  assert.equal(options.cwd, root);
  assert.equal(options.detached, process.platform !== 'win32');
  assert.equal(result.promptDeliveredAtSpawn, true);
  const records = fs.readdirSync(path.join(root, 'run'));
  const record = JSON.parse(fs.readFileSync(
    path.join(root, 'run', records.find((name) => name.endsWith('.json'))),
    'utf8',
  ));
  assert.equal(record.runId, 'run-1');
  assert.equal(record.pid, 43210);
  assert.equal(record.launchPath, process.execPath);
  child.emit('close');
  assert.equal(fs.existsSync(path.join(root, 'run', records.find((name) => name.endsWith('.json')))), false);
});

test('OD152 · agente recebe o prompt inteiro se o daemon morrer após o spawn', async (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runDir = path.join(root, 'runs', 'run-prompt');
  const markerPath = path.join(root, 'agent-pid');
  const resultPath = path.join(root, 'agent-result.json');
  const promptPath = path.join(root, 'prompt.txt');
  const prompt = `${'prompt inteiro com contexto '.repeat(12000)}fim`;
  fs.writeFileSync(promptPath, prompt);
  const runtimeModule = new URL('../servidor/estudio/runtimes/index.mjs', import.meta.url).href;
  const workerSource = [
    "import fs from 'node:fs';",
    `const { spawnAgentProcess } = await import(${JSON.stringify(runtimeModule)});`,
    'const [, , runDir, markerPath, resultPath, promptPath] = process.argv;',
    'const prompt = fs.readFileSync(promptPath, \'utf8\');',
    'const script = [',
    `  "const fs = require('node:fs');",`,
    '  "const resultPath = process.env.RESULT_PATH;",',
    '  "setTimeout(() => {",',
    '  "const chunks = [];",',
    `  "process.stdin.on('data', chunk => chunks.push(chunk));",`,
    `  "process.stdin.on('end', () => {",`,
    '  "const data = Buffer.concat(chunks);",',
    '  "fs.writeFileSync(resultPath, JSON.stringify({ bytes: data.length, text: data.toString() }));",',
    '  "}); }, 250);",',
    '].join(" ");',
    'const child = spawnAgentProcess({',
    '  command: process.execPath,',
    '  args: [\'-e\', script],',
    '  env: { ...process.env, RESULT_PATH: resultPath },',
    '  cwd: process.cwd(),',
    '  stdin: { prompt },',
    '  runDir,',
    '  runId: \'run-prompt\',',
    '}).child;',
    'fs.writeFileSync(markerPath, String(child.pid));',
  ].join('\n');
  const workerFile = path.join(root, 'standin-daemon.mjs');
  fs.writeFileSync(workerFile, workerSource);
  const worker = spawn(process.execPath, [workerFile, runDir, markerPath, resultPath, promptPath], {
    stdio: 'ignore',
  });
  t.after(() => {
    if (worker.pid) {
      try { process.kill(worker.pid, 'SIGKILL'); } catch {}
    }
  });
  async function waitForFile(filePath) {
    const deadline = Date.now() + 5000;
    while (!fs.existsSync(filePath) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(fs.existsSync(filePath), true, `timed out waiting for ${filePath}`);
  }
  await waitForFile(markerPath);
  const childPid = Number(fs.readFileSync(markerPath, 'utf8'));
  process.kill(worker.pid, 'SIGKILL');
  await waitForFile(resultPath);
  const result = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
  assert.equal(result.bytes, Buffer.byteLength(prompt));
  assert.equal(result.text, prompt);
  assert.equal(createHash('sha256').update(result.text).digest('hex'),
    createHash('sha256').update(prompt).digest('hex'));
  t.after(() => {
    try {
      process.kill(process.platform === 'win32' ? childPid : -childPid, 'SIGKILL');
    } catch {}
  });
});

test('OD154 · remove prompts abandonados e preserva os staged após início do daemon', async (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runDir = path.join(root, 'runs', 'run-1');
  fs.mkdirSync(runDir, { recursive: true });
  const stale = path.join(runDir, 'agent-stdin-stale.prompt');
  const fresh = path.join(runDir, 'agent-stdin-fresh.prompt');
  fs.writeFileSync(stale, 'old', { mode: 0o600 });
  fs.writeFileSync(fresh, 'new', { mode: 0o600 });
  const startedAt = Date.now();
  fs.utimesSync(stale, new Date(startedAt - 60_000), new Date(startedAt - 60_000));
  fs.utimesSync(fresh, new Date(startedAt + 60_000), new Date(startedAt + 60_000));
  const result = await reapLeftoverAgentProcesses({
    runsLogDir: path.join(root, 'runs'),
    daemonStartedAtMs: startedAt,
  });
  assert.equal(result.stagedPromptsRemoved, 1);
  assert.equal(fs.existsSync(stale), false);
  assert.equal(fs.existsSync(fresh), true);
});

test('OD154 · descarta registro inválido sem tentar terminar processo', async (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runDir = path.join(root, 'runs', 'run-1');
  fs.mkdirSync(runDir, { recursive: true });
  const recordPath = path.join(runDir, 'agent-process-1.json');
  fs.writeFileSync(recordPath, JSON.stringify({ pid: 1, runId: 'bad' }));
  let terminateCalled = false;
  const result = await reapLeftoverAgentProcesses({
    runsLogDir: path.join(root, 'runs'),
    terminateVerifiedProcess: async () => {
      terminateCalled = true;
      return { verified: true, survived: false };
    },
  });
  assert.equal(terminateCalled, false);
  assert.deepEqual(result.skipped, []);
  assert.equal(fs.existsSync(recordPath), false);
});

test('OD154 · PID reciclado fica vivo e o registro incompatível é descartado', async (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runDir = path.join(root, 'runs', 'run-reused');
  fs.mkdirSync(runDir, { recursive: true });
  const processGroup = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    detached: process.platform !== 'win32',
    stdio: 'ignore',
  });
  t.after(() => {
    if (processGroup.pid) {
      try {
        process.kill(process.platform === 'win32' ? processGroup.pid : -processGroup.pid,
          'SIGKILL');
      } catch {}
    }
  });
  await new Promise((resolve, reject) => {
    processGroup.once('spawn', resolve);
    processGroup.once('error', reject);
  });
  const recordPath = path.join(runDir, `agent-process-${processGroup.pid}.json`);
  fs.writeFileSync(recordPath, JSON.stringify({
    schemaVersion: 1,
    runId: 'run-reused',
    pid: processGroup.pid,
    processGroupId: processGroup.pid,
    spawnedAtMs: 100,
    spawnReturnedAtMs: 101,
    ownerPid: 1,
    ownerStartedAtMs: 50,
  }));
  const result = await reapLeftoverAgentProcesses({
    runsLogDir: path.join(root, 'runs'),
    probes: {
      selfPid: 1,
      isAlive: (pid) => pid === processGroup.pid,
      readIdentities: async () => new Map([[processGroup.pid, {
        startedAtMs: 3_600_000,
        processGroupId: process.platform === 'win32' ? null : processGroup.pid,
      }]]),
    },
  });
  assert.deepEqual(result.reaped, []);
  assert.equal(result.skipped[0].verdict, 'identity_mismatch');
  assert.equal(fs.existsSync(recordPath), false);
  processGroup.kill('SIGTERM');
});

test('OD154 · mantém agente cujo daemon proprietário continua ativo', async (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runDir = path.join(root, 'runs', 'run-owner');
  fs.mkdirSync(runDir, { recursive: true });
  const recordPath = path.join(runDir, 'agent-process-42.json');
  fs.writeFileSync(recordPath, JSON.stringify({
    schemaVersion: 1,
    runId: 'run-owner',
    pid: 42,
    processGroupId: null,
    spawnedAtMs: 100,
    spawnReturnedAtMs: 101,
    ownerPid: 7,
    ownerStartedAtMs: 50,
  }));
  const result = await reapLeftoverAgentProcesses({
    runsLogDir: path.join(root, 'runs'),
    probes: {
      selfPid: 1,
      isAlive: () => true,
      readIdentities: async () => new Map([
        [7, { startedAtMs: 50 }],
        [42, { startedAtMs: 100 }],
      ]),
    },
  });
  assert.deepEqual(result.reaped, []);
  assert.deepEqual(result.skipped, [{ runId: 'run-owner', pid: 42, verdict: 'owner_alive' }]);
  assert.equal(fs.existsSync(recordPath), true);
});

test('OD154 · termina o grupo verificado depois que o daemon morre', async (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runDir = path.join(root, 'runs', 'run-orphan');
  fs.mkdirSync(runDir, { recursive: true });
  const child = spawn(process.execPath, [
    '-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)",
  ], { detached: process.platform !== 'win32', stdio: 'ignore' });
  t.after(() => {
    if (!child.pid) return;
    try {
      process.kill(process.platform === 'win32' ? child.pid : -child.pid, 'SIGKILL');
    } catch {}
  });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  const recordPath = path.join(runDir, `agent-process-${child.pid}.json`);
  fs.writeFileSync(recordPath, JSON.stringify({
    schemaVersion: 1,
    runId: 'run-orphan',
    pid: child.pid,
    processGroupId: process.platform === 'win32' ? null : child.pid,
    spawnedAtMs: 100,
    spawnReturnedAtMs: 101,
    ownerPid: 1,
    ownerStartedAtMs: 50,
  }));
  const result = await reapLeftoverAgentProcesses({
    runsLogDir: path.join(root, 'runs'),
    termGraceMs: 30,
    killGraceMs: 1000,
    probes: {
      selfPid: 1,
      isAlive: (pid) => pid === child.pid,
      readIdentities: async () => new Map([[child.pid, {
        startedAtMs: 100,
        processGroupId: process.platform === 'win32' ? null : child.pid,
      }]]),
    },
  });
  assert.equal(result.reaped.length, 1, JSON.stringify(result));
  assert.equal(result.reaped[0].pid, child.pid);
  assert.equal(typeof result.reaped[0].forced, 'boolean');
  assert.equal(fs.existsSync(recordPath), false);
});

test('OD154 · preserva registro quando a identidade do processo não pode ser lida', async (t) => {
  const root = temporaryDirectory();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runDir = path.join(root, 'runs', 'run-uncertain');
  fs.mkdirSync(runDir, { recursive: true });
  const recordPath = path.join(runDir, 'agent-process-42.json');
  fs.writeFileSync(recordPath, JSON.stringify({
    schemaVersion: 1,
    runId: 'run-uncertain',
    pid: 42,
    processGroupId: null,
    spawnedAtMs: 100,
    spawnReturnedAtMs: 101,
    ownerPid: 1,
    ownerStartedAtMs: 50,
  }));
  const result = await reapLeftoverAgentProcesses({
    runsLogDir: path.join(root, 'runs'),
    probes: { selfPid: 1, isAlive: () => true, readIdentities: async () => new Map() },
  });
  assert.equal(result.skipped[0].verdict, 'unverifiable');
  assert.equal(fs.existsSync(recordPath), true);
});

test('OD154 · classifica registro próprio sem consultar processos', async () => {
  const verdict = await classifyLeftoverAgentRecord({
    schemaVersion: 1,
    runId: 'run-own',
    pid: 42,
    processGroupId: null,
    spawnedAtMs: 100,
    spawnReturnedAtMs: 101,
    ownerPid: 9,
    ownerStartedAtMs: 5000,
  }, {
    selfPid: 9,
    selfStartedAtMs: 5000,
    isAlive: () => { throw new Error('não deve consultar'); },
  });
  assert.equal(verdict, 'own');
});

test('OD154 · remove registro quando agente e daemon proprietário não existem', async () => {
  const verdict = await classifyLeftoverAgentRecord({
    schemaVersion: 1,
    runId: 'run-gone',
    pid: 42,
    processGroupId: null,
    spawnedAtMs: 100,
    spawnReturnedAtMs: 101,
    ownerPid: 7,
    ownerStartedAtMs: 50,
  }, { selfPid: 1, isAlive: () => false });
  assert.equal(verdict, 'gone');
});

test('OD160 · define ferramenta OpenAI de imagem com prompt e proporções aceitas', () => {
  const tool = BYOK_SENSEAUDIO_TOOLS.find(
    (candidate) => candidate.function.name === 'generate_image',
  );
  assert.ok(tool);
  assert.equal(tool.type, 'function');
  assert.deepEqual(tool.function.parameters.required, ['prompt']);
  assert.deepEqual(
    tool.function.parameters.properties.aspect_ratio.enum,
    ['1:1', '16:9', '9:16', '4:3', '3:4'],
  );
});

test('OD160 · expõe ferramentas SenseAudio de imagem, fala e vídeo', () => {
  const names = BYOK_SENSEAUDIO_TOOLS
    .map((tool) => tool.function.name)
    .sort();
  assert.deepEqual(names, ['generate_image', 'generate_speech', 'generate_video']);
});
