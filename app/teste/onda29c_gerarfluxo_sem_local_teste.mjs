// Onda 29c (defeito 2, ampliação) · `gerarFluxo` (servidor/fluxos/motor.mjs): sem modelo local pronto, cai na regra única
// (servidor/modelos/automatico.mjs) em vez de recusar na hora com "nenhum modelo pronto no motor local".
// Rodar: node --test teste/onda29c_gerarfluxo_sem_local_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMotor } from '../servidor/fluxos/motor.mjs';
import { decidirAutomatico } from '../servidor/modelos/automatico.mjs';

const BASE = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'onda29c-gerarfluxo-teste-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
let n = 0;
function mundo({ assinaturas = [], pedidosAssinatura = [] } = {}) {
  const dir = path.join(BASE, `casa${++n}`);
  const resolverSemLocal = async () => decidirAutomatico({ assinaturas });
  const pedirSemLocal = async (d, textoPedido) => { pedidosAssinatura.push({ assinatura: d.assinatura.id, textoPedido }); return '{"nome":"rascunho via assinatura","gatilhos":[],"passos":[]}'; };
  return criarMotor({ dir, leituras: {}, pedir: async () => ({ ok: true, texto: 'nunca deveria chamar o pedir local' }),
    modeloPronto: async () => false, conversaOcupada: async () => false, resolverSemLocal, pedirSemLocal });
}
const ASSIN = { id: 'claude-code', nome: 'Claude Code', estado: 'conectado', bloqueada: false };

test('sem modelo local + assinatura conectada: gerarFluxo monta um rascunho pela assinatura, não recusa', async () => {
  const pedidos = [], m = mundo({ assinaturas: [ASSIN], pedidosAssinatura: pedidos });
  const texto = await m.gerarFluxo('me avise todo dia 8h se a fila de conversas passar de 5', {}, 0);
  assert.match(texto, /rascunho via assinatura/);
  assert.equal(pedidos.length, 1); assert.equal(pedidos[0].assinatura, 'claude-code');
  assert.match(pedidos[0].textoPedido, /me avise todo dia 8h/);
});

test('sem modelo local e sem assinatura conectada: erro claro (o que falta), nada silencioso', async () => {
  const m = mundo({ assinaturas: [] });
  await assert.rejects(() => m.gerarFluxo('pedido qualquer', {}, 0), /sem modelo para responder/i);
});

test('sem `resolverSemLocal`/`pedirSemLocal` injetados (instância antiga): mantém a recusa de sempre', async () => {
  const dir = path.join(BASE, `casa${++n}`);
  const m = criarMotor({ dir, leituras: {}, pedir: async () => ({ ok: true, texto: 'x' }), modeloPronto: async () => false, conversaOcupada: async () => false });
  await assert.rejects(() => m.gerarFluxo('pedido qualquer', {}, 0), /nenhum modelo pronto no motor local/);
});

test('com modelo local pronto, usa o `pedir` local de sempre e nunca chama a regra sem-local', async () => {
  let chamouSemLocal = false;
  const dir = path.join(BASE, `casa${++n}`);
  const m = criarMotor({ dir, leituras: {}, pedir: async () => ({ ok: true, texto: 'resposta local' }), modeloPronto: async () => true, conversaOcupada: async () => false,
    resolverSemLocal: async () => { chamouSemLocal = true; return { tipo: 'erro' }; }, pedirSemLocal: async () => 'nunca' });
  const texto = await m.gerarFluxo('pedido qualquer', {}, 0);
  assert.equal(texto, 'resposta local'); assert.equal(chamouSemLocal, false);
});
