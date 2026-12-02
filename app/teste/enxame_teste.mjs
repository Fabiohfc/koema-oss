import { createServer } from 'node:http';
import { once } from 'node:events';
import { setImmediate as tick } from 'node:timers/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarEnxame, registrarEnxame } from '../servidor/assinaturas/enxame.mjs';
import { criarRoteador, recusa } from '../servidor/onda2/comum.mjs';
import { criarAssinaturas, trava } from '../servidor/assinaturas/assinaturas.mjs';
import { lancadoresDoEnxame } from '../servidor/assinaturas/enxame_lancadores.mjs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fabricaFalso } from './_programa_falso.mjs';

const CONTAS = ['claude-8', 'codex-conta2', 'codex-kotas'];
const listar = () => CONTAS.map(id => ({ id, nome: id, estado: 'desconhecido', modelo: 'modelo-de-ensaio' }));
const modo = 'map-reduce';
const missoes = (n = 3) => ({ publico: true, modo, clones: Array.from({ length: n }, (_, i) => ({ id: `c-${i + 1}`, fatia: `Fatia ${i + 1}`, briefing: `PETUNIA-${i + 1}-EXCLUSIVO` })) });
const relatorio = (id, campos = {}) => JSON.stringify({
  clone_id: id, mode: modo, assigned_lens_or_shard: 'fatia', status: 'succeeded',
  summary: 'Resposta sintética', key_findings: [],
  verification: { method: 'static_analysis', passed: true, details: 'Alegação somente' },
  traps_encountered: [], recommended_next_action: 'Conferir', ...campos,
});

function bancada({ contas = listar, ativas = () => [], executar, ...opts } = {}) {
  const chamadas = [];
  const f = criarEnxame({ listar: contas, ativas, trava, ...opts, executar: executar ?? ((conta, { texto, sinal }) => {
    const id = texto.match(/"clone_id":"(c-\d+)"/)?.[1];
    return new Promise((ok) => {
      const fim = (texto = relatorio(id)) => ok({ estado: 'fim', texto });
      chamadas.push({ conta, texto, sinal, fim });
      sinal.addEventListener('abort', () => ok({ estado: 'cancelada' }), { once: true });
    });
  }) });
  return { f, chamadas };
}

async function ate(f, mensagem) {
  for (let i = 0; i < 40; i++) {
    if (f()) return;
    await tick();
  }
  assert.ok(f(), mensagem);
}

test('três contas em paralelo, um briefing por clone, quarta missão espera a vaga', async () => {
  const { f, chamadas } = bancada();
  const { lote } = f.iniciar(missoes(4));
  await ate(() => chamadas.length === 3, 'três chamadas simultâneas');
  assert.equal(f.estado().rodando, 3);
  assert.equal(f.estado().na_fila, 1);
  assert.deepEqual(chamadas.map(c => c.conta), CONTAS);
  for (const [i, c] of chamadas.entries()) {
    assert.ok(c.texto.includes(`PETUNIA-${i + 1}-EXCLUSIVO`));
    for (const outro of [1, 2, 3, 4].filter(x => x !== i + 1)) assert.ok(!c.texto.includes(`PETUNIA-${outro}-EXCLUSIVO`));
  }
  chamadas[0].fim();
  await ate(() => chamadas.length === 4, 'vaga volta ao fim do clone');
  assert.equal(chamadas[3].conta, CONTAS[0]);
  for (const c of chamadas.slice(1)) c.fim();
  await ate(() => f.estado().lotes[0].estado === 'fim');
  const e = f.estado();
  assert.equal(e.lotes[0].lote, lote);
  assert.equal(e.lotes[0].clones.filter(x => x.estado === 'fim').length, 4);
  assert.equal(e.lotes[0].clones[0].relatorio.clone_id, 'c-1');
  assert.ok(!JSON.stringify(e).includes('PETUNIA'));
  assert.ok(e.contas.every(a => a.cota_restante === null));
});

test('conta ocupada e corrida de início aguardam sem reenvio de uma inferência', async () => {
  const chamadas = [], atividade = [{ assinatura: CONTAS[0] }];
  const { f } = bancada({ contas: () => listar().slice(0, 1), ativas: () => atividade, esperaMs: 5,
    executar: async (conta, { texto }) => {
      chamadas.push(conta);
      if (chamadas.length === 1) recusa(409, 'ocupada', { ocupacao_assinatura: true });
      assert.ok(texto.includes('PETUNIA-1-EXCLUSIVO'));
      return { estado: 'fim', texto: relatorio('c-1') };
    },
  });
  f.iniciar(missoes(1));
  await tick();
  assert.equal(chamadas.length, 0);
  assert.equal(f.estado().na_fila, 1);
  atividade.length = 0;
  await new Promise(ok => setTimeout(ok, 40));
  assert.deepEqual(chamadas, [CONTAS[0], CONTAS[0]]);
  assert.equal(f.estado().lotes[0].clones[0].estado, 'fim');
  assert.equal(f.estado().contas[0].saude, 'disponivel');
});

test('sem classificação ou com conversa/briefing confidencial, lote inteiro barrado antes de fechar conta', async () => {
  let leu = 0;
  const { f, chamadas } = bancada({
    contas: () => { leu++; return listar(); },
    trava: c => trava(c, c.conversa === 'marcada' ? ['marca_servidor'] : []),
  });
  assert.throws(() => f.iniciar({ ...missoes(), publico: false }), e => e.status === 403);
  assert.throws(() => f.iniciar({ ...missoes(), conversa: 'marcada' }), e => e.status === 403);
  const m = missoes();
  m.clones[1].briefing = 'business plan reservado';
  assert.throws(() => f.iniciar(m), e => e.status === 403);
  assert.throws(() => f.iniciar({ ...missoes(), modelo: 'solicitado' }), e => e.status === 400);
  await tick();
  assert.equal(leu, 0);
  assert.deepEqual(chamadas, []);
});

test('cancelamento aborta os ativos do lote sem iniciar pendentes', async () => {
  const { f, chamadas } = bancada();
  const { lote } = f.iniciar(missoes(4));
  await ate(() => chamadas.length === 3);
  const outro = f.iniciar(missoes(1));
  f.cancelar({ lote });
  assert.ok(chamadas.every(c => c.sinal.aborted));
  await ate(() => chamadas.length === 4);
  assert.equal(chamadas[3].sinal.aborted, false);
  chamadas[3].fim();
  await ate(() => f.estado().lotes[0].estado === 'fim');
  const { lotes } = f.estado();
  assert.equal(lotes.find(l => l.lote === lote).estado, 'cancelado');
  assert.ok(lotes.find(l => l.lote === lote).clones.every(c => c.estado === 'cancelado'));
  assert.equal(lotes.find(l => l.lote === outro.lote).estado, 'fim');
});

test('relatório inconsistente falha, e cota observada desabilita apenas a conta sem retry', async () => {
  const chamadas = [];
  const { f } = bancada({ executar: async (conta, { texto }) => {
    chamadas.push(conta);
    const id = texto.match(/"clone_id":"(c-\d+)"/)?.[1];
    if (conta === CONTAS[0]) return { estado: 'erro', bloqueio: 'limite', texto: 'NAO REVELAR ERRO BRUTO' };
    if (conta === CONTAS[1]) return { estado: 'fim', texto: relatorio('id-mentiroso') };
    return { estado: 'fim', texto: relatorio(id) };
  } });
  f.iniciar(missoes());
  await ate(() => f.estado().lotes[0].estado === 'com_falhas');
  assert.deepEqual(chamadas, CONTAS);
  assert.equal(f.estado().contas.find(a => a.id === CONTAS[0]).saude, 'limite');
  assert.equal(f.estado().lotes[0].clones[1].motivo, 'Relatório inválido.');
  assert.ok(!JSON.stringify(f.estado()).includes('NAO REVELAR'));
  f.iniciar(missoes(1));
  await ate(() => chamadas.length === 4);
  assert.notEqual(chamadas[3], CONTAS[0]);
});

test('conta ausente termina lote sem simular execução', async () => {
  const { f, chamadas } = bancada({ contas: () => [] });
  f.iniciar(missoes(1));
  await ate(() => f.estado().lotes[0].estado === 'com_falhas');
  assert.deepEqual(chamadas, []);
  assert.equal(f.estado().lotes[0].clones[0].motivo, 'Nenhuma conta disponível.');
});

test('rotas reais usam Host, Origin e token do roteador nativo', async t => {
  const { f, chamadas } = bancada({ contas: () => listar().slice(0, 1) });
  const hosts = new Set();
  const roteador = criarRoteador({ token: 'token-de-ensaio', hosts });
  registrarEnxame(roteador, f);
  const server = createServer((req, res) => { void roteador.atende(req, res); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const host = `127.0.0.1:${server.address().port}`, origin = `http://${host}`;
  hosts.add(host);
  const enc = '/api/k/a/enxame';
  const headers = { origin, 'x-koema-token': 'token-de-ensaio', 'content-type': 'application/json' };
  const post = (acao, dado, h = headers) => fetch(`${origin}${enc}/${acao}`, { method: 'POST', headers: h, body: JSON.stringify(dado) });
  assert.equal((await fetch(`${origin}${enc}/estado`)).status, 403);
  assert.equal((await post('iniciar', missoes(), { ...headers, origin: 'https://example.invalid' })).status, 403);
  assert.equal(chamadas.length, 0);
  const r = await post('iniciar', missoes(1));
  assert.equal(r.status, 200);
  const { lote } = await r.json();
  await ate(() => chamadas.length === 1);
  chamadas[0].fim();
  await ate(() => f.estado().lotes[0].estado === 'fim');
  const estado = await fetch(`${origin}${enc}/estado`, { headers });
  assert.equal(estado.status, 200);
  assert.equal((await estado.json()).lotes[0].lote, lote);
  assert.equal((await post('cancelar', { lote })).status, 409);
});

test('executor compartilhado inicia três processos pelas contas dedicadas, sem lançar a conta principal', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'k-enxame-f0-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = path.join(dir, 'casa'), bin = path.join(dir, 'bin'), rastro = path.join(dir, 'rastro.jsonl');
  mkdirSync(home);
  mkdirSync(bin);
  const programa = String.raw`
    const fs = require('node:fs'), path = require('node:path');
    const id = path.basename(__filename).replace(/\.exe$/i, ''), args = process.argv.slice(2);
    // Mesmo filtro do adaptador real. Pipe do spawn do Node é um socket no Linux.
    if (id === 'koema-kotas' && !fs.fstatSync(0).isFIFO() && !fs.fstatSync(0).isFile()) {
      console.log('Resposta sem briefing, pois stdin não foi lido.');
      process.exit(0);
    }
    let entrada = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', p => entrada += p);
    process.stdin.on('end', () => {
      const m = entrada.match(/"clone_id":"(c-\d+)"/);
      const login = process.env.CODEX_HOME || null;
      fs.appendFileSync(RASTRO, JSON.stringify({ id, args, login, clone: m?.[1], iniciou: Date.now() }) + '\n');
      setTimeout(() => {
        const rel = { clone_id: m?.[1], mode: 'map-reduce', assigned_lens_or_shard: 'fatia', status: 'succeeded', summary: 'Resposta sintética',
          key_findings: [], verification: { method: 'unverified', passed: false, details: 'Retorno da bancada' },
          traps_encountered: [], recommended_next_action: 'Conferir' };
        const resultado = JSON.stringify(rel);
        console.log(id === 'claude-8' ? JSON.stringify({ type: 'result', result: resultado }) : resultado);
        fs.appendFileSync(RASTRO, JSON.stringify({ id, terminou: Date.now() }) + '\n');
      }, 300);
    });
  `.replaceAll('RASTRO', JSON.stringify(rastro));
  const grava = await fabricaFalso(programa, { mode: 0o700 }); // POSIX: #!node; Windows: .exe de verdade
  for (const id of ['claude', 'claude-8', 'codex', 'koema-kotas']) grava(path.join(bin, id));
  const lancadoresEnxame = lancadoresDoEnxame({ home, binFalso: bin });
  const assinaturas = criarAssinaturas({ lancadores: [], lancadoresEnxame, home, base: path.join(dir, 'pedidos') });
  t.after(() => assinaturas.encerrarTudo());
  const f = criarEnxame({ listar: assinaturas.contasEnxame, ativas: assinaturas.ocupacao,
    executar: assinaturas.executarEnxame, trava: assinaturas.trava });
  assert.deepEqual(assinaturas.contasEnxame().map(x => x.id), CONTAS);
  f.iniciar(missoes());
  const fim = Date.now() + 3000;
  while (f.estado().lotes[0].estado === 'andando' && Date.now() < fim) await new Promise(ok => setTimeout(ok, 15));
  assert.equal(f.estado().lotes[0].estado, 'fim');
  const eventos = readFileSync(rastro, 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(eventos.filter(x => x.iniciou).map(x => x.id).sort(), ['claude-8', 'codex', 'koema-kotas']);
  assert.deepEqual(eventos.filter(x => x.iniciou).map(x => x.clone).sort(), ['c-1', 'c-2', 'c-3']);
  assert.ok(Math.max(...eventos.filter(x => x.iniciou).map(x => x.iniciou)) < Math.min(...eventos.filter(x => x.terminou).map(x => x.terminou)));
  const codex = eventos.find(x => x.id === 'codex');
  assert.equal(codex.login, path.join(home, '.codex-conta2'));
  for (const flag of ['--ignore-user-config', '--ephemeral', 'read-only', 'shell_tool', 'unified_exec', 'plugins']) assert.ok(codex.args.includes(flag));
  assert.ok(eventos.find(x => x.id === 'claude-8').args.includes('claude-opus-5-5'));
  assert.equal(eventos.find(x => x.id === 'koema-kotas').args[0], 'pesado');
  assert.ok(eventos.find(x => x.id === 'koema-kotas').args.every(x => !x.includes('PETUNIA-')));
});
