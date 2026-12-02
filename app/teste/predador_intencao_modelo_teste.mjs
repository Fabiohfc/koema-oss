// Onda 18f (P1-5) · intenção e alvo pelo MODELO com saída estruturada, rodando contra o motor SIMULADO (teste/motor_simulado_r6.mjs);
// fora do formato, motor parado ou valor fora das listas = { fonte: 'regras' } (a tela usa as regras de reserva).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url'; // .pathname no Windows vira /D:/...
import { criarIntencaoModelo, confere } from '../servidor/predador/intencao_modelo.mjs';

const porta = await new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const motor = spawn(process.execPath, [fileURLToPath(new URL('./motor_simulado_r6.mjs', import.meta.url))], { env: { ...process.env, SIM_PORTA: String(porta) }, stdio: 'ignore' });
const LLM = `http://127.0.0.1:${porta}`;
for (let i = 0; i < 50; i++) { if (await fetch(`${LLM}/running`).then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 100)); }
test.after(() => motor.kill());

test('com o motor simulado: frase → intenção, alvo, tipo e não fazer vindos do modelo, conferidos', async () => {
  const c = criarIntencaoModelo({ llm: LLM });
  const a = await c({ texto: 'faz igual o Granola faz as notas de reunião, mas sem mandar nada pra nuvem' });
  assert.equal(a.fonte, 'modelo'); assert.equal(a.intencao, 'criar'); assert.equal(a.alvo, 'notas de reunião, inspirado em Granola'); assert.equal(a.nao_fazer, 'sem_nuvem');
  const b = await c({ texto: 'Obsidian ou Logseq, qual serve melhor?' });
  assert.deepEqual([b.fonte, b.intencao, b.alvo], ['modelo', 'comparar', 'Obsidian e Logseq']);
  assert.match(a.modelo, /simulado/);
});

test('reserva: fora do formato, motor parado ou frase vazia → fonte "regras"', async () => {
  assert.equal((await criarIntencaoModelo({ llm: LLM })({ texto: 'estuda o Notion [sem formato]' })).fonte, 'regras');
  assert.equal((await criarIntencaoModelo({ llm: 'http://127.0.0.1:9' })({ texto: 'estuda o Notion' })).fonte, 'regras');
  assert.equal((await criarIntencaoModelo({ llm: LLM })({ texto: '  ' })).fonte, 'regras');
  assert.equal((await criarIntencaoModelo({ llm: null })({ texto: 'x' })).fonte, 'regras');
});

test('confere: só valores das listas fechadas; alvo de uma linha e curto', () => {
  assert.deepEqual(confere('{"intencao":"estudar","alvo":"Linear","tipo":null,"nao_fazer":null}'), { intencao: 'estudar', alvo: 'Linear', tipo: null, nao_fazer: null });
  assert.equal(confere('{"intencao":"apagar","alvo":"x","tipo":null,"nao_fazer":null}'), null);
  assert.equal(confere('{"intencao":"estudar","alvo":"x","tipo":"virus","nao_fazer":null}'), null);
  assert.equal(confere('{"intencao":"estudar","alvo":"a\\nb","tipo":null,"nao_fazer":null}'), null);
  assert.equal(confere('não é json'), null);
  assert.ok(confere('```json\n{"intencao":"criar","alvo":"bot","tipo":null,"nao_fazer":"sem_deploy"}\n```'));
});
