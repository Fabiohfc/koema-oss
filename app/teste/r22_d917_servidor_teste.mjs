// r22 · D917 ponta a ponta a partir do código-fonte: sobe koema-ui.mjs em modo portátil SEM motor local (leve), CLI de assinatura FALSO, e roda a prova
// (teste/r22_prova/prova-leve.mjs): cartão por pasta com a chave do app, leitura só da pasta liberada, injeção por arquivo, CPF, link, confidencial, gravar, revogar.
// Rede: só loopback; o CLI falso nunca fala com rede. TMPDIR fora da home.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import os from 'node:os';
const AQUI = path.dirname(fileURLToPath(import.meta.url)), RAIZ = path.resolve(AQUI, '..');
test('r22 servidor leve ponta a ponta (prova-leve do pacote, rodada na fonte)', { timeout: 240000 }, () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR || (process.platform === 'win32' ? os.tmpdir() : '/var/tmp'), 'r22-srv-'))), home = path.join(base, 'home'), ev = path.join(base, 'ev');
  fs.mkdirSync(home); fs.mkdirSync(ev); const fake = path.join(AQUI, 'r22_prova', 'fake'); // o servidor roda pelo caminho real (via link ele não parte)
  const r = spawnSync(process.execPath, [path.join(AQUI, 'r22_prova', 'prova-leve.mjs')], { env: { PATH: `${fake}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, APP_DIR: RAIZ, FAKE_DIR: fake, EVID_DIR: ev, LANG: 'C.UTF-8' }, encoding: 'utf8', timeout: 220000 });
  const saida = `${r.stdout}\n${r.stderr}`;
  assert.equal(r.status, 0, saida.slice(-3000));
  assert.match(saida, /OK 11 ·/); assert.match(saida, /FIM · sem queda do servidor: true/);
  assert.ok(!/FALHOU/.test(saida));
});
