// Testes do transporte real de artefatos via criarGeradorArtefatos + criarGeradorNuvem.
// Exercita o caminho verdadeiro (gerador.mjs → gerador_nuvem.mjs → assinaturas) sem copiar lógica de produção.
// A assinatura é fake: conversar captura o schema {html:string} e saida devolve JSON válido.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { criarGeradorArtefatos } from '../servidor/artefatos/gerador.mjs';
import { criarGeradorNuvem } from '../servidor/design/gerador_nuvem.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'artefatos-transp-'));

/** Fake de assinaturas que simula claude-8: conversar aceita esquema e saida devolve fim com JSON. */
function assinaturasFake() {
  const pedidos = new Map();
  let seq = 0;
  return {
    async catalogo() {
      return {
        assinaturas: [
          { id: 'claude-8', nome: 'Claude 8 Fake', familia: 'claude', nuvem: true, estado: 'conectado', bloqueada: false },
        ],
      };
    },
    async conversar({ assinatura, mensagens, esquema, sistema }) {
      assert.equal(assinatura, 'claude-8');
      assert.ok(Array.isArray(mensagens) && mensagens.length > 0);
      assert.ok(esquema && esquema.properties && esquema.properties.html, 'schema deve exigir campo html');
      assert.equal(esquema.required[0], 'html');
      const id = `ped-${++seq}`;
      const htmlResposta = `<html><body>transporte-${id}</body></html>`;
      const jsonSaida = JSON.stringify({ html: htmlResposta });
      pedidos.set(id, { texto: jsonSaida, estado: 'fim', acabou: true, erro: null });
      return { pedido: id };
    },
    saida(pedidoId) {
      const p = pedidos.get(pedidoId);
      if (!p) return null;
      return { pedido: pedidoId, estado: p.estado, acabou: p.acabou, texto: p.texto, erro: p.erro, proximo: p.texto.length };
    },
    cancelar() {},
    trava() { return { confidencial: false, tipos: [] }; },
  };
}

test('criarGeradorArtefatos extrai html do JSON e devolve destino concreto', async () => {
  const assinaturas = assinaturasFake();
  const nuvem = criarGeradorNuvem({ assinaturaId: 'claude-8', assinaturas });
  const gerar = criarGeradorArtefatos(nuvem);
  const resultado = await gerar({ prompt: 'botão azul', destino: { tipo: 'assinatura', assinatura: 'claude-8' } });
  assert.ok(typeof resultado.html === 'string' && resultado.html.trim().length > 0);
  assert.ok(resultado.html.includes('transporte-ped-'));
  assert.ok(resultado.destino && typeof resultado.destino === 'object');
  assert.equal(resultado.destino.tipo, 'assinatura');
  assert.equal(resultado.destino.assinatura, 'claude-8');
});

test('revisão preserva destino concreto e extrai html atualizado', async () => {
  const assinaturas = assinaturasFake();
  const nuvem = criarGeradorNuvem({ assinaturaId: 'claude-8', assinaturas });
  const gerar = criarGeradorArtefatos(nuvem);
  const destino = { tipo: 'assinatura', assinatura: 'claude-8' };
  const r1 = await gerar({ prompt: 'original', destino });
  assert.ok(r1.html.includes('transporte-'));
  assert.deepEqual(r1.destino, destino);
  const r2 = await gerar({ prompt: 'melhore', htmlAnterior: r1.html, destino });
  assert.ok(r2.html.includes('transporte-'));
  assert.notEqual(r2.html, r1.html, 'revisão deve gerar HTML diferente');
  assert.deepEqual(r2.destino, destino);
});

test('schema {html:string} é enviado ao conversar e resposta vazia falha', async () => {
  let schemaRecebido = null;
  const assinaturas = assinaturasFake();
  const originalConversar = assinaturas.conversar.bind(assinaturas);
  assinaturas.conversar = async (corpo) => {
    schemaRecebido = corpo.esquema;
    const r = await originalConversar(corpo);
    assinaturas.saida = () => ({ pedido: r.pedido, estado: 'fim', acabou: true, texto: '', erro: null, proximo: 0 });
    return r;
  };
  const nuvem = criarGeradorNuvem({ assinaturaId: 'claude-8', assinaturas });
  const gerar = criarGeradorArtefatos(nuvem);
  await assert.rejects(() => gerar({ prompt: 'vazio', destino: { tipo: 'assinatura', assinatura: 'claude-8' } }), (e) => {
    assert.ok(e.message.includes('vazia') || e.message.includes('html'));
    return true;
  });
  assert.ok(schemaRecebido && schemaRecebido.properties && schemaRecebido.properties.html);
});

test('transporte real usa criarGeradorNuvem e criarGeradorArtefatos exportados', async () => {
  assert.equal(typeof criarGeradorNuvem, 'function');
  assert.equal(typeof criarGeradorArtefatos, 'function');
  const assinaturas = assinaturasFake();
  const nuvem = criarGeradorNuvem({ assinaturaId: 'claude-8', assinaturas });
  assert.equal(typeof nuvem.gerarTexto, 'function');
  const gerar = criarGeradorArtefatos(nuvem);
  assert.equal(typeof gerar, 'function');
  const r = await gerar({ prompt: 'teste integração', destino: { tipo: 'assinatura', assinatura: 'claude-8' } });
  assert.ok(r.html.includes('<html>'));
  assert.ok(r.destino.assinatura === 'claude-8');
});