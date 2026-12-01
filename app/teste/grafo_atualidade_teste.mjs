import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, unlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { criarGrafoCodigo } from '../servidor/git/grafo_codigo.mjs';

function fixture(t) {
    const raiz = mkdtempSync(path.join(tmpdir(), 'g4-'));
    t.after(() => rmSync(raiz, { recursive: true, force: true }));
    const env = { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
    const cli = (...args) => execFileSync('git', ['-C', raiz, ...args], { env, encoding: 'utf8' }).trim();
    cli('init', '-q', '-b', 'main');
    cli('config', 'user.name', 'Fixture');
    cli('config', 'user.email', 'fixture@example.test');
    const grava = (nome, texto) => writeFileSync(path.join(raiz, nome), texto);
    const commit = msg => { cli('add', '--', '.'); cli('commit', '-qm', msg); return cli('rev-parse', 'HEAD'); };
    grava('a.ts', 'import "./b.ts";\nexport const a=1;\n');
    grava('b.ts', 'export const b=1;\n');
    grava('c.ts', 'export const c=1;\n');
    const inicial = commit('base');
    const chamadas = [];
    let depoisDaArvore, retornoDistancia;
    const grafo = criarGrafoCodigo({ repos: () => [{ nome: 'A', caminho: raiz }, { nome: 'B', caminho: raiz }], git:
        async (cwd, args, o) => {
            assert.equal(cwd, raiz);
            assert.equal(o.somenteLocal, true);
            chamadas.push(args[0]);
            const out = args[0] === 'rev-list' && retornoDistancia !== undefined ? Buffer.from(retornoDistancia)
                : execFileSync('git', ['-C', raiz, ...args], { env, input: o.entrada });
            if (args[0] === 'ls-tree' && depoisDaArvore) depoisDaArvore();
            return { code: 0, out: o.binario ? out : out.toString() };
        },
    });
    return { grafo, inicial, cli, grava, commit, chamadas, tira: nome => unlinkSync(path.join(raiz, nome)),
        corre: f => { depoisDaArvore = f; }, distancia: v => { retornoDistancia = v; } };
}

test('HEAD igual não enumera árvore nem blobs; HEAD distinto compara mudanças sem reextrair', async t => {
    const f = fixture(t), g = await f.grafo.atualiza({ repositorio: 'A' });
    const pedido = { repositorio: 'A', indice: g.indice };
    f.chamadas.length = 0;
    const a = await f.grafo.atualidade(pedido);
    assert.equal(a.atual, true);
    assert.deepEqual(a.distancia, { soNaCaptura: 0, soNoHead: 0 });
    assert.ok(f.chamadas.length > 0 && f.chamadas.every(s => s === 'rev-parse'));
    f.grava('a.ts', 'import "./b.ts";\nexport const a=2;\n');f.commit('muda');
    f.tira('c.ts');f.grava('d.ts', 'export const d=1;\n');const h = f.commit('entra e sai');
    f.chamadas.length = 0;
    const b = await f.grafo.atualidade(pedido);
    assert.equal(b.head, h);
    assert.equal(b.captura, f.inicial);
    assert.equal(b.atual, false);
    assert.deepEqual(b.distancia, { soNaCaptura: 0, soNoHead: 2 });
    assert.deepEqual(b.arquivos, { adicionados: 1, alterados: 1, removidos: 1 });
    assert.equal(JSON.stringify(b).includes('d.ts'), false);
    assert.ok(f.chamadas.includes('rev-list') && f.chamadas.includes('ls-tree'));
    assert.ok(f.chamadas.every(s => ['rev-parse', 'ls-tree', 'rev-list'].includes(s)));
    await assert.rejects(f.grafo.atualidade({ ...pedido, repositorio: 'B' }), { status: 409 });
    await f.grafo.atualiza({ repositorio: 'A' });
    await assert.rejects(f.grafo.atualidade(pedido), { status: 409 });
});

test('distância divergente, teto declarado e HEAD que avança durante a leitura', async t => {
    const f = fixture(t);
    f.grava('lado.ts', 'export const l=1;\n');f.commit('lado original');
    const g = await f.grafo.atualiza({ repositorio: 'A' });
    f.cli('switch', '-qc', 'outra', f.inicial);
    f.grava('vez.ts', 'export const v=1;\n');f.commit('outro lado');
    const p = { repositorio: 'A', indice: g.indice };
    const [ok, simult] = await Promise.allSettled([f.grafo.atualidade(p), f.grafo.atualidade(p)]);
    assert.equal(ok.status, 'fulfilled');
    assert.deepEqual(ok.value.distancia, { soNaCaptura: 1, soNoHead: 1 });
    assert.equal(simult.status, 'rejected');
    assert.equal(simult.reason.status, 409);
    f.distancia('800\t201\n');
    assert.equal((await f.grafo.atualidade(p)).distancia, null);
    f.corre(() => { f.grava('terceiro.ts', 'export const t=1;\n');f.commit('avança'); });
    await assert.rejects(f.grafo.atualidade(p), { status: 409 });
});
