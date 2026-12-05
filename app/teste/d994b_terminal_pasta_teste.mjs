// D994b: terminal_abrir com `~` abre na casa do dono; pasta recusada diz quais pastas são liberadas (o modelo parava de chutar caminho).
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarTerminaisDoApp } from '../servidor/onda2/terminais_app.mjs';
import { recusa, Recusa } from '../servidor/onda2/comum.mjs';

const RAIZ = '/casa/dono';
const preparar = async ({ pasta }) => {
  if (!pasta.startsWith('/')) recusa(400, 'pasta inválida, alterada ou inexistente');
  if (!pasta.startsWith(RAIZ)) recusa(403, 'pasta fora das raízes liberadas para o terminal');
  return { pasta, resumo: `abrir em ${pasta}` };
};
const T = criarTerminaisDoApp({ tmux: async () => '', prepararAbrir: preparar, raizes: () => [RAIZ], casa: RAIZ });

test('~ e ~/sub viram a casa do dono', async () => {
  assert.equal((await T.prepararAbrir('~')).pasta, RAIZ);
  assert.equal((await T.prepararAbrir('~/work')).pasta, `${RAIZ}/work`);
  assert.equal((await T.prepararAbrir(`${RAIZ}/x`)).pasta, `${RAIZ}/x`, 'absoluto passa intacto');
});

test('recusa de pasta lista as pastas liberadas e mantém o status', async () => {
  for (const [p, st] of [['/tmp', 403], ['relativa', 400]]) {
    await assert.rejects(T.prepararAbrir(p), (e) => e instanceof Recusa && e.status === st && e.message.includes(`pastas liberadas: ${RAIZ}`));
  }
});

test('outra recusa (ex.: limite de terminais) passa sem a lista', async () => {
  const U = criarTerminaisDoApp({ tmux: async () => '', prepararAbrir: async () => recusa(409, 'encerre um terminal'), raizes: () => [RAIZ] });
  await assert.rejects(U.prepararAbrir('/casa/dono'), (e) => e.status === 409 && !e.message.includes('liberadas'));
});
