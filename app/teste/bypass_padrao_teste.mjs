// 17/12 · `controle.bypassPadrao`: a conversa do dono nasce "Sem cartão" e o bypass padrão só cai quando o dono desliga na tela.
// Casa de mentira em pasta temporária, motor simulado; nada toca na casa de quem roda. Rodar: node --test teste/bypass_padrao_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';

const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bp-teste-')));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));

function mundo(controle) {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-')), raiz = path.join(casa, 'Koema-area');
  for (const d of ['Koema-area', 'work/projeto']) fs.mkdirSync(path.join(casa, d), { recursive: true });
  const motor = async function* () { yield { tipo: 'texto', delta: '(fim)' }; };
  const dir = path.join(casa, 'estado-harness');
  return () => criarHarness({ dir, raiz, home: casa, motor, sincronizadas: { pastas: [], falhas: [] }, controle });
}

test('com bypassPadrao: conversa do dono nasce Sem cartão; interna segue em leitura', () => {
  const h = mundo({ bypassPadrao: true })();
  assert.ok(h.estado().controle.disponivel, 'a casa de teste precisa de pasta permitida');
  const dono = h.novaSessao({ modo: 'escrita_aprovada' });
  assert.equal(dono.modo, 'controle_total');
  assert.equal(dono.bypass, true);
  assert.equal(h.novaSessao().modo, 'leitura');
});

test('bypass padrão sobrevive a troca de conversa, app fechado e reinício; o dono desliga', () => {
  const cria = mundo({ bypassPadrao: true });
  let h = cria();
  const { sessao } = h.novaSessao({ modo: 'escrita_aprovada' });
  assert.equal(h.encerrarControle(sessao, 'a conversa foi fechada').encerrado, false);
  assert.equal(h.encerrarControle(sessao, 'o app foi fechado').encerrado, false);
  h = cria(); // serviço reiniciou: BOOT novo
  assert.equal(h.encerrarControle(sessao, 'a conversa foi fechada').modo, 'controle_total');
  const fim = h.encerrarControle(sessao, 'desligado na tela');
  assert.equal(fim.encerrado, true);
  assert.equal(fim.modo, 'escrita_aprovada');
});

test('sem bypassPadrao: comportamento antigo (nasce em escrita_aprovada)', () => {
  const h = mundo({})();
  assert.equal(h.novaSessao({ modo: 'escrita_aprovada' }).modo, 'escrita_aprovada');
});
