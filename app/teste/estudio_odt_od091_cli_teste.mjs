import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runArtifactsHttpCli } from '../servidor/estudio/artefatos/criar.mjs';
import { criarContextoAtivo } from '../servidor/estudio/artefatos/rotas.mjs';
import { decidir } from '../servidor/plataforma/partida.mjs';
import { pastasDoApp } from '../servidor/plataforma/pastas.mjs';

const tempRoots = [];

function temp(prefix) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempRoots.push(root);
    return root;
}

after(() => {
    for (const root of tempRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('OD091 · runArtifactsCli', () => {
    it('recusa executar sem o token da sessão do Estúdio', async () => {
        const cwd = temp('koema-od091-no-token-');
        fs.writeFileSync(path.join(cwd, 'index.html'), '<h1>Sintético</h1>');
        let fetches = 0;
        const erros = [];
        const result = await runArtifactsHttpCli([
            'create', '--daemon-url', 'http://127.0.0.1:8902', '--name', 'index.html', '--input', 'index.html',
        ], { cwd, env: {}, fetchImpl: async () => { fetches += 1; } , writeErr: value => erros.push(value) });
        assert.equal(result.exitCode, 1);
        assert.equal(fetches, 0);
        assert.match(erros[0].error.message, /KOEMA_TOKEN/);
    });

    it('mantém as duas mensagens de erro de contexto do OD', async () => {
        const cwd = temp('koema-od091-context-error-');
        const run = (fetchImpl) => runArtifactsHttpCli([
            'create', '--daemon-url', 'http://127.0.0.1:8902', '--name', 'index.html', '--input', 'index.html',
        ], { cwd, env: { KOEMA_TOKEN: 'token-sintetico' }, fetchImpl, writeErr: value => erros.push(value) });
        const erros = [];
        await run(async () => { throw new Error('falha sintetica'); });
        assert.match(erros[0].error.message, /active context lookup failed: falha sintetica/);
        await run(async () => new Response(JSON.stringify({ ativo: false })));
        assert.match(erros[1].error.message, /OpenDesign has no active project/);
    });

    it('mantém projeto e arquivo em foco por cinco minutos', () => {
        let now = 1000;
        const contexto = criarContextoAtivo(() => now);
        contexto.definirCatalogo(() => [{ id: 'projeto-sintetico', nome: 'Projeto sintético' }]);
        assert.deepEqual(contexto.atualizar({
            projeto: 'projeto-sintetico', projetoNome: 'Projeto sintético', arquivo: 'index.html',
        }), {
            ativo: true, projeto: 'projeto-sintetico', projetoNome: 'Projeto sintético',
            arquivo: 'index.html', ts: 1000,
        });
        now += 5 * 60 * 1000;
        assert.equal(contexto.ler().ativo, true);
        now += 1;
        assert.deepEqual(contexto.ler(), { ativo: false });
    });

    it('creates an artifact in an explicit project', async () => {
        const cwd = temp('koema-od091-explicit-');
        fs.writeFileSync(path.join(cwd, 'deck.html'), '<!doctype html><h1>Deck</h1>');
        const calls = [];
        const stdout = [];
        const stderr = [];
        const fetchImpl = async (url, init) => {
            calls.push({ url, init });
            assert.equal(init.headers['x-koema-token'], 'token-sintetico');
            assert.equal(init.headers.origin, 'http://localhost:17456');
            if (url.endsWith('/api/k/estudio/projetos')) {
                return new Response(JSON.stringify({
                    projetos: [{ id: 'project-1', nome: 'Demo' }], tipos: [],
                }));
            }
            return new Response(JSON.stringify({ file: { name: 'deck.html' } }));
        };
        const credencial = path.join(cwd, 'token-sessao-sintetico');
        fs.writeFileSync(credencial, 'token-sintetico', { mode: 0o600 });
        const result = await runArtifactsHttpCli([
            'create', '--daemon-url', 'http://localhost:17456', '--project', 'project-1',
            '--name', 'deck.html', '--input', 'deck.html',
        ], {
            cwd,
            env: { KOEMA_ESTUDIO_SESSION_FILE: credencial },
            fetchImpl,
            writeOut: value => stdout.push(value),
            writeErr: value => stderr.push(value),
        });
        assert.equal(result.exitCode, 0);
        assert.equal(calls.at(-1).url, 'http://localhost:17456/api/k/estudio/artifacts');
        assert.deepEqual(JSON.parse(calls.at(-1).init.body), {
            projeto: 'project-1', nome: 'deck.html',
            conteudo: '<!doctype html><h1>Deck</h1>', encoding: 'utf8', artifact: true, overwrite: false,
        });
        assert.deepEqual(stdout[0], { ok: true, file: { name: 'deck.html' } });
        assert.deepEqual(stderr, []);
    });

    it('uses the active project when --project is omitted', async () => {
        const cwd = temp('koema-od091-active-');
        fs.writeFileSync(path.join(cwd, 'index.html'), '<!doctype html><h1>Active</h1>');
        const calls = [];
        const stdout = [];
        const result = await runArtifactsHttpCli([
            'create', '--daemon-url', 'http://127.0.0.1:17456',
            '--name', 'index.html', '--input', 'index.html',
        ], {
            cwd,
            env: { KOEMA_TOKEN: 'token-sintetico', KOEMA_ESTUDIO_PROJETO_ID: 'nao-usar' },
            fetchImpl: async (url, init) => {
                calls.push({ url, init });
                assert.equal(init.headers['x-koema-token'], 'token-sintetico');
                assert.equal(init.headers.origin, 'http://127.0.0.1:17456');
                if (url.endsWith('/api/k/estudio/ativo')) {
                    return new Response(JSON.stringify({
                        ativo: true, projeto: 'active-1', projetoNome: 'Active',
                        arquivo: 'index.html', idadeMs: 12,
                    }));
                }
                return new Response(JSON.stringify({ file: { name: 'index.html' } }));
            },
            writeOut: value => stdout.push(value),
        });
        assert.equal(result.exitCode, 0);
        assert.equal(calls.length, 2);
        assert.equal(calls[0].url, 'http://127.0.0.1:17456/api/k/estudio/ativo');
        assert.equal(calls[1].url, 'http://127.0.0.1:17456/api/k/estudio/artifacts');
        assert.equal(JSON.parse(calls[1].init.body).projeto, 'active-1');
        assert.deepEqual(stdout[0].usedActiveContext, {
            projectId: 'active-1', projectName: 'Active', fileName: 'index.html', ageMs: 12,
        });
    });

    it('discovers the session file and URL in the default app data directory', async () => {
        const home = temp('koema-od091-default-home-');
        const dados = pastasDoApp({ casa: home, env: { HOME: home } }).dados; // ~/.local/share no Linux, ~/Library/Application Support no macOS
        fs.mkdirSync(dados, { recursive: true });
        fs.writeFileSync(path.join(dados, 'estudio-session-token'), JSON.stringify({
            token: 'token-sintetico', url: 'http://127.0.0.1:17456',
        }), { mode: 0o600 });
        const cwd = temp('koema-od091-default-cwd-');
        fs.writeFileSync(path.join(cwd, 'index.html'), '<h1>Local</h1>');
        const calls = [];
        const result = await runArtifactsHttpCli([
            'create', '--name', 'index.html', '--input', 'index.html',
        ], {
            cwd, env: { HOME: home, PATH: '/usr/bin' },
            fetchImpl: async (url, init) => {
                calls.push({ url, init });
                assert.equal(init.headers['x-koema-token'], 'token-sintetico');
                if (url.endsWith('/api/k/estudio/ativo')) {
                    return new Response(JSON.stringify({ ativo: true, projeto: 'active-default' }));
                }
                return new Response(JSON.stringify({ file: { name: 'index.html' } }));
            }, writeOut: () => {},
        });
        assert.equal(result.exitCode, 0);
        assert.equal(calls[0].url, 'http://127.0.0.1:17456/api/k/estudio/ativo');
    });

    it('discovers a bridge session in the partida data directory in all three modes', async () => {
        for (const modo of ['dono', 'ensaio', 'portatil']) {
            const home = temp(`koema-od091-${modo}-home-`);
            const env = { HOME: home, PATH: '/usr/bin:/bin' };
            if (modo === 'dono') {
                fs.mkdirSync(path.join(home, '.koema'), { recursive: true });
                fs.writeFileSync(path.join(home, '.koema', 'koema.py'), '# sintético');
            }
            if (modo === 'ensaio') env.KOEMA_UI_DADOS = path.join(home, 'ensaio-dados');
            if (modo === 'portatil') env.XDG_DATA_HOME = path.join(home, 'xdg');
            const partida = decidir({ env, casa: home }); // mesma plataforma que a CLI usa
            assert.equal(partida.modo, modo);
            fs.mkdirSync(partida.dados, { recursive: true });
            fs.writeFileSync(path.join(partida.dados, 'estudio-session-token'), JSON.stringify({
                token: 'token-sintetico', url: 'http://127.0.0.1:17456',
            }), { mode: 0o600 });
            const cwd = temp(`koema-od091-${modo}-cwd-`);
            fs.writeFileSync(path.join(cwd, 'index.html'), '<h1>Sintético</h1>');
            const calls = [];
            const result = await runArtifactsHttpCli([
                'create', '--name', 'index.html', '--input', 'index.html',
            ], {
                cwd, env,
                fetchImpl: async (url, init) => {
                    calls.push({ url, init });
                    assert.equal(init.headers['x-koema-token'], 'token-sintetico');
                    return url.endsWith('/api/k/estudio/ativo')
                        ? new Response(JSON.stringify({ ativo: true, projeto: 'projeto-sintetico' }))
                        : new Response(JSON.stringify({ file: { name: 'index.html' } }));
                }, writeOut: () => {},
            });
            assert.equal(result.exitCode, 0, modo);
            assert.equal(calls[0].url, 'http://127.0.0.1:17456/api/k/estudio/ativo', modo);
        }
    });

    it('prefers explicit URL and token over values in the session file', async () => {
        const cwd = temp('koema-od091-explicit-env-');
        fs.writeFileSync(path.join(cwd, 'index.html'), '<h1>Local</h1>');
        const credencial = path.join(cwd, 'session.json');
        fs.writeFileSync(credencial, JSON.stringify({ token: 'token-arquivo', url: 'http://127.0.0.1:17456' }));
        const calls = [];
        const result = await runArtifactsHttpCli([
            'create', '--name', 'index.html', '--input', 'index.html',
        ], {
            cwd,
            env: { KOEMA_ESTUDIO_SESSION_FILE: credencial, KOEMA_TOKEN: 'token-explicito', KOEMA_ESTUDIO_URL: 'http://localhost:17457' },
            fetchImpl: async (url, init) => {
                calls.push({ url, init });
                assert.equal(init.headers['x-koema-token'], 'token-explicito');
                if (url.endsWith('/api/k/estudio/ativo')) return new Response(JSON.stringify({ ativo: true, projeto: 'active-explicit' }));
                return new Response(JSON.stringify({ file: { name: 'index.html' } }));
            }, writeOut: () => {},
        });
        assert.equal(result.exitCode, 0);
        assert.equal(calls[0].url, 'http://localhost:17457/api/k/estudio/ativo');
    });

    it('sends an explicit manifest file when provided', async () => {
        const cwd = temp('koema-od091-manifest-');
        const manifest = {
            kind: 'markdown-document', renderer: 'markdown',
            exports: ['md', 'html', 'pdf', 'zip'], title: 'Report',
        };
        fs.writeFileSync(path.join(cwd, 'report.md'), '# Report');
        fs.writeFileSync(path.join(cwd, 'manifest.json'), JSON.stringify(manifest));
        const calls = [];
        const result = await runArtifactsHttpCli([
            'create', '--daemon-url', 'http://127.0.0.1:17456', '--project', 'Demo',
            '--name', 'report.md', '--input', 'report.md', '--manifest', 'manifest.json',
        ], {
            cwd,
            env: { KOEMA_TOKEN: 'token-sintetico' },
            fetchImpl: async (url, init) => {
                calls.push({ url, init });
                assert.equal(init.headers['x-koema-token'], 'token-sintetico');
                assert.equal(init.headers.origin, 'http://127.0.0.1:17456');
                if (url.endsWith('/api/k/estudio/projetos')) {
                    return new Response(JSON.stringify({
                        projetos: [{ id: 'project-1', nome: 'Demo' }], tipos: [],
                    }));
                }
                return new Response(JSON.stringify({ file: { name: 'report.md' } }));
            },
        });
        assert.equal(result.exitCode, 0);
        assert.deepEqual(JSON.parse(calls.at(-1).init.body).manifesto, manifest);
    });

    it('surfaces existing-target rejection from the daemon', async () => {
        const cwd = temp('koema-od091-conflict-');
        fs.writeFileSync(path.join(cwd, 'index.html'), '<!doctype html>');
        const stderr = [];
        const result = await runArtifactsHttpCli([
            'create', '--daemon-url', 'http://127.0.0.1:17456', '--project', 'Demo',
            '--name', 'index.html', '--input', 'index.html',
        ], {
            cwd,
            env: { KOEMA_TOKEN: 'token-sintetico' },
            fetchImpl: async (url, init) => {
                assert.equal(init.headers['x-koema-token'], 'token-sintetico');
                assert.equal(init.headers.origin, 'http://127.0.0.1:17456');
                return url.endsWith('/api/k/estudio/projetos')
                    ? new Response(JSON.stringify({ projetos: [{ id: 'project-1', nome: 'Demo' }] }))
                    : new Response(JSON.stringify({ error: { code: 'FILE_EXISTS', message: 'file already exists' } }), {
                        status: 409,
                    });
            },
            writeErr: value => stderr.push(value),
        });
        assert.equal(result.exitCode, 1);
        assert.deepEqual(stderr[0], {
            ok: false,
            status: 409,
            error: {
                message: 'daemon artifact endpoint failed with 409',
                details: { error: { code: 'FILE_EXISTS', message: 'file already exists' } },
            },
        });
    });
});
