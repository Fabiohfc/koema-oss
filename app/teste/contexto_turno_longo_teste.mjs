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

// 1.1.27 (turno 16 da missão): com o orçamento apertado o preventivo resumia até a última saída, e o modelo relia a mesma tela em laço.
// A saída que a ferramenta acabou de devolver tem de chegar literal ao modelo no passo seguinte.
test('no aperto do orçamento a última saída de ferramenta continua literal para o modelo', async t => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-ultima-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const raiz = path.join(casa, 'area'); fs.mkdirSync(raiz);
  let n = 0, lidas = 0; const vistos = [];
  const leitura = { tela: { descricao: 'lê a tela', parametros: {}, obrigatorios: [], roda: async () => `leitura ${++lidas} ` + 'x'.repeat(3000) } };
  const motor = async function* ({ mensagens }) {
    n++;
    if (n > 1) vistos.push({ esperado: `leitura ${n - 1} `, literal: mensagens.filter(m => m.role === 'tool').map(m => String(m.content)).join('\n') });
    if (n <= 12) yield { tipo: 'chamada', nome: 'tela', args: '{}' }; else yield { tipo: 'texto', delta: 'pronto' };
  };
  const h = criarHarnessContinuo({ dir: path.join(casa, 'estado'), raiz, home: casa, motor, leitura, sincronizadas: { pastas: [], falhas: [] },
    // 25250 medido: só a cauda zero cabia sem a versão enxuta; sem a correção falha em "leitura 2".
    limitePedidoPorSessao: () => 25250, limites: { passos: 20 } });
  const s = h.novaSessao().sessao;
  h.enviar(s, 'leia a tela várias vezes'); await h.espera(s);
  assert.ok(h.desde(s).eventos.some(e => e.type === 'context.compacted'), 'houve compactação');
  assert.equal(vistos.length, 12);
  for (const v of vistos) assert.ok(v.literal.includes(v.esperado), `faltou "${v.esperado}" literal no passo seguinte`);
});
