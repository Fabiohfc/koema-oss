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
const cursor = /\n\[continua: pagina (\d+) de (\d+)\]$/;
const semCursor = x => x.replace(cursor, '');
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

for (const [cruza, novaLargura, apenas2] of [
  [false, 80, false], [false, 137, true], [true, 80, false], [true, 137, false],
]) {
  test(`CTX R6 · intervalo por ID · cruza=${cruza} largura=${novaLargura} só2=${apenas2}`, { skip: SEM_BASE_ANTIGA }, async t => {
    const largura = 80, cauda = ' FINAL';
    const cabeca = seq => cab(seq) + 'Âncora de fixture ';
    const fill = seq => largura - cabeca(seq).length - (cruza ? esquerda.length : doc.length);
    const m = bancada(t, { quadro: quadro((_, { eventos }) => {
      const seq = eventos.at(-1).seq + 1;
      return 'Âncora de fixture ' + 'x'.repeat(fill(seq) - 1) + ' ' + doc + cauda;
    }) });
    m.antigo(largura);
    const { e: fonte } = await executar(m, chamar('quadro'), 'quadro');
    const esperado1 = cabeca(fonte.seq) + 'x'.repeat(fill(fonte.seq) - 1) + ' [DOC]';
    const esperado = esperado1 + cauda;
    const bruto = cab(fonte.seq) + fonte.payload.saida;
    assert.equal(bruto.slice(largura), (cruza ? direita : '') + cauda);
    const paginas = [];
    for (const numero of apenas2 ? [2] : [1, 2]) {
      paginas.push((await executar(m, reler(fonte.seq, numero), 'sessao_ler')).e);
    }
    assert.equal(paginas.at(-1).payload.saida, (cruza ? direita : '') + cauda);
    const arquivo = m.h.logDe(m.sessao).arquivo;
    const prefixo = fs.readFileSync(arquivo), hash = sha(prefixo);
    m.reabrir(novaLargura);
    const { pedidos: [replay] } = await m.turno(fim);
    const ids = paginas.map(e => e.payload.call_id);
    assert.deepEqual(replay.filter(r => ids.includes(r.tool_call_id)).map(r => r.tool_call_id), ids);
    const corpos = paginas.map(e => semCursor(resultado(replay, e, 'sessao_ler')));
    semFragmentos(replay);
    if (apenas2 && corpos[0] !== cauda) {
      // Em uma janela não atestável, o único substituto aceitável é um
      // ponteiro para a própria fonte seguido de releitura comprovada.
      assert.match(corpos[0], /sessao_ler/);
      assert.match(corpos[0], new RegExp('\\b' + fonte.seq + '\\b'));
      const nova = await executar(m, reler(fonte.seq), 'sessao_ler');
      bytes(nova.texto, esperado);
    } else {
      bytes(corpos.at(-1), cauda);
      if (!apenas2) {
        bytes(corpos[0], esperado1);
        bytes(corpos.join(''), esperado);
      }
    }
    const raw = await pacote(m);
    for (const e of paginas) {
      bytes(resultado(raw, e, 'sessao_ler'), e.payload.saida);
      assert.deepEqual(m.eventos()[e.seq - 1], e);
    }
    assert.equal(sha(fs.readFileSync(arquivo).subarray(0, prefixo.length)), hash);
  });
}
