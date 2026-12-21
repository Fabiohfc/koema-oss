// D1013: sem configuração, a tela Arquivos navega e escreve na área da Koema (antes recusava toda escrita no app desktop).
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { raizesDe, criarArquivos } from '../servidor/onda2/arquivos.mjs';

const ui = readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');

test('ponte: escrita cai na área da Koema quando KOEMA_UI_RAIZES_ESCRITA falta; navegação ganha a raiz "koema"', () => {
  assert.match(ui, /criarArquivos\(\{ raizes: raizesDe\(process\.env\.KOEMA_UI_RAIZES_ESCRITA \|\| RAIZ_DA_KOEMA\) \}\)/);
  assert.match(ui, /if \(Object\.keys\(RAIZES\)\.join\(\) === 'work' && !RAIZES\.koema\) RAIZES\.koema = RAIZ_DA_KOEMA;/);
  assert.ok(ui.indexOf('const RAIZ_DA_KOEMA') < ui.indexOf('RAIZES.koema = RAIZ_DA_KOEMA'));
});

test('a área vira raiz de escrita e o que fica fora dela continua recusado', async () => {
  const area = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'koema-area-')));
  const arq = criarArquivos({ raizes: raizesDe(area) });
  assert.deepEqual(arq.raizes, [area]);
  await assert.rejects(async () => arq.criar({ caminho: path.join(os.tmpdir(), 'fora-d1013.txt'), conteudo: 'x' }), (e) => /fora das pastas liberadas/.test(String(e?.message ?? e?.erro ?? e)));
  assert.deepEqual(raizesDe(os.homedir()), []); // a casa inteira nunca vira raiz
});
