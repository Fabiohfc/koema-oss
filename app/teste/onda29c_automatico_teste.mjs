// Onda 29c (defeito 2) · regra única "quem responde quando não há modelo local": servidor/modelos/automatico.mjs.
// Rodar: node --test teste/onda29c_automatico_teste.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decidirAutomatico } from '../servidor/modelos/automatico.mjs';

const FONTE = { id: 'f1', nome: 'OpenRouter', local: false, ligada: true };
const ASSIN = { id: 'claude-code', nome: 'Claude Code', nuvem: true, estado: 'conectado', bloqueada: false };

test('fonte ligada vence assinatura conectada (ordem: fonte primeiro)', () => {
  const d = decidirAutomatico({ fontes: [FONTE], assinaturas: [ASSIN] });
  assert.deepEqual(d, { tipo: 'fonte', fonte: FONTE });
});

test('sem fonte ligada: cai na primeira assinatura conectada e não bloqueada, na ordem do catálogo', () => {
  const bloqueada = { ...ASSIN, id: 'codex', bloqueada: true }, desconectada = { ...ASSIN, id: 'gemini', estado: 'precisa_entrar' };
  const d = decidirAutomatico({ fontes: [], assinaturas: [bloqueada, desconectada, ASSIN] });
  assert.deepEqual(d, { tipo: 'assinatura', assinatura: ASSIN });
});

test('fonte cadastrada mas DESLIGADA não conta', () => {
  const d = decidirAutomatico({ fontes: [{ ...FONTE, ligada: false }], assinaturas: [ASSIN] });
  assert.equal(d.tipo, 'assinatura');
});

test('nada disponível: erro que diz o que falta, nenhum item escolhido', () => {
  const d = decidirAutomatico({ fontes: [], assinaturas: [] });
  assert.equal(d.tipo, 'erro'); assert.match(d.motivo, /sem modelo/i);
});

test('assinatura bloqueada (conversa confidencial) nunca é escolhida, mesmo sendo a única conectada', () => {
  const d = decidirAutomatico({ fontes: [], assinaturas: [{ ...ASSIN, bloqueada: true }] });
  assert.equal(d.tipo, 'erro');
});
