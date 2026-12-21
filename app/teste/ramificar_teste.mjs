// Onda uso diário · item 4: ramificar a conversa (servidor/harness/rotas.mjs, ramificar). Harness de mentira, só memória.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { confirmaPelaTela } from './_confirmacao.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ramificar } from '../servidor/harness/rotas.mjs';
function harness({ contaminada = false } = {}) {
  const logs = {}, turnos = [1, 2, 3].map((t) => ({ turno: t, estado: 'completed' })).concat([{ turno: 4, estado: 'rodando' }]);
  const mensagens = [1, 2, 3, 4].flatMap((t) => [{ turno: t, papel: 'user', texto: `pergunta ${t}` }, ...(t < 4 ? [{ turno: t, papel: 'assistant', texto: t === 2 ? '' : `resposta ${t}` }] : [])]);
  const eventosOriginais = [];
  const original = JSON.stringify({ turnos, mensagens });
  let n = 0;
  return { logs, original, intacta: () => JSON.stringify({ turnos, mensagens }) === original,
    desde: (id) => (id === 's_orig' ? { projecoes: { turnos, mensagens, contaminada, fontes_externas: contaminada ? ['ler_pagina'] : [] } } : (() => { const e = new Error('não existe'); e.status = 404; throw e; })()),
    novaSessao: () => { const id = `s_novo${++n}`; logs[id] = []; return { sessao: id }; },
    logDe: (id) => ({ acrescenta: (type, payload, meta = {}) => logs[id].push({ type, payload, ...meta }), eventos: () => id === 's_orig' ? eventosOriginais : logs[id] }) };
}
test('copia pergunta e resposta até o turno, renumera, nasce lida, e a original fica intacta', () => {
  const H = harness(), r = ramificar(H, { sessao: 's_orig', turno: 2 }), ev = H.logs[r.sessao];
  assert.equal(r.turnos, 2); assert.equal(r.contaminada, false);
  assert.deepEqual(ev.filter((e) => e.type === 'message.user').map((e) => [e.turno, e.payload.text]), [[1, 'pergunta 1'], [2, 'pergunta 2']]);
  assert.deepEqual(ev.filter((e) => e.type === 'message.end').map((e) => e.payload.text), ['resposta 1', '(resposta sem texto: na original este turno só usou ferramentas)']);
  assert.ok(!ev.some((e) => e.type === 'session.tainted'));
  assert.deepEqual(ev.at(-2).payload, { de: 's_orig', turno: 2, turnos: 2 }); assert.equal(ev.at(-1).type, 'attention.read');
  assert.ok(H.intacta());
});
test('original que leu conteúdo de fora: o ramo nasce marcado igual', () => {
  const H = harness({ contaminada: true }), r = ramificar(H, { sessao: 's_orig', turno: 1 });
  assert.equal(r.contaminada, true); assert.match(H.logs[r.sessao][0].payload.fonte, /ler_pagina/); assert.equal(H.logs[r.sessao][0].type, 'session.tainted');
});
test('lista de turnos escolhida pela tela (versões); recusas: turno em curso, inexistente, lista fora de ordem ou além do ponto', () => {
  const H = harness(), r = ramificar(H, { sessao: 's_orig', turno: 3, turnos: [1, 3] });
  assert.deepEqual(H.logs[r.sessao].filter((e) => e.type === 'message.user').map((e) => e.payload.text), ['pergunta 1', 'pergunta 3']);
  for (const [c, st] of [[{ turno: 4 }, 404], [{ turno: 9 }, 404], [{ turno: 3, turnos: [3, 1] }, 400], [{ turno: 2, turnos: [1, 3] }, 400], [{ turno: 3, turnos: [] }, 400], [{ turno: 3, turnos: [1, 4, 3] }, 400]])
    assert.throws(() => ramificar(H, { sessao: 's_orig', ...c }), (e) => e.status === st, JSON.stringify(c));
  assert.throws(() => ramificar(H, { turno: 1 }), (e) => e.status === 400);
  assert.equal(Object.keys(H.logs).length, 1, 'recusa não cria sessão');
});
// Conselho 3 (6): a marca durável de confidencial vai para o ramo antes de qualquer texto, e a fonte de fora recusa o ramo.
test('conselho 3 (6): ramo de conversa marcada confidencial (sem palavra detectável) herda a marca antes do texto; fonte de fora recusa o ramo', async () => {
  const { criarFontes } = await import('../servidor/fontes/fontes.mjs');
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'ramo-marca-')), marcas = { s_orig: ['confidencial'] }, ordem = [];
  const H = harness(), novaSessao = H.novaSessao, logDe = H.logDe;
  H.novaSessao = () => { const r = novaSessao(); ordem.push('nova'); return r; };
  H.logDe = (id) => { const l = logDe(id); return { ...l, acrescenta: (...a) => { ordem.push(a[0]); return l.acrescenta(...a); } }; };
  const herdaMarca = (de, para) => { ordem.push('marca'); if (marcas[de]) marcas[para] = [...marcas[de]]; };
  const r = ramificar(H, { sessao: 's_orig', turno: 1 }, { herdaMarca });
  assert.deepEqual(ordem.slice(0, 2), ['nova', 'marca'], 'a marca vem antes de qualquer evento copiado');
  assert.deepEqual(marcas[r.sessao], ['confidencial']);
  const cofre = { guardar: async () => ({ ok: true }), ler: async () => ({ ok: true, segredo: 'x' }), apagar: async () => ({ ok: true }), tem: async () => true };
  const fontes = criarFontes({ arquivo: path.join(dir, 'fontes.json'), cofre, buscar: async () => new Response(JSON.stringify({ data: [{ id: 'm1' }] }), { status: 200, headers: { 'content-type': 'application/json' } }), marcaDe: (c) => marcas[c] || [], filas: () => [] });
  const { fonte } = await confirmaPelaTela(fontes.adicionar, { nome: 'Provedor de fora', tipo: 'api', protocolo: 'openai', base: 'https://fora.exemplo.invalid/v1', chave: 'chave-de-teste-000' });
  await fontes.buscarModelos({ id: fonte.id }); await fontes.ligar({ id: fonte.id, ligada: true });
  assert.throws(() => fontes.paraUso({ fonte: fonte.id, conversa: r.sessao }), (e) => e.status === 403, 'o ramo é recusado pela fonte de fora');
  // sem a herança (código de antes), o mesmo ramo passaria
  const semMarca = ramificar(H, { sessao: 's_orig', turno: 1 });
  assert.ok(fontes.paraUso({ fonte: fonte.id, conversa: semMarca.sessao }), 'controle: ramo sem marca passa, logo quem barra é a marca herdada');
});
