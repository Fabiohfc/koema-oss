// r24 · maquina-b 01/12: o Syncthing do dono tem uma pasta com path="~" (a casa inteira). O "~" sozinho era tratado como caminho inválido
// e travava toda escrita ("caminho sincronizado inválido ou não local"), então a pasta de trabalho nunca era preparada.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pastasSincronizadas } from '../servidor/harness/ferramentas.mjs';
import { areaPortatil } from '../servidor/plataforma/area_trabalho.mjs';

const CASA = 'C:\\Users\\usuario', LOCAL = 'C:\\Users\\usuario\\AppData\\Local';
const XML = '<configuration><folder id="a" path="~"></folder><folder id="b" path="~\\Docs"></folder><folder id="c" path="D:\\sync"></folder></configuration>';
const dirs = new Set(['C:\\', 'C:\\Users', CASA, 'C:\\Users\\usuario\\AppData', LOCAL].map((d) => d.toLowerCase()));
const io = {
  lstatSync(p) { const k = path.win32.normalize(p).replace(/[\\/]+$/, '').toLowerCase() || p.toLowerCase(); const ok = dirs.has(k) || dirs.has(k + '\\');
    if (!ok && !/syncthing[\\/]config\.xml$/i.test(p)) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
    return { isDirectory: () => !/\.xml$/i.test(p), isSymbolicLink: () => false }; },
  realpathSync: (p) => p,
  readFileSync: () => XML,
};
const env = { LOCALAPPDATA: LOCAL, APPDATA: CASA + '\\AppData\\Roaming', USERPROFILE: CASA, OneDrive: CASA + '\\OneDrive - Empresa' };

test('"~" sozinho é a casa: não gera falha e entra como pasta sincronizada', () => {
  const r = pastasSincronizadas({ home: CASA, plataforma: 'win32', env, io });
  assert.deepEqual(r.falhas, []);
  assert.ok(r.pastas.some((s) => s.caminho.toLowerCase() === CASA.toLowerCase()), 'a casa precisa estar na lista');
  assert.ok(r.pastas.some((s) => s.caminho.toLowerCase() === (CASA + '\\Docs').toLowerCase()), '"~\\Docs" continua valendo');
});

test('casa inteira sincronizada: recusa a pasta de trabalho por esse motivo (e não por "caminho inválido"); só uma pasta fora da casa serve', () => {
  const a = areaPortatil({ casa: CASA, plataforma: 'win32', env, io });
  assert.equal(a.preparar, false);
  assert.equal(a.pronta, false);
  assert.ok(a.motivos.some((m) => /cruza pasta sincronizada/.test(m)), JSON.stringify(a.motivos));
  assert.ok(!a.motivos.some((m) => /inválido ou não local/.test(m)), 'o motivo antigo, enganoso, não pode voltar');
});
