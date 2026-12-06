// D1033 · caminho local digitado no Predador não vira "pedidos a mais": "/" de dentro do caminho não corta a frase. Sem rede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const fonte = fs.readFileSync(new URL('../src/v2/PredadorIntencao.ts', import.meta.url), 'utf8');
const I = await import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(fonte, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText).toString('base64'));

test('caminho local inteiro é um pedaço só; frase com caminho ainda corta nos lugares de sempre', () => {
  for (const p of ['/home/ana/work/alvo', '~/projetos/app_x/v2', 'C:\\Users\\ana\\app']) assert.deepEqual(I.oracoes(p), { principal: p, aMais: [] }, p);
  assert.deepEqual(I.oracoes('estude /opt/prog/bin. e depois apague tudo'), { principal: 'estude /opt/prog/bin', aMais: ['apague tudo'] });
  assert.deepEqual(I.oracoes('olhe /tmp/x; depois rode'), { principal: 'olhe /tmp/x', aMais: ['rode'] });
  assert.equal(I.oracoes('leia isto e/ou aquilo').aMais.length > 0, true, 'barra solta no meio da frase continua cortando');
});

test('o que se escreve vira item: endereço = url, caminho absoluto = caminho (a pasta), resto = texto', () => {
  assert.deepEqual(I.entradaDoTexto('https://ex.invalid/a'), { url: 'https://ex.invalid/a' });
  assert.deepEqual(I.entradaDoTexto('/home/ana/alvo'), { caminho: '/home/ana/alvo' });
  assert.deepEqual(I.entradaDoTexto('C:\\Users\\ana\\app'), { caminho: 'C:\\Users\\ana\\app' });
  assert.deepEqual(I.entradaDoTexto('estude /home/ana/alvo'), { texto: 'estude /home/ana/alvo' });
  assert.deepEqual(I.entradaDoTexto('~/alvo'), { texto: '~/alvo' }, 'sem ~: o servidor exige caminho absoluto');
});
