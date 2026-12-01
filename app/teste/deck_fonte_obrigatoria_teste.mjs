import test from 'node:test';
import assert from 'node:assert/strict';
import { registrar } from '../servidor/design/rotas.mjs';

function preparar() {
  const rotas = new Map(), chamadas = [];
  registrar({ leitura() {}, escrita: (rota, executar) => rotas.set(rota, executar) }, {
    gerar: async entrada => { chamadas.push(entrada); return { id: 'deck-gerado' }; },
  });
  return { gerar: rotas.get('/api/k/d/gerar'), chamadas };
}

for (const pedido of [
  'versao atualizada do ultimo MR do fpa',
  'Resuma este pedido a partir deste relatório',
  'Atualize nossa planilha em slides',
  'Faça slides do último MR',
]) test(`não inventa uma apresentação sem a fonte: ${pedido}`, async () => {
  const mundo = preparar();
  await assert.rejects(mundo.gerar({ pedido, brief: { tipo: 'deck' } }),
    erro => erro.status === 422 && erro.extra.precisa_fonte === true);
  assert.equal(mundo.chamadas.length, 0);
});

test('fonte explícita segue para o gerador e criação sem documento não é bloqueada', async () => {
  const mundo = preparar();
  await mundo.gerar({ pedido: 'Atualize o último MR', brief: { tipo: 'deck' }, fontes: 'Receita: 120; período: outubro; fonte fornecida pelo dono.' });
  assert.match(mundo.chamadas[0].fontes, /Receita: 120/);
  await mundo.gerar({ pedido: 'Crie uma apresentação sobre jardinagem', brief: { tipo: 'deck' } });
  assert.equal(mundo.chamadas.length, 2);
});
