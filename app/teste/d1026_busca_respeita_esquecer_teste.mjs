// D1026 · a busca da Memória lia só o hub: proposta que a conversa mandou à quarentena nunca aparecia, e "esquecer" não mudava a busca.
// Agora a proposta não esquecida aparece; depois de esquecer a sessão, some; restaurar a traz de volta. Rodar: node --test teste/d1026_busca_respeita_esquecer_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMemoriaOrigem, propostasNaBusca } from '../servidor/memoria_origem.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'd1026-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const ev = (seq, texto) => ({ type: 'side.effect', seq, ts: 1764979200000 + seq, turn: 1, payload: { tipo: 'proposta', texto } });
const harness = { sessoes: () => [{ sessao: 'sess-aaaa', titulo: 'prova esquecer' }, { sessao: 'sess-bbbb', titulo: 'outra' }],
  logDe: (s) => ({ eventos: () => (s === 'sess-aaaa' ? [ev(1, 'Cor favorita do teste: girassol azul')] : [ev(2, 'Outra coisa sem relação')]) }) };

test('proposta aparece na busca, some depois de esquecer a sessão e volta ao restaurar', () => {
  const m = criarMemoriaOrigem({ harness, dir: TMP, exigeConfirmacao: () => {} });
  const busca = () => propostasNaBusca(m.lista().notas, ['girassol', 'azul']);
  assert.equal(busca().length, 1);
  assert.match(busca()[0].trecho, /prova esquecer/);
  const r = m.esquecer({ sessao: 'sess-aaaa' });
  assert.deepEqual(busca(), []);
  m.restaurar({ id: r.lixeira });
  assert.equal(busca().length, 1);
});

test('sem termo, ou termo que não casa no título: nada', () => {
  const notas = criarMemoriaOrigem({ harness, dir: path.join(TMP, 'b') }).lista().notas;
  assert.deepEqual(propostasNaBusca(notas, []), []);
  assert.deepEqual(propostasNaBusca(notas, ['laranja', 'roxa']), []);
});
