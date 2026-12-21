import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildDeckRenderInput } from '../servidor/estudio/exportar/exportar.mjs';

describe('OD117 · buildDeckRenderInput', () => {
it('injeta fallback do deck-stage antes da renderização desktop', async () => {
    const projectsRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'od-deck-render-input-'));
    const projectId = 'project-1';
    const projectDir = path.join(projectsRoot, projectId);
    await fs.mkdir(projectDir, { recursive: true });
    const html = `<!doctype html>
<html>
  <body>
    <deck-stage width="1920" height="1080">
      <section class="slide">One</section>
      <section class="slide">Two</section>
    </deck-stage>
    <script>
    /**
     * Original runtime was truncated while documenting a speaker notes tag.
     * Example marker: <script type="application/json" id="speaker-notes">
    []
    </script>
  </body>
</html>`;
    await fs.writeFile(path.join(projectDir, 'broken-deck.html'), html);

    try {
        const request = await buildDeckRenderInput({
            daemonUrl: 'http://127.0.0.1:60636',
            deck: true,
            fileName: 'broken-deck.html',
            projectId,
            projectsRoot,
        });

        assert.ok(request.input.html.includes('data-od-deck-stage-fallback'));
        assert.ok(request.input.html.includes("window.customElements.define('deck-stage'"));
        assert.ok(request.input.html.includes('type: "od:slide-state"'));
        assert.ok(request.input.html.includes('protocolVersion: 1'));
    } finally {
        await fs.rm(projectsRoot, { recursive: true, force: true });
    }
});

it('usa sourceHtml fornecido em vez do arquivo atual', async () => {
    const projectsRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'od-deck-render-input-'));
    const projectId = 'project-1';
    const projectDir = path.join(projectsRoot, projectId);
    await fs.mkdir(projectDir, { recursive: true });
    await fs.writeFile(
        path.join(projectDir, 'deck.html'),
        '<html><body>Current deck</body></html>',
    );

    try {
        const request = await buildDeckRenderInput({
            daemonUrl: 'http://127.0.0.1:60636',
            deck: true,
            fileName: 'deck.html',
            projectId,
            projectsRoot,
            sourceHtml: '<html><body>Historical deck version</body></html>',
        });

        assert.ok(request.input.html.includes('Historical deck version'));
        assert.ok(!request.input.html.includes('Current deck'));
        assert.equal(
            request.input.baseHref,
            'http://127.0.0.1:60636/api/projects/project-1/raw/',
        );
    } finally {
        await fs.rm(projectsRoot, { recursive: true, force: true });
    }
});
});
