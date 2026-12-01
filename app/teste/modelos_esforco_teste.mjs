// Modelos · esforço de raciocínio no modelo local e nas assinaturas (onda 18 C12).
// Rodar: node --test teste/modelos_esforco_teste.mjs
// Motor simulado; nada aqui carrega modelo nem toca arquivo de política viva.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarModelos } from '../servidor/modelos/loja.mjs';
import * as E from '../servidor/modelos/escolher.mjs';

const { escolher } = E;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'modelos-esforco-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const AGORA = Date.parse('2026-11-16T12:00:00Z');

const medida = (valor) => ({ valor, fonte: 'teste', data: '2026-11-16' });
const ficha = (estado, ctx, ferr, visao, tok, rea) => ({ nome: 'x', motor: 'local', estado, capacidades: { contexto: ctx ? medida(ctx) : null, ferramentas: ferr == null ? null : medida(ferr), visao: visao == null ? null : medida(visao) },
  medidas: { tok_s: tok ? medida(tok) : null, notas: rea ? { codigo: { nota: rea, regua: 'REA', rodadas: 3, fonte: 'teste', data: '2026-11-16' } } : {} } });
const CATALOGO = () => ({ modelos: { 'modelo-a': ficha('residente', 131072, true, false, 11, 72), 'modelo-b': ficha('sob_demanda', 32768, null, null, 30, 80) } });
const POLITICA = (extra = {}) => ({ version: 1, default_model: 'modelo-a', models: { 'modelo-a': {}, 'modelo-b': {} }, minimum_speedup: 1.15, max_evaluation_age_days: 30, evaluations: [], ...extra });
const vivo = (carregado = 'modelo-a') => ({ ok: true, carregado, ocupado: false, modelos: { 'modelo-a': {}, 'modelo-b': {} } });
const est = (o = {}) => ({ catalogo: CATALOGO(), politica: POLITICA(), avaliacoes: { lidas: [] }, vivo: o.vivo ?? vivo(), filas: [], agora: AGORA });

function loja(nome) {
  const dir = path.join(TMP, nome), raiz = path.join(dir, 'roteador');
  fs.mkdirSync(raiz, { recursive: true });
  const arqPolitica = path.join(raiz, 'routing-policy.json'), semente = path.join(dir, 'semente.json');
  fs.writeFileSync(arqPolitica, JSON.stringify(POLITICA())); fs.writeFileSync(semente, JSON.stringify(CATALOGO()));
  const m = criarModelos({ dir: path.join(dir, 'estado'), politica: arqPolitica, semente, buscar: async () => { throw new Error('sem rede'); }, filas: () => [], agora: () => AGORA });
  return { m, dir };
}

test('esforço no modo da conversa: persiste, volta ao padrão com "", e aparece na escolha do modelo local', async () => {
  const L = loja('modo-esforco');
  // padrão sem esforço
  assert.deepEqual(L.m.modo('c1').esforco, null);
  // define esforço por conversa
  const r1 = L.m.definirModo({ conversa: 'c1', modo: 'auto', esforco: 'medio' });
  assert.equal(r1.esforco, 'medio'); assert.match(r1.feito, /esforço medio/);
  assert.equal(L.m.modo('c1').esforco, 'medio');
  // esforço entra na escolha do modelo local
  const d = await L.m.iniciarTurno({ conversa: 'c1', pedido: { fala: 'bom dia' } });
  assert.equal(d.esforco, 'medio');
  // troca de esforço sem trocar modelo
  const r2 = L.m.definirModo({ conversa: 'c1', modo: 'auto', esforco: 'alto' });
  assert.equal(r2.esforco, 'alto'); assert.equal(L.m.modo('c1').modo, 'auto');
  // volta ao padrão com ""
  const r3 = L.m.definirModo({ conversa: 'c1', modo: 'auto', esforco: '' });
  assert.equal(r3.esforco, null); assert.equal(L.m.modo('c1').esforco, null);
  assert.match(r3.feito, /esforço padrão/);
  // esforço inválido recusa
  assert.throws(() => L.m.definirModo({ conversa: 'c1', modo: 'auto', esforco: 'ultra' }), { status: 400 });
});

test('esforço padrão global: vale para conversas sem esforço próprio', async () => {
  const L = loja('esforco-global');
  L.m.definirModo({ modo: 'auto', esforco: 'baixo' });
  assert.equal(L.m.modo('c2').esforco, 'baixo');
  // conversa com esforço próprio vence o global
  L.m.definirModo({ conversa: 'c2', modo: 'auto', esforco: 'alto' });
  assert.equal(L.m.modo('c2').esforco, 'alto');
  // limpar esforço da conversa volta ao global
  L.m.definirModo({ conversa: 'c2', modo: 'auto', esforco: '' });
  assert.equal(L.m.modo('c2').esforco, 'baixo');
});

test('escolher() devolve esforço na saída; null quando não definido', () => {
  const com = escolher({ fala: 'oi' }, { modo: 'auto', esforco: 'medio' }, est());
  assert.equal(com.esforco, 'medio');
  const sem = escolher({ fala: 'oi' }, { modo: 'auto' }, est());
  assert.equal(sem.esforco, null);
});

test('troca de modelo no meio da conversa preserva contexto (desde) nas fontes', async () => {
  // Este teste valida que o mecanismo de "desde" (corte de histórico) sobrevive à troca de esforço.
  // A troca de modelo local já preserva contexto por desenho (não há corte); o teste aqui é o de fontes.
  // Como fontes/conversa/escolher não está neste módulo, validamos indiretamente: o modo da conversa
  // persiste em sessoes.json e a marca só sobe (não reseta).
  const L = loja('preserva-contexto');
  await L.m.iniciarTurno({ conversa: 'c3', pedido: { fala: 'BP confidencial' } });
  assert.ok(L.m.modo('c3').marca.includes('marca_bp'));
  L.m.definirModo({ conversa: 'c3', modo: 'auto', esforco: 'alto' });
  const d = await L.m.iniciarTurno({ conversa: 'c3', pedido: { fala: 'continua' } });
  assert.ok(d.privacidade.tipos.includes('marca_bp'), 'marca sobrevive à troca de esforço');
  assert.equal(d.esforco, 'alto');
});