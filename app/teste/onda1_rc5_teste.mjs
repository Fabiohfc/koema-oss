import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setImmediate as proximoFrame } from 'node:timers/promises';
import { arvore } from '../servidor/harness/arvore.mjs';
import { projetar } from '../servidor/harness/log.mjs';
import { motorLlama } from '../servidor/harness/motor.mjs';
import { turnoFixado } from '../servidor/modelos/espera.mjs';

const origem = 'http://127.0.0.1:24666';
const completions = origem + '/v1/chat/completions';
const A = 'fixture-a', B = 'fixture-b';
const conversa = 's_000000000000000a';
const mensagens = [{ role: 'user', content: 'Mensagem de ensaio.' }];
const frame = (delta, finish_reason = null) =>
  'data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\n';
const done = 'data: [DONE]\n\n';
const sse = corpo => new Response(corpo, { headers: { 'content-type': 'text/event-stream' } });
const direta = () => sse(frame({ content: 'Recebido.' }, 'stop') + done);

async function gerar(buscar, { modelo = A, revalidar = async () => {}, ferramentas = [] } = {}) {
  const inicio = performance.now();
  const turno = turnoFixado({ modelo, inicio, prazoTurno: inicio + 120_000, carga() {} });
  const tentativa = turno.tentativa(new AbortController().signal);
  try {
    const motor = motorLlama({ url: origem, buscar });
    const partes = await Array.fromAsync(motor({ mensagens, ferramentas, sinal: tentativa.sinal,
      fixado: { ...tentativa, modelo: turno.modelo, revalidar } }));
    return { partes, recibo: turno.recibo('completed') };
  } finally {
    tentativa.fechar();
  }
}

// R0 hoje só registra a marca para modelos locais. Nesta política de ensaio,
// uma conversa com marca_bp só pode usar B. A loja, o pin e a decisão R1 são os reais.
async function carregarLojaComPoliticaPorMarca() {
  const loja = new URL('../servidor/modelos/loja.mjs?ensaio-rc5', import.meta.url).href;
  const seletor = new URL('../servidor/modelos/escolher.mjs', import.meta.url).href;
  const codigo = `
    export * from ${JSON.stringify(seletor)};
    import { escolher as decidir } from ${JSON.stringify(seletor)};
    export function escolher(pedido, sessao, estado) {
      if (!sessao.marca?.includes('marca_bp')) return decidir(pedido, sessao, estado);
      // FIX-ELEGIVEL: elegível = catálogo sem descartados ∩ motor; a marca torna A inelegível por essa fonte.
      const modelos = { ...estado.catalogo.modelos, [${JSON.stringify(A)}]: { ...estado.catalogo.modelos[${JSON.stringify(A)}], estado: 'descartado' } };
      return decidir(pedido, sessao, { ...estado, catalogo: { ...estado.catalogo, modelos } });
    }`;
  const politicaDeEnsaio = 'data:text/javascript,' + encodeURIComponent(codigo);
  const hook = registerHooks({ resolve(id, contexto, proximo) {
    if (contexto.parentURL === loja && id === './escolher.mjs') {
      return { url: politicaDeEnsaio, shortCircuit: true };
    }
    return proximo(id, contexto);
  } });
  try { return (await import(loja)).criarModelos; }
  finally { hook.deregister(); }
}

for (const marcar of [false, true]) {
  test('RC5 · último GET de estado · ' + (marcar
    ? 'marca nova torna A inelegível e impede qualquer POST'
    : 'só o pin da conversa muda para B e o POST deste turno usa A'), async t => {
    const criarModelos = await carregarLojaComPoliticaPorMarca();
    const dir = mkdtempSync(path.join(tmpdir(), 'onda1-rc5-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const modelos = Object.fromEntries([B, A].map(id => [id, { estado: 'residente' }]));
    const politica = path.join(dir, 'politica.json'), semente = path.join(dir, 'semente.json');
    writeFileSync(politica, JSON.stringify({ default_model: B, models: modelos }));
    writeFileSync(semente, JSON.stringify({ modelos }));

    let duranteSlots;
    const posts = [];
    async function buscar(url, op) {
      const req = new Request(url, op);
      assert.equal(new URL(req.url).origin, origem);
      if (req.method === 'POST') {
        posts.push([req.url, (await req.json()).model]);
        return direta();
      }
      assert.equal(req.method, 'GET');
      switch (new URL(req.url).pathname) {
        case '/v1/models': return Response.json({ data: [B, A].map(id => ({ id, context_length: 8192 })) });
        case '/running': return Response.json({ running: [B, A].map(model => ({ model, state: 'ready', proxy: origem })) });
        case '/slots': {
          const alterar = duranteSlots;
          duranteSlots = null;
          if (alterar) await alterar();
          return Response.json([{ is_processing: false }]);
        }
        default: throw new Error('GET fora da fixture: ' + req.url);
      }
    }

    const loja = criarModelos({ dir, politica, semente, work: dir, llm: origem, filas: () => [], buscar });
    const pedido = { fala: mensagens[0].content };
    loja.definirModo({ conversa, modo: A });
    const decisao = await loja.iniciarTurno({ conversa, pedido, modoTurno: loja.modo(conversa).modo });
    assert.deepEqual([decisao.ok, decisao.modelo, decisao.estadoFixado, decisao.privacidade.tipos], [true, A, 'ready', []]);

    // A resposta de /slots da revalidação só é entregue após a gravação concorrente.
    // O segundo escritor usa a API da loja e recebe os mesmos modelos, slots e política.
    let gravacao;
    duranteSlots = async () => {
      await proximoFrame();
      loja.definirModo({ conversa, modo: B });
      const paralelo = await loja.iniciarTurno({ conversa, modoTurno: B, pedido: { fala: marcar ? 'BP' : 'Olá' } });
      gravacao = [paralelo.modelo, loja.modo(conversa).marca, posts.length];
    };
    const envio = gerar(buscar, { modelo: decisao.modelo,
      revalidar: () => loja.revalidarFixado(conversa, pedido, decisao.modelo) });
    const resultado = await envio.then(() => 'enviado', erro => erro.code ?? erro.message);
    assert.deepEqual(gravacao, [B, marcar ? ['marca_bp'] : [], 0]);
    assert.equal(loja.modo(conversa).modo, B);
    assert.deepEqual({ resultado, posts }, marcar
      ? { resultado: 'MODELO_FIXADO_INELEGIVEL', posts: [] }
      : { resultado: 'enviado', posts: [[completions, A]] });
  });
}

for (const redirecionar of [false, true]) {
  test('RC5 · fetch do POST local · ' + (redirecionar
    ? 'recusa 307 antes de entregar o corpo ao destino'
    : 'resposta direta entrega texto após um POST'), async () => {
    const entradas = [], encaminhados = [];
    const destino = 'http://127.0.0.1:24667/destino';
    // Request aplica o padrão de redirect do Fetch. Os dois destinos só existem em memória.
    async function buscar(url, op) {
      const req = new Request(url, op);
      entradas.push([req.method, req.url, (await req.json()).model]);
      if (redirecionar) {
        if (req.redirect === 'error') throw new TypeError('Redirecionamento recusado');
        if (req.redirect === 'manual') return Response.redirect(destino, 307);
        encaminhados.push(destino);
      }
      return direta();
    }
    const envio = gerar(buscar);
    if (redirecionar) await assert.rejects(envio);
    else assert.deepEqual((await envio).partes.filter(p => p.tipo === 'texto').map(p => p.delta), ['Recebido.']);
    assert.deepEqual(entradas, [['POST', completions, A]]);
    assert.deepEqual(encaminhados, []);
  });
}

for (const tardio of [false, true]) {
  test('RC5 · tool.end ' + (tardio ? 'depois de turn.end conserva a interrupção e zero usos'
    : 'antes de turn.end confirma o sucesso e conta um uso'), () => {
    const id = 'chamada-rc5';
    const terminal = ['turn.end', { reason: 'interrupted' }];
    const fim = ['tool.end', { call_id: id, ok: true }];
    const linhas = [['turn.start', {}], ['tool.start', { call_id: id, name: 'motor', args: {} }],
      ...(tardio ? [terminal, fim] : [fim, terminal])];
    const eventos = linhas.map(([type, payload], i) => ({
      type, payload, origin: 'servidor', session_id: conversa, turn: 1, parent_id: null, seq: i + 1, ts: i + 1,
    }));
    function observar(replay) {
      const p = projetar(replay);
      return { arvore: arvore(replay).turnos[0].filhos.map(n => [n.id, n.resultado]),
        projetor: p.chamadas.map(c => [c.call_id, c.situacao]), usos: p.turnos[0].usos };
    }
    const chamadas = [[id, tardio ? 'interrompida' : 'ok']];
    const esperado = { arvore: chamadas, projetor: chamadas, usos: tardio ? 0 : 1 };
    if (tardio) assert.deepEqual(observar(eventos.slice(0, -1)), esperado);
    assert.deepEqual(observar(eventos), esperado);
  });
}

for (const explicitos of [true, false]) {
  test('RC5 · primeira atividade SSE no frame da chamada · argumentos ' + (explicitos ? 'explícitos' : 'omitidos'), async t => {
    let agora = 100;
    t.mock.method(performance, 'now', () => agora);
    const nome = 'motor';
    const ferramentas = [{ type: 'function', function: { name: nome, parameters: { type: 'object', properties: {} } } }];
    const chamada = { name: nome, ...(explicitos && { arguments: '{}' }) };
    async function* bytes() {
      await proximoFrame();
      agora = 130;
      yield Buffer.from(frame({ tool_calls: [{ index: 0, function: chamada }] }));
      await proximoFrame();
      agora = 190;
      yield Buffer.from(frame({}, 'tool_calls') + done);
    }
    const { partes, recibo } = await gerar(async (url, op) => {
      assert.deepEqual([url, op.method], [completions, 'POST']);
      return sse(ReadableStream.from(bytes()));
    }, { ferramentas });
    assert.deepEqual(partes.filter(p => p.tipo === 'chamada'), [{ tipo: 'chamada', nome, args: '{}' }]);
    assert.deepEqual(recibo.fim_fluxo, { estado: 'completo', ms: 90 });
    assert.equal(recibo.primeiro_texto, null);
    assert.deepEqual(recibo.primeira_atividade, { tipo: 'chamada', ms: 30, passo: 1, tentativa: 1 });
  });
}
