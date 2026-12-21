import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { comporSistema } from '../servidor/estudio/estudio.mjs';

test('OD003 adapta escrita legada às ferramentas nativas de arquivo do Estúdio', () => {
  for (const legado of ['slim', 'classic']) {
    const prompt = comporSistema({
      legado,
      assets: fileURLToPath(new URL('../servidor/estudio/od', import.meta.url)),
      kind: 'marketing',
      texto: 'Crie uma landing sintética.',
    });
    assert.match(prompt, /mcp_chamar, servidor "estudio", ferramenta "escrever_arquivo"/);
    assert.match(prompt, /Não use gravar_arquivo nem editar_arquivo do harness/);
    assert.match(prompt, /Não tente renomear uma escrita recusada/);
  }
});
