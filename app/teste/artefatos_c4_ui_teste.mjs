// C4-U · a ponte do visualizador com CARTÃO: capacidade não declarada, negada ou pendente nunca chega à rota `usar`; pendente pergunta ao dono UMA vez e só segue se ele permitir.
// Rodar: node --test teste/artefatos_c4_ui_teste.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tratar } from '../src/v2/criar/ponteArtefato.ts';

const falsa = (declaradas, resultados = {}) => { const chamadas = []; return { chamadas,
  ler: async (r) => { chamadas.push(['ler', r]); return r.startsWith('d/artefatos/capacidades') ? { declaradas } : {}; },
  enviar: async (r, c) => { chamadas.push(['enviar', r, c]); if (resultados.erro) throw new Error(resultados.erro); return resultados[c.metodo] ?? { ok: true }; } }; };
const decl = (estado, cap = 'arquivos', spec = {}) => [{ capacidade: cap, spec, estado, descricao: `desc ${cap}` }];
const usos = (api) => api.chamadas.filter((c) => c[0] === 'enviar');

test('capacidade aprovada: vira UMA chamada a `usar` com o id do artefato aberto e o resultado vem desembrulhado', async () => {
  const api = falsa(decl('aprovada'), { listar: { arquivos: [{ nome: 'a', bytes: 1 }] }, gravar: { ok: true, arquivo: { nome: 'a', bytes: 1 } }, ler: { arquivo: { nome: 'a', bytes: 1, base64: 'eA==' } }, apagar: { ok: true } }); let perguntou = 0; const o = { aprovar: async () => { perguntou++; return true; } };
  assert.deepEqual(await tratar('art-1', { koema: 1, id: 1, metodo: 'arquivos.listar', args: {} }, api, o), { id: 1, resultado: [{ nome: 'a', bytes: 1 }] });
  assert.deepEqual(await tratar('art-1', { koema: 1, id: 2, metodo: 'arquivos.gravar', args: { nome: 'a', texto: 'x', id: 'OUTRO' } }, api, o), { id: 2, resultado: { nome: 'a', bytes: 1 } });
  assert.deepEqual(await tratar('art-1', { koema: 1, id: 3, metodo: 'arquivos.ler', args: { nome: 'a' } }, api, o), { id: 3, resultado: { nome: 'a', bytes: 1, base64: 'eA==' } }); assert.deepEqual(await tratar('art-1', { koema: 1, id: 4, metodo: 'arquivos.apagar', args: { nome: 'a' } }, api, o), { id: 4, resultado: { ok: true } });
  assert.equal(perguntou, 0, 'aprovada não pergunta de novo'); assert.deepEqual(usos(api).map((c) => [c[1], c[2].id, c[2].capacidade, c[2].metodo]), [['d/artefatos/usar', 'art-1', 'arquivos', 'listar'], ['d/artefatos/usar', 'art-1', 'arquivos', 'gravar'], ['d/artefatos/usar', 'art-1', 'arquivos', 'ler'], ['d/artefatos/usar', 'art-1', 'arquivos', 'apagar']]);
});
test('dados.ler e perguntar também passam pela capacidade certa', async () => {
  const a1 = falsa([...decl('aprovada', 'dados', { fontes: ['artefato:x-art/c'] }), ...decl('aprovada', 'perguntar')], { ler: { registros: [{ id: 'a', rev: 1, dados: {} }] }, perguntar: { texto: 'quatro' } });
  assert.deepEqual(await tratar('art-1', { koema: 1, id: 1, metodo: 'dados.ler', args: { fonte: 'artefato:x-art/c' } }, a1, {}), { id: 1, resultado: [{ id: 'a', rev: 1, dados: {} }] }); assert.deepEqual(await tratar('art-1', { koema: 1, id: 2, metodo: 'perguntar', args: { prompt: '2+2?' } }, a1, {}), { id: 2, resultado: { texto: 'quatro' } });
  assert.deepEqual(usos(a1).map((c) => [c[2].capacidade, c[2].metodo, c[2].args]), [['dados', 'ler', { fonte: 'artefato:x-art/c' }], ['perguntar', 'perguntar', { prompt: '2+2?' }]]);
});
test('pendente: pergunta ao dono (com a descrição e a especificação) e só segue se ele permitir; negou = erro e NENHUMA chamada a `usar`', async () => {
  const pedidos = []; const api = falsa(decl('pendente', 'dados', { fontes: ['artefato:x-art/c'] }), { ler: { registros: [] } });
  const r = await tratar('art-1', { koema: 1, id: 7, metodo: 'dados.ler', args: { fonte: 'artefato:x-art/c' } }, api, { aprovar: async (c) => { pedidos.push(c); return false; } });
  assert.equal(r.id, 7); assert.match(r.erro, /não aprov|negad/i); assert.equal(usos(api).length, 0); assert.deepEqual(pedidos, [{ capacidade: 'dados', spec: { fontes: ['artefato:x-art/c'] }, descricao: 'desc dados' }]);
  const api2 = falsa(decl('pendente'), { listar: { arquivos: [] } }); assert.deepEqual(await tratar('art-1', { koema: 1, id: 8, metodo: 'arquivos.listar', args: {} }, api2, { aprovar: async () => true }), { id: 8, resultado: [] }); assert.equal(usos(api2).length, 1);
  const api3 = falsa(decl('pendente')); assert.match((await tratar('art-1', { koema: 1, id: 9, metodo: 'arquivos.listar', args: {} }, api3, {})).erro, /não aprov|negad/i); assert.equal(usos(api3).length, 0, 'sem quem pergunte, pendente não passa');
});
test('negada ou não declarada: erro direto, sem perguntar e sem chamar `usar`', async () => {
  let n = 0; const o = { aprovar: async () => { n++; return true; } };
  const neg = falsa(decl('negada')); assert.match((await tratar('art-1', { koema: 1, id: 1, metodo: 'arquivos.listar', args: {} }, neg, o)).erro, /negad/i); assert.equal(usos(neg).length, 0);
  const sem = falsa([]); assert.match((await tratar('art-1', { koema: 1, id: 2, metodo: 'perguntar', args: { prompt: 'x' } }, sem, o)).erro, /não declar/i); assert.equal(usos(sem).length, 0); assert.equal(n, 0);
});
test('método de capacidade desconhecido e erro da API viram {id, erro}', async () => {
  const api = falsa(decl('aprovada')); assert.match((await tratar('art-1', { koema: 1, id: 1, metodo: 'arquivos.explodir', args: {} }, api, {})).erro, /desconhecido/); assert.equal(usos(api).length, 0);
  assert.deepEqual(await tratar('art-1', { koema: 1, id: 2, metodo: 'arquivos.listar', args: {} }, falsa(decl('aprovada'), { erro: 'no máximo 20 arquivos por artefato' }), {}), { id: 2, erro: 'no máximo 20 arquivos por artefato' });
});

test('MÉDIO C4 · pedido que EXPIROU (a página já desistiu) não executa quando o dono permite tarde', async () => {
  const api = falsa(decl('pendente'), { listar: { arquivos: [] } }); let vale = true;
  const r = await tratar('art-1', { koema: 1, id: 5, metodo: 'arquivos.listar', args: {} }, api, { aprovar: async () => { vale = false; return true; }, aindaVale: () => vale });
  assert.equal(r.id, 5); assert.match(r.erro, /expirou/i); assert.equal(usos(api).length, 0, 'executou um pedido expirado');
  const api2 = falsa(decl('pendente'), { listar: { arquivos: [] } }); assert.deepEqual(await tratar('art-1', { koema: 1, id: 6, metodo: 'arquivos.listar', args: {} }, api2, { aprovar: async () => true, aindaVale: () => true }), { id: 6, resultado: [] });
});

test('MÉDIO C4 · pedido expirado NÃO executa nem quando a capacidade já estava aprovada (a consulta demorou mais que o prazo da página)', async () => {
  const api = falsa(decl('aprovada'), { gravar: { ok: true, arquivo: { nome: 'a', bytes: 1 } } });
  const r = await tratar('art-1', { koema: 1, id: 8, metodo: 'arquivos.gravar', args: { nome: 'a', texto: 'x' } }, api, { aindaVale: () => false }); assert.equal(r.id, 8); assert.match(r.erro, /expirou/i); assert.equal(usos(api).length, 0, 'gravou depois de a página desistir');
  assert.deepEqual((await tratar('art-1', { koema: 1, id: 9, metodo: 'arquivos.gravar', args: { nome: 'a', texto: 'x' } }, falsa(decl('aprovada'), { gravar: { ok: true, arquivo: { nome: 'a', bytes: 1 } } }), { aindaVale: () => true })).id, 9);
});
