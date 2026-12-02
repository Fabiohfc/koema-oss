// R3, sinais por turno. O roteiro e a busca de sessao_ler vêm do driver.py de fixture.
// As expectativas abaixo congelam os quatro casos S e os controles de aceites-candidato-r2.json.
// A suíte isolada recebe apenas a cópia e este arquivo. Todos os replays são sintéticos.
import test from 'node:test';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DOMParser } from '@xmldom/xmldom';
import { buildSync } from 'esbuild';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { ler } from '../servidor/harness/contexto/contexto.mjs';
import { projetar } from '../servidor/harness/log.mjs';
import { arvore, trajetoria } from '../servidor/harness/arvore.mjs';

const A = 's_000000000000000a', B = 's_000000000000000b';
const mod = 'fixture-sinais', texto = 'Conferência sintética da leitura.';
const busca = 'REA25SINTETICO', nome = 'sessao_ler', x = 'x';
const motivo = 'a ferramenta falhou';
const imediato = () => new Promise(resolve => setImmediate(resolve));

// A loja, a árvore, o projetor e Resposta são os mesmos usados pela conversa.
// Só transporte, preferências e componentes alheios ao artigo ficam fora da montagem.
const require = createRequire(import.meta.url);
const perifericos = ['./koema/Presenca', './Voz', './Ambiente', './Modelo', './Entrega',
  './MemoriaVista', './Tarefas', './Mods', './modsApoio', './sec11/acoplado', './sec11/Diferenca', './Fontes'];
const fonte = new URL('../src/v2/Conversa.tsx', import.meta.url);
const codigo = buildSync({
  stdin: { contents: readFileSync(fonte, 'utf8') + "\nexport {Resposta, loja}; export {abreConversa} from './conversas';",
    sourcefile: 'Conversa.tsx', resolveDir: fileURLToPath(new URL('.', fonte)), loader: 'tsx' },
  bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic', tsconfigRaw: {},
  packages: 'external', external: [...perifericos, './api', '../api', './prefs'], // '../api': criar/PublicarArtefato importa o mesmo módulo
}).outputFiles[0].text;

function tela(...sessoes) {
  const arquivo = new Map(sessoes.map(eventos => [eventos[0].session_id, JSON.stringify(eventos)]));
  async function pega(rota) {
    const url = new URL(rota, 'https://fixture.invalid/');
    const id = url.searchParams.get('id');
    const eventos = id && arquivo.has(id) ? JSON.parse(arquivo.get(id)) : [];
    switch (url.pathname) {
      case '/h/sessao': {
        assert.ok(arquivo.has(id));
        const projecoes = projetar(eventos);
        assert.equal(JSON.stringify(eventos), arquivo.get(id), 'replay conserva inclusive os eventos legados');
        return { sessao: id, projecoes, eventos: eventos.slice(Number(url.searchParams.get('desde'))) };
      }
      case '/h/arvore': return arvore(eventos);
      case '/h/trajetoria': return trajetoria(eventos);
      case '/h/sessoes': case '/sessoes': return { sessoes: [] };
      case '/h/regras': return { vigentes: [] };
      case '/h/extras': return { respostas: [] };
      case '/h/contexto': return { avisos: [] };
      case '/a/escolha': return { escolha: null };
      default: throw new Error('Rota fora do replay: ' + rota);
    }
  }
  let fluxo, reler;
  class Fluxo extends EventTarget {
    constructor() { super(); fluxo = this; }
    close() {}
  }
  const janela = Object.assign(new EventTarget(), {
    localStorage: { getItem: () => null }, location: { hash: '#/conversa' },
    setTimeout: fn => { reler = fn; return 1; }, clearTimeout: () => { reler = null; },
  });
  const dublos = Object.fromEntries(perifericos.map(id => [id, {}]));
  dublos['./koema/Presenca'] = () => null;
  dublos['./Voz'] = { OuvirResposta: () => null };
  dublos['./prefs'] = { usePrefs: () => ({ mostrarEtapasAgente: false }) };
  dublos['./api'] = { pega, naUrl: String, casa: String, num: String, rotuloFerramenta: String, useVivo: () => ({}) };
  dublos['../api'] = dublos['./api'];
  const modulo = { exports: {} };
  new Function('module', 'exports', 'require', 'window', 'document', 'EventSource', codigo)(
    modulo, modulo.exports, id => Object.hasOwn(dublos, id) ? dublos[id] : require(id),
    janela, { hidden: true }, Fluxo);
  const { abreConversa, loja, Resposta } = modulo.exports;
  return {
    loja,
    async abrir(id) {
      assert.equal(await abreConversa(id), true);
      await imediato();
      assert.equal(loja.id, id);
      assert.equal(loja.arvore.length, loja.h.turnos.length);
    },
    async reentregar(eventos) {
      for (const evento of eventos) fluxo.dispatchEvent(new MessageEvent('evento', { data: JSON.stringify(evento) }));
      reler?.(); // executa a releitura agendada pela loja depois do lote SSE
      await imediato();
    },
    artigo(turno = 1) {
      const h = loja.h, t = h.turnos.find(t => t.turno === turno);
      const html = renderToStaticMarkup(React.createElement(Resposta, { h, t, ctx: loja.ctx,
        no: loja.arvore.find(n => n.turno === turno), ultima: t === h.turnos.at(-1), versoes: [turno], cadeia: [turno] }));
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const artigos = doc.getElementsByTagName('article');
      assert.equal(artigos.length, 1);
      return artigos[0];
    },
  };
}

const elementos = (el, tag) => Array.from(el.getElementsByTagName(tag));
function visivel(no) {
  if (no.nodeType === 3) return no.data;
  if (no.nodeType !== 1 || no.hasAttribute('hidden') || no.getAttribute('aria-hidden') === 'true') return '';
  const filhos = Array.from(no.childNodes);
  if (no.tagName === 'details' && !no.hasAttribute('open')) {
    const sumario = filhos.find(el => el.tagName === 'summary');
    return sumario ? visivel(sumario) : '';
  }
  // O summary usa spans flex lado a lado (por exemplo, quantidade e badge de falha).
  // Preservar a fronteira entre elementos evita ler “ferramentas1 falha” como uma palavra.
  return filhos.map(visivel).join(' ');
}
function rotulos(artigo) {
  // Ausência equivale a [], inclusive para cartão em espera. Um rótulo explícito de zero falha.
  return Array.from(visivel(artigo).matchAll(/\busou\s+(\d+)\s+ferramentas?\b/gi), m => Number(m[1]));
}
function recibo(ui) {
  return ui.loja.h.turnos.map(({ turno }) => ({
    sessao: ui.loja.id, turno,
    ids: ui.loja.h.chamadas.filter(c => c.turno === turno).map(c => c.call_id),
    rotulos: rotulos(ui.artigo(turno)),
  }));
}

const evento = (type, payload = {}, parent_id = null) => ({ type, payload, parent_id });
const inicio = (id = x) => evento('tool.start', { call_id: id, name: nome, nivel: 1, args: { busca } });
const fim = (ok, campos = {}, id = x) => evento('tool.end', { call_id: id, ok, resumo: motivo, ...campos });
const cartao = evento('approval.ask', { id: 'p-x', call_id: x, ferramenta: 'gravar_arquivo', escolhas: ['negar', 'uma_vez'] });
const escrita = evento('tool.start', { call_id: x, name: 'gravar_arquivo', nivel: 2, args: { caminho: 'fixture.txt' } });
const fechado = evento('turn.end', { reason: 'completed' });
const turno = (...itens) => [evento('turn.start'), ...itens];
function replay(sessao, ...turnos) {
  let seq = 0;
  return turnos.flatMap((itens, i) => itens.map(e => ({
    session_id: sessao, seq: ++seq, ts: 1800000000000 + seq, turn: i + 1, origin: 'servidor', ...e,
  })));
}

// Harness vivo sem ponte ou motor externo. Espião na fronteira real de sessao_ler.
// O único armazenamento em tempo de execução é o estado sintético do harness em /tmp.
async function leitura(acao, args = { busca }) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'onda1-sinais-'));
  const invocacoes = [], instrucoes = [];
  const efeito = { mod, texto };
  const mods = {
    pedido: () => ({}),
    ferramenta: (quando, c) => {
      if (quando !== 'antes' || c.nome !== nome) return {};
      return acao === 'avisar' ? { avisos: [efeito] } : { bloqueio: efeito };
    },
  };
  try {
    const h = criarHarness({ dir, home: dir, soLeitura: true, efeitos: { mods },
      leitura: { [nome]: { roda(a, onde) {
        invocacoes.push(onde.sessao);
        return ler(onde.eventos, a, { sessao: onde.sessao });
      } } },
      motor: async function* ({ mensagens, ferramentas }) {
        instrucoes.push(mensagens.filter(m => m.role === 'system').map(m => m.content).join('\n'));
        if (instrucoes.length === 1) {
          assert.ok(ferramentas.some(f => f.function.name === nome));
          yield { tipo: 'chamada', nome, args: JSON.stringify(args) };
        } else yield { tipo: 'texto', delta: 'Resposta sintética.' };
      },
    });
    const { sessao } = h.novaSessao();
    h.enviar(sessao, busca + ' consulte o histórico próprio do ensaio.');
    await h.espera(sessao);
    const { eventos, projecoes } = h.desde(sessao);
    assert.equal(projecoes.turnos[0].estado, 'completed');
    assert.equal(instrucoes.length, 2);
    return { eventos, sessao, invocacoes, instrucoes, projecoes };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('S-A1 · mesmo gancho antes de sessao_ler, aviso entrega uma vez e bloqueio impede a função', async () => {
  for (const acao of ['avisar', 'bloquear']) {
    const r = await leitura(acao), chamadas = r.projecoes.chamadas;
    assert.equal(chamadas.length, 1);
    const c = chamadas[0];
    assert.deepEqual(r.projecoes.turnos[0].mods, [{ mod, texto, quando: 'antes', acao, call_id: c.call_id }]);
    assert.deepEqual(r.invocacoes, acao === 'avisar' ? [r.sessao] : []);
    assert.deepEqual(r.instrucoes.map(s => s.split(texto).length - 1), acao === 'avisar' ? [0, 1] : [0, 0]);
    if (acao === 'avisar') {
      assert.equal(c.ok, true);
      assert.ok(c.saida.includes(busca));
    } else {
      const recusas = r.eventos.filter(e => e.type === 'tool.refused');
      assert.equal(recusas.length, 1);
      assert.deepEqual([recusas[0].payload.call_id, recusas[0].payload.codigo, c.situacao], [c.call_id, 403, 'recusada']);
      const ui = tela(r.eventos);
      await ui.abrir(r.sessao);
      const artigo = ui.artigo();
      assert.deepEqual({ recusa: /recusad|bloque/i.test(visivel(artigo)), motivo: visivel(artigo).includes(texto), usos: rotulos(artigo) },
        { recusa: true, motivo: true, usos: [] });
    }
  }
});

test('S-A1 · replay do mesmo mod.hook troca exclusivamente payload.acao', async () => {
  const vistos = [];
  for (const acao of ['avisar', 'bloquear']) {
    const gancho = evento('mod.hook', { mod, texto, quando: 'antes', acao, call_id: x, ferramenta: nome });
    const eventos = replay(A, turno(inicio(), gancho));
    const ui = tela(eventos);
    await ui.abrir(A);
    const artigo = ui.artigo(), leituraComum = visivel(artigo);
    vistos.push({ acao, avisoExposto: acao === 'avisar' && (leituraComum.includes(mod) || leituraComum.includes(texto)),
      bloqueioExposto: /bloque|recus/i.test(leituraComum) });
  }
  assert.deepEqual(vistos, [
    { acao: 'avisar', avisoExposto: false, bloqueioExposto: false },
    { acao: 'bloquear', avisoExposto: false, bloqueioExposto: true },
  ]);
});

test('S-A1 · detalhe passivo recolhido e independente da árvore ao reabrir', async () => {
  const { eventos, sessao } = await leitura('avisar');
  for (let abertura = 0; abertura < 2; abertura++) {
    const ui = tela(eventos);
    await ui.abrir(sessao);
    const artigo = ui.artigo();
    const controle = elementos(artigo, '*').find(el => ['summary', 'button'].includes(el.tagName) &&
      (el.getAttribute('aria-label') || el.textContent).trim().toLowerCase() === 'detalhes do turno');
    assert.ok(controle, 'faltou o controle acessível Detalhes do turno');
    assert.ok(visivel(artigo).includes(controle.textContent) && !visivel(artigo).includes(mod));
    const nativo = controle.tagName === 'summary';
    const painel = nativo ? controle.parentNode : artigo.ownerDocument.getElementById(controle.getAttribute('aria-controls'));
    assert.ok(painel, 'o controle precisa dar acesso ao diagnóstico deste turno');
    assert.equal(nativo ? painel.hasAttribute('open') : controle.getAttribute('aria-expanded') !== 'false', false);
    for (const dado of [mod, 'avisar', 'antes']) assert.ok(painel.textContent.includes(dado), dado);
    assert.ok(elementos(painel, 'a').some(a => a.getAttribute('href') === '#/config/mods'));
  }
});

function interno(id, pai = null, result = 'ok') {
  return evento('node.end', { id, name: id, kind: 'interna', result, ms: 1 }, pai);
}
function relacoes(raiz) {
  return raiz.filhos.flatMap(n => [[n.id, n.pai, n.tipo, n.resultado], ...relacoes(n)]);
}
test('S-A2 · cinco descendentes internos, dois níveis de parentesco e falha preservada', async () => {
  const eventos = replay(A, turno(interno('contexto'), interno('janela', 'contexto'), interno('resumo', 'janela', 'falha'),
    interno('memoria', 'contexto'), interno('orcamento'), fechado));
  const ui = tela(eventos);
  await ui.abrir(A);
  const [raiz] = ui.loja.arvore;
  assert.deepEqual(relacoes(raiz), [
    ['contexto', 't1', 'interna', 'ok'], ['janela', 'contexto', 'interna', 'ok'],
    ['resumo', 'janela', 'interna', 'falha'], ['memoria', 'contexto', 'interna', 'ok'], ['orcamento', 't1', 'interna', 'ok'],
  ]);
  assert.deepEqual([raiz.chamadas, raiz.no_falha, raiz.falhas_abaixo], [5, 'resumo', 1]);
  const artigo = ui.artigo();
  assert.ok(elementos(artigo, 'summary').some(s => s.textContent.includes('resumo') && s.getAttribute('class').includes('text-koema-danger')));
  assert.deepEqual(recibo(ui), [{ sessao: A, turno: 1, ids: [], rotulos: [] }]);
});

test('S-A2/A4 · sessao_ler executada mais um nó de contexto, inclusive após reentrega', async () => {
  const r = await leitura('avisar');
  assert.deepEqual(r.invocacoes, [r.sessao]);
  const chamada = r.projecoes.chamadas[0];
  assert.equal(chamada.ok, true);
  const eventos = r.eventos.flatMap(e => e.type === 'turn.end' ? [{ ...e, ...interno('contexto') }, e] : [e])
    .map((e, i) => ({ ...e, seq: i + 1 }));
  const ui = tela(eventos);
  await ui.abrir(r.sessao);
  await ui.reentregar(eventos.filter(e => e.type === 'tool.start' || e.type === 'tool.end'));
  const [raiz] = ui.loja.arvore;
  assert.deepEqual(relacoes(raiz), [[chamada.call_id, 't1', 'interna', 'ok'], ['contexto', 't1', 'interna', 'ok']]);
  assert.equal(raiz.chamadas, 2);
  assert.deepEqual(recibo(ui), [{ sessao: r.sessao, turno: 1, ids: [chamada.call_id], rotulos: [1] }]);
});

test('S-A4 · x bem-sucedida em A/1, pendente em A/2 e B/1, antes e depois da recarga', async () => {
  const pendente = turno(escrita, cartao);
  const sucesso = turno(escrita, evento('approval.ask', { ...cartao.payload, id: 'p-primeiro' }),
    evento('approval.reply', { id: 'p-primeiro', choice: 'uma_vez' }), fim(true, { resumo: 'feito' }), fechado);
  const a = replay(A, sucesso, pendente), b = replay(B, pendente);
  const esperadoA = [{ sessao: A, turno: 1, ids: [x], rotulos: [1] }, { sessao: A, turno: 2, ids: [x], rotulos: [] }];
  const esperadoB = [{ sessao: B, turno: 1, ids: [x], rotulos: [] }];
  const recibos = [];
  for (let carga = 0; carga < 2; carga++) {
    const ui = tela(a, b);
    await ui.abrir(A);
    recibos.push(recibo(ui));
    await ui.reentregar(a.filter(e => e.type.startsWith('tool.')));
    recibos.push(recibo(ui));
    await ui.abrir(B);
    recibos.push(recibo(ui));
    await ui.abrir(A);
    recibos.push(recibo(ui));
  }
  assert.deepEqual(recibos, [esperadoA, esperadoA, esperadoB, esperadoA, esperadoA, esperadoA, esperadoB, esperadoA]);
});

// Vocabulário sintético para o replay com prova. O contrato R2 deixa em aberto a
// codificação no produtor. O teste vivo de falha abaixo também usa seus eventos nativos.
const invocada = (id = x) => evento('tool.invoked', { call_id: id, name: nome });
async function observar(itens) {
  const ui = tela(replay(A, turno(...itens)));
  await ui.abrir(A);
  return { ids: ui.loja.h.chamadas.map(c => c.call_id), usos: rotulos(ui.artigo()),
    estados: ui.loja.arvore[0].filhos.map(n => n.resultado) };
}

test('S-A5 · mesmo tool.end.ok:false e mesmo motivo, só uma falha tem prova de invocação', async () => {
  const final = fim(false);
  const com = await observar([inicio(), invocada(), final, fechado]);
  const legado = await observar([inicio(), final, fechado]);
  assert.deepEqual([com, legado], [
    { ids: [x], usos: [1], estados: ['falha'] }, { ids: [x], usos: [], estados: ['falha'] },
  ]);
});

test('S-A5 · falha da função no produtor e replay legado de sua resposta', async () => {
  const r = await leitura('avisar', { de_seq: -1 });
  assert.deepEqual(r.invocacoes, [r.sessao]);
  const c = r.projecoes.chamadas[0];
  assert.deepEqual([c.ok, c.resumo, c.situacao], [false, motivo, 'falha']);
  const atual = tela(r.eventos);
  await atual.abrir(r.sessao);
  // Mesmos sessão, turno, ID, gancho, argumentos, textos, ms e fim. O leitor antigo
  // só conhece os três eventos de ferramenta e os campos de fim já presentes em R2.
  const eventosAntigos = r.eventos
    .filter(e => !e.type.startsWith('tool.') || ['tool.start', 'tool.end', 'tool.refused'].includes(e.type))
    .map((e, i) => {
      if (e.type !== 'tool.end') return { ...e, seq: i + 1 };
      const { call_id, ok, resumo, saida, ms } = e.payload;
      return { ...e, seq: i + 1, payload: { call_id, ok, resumo, saida, ms } };
    });
  const legado = tela(eventosAntigos);
  await legado.abrir(r.sessao);
  assert.deepEqual([rotulos(atual.artigo()), rotulos(legado.artigo())], [[1], []]);
});

for (const [caso, itens, estado, usos] of [
  ['pendente', [escrita, cartao], 'rodando', []],
  ['aprovada sem desfecho', [escrita, cartao, evento('approval.reply', { id: 'p-x', choice: 'uma_vez' })], 'rodando', []],
  ['negada', [escrita, cartao, evento('approval.reply', { id: 'p-x', choice: 'negar' }), fim(false, { negado: true }), fechado], 'negada', []],
  ['pulada', [inicio(), fim(false, { pulada: true }), fechado], 'pulada', []],
  ['recusa prévia', [inicio(), evento('tool.refused', { call_id: x, codigo: 403, motivo }), fim(false), fechado], 'recusada', []],
  ['mesmo payload em outro tipo de evento', [inicio(), evento('step.end', invocada().payload), fim(false), fechado], 'falha', []],
  ['prova de outro call_id', [inicio(), invocada('y'), fim(false), fechado], 'falha', []],
  ['invocada sem fim da função', [inicio(), invocada(), evento('turn.end', { reason: 'interrupted' })], 'interrompida', []],
  ['interrupção legada', [inicio(), fim(false, { interrompida: true }), evento('turn.end', { reason: 'interrupted' })], 'interrompida', []],
  ['invocada, reinício encerra sem saber o desfecho', [inicio(), invocada(), fim(false, { interrompida: true }),
    evento('turn.end', { reason: 'interrupted', retomada: true })], 'interrompida', []],
  ['interrupção confirmada', [inicio(), invocada(), fim(false, { interrompida: true, desfecho_confirmado: true }),
    evento('turn.end', { reason: 'interrupted' })], 'interrompida', [1]],
]) {
  test('S-A5 · ' + caso, async () => {
    assert.deepEqual(await observar(itens), { ids: [x], usos, estados: [estado] });
  });
}
test('S-A5 · três IDs, sucesso, falha invocada e recusa com o mesmo motivo', async () => {
  const r = await observar([inicio('a'), fim(true, {}, 'a'), inicio('b'), invocada('b'), fim(false, {}, 'b'),
    inicio('c'), evento('tool.refused', { call_id: 'c', codigo: 403, motivo }), fim(false, {}, 'c'), fechado]);
  assert.deepEqual(r, { ids: ['a', 'b', 'c'], usos: [2], estados: ['ok', 'falha', 'recusada'] });
});
