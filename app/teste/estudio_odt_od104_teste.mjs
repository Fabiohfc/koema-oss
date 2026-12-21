import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
    createLiveArtifact,
    regenerateLiveArtifactPreview,
} from '../servidor/estudio/artefatos/vivos.mjs';

test('OD104 · regenera a prévia usando template.html e data.json persistidos', async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'koema-od104-'));
    const projectsRoot = path.join(tempRoot, 'projects');
    try {
        const created = await createLiveArtifact({
            projectsRoot,
            projectId: 'project-1',
            input: {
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
                    dataJson: { title: 'Launch <Metrics>', owner: 'R&D & Ops' },
                },
            },
            templateHtml: '<h1>{{data.title}}</h1><p>{{data.owner}}</p>',
        });
        await fs.writeFile(
            created.paths.dataJsonPath,
            `${JSON.stringify({ title: 'Disk <Title>', owner: 'Disk & Owner' }, null, 2)}\n`,
            'utf8',
        );

        const rendered = await regenerateLiveArtifactPreview({
            projectsRoot,
            projectId: 'project-1',
            artifactId: created.artifact.id,
        });

        assert.equal(rendered.html, '<h1>Disk &lt;Title&gt;</h1><p>Disk &amp; Owner</p>');
        assert.equal(await fs.readFile(created.paths.generatedPreviewHtmlPath, 'utf8'), rendered.html);
    }
    finally {
        await fs.rm(tempRoot, { recursive: true, force: true });
    }
});
