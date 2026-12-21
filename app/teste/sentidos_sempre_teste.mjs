// Fábio 19/12: sentido que o dono ligou volta ligado ao abrir o app; desligar tira; sem arquivo (ensaio) nada persiste.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarSentidos } from '../servidor/onda3/sentidos.mjs';
import { clica } from './_confirmacao.mjs';

const obs = { microfone: async () => ({ em_uso: false, por: [] }), camera: async () => ({ em_uso: false, por: [] }), tela: async () => ({ em_uso: false, por: [] }) };
const liga = async (S, sentido) => { let e; try { await S.ligar({ sentido }); } catch (x) { e = x; } assert.equal(e?.status, 428); return S.ligar({ sentido, confirmacao: clica(e.extra) }); };

test('ligado pelo dono volta ligado ao abrir; desligar tira; arquivo com lixo não liga nada', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentidos-')), arquivo = path.join(dir, 's.json'), subidos = [];
  const efeitos = { ligar: async (u) => (subidos.push(u), true), desligar: async () => true };
  const S1 = criarSentidos({ observar: obs, efeitos, arquivo });
  await liga(S1, 'microfone'); await liga(S1, 'camera');
  const S2 = criarSentidos({ observar: obs, efeitos, arquivo });
  assert.deepEqual(await S2.religar(), ['microfone', 'camera']); assert.ok(S2.permitido('microfone')); assert.ok(!S2.permitido('tela'));
  assert.equal(subidos.filter((u) => u === 'koema-camera-ia.service').length, 2);
  await S2.desligar({ sentido: 'camera' });
  assert.deepEqual(await criarSentidos({ observar: obs, efeitos, arquivo }).religar(), ['microfone']);
  fs.writeFileSync(arquivo, JSON.stringify(['__proto__', 'disco', 7]));
  assert.deepEqual(await criarSentidos({ observar: obs, efeitos, arquivo }).religar(), []);
  assert.deepEqual(await criarSentidos({ observar: obs, efeitos }).religar(), []);
  fs.rmSync(dir, { recursive: true, force: true });
});
