// Auto-melhoria (D516) · o registro "o que eu melhorei em mim": formato fechado, só acréscimo, estado por projeção, rotas de leitura e de
// inclusão. Tudo em pasta temporária. Rodar: node --test teste/melhorias_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMelhorias, registrar, P, ORIGENS, ESTADOS } from '../servidor/melhorias/registro.mjs';
import { PROTEGIDOS_APP } from '../servidor/melhorias/protegidos.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'melhorias-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
let n = 0;
const mundo = () => { const arquivo = path.join(TMP, `r-${++n}`, 'melhorias', 'registro.jsonl'), rel = { t: Date.parse('2026-11-13T12:00:00Z') }; return { arquivo, rel, M: criarMelhorias({ arquivo, agora: () => (rel.t += 1000) }) }; };
const pega = (fn) => { try { fn(); } catch (e) { return e; } return assert.fail('devia ter recusado'); };
const BOA = { o_que: 'Módulo novo de tela: estúdio de design', por_que: 'O dono pediu uma tela para ver os tokens', antes: 'não existia', depois: 'instalado, desligado',
  nao_medido: 'função nova: sem critério de aceite rodado ainda', desfazer: 'tela Módulos, Desfazer instalação', origem: { tipo: 'forja', ref: 'p-20261113-a1b2c3' } };

test('incluir: grava uma linha no arquivo próprio com o formato fechado; ler devolve o quê, por quê, antes × depois, como desfazer e origem', () => {
  const { M, arquivo } = mundo(), r = M.incluir(BOA);
  assert.match(r.melhoria.id, /^m-20261113-[0-9a-f]{6}$/); assert.equal(r.melhoria.estado, 'feita'); assert.equal(r.melhoria.degrau, 1);
  assert.deepEqual(r.melhoria.medida, { medido: false, motivo: BOA.nao_medido });
  const linhas = fs.readFileSync(arquivo, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(linhas.length, 1); assert.deepEqual(Object.keys(linhas[0]).sort(), ['antes', 'degrau', 'depois', 'desfazer', 'em', 'id', 'medida', 'o_que', 'origem', 'por_que', 'tipo']);
  process.platform !== 'win32' && assert.equal(fs.statSync(arquivo).mode & 0o777, 0o600);
  const medida = M.incluir({ ...BOA, nao_medido: undefined, como_medi: 'teste que falhava e passou a passar', antes: '0 de 3', depois: '3 de 3', origem: { tipo: 'manual' }, degrau: 3 }).melhoria;
  assert.deepEqual(medida.medida, { medido: true, como: 'teste que falhava e passou a passar' }); assert.deepEqual(medida.origem, { tipo: 'manual', ref: null });
  const l = M.listar();
  assert.deepEqual(l.melhorias.map((m) => m.id), [medida.id, r.melhoria.id], 'mais nova primeiro'); assert.equal(l.total, 2); assert.deepEqual(l.por_estado, { feita: 2, desfeita: 0, recusada: 0, barrada: 0 });
  for (const campo of ['o_que', 'por_que', 'antes', 'depois', 'desfazer', 'origem', 'medida']) assert.ok(l.melhorias[0][campo], campo);
  assert.deepEqual(M.listar({ origem: 'forja' }).melhorias.map((m) => m.id), [r.melhoria.id]);
});

test('formato fechado: campo a mais, campo faltando, origem fora da lista, medida de enfeite e segredo são recusados, e nada é gravado', () => {
  const { M, arquivo } = mundo();
  for (const [ruim, re] of [[{ ...BOA, aprovado: true }, /campo fora do formato \(aprovado\)/], [{ ...BOA, o_que: '' }, /o_que/], [{ ...BOA, desfazer: undefined }, /desfazer/], [{ ...BOA, antes: 'x'.repeat(601) }, /antes/],
    [{ ...BOA, origem: { tipo: 'modelo' } }, /origem/], [{ ...BOA, origem: 'forja' }, /origem/], [{ ...BOA, origem: { tipo: 'forja', extra: 1 } }, /origem/], [{ ...BOA, origem: { tipo: 'forja', ref: '../../x y;z' } }, /ref/],
    [{ ...BOA, nao_medido: undefined }, /como_medi.*OU.*nao_medido/], [{ ...BOA, como_medi: 'medi' }, /Um dos dois/], [{ ...BOA, degrau: 4 }, /degrau/],
    [{ ...BOA, por_que: 'a chave é sk-abcdefghijklmnop1234' }, /sem chave nem token/], [null, /pedido inválido/], [[], /pedido inválido/]]) {
    const e = pega(() => M.incluir(ruim)); assert.equal(e.status, 400, JSON.stringify(ruim)?.slice(0, 80)); assert.match(e.message, re);
  }
  assert.equal(fs.existsSync(arquivo), false);
});

test('estado por projeção: desfazer acrescenta uma linha, nunca reescreve a original; linha torta no arquivo não derruba a leitura', () => {
  const { M, arquivo } = mundo(), a = M.incluir(BOA).melhoria, original = fs.readFileSync(arquivo, 'utf8');
  assert.equal(pega(() => M.marcar({ ref: 'p-nao-existe', estado: 'desfeita' })).status, 404); assert.equal(pega(() => M.marcar({ id: a.id, estado: 'aprovada' })).status, 400);
  M.marcar({ ref: BOA.origem.ref, estado: 'desfeita', motivo: 'instalação desfeita na tela' });
  assert.ok(fs.readFileSync(arquivo, 'utf8').startsWith(original), 'a linha da melhoria ficou como estava');
  fs.appendFileSync(arquivo, '{"tipo":"melhoria","id":\n{"tipo":"estado","id":"m-nao-existe","estado":"feita"}\nlixo\n');
  const l = M.listar();
  assert.deepEqual(l.melhorias.map((m) => [m.id, m.estado, m.estado_motivo]), [[a.id, 'desfeita', 'instalação desfeita na tela']]); assert.equal(l.por_estado.desfeita, 1);
  assert.deepEqual(M.listar({ estado: 'feita' }).melhorias, []);
  assert.deepEqual([ORIGENS.includes('forja'), ESTADOS], [true, ['feita', 'desfeita', 'recusada', 'barrada']]);
});

test('rotas: ler é GET; incluir é escrita com token e só aceita origem que é ato do dono; a lista de protegidos sai por leitura', async () => {
  const { M } = mundo(), hosts = new Set(['127.0.0.1:1']), linhas = [], rot = criarRoteador({ token: 'tk-de-teste', hosts, registro: (l) => linhas.push(l) });
  registrar(rot, M);
  assert.deepEqual(rot.rotas(), { leitura: [`${P}/lista`, `${P}/protegidos`], escrita: [`${P}/incluir`] });
  const pede = async (metodo, caminho, corpo, cab = {}) => {
    const req = Object.assign((async function* () { if (corpo) yield JSON.stringify(corpo); })(), { method: metodo, url: caminho, headers: { host: '127.0.0.1:1', ...(corpo ? { origin: 'http://127.0.0.1:1', 'content-type': 'application/json', 'x-koema-token': 'tk-de-teste' } : { 'x-koema-token': 'tk-de-teste' }), ...cab }, socket: {} });
    const res = { status: 0, corpo: null, writeHead(s) { this.status = s; }, end(t) { this.corpo = JSON.parse(t); } };
    await rot.atende(req, res); return res;
  };
  const manual = { ...BOA, origem: { tipo: 'publicacao', ref: 'rodada-10' } };
  assert.equal((await pede('POST', `${P}/incluir`, manual, { 'x-koema-token': 'errado' })).status, 403);
  const forjada = await pede('POST', `${P}/incluir`, BOA);
  assert.equal(forjada.status, 403); assert.match(forjada.corpo.erro, /só se registra origem publicacao ou manual/);
  assert.equal((await pede('POST', `${P}/incluir`, { ...manual, confirmacao: 'sim' })).status, 400, 'o formato é fechado também pela rota');
  const ok = await pede('POST', `${P}/incluir`, manual);
  assert.equal(ok.status, 200); assert.equal(ok.corpo.melhoria.origem.tipo, 'publicacao');
  const l = (await pede('GET', `${P}/lista`)).corpo;
  assert.equal(l.total, 1); assert.equal(l.melhorias[0].o_que, BOA.o_que); assert.deepEqual(l.origens_da_tela, ['publicacao', 'manual']);
  assert.deepEqual((await pede('GET', `${P}/lista?estado=desfeita`)).corpo.melhorias, []);
  assert.deepEqual((await pede('GET', `${P}/protegidos`)).corpo.protegidos, [...PROTEGIDOS_APP]);
});
