import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executeLocalDaemonRefreshSource } from '../servidor/estudio/artefatos/vivos.mjs';

async function makeProjectsRoot() {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'od106-'));
    await fs.promises.mkdir(path.join(root, 'project-1'));
    return root;
}

async function writeProjectFile(root, projectId, name, contents) {
    const file = path.join(root, projectId, name);
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(file, contents);
}

describe('OD106 · executeLocalDaemonRefreshSource', () => {
    // porta de apps/daemon/tests/live-artifacts-store.test.ts:1056.
    test('executa busca e leitura JSON local com saída limitada', async () => {
        const projectsRoot = await makeProjectsRoot();
        try {
            await writeProjectFile(
                projectsRoot,
                'project-1',
                'metrics.json',
                JSON.stringify({
                    title: 'Q2 Metrics',
                    rows: [{ name: 'Revenue', value: 42 }],
                }),
            );
            await writeProjectFile(
                projectsRoot,
                'project-1',
                'notes/report.md',
                'Launch dashboard mentions Revenue and activation.',
            );
            const search = await executeLocalDaemonRefreshSource({
                projectsRoot,
                projectId: 'project-1',
                source: {
                    type: 'daemon_tool',
                    toolName: 'project_files.search',
                    input: { query: 'Revenue', maxResults: 10 },
                    refreshPermission: 'manual_refresh_granted_for_read_only',
                },
            });
            assert.equal(search.toolName, 'project_files.search');
            assert.equal(search.query, 'Revenue');
            assert.equal(search.count, 2);
            assert.ok(search.matches.some((match) => match.path === 'metrics.json'));
            assert.ok(search.matches.some((match) => (
                match.path === 'notes/report.md' && match.preview.includes('Revenue')
            )));

            const longReport = `${'Prefixo sintético. '.repeat(12)}Busca Q106 localizada. `
                + `${'Sufixo neutro. '.repeat(12)}`;
            await writeProjectFile(projectsRoot, 'project-1', 'notes/long.md', longReport);
            const centeredSearch = await executeLocalDaemonRefreshSource({
                projectsRoot,
                projectId: 'project-1',
                source: {
                    type: 'daemon_tool',
                    toolName: 'project_files.search',
                    input: { query: 'Busca Q106 localizada', maxResults: 10 },
                    refreshPermission: 'manual_refresh_granted_for_read_only',
                },
            });
            const longMatch = centeredSearch.matches.find((match) => match.path === 'notes/long.md');
            assert.ok(longMatch.preview.includes('Busca Q106 localizada'));
            assert.ok(longMatch.preview.startsWith('…'));
            assert.equal(longMatch.kind, 'text');
            assert.equal(longMatch.mime, 'text/markdown; charset=utf-8');

            const byNameContents = 'conteúdo sem a consulta';
            await writeProjectFile(projectsRoot, 'project-1', 'by-name-only.bin', byNameContents);
            const byName = await executeLocalDaemonRefreshSource({
                projectsRoot,
                projectId: 'project-1',
                source: {
                    type: 'daemon_tool',
                    toolName: 'project_files.search',
                    input: { query: 'by-name-only', maxResults: 10 },
                    refreshPermission: 'manual_refresh_granted_for_read_only',
                },
            });
            assert.equal(byName.count, 1);
            assert.equal(byName.matches[0].path, 'by-name-only.bin');
            assert.equal(byName.matches[0].name, 'by-name-only.bin');
            assert.equal(byName.matches[0].size, Buffer.byteLength(byNameContents));
            assert.equal(byName.matches[0].kind, 'binary');
            assert.equal(byName.matches[0].mime, 'application/octet-stream');

            const localFile = await executeLocalDaemonRefreshSource({
                projectsRoot,
                projectId: 'project-1',
                source: {
                    type: 'local_file',
                    input: { path: 'metrics.json' },
                    refreshPermission: 'manual_refresh_granted_for_read_only',
                },
            });
            assert.deepEqual(localFile, {
                toolName: 'project_files.read_json',
                path: 'metrics.json',
                size: Buffer.byteLength(JSON.stringify({
                    title: 'Q2 Metrics',
                    rows: [{ name: 'Revenue', value: 42 }],
                })),
                json: {
                    title: 'Q2 Metrics',
                    rows: [{ name: 'Revenue', value: 42 }],
                },
            });

            const daemonTool = await executeLocalDaemonRefreshSource({
                projectsRoot,
                projectId: 'project-1',
                source: {
                    type: 'daemon_tool',
                    toolName: 'project_files.read_json',
                    input: { path: 'metrics.json' },
                    refreshPermission: 'manual_refresh_granted_for_read_only',
                },
            });
            assert.equal(daemonTool.toolName, 'project_files.read_json');
            assert.equal(daemonTool.path, 'metrics.json');
            assert.deepEqual(daemonTool.json, {
                title: 'Q2 Metrics',
                rows: [{ name: 'Revenue', value: 42 }],
            });

            await assert.rejects(executeLocalDaemonRefreshSource({
                projectsRoot,
                projectId: 'project-1',
                source: {
                    type: 'daemon_tool',
                    toolName: 'project_files.read_json',
                    input: { path: '../secret.json' },
                    refreshPermission: 'manual_refresh_granted_for_read_only',
                },
            }), /invalid file name|path escapes|reserved project path/);
        }
        finally {
            await fs.promises.rm(projectsRoot, { recursive: true, force: true });
        }
    });

    // porta de apps/daemon/tests/live-artifacts-store.test.ts:1179.
    test('executa git.summary sem escrita quando a pasta não é repositório', async () => {
        const projectsRoot = await makeProjectsRoot();
        try {
            await writeProjectFile(
                projectsRoot,
                'project-1',
                'index.html',
                '<h1>Draft</h1>',
            );
            const summary = await executeLocalDaemonRefreshSource({
                projectsRoot,
                projectId: 'project-1',
                source: {
                    type: 'daemon_tool',
                    toolName: 'git.summary',
                    input: { maxCommits: 5 },
                    refreshPermission: 'manual_refresh_granted_for_read_only',
                },
            });
            assert.deepEqual(summary, {
                toolName: 'git.summary',
                isRepository: false,
                branch: '',
                status: [],
                recentCommits: [],
                diffStat: [],
            });
        }
        finally {
            await fs.promises.rm(projectsRoot, { recursive: true, force: true });
        }
    });

    test('executa public_github_repository_metric com fetch injetado e saída limitada', async () => {
        const originalFetch = globalThis.fetch;
        const calls = [];
        globalThis.fetch = async (url, options) => {
            calls.push({ url: String(url), options });
            return {
                ok: true,
                json: async () => ({ stargazers_count: 19, full_name: 'synthetic/demo', private: false,
                    owner: { login: 'discarded' } }),
            };
        };
        try {
            const result = await executeLocalDaemonRefreshSource({
                projectsRoot: '/synthetic/projects',
                projectId: 'project-1',
                source: {
                    type: 'daemon_tool',
                    toolName: 'public_github_repository_metric',
                    input: {
                        url: 'https://api.github.com/repos/synthetic/demo?ignored=1',
                        fields: ['stargazers_count', 'full_name', 'private', 'owner'],
                    },
                    refreshPermission: 'manual_refresh_granted_for_read_only',
                },
                signal: new AbortController().signal,
            });
            assert.deepEqual(result, {
                toolName: 'public_github_repository_metric',
                stargazers_count: 19,
                full_name: 'synthetic/demo',
                private: false,
            });
            assert.equal(calls[0].url, 'https://api.github.com/repos/synthetic/demo');
            assert.equal(calls[0].options.headers['User-Agent'], 'open-design-live-artifact-refresh');
            assert.ok(calls[0].options.signal instanceof AbortSignal);
        }
        finally {
            globalThis.fetch = originalFetch;
        }
    });
});
