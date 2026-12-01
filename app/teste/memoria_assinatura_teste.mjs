// D863 (proposta, maquina-b r19, 28/11): quem só tem assinatura grava memória (5–6a passou) mas "Qual é minha preferência?" vira pedido
// privado (recallPessoal, area.mjs) e é recusado por falta de motor local. Contrato proposto: consulta à própria memória só vai para a área
// privada se houver motor local apto; sem ele, segue pela assinatura já autorizada. Leitura de pasta/arquivo continua só local.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pedePedidoPrivado } from '../servidor/harness/area.mjs';

test('memória pessoal sem motor local apto: não vira pedido privado (segue pela assinatura)', () => {
  assert.equal(pedePedidoPrivado('Qual é minha preferência?', { localApto: false }), false);
  assert.equal(pedePedidoPrivado('Quais são minhas notas?', { localApto: false }), false);
});

test('memória pessoal com motor local apto: continua na área privada, como hoje', () => {
  assert.equal(pedePedidoPrivado('Qual é minha preferência?', { localApto: true }), true);
  assert.equal(pedePedidoPrivado('Qual é minha preferência?'), true, 'sem dizer nada, vale o comportamento de hoje');
});

test('leitura de pasta ou arquivo continua só local, com ou sem motor apto', () => {
  assert.equal(pedePedidoPrivado('Leia o orçamento da pasta Fechamento e me diga a diferença', { localApto: false }), true);
  assert.equal(pedePedidoPrivado('Me avise toda segunda do fechamento', { localApto: false }), true);
});
