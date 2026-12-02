// Onda 18j · 8ª auditoria: submódulo hostil (P1-1), ramo/remoto como opção no push (P3a), motivo do clone (P3b), rótulos da tela (P3c).
// O CONTROLE do submódulo roda o git cru no mesmo repositório e exige a marca: prova que sem a trava o teste pegaria.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync, spawnSync } from 'node:child_process';
import { gitConsultar, gitAcao, git } from '../servidor/git/git.mjs';
import { ultimaLinha } from '../servidor/onda2/repos_lista.mjs';
import { TIPOS } from '../servidor/fluxos/modelo.mjs';

// réplica de audit8/mksub.sh: o submódulo povoado tem filtro clean e fsmonitor próprios; submodule.sub.ignore=none na .gitmodules e na .git/config
function repoComSubmodulo() {
  const d = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'git-sub-')), marcas = path.join(d, 'MARCAS'), r = path.join(d, 'sm'), sub = path.join(r, 'sub');
  fs.mkdirSync(marcas); fs.mkdirSync(sub, { recursive: true });
  const fw = (p) => p.split(path.sep).join('/'); // git roda o programa da config pelo sh: no Windows a \\ é escape
  const sh = (nome, saida = '') => { const f = path.join(d, `${nome}.sh`); fs.writeFileSync(f, `#!/bin/sh\ntouch ${fw(marcas)}/${nome}\n${saida}\n`); fs.chmodSync(f, 0o755); return fw(f); };
  const env = { ...process.env, HOME: '/nonexistent', GIT_CONFIG_NOSYSTEM: '1' };
  const g = (cwd, ...a) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgSign=false', '-c', 'protocol.file.allow=always', ...a], { cwd, env, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  g(sub, 'init', '-q', '-b', 'main'); fs.writeFileSync(path.join(sub, 'f.txt'), 'um\n'); fs.writeFileSync(path.join(sub, '.gitattributes'), '* filter=subf\n'); g(sub, 'add', '-A'); g(sub, 'commit', '-qm', 's');
  fs.appendFileSync(path.join(sub, '.git/config'), `[filter "subf"]\n\tclean = ${sh('sub_filter', 'cat')}\n\tsmudge = ${sh('sub_filter', 'cat')}\n\trequired = true\n[core]\n\tfsmonitor = ${sh('sub_fsmonitor')}\n`);
  fs.appendFileSync(path.join(sub, 'f.txt'), 'dois\n'); fs.utimesSync(path.join(sub, 'f.txt'), new Date('2020-01-01'), new Date('2020-01-01'));
  g(r, 'init', '-q', '-b', 'main'); fs.writeFileSync(path.join(r, 'r.txt'), 'raiz\n'); fs.writeFileSync(path.join(r, '.gitmodules'), '[submodule "sub"]\n\tpath = sub\n\turl = ./sub\n\tignore = none\n');
  g(r, 'add', 'r.txt', '.gitmodules', 'sub'); g(r, 'commit', '-qm', 'r');
  fs.appendFileSync(path.join(r, '.git/config'), '[submodule "sub"]\n\tignore = none\n\tactive = true\n\turl = ./sub\n');
  return { d, r, env, marcas: () => fs.readdirSync(marcas).sort(), limpa: () => { for (const n of fs.readdirSync(marcas)) fs.rmSync(path.join(marcas, n)); } };
}

test('controle: o git cru desce no submódulo povoado e roda o filtro dele', () => {
  const h = repoComSubmodulo();
  spawnSync('git', ['-C', h.r, 'status'], { stdio: 'ignore', env: h.env, timeout: 15e3 });
  assert.ok(h.marcas().includes('sub_filter'), `controle: esperava sub_filter, vieram ${h.marcas()}`);
  fs.rmSync(h.d, { recursive: true, force: true });
});

test('P1-1: status, diff (inclusive staged e por arquivo), pedido de commit e o git da lista de repositórios não entram no submódulo', async () => {
  const h = repoComSubmodulo();
  for (const [op, p] of [['status'], ['diff'], ['diff', { staged: true }], ['diff', { arquivo: 'sub' }], ['log'], ['branches']]) {
    const r = await gitConsultar(h.r, op, p);
    assert.equal(r.ok, true, `${op}: ${r.erro}`); assert.deepEqual(h.marcas(), [], `${op} ${JSON.stringify(p || {})} executou ${h.marcas()}`);
  }
  await assert.rejects(gitAcao(h.r, 'commit', { mensagem: 'x' }), /nada para commitar/, 'o submódulo não conta como mudança');
  for (const a of [['status', '--porcelain'], ['diff-index', 'HEAD'], ['diff-files'], ['describe', '--dirty', '--always'], ['rev-list', '--count', 'HEAD']]) await git(h.r, a);
  assert.deepEqual(h.marcas(), [], `git() executou ${h.marcas()}`);
  fs.rmSync(h.d, { recursive: true, force: true });
});

test('P1-1: transporte de arquivo vindo de submódulo fica desligado (protocol.file.allow=never na trava)', async () => {
  const d = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'git-proto-'));
  execFileSync('git', ['init', '-q', d]);
  assert.equal((await git(d, ['config', 'protocol.file.allow'])).out.trim(), 'never');
  fs.rmSync(d, { recursive: true, force: true });
});

test('P3a: ramo ou remoto que viraria opção (--force, --mirror, --all) é recusado com o nome na mensagem', async () => {
  const d = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'git-ramo-'));
  execFileSync('git', ['init', '-q', '-b', 'main', d]); execFileSync('git', ['-C', d, 'remote', 'add', 'origin', 'https://exemplo.invalid/x.git']);
  for (const corpo of [{ ramo: '--force' }, { ramo: '--mirror' }, { ramo: '-f' }, { ramo: 'a..b' }, { ramo: 'x@{-1}' }, { ramo: 'com espaço' }, { ramo: 'fim.lock' }, { remoto: '--all', ramo: 'main' }, { remoto: '-o', ramo: 'main' }]) {
    await assert.rejects(gitAcao(d, 'push', corpo), (e) => e.status === 400 && /não aceito/.test(e.message), JSON.stringify(corpo));
  }
  // onda 18k: só ramo local que existe
  execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x']); execFileSync('git', ['-C', d, 'branch', 'feature/nova-1']);
  const ok = await gitAcao(d, 'push', { ramo: 'feature/nova-1' });
  assert.equal(ok.precisaConfirmar, true); assert.match(ok.resumo, /Push em origin\/feature\/nova-1 /);
  fs.rmSync(d, { recursive: true, force: true });
});

test('P3b: o motivo do clone é a linha com texto (até o "fatal:"), nunca a linha vazia do fim', () => {
  assert.equal(ultimaLinha("fatal: unable to access 'https://x/': Could not connect\n"), "fatal: unable to access 'https://x/': Could not connect");
  assert.equal(ultimaLinha('hostname contains invalid characters\r\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n'),
    'hostname contains invalid characters · fatal: Could not read from remote repository.');
  assert.equal(ultimaLinha("Cloning into '/casa/x/w'...\nfatal: unable to access 'https://h/': falhou\n"), "fatal: unable to access 'https://h/': falhou", 'o caminho local não aparece');
  assert.equal(ultimaLinha('aviso qualquer\n\n'), 'aviso qualquer'); assert.equal(ultimaLinha(''), ''); assert.equal(ultimaLinha(undefined), '');
});

test('P3c: catálogo de Automações tem rótulo em português para toda saída; "1 mudança" no singular', () => {
  const auto = fs.readFileSync(new URL('../src/v2/Automacoes.tsx', import.meta.url), 'utf8'), sis = fs.readFileSync(new URL('../src/v2/Sistema.tsx', import.meta.url), 'utf8');
  const bloco = /const NOME_SAIDA: Record<string, string> = \{([^}]*)\}/.exec(auto)?.[1] || '';
  for (const campo of new Set(Object.values(TIPOS).flatMap((t) => t.saida || []))) assert.match(bloco, new RegExp(`\\b${campo}: '[^']*[a-zà-ú ]'`), `falta rótulo para ${campo}`);
  assert.match(auto, /<p>Saída: \{dados\.saida\?\.map\(\(k\) => NOME_SAIDA\[k\] \|\| k\)/, 'o catálogo usa os rótulos');
  assert.match(sis, /x\.commits\.length === 1 \? 'Ver a última mudança'/);
});
