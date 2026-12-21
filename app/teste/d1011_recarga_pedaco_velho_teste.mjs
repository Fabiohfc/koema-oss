// D1011: aba aberta após atualizar o app pede pedaço de JS da versão anterior; a seção recarrega sozinha uma vez, sem laço.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const re = new RegExp(src.match(/const PEDACO_VELHO = \/(.+)\/i;/)[1], 'i');

test('erro de pedaço velho (Chrome, Safari, Firefox) é reconhecido; erro comum não', () => {
  assert.ok(re.test('Failed to fetch dynamically imported module: app://x/assets/Conexoes-abc.js'));
  assert.ok(re.test('Importing a module script failed.'));
  assert.ok(re.test('error loading dynamically imported module'));
  assert.ok(!re.test("Cannot read properties of undefined (reading 'map')"));
});

test('recarga automática tem trava de 30 s em sessionStorage (sem laço)', () => {
  const corpo = src.slice(src.indexOf('componentDidCatch'), src.indexOf('render() {', src.indexOf('componentDidCatch')));
  assert.match(corpo, /koema-recarga-pedaco/);
  assert.match(corpo, /< 30000\) return/);
  assert.ok(corpo.indexOf('setItem') < corpo.indexOf('reload()'));
});
