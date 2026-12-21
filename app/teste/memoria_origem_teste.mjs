// Onda ação e extensões · item 6: de onde veio cada proposta de memória (sessão, data) e "esquecer o que veio da sessão X" (prévia, lixeira, restaurar).
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { clica } from './_confirmacao.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMemoriaOrigem, registrarMemoriaOrigem } from '../servidor/memoria_origem.mjs';

function mundo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memoria-origem-')), t = { v: 1_800_000_000_000 };
  const logs = { s_aaaa1111: [{ seq: 3, type: 'side.effect', turn: 1, ts: 100, payload: { tipo: 'proposta', texto: 'Régua de ARR <b>x</b>' } }, { seq: 5, type: 'side.effect', turn: 2, ts: 200, payload: { tipo: 'proposta', texto: 'Fonte do quadro' } }, { seq: 6, type: 'side.effect', turn: 2, ts: 210, payload: { tipo: 'pendencia', texto: 'não é memória' } }],
    s_bbbb2222: [{ seq: 2, type: 'side.effect', turn: 1, ts: 300, payload: { tipo: 'proposta', texto: 'Nota da outra conversa' } }] };
  const harness = { sessoes: () => [{ sessao: 's_aaaa1111', titulo: 'Conversa A' }, { sessao: 's_bbbb2222', titulo: 'Conversa B' }], logDe: (s) => ({ eventos: () => logs[s] }) };
  return { dir, t, M: criarMemoriaOrigem({ harness, dir, agora: () => t.v++ }) };
}
const pega = (fn) => { try { fn(); } catch (e) { return e; } return assert.fail('devia ter recusado'); };

test('lista: cada proposta com a sessão, o turno e a hora; só o que é proposta de memória', () => {
  const m = mundo(), l = m.M.lista();
  assert.deepEqual(l.notas.map((n) => [n.titulo, n.sessao, n.sessao_titulo, n.turno, n.em, n.esquecida]), [['Nota da outra conversa', 's_bbbb2222', 'Conversa B', 1, 300, null], ['Fonte do quadro', 's_aaaa1111', 'Conversa A', 2, 200, null], ['Régua de ARR <b>x</b>', 's_aaaa1111', 'Conversa A', 1, 100, null]]);
  assert.match(l.limite, /não apaga nada na memória do dono/); assert.deepEqual(l.lixeira, []);
});
test('esquecer: prévia do que sai, texto exato, vai para a lixeira DO APP, só a sessão pedida; restaurar devolve; nada fora da pasta é tocado', () => {
  const m = mundo(), p = m.M.previa({ sessao: 's_aaaa1111' });
  assert.deepEqual(p.saem.map((n) => n.titulo), ['Fonte do quadro', 'Régua de ARR <b>x</b>']); assert.equal(fs.existsSync(m.M.pasta), false, 'a prévia não grava nada');
  const e = pega(() => m.M.esquecer({ sessao: 's_aaaa1111' })); assert.equal(e.status, 428);
  assert.match(e.extra.resumo, /^Esquecer 2 proposta\(s\) de memória que vieram da conversa s_aaaa1111:\n- Fonte do quadro\n- Régua de ARR <b>x<\/b>\nElas vão para a lixeira do app e podem ser restauradas\. O app não apaga nada na memória do dono/);
  const r = m.M.esquecer({ sessao: 's_aaaa1111', confirmacao: clica(e.extra) });
  assert.equal(r.esquecidas, 2); assert.deepEqual(fs.readdirSync(m.M.pasta), [`${r.lixeira}.json`]); assert.ok(m.M.pasta.startsWith(m.dir));
  let l = m.M.lista(); assert.deepEqual(l.notas.map((n) => [n.sessao, Boolean(n.esquecida)]), [['s_bbbb2222', false], ['s_aaaa1111', true], ['s_aaaa1111', true]], 'a outra conversa não é tocada');
  assert.equal(m.M.previa({ sessao: 's_aaaa1111' }).saem.length, 0); assert.equal(pega(() => m.M.esquecer({ sessao: 's_aaaa1111' })).status, 409, 'não esquece duas vezes');
  assert.equal(m.M.restaurar({ id: r.lixeira }).restauradas, 2); l = m.M.lista();
  assert.ok(l.notas.every((n) => !n.esquecida)); assert.ok(l.lixeira[0].restaurada > 0); assert.equal(pega(() => m.M.restaurar({ id: r.lixeira })).status, 409);
  for (const [c, st] of [[{ sessao: '../x' }, 400], [{ sessao: 's_nao_existe' }, 409], [{}, 400]]) assert.equal(pega(() => m.M.esquecer(c)).status, st, JSON.stringify(c));
  for (const id of ['../../x', 'e000000000000', undefined]) assert.equal(pega(() => m.M.restaurar({ id })).status, 404, String(id));
});
test('rotas: lista e prévia são leitura; esquecer e restaurar são escrita', () => {
  const rotas = { leitura: [], escrita: [] };
  registrarMemoriaOrigem({ leitura: (r) => rotas.leitura.push(r), escrita: (r) => rotas.escrita.push(r) }, mundo().M);
  assert.deepEqual(rotas, { leitura: ['/api/k/o3/memoria-origem/lista', '/api/k/o3/memoria-origem/previa'], escrita: ['/api/k/o3/memoria-origem/esquecer', '/api/k/o3/memoria-origem/restaurar'] });
});
