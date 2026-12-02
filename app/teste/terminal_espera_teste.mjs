import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leiturasDeTerminal } from '../servidor/onda2/terminais_app.mjs';

test('espera por mudança da tela ou até o prazo, e valida o limite', async () => {
  let tela = 'inicial';
  const ler = leiturasDeTerminal({ ler: async () => ({ nome: 'kapp-a', tela: [tela], visto: tela }) }).terminal_ler.roda;
  setTimeout(() => { tela = 'resultado'; }, 40);
  assert.equal((await ler({ terminal: 'kapp-a', esperar_ms: 1000 })).tela, 'resultado');
  const inicio = Date.now();
  assert.equal((await ler({ terminal: 'kapp-a', esperar_ms: 60 })).tela, 'resultado');
  assert.ok(Date.now() - inicio >= 45);
  await assert.rejects(() => ler({ terminal: 'kapp-a', esperar_ms: 30001 }), /esperar_ms/);
});
