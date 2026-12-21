import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { criarEstudio } from '../servidor/estudio/estudio.mjs';
import { encaminharEnvioEstudio } from '../servidor/estudio/encaminhar-envio.mjs';
import { criarTaskStore } from '../servidor/estudio/estrategias.mjs';
import { getStrategyTaskExecution } from '../servidor/estudio/estrategias/task-store.mjs';
import { getSnapshot } from '../servidor/estudio/estrategias/snapshots.mjs';
import { runIntakePreflight } from '../servidor/estudio/estrategias.mjs';
import {
  prepararRunOdNext,
  perfilOdNextParaProjeto,
} from '../servidor/estudio/preparar-run-od.mjs';

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'od167-preclaim-'));
test.after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

test('OD167 · perfis automáticos cobrem só os bindings OD elegíveis', () => {
  const casos = [
    [{ kind: 'prototype' }, 'prototype'],
    [{ kind: 'deck' }, 'ppt'],
    [{ kind: 'prototype', metadata: { intent: 'marketing' } }, 'marketing'],
    [{ kind: 'video', metadata: { intent: 'hyperframes' } }, 'hyperframes'],
    [{ kind: 'video', metadata: { intent: 'motion-design' } }, 'motion-design'],
    [{ kind: 'video' }, null],
    [{ kind: 'image' }, null],
    [{ kind: 'document' }, null],
    [{ kind: 'audio' }, null],
    [{ kind: 'prototype', metadata: { intent: 'unknown' } }, null],
  ];
  for (const [project, expected] of casos) {
    assert.equal(perfilOdNextParaProjeto(project), expected, JSON.stringify(project));
  }
});

function harness(dir) {
  return criarHarness({
    dir: path.join(dir, 'harness'),
    raiz: dir,
    home: dir,
    soLeitura: true,
    motor: async function* () {},
  });
}

test('OD167 · congela inputs, Bundle e task antes do claim do turno', () => {
  // porta de apps/daemon/src/routes/runs.ts:2539-2596
  const root = path.join(BASE, 'pass');
  fs.mkdirSync(root);
  const h = harness(root);
  const { sessao } = h.novaSessao();
  const store = criarTaskStore({ arquivo: path.join(root, 'estrategias/task-store.sqlite') });
  assert.deepEqual(store.db.prepare('PRAGMA table_info(projects)').all().map(c => c.name),
    ['id', 'created_at', 'updated_at']);
  assert.deepEqual(store.db.prepare('PRAGMA table_info(conversations)').all().map(c => c.name),
    ['id', 'project_id', 'created_at', 'updated_at']);
  fs.writeFileSync(path.join(root, 'index.html'), '<main>protótipo sintético</main>');
  let prepared, runId;
  h.enviar(sessao, 'Pedido inteiramente sintético para teste.', null, {}, {
    beforeClaimCommit: run => {
      runId = run.id;
      prepared = prepararRunOdNext({
        store,
        raiz: root,
        assets: path.resolve('servidor/estudio/od'),
        projectId: 'projeto_od167',
        conversationId: sessao,
        texto: 'Pedido inteiramente sintético para teste.',
        systemPrompt: 'System prompt sintético de teste.',
        run,
        project: {
          kind: 'prototype',
          dir: root,
          files: ['index.html'],
          comments: [{ text: 'comentário sintético' }],
          linkedDirs: ['referencias'],
          mcpServers: [{ id: 'servidor-sintetico' }],
        },
      });
    },
  });
  const task = getStrategyTaskExecution(store.db, prepared.taskExecutionId);
  const manifestPath = path.join(root, 'task-input-snapshots', prepared.taskExecutionId, 'manifest.json');
  const manifest = fs.readFileSync(manifestPath);
  const manifestJson = JSON.parse(manifest);
  const snapshot = getSnapshot(store.db, task.snapshotId);
  assert.equal(store.db.prepare('SELECT id, created_at, updated_at FROM projects WHERE id = ?')
    .get('projeto_od167').id, 'projeto_od167');
  assert.equal(store.db.prepare('SELECT id, project_id FROM conversations WHERE id = ?')
    .get(sessao).project_id, 'projeto_od167');
  assert.equal(task.initialRunId, runId);
  const start = h.desde(sessao).eventos.find(event => event.type === 'turn.start');
  assert.equal(start.payload.run_id, task.initialRunId);
  assert.equal(task.frozenInputIdentity.taskInputManifestSha256, hash(manifest));
  assert.equal(task.promptBundleSha256, prepared.task.promptBundleSha256);
  assert.equal(prepared.rolloutDecision.effectiveMode, 'active');
  assert.equal(manifestJson.taskConfiguration.taskType, 'prototype');
  assert.equal(manifestJson.files.length, 1);
  assert.equal(manifestJson.files[0].sha256, hash(Buffer.from('<main>protótipo sintético</main>')));
  assert.deepEqual(manifestJson.requestInputFacts.comments, { count: 1 });
  assert.equal(manifestJson.requestInputFacts.workspace.linkedDirectories.length, 1);
  assert.equal(manifestJson.requestInputFacts.mcp.serverCount, 1);
  assert.equal(snapshot.inputs.projectFiles[0].sha256, manifestJson.files[0].sha256);
  assert.equal(snapshot.inputs.comments[0].text, 'comentário sintético');
  assert.equal(snapshot.mcpServers[0].id, 'servidor-sintetico');
  assert.match(prepared.promptBundleText, /open_design_prompt_bundle/);
  assert.match(prepared.promptBundleText, /discovery-question-form/);
  assert.equal(h.desde(sessao).eventos.filter(event => event.type === 'turn.start').length, 1);
  store.fechar();
});

test('OD167 · falha de preparo não grava nem inicia o turno', () => {
  // porta de apps/daemon/src/routes/runs.ts:2614-2642
  const root = path.join(BASE, 'fail');
  fs.mkdirSync(root);
  const store = criarTaskStore({ arquivo: path.join(root, 'estrategias/task-store.sqlite') });
  let motorChamado = false;
  const failedHarness = criarHarness({
    dir: path.join(root, 'failed-harness'),
    raiz: root,
    home: root,
    soLeitura: true,
    motor: async function* () { motorChamado = true; },
  });
  const failedSession = failedHarness.novaSessao().sessao;
  assert.throws(() => failedHarness.enviar(failedSession, 'Pedido de teste.', null, {}, {
    beforeClaimCommit: run => prepararRunOdNext({
      store,
      raiz: root,
      assets: path.join(root, 'assets-inexistentes'),
      projectId: 'projeto_od167_falha',
      conversationId: failedSession,
      texto: 'Pedido de teste.',
      systemPrompt: 'System prompt de teste.',
      run,
      project: { kind: 'prototype' },
    }),
  }));
  assert.equal(failedHarness.desde(failedSession).eventos.some(event => event.type === 'turn.start'), false);
  assert.equal(failedHarness.desde(failedSession).eventos.some(event => event.type === 'message.user'), false);
  assert.equal(motorChamado, false);
  store.fechar();
});

test('OD167 · rollback remove snapshot parcial e linhas do task-store', () => {
  const root = path.join(BASE, 'rollback');
  fs.mkdirSync(root);
  const store = criarTaskStore({ arquivo: path.join(root, 'estrategias/task-store.sqlite') });
  const h = harness(root);
  const session = h.novaSessao().sessao;
  assert.throws(() => h.enviar(session, 'Pedido de teste.', null, {}, {
    beforeClaimCommit: run => prepararRunOdNext({
      store,
      raiz: root,
      assets: path.resolve('servidor/estudio/od'),
      projectId: 'projeto_rollback',
      conversationId: session,
      texto: 'Pedido de teste.',
      systemPrompt: 'System prompt de teste.',
      run,
      project: { kind: 'prototype', files: ['nao-existe.html'] },
    }),
  }));
  assert.equal(fs.existsSync(path.join(root, 'task-input-snapshots')), false);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS count FROM applied_plugin_snapshots').get().count, 0);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS count FROM strategy_task_executions').get().count, 0);
  assert.equal(h.desde(session).eventos.some(event => event.type === 'turn.start'), false);
  store.fechar();
});

test('OD167 · resolver preflight bloqueia inputs e dependências indisponíveis', () => {
  // porte de apps/daemon/tests/strategies/od-next/resolver.test.ts:7-27.
  assert.deepEqual(runIntakePreflight({
    inputRefs: [
      { id: 'request', accessible: true },
      { id: 'brand', accessible: false },
    ],
    selectedAgentAvailable: true,
    taskProfileAvailable: false,
    dependencies: [{ id: 'font', available: false }],
  }), {
    status: 'blocked',
    reasonCodes: [
      'od_next_preflight_input_unavailable:brand',
      'od_next_preflight_task_profile_unavailable',
      'od_next_preflight_dependency_unavailable:font',
    ],
  });
});

test('OD167 · resolver preflight aprova inputs utilizáveis', () => {
  // porte de apps/daemon/tests/strategies/od-next/resolver.test.ts:29-43.
  assert.deepEqual(runIntakePreflight({
    inputRefs: [{ id: 'request', accessible: true }],
    selectedAgentAvailable: true,
    taskProfileAvailable: true,
    dependencies: [],
  }), { status: 'passed', reasonCodes: [] });
});

test('OD167 · Estudio usa encaminhamento Koema UI e o hook real do harness', async () => {
  // Integração executa Estudio → adaptador usado por koema-ui.mjs → harness.mjs.
  const uiSource = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(uiSource, /import \{ encaminharEnvioEstudio \}/);
  assert.match(uiSource, /encaminharEnvioEstudio\(\s*HARNESS, sessao, pedido, origem, options/);
  const root = path.join(BASE, 'integracao-viva');
  fs.mkdirSync(root);
  const h = harness(root);
  const api = criarEstudio({
    raiz: path.join(root, 'estudio'),
    harness: () => h,
    assets: path.resolve('servidor/estudio/od'),
    enviar: (sessao, texto, origem, opcoes) => encaminharEnvioEstudio(
      h, sessao, texto, origem, opcoes,
    ),
  });
  const { id } = api.criarProjeto({ nome: 'Protótipo sintético', kind: 'prototype' });
  await api.enviar({ projeto: id, texto: 'Crie um protótipo sintético.' });
  const project = api.obter(id);
  assert.ok(project.strategyTaskExecution);
  assert.equal(project.strategyTaskExecution.initialRunId,
    h.desde(project.sessao).eventos.find(event => event.type === 'turn.start').payload.run_id);
  assert.equal(project.odNextRolloutDecision.effectiveMode, 'active');
  const manifest = JSON.parse(fs.readFileSync(path.join(
    root,
    'estudio',
    'task-input-snapshots',
    project.strategyTaskExecution.taskExecutionId,
    'manifest.json',
  )));
  assert.equal(manifest.taskConfiguration.taskType, 'prototype');
  assert.equal(h.desde(project.sessao).eventos.filter(event => event.type === 'turn.start').length, 1);
});
