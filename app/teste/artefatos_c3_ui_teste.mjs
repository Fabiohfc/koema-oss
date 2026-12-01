// C3-U · a ponte do visualizador (src/v2/criar/ponteArtefato.ts): o que a PÁGINA do artefato pede por postMessage vira chamada à API com o id do ARTEFATO ABERTO, nada além.
// Rodar: node --test teste/artefatos_c3_ui_teste.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tratar } from '../src/v2/criar/ponteArtefato.ts';

const falsa = (respostas = {}) => { const chamadas = []; return { chamadas, ler: async (r) => { chamadas.push(['ler', r]); return respostas[r.split('?')[0]] ?? {}; }, enviar: async (r, c) => { chamadas.push(['enviar', r, c]); if (respostas.erro) throw new Error(respostas.erro); return respostas[r] ?? { ok: true }; } }; };

test('ponte: mensagem que não é da Koema é ignorada (null)', async () => {
  const api = falsa(); for (const m of [null, 'x', 5, {}, { koema: 2, id: 1, metodo: 'db.listar' }, { koema: 1, metodo: 'db.listar' }, { koema: 1, id: 'a', metodo: 'db.listar' }]) assert.equal(await tratar('art-1', m, api), null, JSON.stringify(m));
  assert.equal(api.chamadas.length, 0);
});
test('ponte: db.* vira rota da API SEMPRE com o id do artefato aberto (o id vindo da página é ignorado)', async () => {
  const api = falsa({ 'd/artefatos/db/colecoes': { colecoes: [{ colecao: 'c', docs: 1 }] }, 'd/artefatos/db/listar': { registros: [{ id: 'a', rev: 1, dados: {} }] }, 'd/artefatos/db/ler': { id: 'a', rev: 1, dados: { x: 1 } }, 'd/artefatos/db': { ok: true, doc: 'n1', rev: 1 } });
  assert.deepEqual(await tratar('art-1', { koema: 1, id: 7, metodo: 'db.colecoes', args: {} }, api), { id: 7, resultado: [{ colecao: 'c', docs: 1 }] });
  assert.deepEqual(await tratar('art-1', { koema: 1, id: 8, metodo: 'db.listar', args: { colecao: 'tarefas', id: 'OUTRO' } }, api), { id: 8, resultado: [{ id: 'a', rev: 1, dados: {} }] });
  assert.deepEqual(await tratar('art-1', { koema: 1, id: 9, metodo: 'db.ler', args: { colecao: 'c', doc: 'a' } }, api), { id: 9, resultado: { id: 'a', rev: 1, dados: { x: 1 } } });
  const g = await tratar('art-1', { koema: 1, id: 10, metodo: 'db.gravar', args: { colecao: 'c', doc: null, dados: { t: 1 }, rev: 0, id: 'OUTRO' } }, api); assert.deepEqual(g, { id: 10, resultado: { ok: true, doc: 'n1', rev: 1 } });
  await tratar('art-1', { koema: 1, id: 11, metodo: 'db.mesclar', args: { colecao: 'c', doc: 'a', dados: { b: 2 } } }, api); await tratar('art-1', { koema: 1, id: 12, metodo: 'db.apagar', args: { colecao: 'c', doc: 'a' } }, api);
  assert.deepEqual(api.chamadas.map((c) => c[1]), ['d/artefatos/db/colecoes?id=art-1', 'd/artefatos/db/listar?id=art-1&colecao=tarefas', 'd/artefatos/db/ler?id=art-1&colecao=c&doc=a', 'd/artefatos/db', 'd/artefatos/db', 'd/artefatos/db']);
  assert.deepEqual(api.chamadas[3][2], { id: 'art-1', acao: 'set', colecao: 'c', doc: undefined, dados: { t: 1 }, rev: 0 }); assert.equal(api.chamadas[4][2].acao, 'update'); assert.equal(api.chamadas[5][2].acao, 'delete'); assert.equal(api.chamadas[5][2].id, 'art-1');
});
test('ponte: método desconhecido, argumentos que não são texto e erro da API viram {id, erro} (nunca derrubam, nunca chamam a API à toa)', async () => {
  const api = falsa(); const r = await tratar('art-1', { koema: 1, id: 3, metodo: 'sistema.apagar_tudo', args: {} }, api); assert.equal(r.id, 3); assert.match(r.erro, /desconhecido/); assert.equal(api.chamadas.length, 0);
  const r2 = await tratar('art-1', { koema: 1, id: 4, metodo: 'db.listar', args: { colecao: { x: 1 } } }, api); assert.match(r2.erro, /inválid/); assert.equal(api.chamadas.length, 0);
  const r3 = await tratar('art-1', { koema: 1, id: 5, metodo: 'db.gravar', args: { colecao: 'c', dados: {} } }, falsa({ erro: 'conflito: o registro mudou' })); assert.deepEqual(r3, { id: 5, erro: 'conflito: o registro mudou' });
  const r4 = await tratar('art-1', { koema: 1, id: 6, metodo: 'db.listar' }, api); assert.match(r4.erro, /inválid/);
});
