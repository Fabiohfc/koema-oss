// D709 · restaurar uma versão não duplica a moldura de CSP no HTML baixado (nem no salvo).
// ler() devolve o HTML com a meta de CSP injetada; quem salva de volta o que leu (restaurar) não pode gravar essa meta.
// Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/artefatos_csp_restaurar_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { criarArtefatos } from '../servidor/artefatos/artefatos.mjs';

const tmp = () => fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'artefatos-csp-'));
const conta = (html) => (html.match(/http-equiv=["']?Content-Security-Policy/gi) || []).length;
const modelo = (html) => async () => html;
const HEAD = '<!doctype html><html><head><title>t</title></head><body>v1</body></html>';
const SEM_HEAD = '<p>sem head</p>';
const PROPRIA = `<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'"><title>x</title></head><body>própria</body></html>`;

async function cria(html) {
  const raiz = tmp(), a = criarArtefatos({ raiz, modelos: { local: modelo(html) }, agora: () => 1700000000000 });
  return { a, raiz, c: await a.criar({ prompt: 'p', nome: 'n' }) };
}
const bruto = (raiz, id, v) => fs.readFileSync(path.join(raiz, id, 'versoes', `${String(v).padStart(4, '0')}.html`), 'utf8');
const htmlDe = (x) => (typeof x === 'string' ? x : x.html);

test('restaurar a versão lida (com a meta de leitura) grava o HTML original, sem duplicar a CSP', async () => {
  const { a, raiz, c } = await cria(HEAD);
  const lido = a.ler(c.id, 1); assert.equal(conta(lido.html), 1, 'ler() acrescenta uma meta de CSP');
  const s = a.salvar({ id: c.id, html: lido.html, base: lido.base });
  assert.equal(s.versao, 2);
  assert.equal(bruto(raiz, c.id, 2), HEAD, 'o salvo é o original byte a byte, sem a moldura');
  assert.equal(conta(htmlDe(a.exportarHtml(c.id, 2))), 1, 'o HTML baixado tem uma só CSP');
});

test('restaurar três vezes seguidas continua com uma só CSP (não acumula)', async () => {
  const { a, raiz, c } = await cria(HEAD);
  let atual = a.ler(c.id, 1);
  for (let i = 0; i < 3; i++) { const s = a.salvar({ id: c.id, html: atual.html, base: atual.base }); atual = a.ler(c.id, s.versao); }
  assert.equal(atual.versao, 4); assert.equal(bruto(raiz, c.id, 4), HEAD); assert.equal(conta(atual.html), 1);
});

test('HTML sem <head>: a moldura de leitura também sai ao salvar', async () => {
  const { a, raiz, c } = await cria(SEM_HEAD);
  const lido = a.ler(c.id, 1), s = a.salvar({ id: c.id, html: lido.html, base: lido.base });
  assert.equal(bruto(raiz, c.id, s.versao), SEM_HEAD);
});

test('uma CSP PRÓPRIA do artefato não é tocada ao salvar (só a moldura de leitura é retirada)', async () => {
  const { a, raiz, c } = await cria(PROPRIA);
  const lido = a.ler(c.id, 1); assert.equal(conta(lido.html), 1, 'a de leitura substitui a própria na prévia');
  const editado = PROPRIA.replace('própria', 'editada'), s = a.salvar({ id: c.id, html: editado, base: lido.base });
  assert.equal(bruto(raiz, c.id, s.versao), editado, 'HTML novo salvo como veio, com a CSP própria dele');
});

test('salvar vazio ou só com espaço continua recusado (400)', async () => {
  const { a, c } = await cria(HEAD); const lido = a.ler(c.id, 1);
  for (const html of ['', '   \n', 123]) assert.throws(() => a.salvar({ id: c.id, html, base: lido.base }), (e) => e.status === 400 || /vazio/.test(e.message));
});
