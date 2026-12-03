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

test('shell parado: comando digitado sem Enter vira aviso e a leitura não espera à toa', async () => {
  const tela = ['saida', 'fabiohfc@pc:~$ ls -la ~/coop-anything'];
  const ler = leiturasDeTerminal({ ler: async () => ({ nome: 'kapp-a', comando: 'bash', tela, visto: tela.join('\n') }) }).terminal_ler.roda;
  const inicio = Date.now(), r = await ler({ terminal: 'kapp-a', esperar_ms: 5000 });
  assert.ok(Date.now() - inicio < 1000);
  assert.equal(r.situacao, 'comando_digitado_sem_rodar');
  assert.match(r.aviso, /Enter/);
  tela[1] = 'fabiohfc@pc:~$ ';
  const pronto = await ler({ terminal: 'kapp-a', esperar_ms: 5000 });
  assert.equal(pronto.situacao, 'pronto_no_prompt');
  assert.equal(pronto.aviso, undefined);
  assert.match(pronto.anotar, /tarefas\.achado/, 'comando terminado lembra de anotar (missão 02/12: mesmo ls 4 vezes)');
  assert.equal(r.anotar, undefined, 'comando ainda digitado não pede anotação');
});
