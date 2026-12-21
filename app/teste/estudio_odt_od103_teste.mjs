import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createLiveArtifact, commitLiveArtifactRefreshCandidate }
    from '../servidor/estudio/artefatos/vivos.mjs';

const NOW = new Date('2026-04-30T11:01:00.000Z');

async function fixture() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'estudio-od103-'));
    const projectsRoot = path.join(root, 'projects');
    const created = await createLiveArtifact({
        projectsRoot,
        projectId: 'project-1',
        input: {
            title: 'Revenue',
            preview: { type: 'html', entry: 'index.html' },
            document: {
                format: 'html_template_v1',
                templatePath: 'template.html',
                generatedPreviewPath: 'index.html',
                dataPath: 'data.json',
                dataJson: { title: 'Revenue', revenue: 42 },
                sourceJson: {
                    type: 'daemon_tool',
                    toolName: 'project_files.read_json',
                    input: { path: 'metrics.json' },
                    outputMapping: {
                        dataPaths: [{ from: 'json.revenue', to: 'value' }],
                        transform: 'identity',
                    },
                    refreshPermission: 'manual_refresh_granted_for_read_only',
                },
            },
        },
        templateHtml: '<h1>{{data.title}}</h1><p>{{data.value}}</p>',
    });
    const refreshId = 'refresh-000001';
    await fs.writeFile(path.join(created.paths.artifactDir, 'refresh-state.json'),
        JSON.stringify({
            schemaVersion: 1,
            projectId: 'project-1',
            artifactId: created.artifact.id,
            nextRefreshOrdinal: 2,
        }));
    return { root, created, refreshId };
}

function candidateData() {
    return { title: 'Revenue', revenue: 42, value: 99 };
}

test('OD103 · commits document refresh candidates', async (t) => {
    const { root, created, refreshId } = await fixture();
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const committed = await commitLiveArtifactRefreshCandidate({
        projectsRoot: path.join(root, 'projects'),
        projectId: 'project-1',
        artifactId: created.artifact.id,
        refreshId,
        dataJson: candidateData(),
        now: NOW,
    });

    assert.equal(committed.artifact.refreshStatus, 'succeeded');
    assert.equal(committed.artifact.lastRefreshedAt, NOW.toISOString());
    assert.match(await fs.readFile(created.paths.dataJsonPath, 'utf8'), /"value": 99/);
    assert.match(await fs.readFile(created.paths.generatedPreviewHtmlPath, 'utf8'), /<p>99<\/p>/);
    const snapshotDir = path.join(created.paths.snapshotsDir, refreshId);
    assert.match(await fs.readFile(path.join(snapshotDir, 'artifact.json'), 'utf8'),
        /"lastRefreshedAt": "2026-04-30T11:01:00.000Z"/);
    assert.match(await fs.readFile(path.join(snapshotDir, 'data.json'), 'utf8'),
        /"value": 99/);
    assert.match(await fs.readFile(path.join(snapshotDir, 'index.html'), 'utf8'), /<p>99<\/p>/);
    assert.match(await fs.readFile(path.join(snapshotDir, 'template.html'), 'utf8'),
        /{{data.value}}/);
    assert.deepEqual(await fs.readdir(created.paths.snapshotsDir), [refreshId]);
    const state = JSON.parse(await fs.readFile(
        path.join(created.paths.artifactDir, 'refresh-state.json'), 'utf8'));
    assert.equal(state.lastCommittedRefreshId, refreshId);
    await assert.rejects(commitLiveArtifactRefreshCandidate({
        projectsRoot: path.join(root, 'projects'),
        projectId: 'project-1',
        artifactId: created.artifact.id,
        refreshId,
        dataJson: candidateData(),
        now: NOW,
    }), (error) => error.name === 'LiveArtifactStaleRefreshError');
});

test('OD103 · does not mutate live artifact files when refresh snapshot persistence fails', async (t) => {
    const { root, created, refreshId } = await fixture();
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const originalArtifact = await fs.readFile(created.paths.artifactJsonPath, 'utf8');
    const originalData = await fs.readFile(created.paths.dataJsonPath, 'utf8');
    const originalPreview = await fs.readFile(created.paths.generatedPreviewHtmlPath, 'utf8');
    await fs.rm(created.paths.snapshotsDir, { recursive: true, force: true });
    await fs.writeFile(created.paths.snapshotsDir, 'not a directory');

    await assert.rejects(commitLiveArtifactRefreshCandidate({
        projectsRoot: path.join(root, 'projects'),
        projectId: 'project-1',
        artifactId: created.artifact.id,
        refreshId,
        dataJson: candidateData(),
        now: NOW,
    }));
    assert.equal(await fs.readFile(created.paths.artifactJsonPath, 'utf8'), originalArtifact);
    assert.equal(await fs.readFile(created.paths.dataJsonPath, 'utf8'), originalData);
    assert.equal(await fs.readFile(created.paths.generatedPreviewHtmlPath, 'utf8'),
        originalPreview);
    const state = await fs.readFile(
        path.join(created.paths.artifactDir, 'refresh-state.json'), 'utf8');
    assert.doesNotMatch(state, /lastCommittedRefreshId/);
});

test('OD103 · does not mark refresh committed when live artifact file persistence fails', async (t) => {
    const { root, created, refreshId } = await fixture();
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await fs.rm(created.paths.provenanceJsonPath, { force: true });
    await fs.mkdir(created.paths.provenanceJsonPath);

    await assert.rejects(commitLiveArtifactRefreshCandidate({
        projectsRoot: path.join(root, 'projects'),
        projectId: 'project-1',
        artifactId: created.artifact.id,
        refreshId,
        dataJson: candidateData(),
        provenanceJson: {
            generatedAt: NOW.toISOString(),
            generatedBy: 'agent',
            sources: [{ label: 'test', type: 'user_input' }],
        },
        now: NOW,
    }));
    const state = await fs.readFile(
        path.join(created.paths.artifactDir, 'refresh-state.json'), 'utf8');
    assert.doesNotMatch(state, /lastCommittedRefreshId/);
});
