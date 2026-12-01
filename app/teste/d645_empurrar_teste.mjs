// D645 (aprovada 18/11) · "Empurrar" frente parada: frase FIXA + Enter na sessão da frente, com cartão. Mundo sintético: tmux de mentira.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarTerminal, FRASE_EMPURRAR } from '../servidor/onda2/terminal.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

function mundo() {
  const enviados = [];
  const frentes = { socket: '/tmp/nao-usado.sock', tmux: async (args) => { if (args[0] === 'list-sessions') return 'app\t1795004660\t1\t/casa\nmodelos\t1795002698\t0\t/casa\n'; enviados.push(args); return ''; } };
  const T = criarTerminal({ token: 't', hosts: [], raizes: ['/tmp'], estrangeiras: async () => ['de-fora'], tmux: async (args) => (args[0] === 'list-sessions' ? 'de-fora\t1\t0\t\t\n' : ''), frentes });
  return { T, enviados };
}

test('D645: sem confirmação, recusa (428) e nada chega à sessão', async () => {
  const { T, enviados } = mundo();
  await assert.rejects(() => T.empurrar({ sessao: 'modelos' }), (e) => e.status === 428);
  assert.equal(enviados.length, 0);
});

test('D645: confirmado, manda a frase FIXA (literal) e depois Enter, só na sessão da frente', async () => {
  const { T, enviados } = mundo();
  const r = await confirmaPelaTela(T.empurrar, { sessao: 'modelos' });
  assert.deepEqual(enviados, [['send-keys', '-t', '=modelos:', '-l', FRASE_EMPURRAR], ['send-keys', '-t', '=modelos:', 'Enter']]);
  assert.match(r.feito, /Empurrar a frente modelos/);
});

test('D645: a tela não escolhe o texto (campo extra é ignorado)', async () => {
  const { T, enviados } = mundo();
  await confirmaPelaTela(T.empurrar, { sessao: 'app', texto: 'rm -rf ~' });
  assert.ok(!JSON.stringify(enviados).includes('rm -rf'));
});

test('D645: sessão que não é frente (de fora) é recusada; inexistente dá 404', async () => {
  const { T } = mundo();
  await assert.rejects(() => T.empurrar({ sessao: 'de-fora', confirmado: true }), (e) => e.status === 403);
  await assert.rejects(() => T.empurrar({ sessao: 'nao-existe', confirmado: true }), (e) => e.status === 404);
});

test('D645: sem servidor de frentes, recusa (503)', async () => {
  const T = criarTerminal({ token: 't', hosts: [], raizes: ['/tmp'], estrangeiras: async () => [], tmux: async () => '' });
  await assert.rejects(() => T.empurrar({ sessao: 'app', confirmado: true }), (e) => e.status === 503);
});
