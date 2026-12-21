import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createLiveArtifact,
  getLiveArtifact,
  listLiveArtifacts,
} from '../servidor/estudio/artefatos/vivos.mjs';

function makeProjectsRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od101-'));
  return { root, projectsRoot: path.join(root, 'projects') };
}

function validCreateInput() {
  return {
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
  };
}

test('OD101 · lista resumos compactos sem arquivos internos', async () => {
  const { root, projectsRoot } = makeProjectsRoot();
  try {
    const older = await createLiveArtifact({
      projectsRoot,
      projectId: 'project-1',
      input: validCreateInput(),
      now: new Date('2026-04-30T10:11:12.345Z'),
    });
    const newer = await createLiveArtifact({
      projectsRoot,
      projectId: 'project-1',
      input: {
        ...validCreateInput(),
        title: 'Current Health',
        slug: 'current-health',
      },
      now: new Date('2026-04-30T10:12:12.345Z'),
    });

    const summaries = await listLiveArtifacts({ projectsRoot, projectId: 'project-1' });

    assert.deepEqual(summaries.map((artifact) => artifact.id), [
      newer.artifact.id,
      older.artifact.id,
    ]);
    assert.deepEqual({
      id: summaries[0].id,
      projectId: summaries[0].projectId,
      title: summaries[0].title,
      hasDocument: summaries[0].hasDocument,
    }, {
      id: newer.artifact.id,
      projectId: 'project-1',
      title: 'Current Health',
      hasDocument: true,
    });
    assert.deepEqual({
      id: summaries[1].id,
      hasDocument: summaries[1].hasDocument,
    }, { id: older.artifact.id, hasDocument: true });
    assert.equal(Object.hasOwn(summaries[0], 'document'), false);
    assert.doesNotMatch(JSON.stringify(summaries), /snapshots|template\.html|data\.json/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD101 · lê registro completo usando data.json como fonte de verdade', async () => {
  const { root, projectsRoot } = makeProjectsRoot();
  try {
    const created = await createLiveArtifact({
      projectsRoot,
      projectId: 'project-1',
      input: validCreateInput(),
      now: new Date('2026-04-30T10:11:12.345Z'),
    });
    const diskDataJson = {
      title: 'Disk Title',
      owner: 'Disk Owner',
      note: 'From data.json',
    };
    fs.writeFileSync(
      created.paths.dataJsonPath,
      `${JSON.stringify(diskDataJson, null, 2)}\n`,
      'utf8',
    );

    const record = await getLiveArtifact({
      projectsRoot,
      projectId: 'project-1',
      artifactId: created.artifact.id,
    });

    assert.deepEqual(record.artifact, {
      ...created.artifact,
      document: { ...created.artifact.document, dataJson: diskDataJson },
    });
    assert.deepEqual(record.paths, created.paths);
    assert.deepEqual({
      format: record.artifact.document.format,
      templatePath: record.artifact.document.templatePath,
      generatedPreviewPath: record.artifact.document.generatedPreviewPath,
      dataPath: record.artifact.document.dataPath,
    }, {
      format: 'html_template_v1',
      templatePath: 'template.html',
      generatedPreviewPath: 'index.html',
      dataPath: 'data.json',
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD101 · lê o estado persistido atualizado do artefato', async () => {
  const { root, projectsRoot } = makeProjectsRoot();
  try {
    const created = await createLiveArtifact({
      projectsRoot,
      projectId: 'project-1',
      input: validCreateInput(),
      templateHtml: '<h1>{{data.title}}</h1>',
    });
    const failedArtifact = {
      ...created.artifact,
      refreshStatus: 'failed',
      updatedAt: '2026-04-30T10:03:00.000Z',
    };
    fs.writeFileSync(
      created.paths.artifactJsonPath,
      `${JSON.stringify(failedArtifact, null, 2)}\n`,
      'utf8',
    );

    const record = await getLiveArtifact({
      projectsRoot,
      projectId: 'project-1',
      artifactId: created.artifact.id,
    });

    assert.deepEqual({
      refreshStatus: record.artifact.refreshStatus,
      updatedAt: record.artifact.updatedAt,
    }, {
      refreshStatus: 'failed',
      updatedAt: '2026-04-30T10:03:00.000Z',
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD101 · rejeita ID inválido e artefato ausente durante leitura', async () => {
  const { root, projectsRoot } = makeProjectsRoot();
  try {
    await assert.rejects(
      getLiveArtifact({
        projectsRoot,
        projectId: 'project-1',
        artifactId: '../artifact',
      }),
      /invalid live artifact id/,
    );
    await assert.rejects(
      getLiveArtifact({
        projectsRoot,
        projectId: 'project-1',
        artifactId: 'missing-artifact',
      }),
      { code: 'ENOENT' },
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('OD101 · retorna lista vazia sem armazenamento de artefatos vivos', async () => {
  const { root, projectsRoot } = makeProjectsRoot();
  try {
    assert.deepEqual(
      await listLiveArtifacts({ projectsRoot, projectId: 'project-1' }),
      [],
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
