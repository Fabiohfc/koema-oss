// semLinkDoSistema: só link de dono root (prefixo do sistema, ex.: /var → /private/var no macOS) é resolvido; link do usuário fica no caminho.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { semLinkDoSistema } from '../servidor/onda2/comum.mjs';

const posix = typeof process.getuid === 'function' && process.getuid() !== 0;

test('link do usuário continua no caminho (a comparação com o realpath segue recusando); fim inexistente é colado', { skip: !posix && 'Windows ou root: nada é resolvido' }, (t) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sem-link-')));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.mkdirSync(path.join(d, 'alvo')); fs.symlinkSync(path.join(d, 'alvo'), path.join(d, 'atalho'));
  assert.equal(semLinkDoSistema(path.join(d, 'atalho', 'x')), path.join(d, 'atalho', 'x'));
  assert.notEqual(fs.realpathSync(path.join(d, 'atalho')), semLinkDoSistema(path.join(d, 'atalho')));
  assert.equal(semLinkDoSistema(path.join(d, 'alvo', 'nao', 'existe')), path.join(d, 'alvo', 'nao', 'existe'));
});

test('link de dono root no prefixo é resolvido', { skip: !posix && 'Windows ou root: nada é resolvido' }, (t) => {
  const link = ['/var', '/tmp', '/bin', '/lib'].find((p) => { const st = fs.lstatSync(p, { throwIfNoEntry: false }); return st?.isSymbolicLink() && st.uid === 0; });
  if (!link) return t.skip('nenhum link de sistema conhecido nesta máquina');
  assert.equal(semLinkDoSistema(link), fs.realpathSync(link));
});
