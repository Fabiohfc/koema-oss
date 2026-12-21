// D1035 · "Abrir ramo" pelo app: nome conferido, cartão obrigatório, ramo que já existe recusado, mudança da pasta vai junto.
// Rodar: node --test teste/d1035_git_ramo_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { gitConsultar, gitAcao } from '../servidor/git/git.mjs';
import { clica } from './_confirmacao.mjs';

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'd1035-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const REPO = path.join(BASE, 'repo');
fs.mkdirSync(REPO);
const sh = (c) => execSync(c, { cwd: REPO, stdio: 'ignore' });
sh('git init -b main'); sh('git config user.email t@local'); sh('git config user.name T');
fs.writeFileSync(path.join(REPO, 'a.txt'), '1\n'); sh('git add a.txt && git commit -m um');

test('abre ramo novo só com cartão e leva a mudança junto', async () => {
    fs.writeFileSync(path.join(REPO, 'a.txt'), '2\n');
    const p = await gitAcao(REPO, 'ramo', { nome: 'ajuste/titulo' });
    assert.equal(p.precisaConfirmar, true);
    assert.match(p.resumo, /ajuste\/titulo.*a partir de main/);
    assert.equal((await gitConsultar(REPO, 'branches')).atual, 'main', 'sem cartão nada muda');
    const r = await gitAcao(REPO, 'ramo', { nome: 'ajuste/titulo' }, { confirmacao: clica(p) });
    assert.equal(r.ok, true, r.erro);
    assert.equal((await gitConsultar(REPO, 'branches')).atual, 'ajuste/titulo');
    assert.match((await gitConsultar(REPO, 'status')).texto, /a\.txt/);
});

test('recusa nome ruim e ramo que já existe', async () => {
    for (const nome of ['', '-f', 'a..b', 'x/', 'HEAD', 'a b', 'x.lock', '+main', 'a:b'])
        await assert.rejects(gitAcao(REPO, 'ramo', { nome }), (e) => e.status === 400, nome);
    await assert.rejects(gitAcao(REPO, 'ramo', { nome: 'main' }), (e) => e.status === 409);
});
