// D1021 · Mods › Minhas habilidades: as legadas (arsenal, centenas) ficam num bloco recolhido; o formulário não fica abaixo de um paredão de botões.
// Rodar: node --test teste/d1021_legadas_recolhidas_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('ConteudosPessoais: botões de edição da linha principal excluem legadas; legadas dentro de <details data-legadas>', () => {
  const c = fs.readFileSync(new URL('../src/v2/ConteudosPessoais.tsx', import.meta.url), 'utf8');
  assert.match(c, /i\.tipo === 'skill' && !i\.legada\)\.map/);
  assert.match(c, /<details className="k-detalhe" data-legadas>/);
});
