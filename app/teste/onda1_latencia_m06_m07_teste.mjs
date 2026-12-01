import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setImmediate as drenar } from 'node:timers/promises';
import { motorLlama } from '../servidor/harness/motor.mjs';
import { turnoFixado } from '../servidor/modelos/espera.mjs';

const url = 'http://motor-privado-canario.invalid';
const modelo = 'local-sintetico';
const prompt = 'mensagem-canario';
const frame = (delta, fim = null) => 'data: ' + JSON.stringify({
  choices: [{ delta, finish_reason: fim }],
}) + '\n\n';
const raciocinio = frame({ reasoning_content: 'raciocinio-canario' });
const texto = frame({ content: 'resposta-canario' });
const ferramenta = frame({ tool_calls: [{ index: 0, function: {
  name: 'motor', arguments: '{"valor":"argumento-canario"}',
} }] }, 'tool_calls');
const done = 'data: [DONE]\n\n';
const quebra = new Error('quebra-canario');
const ruido = [': heartbeat\n\n', frame({ role: 'assistant' }),
  'event: progress\ndata: {"state":"loading"}\n\n', frame({ content: '', reasoning_content: '' })];
const completo = ms => ({ estado: 'completo', ms });
const marco = (ms, passo, tentativa, tipo) => ({
  ms, passo, tentativa, ...(tipo ? { tipo } : {}),
});

// Cada POST tem seu próprio instante de despacho, cabeçalhos e corpo SSE.
// O relógio só avança depois de drenar o frame anterior.
async function executar(t, chamadas, { frio = false, prazo = false, estado = 'completed' } = {}) {
  let ms = 0;
  t.mock.method(performance, 'now', () => ms);
  t.mock.method(Date, 'now', () => 1800000000000);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  function em(alvo) {
    assert.ok(alvo >= ms, 'roteiro monotônico');
    const delta = alvo - ms;
    ms = alvo;
    t.mock.timers.tick(delta);
  }

  // O motor e o relógio continuam sintéticos. A coordenação de Agenda e
  // o JSONL usam a mesma pasta temporária física do harness.
  const raiz = fs.mkdtempSync(join(os.tmpdir(), 'fixture-m06-m07-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => raiz);
  const { criarHarness } = await import('../servidor/harness/harness.mjs');
  const { registrar, P } = await import('../servidor/harness/rotas.mjs');

  const posts = [], fins = [], falhas = [], parciais = [], ferramentas = [];
  const fixo = turnoFixado({ modelo, inicio: ms, prazoTurno: prazo ? 35 : 120000, carga() {} });
  const adaptador = motorLlama({ url, buscar: async (endereco, op) => {
    const indice = posts.length;
    const corpo = JSON.parse(op.body);
    posts.push([ms, op.method, endereco, corpo.model, corpo.stream,
      corpo.messages.some(m => String(m.content).includes(prompt))]);
    const [, headers, eventos] = chamadas[indice];
    await drenar();
    em(headers);
    if (eventos === 503) return new Response(null, { status: 503 });
    async function* bytes() {
      for (const [i, s] of ruido.entries()) {
        await drenar(); em(headers + i + 1); yield Buffer.from(s);
      }
      for (const [hora, s] of eventos) {
        await drenar(); em(hora);
        if (s === quebra) throw quebra;
        yield Buffer.from(s);
      }
    }
    return new Response(ReadableStream.from(bytes()), { headers: {
      'content-type': 'text/event-stream', 'x-privado': 'cabecalho-canario',
      authorization: 'Bearer credencial-canario',
    } });
  } });

  let invocacoes = 0;
  async function* motor(req) {
    const n = invocacoes++;
    const tentativa = fixo.tentativa(req.sinal, req.turnoAtivo);
    try {
      if (n === 0) {
        const espera = tentativa.aguardar({
          estadoFixado: frio || prazo ? 'starting' : 'ready', observadoEm: ms,
        }, async () => [{ model: modelo, state: 'ready' }]);
        if (frio || prazo) em(prazo ? 35 : 500);
        await espera;
      }
      const fixado = { ...tentativa, modelo, revalidar: async () => em(chamadas[n][0]) };
      for await (const parte of adaptador({ ...req, fixado })) {
        if (parte.tipo === 'fim') fins.push(ms);
        yield parte;
      }
    } catch (erro) {
      falhas.push([n + 1, ms]);
      throw erro;
    } finally { tentativa.fechar(); }
  }
  const cfg = { dir: raiz, home: raiz, soLeitura: true, limites: { passos: chamadas.length || 1 },
    leitura: { motor: { roda(args) { ferramentas.push(args); return 'saida-canario'; } } } };
  const h = criarHarness({ ...cfg, motor, reciboLocal: (_id, _turno, motivo) => fixo.recibo(motivo) });
  const { sessao } = h.novaSessao();
  const log = h.logDe(sessao);
  log.acrescenta('turn.start', {}, { turno: 1 });
  log.acrescenta('turn.end', { reason: 'completed' }, { turno: 1 });
  h.assinar(sessao, ({ parcial, evento }) => {
    if (parcial?.raciocinio) parciais.push(['raciocinio', ms]);
    if (parcial?.texto) parciais.push(['texto', ms]);
    if (evento?.type === 'model.retry') setImmediate(() => em(ms + 1000));
  });
  const { turno } = h.enviar(sessao, prompt);
  await h.espera(sessao);
  assert.equal(invocacoes, Math.max(1, chamadas.length));
  assert.deepEqual(posts, chamadas.map(([post]) =>
    [post, 'POST', url + '/v1/chat/completions', modelo, true, true]));
  const vivo = h.desde(sessao);
  const terminais = vivo.eventos.filter(e => e.type === 'turn.end' && e.turn === turno);
  assert.deepEqual(terminais.map(e => [e.session_id, e.payload.reason]), [[sessao, estado]]);
  const r = terminais[0].payload.recibo_local;
  assert.equal(r.versao, 1);
  assert.doesNotMatch(JSON.stringify(r), /canario|Bearer|https?:\/\//i);

  // Outra instância e o handler que atende GET /api/k/h/sessao.
  const antes = fs.readFileSync(log.arquivo, 'utf8');
  const gravados = antes.trimEnd().split('\n').map(l => JSON.parse(l))
    .filter(e => Object.hasOwn(e.payload, 'recibo_local'));
  assert.deepEqual(gravados.map(e => [e.session_id, e.turn, e.type, e.payload.recibo_local]),
    [[sessao, turno, 'turn.end', r]]);
  let reenvios = 0;
  const leitor = criarHarness({ ...cfg, motor: () => { reenvios++; throw Error('reenvio'); } });
  const rotas = new Map();
  registrar({ leitura: (rota, fn) => rotas.set(rota, fn), escrita() {} }, leitor);
  const replay = rotas.get(P + '/sessao')(new URLSearchParams({ id: sessao, desde: '0' }));
  assert.deepEqual(replay.projecoes.turnos.map(t => [t.turno, t.estado]), [[1, 'completed'], [turno, estado]]);
  assert.deepEqual(replay.projecoes.turnos[1].recibo_local, r);
  assert.deepEqual(vivo.projecoes.turnos[1].recibo_local, r);
  const legado = replay.projecoes.turnos[0].recibo_local;
  for (const k of ['total_ms', 'espera_ms', 'pedido_ms', 'cabecalhos_ms', 'primeira_atividade', 'primeiro_texto', 'fim_fluxo']) {
    assert.equal(legado?.[k] ?? null, null, 'turno antigo: ' + k);
  }
  assert.equal(fs.readFileSync(log.arquivo, 'utf8'), antes);
  assert.equal(reenvios, 0);
  return { r, fins, falhas, parciais, ferramentas, eventos: vivo.eventos };
}

test('M07 · A raciocina em 120 e B entrega texto em 940', async t => {
  const { r, fins, parciais, ferramentas } = await executar(t, [
    [100, 105, [[120, raciocinio], [135, ferramenta], [160, done]]],
    [900, 915, [[940, texto], [980, done]]],
  ]);
  assert.deepEqual(fins, [160, 980]);
  assert.deepEqual(parciais, [['raciocinio', 120], ['texto', 940]]);
  assert.deepEqual(ferramentas, [{ valor: 'argumento-canario' }]);
  assert.deepEqual(r, { versao: 1, espera_ms: 0, desfecho: 'pronto_imediato', pedido_ms: 100,
    total_ms: 980, cabecalhos_ms: 5, primeira_atividade: marco(20, 1, 1, 'raciocinio'),
    primeiro_texto: marco(40, 2, 1), fim_fluxo: completo(60) });
});

for (const frio of [false, true]) test('M06/M07 · ' + (frio ? 'frio' : 'pronto imediato'), async t => {
  const p = frio ? 500 : 0;
  const { r, fins, parciais } = await executar(t, [[p, p + 380, [
    [p + 600, raciocinio], [p + 960, texto], [p + 1100, frame({}, 'stop')], [p + 1680, done],
  ]]], { frio });
  assert.deepEqual(fins, [p + 1680]);
  assert.deepEqual(parciais, [['raciocinio', p + 600], ['texto', p + 960]]);
  assert.deepEqual(r, { versao: 1, espera_ms: p, desfecho: frio ? 'pronto' : 'pronto_imediato',
    pedido_ms: p, total_ms: p + 1680, cabecalhos_ms: 380, primeira_atividade: marco(600, 1, 1, 'raciocinio'),
    primeiro_texto: marco(960, 1, 1), fim_fluxo: completo(1680) });
});

for (const quebrar of [false, true]) test('M06 · raciocínio sem texto, SSE ' + (quebrar ? 'quebrado' : 'completo'), async t => {
  const { r, fins, falhas, parciais } = await executar(t, [[100, 105, [
    [120, raciocinio], [140, frame({}, 'stop')], [160, quebrar ? quebra : done],
  ]]], { estado: 'error' });
  assert.deepEqual(fins, quebrar ? [] : [160]);
  assert.deepEqual(falhas, quebrar ? [[1, 160]] : []);
  assert.deepEqual(parciais, [['raciocinio', 120]]);
  assert.deepEqual(r, { versao: 1, espera_ms: 0, desfecho: 'pronto_imediato', pedido_ms: 100,
    total_ms: 160, cabecalhos_ms: 5, primeira_atividade: marco(20, 1, 1, 'raciocinio'),
    primeiro_texto: null, fim_fluxo: quebrar ? { estado: 'erro', ms: null } : completo(60) });
});

test('M06 · prazo antes do POST', async t => {
  const { r, fins, parciais } = await executar(t, [], { prazo: true, estado: 'error' });
  assert.deepEqual([fins, parciais], [[], []]);
  assert.deepEqual(r, { versao: 1, espera_ms: 35, desfecho: 'prazo_turno', pedido_ms: null,
    total_ms: 35, cabecalhos_ms: null, primeira_atividade: null, primeiro_texto: null, fim_fluxo: null });
});

test('M07 · retry real no mesmo passo', async t => {
  const { r, eventos, parciais } = await executar(t, [
    [100, 105, 503], [1200, 1215, [[1240, texto], [1270, done]]],
  ]);
  assert.deepEqual(eventos.filter(e => e.type === 'model.retry').map(e => e.payload.tentativa), [2]);
  assert.deepEqual(parciais, [['texto', 1240]]);
  assert.deepEqual([r.pedido_ms, r.cabecalhos_ms, r.primeira_atividade, r.primeiro_texto],
    [100, 5, marco(40, 1, 2, 'texto'), marco(40, 1, 2)]);
});

for (const comChamada of [false, true]) test('M06 · ' + (comChamada ? 'só ferramenta' : 'só ruído'), async t => {
  const eventos = comChamada ? [[120, ferramenta], [120, done]] : [[120, done]];
  const { r, fins, parciais, ferramentas } = await executar(t, [[100, 105, eventos]], { estado: 'error' });
  assert.deepEqual(parciais, []);
  assert.deepEqual(fins, [120]);
  assert.deepEqual(ferramentas, comChamada ? [{ valor: 'argumento-canario' }] : []);
  assert.deepEqual([r.primeira_atividade, r.primeiro_texto, r.fim_fluxo],
    [comChamada ? marco(20, 1, 1, 'chamada') : null, null, completo(20)]);
});
