import assert from 'node:assert/strict';
import { test } from 'node:test';
import { termosDaBuscaMemoria } from '../servidor/memoria/termos.mjs';

const paradas = new Set(['do', 'de', 'a', 'o', 'para']);
const termos = (texto) => termosDaBuscaMemoria(texto, paradas);

test('preserva a janela curta: Unicode, ordem e deduplicação', () => {
  assert.deepEqual(termos('A COR do ÍnDICE de café café à'), ['cor', 'índice', 'café']);
});

test('teto pontuado combina começo e fim, sem duplicar nem deixar palavras de parada ocupar vagas', () => {
  const serie = Array.from({ length: 26 }, (_, i) => 'termo_' + String(i).padStart(2, '0'));
  assert.deepEqual(termos(serie.join(' ') + ' para a termo_09 do termo_25'),
    [...serie.slice(0, 10), ...serie.slice(-10)]);
});

test('pedido de automação deixa assunto composto na cauda sem descartar o começo', () => {
  const resultado = termos('REA25SINTETICO Monte automação manual com um passo aviso_app para avisar dentro do app. Nas dúvidas ou explicação diga qual é a chave de cor do inventário violeta segundo suas lembranças.');
  assert.ok(resultado.includes('automação'));
  assert.equal(resultado[15], 'inventário');
  assert.equal(resultado[16], 'violeta');
  assert.ok(resultado.length <= 20);
});
