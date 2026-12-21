import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { criarEstudio } from '../servidor/estudio/estudio.mjs';
import { criarEstudioOnda3, registrarEstudioOnda3 } from '../servidor/estudio/artefatos/rotas.mjs';

test('OD106 · refresh registrado usa executor, persiste preview e respeita a permissão', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'od106-ui-'));
    const routes = new Map();
    const router = {
        escrita: (route, fn) => routes.set(`POST ${route}`, fn),
        leitura: (route, fn) => routes.set(`GET ${route}`, fn),
    };
    const raizProjetos = path.join(root, 'studio', 'projetos');
    const api = criarEstudioOnda3({
        raizProjetos,
        raizDados: path.join(root, 'data'),
    });
    const eventos = [{ type: 'turn.start', turn: 7 }];
    const harness = {
        novaSessao: () => ({ sessao: 'od106-session' }),
        desde: () => ({ eventos }),
    };
    const estudio = criarEstudio({
        raiz: path.join(root, 'studio'),
        harness: () => harness,
        artefatosVivos: () => api,
    });
    registrarEstudioOnda3(router, api);
    const q = (values) => new URLSearchParams(values);
    try {
        const createdProject = estudio.criarProjeto({ nome: 'Projeto sintético OD106', kind: 'live-artifact' });
        estudio.obter(createdProject.id);
        const projectDir = path.join(raizProjetos, createdProject.id);
        await fs.writeFile(path.join(projectDir, 'dados.json'), JSON.stringify({ title: 'P106-SINTETICO-731', total: 17 }));
        const list = routes.get('GET /api/k/estudio/live-artifacts');
        const refresh = routes.get('POST /api/k/estudio/live-artifacts/refresh');
        const preview = routes.get('GET /api/k/estudio/live-artifacts/preview');
        assert.equal(typeof routes.get('POST /api/k/estudio/live-artifacts'), 'function');
        assert.equal(routes.has('POST /api/k/estudio/live-artifacts/create'), false);
        const input = (refreshPermission) => ({
            title: 'Painel sintético',
            preview: { type: 'html', entry: 'index.html' },
            document: {
                format: 'html_template_v1',
                templatePath: 'template.html',
                generatedPreviewPath: 'index.html',
                dataPath: 'data.json',
                dataJson: { total: 0 },
                sourceJson: {
                    type: 'local_file',
                    input: { path: 'dados.json' },
                    refreshPermission,
                    outputMapping: { dataPaths: [
                        { from: 'json.title', to: 'title' },
                        { from: 'json.total', to: 'total' },
                    ] },
                },
            },
        });
        const proposal = estudio.confere({
            ferramenta: 'criar_artefato_vivo',
            argumentos: {
                input: input('manual_refresh_granted_for_read_only'),
                templateHtml: '<h1>{{data.title}}</h1><p>{{data.total}}</p>',
            },
        }, { sessao: createdProject.sessao });
        const created = await estudio.chamar(proposal);
        const record = JSON.parse(created.texto);
        const projectId = createdProject.id;
        assert.equal(record.artifact.projectId, projectId);
        assert.equal(record.artifact.createdByRunId, 'od106-session:7');
        assert.equal(record.artifact.document.sourceJson.refreshPermission,
            'manual_refresh_granted_for_read_only');
        assert.throws(() => estudio.confere({
            ferramenta: 'criar_artefato_vivo',
            argumentos: { input: { ...input('none'), createdByRunId: 'forjado' }, templateHtml: '<p></p>' },
        }, { sessao: createdProject.sessao }), /Projeto e execução do artefato são determinados pelo servidor/);
        const listed = await list(q({ projeto: projectId }));
        assert.equal(listed[0].id, record.artifact.id);
        const result = await refresh({ projeto: projectId, artifactId: record.artifact.id });
        assert.equal(result.refresh.status, 'succeeded');
        assert.match(result.previewHtml, /P106-SINTETICO-731/);
        assert.match(result.previewHtml, />17</);
        const saved = await preview(q({ projeto: projectId, artifactId: record.artifact.id }));
        assert.equal(saved.html, result.previewHtml);
        const history = await routes.get('GET /api/k/estudio/live-artifacts/refreshes')(
            q({ projeto: projectId, artifactId: record.artifact.id }),
        );
        assert.deepEqual(history.map((entry) => [entry.sequence, entry.step, entry.status]), [
            [0, 'refresh:start', 'running'],
            [1, 'document', 'running'],
            [2, 'document', 'succeeded'],
            [3, 'refresh:commit', 'succeeded'],
        ]);
        assert.ok(history.every((entry) => entry.refreshId === result.refresh.id));
        assert.ok(history[2].durationMs >= 0);

        const deniedProposal = estudio.confere({
            ferramenta: 'criar_artefato_vivo',
            argumentos: {
                input: input('none'),
                templateHtml: '<h1>{{data.title}}</h1>',
            },
        }, { sessao: createdProject.sessao });
        const denied = JSON.parse((await estudio.chamar(deniedProposal)).texto);
        await assert.rejects(
            refresh({ projeto: projectId, artifactId: denied.artifact.id }),
            (error) => error.status === 400 && /Refresh is disabled for this artifact source/.test(error.message),
        );
        const deniedAfter = (await list(q({ projeto: projectId })))
            .find((item) => item.id === denied.artifact.id);
        assert.equal(deniedAfter.refreshStatus, 'failed');
        const deniedHistory = await routes.get('GET /api/k/estudio/live-artifacts/refreshes')(
            q({ projeto: projectId, artifactId: denied.artifact.id }),
        );
        assert.deepEqual(deniedHistory.map((item) => item.step), [
            'refresh:start', 'refresh:failed',
        ]);
        assert.ok(deniedHistory.every((entry) => Number.isSafeInteger(entry.sequence)));
        assert.ok(deniedHistory[1].durationMs >= 0);

        const staleProposal = estudio.confere({
            ferramenta: 'criar_artefato_vivo',
            argumentos: {
                input: input('manual_refresh_granted_for_read_only'),
                templateHtml: '<h1>{{data.title}}</h1>',
            },
        }, { sessao: createdProject.sessao });
        const stale = JSON.parse((await estudio.chamar(staleProposal)).texto);
        const staleLock = path.join(raizProjetos, projectId, '.live-artifacts',
            stale.artifact.id, 'refresh.lock');
        await fs.writeFile(staleLock, JSON.stringify({
            projectId,
            artifactId: stale.artifact.id,
            refreshId: 'refresh-abandoned',
            lockId: 'synthetic-abandoned-lock',
            acquiredAt: new Date(Date.now() - 180_000).toISOString(),
        }));
        await refresh({ projeto: projectId, artifactId: stale.artifact.id });
        const staleHistory = await routes.get('GET /api/k/estudio/live-artifacts/refreshes')(
            q({ projeto: projectId, artifactId: stale.artifact.id }),
        );
        assert.equal(staleHistory[0].step, 'refresh:crash_recovery');
        assert.equal(staleHistory[0].error.code, 'REFRESH_CRASH_RECOVERY_TIMEOUT');
        assert.equal(staleHistory.at(-1).step, 'refresh:commit');

        const githubProposal = estudio.confere({
            ferramenta: 'criar_artefato_vivo',
            argumentos: {
                input: {
                ...input('manual_refresh_granted_for_read_only'),
                slug: 'sintetico-github',
                document: {
                    ...input('manual_refresh_granted_for_read_only').document,
                    dataJson: { repository: {
                        starCount: 10, starCountFormatted: '10',
                        fullName: 'synthetic/demo', url: 'https://github.com/synthetic/demo',
                        fetchedAt: '2026-01-01T00:00:00.000Z', fetchedDate: 'Jan 1, 2026',
                    } },
                    sourceJson: {
                        type: 'daemon_tool',
                        toolName: 'public_github_repository_metric',
                        refreshPermission: 'manual_refresh_granted_for_read_only',
                        input: { url: 'https://api.github.com/repos/synthetic/demo' },
                        outputMapping: { dataPaths: [
                            { from: 'stargazers_count', to: 'repository.starCount' },
                            { from: 'full_name', to: 'repository.fullName' },
                            { from: 'html_url', to: 'repository.url' },
                        ], transform: 'metric_summary' },
                    },
                },
            },
                templateHtml: '<h1>{{data.repository.starCount}}</h1>',
            },
        }, { sessao: createdProject.sessao });
        const github = JSON.parse((await estudio.chamar(githubProposal)).texto);
        const originalFetch = globalThis.fetch;
        globalThis.fetch = async () => ({
            ok: true,
            json: async () => ({
                stargazers_count: 12987,
                full_name: 'synthetic/demo',
                html_url: 'https://github.com/synthetic/demo',
                updated_at: '2026-05-01T00:00:00.000Z',
            }),
        });
        try {
            await refresh({ projeto: projectId, artifactId: github.artifact.id });
            const githubPreview = await preview(q({
                projeto: projectId, artifactId: github.artifact.id,
            }));
            assert.match(githubPreview.html, />12987</);
            assert.equal(githubPreview.data.repository.starCountFormatted, '12,987');
            assert.equal(githubPreview.data.repository.fetchedDate, 'May 1, 2026');

        }
        finally {
            globalThis.fetch = originalFetch;
        }
    }
    finally {
        await api.chatMaintenance.stop();
        await fs.rm(root, { recursive: true, force: true });
    }
});
