// MU-01/02. Só o transporte do provedor é sintético. Adaptador SSE, turno, JSONL,
// reabertura e handlers registrados de h/sessao e h/uso são os do produto.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { criarConversaPorFonte } from '../servidor/fontes/conversa.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { registrar } from '../servidor/harness/rotas.mjs';

const gestao = os.tmpdir();
const tag = id => 'Resposta de teste ' + id;
function resposta(caso) {
  let frames;
  if (caso.protocolo === 'anthropic') {
    frames = [{ type: 'message_start', message: { usage: { input_tokens: 8 } } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: tag(caso.id) } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3, cost: 99 } },
      { type: 'message_stop' }];
  } else {
    frames = [{ choices: [{ delta: { content: caso.vazio ? '' : tag(caso.id) }, finish_reason: 'stop' }] },
      ...(caso.frames ?? [{ usage: caso.usage }])];
  }
  const sse = frames.map(f => 'data: ' + JSON.stringify(f)).join('\n\n').replace('"numero-infinito"', '1e999');
  return new Response(sse + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
}

function banca(t) {
  const casa = fs.mkdtempSync(path.join(gestao, '.mu01-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const medidas = new Map();
  let caso, sessao, h;
  const conversa = criarConversaPorFonte({
    arquivo: path.join(casa, 'escolhas.json'), cofre: {},
    fontes: { paraUso: ({ fonte }) => ({ id: fonte, nome: caso.nome ?? fonte, local: true, tipo: 'local',
      protocolo: caso.protocolo ?? 'openai', modelos: ['M', 'N'], base: 'http://fixture.invalid', ferramentas: false }) },
    buscar: async (_url, pedido) => {
      const corpo = JSON.parse(pedido.body);
      assert.ok(JSON.stringify(corpo.messages).includes(caso.id));
      return resposta(caso);
    },
    registra: (id, f) => h.logDe(id).acrescenta('ui.fonte', f, { turno: h.logDe(id).eventos().findLast(e => e.type === 'turn.start').turn }),
  });
  const abrir = () => criarHarness({
    dir: path.join(casa, 'estado'), home: casa, soLeitura: true, efeitos: { lerQuadro: () => ({}), kernel: () => assert.fail('kernel') },
    async *motor(args) {
      for await (const parte of conversa.motor({ ...args, sessao })) {
        if (parte.tipo === 'medida') medidas.set(caso.id, parte);
        yield parte;
      }
    },
  });
  h = abrir();
  const nova = () => h.novaSessao().sessao;
  const arquivo = id => path.join(casa, 'estado/sessoes', id + '.jsonl');
  return {
    nova, medidas, arquivo,
    async turno(id, c) {
      caso = c; sessao = id;
      conversa.escolher({ sessao, fonte: c.fonte ?? 'Fonte A', modelo: c.modelo ?? 'M' });
      const { turno } = h.enviar(sessao, 'Pedido de teste ' + c.id);
      await h.espera(sessao);
      return turno;
    },
    reabrir() {
      h = abrir();
      const get = new Map();
      registrar({ leitura: (p, f) => get.set(p, f), escrita: () => {} }, h);
      const ler = (rota, id) => get.get('/api/k/h/' + rota)(new URLSearchParams(id ? { id } : {}));
      return { sessao: id => ler('sessao', id), uso: id => ler('uso', id) };
    },
  };
}

const contados = { prompt_tokens: 8, completion_tokens: 3 };
for (const c of [
  { id: 'positivo', usage: { ...contados, cost: 0.125 }, esperado: 0.125, contado: true },
  { id: 'zero-com-tokens', usage: { ...contados, cost: 0 }, esperado: 0, contado: true },
  { id: 'zero-so-texto', usage: { cost: 0 }, esperado: 0 },
  { id: 'positivo-so-texto', usage: { cost: 0.125 }, esperado: 0.125 },
  { id: 'declaracoes-em-frames-separados', frames: [{ usage: contados }, { usage: { cost: 0 } }], esperado: 0, contado: true },
  { id: 'omitido', usage: contados, esperado: null, contado: true },
  { id: 'nulo', usage: { ...contados, cost: null }, esperado: null, contado: true },
  { id: 'outro-campo', frames: [{ usage: { ...contados, price: 12, costUSD: 7 }, cost: 9, quota: 0 }], esperado: null, contado: true },
  { id: 'anthropic-sem-contrato-de-custo', protocolo: 'anthropic', esperado: null, contado: true },
  ...[-1, false, true, '', '0.125', 'numero-infinito'].map((cost, i) => ({
    id: ['negativo', 'falso', 'verdadeiro', 'string-vazia', 'string-numerica', 'infinito'][i],
    usage: { ...contados, cost }, esperado: null, contado: true,
  })),
]) {
  test('MU-01 SSE → step.end → projeção reaberta → h/uso · ' + c.id, async t => {
    const b = banca(t), id = b.nova(), turno = await b.turno(id, c);
    const raw = fs.readFileSync(b.arquivo(id), 'utf8').trim().split('\n').map(JSON.parse);
    const deste = raw.filter(e => e.session_id === id && e.turn === turno);
    assert.equal(deste.find(e => e.type === 'message.end')?.payload.text, tag(c.id));
    const medida = b.medidas.get(c.id), passo = deste.find(e => e.type === 'step.end').payload;
    const rotas = b.reabrir(), sessao = rotas.sessao(id), [l] = rotas.uso(id).fontes;
    assert.equal(sessao.projecoes.turnos.find(x => x.turno === turno).estado, 'completed');
    assert.deepEqual({
      sse: medida?.custo ?? null, evento: passo.custo ?? null, projecao: sessao.projecoes.custo ?? null,
      uso: l.custo, sem_custo: l.sem_custo, saida: l.tokens, entrada: l.entrada, sem_tokens: l.sem_tokens,
    }, {
      sse: c.esperado, evento: c.esperado, projecao: c.esperado,
      uso: c.esperado, sem_custo: Number(c.esperado === null),
      saida: c.contado ? 3 : null, entrada: c.contado ? 8 : null, sem_tokens: c.contado ? 0 : 1,
    });
    if (!c.contado) {
      for (const k of ['tokens', 'entrada', 'contexto']) {
        assert.equal(medida?.[k] ?? null, null, 'SSE ' + k);
        assert.equal(passo[k] ?? null, null, 'evento ' + k);
      }
    }
  });
}

for (const [rotulo, custos, subtotal, faltam] of [
  ['zero e ausente', [0, null], 0, 1], ['zero, positivo e ausente', [0, 0.125, null], 0.125, 1],
  ['só zeros', [0, 0], 0, 0], ['só ausentes', [null, null], null, 2],
]) {
  test('MU-02 após reabrir · ' + rotulo, async t => {
    const b = banca(t), id = b.nova();
    for (const [i, n] of custos.entries()) {
      await b.turno(id, { id: 'mistura-' + i, usage: n === null ? {} : { cost: n } });
    }
    const rotas = b.reabrir();
    for (const r of [rotas.uso(id), rotas.uso()]) {
      assert.equal(r.fontes.length, 1);
      const [l] = r.fontes;
      assert.deepEqual([l.custo, l.sem_custo, l.respostas, l.tokens, l.sem_tokens], [subtotal, faltam, custos.length, null, custos.length]);
    }
    assert.equal(rotas.sessao(id).projecoes.custo ?? null, subtotal);
  });
}

test('MU-02 subtotais por identidade da fonte e modelo, inclusive nome reutilizado entre sessões', async t => {
  const b = banca(t), id = b.nova(), outro = b.nova();
  const casos = [[id, 'f1', 'Fonte A', 'M', 1], [id, 'f2', 'Fonte B', 'M', 2], [id, 'f1', 'Fonte A', 'N', 4],
    [outro, 'f3', 'Fonte A', 'M', 8], [outro, 'f1', 'Fonte A', 'M', 0.125]];
  for (const [sessao, fonte, nome, modelo, cost] of casos) {
    await b.turno(sessao, { id: 'grupo-' + cost, fonte, nome, modelo, usage: { ...contados, cost } });
  }
  const r = b.reabrir();
  const linhas = uso => uso.fontes.map(l => [l.nome, l.modelo, l.custo]).sort((a, b) => a[2] - b[2]);
  assert.deepEqual(linhas(r.uso(id)), [['Fonte A', 'M', 1], ['Fonte B', 'M', 2], ['Fonte A', 'N', 4]]);
  assert.deepEqual(linhas(r.uso()), [['Fonte A', 'M', 1.125], ['Fonte B', 'M', 2], ['Fonte A', 'N', 4], ['Fonte A', 'M', 8]]);
  assert.equal(r.sessao(id).projecoes.custo ?? null, null);
  assert.equal(r.sessao(outro).projecoes.custo ?? null, null);
});

test('MU-05 custo zero sem resposta não cria medida, passo contado ou subtotal', async t => {
  const b = banca(t), id = b.nova();
  await b.turno(id, { id: 'vazio', vazio: true, usage: { cost: 0 } });
  const r = b.reabrir();
  assert.equal(r.sessao(id).projecoes.turnos[0].estado, 'error');
  assert.equal(b.medidas.size, 0);
  assert.deepEqual(r.uso(id).fontes, []);
  assert.equal(r.sessao(id).projecoes.custo ?? null, null);
});

test('MU-05 reabrir log antigo sem custo preserva bytes e valor desconhecido', t => {
  const b = banca(t), id = b.nova(), p = b.arquivo(id);
  const antigo = [{ type: 'ui.fonte', payload: { fonte: 'antiga', nome: 'Fonte A', modelo: 'M' } },
    { type: 'step.end', payload: { tokens: 11 } }].map((e, i) => JSON.stringify({ ...e, session_id: id, turn: 1, seq: i + 1, ts: 0, origin: 'servidor', parent_id: null })).join('\n') + '\n';
  fs.writeFileSync(p, antigo);
  const r = b.reabrir(), [l] = r.uso(id).fontes;
  assert.deepEqual([l.custo, l.sem_custo, l.tokens, r.sessao(id).projecoes.custo ?? null], [null, 1, 11, null]);
  assert.equal(fs.readFileSync(p, 'utf8'), antigo);
});

test('MU-02 projeção não consolida duas fontes que declaram custo para o mesmo modelo', async t => {
  const b = banca(t), id = b.nova();
  for (const [fonte, cost] of [['primeira', 1], ['segunda', 4]]) {
    await b.turno(id, { id: fonte, fonte, usage: { ...contados, cost } });
  }
  const r = b.reabrir();
  assert.equal(r.sessao(id).projecoes.custo ?? null, null);
  assert.deepEqual(r.uso(id).fontes.map(l => l.custo), [1, 4]);
});
