// Item 10B C · conversa ↔ terminal conectados: a ação de terminal no turno vira link direto à sessão tmux.
// Este teste cobre a EXTRAÇÃO do nome da sessão (regex) usada em Conversa.tsx linha 146.
// A renderização do link é visual e coberta pelo teste de integração rodada10_terminal.py + print.
// Rodar: node --test teste/conversa_terminal_link_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

// Mesma regex de Conversa.tsx linha 146: extrai kapp-<alphanum-hifen> do texto da ação de terminal
const extraiSessao = (texto) => texto.match(/\bkapp-[a-z0-9-]+\b/)?.[0] ?? null;

test('extrai nome de sessão kapp-* do texto de terminal_abrir', () => {
  assert.equal(extraiSessao('aberto kapp-a1b2c3d4 em /home/fabio'), 'kapp-a1b2c3d4');
});

test('extrai nome de sessão kapp-* do texto de terminal_enviar', () => {
  assert.equal(extraiSessao('enviado ao terminal kapp-x9y8z7 (shell)'), 'kapp-x9y8z7');
});

test('retorna null quando texto não contém kapp-*', () => {
  assert.equal(extraiSessao('Pendência criada no quadro'), null);
  assert.equal(extraiSessao('Comando na caixa de areia'), null);
  assert.equal(extraiSessao(''), null);
});

test('extrai nome kapp-teste-<hex> com hífen (formato da ponte de ensaio)', () => {
  assert.equal(extraiSessao('aberto kapp-teste-22bb42e1 em /tmp/dados/work'), 'kapp-teste-22bb42e1');
  assert.equal(extraiSessao('enviado ao terminal kapp-print-test (shell)'), 'kapp-print-test');
});

test('ignora prefixos parecidos mas inválidos', () => {
  assert.equal(extraiSessao('sessão kap-abc123 não é do app'), null);
  assert.equal(extraiSessao('kapp- tem hífen mas sem sufixo'), null);
  assert.equal(extraiSessao('kapp-ABC maiúsculo não casa'), null); // regex é [a-z0-9-]
});

test('extrai primeiro kapp-* quando há múltiplos', () => {
  assert.equal(extraiSessao('de kapp-aaa para kapp-bbb'), 'kapp-aaa');
});