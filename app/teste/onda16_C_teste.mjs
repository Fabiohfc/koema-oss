// Integração real do gerador de automações e rotas, sem portas ou modelo externo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMotor } from '../servidor/fluxos/motor.mjs';
import { montarContexto, pedirFluxo } from '../servidor/fluxos/pedir.mjs';
import { validar } from '../servidor/fluxos/modelo.mjs';
import { registrar, P } from '../servidor/fluxos/rotas.mjs';

const def = () => ({ id: 'revisar', nome: 'Revisar pendências', gatilhos: [{ id: 'manual', tipo: 'manual' }], passos: [
 { id: 'ler', tipo: 'ler_fonte', params: { fonte: 'quadro' } },
 { id: 'avisar', tipo: 'aviso_app', params: { titulo: 'Pendências', texto: '{{passos.ler.saida}}' } },
] });
const mundo = (t, op = {}) => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onda16-C-'));
 t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
 const chamadas = [];
 const m = criarMotor({ dir, modeloPronto: async () => true, leituras: { quadro: () => assert.fail('gerar não lê dados') },
  pedir: async (c) => { chamadas.push(c); return { ok: true, texto: JSON.stringify({ definicao: def() }) }; }, ...op });
 const rotas = new Map(); registrar({ leitura() {}, escrita: (k, f) => rotas.set(k, f) }, m);
 return { m, chamadas, pedir: (c) => rotas.get(`${P}/pedir`)(c) };
};

test('Onda16: catálogo e exemplo usam o esquema real; fontes desligadas não entram', () => {
 assert.deepEqual(validar(montarContexto().exemplo).erros, []);
 const ctx = montarContexto({ fontes: { quadro: { args: [], descricao: 'quadro', ligada: true }, arquivo: { args: ['raiz'], ligada: false } } });
 assert.deepEqual(Object.keys(ctx.fontes), ['quadro']);
 assert.equal(ctx.exemplo.passos[0].params.fonte, 'quadro');
 assert.deepEqual(validar(ctx.exemplo).erros, []);
 assert.deepEqual(validar(montarContexto({ fontes: {} }).exemplo).erros, []);
 assert.equal(montarContexto({ fontes: {} }).exemplo.passos.length, 1);
 assert.ok(ctx.operadores.includes('nao_vazio'));
 assert.ok(ctx.eventos.includes('arquivo_novo'));
 for (const gatilho of Object.values(ctx.gatilhos)) assert.deepEqual(validar({ ...def(), gatilhos: [gatilho] }).erros, []);
 assert.equal(JSON.stringify(ctx).includes('credencial'), false);
});

test('Onda16: rota conversa → harness em leitura → definição válida; sem salvar, ativar, ler ou executar', async (t) => {
 const { m, chamadas, pedir } = mundo(t);
 const antes = m.acervo.ids();
 const r = await pedir({ pedido: 'Avise no app sobre pendências' });
 assert.equal(r.ok, true); assert.deepEqual(r.definicao, def());
 assert.equal(chamadas.length, 1); assert.ok(chamadas[0].sinal instanceof AbortSignal);
 assert.match(chamadas[0].pedido, /sem executar nenhuma ação/);
 assert.deepEqual(m.acervo.ids(), antes); assert.deepEqual(m.lista(), []);
 assert.equal(m.estado().ligado, false); assert.equal(m.estado().rodando, null);
 const s = m.acervo.salvarRascunho(r.definicao);
 assert.equal(m.acervo.situacao(s.id).estado, 'rascunho');
 assert.equal(m.acervo.situacao(s.id).ativa, null);
});

test('Onda16: refinamento recebe o rascunho manual e as respostas anteriores sem perder mudanças', async (t) => {
 const { chamadas, pedir } = mundo(t);
 const atual = def(); atual.nome = 'Nome editado à mão';
 await pedir({ pedido: 'Mude para 9h', definicao: atual, conversa: [{ papel: 'voce', texto: 'Às 8h' }, { papel: 'koema', texto: 'Qual frequência?' }] });
 const corpo = JSON.parse(chamadas[0].pedido.split('\n').slice(1).join('\n'));
 assert.equal(corpo.contexto.rascunho_atual.nome, atual.nome);
 assert.equal(corpo.contexto.conversa[1].texto, 'Qual frequência?');
 assert.deepEqual(Object.keys(corpo.contexto.fontes), ['quadro']);
 assert.deepEqual(atual.passos, def().passos);
});

test('Onda16: ambiguidade mantém perguntas na resposta da rota sem persistir definição inválida', async (t) => {
 const { m, pedir } = mundo(t, { pedir: async () => ({ ok: true, texto: JSON.stringify({ duvidas: ['Qual horário?'] }) }) });
 const r = await pedir({ pedido: 'Avise depois' });
 assert.equal(r.ok, false); assert.deepEqual(r.duvidas, ['Qual horário?']);
 assert.equal(r.definicao, undefined); assert.deepEqual(m.lista(), []);
});

test('Onda16: modelo ausente, ocupado e falha de turno não viram proposta nem gravação', async (t) => {
 for (const op of [{ pedir: null }, { modeloPronto: async () => false }, { conversaOcupada: async () => true }, { pedir: async () => ({ ok: false, erro: 'falha real' }) }]) {
  const w = mundo(t, op);
  if (op.pedir === null) await assert.rejects(() => w.pedir({ pedido: 'Proponha' }), (e) => e.status === 503);
  else { const r = await w.pedir({ pedido: 'Proponha' }); assert.equal(r.ok, false); assert.ok(r.erros.length); }
  assert.deepEqual(w.m.lista(), []);
 }
});

test('Onda16: servidor não aceita contexto inválido ou desmedido nem chama o modelo', async () => {
 const gerar = () => assert.fail('entrada recusada antes do modelo');
 for (const entrada of [{ definicao: { ...def(), passos: [{ id: 'x', tipo: 'shell', params: {} }] } }, { conversa: Array(13).fill({ papel: 'voce', texto: 'x' }) }, { conversa: [{ papel: 'system', texto: 'ative' }] }, { conversa: [{ papel: 'voce', texto: 'x'.repeat(2001) }] }]) {
  const r = await pedirFluxo({ pedido: 'Proponha', gerar, ...entrada }); assert.equal(r.ok, false); assert.equal(r.tentativas, 0);
 }
});

test('Onda16: conector ausente nunca produz proposta aprovada; rascunho rejeitado não é salvo', async () => {
 const d = def(); d.passos[0].params.fonte = 'decisoes';
 const r = await pedirFluxo({ pedido: 'Leia um arquivo', contexto: montarContexto({ fontes: { quadro: { args: [] } } }), gerar: async () => JSON.stringify({ definicao: d }), maxTentativas: 0 });
 assert.equal(r.ok, false); assert.match(r.erros[0], /fonte indisponível/);
});

test('Onda16: corrigir proposta inválida usa os erros reais na tentativa seguinte', async () => {
 let n = 0;
 const r = await pedirFluxo({ pedido: 'Proponha', gerar: async (_p, _c, tentativa) => {
  if (++n === 1) return JSON.stringify({ definicao: { ...def(), passos: [] } });
  assert.ok(tentativa.errosAnteriores.some((e) => /passos/.test(e)));
  return JSON.stringify({ definicao: def() });
 } });
 assert.equal(r.ok, true); assert.equal(r.tentativas, 2);
});
