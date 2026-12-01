// C1-U · funções puras do botão "Publicar como artefato" na conversa (src/v2/criar/publicarHtml.ts, tipos apagados pelo Node).
// Rodar: node --test teste/artefatos_c1_ui_teste.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { htmlDe, tituloDe, chaveDe, lerVinculo, gravarVinculo, limparVinculo } from '../src/v2/criar/publicarHtml.ts';

test('htmlDe: HTML puro, bloco cercado ```html (com texto antes/depois) e o que NÃO é página', () => {
  assert.equal(htmlDe('<h1>oi</h1>'), '<h1>oi</h1>');
  assert.equal(htmlDe('  \n<!doctype html><p>x</p>'), '<!doctype html><p>x</p>');
  assert.equal(htmlDe('Aqui está a página:\n```html\n<!doctype html><title>T</title><p>x</p>\n```\nPronto.'), '<!doctype html><title>T</title><p>x</p>');
  assert.equal(htmlDe('```HTML\n<p>a</p>\n```'), '<p>a</p>');
  assert.equal(htmlDe('```js\nconsole.log(1)\n```'), null);
  assert.equal(htmlDe('texto comum com <b>negrito</b>'), null);
  assert.equal(htmlDe('```html\n```'), null, 'bloco vazio');
  assert.equal(htmlDe(''), null);
  assert.equal(htmlDe('```html\n<p>1</p>\n```\n```html\n<p>2</p>\n```'), '<p>1</p>', 'só o primeiro bloco');
});
test('tituloDe: usa o <title> ou um nome neutro', () => {
  assert.equal(tituloDe('<title> Meu app </title><p>x</p>'), 'Meu app'); assert.equal(tituloDe('<p>x</p>'), 'Resposta da conversa'); assert.equal(tituloDe('<title></title>'), 'Resposta da conversa');
});
test('chaveDe: estável para o mesmo HTML e diferente para outro (guarda o vínculo ao remontar a conversa)', () => {
  assert.equal(chaveDe('<p>a</p>'), chaveDe('<p>a</p>')); assert.notEqual(chaveDe('<p>a</p>'), chaveDe('<p>b</p>')); assert.match(chaveDe('<p>a</p>'), /^[0-9a-z]+$/);
});

const armazem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, _m: m }; };
test('vínculo: colisão de chave (<p>Aa</p> × <p>B@</p>) NÃO faz uma resposta herdar o artefato da outra', () => {
  assert.equal(chaveDe('<p>Aa</p>'), chaveDe('<p>B@</p>'), 'pré-condição: o hash curto colide');
  const st = armazem(); gravarVinculo(st, '<p>Aa</p>', { id: 'a-1', versao: 1, url: '/p/a-1' });
  assert.equal(lerVinculo(st, '<p>B@</p>'), null); assert.equal(lerVinculo(st, '<p>Aa</p>')?.id, 'a-1');
});
test('vínculo: grava, lê, limpa; armazenamento que falha ou lixo guardado não derrubam', () => {
  const st = armazem(); assert.equal(lerVinculo(st, '<p>x</p>'), null); gravarVinculo(st, '<p>x</p>', { id: 'x-1', versao: 2, url: '/p/x-1' }); assert.deepEqual(lerVinculo(st, '<p>x</p>'), { id: 'x-1', versao: 2, url: '/p/x-1' });
  limparVinculo(st, '<p>x</p>'); assert.equal(lerVinculo(st, '<p>x</p>'), null);
  st.setItem(`koema_pub:${chaveDe('<p>y</p>')}`, '{lixo'); assert.equal(lerVinculo(st, '<p>y</p>'), null);
  const quebrado = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
  assert.equal(lerVinculo(quebrado, '<p>x</p>'), null); assert.doesNotThrow(() => gravarVinculo(quebrado, '<p>x</p>', { id: 'x-1', versao: 1, url: '/p/x-1' })); assert.doesNotThrow(() => limparVinculo(quebrado, '<p>x</p>'));
});
