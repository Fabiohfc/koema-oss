// D626 (aprovada 18/11) · o Terminal lista as frentes da Koema (outro servidor tmux, o do koema-sessao) e anexa nelas SÓ EM LEITURA,
// mesmo quando a tela pede escrita. Encerrar continua só para os terminais que o app abriu. Mundo sintético: tmux de mentira.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarTerminal } from '../servidor/onda2/terminal.mjs';

const vazio = async () => '';
const frentes = { socket: '/tmp/nao-usado.sock', tmux: async (args) => (args[0] === 'list-sessions' ? 'app\t1795004660\t1\t/casa\norcamento-bp\t1795002698\t1\t/casa\n' : '') };
const T = () => criarTerminal({ token: 't', hosts: [], raizes: ['/tmp'], estrangeiras: async () => [], tmux: vazio, frentes });

test('D626: frentes do outro servidor tmux entram na lista, marcadas, nunca como terminal do app', async () => {
  const s = await T().sessoes();
  assert.deepEqual(s.map((x) => x.nome), ['app', 'orcamento-bp']);
  assert.ok(s.every((x) => x.frente === true && x.do_app === false));
});

test('D626: anexar numa frente é sempre leitura, sem pedir confirmação nem devolver passe de escrita', async () => {
  const r = await T().anexar({ sessao: 'app', modo: 'escrita' });
  assert.ok(r.bilhete, 'devolve bilhete');
  assert.equal(r.passe, undefined, 'sem passe de escrita');
});

test('D626: encerrar uma frente é recusado (o app só encerra o que abriu)', async () => {
  await assert.rejects(() => T().encerrar({ sessao: 'app', confirmado: true }), (e) => e.status === 403 || /só encerra/.test(String(e.message || e)));
});

test('D626: sem `frentes`, nada muda (lista vazia com tmux vazio)', async () => {
  assert.deepEqual(await criarTerminal({ token: 't', hosts: [], raizes: ['/tmp'], estrangeiras: async () => [], tmux: vazio }).sessoes(), []);
});
