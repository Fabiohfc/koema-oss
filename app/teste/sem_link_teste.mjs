// D952: abrir sem seguir link também onde não há O_NOFOLLOW (Windows). Aqui o caminho do Windows roda no Linux com nofollow = 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abreSemLink } from '../servidor/onda2/comum.mjs';

for (const [nome, nofollow] of [['nativo', fs.constants.O_NOFOLLOW], ['sem O_NOFOLLOW (Windows)', 0]]) {
  test(`abreSemLink ${nome}: arquivo comum abre; link é ELOOP e não toca o alvo`, () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sem-link-')), alvo = path.join(d, 'alvo'), link = path.join(d, 'link');
    fs.writeFileSync(alvo, 'SEGREDO');
    fs.symlinkSync(alvo, link);
    const fd = abreSemLink(alvo, fs.constants.O_RDONLY, undefined, fs, nofollow);
    assert.equal(fs.readFileSync(fd, 'utf8'), 'SEGREDO'); fs.closeSync(fd);
    assert.throws(() => abreSemLink(link, fs.constants.O_RDONLY, undefined, fs, nofollow), { code: 'ELOOP' });
    assert.throws(() => abreSemLink(link, fs.constants.O_WRONLY | fs.constants.O_TRUNC, 0o600, fs, nofollow), { code: 'ELOOP' });
    assert.equal(fs.readFileSync(alvo, 'utf8'), 'SEGREDO');
    const novo = path.join(d, 'novo'), fd2 = abreSemLink(novo, fs.constants.O_WRONLY | fs.constants.O_CREAT, 0o600, fs, nofollow);
    fs.closeSync(fd2); assert.ok(fs.lstatSync(novo).isFile());
    assert.throws(() => abreSemLink(path.join(d, 'nada'), fs.constants.O_RDONLY, undefined, fs, nofollow), { code: 'ENOENT' });
    fs.rmSync(d, { recursive: true, force: true });
  });
}

test('abreSemLink sem O_NOFOLLOW: nome trocado entre a conferência e o open é recusado e o descritor fechado', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sem-link-')), a = path.join(d, 'a'), b = path.join(d, 'b');
  fs.writeFileSync(a, 'a'); fs.writeFileSync(b, 'b');
  let fechados = 0;
  const F = { ...fs, openSync: (...x) => fs.openSync(b, x[1], x[2]), closeSync: (fd) => { fechados++; fs.closeSync(fd); } };
  assert.throws(() => abreSemLink(a, fs.constants.O_RDONLY, undefined, F, 0), { code: 'ELOOP' });
  assert.equal(fechados, 1);
  fs.rmSync(d, { recursive: true, force: true });
});

test('abreSemLink sem O_NOFOLLOW: troca no meio com O_TRUNC não apaga o alvo trocado (a truncagem só vem depois da conferência)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sem-link-')), a = path.join(d, 'a'), b = path.join(d, 'b');
  fs.writeFileSync(a, 'a'); fs.writeFileSync(b, 'conteudo-do-alvo');
  const F = { ...fs, openSync: (...x) => fs.openSync(b, x[1], x[2]) };
  assert.throws(() => abreSemLink(a, fs.constants.O_WRONLY | fs.constants.O_TRUNC, 0o600, F, 0), { code: 'ELOOP' });
  assert.equal(fs.readFileSync(b, 'utf8'), 'conteudo-do-alvo');
  const fd = abreSemLink(a, fs.constants.O_WRONLY | fs.constants.O_TRUNC, 0o600, fs, 0); fs.closeSync(fd);
  assert.equal(fs.readFileSync(a, 'utf8'), '', 'sem troca, O_TRUNC continua truncando');
  fs.rmSync(d, { recursive: true, force: true });
});
