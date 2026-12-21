// D1024 · dois eventos no mesmo minuto: o 2º virava "repetida" (chave por minuto) e sumia calado — nem rodava nem chegava ao teto diário.
// Caso real: prova 05/12, arquivo_b e arquivo_c em tiques de 30 s no mesmo minuto. Rodar: node --test teste/d1024_evento_mesmo_minuto_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMotor } from '../servidor/fluxos/motor.mjs';
const BASE = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'd1024-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const T0 = new Date(2026, 11, 5, 21, 15, 6).getTime();

test('eventos em tiques de 30 s no mesmo minuto: cada um roda até o teto diário; o seguinte fica anotado como pulada e avisa o teto', async () => {
  const arquivos = [], t = { v: T0 };
  const m = criarMotor({ dir: fs.mkdtempSync(path.join(BASE, 'm-')), agora: () => t.v, leituras: {}, eventos: () => [...arquivos] });
  const s = m.acervo.salvarRascunho({ id: 'ev', nome: 'ev', ajustes: { max_por_dia: 2 }, gatilhos: [{ id: 'g', tipo: 'evento', evento: 'arquivo_novo', pasta: '/tmp/x', max_por_hora: 4 }],
    passos: [{ id: 'a', tipo: 'aviso_app', params: { titulo: 'novo', texto: 'chegou' } }] });
  m.acervo.ativar(s.id, s.versao, s.sha);
  const passa = async (ms) => { t.v += ms; return m.tique(); };
  await passa(0); // linha de base
  const rodou = [];
  for (const nome of ['a', 'b', 'c']) { arquivos.push(nome); rodou.push((await passa(30_000)).rodou); } // b e c caem no mesmo minuto
  const h = m.historico('ev', { limite: 20 }).map((e) => [e.resultado, e.motivo ?? null]);
  assert.equal(h.filter(([r]) => r === 'certo').length, 2, JSON.stringify(h));
  assert.equal(h.filter(([r, mo]) => r === 'pulada' && /teto diário do fluxo \(2 execuções\)/.test(mo)).length, 1, 'o 3º não some: bate no teto e fica dito');
  assert.ok(JSON.stringify(m.avisos({ limite: 10 })).includes('Teto diário: ev'));
});
