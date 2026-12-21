// D622 · o resumo do dia vai para serviço de fora por padrão e o primeiro acesso deixa desligar (ao vivo no harness).
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarPrimeira } from '../servidor/primeira/primeira.mjs';
import { criarHarnessContinuo } from '../servidor/harness/contexto/contexto.mjs';

test('D622 · primeiro acesso mostra o item e o botão liga/desliga de verdade', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd622-')); let v = true;
  const p = criarPrimeira({ arquivo: path.join(dir, 'primeira.json'), dados: dir, resumoDoDia: { ligado: () => v, definir: (x) => { v = x; } } });
  const item = () => p.padroes().itens.find((i) => i.id === 'resumo_dia');
  assert.equal(item().valor, 'ligado'); assert.equal(item().alterna, true);
  assert.equal(p.resumoDia({ ligado: false }).itens.find((i) => i.id === 'resumo_dia').valor, 'desligado');
  assert.equal(v, false);
  assert.throws(() => p.resumoDia({ ligado: 'sim' }));
  assert.equal(criarPrimeira({ arquivo: path.join(dir, 'p2.json'), dados: dir }).padroes().itens.some((i) => i.id === 'resumo_dia'), false);
});

test('D622 · harness: padrão ligado, muda ao vivo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd622h-'));
  const h = criarHarnessContinuo({ dir, motor: async function* () {} });
  assert.equal(h.resumoDoDiaParaFora(), true);
  assert.equal(h.resumoDoDiaParaFora(false), false);
  assert.equal(h.resumoDoDiaParaFora(), false);
});

test('período "hoje" mostra um dia só, no fuso do computador', async () => {
  const { intervaloDeData } = await import('../servidor/harness/contexto/contexto.mjs');
  const i = intervaloDeData('o que fizemos hoje', new Date(2026, 10, 18, 23, 30));
  const d = (ms) => { const x = new Date(ms); return x.getDate(); };
  assert.equal(d(i.de), 18); assert.equal(d(i.ate - 1), 18);
});
