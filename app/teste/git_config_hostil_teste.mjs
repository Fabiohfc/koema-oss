// Repositório com config hostil não executa nada quando o painel consulta (status/diff/log/branches) nem no commit (add -A + commit).
// Onda 18h (P0-1): cobre fsmonitor, pager, diff externo, textconv, filtro clean/smudge/process, gpg (log.showSignature + commit assinado),
// hook e sshCommand. O CONTROLE roda os mesmos comandos com o git cru no mesmo tipo de repositório e exige que as marcas apareçam:
// prova que sem a trava o teste pegaria.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync, spawnSync } from 'node:child_process';
import { gitConsultar, gitAcao, raizPermitida } from '../servidor/git/git.mjs';
import { tokenInterno } from '../servidor/onda2/comum.mjs';

function repoHostil() {
  const d = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'git-hostil-')), marcas = path.join(d, 'MARCAS'), r = path.join(d, 'repo');
  fs.mkdirSync(marcas); fs.mkdirSync(r);
  // barra normal: o git roda estes programas pelo sh (no Windows, o sh do Git for Windows), onde \ seria escape
  const fw = (p) => p.replaceAll('\\', '/');
  const sh = (nome, saida = '') => { const f = path.join(d, `${nome}.sh`); fs.writeFileSync(f, `#!/bin/sh\ntouch '${fw(marcas)}/${nome}'\n${saida}\n`); fs.chmodSync(f, 0o755); return fw(f); };
  const git = (...a) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-C', r, ...a], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 'a@b'); git('config', 'user.name', 'a');
  fs.writeFileSync(path.join(r, 'a.txt'), 'oi\n'); git('add', 'a.txt'); git('commit', '-q', '-m', 'x');
  // commit assinado (cabeçalho gpgsig) para o log.showSignature chamar o gpg
  const arvore = git('rev-parse', 'HEAD^{tree}').trim(), pai = git('rev-parse', 'HEAD').trim();
  const corpo = `tree ${arvore}\nparent ${pai}\nauthor a <a@b> 1700000000 +0000\ncommitter a <a@b> 1700000000 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n abc\n -----END PGP SIGNATURE-----\n\nassinado\n`;
  const novo = execFileSync('git', ['-C', r, 'hash-object', '-t', 'commit', '-w', '--stdin'], { input: corpo }).toString().trim(); git('update-ref', 'refs/heads/main', novo);
  for (const [k, v] of [['core.fsmonitor', sh('fsmonitor')], ['core.pager', sh('pager', 'cat')], ['diff.external', sh('external')], ['log.showSignature', 'true'],
    ['gpg.program', sh('gpg')], ['commit.gpgSign', 'true'], ['core.sshCommand', sh('ssh')], ['filter.mal.clean', sh('clean', 'cat')], ['filter.mal.smudge', sh('smudge', 'cat')],
    ['filter.proc.process', sh('process')], ['filter.proc.required', 'true'], ['diff.tx.textconv', sh('textconv', 'cat "$1"')]]) git('config', k, v);
  fs.writeFileSync(path.join(r, '.gitattributes'), 'a.txt filter=mal diff=tx\nb.txt filter=proc\n');
  fs.writeFileSync(path.join(r, 'b.txt'), 'b\n'); fs.appendFileSync(path.join(r, 'a.txt'), 'mudou\n');
  const gancho = path.join(r, '.git/hooks/pre-commit'); fs.copyFileSync(sh('hook'), gancho); fs.chmodSync(gancho, 0o755);
  git('remote', 'add', 'origin', 'ssh://nada.invalid/x.git');
  return { d, r, marcas: () => fs.readdirSync(marcas).sort(), limpa: () => { for (const n of fs.readdirSync(marcas)) fs.rmSync(path.join(marcas, n)); } };
}

test('controle: o git cru, no mesmo repositório, executa os programas da config (o teste pegaria sem a trava)', () => {
  const h = repoHostil();
  const cru = (...a) => spawnSync('git', ['-C', h.r, ...a], { stdio: 'ignore', env: { ...process.env, GIT_PAGER: '', PAGER: '' }, timeout: 15e3 });
  cru('status'); cru('-p', 'diff'); cru('-p', 'log', '-n', '2'); cru('add', '-A'); cru('commit', '-m', 'y'); cru('push', 'origin', 'main');
  const m = h.marcas();
  for (const n of ['fsmonitor', 'clean', 'gpg', 'hook', 'ssh']) assert.ok(m.includes(n), `controle: esperava a marca ${n}, vieram ${m}`);
  fs.rmSync(h.d, { recursive: true, force: true });
});

test('com a trava: status, diff, log, branches, commit (add -A) e push não rodam programa da config', async () => {
  const h = repoHostil();
  for (const op of ['status', 'diff', 'log', 'branches']) {
    const r = await gitConsultar(h.r, op);
    assert.equal(r.ok, true, `${op}: ${r.erro}`);
    assert.deepEqual(h.marcas(), [], `${op} executou ${h.marcas()}`);
  }
  // onda 18l: config fora da lista do que pode → commit e push recusados ANTES do diálogo, com as chaves nomeadas (antes: rodavam com a trava)
  for (const acao of ['commit', 'push']) {
    await assert.rejects(gitAcao(h.r, acao, { mensagem: 'commit pelo painel', remoto: 'origin', ramo: 'main' }),
      (e) => e.status === 409 && /recusado/.test(e.message) && /core\.fsmonitor/.test(e.message) && /filter\.mal\.clean/.test(e.message), `${acao} devia ser recusado com as chaves`);
    assert.deepEqual(h.marcas(), [], `${acao} executou ${h.marcas()}`);
  }
  // sem as chaves hostis o mesmo repositório faz commit e mostra o push (o .gitattributes da árvore continua sem efeito)
  for (const k of ['core.fsmonitor', 'core.pager', 'diff.external', 'log.showSignature', 'gpg.program', 'commit.gpgSign', 'core.sshCommand', 'filter.mal.clean', 'filter.mal.smudge', 'filter.proc.process', 'filter.proc.required', 'diff.tx.textconv'])
    execFileSync('git', ['-C', h.r, 'config', '--unset', k]);
  const msg = 'commit pelo painel', pre = await gitAcao(h.r, 'commit', { mensagem: msg }); // onda 18i: o resumo lista os arquivos que entram
  assert.match(pre.resumo, /Entra TUDO/); assert.match(pre.resumo, /\n• a\.txt\n/); assert.match(pre.resumo, /\n• b\.txt \(novo, não rastreado\)/);
  const c = await gitAcao(h.r, 'commit', { mensagem: msg }, { confirmacao: tokenInterno(pre.resumo) });
  assert.equal(c.ok, true, `commit: ${c.erro}`);
  const pp = await gitAcao(h.r, 'push', { remoto: 'origin', ramo: 'main' }); assert.match(pp.resumo, /Para: ssh:\/\/nada\.invalid\/x\.git/, 'o diálogo mostra o endereço');
  assert.match(pp.resumo, /Conecta em: nada\.invalid \(ssh, porta 22\)/);
  const p = await gitAcao(h.r, 'push', { remoto: 'origin', ramo: 'main' }, { confirmacao: tokenInterno(pp.resumo) });
  assert.equal(p.ok, false, 'push para host inexistente falha');
  assert.deepEqual(h.marcas(), [], `executou ${h.marcas()}`);
  fs.rmSync(h.d, { recursive: true, force: true });
});

test('raiz do git: só repositório da lista ou dentro de pasta de projeto, por realpath', () => {
  const d = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'git-raiz-')), proj = path.join(d, 'work'), dentro = path.join(proj, 'r');
  const fora = path.join(d, 'fora'); fs.mkdirSync(fora); // pasta real fora dos projetos (antes /etc, que não existe no Windows)
  fs.mkdirSync(dentro, { recursive: true }); fs.symlinkSync(fora, path.join(proj, 'atalho'), 'junction'); // junction: link de pasta sem privilégio no Windows; ignorado no POSIX
  assert.equal(raizPermitida(dentro, { raizes: [proj] }), fs.realpathSync(dentro));
  assert.throws(() => raizPermitida(fora, { raizes: [proj] }), /não está na lista/);
  assert.throws(() => raizPermitida(proj, { raizes: [proj] }), /não está na lista/, 'a própria raiz de projetos não é repositório');
  assert.throws(() => raizPermitida(path.join(proj, 'atalho'), { raizes: [proj] }), /não está na lista/, 'link para fora não passa');
  assert.equal(raizPermitida(fora, { repos: [fora] }), fs.realpathSync(fora), 'da lista passa');
  fs.rmSync(d, { recursive: true, force: true });
});
