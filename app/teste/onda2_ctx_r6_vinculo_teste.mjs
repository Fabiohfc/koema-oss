import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
// A base antiga (antes_onda_acao/) é um retrato local do harness anterior, fora do repositório público: sem ela, os replays ficam pulados.
const ANTIGA = new URL('../antes_onda_acao/servidor/harness/', import.meta.url);
const SEM_BASE_ANTIGA = !fs.existsSync(new URL('harness.mjs', ANTIGA)) && 'falta antes_onda_acao/ (retrato local do harness anterior, não publicado)';
const { criarHarness } = SEM_BASE_ANTIGA ? {} : await import(new URL('harness.mjs', ANTIGA).href);
const { ler: lerAntigo } = SEM_BASE_ANTIGA ? {} : await import(new URL('contexto/contexto.mjs', ANTIGA).href);
import { criarHarnessContinuo, registrarContexto, resumidorDoMotor } from '../servidor/harness/contexto/contexto.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { P } from '../servidor/harness/rotas.mjs';

const doc = '123.456.789-00';
const esquerda = doc.slice(0, 7), direita = doc.slice(7);
const fim = { tipo: 'texto', delta: 'Conferi a amostra.' };
const chamar = (nome, args = {}) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) });
const reler = (seq, pagina = 1) => chamar('sessao_ler', { de_seq: seq, ate_seq: seq, pagina });
const sha = x => createHash('sha256').update(x).digest('hex');
const bytes = (real, esperado) => assert.deepEqual(Buffer.from(real), Buffer.from(esperado));

function bancada(t, leitura, resumo = () => 'trecho do log relido') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-r5-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fila = [], pedidos = [], narrativas = [];
  const op = {
    home: dir, raiz: dir, dir: path.join(dir, 'estado'), soLeitura: true,
    sincronizadas: { pastas: [], falhas: [] }, efeitos: { lerQuadro: () => ({}) },
    motor: async function* ({ mensagens }) {
      pedidos.push(structuredClone(mensagens));
      assert.ok(fila.length, 'despacho fora do roteiro');
      yield* [fila.shift()].flat();
    },
  };
  let h, sessao;
  const eventos = () => h.logDe(sessao).eventos();
  return {
    eventos, narrativas,
    get h() { return h; }, get sessao() { return sessao; },
    nova() { sessao = h.novaSessao().sessao; },
    antigo(pagina) {
      const sessao_ler = {
        descricao: 'Releitura histórica', resumo,
        roda: (args, onde) => lerAntigo(onde.eventos, args, { sessao: onde.sessao, pagina }),
      };
      h = criarHarness({ ...op, leitura: { ...leitura, sessao_ler } });
      if (!sessao) this.nova();
    },
    reabrir(pagina) {
      h = criarHarnessContinuo({ ...op, leitura,
        contexto: { pagina, cauda: 1, alvo: 0.30, reserva: 0, entregaAtiva: false, livro: false },
        resumir: resumidorDoMotor(async function* ({ mensagens }) {
          narrativas.push(structuredClone(mensagens));
          yield { tipo: 'texto', delta: 'Conferência sintética.' };
        }),
      });
    },
    recente(pagina) { this.reabrir(pagina); this.nova(); },
    async turno(...passos) {
      const inicio = pedidos.length, antes = eventos().length;
      fila.push(...passos);
      h.enviar(sessao, 'Confira a amostra.');
      await h.espera(sessao);
      const novos = eventos().slice(antes);
      assert.equal(novos.findLast(e => e.type === 'turn.end')?.payload.reason, 'completed');
      assert.equal(pedidos.length - inicio, passos.length);
      assert.equal(fila.length, 0);
      return { pedidos: pedidos.slice(inicio), resultados: novos.filter(e => e.type === 'tool.end') };
    },
  };
}

function resultado(mensagens, e, nome) {
  const id = e.payload.call_id;
  const chamadas = mensagens.filter(m => m.role === 'assistant').flatMap(m => m.tool_calls ?? []);
  assert.deepEqual(chamadas.filter(c => c.id === id).map(c => c.function.name), [nome]);
  const respostas = mensagens.filter(m => m.role === 'tool' && m.tool_call_id === id);
  assert.equal(respostas.length, 1);
  return respostas[0].content;
}

async function executar(m, acao, nome, ok = true) {
  const { resultados, pedidos } = await m.turno(acao, fim);
  assert.equal(resultados.length, 1);
  const [e] = resultados;
  assert.equal(e.payload.ok, ok);
  const inicio = m.eventos().find(x => x.type === 'tool.start' && x.payload.call_id === e.payload.call_id);
  assert.equal(inicio.payload.name, nome);
  const args = JSON.parse(acao.args);
  assert.deepEqual(Object.keys(inicio.payload.args).sort(), Object.keys(args).sort());
  for (const [k, v] of Object.entries(args)) assert.equal(String(inicio.payload.args[k]), String(v));
  for (const x of [inicio, e]) {
    assert.equal(x.origin, 'servidor');
    assert.equal(x.session_id, m.sessao);
    assert.equal(x.turn, e.turn);
  }
  return { e, texto: resultado(pedidos.at(-1), e, nome), pedidos };
}

async function pacote(m) {
  const host = '127.0.0.1:17251', token = 'c'.repeat(64);
  const roteador = criarRoteador({ token, hosts: new Set([host]) });
  registrarContexto(roteador, m.h);
  const req = { method: 'GET', url: `${P}/contexto/pacote?id=${m.sessao}`, headers: { host, 'x-koema-token': token } };
  let status, corpo;
  assert.equal(await roteador.atende(req, {
    writeHead(s) { status = s; }, end(s) { corpo = JSON.parse(s); },
  }), true);
  assert.equal(status, 200);
  assert.equal(corpo.sessao, m.sessao);
  return corpo.mensagens;
}

function semFragmentos(pedido) {
  const texto = JSON.stringify(pedido);
  for (const parte of [esquerda, direita]) assert.ok(!texto.includes(parte), `fragmento ${parte} no motor`);
}

const quadro = roda => ({ descricao: 'Quadro sintético', roda, resumo: () => 'ficha sintética' });
const cab = seq => `[seq ${seq}] quadro ok: `;

test('CTX R6-C · segunda página só com o restante do DOC mantém seu ID com zero bytes', { skip: SEM_BASE_ANTIGA }, async t => {
  const largura = 80, cursor1 = '\n[continua: pagina 2 de 2]';
  const antesDoDoc = seq => 'x'.repeat(largura - cab(seq).length - 1 - esquerda.length) + ' ';
  const m = bancada(t, { quadro: quadro((_, { eventos }) => {
    return antesDoDoc(eventos.at(-1).seq + 1) + doc;
  }) });

  m.antigo(largura);
  const { e: fonte } = await executar(m, chamar('quadro'), 'quadro');
  const literal = cab(fonte.seq) + antesDoDoc(fonte.seq);
  const bruto = cab(fonte.seq) + fonte.payload.saida;
  bytes(bruto.slice(0, largura), literal + esquerda);
  bytes(bruto.slice(largura), direita); // Não há cauda literal na segunda página.

  const { e: p1 } = await executar(m, reler(fonte.seq, 1), 'sessao_ler');
  const { e: p2 } = await executar(m, reler(fonte.seq, 2), 'sessao_ler');
  const historica1 = literal + esquerda + cursor1;
  bytes(p1.payload.saida, historica1);
  bytes(p2.payload.saida, direita);
  assert.ok(fonte.seq < p1.seq && p1.seq < p2.seq);

  const ids = [p1.payload.call_id, p2.payload.call_id];
  assert.notEqual(ids[0], ids[1]);
  const conferirOrdem = mensagens => assert.deepEqual(
    mensagens.filter(r => r.role === 'tool' && ids.includes(r.tool_call_id))
      .map(r => r.tool_call_id),
    ids,
  );
  const originais = structuredClone([fonte, p1, p2]);
  const arquivo = m.h.logDe(m.sessao).arquivo;
  const prefixo = fs.readFileSync(arquivo);

  m.reabrir(137);
  const { pedidos: [replay] } = await m.turno(fim);
  conferirOrdem(replay);
  const r1 = resultado(replay, p1, 'sessao_ler');
  const r2 = resultado(replay, p2, 'sessao_ler');
  // Na primeira resposta, se o cursor permanecer, só vale o da sequência histórica.
  bytes(r1.endsWith(cursor1) ? r1.slice(0, -cursor1.length) : r1, literal + '[DOC]');
  bytes(r2, ''); // resultado() exige uma resposta tool para este ID; ausência não é vazio.
  semFragmentos(replay);

  const raw = await pacote(m); // GET autorizado: conserva a saída gravada, não a projeção.
  conferirOrdem(raw);
  bytes(resultado(raw, p1, 'sessao_ler'), historica1);
  bytes(resultado(raw, p2, 'sessao_ler'), direita);
  const eventos = m.eventos();
  for (const e of originais) assert.deepEqual(eventos[e.seq - 1], e);
  assert.deepEqual(fs.readFileSync(arquivo).subarray(0, prefixo.length), prefixo);
});

for (const origem of ['largura conhecida', 'somente segunda página']) {
  test(`CTX R6 · ${origem} · cauda literal no ID certo`, { skip: SEM_BASE_ANTIGA }, async t => {
    const largura = 80, cauda = ' FINAL';
    const margem = seq => 'x'.repeat(largura - cab(seq).length - 1 - doc.length) + ' ';
    const m = bancada(t, { quadro: quadro((_, { eventos }) => margem(eventos.at(-1).seq + 1) + doc + cauda) });
    const atual = origem === 'largura conhecida';
    if (atual) m.recente(largura); else m.antigo(largura);
    const { e: fonte } = await executar(m, chamar('quadro'), 'quadro');
    let primeira;
    if (atual) ({ e: primeira } = await executar(m, reler(fonte.seq, 1), 'sessao_ler'));
    const { e: segunda } = await executar(m, reler(fonte.seq, 2), 'sessao_ler');
    bytes(segunda.payload.saida, cauda);
    if (!atual) m.reabrir(137);
    const { pedidos: [pedido] } = await m.turno(fim);
    if (primeira) {
      const corpo = resultado(pedido, primeira, 'sessao_ler').replace(/\n\[continua: pagina 2 de 2\]$/, '');
      bytes(corpo, cab(fonte.seq) + margem(fonte.seq) + '[DOC]');
    }
    bytes(resultado(pedido, segunda, 'sessao_ler'), cauda);
  });
}

test('CTX R6 · releitura de página já projetada conserva os dois cortes literais', { skip: SEM_BASE_ANTIGA }, async t => {
  const largura = 80, cauda = ' FINAL';
  const margem = seq => 'x'.repeat(largura - cab(seq).length - 1 - esquerda.length) + ' ';
  const m = bancada(t, { quadro: quadro((_, { eventos }) => margem(eventos.at(-1).seq + 1) + doc + cauda) });
  m.antigo(largura);
  const { e: fonte } = await executar(m, chamar('quadro'), 'quadro');
  const { e: segunda } = await executar(m, reler(fonte.seq, 2), 'sessao_ler');
  bytes(segunda.payload.saida, direita + cauda);
  const cabeca = `[seq ${segunda.seq}] sessao_ler ok: `;
  // O produtor corta a releitura de ' FINAL' em ' FI' e 'NAL'. O cabeçalho e
  // os offsets históricos são os do registro, sem repaginar o texto autorizado.
  m.antigo(cabeca.length + direita.length + ' FI'.length);
  const { e: composta1 } = await executar(m, reler(segunda.seq, 1), 'sessao_ler');
  const { e: composta2 } = await executar(m, reler(segunda.seq, 2), 'sessao_ler');
  const cursor = '\n[continua: pagina 2 de 2]';
  bytes(composta1.payload.saida, cabeca + direita + ' FI' + cursor);
  bytes(composta2.payload.saida, 'NAL');
  const arquivo = m.h.logDe(m.sessao).arquivo, prefixo = fs.readFileSync(arquivo);
  m.reabrir(137);
  const { pedidos: [replay] } = await m.turno(fim);
  const ids = [composta1, composta2].map(e => e.payload.call_id);
  assert.deepEqual(replay.filter(m => m.role === 'tool' && ids.includes(m.tool_call_id)).map(m => m.tool_call_id), ids);
  bytes(resultado(replay, composta1, 'sessao_ler').replace(/\n\[continua: pagina 2 de 2\]$/, ''), cabeca + ' FI');
  bytes(resultado(replay, composta2, 'sessao_ler'), 'NAL');
  semFragmentos(replay);
  const raw = await pacote(m);
  for (const e of [composta1, composta2]) {
    bytes(resultado(raw, e, 'sessao_ler'), e.payload.saida);
    assert.deepEqual(m.eventos()[e.seq - 1], e);
  }
  assert.equal(sha(fs.readFileSync(arquivo).subarray(0, prefixo.length)), sha(prefixo));
});
