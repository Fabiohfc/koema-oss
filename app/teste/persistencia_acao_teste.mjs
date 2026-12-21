import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness, SISTEMA, REGRA_PERSISTENCIA } from '../servidor/harness/harness.mjs';

test('uma ação anunciada recebe um único incentivo e pode chamar ferramenta', async (t) => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'persistencia-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const raiz = path.join(casa, 'area'); fs.mkdirSync(raiz);
  const pedidos = []; let passo = 0, leituras = 0;
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz, home: casa, sincronizadas: { pastas: [], falhas: [] },
    leitura: { quadro: { descricao: 'quadro', parametros: {}, roda: () => { leituras++; return {}; }, resumo: () => 'lido' } },
    motor: async function* ({ mensagens }) {
      pedidos.push(mensagens);
      if (++passo === 1) yield { tipo: 'texto', delta: 'Vou ler o quadro.' };
      else if (passo === 2) yield { tipo: 'chamada', nome: 'quadro', args: '{}' };
      else yield { tipo: 'texto', delta: 'Vou acompanhar.' };
    } });
  const s = h.novaSessao().sessao; h.enviar(s, 'Leia o quadro'); await h.espera(s);
  assert.equal(leituras, 1); assert.equal(passo, 3);
  assert.ok(pedidos[1].some((m) => m.content?.includes('execute agora o passo')));
  assert.equal(h.logDe(s).eventos().filter((e) => e.type === 'step.continue').length, 1);
  assert.ok(Object.values(SISTEMA).every((sistema) => sistema.includes(REGRA_PERSISTENCIA)));
});
