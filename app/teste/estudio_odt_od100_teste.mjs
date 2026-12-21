import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLiveArtifact } from '../servidor/estudio/artefatos/vivos.mjs';

const validInput = () => ({
  title: 'Launch Metrics: Q2!',
  slug: 'launch-metrics-q2',
  sessionId: 'session-123',
  pinned: true,
  status: 'archived',
  preview: { type: 'html', entry: 'index.html' },
  document: {
    format: 'html_template_v1',
    templatePath: 'template.html',
    generatedPreviewPath: 'index.html',
    dataPath: 'data.json',
    dataJson: {
      title: 'Launch <Metrics>',
      owner: 'R&D & Ops',
      note: 'Use "quotes" and <tags> and \'apostrophes\'',
    },
  },
});

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od100-'));
  return { root, projectsRoot: path.join(root, 'projects') };
}

test('OD100 · cria artefato vivo e persiste campos e arquivos derivados', async () => {
  const { root, projectsRoot } = fixture();
  try {
    const now = new Date('2026-04-30T10:11:12.345Z');
    const templateHtml = '<h1>{{data.title}}</h1><p>{{data.owner}}</p><div>{{data.note}}</div>';
    const provenanceJson = {
      generatedAt: now.toISOString(),
      generatedBy: 'agent',
      notes: 'Explicit provenance',
      sources: [{ label: 'User prompt', type: 'user_input' }],
    };
    const record = await createLiveArtifact({
      projectsRoot,
      projectId: 'project-1',
      input: validInput(),
      templateHtml,
      provenanceJson,
      createdByRunId: 'run-123',
      now,
    });
    assert.deepEqual({
      schemaVersion: record.artifact.schemaVersion,
      projectId: record.artifact.projectId,
      sessionId: record.artifact.sessionId,
      createdByRunId: record.artifact.createdByRunId,
      title: record.artifact.title,
      slug: record.artifact.slug,
      status: record.artifact.status,
      pinned: record.artifact.pinned,
      preview: record.artifact.preview,
      refreshStatus: record.artifact.refreshStatus,
      createdAt: record.artifact.createdAt,
      updatedAt: record.artifact.updatedAt,
      document: record.artifact.document,
    }, {
      schemaVersion: 1,
      projectId: 'project-1',
      sessionId: 'session-123',
      createdByRunId: 'run-123',
      title: 'Launch Metrics: Q2!',
      slug: 'launch-metrics-q2',
      status: 'archived',
      pinned: true,
      preview: validInput().preview,
      refreshStatus: 'idle',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      document: validInput().document,
    });
    assert.match(record.artifact.id, /^la-launch-metrics-q2-[a-f0-9]{12}$/);
    assert.equal(fs.readFileSync(record.paths.artifactJsonPath, 'utf8'), `${JSON.stringify(record.artifact, null, 2)}\n`);
    assert.equal(fs.readFileSync(record.paths.templateHtmlPath, 'utf8'), templateHtml);
    assert.equal(fs.readFileSync(record.paths.dataJsonPath, 'utf8'), `${JSON.stringify(validInput().document.dataJson, null, 2)}\n`);
    assert.equal(fs.readFileSync(record.paths.provenanceJsonPath, 'utf8'), `${JSON.stringify(provenanceJson, null, 2)}\n`);
    assert.equal(fs.readFileSync(record.paths.refreshesJsonlPath, 'utf8'), '');
    assert.ok(fs.statSync(record.paths.snapshotsDir).isDirectory());
    const preview = fs.readFileSync(record.paths.generatedPreviewHtmlPath, 'utf8');
    assert.match(preview, /Launch &lt;Metrics&gt;/);
    assert.match(preview, /R&amp;D &amp; Ops/);
    assert.match(preview, /&quot;quotes&quot;.*&#39;apostrophes&#39;/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD100 · preserva permissão de refresh solicitada na fonte do documento', async () => {
  const { root, projectsRoot } = fixture();
  try {
    const input = validInput();
    input.document.sourceJson = {
      type: 'daemon_tool',
      toolName: 'project_files.read_json',
      input: { path: 'metrics.json' },
      refreshPermission: 'none',
    };
    const record = await createLiveArtifact({ projectsRoot, projectId: 'project-1', input });
    assert.equal(record.artifact.document.sourceJson.refreshPermission, 'none');
    assert.equal(JSON.parse(fs.readFileSync(record.paths.artifactJsonPath, 'utf8'))
      .document.sourceJson.refreshPermission, 'none');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD100 · rejeita campos reservados ao daemon na entrada de criação', async () => {
  const { root, projectsRoot } = fixture();
  try {
    await assert.rejects(createLiveArtifact({
      projectsRoot,
      projectId: 'project-1',
      input: {
        ...validInput(),
        id: 'artifact-1',
        projectId: 'other-project',
        createdAt: '2026-04-30T10:11:12.345Z',
        updatedAt: '2026-04-30T10:11:12.345Z',
        createdByRunId: 'run-123',
        schemaVersion: 99,
        refreshStatus: 'running',
        lastRefreshedAt: '2026-04-30T10:11:12.345Z',
      },
    }), (error) => {
      assert.equal(error.name, 'LiveArtifactStoreValidationError');
      for (const key of [
        'id', 'projectId', 'createdAt', 'updatedAt', 'createdByRunId',
        'schemaVersion', 'refreshStatus', 'lastRefreshedAt',
      ]) {
        assert.ok(error.issues.some((issue) => issue.path === key));
      }
      return true;
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
