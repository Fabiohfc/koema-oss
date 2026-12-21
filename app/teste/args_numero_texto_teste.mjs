import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { recusa } from '../servidor/onda2/comum.mjs';

// Modelo local manda inteiro como texto e precisa saber por que a ferramenta recusou (missão Shadow of War, 02/12: 5 chamadas iguais).
test('argumentos inteiros embrulhados em string JSON dupla também decodificam', async t => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'args-dupla-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const raiz = path.join(casa, 'area'); fs.mkdirSync(raiz);
  const recebidos = [];
  const leitura = { espera: { descricao: 'teste', parametros: { ms: { type: 'integer' } }, obrigatorios: [],
    roda: async (a) => { recebidos.push(a.ms); return { ok: true }; } } };
  // Onda 1 real (corrida C1 da onda 1 real): o modelo serializou os argumentos uma vez DEMAIS — arguments veio como string com JSON dentro.
  const roteiro = [[{ tipo: 'chamada', nome: 'espera', args: JSON.stringify(JSON.stringify({ ms: '7' })) }], [{ tipo: 'texto', delta: 'fim' }]];
  let n = 0;
  const motor = async function* () { for (const p of roteiro[n++] ?? [{ tipo: 'texto', delta: 'fim' }]) yield p; };
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz, home: casa, motor, leitura, sincronizadas: { pastas: [], falhas: [] } });
  const s = h.novaSessao().sessao;
  h.enviar(s, 'teste'); await h.espera(s);
  const fim = h.desde(s).eventos.find(e => e.type === 'tool.end');
  assert.deepEqual(recebidos, [7]);
  assert.equal(fim?.payload.ok, true);
});

test('inteiro como texto vira número; recusa da ferramenta chega com o motivo', async t => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'args-num-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const raiz = path.join(casa, 'area'); fs.mkdirSync(raiz);
  const recebidos = [];
  const leitura = { espera: { descricao: 'teste', parametros: { ms: { type: 'integer' } }, obrigatorios: [],
    roda: async (a) => { recebidos.push(a.ms); if (!Number.isInteger(a.ms)) recusa(400, 'ms deve ser inteiro'); if (a.ms > 10) recusa(400, 'ms acima de 10'); return { ok: true }; } } };
  const roteiro = [[{ tipo: 'chamada', nome: 'espera', args: JSON.stringify({ ms: '5' }) }], [{ tipo: 'chamada', nome: 'espera', args: JSON.stringify({ ms: 99 }) }], [{ tipo: 'texto', delta: 'fim' }]];
  let n = 0;
  const motor = async function* () { for (const p of roteiro[n++] ?? [{ tipo: 'texto', delta: 'fim' }]) yield p; };
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz, home: casa, motor, leitura, sincronizadas: { pastas: [], falhas: [] } });
  const s = h.novaSessao().sessao;
  h.enviar(s, 'teste'); await h.espera(s);
  const fins = h.desde(s).eventos.filter(e => e.type === 'tool.end');
  assert.deepEqual(recebidos, [5, 99]);
  assert.equal(fins[0].payload.ok, true);
  assert.equal(fins[1].payload.ok, false);
  assert.match(fins[1].payload.resumo, /ms acima de 10/);
});
