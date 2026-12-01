// F5 (D513) · "criar por IA": teste do gerador de fluxo por pedido em linguagem natural.
// Motor simulado (mock): nenhum modelo real é carregado. Cobre: pedido válido, pedido ambíguo
// (devolve dúvidas + definição inválida) e grafo inválido rejeitado após esgotar tentativas.
// Rodar: node --test teste/fluxos_pedir_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { pedirFluxo, montarContexto, MAX_TENTATIVAS } from '../servidor/fluxos/pedir.mjs';

const DEFINICAO_VALIDA = {
  id: 'resumo-diario', nome: 'Resumo diário', descricao: 'Lê fonte e avisa',
  gatilhos: [{ id: 'g1', tipo: 'horario', hora: '08:00', dia_util: true }],
  passos: [
    { id: 'ler', tipo: 'ler_fonte', params: { fonte: 'decisoes' } },
    { id: 'aviso', tipo: 'aviso_app', params: { titulo: 'Resumo', texto: 'ok' } },
  ],
};

const DEFINICAO_INVALIDA = {
  id: 'fluxo-ruim', nome: 'Fluxo ruim',
  gatilhos: [{ tipo: 'horario', hora: '25:99' }], // hora inválida
  passos: [{ id: 'x', tipo: 'tipo_inexistente', params: {} }], // tipo fora do registro
};

test('pedido válido: devolve definição aprovada na primeira tentativa', async () => {
  const gerar = async () => JSON.stringify({ definicao: DEFINICAO_VALIDA, explicacao: [{ passo: 'ler', frase: 'lê decisões' }] });
  const r = await pedirFluxo({ pedido: 'me avise das decisões abertas todo dia às 8h', gerar });
  assert.equal(r.ok, true);
  assert.equal(r.tentativas, 1);
  assert.equal(r.definicao.id, 'resumo-diario');
  assert.equal(r.explicacao.length, 1);
});

test('pedido ambíguo: devolve dúvidas sem rascunho ativável quando definição é inválida', async () => {
  const gerar = async () => JSON.stringify({
    definicao: DEFINICAO_INVALIDA,
    duvidas: ['Qual horário você quer?', 'Deve rodar só em dia útil?'],
  });
  const r = await pedirFluxo({ pedido: 'me avise de vez em quando', gerar });
  assert.equal(r.ok, false);
  assert.ok(r.duvidas.length >= 2, 'deve devolver as perguntas ao dono');
  assert.ok(r.erros.length > 0, 'deve incluir os erros de validação');
  assert.equal(r.definicao, undefined, 'rascunho inválido não deve ser devolvido como ativável');
});

test('grafo inválido persistente: esgota tentativas e devolve erros + rascunho só leitura', async () => {
  let chamadas = 0;
  const gerar = async (_pedido, _ctx, { tentativa }) => {
    chamadas++;
    return JSON.stringify({ definicao: DEFINICAO_INVALIDA });
  };
  const r = await pedirFluxo({ pedido: 'faça algo complexo', gerar, maxTentativas: MAX_TENTATIVAS });
  assert.equal(r.ok, false);
  assert.equal(chamadas, MAX_TENTATIVAS + 1, `deve chamar o modelo ${MAX_TENTATIVAS + 1} vezes (1 inicial + ${MAX_TENTATIVAS} retries)`);
  assert.ok(r.erros.length > 0, 'deve devolver os erros da última tentativa');
  assert.ok(r.definicao != null, 'deve devolver o rascunho inválido para leitura (sem botão Ligar)');
  assert.equal(r.tentativas, MAX_TENTATIVAS + 1);
});

test('pedido vazio: recusa sem chamar o modelo', async () => {
  const gerar = async () => assert.fail('não deveria chamar o modelo com pedido vazio');
  const r = await pedirFluxo({ pedido: '', gerar });
  assert.equal(r.ok, false);
  assert.equal(r.tentativas, 0);
  assert.match(r.erros[0], /vazio/);
});

test('modelo falha: devolve erro da tentativa sem retry infinito', async () => {
  const gerar = async () => { throw new Error('timeout do motor local'); };
  const r = await pedirFluxo({ pedido: 'teste de falha', gerar });
  assert.equal(r.ok, false);
  assert.equal(r.tentativas, 1);
  assert.match(r.erros[0], /timeout do motor local/);
});

test('montarContexto: catálogo de tipos não expõe valores nem credenciais', () => {
  const ctx = montarContexto();
  assert.ok(ctx.tipos.ler_fonte, 'deve conter tipos do registro');
  assert.equal(ctx.tipos.ler_fonte.classe, 'leitura');
  assert.equal(ctx.tipos.ler_fonte.prazo, undefined, 'prazo é limite, não atributo do tipo no contexto');
  assert.ok(ctx.exemplo.id, 'deve conter exemplo válido');
  assert.ok(ctx.limites.max_passos > 0, 'deve conter limites');
});