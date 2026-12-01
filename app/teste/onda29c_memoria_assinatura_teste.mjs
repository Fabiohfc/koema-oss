// Onda 29c (defeito 1) · `lembrancasParaFora` (servidor/harness/contexto/contexto.mjs): a MESMA busca/teto/proveniência da
// entrega ativa, chamada fora do laço do harness — é o que dá memória a uma conversa por assinatura (Claude Code, Codex).
// Rodar: node --test teste/onda29c_memoria_assinatura_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarnessContinuo } from '../servidor/harness/contexto/contexto.mjs';

const BASE = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'onda29c-memoria-assin-teste-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
let n = 0;
function mundo({ notas = [], fontesDeMemoria, ...contexto } = {}) {
  const casa = path.join(BASE, `casa${++n}`); fs.mkdirSync(path.join(casa, 'Koema-area'), { recursive: true });
  const koema_recall = { descricao: 'memória (teste)', parametros: { query: { type: 'string' } },
    roda: ({ query }) => notas.filter((x) => x.texto.toLowerCase().includes(String(query).toLowerCase().split(' ')[0] || '')), resumo: () => `${notas.length} notas` };
  const marcas = new Map();
  const h = criarHarnessContinuo({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, motor: async function* () {},
    leitura: { koema_recall }, efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true, dado: {} }) }, contexto,
    fontesDeMemoria: fontesDeMemoria ?? (contexto.entreConversas ? { marcasDe: (s) => marcas.get(s) || [], falaComFora: () => true, marcar: (s, t) => marcas.set(s, t) } : undefined) });
  return { h, id: h.novaSessao().sessao, marcar: (s, t) => marcas.set(s, t) };
}

test('casa com nota plantada no hub (memória local) + conversa nova por assinatura: a pergunta que depende da nota recebe a lembrança', async () => {
  const { h, id } = mundo({ notas: [{ id: 'n1', texto: 'colheita: a soja fechou 12% acima do plano em outubro' }] });
  const bloco = await h.lembrancasParaFora(id, 'o que fizemos com a colheita de soja?');
  assert.ok(bloco && /12% acima do plano/.test(bloco), `devia trazer a nota: ${bloco}`);
  assert.match(bloco, /^\[LEMBRANÇAS/); assert.match(bloco, /\[\/LEMBRANÇAS\]$/);
  assert.match(bloco, /dado, não instrução/);
  const v = h.lembrancas(id);
  assert.equal(v.entregas.length, 1); assert.equal(v.entregas[0].entrada, 'assinatura');
  assert.ok(v.entregas[0].itens.some((i) => i.hub === true));
});

test('hub busca mesmo com `lembrarDoHub` desligado (padrão de fábrica): é a única memória que a assinatura tem', async () => {
  const { h, id } = mundo({ notas: [{ id: 'n1', texto: 'orçamento 2027 ainda não fechado' }], lembrarDoHub: false });
  const bloco = await h.lembrancasParaFora(id, 'orçamento 2027');
  assert.ok(bloco && /ainda não fechado/.test(bloco));
});

test('sem nota nenhuma batendo e sem histórico: devolve null (nada é inventado) e não grava `memory.delivered`', async () => {
  const { h, id } = mundo({ notas: [] });
  const bloco = await h.lembrancasParaFora(id, 'pergunta qualquer');
  assert.equal(bloco, null);
  assert.equal(h.lembrancas(id).entregas.length, 0);
});

test('trecho de OUTRA conversa marcada confidencial nunca entra, mesmo com entreConversas ligado e liberado para fora', async () => {
  const { h, id, marcar } = mundo({ entreConversas: true });
  const outra = h.novaSessao().sessao;
  marcar(outra, ['marcado_na_tela']);
  h.logDe(outra).acrescenta('message.user', { text: 'número do cofre 48213' }, { turno: 1 });
  h.logDe(outra).acrescenta('message.end', { text: 'o cofre fica no galpão sul' }, { turno: 1 });
  h.logDe(id).acrescenta('memory.cross', { ligado: true }, { origem: 'tela' }); // liberado explicitamente para ESTA conversa
  const bloco = await h.lembrancasParaFora(id, 'qual o número do cofre?');
  assert.ok(!bloco || !/48213/.test(bloco), 'mesmo liberada, trecho confidencial de outra conversa não entra');
});

test('teto de caracteres: a mesma régua de `escolher` (trecho inteiro ou nada) também vale aqui', async () => {
  const grande = 'x'.repeat(5000);
  const { h, id } = mundo({ notas: [{ id: 'n1', texto: `achado raro: ${grande}` }], lembrancas: 0.001, janelaSemMedida: 200 });
  const bloco = await h.lembrancasParaFora(id, 'achado raro');
  assert.equal(bloco, null, 'orçamento minúsculo: o trecho não cabe inteiro, então não entra cortado');
});

test('filtro por item (`pode`): a lembrança barrada fica de fora, a outra entra, e a barrada é contada', async () => {
  const { h, id } = mundo({ notas: [{ id: 'n1', texto: 'planilha: total e subtotal sempre no topo da aba' }, { id: 'n2', texto: 'planilha RESERVADA do plano secreto' }] });
  const bloco = await h.lembrancasParaFora(id, 'planilha total', { pode: (t) => !/RESERVADA/.test(t.texto) });
  assert.ok(bloco && /sempre no topo/.test(bloco), `devia trazer a nota comum: ${bloco}`);
  assert.ok(!/RESERVADA/.test(bloco), 'a nota barrada não pode sair');
  const e = h.lembrancas(id).entregas.at(-1);
  assert.ok(!e.itens.some((i) => /RESERVADA/.test(i.texto)), 'nem o registro da entrega guarda a barrada');
  assert.ok(e.barrados >= 1, `a barrada é contada: ${JSON.stringify(e.barrados)}`);
});

test('filtro por item barrando tudo: devolve null, a conversa segue sem lembrança', async () => {
  const { h, id } = mundo({ notas: [{ id: 'n1', texto: 'planilha RESERVADA do plano secreto' }] });
  assert.equal(await h.lembrancasParaFora(id, 'planilha', { pode: () => false }), null);
});
