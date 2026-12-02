// Triagem Codex (classe A): a guarda "última resposta vence" usada nas telas com chamadas assíncronas (W1, N6, …).
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { carregarTs } from './_carregar_ts.mjs';
const { criarUltimaResposta } = await carregarTs(fileURLToPath(new URL('../src/v2/ultimaResposta.ts', import.meta.url)));

test('ultimaResposta: só a chamada mais recente vale; as anteriores são ignoradas mesmo que respondam depois', async () => {
  const u = criarUltimaResposta(), aplicadas = [];
  const chama = async (nome, ms) => { const t = u.nova(); await new Promise((r) => setTimeout(r, ms)); if (u.vale(t)) aplicadas.push(nome); };
  await Promise.all([chama('A (lenta)', 40), chama('B (rápida)', 5)]); // abriu A, depois B; A responde por último
  assert.deepEqual(aplicadas, ['B (rápida)'], 'a resposta atrasada de A não pode trocar a nota na tela');
  await chama('C', 1); assert.deepEqual(aplicadas, ['B (rápida)', 'C']);
});

test('ultimaResposta: salvar A e abrir B no meio — o salvar de A não troca a tela (modelo da sequência do W1)', async () => {
  const u = criarUltimaResposta(); const tela = { aberta: 'A' }; let salvou;
  const salva = async () => { const t = u.nova(); await new Promise((r) => setTimeout(r, 20)); salvou = true; if (!u.vale(t)) return; tela.aberta = 'A (salva)'; };
  const abre = async (id) => { const t = u.nova(); await new Promise((r) => setTimeout(r, 2)); if (u.vale(t)) tela.aberta = id; };
  await Promise.all([salva(), abre('B')]);
  assert.equal(salvou, true, 'o salvar de A foi gravado no servidor'); assert.equal(tela.aberta, 'B', 'mas a tela continua em B');
});
