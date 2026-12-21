// D1015: Ctrl K acha texto também nas conversas de antes do harness (pasta da v2 e histórico do brain).
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buscar } from '../servidor/onda1/sessoes.mjs';

const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'd1015-')), pasta = path.join(raiz, 'sessoes'), legado = path.join(raiz, 'api_sessions.json');
fs.mkdirSync(pasta);
fs.writeFileSync(path.join(pasta, 'v2a.json'), JSON.stringify({ id: 'v2a', titulo: 'orçamento', mensagens: [{ role: 'user', content: 'qual o Orcamento de viagens?' }, { role: 'assistant', content: 'R$ 10' }] }));
fs.writeFileSync(legado, JSON.stringify({ velha1: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'a planilha de orçamento está pronta' }] }));

test('acha nas duas origens, sem acento e sem caixa, com papel e trecho', () => {
  const r = buscar({ pasta, legado }, 'ORÇAMENTO').resultados;
  assert.deepEqual(r.map((x) => [x.origem, x.id, x.papel]).sort(), [['brain-antigo', 'velha1', 'koema'], ['disco', 'v2a', 'voce']]);
  assert.ok(r.every((x) => /or[cç]amento/i.test(x.trecho)));
});

test('termo curto é recusado; sem achado devolve lista vazia; legado ausente não quebra', () => {
  assert.throws(() => buscar({ pasta, legado }, 'a'), /de 2 a 100/);
  assert.deepEqual(buscar({ pasta, legado }, 'inexistente-xyz').resultados, []);
  assert.equal(buscar({ pasta, legado: path.join(raiz, 'nao.json') }, 'orcamento').resultados.length, 1);
});

test('a rota existe com token e a paleta junta as duas buscas', () => {
  assert.match(fs.readFileSync(new URL('../servidor/onda1/rotas.mjs', import.meta.url), 'utf8'), /'\/api\/k\/sessoes\/busca'.*\{ token: true \}/);
  const p = fs.readFileSync(new URL('../src/components/layout/CommandPalette.tsx', import.meta.url), 'utf8');
  assert.match(p, /sessoes\/busca\?q=/);
  assert.match(p, /abreConversa\(a\.id, a\.origem === 'brain-antigo'\)/);
});
