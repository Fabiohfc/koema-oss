// D1018 · programa MCP junto de dado privado: a quarentena recusa, e a recusa chega à tela com o motivo (422), não como "falha interna" (500).
// Rodar: node --test teste/d1018_quarentena_recusa_legivel_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarClienteMcp } from '../servidor/mcp/cliente.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

test('recusa da quarentena vira 422 com o motivo e não deixa conexão viva', async (t) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'd1018-')));
  const g = { k: { pedido: { tipo: 'local', comando: 'python3', args: ['/x/.koema/koema.py', 'mcp'], variaveis: [] } } };
  const C = criarClienteMcp({ guardadas: () => g, arquivo: path.join(d, 'marcas.json'), chamadas: path.join(d, 'c.jsonl'), ambiente: { PATH: process.env.PATH, HOME: d },
    protegerPrograma: () => { throw new Error('O programa fica junto de dados privados. Instale-o numa pasta própria de pacote e tente novamente.'); } });
  t.after(() => C.encerrar());
  await assert.rejects(confirmaPelaTela((c) => C.ligar(c), { nome: 'k' }), (e) => e.status === 422 && /dados privados/.test(e.message ?? e.erro));
  assert.equal(C.estado().conexoes.length, 0);
});
