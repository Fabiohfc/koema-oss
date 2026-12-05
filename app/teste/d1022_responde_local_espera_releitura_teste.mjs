// D1022 · "Responder com o modelo local" (conversa confidencial recusada na nuvem): a pergunta sumia sem chegar ao harness,
// porque o enviar caía no meio da releitura da escolha de assinatura e voltava false calado.
// Rodar: node --test teste/d1022_responde_local_espera_releitura_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('conversas.ts: respondeLocal espera a releitura da escolha antes de enviar e avisa se não seguiu', () => {
  const c = fs.readFileSync(new URL('../src/v2/conversas.ts', import.meta.url), 'utf8');
  const corpo = c.slice(c.indexOf('export async function respondeLocal'), c.indexOf('export const guiaItem'));
  assert.ok(corpo.indexOf('conferindoAssinatura()') > -1 && corpo.indexOf('conferindoAssinatura()') < corpo.indexOf('await enviar(t.pergunta)'), 'espera antes de enviar');
  assert.match(corpo, /if \(!\(await enviar\(t\.pergunta\)\)[^\n]*avisa\(/);
});
