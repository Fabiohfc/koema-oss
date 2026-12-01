// r21 (30/11): a D863 (preferência sem motor local segue pela assinatura) só valia em /area/destino e no harness; as guardas da assinatura e dos colegas
// em koema-ui.mjs chamavam pedeArea sem localApto (padrão true) e recusavam "Qual é minha preferência?" na variante leve. Toda chamada deve passar localApto.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { pedePedidoPrivado } from '../servidor/harness/area.mjs';
const src = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../servidor/koema-ui.mjs'), 'utf8');
test('toda chamada de pedeArea em koema-ui.mjs informa localApto', () => {
  const chamadas = [...src.matchAll(/\bpedeArea\(([^\n]*)/g)].map((m) => m[1]);
  assert.ok(chamadas.length >= 4);
  for (const c of chamadas) assert.match(c, /localApto/, `sem localApto: pedeArea(${c.slice(0, 80)}`);
});
test('preferência sem motor apto não é pedido privado; com motor apto é', () => {
  assert.equal(pedePedidoPrivado('Qual é minha preferência?', { localApto: false }), false);
  assert.equal(pedePedidoPrivado('Qual é minha preferência?', { localApto: true }), true);
  assert.equal(pedePedidoPrivado('Leia o arquivo relatorio.xlsx na minha pasta de trabalho', { localApto: false }), true);
});
