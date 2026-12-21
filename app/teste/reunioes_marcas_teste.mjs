// Onda 18c (P2-13) · Reuniões: as marcações de decisões e ações ficam no app (arquivo em <dados>), não só no navegador.
// Rodar: node --test teste/reunioes_marcas_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarReunioes, registrarReunioes } from '../servidor/reunioes.mjs';

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'reunioes-marcas-'));
const pega = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('devia ter recusado'); };
const L = 'koema-reunioes-checklist-v1:["Um","Ações"]', K = '["Um","Ações","Revisar",0]';

test('marcar grava no arquivo do app; outra instância (app reaberto) lê a mesma marcação; desmarcar tira', () => {
  const arq = path.join(T, 'a', 'reunioes_marcas.json'), s = criarReunioes({ transporte: () => assert.fail('sem rede'), marcas: arq });
  assert.deepEqual(s.marcasDe(L).marcas, {});
  s.marcar({ lista: L, chave: K, marcado: true });
  assert.deepEqual(criarReunioes({ marcas: arq }).marcasDe(L).marcas, { [K]: true });
  s.marcar({ lista: L, chave: K, marcado: false });
  assert.deepEqual(s.marcasDe(L).marcas, {});
});

test('migração do navegador: várias de uma vez, sem apagar outra lista; entrada torta recusada', () => {
  const arq = path.join(T, 'b', 'm.json'), s = criarReunioes({ marcas: arq }), outra = 'koema-reunioes-checklist-v1:["Dois","Decisões"]';
  s.marcar({ lista: outra, chave: 'x', marcado: true });
  s.marcar({ lista: L, itens: { [K]: true, '["Um","Ações","Outra",0]': true } });
  assert.equal(Object.keys(s.marcasDe(L).marcas).length, 2); assert.deepEqual(s.marcasDe(outra).marcas, { x: true });
  assert.equal(pega(() => s.marcar({ lista: L, chave: 'a\nb', marcado: true })).status, 400);
  assert.equal(pega(() => s.marcar({ lista: L, chave: K, marcado: 'sim' })).status, 400);
  assert.equal(pega(() => criarReunioes({}).marcar({ lista: L, chave: K, marcado: true })).status, 503);
});

test('as rotas que a tela chama existem e a tela não guarda mais a marcação no navegador', () => {
  const rotas = { leitura: [], escrita: [] }; registrarReunioes({ leitura: (p) => rotas.leitura.push(p), escrita: (p) => rotas.escrita.push(p) }, criarReunioes({}));
  assert.ok(rotas.leitura.includes('/api/k/reunioes/marcas')); assert.ok(rotas.escrita.includes('/api/k/reunioes/marcar'));
  const tela = fs.readFileSync(new URL('../src/v2/Reunioes.tsx', import.meta.url), 'utf8');
  assert.ok(tela.includes("'reunioes/marcar'")); assert.ok(!/localStorage\.setItem/.test(tela), 'nada é gravado no navegador');
});
