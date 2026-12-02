import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarnessContinuo } from '../servidor/harness/contexto/contexto.mjs';

// Missão Shadow of War (02/12): um turno só, com muitas leituras de terminal, estourou a janela do modelo local e parou com
// "excedem o orçamento mesmo sem histórico antigo". O preventivo agora resume o começo do turno atual antes de desistir.
test('turno longo que estoura o teto sozinho é resumido e termina, sem erro de contexto', async t => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-longo-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const raiz = path.join(casa, 'area'); fs.mkdirSync(raiz);
  const leitura = { tela: { descricao: 'lê a tela', parametros: {}, obrigatorios: [], roda: async () => `leitura ${++lidas} ` + 'x'.repeat(3000) } };
  let n = 0, lidas = 0;
  const motor = async function* () { n++; if (n <= 12) yield { tipo: 'chamada', nome: 'tela', args: '{}' }; else yield { tipo: 'texto', delta: 'pronto' }; };
  const h = criarHarnessContinuo({ dir: path.join(casa, 'estado'), raiz, home: casa, motor, leitura, sincronizadas: { pastas: [], falhas: [] },
    limitePedidoPorSessao: () => 40000, limites: { passos: 20 } });
  const s = h.novaSessao().sessao;
  h.enviar(s, 'leia a tela várias vezes'); await h.espera(s);
  const fim = h.desde(s).eventos.findLast(e => e.type === 'turn.end');
  assert.equal(fim.payload.reason, 'completed', JSON.stringify(fim.payload).slice(0, 300));
  assert.ok(h.desde(s).eventos.some(e => e.type === 'context.compacted'), 'o começo do turno foi resumido');
});
