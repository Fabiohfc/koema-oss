// Rodada 7 · Parar guarda o texto parcial (antes só o "enviar já" guardava). MOTOR SIMULADO, pasta temporária (fica em disco; não é apagada).
// Rodar: node --test teste/harness_rodada7_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';

const BASE = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'harness-rodada7-teste-'));
const diz = (t) => ({ tipo: 'texto', delta: t });
function mundo(passo) {
  let solta; const comecou = new Promise((r) => { solta = r; });
  const h = criarHarness({ dir: path.join(BASE, String(Math.random()).slice(2)), raiz: path.join(BASE, 'nao-existe'), motor: ({ sinal }) => passo({ sinal, solta }) });
  return { h, comecou, s: h.novaSessao().sessao };
}
const eventos = (h, s, tipo) => h.desde(s, 0).eventos.filter((e) => e.type === tipo);

test('Parar no meio da geração: o texto já mostrado fica no transcrito, marcado como cortado por parar; o turno fica interrompido', async () => {
  const m = mundo(async function* ({ sinal, solta }) { yield diz('Começo da resposta '); solta(); await new Promise((r) => sinal.addEventListener('abort', r)); yield diz('NUNCA'); });
  m.h.enviar(m.s, 'escreva'); await m.comecou;
  assert.equal(m.h.parar(m.s).parado, true); await m.h.espera(m.s);
  const p = m.h.desde(m.s, 0).projecoes;
  assert.deepEqual(p.turnos.map((t) => t.estado), ['interrupted']);
  assert.deepEqual(p.mensagens.map((x) => x.texto), ['escreva', 'Começo da resposta ']);
  assert.equal(eventos(m.h, m.s, 'message.end')[0].payload.cortada, 'parar');
});

test('Parar com motor que LANÇA ao ser abortado (como o fetch de verdade): o texto parcial fica do mesmo jeito', async () => {
  const m = mundo(async function* ({ sinal, solta }) { yield diz('Metade '); solta(); await new Promise((r) => sinal.addEventListener('abort', r)); throw Object.assign(new Error('aborted'), { name: 'AbortError' }); });
  m.h.enviar(m.s, 'escreva'); await m.comecou;
  m.h.parar(m.s); await m.h.espera(m.s);
  const p = m.h.desde(m.s, 0).projecoes;
  assert.deepEqual([p.turnos[0].estado, p.turnos[0].erro], ['interrupted', null]);
  assert.deepEqual(p.mensagens.map((x) => x.texto), ['escreva', 'Metade ']);
});

test('Parar antes de qualquer texto: nenhuma mensagem vazia é gravada', async () => {
  const m = mundo(async function* ({ sinal, solta }) { solta(); await new Promise((r) => sinal.addEventListener('abort', r)); yield diz('NUNCA'); });
  m.h.enviar(m.s, 'escreva'); await m.comecou;
  m.h.parar(m.s); await m.h.espera(m.s);
  assert.equal(eventos(m.h, m.s, 'message.end').length, 0);
});
