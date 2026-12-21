// Teste da integração git segura (Onda 18): cria repo temporário, faz commit, consulta status/diff/log/branches,
// testa ações com confirmação (commit/push/open) e path traversal. Rodar: node --test teste/git_integracao_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { gitConsultar, gitAcao } from '../servidor/git/git.mjs';
import { clica } from './_confirmacao.mjs';

const TMP_BASE = process.env.KOEMA_TESTE_TMP || path.join(os.tmpdir(), 'koema-git-teste');
fs.mkdirSync(TMP_BASE, { recursive: true });
const BASE = fs.mkdtempSync(path.join(TMP_BASE, 'git-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));

const REPO = path.join(BASE, 'repo');
fs.mkdirSync(REPO);
execSync('git init -b main', { cwd: REPO, stdio: 'ignore' });
execSync('git config user.email "teste@local"', { cwd: REPO, stdio: 'ignore' });
execSync('git config user.name "Teste"', { cwd: REPO, stdio: 'ignore' });
fs.writeFileSync(path.join(REPO, 'a.txt'), 'linha 1\n');
execSync('git add a.txt && git commit -m "primeiro"', { cwd: REPO, stdio: 'ignore' });

test('gitConsultar status devolve ramo e arquivos', async () => {
    fs.writeFileSync(path.join(REPO, 'b.txt'), 'novo\n');
    const r = await gitConsultar(REPO, 'status');
    assert.equal(r.ok, true);
    assert.match(r.texto, /branch\.head main/);
    assert.match(r.texto, /b\.txt/);
});

test('gitConsultar diff devolve diferenças', async () => {
    fs.appendFileSync(path.join(REPO, 'a.txt'), 'linha 2\n');
    const r = await gitConsultar(REPO, 'diff', { arquivo: 'a.txt' });
    assert.equal(r.ok, true);
    assert.match(r.texto, /\+linha 2/);
});

test('gitConsultar log devolve itens estruturados', async () => {
    const r = await gitConsultar(REPO, 'log', { n: 5 });
    assert.equal(r.ok, true);
    assert.ok(Array.isArray(r.itens));
    assert.ok(r.itens.length >= 1);
    assert.ok(r.itens[0].hash);
    assert.ok(r.itens[0].assunto.includes('primeiro'));
});

test('gitConsultar branches devolve atual e lista', async () => {
    const r = await gitConsultar(REPO, 'branches');
    assert.equal(r.ok, true);
    assert.equal(r.atual, 'main');
    assert.ok(r.itens.includes('main'));
});

test('gitAcao commit exige confirmação e cria commit', async () => {
    fs.writeFileSync(path.join(REPO, 'c.txt'), 'commit teste\n');
    const pre = await gitAcao(REPO, 'commit', { mensagem: 'adiciona c' });
    assert.equal(pre.precisaConfirmar, true);
    assert.ok(pre.resumo.includes('adiciona c'));
    await assert.rejects(() => gitAcao(REPO, 'commit', { mensagem: 'adiciona c' }, { confirmacao: pre.resumo }), (e) => e.status === 428, 'Onda 18e: o eco do resumo não confirma');
    const r = await gitAcao(REPO, 'commit', { mensagem: 'adiciona c' }, { confirmacao: clica(pre) });
    assert.equal(r.ok, true);
    const log = execSync('git log --oneline', { cwd: REPO }).toString();
    assert.match(log, /adiciona c/);
});

test('gitAcao push sem remoto devolve erro legível ou confirmação', async () => {
    // onda 18i: remoto que não existe é recusado antes do diálogo, com o motivo
    await assert.rejects(() => gitAcao(REPO, 'push', { remoto: 'origin', ramo: 'main' }), (e) => e.status === 400 && /não existe/.test(e.message));
});

test('gitAcao open fora da raiz é recusado', async () => {
    await assert.rejects(
        () => gitAcao(REPO, 'open', { alvo: '../../etc/passwd' }, { confirmacao: 'x' }),
        /fora da raiz|raiz inválida/,
    );
});

test('gitConsultar em pasta sem .git devolve ok=false', async () => {
    const r = await gitConsultar(BASE, 'status');
    assert.equal(r.ok, false);
    assert.match(r.erro, /não é um repositório git/);
});

test('gitAcao commit com confirmação errada devolve 409', async () => {
    fs.writeFileSync(path.join(REPO, 'd.txt'), 'outro\n');
    const pre = await gitAcao(REPO, 'commit', { mensagem: 'msg certa' });
    assert.equal(pre.precisaConfirmar, true);
    await assert.rejects(
        () => gitAcao(REPO, 'commit', { mensagem: 'msg certa' }, { confirmacao: 'resumo errado' }),
        (e) => e.status === 428 && /confirmação inválida/.test(e.message), 'Onda 18e: texto qualquer não é token',
    );
    const outro = await gitAcao(REPO, 'commit', { mensagem: 'msg outra' }); // token do clique de OUTRO resumo
    await assert.rejects(
        () => gitAcao(REPO, 'commit', { mensagem: 'msg certa' }, { confirmacao: clica(outro) }),
        (e) => e.status === 409 && /confirmação não bate/.test(e.message),
    );
});