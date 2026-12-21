// Onda 29c (defeito 6) · `sessoes()` tem de contar turno de assinatura (evento `ui.assinatura`, sem `turn.start`/`message.user` do
// harness) como conversa com conteúdo. `turnos` continua só os turnos do harness; `trocas` soma os dois. Título: o que veio primeiro.
// Rodar: node --test teste/onda29c_sessoes_trocas_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';

const BASE = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'onda29c-sessoes-teste-'));
const diz = (t) => ({ tipo: 'texto', delta: t });
function mundo() {
  return criarHarness({ dir: path.join(BASE, String(Math.random()).slice(2)), raiz: path.join(BASE, 'nao-existe'),
    motor: async function* () { yield diz('resposta do harness'); } });
}
const assinatura = (h, id, pergunta, texto) => h.logDe(id).acrescenta('ui.assinatura', { nome: 'Conta de teste', nuvem: true, apos: 0, pergunta, texto, estado: 'fim' }, { origem: 'tela' });

test('sessão só de harness: turnos e trocas iguais, título da primeira pergunta', async () => {
  const h = mundo(), id = h.novaSessao().sessao;
  h.enviar(id, 'qual é o plano de hoje?'); await h.espera(id);
  const s = h.sessoes().find((x) => x.sessao === id);
  assert.equal(s.turnos, 1); assert.equal(s.trocas, 1); assert.equal(s.titulo, 'qual é o plano de hoje?');
});

test('sessão só de assinatura (sem nenhum turno do harness): turnos 0, trocas 1, título da pergunta à assinatura', () => {
  const h = mundo(), id = h.novaSessao().sessao;
  assinatura(h, id, 'como anda a safrinha?', 'A safrinha fechou acima do plano.');
  const s = h.sessoes().find((x) => x.sessao === id);
  assert.equal(s.turnos, 0, 'turnos continua só o que é do harness'); assert.equal(s.trocas, 1); assert.equal(s.titulo, 'como anda a safrinha?');
});

test('sessão mista: um turno do harness e duas trocas de assinatura depois; trocas soma os três, título vem do primeiro evento (harness)', async () => {
  const h = mundo(), id = h.novaSessao().sessao;
  h.enviar(id, 'primeira pergunta, do harness'); await h.espera(id);
  assinatura(h, id, 'segunda pergunta, à assinatura', 'resposta 2');
  assinatura(h, id, 'terceira pergunta, à assinatura', 'resposta 3');
  const s = h.sessoes().find((x) => x.sessao === id);
  assert.equal(s.turnos, 1); assert.equal(s.trocas, 3); assert.equal(s.titulo, 'primeira pergunta, do harness');
});

test('sessão mista: primeira troca foi de assinatura (motor local só entrou depois) — título vem da assinatura, por ter vindo primeiro', async () => {
  const h = mundo(), id = h.novaSessao().sessao;
  assinatura(h, id, 'pergunta à assinatura, primeiro', 'resposta 1');
  h.enviar(id, 'pergunta ao harness, depois'); await h.espera(id);
  const s = h.sessoes().find((x) => x.sessao === id);
  assert.equal(s.turnos, 1); assert.equal(s.trocas, 2); assert.equal(s.titulo, 'pergunta à assinatura, primeiro');
});

test('sessão vazia (nasceu, nada ainda): turnos 0, trocas 0, título vazio — continua fora de qualquer lista que filtre por trocas > 0', () => {
  const h = mundo(), id = h.novaSessao().sessao;
  const s = h.sessoes().find((x) => x.sessao === id);
  assert.equal(s.turnos, 0); assert.equal(s.trocas, 0); assert.equal(s.titulo, '');
});
