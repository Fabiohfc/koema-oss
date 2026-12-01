// 18/11 · guarda de idioma do motor local. MOTOR SIMULADO (roteiro), casa em pasta temporária.
// Prova: (1) o detector pega a resposta real de 15:45 (começa em português, vira inglês) e não pega resposta em português;
// (2) desligada (padrão), a resposta em inglês fica; (3) ligada, a resposta em inglês é descartada, o passo é refeito UMA vez com o reforço
// de idioma e só a segunda resposta fica no registro; (4) refeita uma vez, não refaz de novo (sem laço).
// NÃO prova que um modelo de verdade obedece ao reforço: isso pede o modelo local real (só com o Fábio fora do teste).
// Rodar: node --test teste/guarda_idioma_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness, idiomaTrocado, REFORCO_IDIOMA, LIMITES_TURNO } from '../servidor/harness/harness.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'guarda-idioma-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const diz = (t) => ({ tipo: 'texto', delta: t });
const INGLES = 'Hoje o fio foi o app Koema Canvas, com everything else running underneath it. We shipped a series of small republishes to the installed app so the Sala shows the four frentes you coordinate, and we killed the duplication where a frente\'s conversation showed up as a second card.';
const PORTUGUES = 'Hoje o fio foi o app Koema: a Sala passou a mostrar as quatro frentes com o estado de cada uma, e a conversa da frente não vira mais um cartão a mais.';

function mundo(guardaIdioma) {
  const casa = fs.mkdtempSync(path.join(TMP, 'casa-')), passos = [], pedidos = [];
  for (const d of ['.koema', '.claude', 'Koema-area']) fs.mkdirSync(path.join(casa, d), { recursive: true });
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, sincronizadas: { pastas: [], falhas: [] },
    limites: guardaIdioma === undefined ? {} : { guardaIdioma },
    motor: async function* ({ mensagens }) { pedidos.push(mensagens.map((m) => ({ ...m }))); yield* (passos.shift() ?? [diz('(fim do roteiro)')]); } });
  const turno = async (texto, ...p) => { passos.push(...p); const s = h.novaSessao().sessao; h.enviar(s, texto); await h.espera(s); return h.desde(s).eventos; };
  return { pedidos, turno };
}
const finais = (ev) => ev.filter((e) => e.type === 'message.end').map((e) => e.payload.text);

test('detector: resposta real de 15:45 (vira inglês) = trocado; português = não; pedido em inglês = não', () => {
  assert.equal(idiomaTrocado('o que fizemos hoje?', INGLES), true);
  assert.equal(idiomaTrocado('o que fizemos hoje?', PORTUGUES), false);
  assert.equal(idiomaTrocado('what did we do today?', INGLES), false, 'pedido em inglês: a guarda não se mete');
  assert.equal(idiomaTrocado('o que fizemos hoje?', 'Shipped. Done.'), false, 'resposta curta demais para julgar');
});

test('padrão: guarda DESLIGADA, a resposta em inglês fica e o motor é chamado uma vez', async () => {
  assert.equal(LIMITES_TURNO.guardaIdioma, false);
  const m = mundo(), ev = await m.turno('o que fizemos hoje?', [diz(INGLES)], [diz(PORTUGUES)]);
  assert.deepEqual(finais(ev), [INGLES]);
  assert.equal(m.pedidos.length, 1);
  assert.equal(ev.filter((e) => e.type === 'step.language').length, 0);
});

test('ligada: descarta a resposta em inglês, refaz uma vez com o reforço, só a resposta em português fica', async () => {
  const m = mundo(true), ev = await m.turno('o que fizemos hoje?', [diz(INGLES)], [diz(PORTUGUES)]);
  assert.deepEqual(finais(ev), [PORTUGUES], 'a resposta em inglês não entra no registro da conversa');
  assert.equal(m.pedidos.length, 2);
  assert.equal(m.pedidos[0].at(-1).content.includes(REFORCO_IDIOMA), false, '1º passo sem reforço');
  assert.equal(m.pedidos[1].at(-1).role, 'user'); assert.equal(m.pedidos[1].at(-1).content, REFORCO_IDIOMA);
  assert.equal(m.pedidos[1].some((x) => x.role === 'assistant' && String(x.content).includes('everything else')), false, 'a resposta descartada não volta ao modelo');
  const marca = ev.filter((e) => e.type === 'step.language'); assert.equal(marca.length, 1); assert.match(marca[0].payload.descartada, /everything else/);
});

test('ligada: refaz no máximo uma vez (2ª resposta em inglês fica, sem laço)', async () => {
  const m = mundo(true), ev = await m.turno('o que fizemos hoje?', [diz(INGLES)], [diz(INGLES)], [diz(PORTUGUES)]);
  assert.deepEqual(finais(ev), [INGLES]);
  assert.equal(m.pedidos.length, 2);
});

test('ligada: resposta em português passa direto (1 chamada ao motor)', async () => {
  const m = mundo(true), ev = await m.turno('quem é você?', [diz(PORTUGUES)]);
  assert.deepEqual(finais(ev), [PORTUGUES]); assert.equal(m.pedidos.length, 1);
});
