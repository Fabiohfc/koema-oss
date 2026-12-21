// Porta de apps/daemon/tests/strategies/task-store.test.ts (OpenDesign, Apache-2.0).
// openDatabase/closeDatabase do OD → criarTaskStore({ arquivo }).db / fechar() da Koema (mesma migração).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import { criarTaskStore } from '../servidor/estudio/estrategias.mjs';
import { serializeCanonicalXml } from '../servidor/estudio/estrategias/contratos/canonical-xml.mjs';
import {
  OD_NEXT_PROMPT_BUNDLE_SCHEMA_V1,
  OD_NEXT_REQUEST_TURN_SCHEMA_V1,
  serializeOdNextPromptBundleV1,
} from '../servidor/estudio/estrategias/contratos/od-next-prompt-bundle.mjs';
import { OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2 } from '../servidor/estudio/estrategias/contratos/od-next-prompt-bundle-v2.mjs';
import { strategyPackageHashFromDigests } from '../servidor/estudio/estrategias/contratos/strategy-v2.mjs';
import {
  createStrategyRunWriteEvidenceRecorder,
  strategyRunWriteEvidence,
} from '../servidor/estudio/estrategias/od-next/run-write-evidence.mjs';
import {
  createRunSideEffectLedger,
  foldEventIntoRunSideEffectLedger,
} from '../servidor/estudio/runtimes/run-lifecycle-analytics.mjs';
import { createClaudeStreamHandler } from '../servidor/estudio/runtimes/protocolos/claude-stream.mjs';
import { createSnapshot, getSnapshot, pruneExpiredSnapshots } from '../servidor/estudio/estrategias/snapshots.mjs';
import { reconcileDurableRunTerminals } from '../servidor/estudio/runtimes/run-terminal-reconciliation.mjs';
import {
  StrategyTaskTransitionConflictError,
  cancelStrategyTaskExecution,
  compareAndTransitionStrategyTaskExecution as compareAndTransitionStrategyTaskExecutionRaw,
  createStrategyTaskExecution,
  getAwaitingClarificationStrategyTaskExecution,
  getStrategyTaskExecution,
  getStrategyTaskExecutionByRunId,
  isInitialStrategyTaskRun,
  migrateStrategyTaskStore,
  persistStrategyResumeText,
  strategyTaskTurnsForRunIds,
} from '../servidor/estudio/estrategias/task-store.mjs';
import {
  TEST_PROMPT_BUNDLE,
  strategyTaskCreateIdentityFixture,
  strategyTaskTurnText,
} from './estudio_odt_169_fixtures.mjs';
import {
  recordStrategyRunWriteEvidence,
  readStrategyTaskWriteEvidence,
} from '../servidor/estudio/estrategias/od-next/intent-resolution-store.mjs';

const AGENT_ID = 'codex';

// Equivalente parcial de `expect(actual).toMatchObject(expected)` do Vitest.
function matches(actual, expected, where = 'value') {
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), `${where} deveria ser array`);
    assert.equal(actual.length, expected.length, `${where}.length`);
    expected.forEach((item, index) => matches(actual[index], item, `${where}[${index}]`));
    return;
  }
  if (expected && typeof expected === 'object') {
    assert.ok(actual && typeof actual === 'object', `${where} deveria ser objeto`);
    for (const [key, value] of Object.entries(expected)) matches(actual[key], value, `${where}.${key}`);
    return;
  }
  assert.equal(actual, expected, where);
}

// Equivalente de `expect(fn).toThrow(regex)`: o Vitest testa só a mensagem.
function throwsMessage(fn, pattern) {
  assert.throws(fn, (error) => {
    assert.match(error.message, pattern);
    return true;
  });
}

// porta de apps/daemon/tests/strategies/task-store.test.ts:51
const STALE_V2_PROMPT_BUNDLE = serializeCanonicalXml({
  kind: 'element',
  tag: 'open_design_prompt_bundle',
  attributes: [['schema', OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2]],
  children: [
    {
      kind: 'element',
      tag: 'system_prompt',
      children: [{ kind: 'text', tag: 'core_system_prompt', text: 'stale' }],
    },
  ],
});

// porta de apps/daemon/tests/strategies/task-store.test.ts:65
const LEGACY_PROMPT_BUNDLE = serializeOdNextPromptBundleV1({
  systemPrompt: 'Frozen legacy system prompt.',
  userPrompt: '遗留的用户请求。',
  taskConfig: 'Frozen legacy task configuration.',
  context: 'Frozen legacy context.',
});

// porta de apps/daemon/tests/strategies/task-store.test.ts:72
function finalTextColumns(text) {
  return {
    text,
    utf8Bytes: Buffer.byteLength(text, 'utf8'),
    sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
  };
}

// porta de apps/daemon/tests/strategies/task-store.test.ts:85
// Regrava a linha do Bundle com rótulo e texto autoconsistentes: o que se testa é o despacho por versão.
function persistBundleAs(db, taskExecutionId, schema, text) {
  const columns = finalTextColumns(text);
  db.prepare(`
    UPDATE strategy_task_executions
       SET prompt_bundle_schema = ?, prompt_bundle_text = ?,
           prompt_bundle_utf8_bytes = ?, prompt_bundle_sha256 = ?
     WHERE task_execution_id = ?
  `).run(schema, columns.text, columns.utf8Bytes, columns.sha256, taskExecutionId);
  db.prepare(`
    UPDATE strategy_task_runs
       SET final_text_schema = ?, final_text = ?,
           final_text_utf8_bytes = ?, final_text_sha256 = ?
     WHERE task_execution_id = ? AND task_run_index = 0
  `).run(schema, columns.text, columns.utf8Bytes, columns.sha256, taskExecutionId);
}

// porta de apps/daemon/tests/strategies/task-store.test.ts:111
function compareAndTransitionStrategyTaskExecution(db, input) {
  const current = getStrategyTaskExecution(db, input.taskExecutionId);
  if (input.nextRun && !current) throw new Error('test task missing');
  const nextRun = input.nextRun
    ? {
      ...input.nextRun,
      finalText: input.nextRun.finalText ?? strategyTaskTurnText({
        taskExecutionId: input.taskExecutionId,
        inputStage: input.to.inputStage,
        taskRunIndex: current.runs.length,
      }),
    }
    : undefined;
  const { nextRun: _nextRun, ...rest } = input;
  return compareAndTransitionStrategyTaskExecutionRaw(db, {
    ...rest,
    to: { executionIntent: 'produce', ...rest.to },
    ...(nextRun ? { nextRun } : {}),
  });
}

// porta de apps/daemon/tests/strategies/task-store.test.ts:136
function strategyBinding() {
  const assetDigests = [
    { path: './SKILL.md', sha256: 'a'.repeat(64) },
    { path: './assets/task-profiles/prototype.md', sha256: 'b'.repeat(64) },
  ];
  return {
    schema: 'open-design.applied-strategy/v2',
    id: 'od-next-strategy',
    version: '2.0.0',
    packageHash: strategyPackageHashFromDigests(assetDigests),
    assetDigests,
    selectedTaskProfile: {
      taskType: 'prototype',
      version: '2.0.0',
      path: './assets/task-profiles/prototype.md',
      sha256: 'b'.repeat(64),
    },
    taskProfileVersions: ['2.0.0'],
    promptRecipe: 'od-next-plan-build-v2',
  };
}

// porta de apps/daemon/tests/strategies/task-store.test.ts:159
function createStrategySnapshot(db) {
  return createSnapshot(db, {
    projectId: 'project-1',
    conversationId: 'conversation-1',
    runId: null,
    pluginId: 'od-next-strategy',
    pluginVersion: '2.0.0',
    manifestSourceDigest: 'manifest-digest',
    strategy: strategyBinding(),
    taskKind: 'new-generation',
    inputs: {},
    resolvedContext: { items: [] },
    capabilitiesGranted: ['prompt:inject'],
    capabilitiesRequired: ['prompt:inject'],
    assetsStaged: [],
    connectorsRequired: [],
    connectorsResolved: [],
    mcpServers: [],
  });
}

// porta de apps/daemon/tests/strategies/task-store.test.ts:180
function seedParents(db) {
  db.prepare('INSERT INTO projects (id, created_at, updated_at) VALUES (?, ?, ?)')
    .run('project-1', 1, 1);
  db.prepare(`INSERT INTO conversations (id, project_id, created_at, updated_at)
     VALUES (?, ?, ?, ?)`).run('conversation-1', 'project-1', 1, 1);
  return createStrategySnapshot(db);
}

// porta de apps/daemon/tests/strategies/task-store.test.ts:191
function createTask(db, snapshot, runId = 'run-request', taskExecutionId = 'task-1') {
  return createStrategyTaskExecution(db, {
    taskExecutionId,
    projectId: 'project-1',
    conversationId: 'conversation-1',
    snapshotId: snapshot.snapshotId,
    selectedAgentId: AGENT_ID,
    initialRunId: runId,
    ...strategyTaskCreateIdentityFixture(),
    createdAt: 100,
  });
}

function writeRunState(tempDir, runId, status) {
  const runDir = path.join(tempDir, 'runs', runId);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'state.json'), JSON.stringify({
    schemaVersion: 1,
    id: runId,
    projectId: 'project-1',
    conversationId: 'conversation-1',
    agentId: AGENT_ID,
    status,
    createdAt: 100,
    updatedAt: 200,
    langfuseCompletedAt: 200,
  }));
  return runDir;
}

// porta de apps/daemon/tests/strategies/task-store.test.ts:209
describe('OD169 · durable strategy task store', () => {
  let tempDir;
  let store;
  let db;
  let snapshot;
  const openDatabase = () => {
    store = criarTaskStore({ arquivo: path.join(tempDir, 'app.sqlite') });
    db = store.db;
  };
  const closeDatabase = () => {
    store?.fechar();
    store = null;
  };
  const reconcile = () => reconcileDurableRunTerminals({
    analytics: { capture: () => {} },
    appVersion: '0.18.2',
    db,
    reportLangfuse: () => {},
    runsLogDir: path.join(tempDir, 'runs'),
  });

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-strategy-task-store-'));
    openDatabase();
    snapshot = seedParents(db);
  });

  afterEach(() => {
    closeDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:226
  it('persists actual streamed Write evidence before close and does not erase it with a later filesystem zero', () => {
    const task = createTask(db, snapshot);
    const run = { id: task.latestRunId, sideEffectLedger: createRunSideEffectLedger() };
    const recorder = createStrategyRunWriteEvidenceRecorder(db);
    const target = path.join(tempDir, 'draft.html');
    fs.writeFileSync(target, '<title>Draft</title>');
    const parser = createClaudeStreamHandler(event => {
      foldEventIntoRunSideEffectLedger(run.sideEffectLedger, { event: 'agent', data: event });
      recorder.observeToolStream(run);
    });
    parser.feed(`${JSON.stringify({ type: 'assistant', message: { role: 'assistant', id: 'write-message', stop_reason: 'tool_use', content: [
      { type: 'tool_use', id: 'write-1', name: 'Write', input: { file_path: target, content: '<title>Draft</title>' } },
    ] } })}\n`);
    parser.feed(`${JSON.stringify({ type: 'user', message: { role: 'user', content: [
      { type: 'tool_result', tool_use_id: 'write-1', content: 'File written.', is_error: false },
    ] } })}\n`);
    parser.flush();
    matches(readStrategyTaskWriteEvidence(db, task.taskExecutionId)[0], { filesWritten: 1, unknown: false, sources: ['tool_stream'] });
    recorder.finish({ ...run, artifactOutcome: { filesWritten: 0, filesWrittenUnknown: false, filesWrittenSource: 'filesystem' } });
    closeDatabase();
    openDatabase();
    matches(readStrategyTaskWriteEvidence(db, task.taskExecutionId)[0], { filesWritten: 1, sources: ['filesystem', 'tool_stream'] });
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:249
  it('does not let evidence recording prevent terminal persistence for an unreadable task owner', () => {
    const task = createTask(db, snapshot);
    db.prepare('UPDATE strategy_task_executions SET intent_resolution_version=99 WHERE task_execution_id=?')
      .run(task.taskExecutionId);
    const recorder = createStrategyRunWriteEvidenceRecorder(db);
    assert.doesNotThrow(() => recorder.finish({ id: task.latestRunId }));
    assert.deepEqual({ ...db.prepare('SELECT COUNT(*) AS count FROM strategy_task_run_write_evidence').get() }, { count: 0 });
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:257
  it('records missing and contended terminal filesystem evidence as unknown, never tool-stream zero proof', () => {
    const task = createTask(db, snapshot);
    const run = { id: task.latestRunId, sideEffectLedger: createRunSideEffectLedger() };
    const recorder = createStrategyRunWriteEvidenceRecorder(db);
    recorder.observeToolStream(run);
    matches(readStrategyTaskWriteEvidence(db, task.taskExecutionId)[0], { filesWritten: null, unknown: true });
    assert.deepEqual(strategyRunWriteEvidence(run), { filesWritten: 0, filesWrittenUnknown: true, filesWrittenSource: 'unknown' });
    recorder.finish(run);
    recorder.finish({ ...run, artifactOutcome: { filesWritten: 0, filesWrittenUnknown: false, filesWrittenSource: 'filesystem' } });
    matches(readStrategyTaskWriteEvidence(db, task.taskExecutionId)[0], { filesWritten: 0, unknown: true });
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:269
  it('retains positive and unknown evidence by physical owner across database reopen', () => {
    const task = createTask(db, snapshot);
    assert.deepEqual(readStrategyTaskWriteEvidence(db, task.taskExecutionId),
      [{ runId: task.latestRunId, filesWritten: null, unknown: true, sources: ['unknown'] }]);
    recordStrategyRunWriteEvidence(db, {
      taskExecutionId: task.taskExecutionId, runId: task.latestRunId, filesWritten: 1, unknown: true, source: 'tool_stream',
    });
    recordStrategyRunWriteEvidence(db, {
      taskExecutionId: task.taskExecutionId, runId: task.latestRunId, filesWritten: 0, unknown: false, source: 'filesystem',
    });
    assert.throws(() => recordStrategyRunWriteEvidence(db, {
      taskExecutionId: task.taskExecutionId, runId: 'another-task-run', filesWritten: 0, unknown: false, source: 'filesystem',
    }));
    closeDatabase();
    openDatabase();
    assert.deepEqual(readStrategyTaskWriteEvidence(db, task.taskExecutionId),
      [{ runId: task.latestRunId, filesWritten: 1, unknown: true, sources: ['filesystem', 'tool_stream'] }]);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:279
  it('adds nullable/versioned tables without changing ordinary Run queries', () => {
    const columns = db.prepare('PRAGMA table_info(strategy_task_executions)').all();
    for (const expected of [
      { name: 'schema_version', notnull: 1 },
      { name: 'route', notnull: 0 },
      { name: 'execution_mode', notnull: 0 },
      { name: 'plan_contract_json', notnull: 0 },
      { name: 'plan_contract_hash', notnull: 0 },
    ]) {
      assert.ok(columns.some((column) => column.name === expected.name && column.notnull === expected.notnull));
    }
    assert.equal(getStrategyTaskExecution(db, 'ordinary-run'), null);
    assert.equal(getStrategyTaskExecutionByRunId(db, 'ordinary-run'), null);

    const legacy = new DatabaseSync(':memory:');
    legacy.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY);
      CREATE TABLE conversations (id TEXT PRIMARY KEY, project_id TEXT);
      INSERT INTO projects (id) VALUES ('legacy-project');
      INSERT INTO conversations (id, project_id) VALUES ('legacy-conversation', 'legacy-project');
    `);
    assert.doesNotThrow(() => migrateStrategyTaskStore(legacy));
    assert.equal(getStrategyTaskExecutionByRunId(legacy, 'legacy-run'), null);
    legacy.close();
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:306
  it('persists the canonical Unicode Bundle and all frozen input identities exactly', () => {
    const task = createTask(db, snapshot);
    matches(task.promptBundle, {
      kind: 'bundle',
      schema: OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2,
      utf8Bytes: Buffer.byteLength(task.promptBundle.text, 'utf8'),
    });
    assert.ok(task.promptBundle.text.includes('冻结的用户请求。'));
    assert.match(task.promptBundle.sha256, /^[a-f0-9]{64}$/);
    assert.ok(task.promptBundle.utf8Bytes > task.promptBundle.text.length);
    assert.deepEqual(task.runs[0]?.finalText, task.promptBundle);
    assert.deepEqual(task.frozenInputIdentity, {
      schema: 'open-design.od-next-frozen-input-identity/v1',
      snapshotId: snapshot.snapshotId,
      strategyPackageHash: snapshot.strategy.packageHash,
      frozenSkillPackageIdentity: strategyTaskCreateIdentityFixture().frozenSkillPackage.identity,
      taskInputManifestSha256: 'd'.repeat(64),
    });
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:326
  it('reopens the exact Bundle and continuation Turn without cold reseeding', () => {
    const initial = createTask(db, snapshot);
    const clarificationText = strategyTaskTurnText({
      taskExecutionId: initial.taskExecutionId,
      inputStage: 'clarification',
      taskRunIndex: 1,
      payload: 'Frozen clarification answer.',
    });
    const continued = compareAndTransitionStrategyTaskExecutionRaw(db, {
      taskExecutionId: initial.taskExecutionId,
      expectedRevision: initial.revision,
      to: { route: 'full_plan', inputStage: 'clarification', outcome: 'running', executionMode: null },
      nextRun: { runId: 'run-restart-clarification', sourceRunId: initial.latestRunId, finalText: clarificationText },
    });
    const expectedBundle = continued.promptBundle;
    closeDatabase();
    openDatabase();

    const reopened = getStrategyTaskExecution(db, initial.taskExecutionId);
    assert.deepEqual(reopened?.promptBundle, expectedBundle);
    assert.deepEqual(reopened?.runs[0]?.finalText, expectedBundle);
    assert.equal(reopened?.runs[1]?.finalText.text, clarificationText);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:359
  it('fails closed on persisted Bundle text, byte count, digest, or frozen owner tampering', () => {
    const tamperCases = [
      `UPDATE strategy_task_runs SET final_text = final_text || 'x' WHERE task_execution_id = 'task-1'`,
      `UPDATE strategy_task_runs SET final_text_utf8_bytes = final_text_utf8_bytes + 1 WHERE task_execution_id = 'task-1'`,
      `UPDATE strategy_task_executions SET prompt_bundle_sha256 = ? WHERE task_execution_id = 'task-1'`,
      `UPDATE strategy_task_executions SET frozen_input_identity_json = '{}' WHERE task_execution_id = 'task-1'`,
    ];
    for (const [index, sql] of tamperCases.entries()) {
      const taskId = `task-tamper-${index}`;
      createStrategyTaskExecution(db, {
        taskExecutionId: taskId,
        projectId: 'project-1',
        conversationId: 'conversation-1',
        snapshotId: snapshot.snapshotId,
        selectedAgentId: AGENT_ID,
        initialRunId: `run-tamper-${index}`,
        ...strategyTaskCreateIdentityFixture(),
      });
      const statement = sql.replaceAll("'task-1'", `'${taskId}'`);
      if (statement.includes('prompt_bundle_sha256 = ?')) {
        db.prepare(statement).run('0'.repeat(64));
      } else {
        db.exec(statement);
      }
      throwsMessage(() => getStrategyTaskExecution(db, taskId), /persisted|identity|Bundle|final text/i);
    }
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:389
  it('keeps a v1 persisted Prompt Bundle row readable at its own stored version', () => {
    const task = createTask(db, snapshot);
    persistBundleAs(db, task.taskExecutionId, OD_NEXT_PROMPT_BUNDLE_SCHEMA_V1, LEGACY_PROMPT_BUNDLE);

    const reopened = getStrategyTaskExecution(db, task.taskExecutionId);
    assert.deepEqual(reopened?.promptBundle, {
      kind: 'bundle',
      schema: OD_NEXT_PROMPT_BUNDLE_SCHEMA_V1,
      ...finalTextColumns(LEGACY_PROMPT_BUNDLE),
    });
    assert.ok(reopened?.promptBundle.text.includes('遗留的用户请求。'));
    // A leitura reproduz a versão gravada em vez de cunhar a atual.
    assert.deepEqual(reopened?.runs[0]?.finalText, reopened?.promptBundle);
    assert.deepEqual(getStrategyTaskExecutionByRunId(db, task.initialRunId), reopened);

    const continued = compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      to: { route: 'full_plan', inputStage: 'clarification', outcome: 'running', executionMode: null },
      nextRun: { runId: 'run-legacy-clarification', sourceRunId: task.initialRunId },
    });
    assert.equal(continued.promptBundle.schema, OD_NEXT_PROMPT_BUNDLE_SCHEMA_V1);
    assert.equal(continued.runs[1]?.finalText.schema, OD_NEXT_REQUEST_TURN_SCHEMA_V1);
    assert.deepEqual(getStrategyTaskExecutionByRunId(db, 'run-legacy-clarification')?.promptBundle, reopened?.promptBundle);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:429
  it('fails closed when a stored Bundle schema label disagrees with its text version', () => {
    const mislabeledV1 = createTask(db, snapshot, 'run-mislabeled-v1', 'task-mislabeled-v1');
    persistBundleAs(db, mislabeledV1.taskExecutionId, OD_NEXT_PROMPT_BUNDLE_SCHEMA_V1, TEST_PROMPT_BUNDLE);
    throwsMessage(() => getStrategyTaskExecution(db, mislabeledV1.taskExecutionId), /canonical|Prompt Bundle/i);
    throwsMessage(() => getStrategyTaskExecutionByRunId(db, 'run-mislabeled-v1'), /canonical|Prompt Bundle/i);

    const mislabeledV2 = createTask(db, snapshot, 'run-mislabeled-v2', 'task-mislabeled-v2');
    persistBundleAs(db, mislabeledV2.taskExecutionId, OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2, LEGACY_PROMPT_BUNDLE);
    throwsMessage(() => getStrategyTaskExecution(db, mislabeledV2.taskExecutionId), /canonical|Prompt Bundle/i);
    throwsMessage(() => getStrategyTaskExecutionByRunId(db, 'run-mislabeled-v2'), /canonical|Prompt Bundle/i);

    // Schema de Turn numa linha de Bundle é par kind/schema corrompido, não versão tolerável.
    const crossKind = createTask(db, snapshot, 'run-cross-kind', 'task-cross-kind');
    persistBundleAs(db, crossKind.taskExecutionId, OD_NEXT_REQUEST_TURN_SCHEMA_V1, TEST_PROMPT_BUNDLE);
    throwsMessage(() => getStrategyTaskExecution(db, crossKind.taskExecutionId), /versioned final text/i);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:467
  it('rejects a legacy v1 Bundle offered as freshly composed task text', () => {
    throwsMessage(() => createStrategyTaskExecution(db, {
      taskExecutionId: 'task-legacy-compose',
      projectId: 'project-1',
      conversationId: 'conversation-1',
      snapshotId: snapshot.snapshotId,
      selectedAgentId: AGENT_ID,
      initialRunId: 'run-legacy-compose',
      ...strategyTaskCreateIdentityFixture(),
      promptBundleText: LEGACY_PROMPT_BUNDLE,
    }), /Prompt Bundle/i);
    assert.equal(getStrategyTaskExecution(db, 'task-legacy-compose'), null);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:481
  it('creates an immutable snapshot/agent identity and supports task and Run lookup', () => {
    const task = createTask(db, snapshot);
    matches(task, {
      schemaVersion: 1,
      revision: 0,
      taskExecutionId: 'task-1',
      projectId: 'project-1',
      conversationId: 'conversation-1',
      snapshotId: snapshot.snapshotId,
      strategyId: 'od-next-strategy',
      strategyVersion: '2.0.0',
      strategyPackageHash: snapshot.strategy.packageHash,
      selectedAgentId: AGENT_ID,
      route: null,
      inputStage: 'request',
      outcome: 'running',
      executionMode: null,
      clarificationCount: 0,
      planContractRepairAttempts: 0,
      initialRunId: 'run-request',
      latestRunId: 'run-request',
      activeRunId: 'run-request',
      terminalRunId: null,
      runs: [{ runId: 'run-request', inputStage: 'request', taskRunIndex: 0 }],
    });
    assert.deepEqual(getStrategyTaskExecutionByRunId(db, 'run-request'), task);
    matches(task.frozenSkillPackage, { schema: 'open-design.od-next-frozen-skill-package/v1', selections: [] });

    const ordinary = createSnapshot(db, {
      projectId: 'project-1',
      conversationId: 'conversation-1',
      pluginId: 'ordinary-plugin',
      pluginVersion: '1.0.0',
      manifestSourceDigest: 'ordinary',
      taskKind: 'new-generation',
      inputs: {},
      resolvedContext: { items: [] },
      capabilitiesGranted: [],
      capabilitiesRequired: [],
      assetsStaged: [],
      connectorsRequired: [],
      connectorsResolved: [],
      mcpServers: [],
    });
    throwsMessage(() => createStrategyTaskExecution(db, {
      taskExecutionId: 'task-ordinary',
      projectId: 'project-1',
      conversationId: 'conversation-1',
      snapshotId: ordinary.snapshotId,
      selectedAgentId: AGENT_ID,
      initialRunId: 'run-ordinary',
      ...strategyTaskCreateIdentityFixture(),
    }), /verified OD Next strategy binding/i);

    db.prepare('INSERT INTO projects (id, created_at, updated_at) VALUES (?, ?, ?)')
      .run('project-2', 1, 1);
    db.prepare(`INSERT INTO conversations (id, project_id, created_at, updated_at)
       VALUES (?, ?, ?, ?)`).run('conversation-2', 'project-2', 1, 1);
    throwsMessage(() => createStrategyTaskExecution(db, {
      taskExecutionId: 'task-cross-project',
      projectId: 'project-2',
      conversationId: 'conversation-2',
      snapshotId: snapshot.snapshotId,
      selectedAgentId: AGENT_ID,
      initialRunId: 'run-cross-project',
      ...strategyTaskCreateIdentityFixture(),
    }), /Snapshot owner/i);

    db.prepare(`UPDATE strategy_task_executions SET project_id = 'project-2', conversation_id = 'conversation-2'
       WHERE task_execution_id = ?`).run(task.taskExecutionId);
    throwsMessage(() => getStrategyTaskExecution(db, task.taskExecutionId), /Snapshot owner/i);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:563
  it('fails closed when a mapped task loses its required frozen Skill row', () => {
    const task = createTask(db, snapshot);
    db.prepare('DELETE FROM strategy_task_frozen_skill_packages WHERE task_execution_id = ?').run(task.taskExecutionId);
    throwsMessage(() => getStrategyTaskExecution(db, task.taskExecutionId), /missing its frozen Skill package/i);
    throwsMessage(() => getStrategyTaskExecutionByRunId(db, task.initialRunId), /missing its frozen Skill package/i);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:574
  it('pins the task Snapshot while pruning an ordinary expired Snapshot in the same sweep', () => {
    const ordinarySnapshot = createStrategySnapshot(db);
    const sweepAt = Date.now() + 1_000;
    db.prepare('UPDATE applied_plugin_snapshots SET expires_at = ? WHERE id IN (?, ?)')
      .run(sweepAt - 1, snapshot.snapshotId, ordinarySnapshot.snapshotId);

    createTask(db, snapshot);

    const pinned = db.prepare(`SELECT run_id AS runId, expires_at AS expiresAt
        FROM applied_plugin_snapshots WHERE id = ?`).get(snapshot.snapshotId);
    assert.deepEqual({ ...pinned }, { runId: null, expiresAt: null });

    const result = pruneExpiredSnapshots(db, { now: sweepAt, before: sweepAt });
    assert.deepEqual(result, { removed: 1, ids: [ordinarySnapshot.snapshotId] });
    assert.notEqual(getSnapshot(db, snapshot.snapshotId), null);
    assert.equal(getSnapshot(db, ordinarySnapshot.snapshotId), null);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:601
  it('completes Direct Edit in its request Run and rejects every next Run', () => {
    let task = createTask(db, snapshot);
    task = compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      to: { route: 'direct_edit', inputStage: 'request', outcome: 'completed', executionMode: 'simple' },
    });
    matches(task, {
      route: 'direct_edit',
      inputStage: 'request',
      outcome: 'completed',
      executionMode: 'simple',
      latestRunId: 'run-request',
      terminalRunId: 'run-request',
    });
    assert.equal(task.runs.length, 1);

    const second = createStrategyTaskExecution(db, {
      taskExecutionId: 'task-direct-next',
      projectId: 'project-1',
      conversationId: 'conversation-1',
      snapshotId: snapshot.snapshotId,
      selectedAgentId: AGENT_ID,
      initialRunId: 'run-direct-next',
      ...strategyTaskCreateIdentityFixture(),
    });
    throwsMessage(() => compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: second.taskExecutionId,
      expectedRevision: second.revision,
      to: { route: 'direct_edit', inputStage: 'production', outcome: 'running', executionMode: 'simple' },
      nextRun: { runId: 'run-direct-production', sourceRunId: 'run-direct-next' },
    }), /Direct Edit/i);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:645
  it('supports the normal Full Plan request-to-production path without optional stages', () => {
    let task = createTask(db, snapshot);
    task = compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      to: { route: 'full_plan', inputStage: 'production', outcome: 'running', executionMode: 'simple' },
      nextRun: { runId: 'run-production', sourceRunId: 'run-request' },
    });
    task = compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      to: { route: 'full_plan', inputStage: 'production', outcome: 'completed', executionMode: 'simple' },
    });
    matches(task, {
      route: 'full_plan',
      outcome: 'completed',
      clarificationCount: 0,
      planContractRepairAttempts: 0,
      initialRunId: 'run-request',
      latestRunId: 'run-production',
    });
    assert.deepEqual(task.runs.map((run) => run.inputStage), ['request', 'production']);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:680
  it('uses a transactional revision CAS so concurrent next-Run claims produce one mapping', () => {
    const task = createTask(db, snapshot);
    const first = compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      to: { route: 'full_plan', inputStage: 'clarification', outcome: 'running', executionMode: null },
      nextRun: { runId: 'run-clarification-a', sourceRunId: 'run-request' },
    });
    assert.equal(first.latestRunId, 'run-clarification-a');
    assert.throws(() => compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      to: { route: 'full_plan', inputStage: 'clarification', outcome: 'running', executionMode: null },
      nextRun: { runId: 'run-clarification-b', sourceRunId: 'run-request' },
    }), StrategyTaskTransitionConflictError);
    assert.equal(getStrategyTaskExecution(db, task.taskExecutionId)?.runs.length, 2);
    assert.equal(getStrategyTaskExecutionByRunId(db, 'run-clarification-b'), null);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:709
  it('rolls back the task CAS when a next-Run uniqueness or validation failure follows it', () => {
    const task = createTask(db, snapshot);
    createStrategyTaskExecution(db, {
      taskExecutionId: 'task-2',
      projectId: 'project-1',
      conversationId: 'conversation-1',
      snapshotId: snapshot.snapshotId,
      selectedAgentId: AGENT_ID,
      initialRunId: 'already-claimed-run',
      ...strategyTaskCreateIdentityFixture(),
    });

    assert.throws(() => compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      to: { route: 'full_plan', inputStage: 'clarification', outcome: 'running', executionMode: null },
      nextRun: { runId: 'already-claimed-run', sourceRunId: 'run-request' },
    }), StrategyTaskTransitionConflictError);
    matches(getStrategyTaskExecution(db, task.taskExecutionId), {
      revision: 0,
      route: null,
      inputStage: 'request',
      latestRunId: 'run-request',
      runs: [{ runId: 'run-request' }],
    });

    throwsMessage(() => compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      to: { route: 'full_plan', inputStage: 'clarification', outcome: 'running', executionMode: null },
      nextRun: { runId: '   ', sourceRunId: 'run-request' },
    }), /nextRun.runId/i);
    matches(getStrategyTaskExecution(db, task.taskExecutionId), { revision: 0, latestRunId: 'run-request' });
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:757
  it('replays the complete persisted Run chain and rejects source, stage, count, route, or time tampering', () => {
    let task = createTask(db, snapshot);
    task = compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      to: { route: 'full_plan', inputStage: 'clarification', outcome: 'running', executionMode: null },
      nextRun: { runId: 'run-clarification', sourceRunId: 'run-request' },
      updatedAt: 200,
    });
    const runs = (set, index) => db.prepare(`UPDATE strategy_task_runs SET ${set}
       WHERE task_execution_id = ? AND task_run_index = ?`).run(task.taskExecutionId, index);
    const execution = (set) => db.prepare(`UPDATE strategy_task_executions SET ${set}
       WHERE task_execution_id = ?`).run(task.taskExecutionId);

    runs("source_run_id = 'unexpected'", 0);
    throwsMessage(() => getStrategyTaskExecution(db, task.taskExecutionId), /initial.*source Run/i);
    runs('source_run_id = NULL', 0);

    runs("source_run_id = 'unexpected'", 1);
    throwsMessage(() => getStrategyTaskExecution(db, task.taskExecutionId), /immediately preceding/i);
    runs("source_run_id = 'run-request'", 1);

    runs("input_stage = 'request'", 1);
    throwsMessage(() => getStrategyTaskExecution(db, task.taskExecutionId), /mapping|ordered|request Turn/i);
    runs("input_stage = 'clarification'", 1);

    execution('clarification_count = 0');
    throwsMessage(() => getStrategyTaskExecution(db, task.taskExecutionId), /counts/i);
    execution("clarification_count = 1, route = 'direct_edit', execution_mode = 'simple'");
    throwsMessage(() => getStrategyTaskExecution(db, task.taskExecutionId), /Direct Edit|request stage/i);
    execution("route = 'full_plan', execution_mode = NULL, updated_at = created_at - 1");
    throwsMessage(() => getStrategyTaskExecution(db, task.taskExecutionId), /cannot precede/i);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:825
  it('keeps terminal outcomes sticky and cancellation distinct from blocked', () => {
    let task = createTask(db, snapshot);
    task = cancelStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      updatedAt: 200,
    });
    matches(task, { outcome: 'canceled', terminalRunId: 'run-request' });
    throwsMessage(() => compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      to: { route: 'full_plan', inputStage: 'clarification', outcome: 'running', executionMode: null },
      nextRun: { runId: 'resurrected-run', sourceRunId: 'run-request' },
    }), /terminal/i);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:846
  it('migrates old task blocks once without rewriting physical Run evidence', () => {
    const task = createTask(db, snapshot);
    db.prepare(`UPDATE strategy_task_executions SET outcome = 'blocked',
      blocked_reason_codes_json = ?, blocked_visible_text = ? WHERE task_execution_id = ?`)
      .run(JSON.stringify(['old_contract_invalid']), 'Historical diagnostic', task.taskExecutionId);
    db.prepare(`UPDATE strategy_task_runs SET settlement_reason = 'run_failed' WHERE run_id = ?`).run(task.latestRunId);
    const runDir = path.join(tempDir, 'runs', task.latestRunId);
    fs.mkdirSync(runDir, { recursive: true });
    const physical = JSON.stringify({ status: 'failed', error: 'real process error' });
    fs.writeFileSync(path.join(runDir, 'state.json'), physical);
    closeDatabase();
    openDatabase();
    const migrated = getStrategyTaskExecution(db, task.taskExecutionId);
    matches(migrated, { outcome: 'completed', deliverableValid: false, revision: task.revision + 1 });
    assert.equal(migrated.runs[0]?.settlementReason, 'ended');
    assert.deepEqual(
      { ...db.prepare('SELECT blocked_visible_text FROM strategy_task_executions WHERE task_execution_id = ?').get(task.taskExecutionId) },
      { blocked_visible_text: 'Historical diagnostic' },
    );
    migrateStrategyTaskStore(db);
    assert.equal(getStrategyTaskExecution(db, task.taskExecutionId)?.revision, migrated.revision);
    assert.equal(fs.readFileSync(path.join(runDir, 'state.json'), 'utf8'), physical);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:868
  it('leaves an unmapped ordinary physical Run untouched during startup reconciliation', async () => {
    const task = createTask(db, snapshot);
    writeRunState(tempDir, 'ordinary-run', 'canceled');

    const result = await reconcile();

    assert.equal(result.strategyTasksReconciled, 0);
    matches(getStrategyTaskExecution(db, task.taskExecutionId), { outcome: 'running', activeRunId: 'run-request', revision: 0 });
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:900
  it('keeps one unreadable Prompt Bundle from cancelling every sibling Run terminal', async (t) => {
    t.mock.method(console, 'warn', () => {});
    const poisoned = createTask(db, snapshot, 'run-poisoned', 'task-poisoned');
    const healthy = createTask(db, snapshot, 'run-healthy', 'task-healthy');
    db.prepare(`UPDATE strategy_task_runs
       SET final_text_kind = 'bundle', final_text_schema = ?, final_text = ?
       WHERE run_id = 'run-poisoned'`).run(OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2, STALE_V2_PROMPT_BUNDLE);
    closeDatabase();

    for (const runId of ['run-poisoned', 'run-healthy']) writeRunState(tempDir, runId, 'canceled');

    openDatabase();
    matches(await reconcile(), { strategyTasksReconciled: 1 });

    matches(getStrategyTaskExecution(db, healthy.taskExecutionId), { outcome: 'canceled', terminalRunId: 'run-healthy' });
    // O registro corrompido segue ilegível e não reconciliado; não custa mais nada às irmãs.
    assert.throws(() => getStrategyTaskExecution(db, poisoned.taskExecutionId));
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:951
  it('reads stored delivery-recovery beta facts without changing the task outcome', () => {
    const task = createTask(db, snapshot, 'run-beta-facts');
    const facts = {
      physicalStatus: 'succeeded',
      outputGoal: ['video'],
      deliveryState: 'incomplete',
      productionSignal: 'missing',
      hostDeliveryFailure: true,
    };
    db.prepare('UPDATE strategy_task_runs SET settlement_facts_json = ? WHERE run_id = ?')
      .run(JSON.stringify(facts), 'run-beta-facts');

    closeDatabase();
    openDatabase();
    const reloaded = getStrategyTaskExecution(db, task.taskExecutionId);
    assert.equal(reloaded?.outcome, task.outcome);
    assert.equal(reloaded?.activeRunId, task.activeRunId);
    assert.deepEqual(reloaded?.runs.at(-1)?.settlementFacts, facts);
  });

  // porta de apps/daemon/tests/strategies/task-store.test.ts:971 (it.each, 2 linhas)
  for (const [physicalStatus, expectedOutcome] of [['running', 'completed'], ['canceled', 'canceled']]) {
    it(`reconciles a persisted ${physicalStatus} physical Run after a real SQLite restart to ${expectedOutcome}`, async () => {
      const task = createTask(db, snapshot, `run-${physicalStatus}`);
      closeDatabase();
      writeRunState(tempDir, `run-${physicalStatus}`, physicalStatus);

      openDatabase();
      const result = await reconcile();

      assert.equal(result.strategyTasksReconciled, 1);
      const terminal = { outcome: expectedOutcome, activeRunId: null, terminalRunId: `run-${physicalStatus}` };
      matches(getStrategyTaskExecution(db, task.taskExecutionId), terminal);

      const repeated = await reconcile();
      matches(repeated, { interrupted: 0, strategyTasksReconciled: 0 });
      matches(getStrategyTaskExecution(db, task.taskExecutionId), terminal);
      assert.deepEqual(fs.readdirSync(path.join(tempDir, 'runs')), [`run-${physicalStatus}`]);
    });
  }

  // porta de apps/daemon/tests/strategies/task-store.test.ts:1027
  it('ends the task while retaining the physical failure when startup interrupts a Run', async () => {
    const task = createTask(db, snapshot, 'run-interrupted');
    closeDatabase();
    const runDir = writeRunState(tempDir, 'run-interrupted', 'running');

    openDatabase();
    await reconcile();

    const persisted = getStrategyTaskExecution(db, task.taskExecutionId);
    assert.equal(persisted?.outcome, 'completed');
    assert.equal(persisted?.blockedContext, undefined);
    matches(persisted?.runs.at(-1), { settlementReason: 'ended', settlementFacts: { physicalStatus: 'failed' } });
    assert.equal(JSON.parse(fs.readFileSync(path.join(runDir, 'state.json'), 'utf8')).status, 'failed');
  });
});

// Casos extras, derivados da fonte (task-store.ts:531/586/615/1746): funções do task-store sem caso
// próprio em task-store.test.ts. Não entram na contagem N/M dos casos-fonte.
describe('OD169 · task-store, ramos sem caso-fonte', () => {
  let tempDir;
  let store;
  let db;
  let snapshot;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-strategy-task-store-extra-'));
    store = criarTaskStore({ arquivo: path.join(tempDir, 'app.sqlite') });
    db = store.db;
    snapshot = seedParents(db);
  });

  afterEach(() => {
    store.fechar();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('strategyTaskTurnsForRunIds projeta turnos só do dono autorizado e tolera banco sem tabelas', () => {
    const task = createTask(db, snapshot);
    const owner = { projectId: 'project-1', conversationId: 'conversation-1' };
    const turns = strategyTaskTurnsForRunIds(db, ['run-request', 'run-request', '', 'ordinary-run'], owner);
    assert.deepEqual([...turns.keys()], ['run-request']);
    assert.deepEqual(turns.get('run-request'), {
      taskExecutionId: task.taskExecutionId, taskRunIndex: 0, delivered: false, blocked: false, blockedText: null,
    });
    assert.equal(strategyTaskTurnsForRunIds(db, ['run-request'], { projectId: 'x', conversationId: 'y' }).size, 0);
    db.prepare(`UPDATE strategy_task_executions SET outcome = 'completed', deliverable_valid = 1
      WHERE task_execution_id = ?`).run(task.taskExecutionId);
    assert.equal(strategyTaskTurnsForRunIds(db, ['run-request'], owner).get('run-request').delivered, true);
    const empty = new DatabaseSync(':memory:');
    assert.equal(strategyTaskTurnsForRunIds(empty, ['run-request'], owner).size, 0);
    empty.close();
  });

  it('getAwaitingClarificationStrategyTaskExecution devolve o único dono e falha fechado com dois', () => {
    const owner = { projectId: 'project-1', conversationId: 'conversation-1' };
    assert.equal(getAwaitingClarificationStrategyTaskExecution(db, owner), null);
    const awaiting = (taskId, runId) => {
      const task = createTask(db, snapshot, runId, taskId);
      return compareAndTransitionStrategyTaskExecution(db, {
        taskExecutionId: task.taskExecutionId,
        expectedRevision: task.revision,
        to: { route: 'full_plan', inputStage: 'request', outcome: 'clarification_required', executionMode: null },
      });
    };
    const first = awaiting('task-a', 'run-a');
    assert.deepEqual(getAwaitingClarificationStrategyTaskExecution(db, owner), first);
    awaiting('task-b', 'run-b');
    throwsMessage(() => getAwaitingClarificationStrategyTaskExecution(db, owner), /multiple strategy tasks/i);
    const empty = new DatabaseSync(':memory:');
    assert.equal(getAwaitingClarificationStrategyTaskExecution(empty, owner), null);
    empty.close();
  });

  it('isInitialStrategyTaskRun só aceita a Run 0 dona do Bundle', () => {
    let task = createTask(db, snapshot);
    assert.equal(isInitialStrategyTaskRun(task, 'run-request'), true);
    task = compareAndTransitionStrategyTaskExecution(db, {
      taskExecutionId: task.taskExecutionId,
      expectedRevision: task.revision,
      to: { route: 'full_plan', inputStage: 'clarification', outcome: 'running', executionMode: null },
      nextRun: { runId: 'run-clarification', sourceRunId: 'run-request' },
    });
    assert.equal(isInitialStrategyTaskRun(task, 'run-clarification'), false);
    assert.equal(isInitialStrategyTaskRun(task, 'unknown-run'), false);
  });

  it('persistStrategyResumeText grava o pedido incremental uma vez e recusa troca ou dono errado', () => {
    const task = createTask(db, snapshot);
    const identity = persistStrategyResumeText(db, task.initialRunId, 'Retomar a tarefa congelada.');
    matches(identity, { kind: 'turn', schema: 'open-design.od-next-resume-request/v1', text: 'Retomar a tarefa congelada.' });
    assert.deepEqual(getStrategyTaskExecution(db, task.taskExecutionId).runs[0].resumeFinalText, identity);
    assert.deepEqual(persistStrategyResumeText(db, task.initialRunId, 'Retomar a tarefa congelada.'), identity);
    throwsMessage(() => persistStrategyResumeText(db, task.initialRunId, 'Outro pedido.'), /cannot change/i);
    throwsMessage(() => persistStrategyResumeText(db, task.initialRunId, '   '), /initial request/i);
    throwsMessage(() => persistStrategyResumeText(db, 'unknown-run', 'x'), /initial request/i);
  });
});
