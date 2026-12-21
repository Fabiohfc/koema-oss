// D1020 · conversa ainda sem sessão: a chave de modo usa o modo_padrao do servidor (a rota do dono cria em escrita_aprovada), não "Só leitura".
// Rodar: node --test teste/d1020_modo_conversa_vazia_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('Conversa.tsx: modoAtual cai para estado.modo_padrao antes de "leitura" e é o único critério da chave', () => {
  const c = fs.readFileSync(new URL('../src/v2/Conversa.tsx', import.meta.url), 'utf8');
  assert.match(c, /const modoAtual = h\?\.modo \?\? estado\?\.modo_padrao \?\? 'leitura';/);
  assert.match(c, /const escreve = modoAtual === 'escrita_aprovada'/);
  assert.doesNotMatch(c, /h\?\.modo \?\? 'leitura'/);
  assert.match(fs.readFileSync(new URL('../servidor/harness/rotas.mjs', import.meta.url), 'utf8'), /sessao\/nova`, \(\) => \(\{[^\n]*novaSessao\(\{ modo: 'escrita_aprovada' \}\)/);
});
