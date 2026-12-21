// CAL1 · limites do tipo de evento local que o aceite congelado não cobre: teto de 24, arquivo corrompido não é sobrescrito,
// permissões privadas, texto com controle recusado, id malformado = 404 e as rotas registradas no roteador de escrita.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarTiposEvento, registrarTiposEvento, LIMITE_TIPOS } from '../servidor/reservas/tipos.mjs';

const casa = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cal1-teste-'));
const status = (n) => (e) => e.status === n;
const novo = (extra = {}) => ({ opId: randomUUID(), titulo: 'Tipo sintético', duracao: 30, encontro: 'online', ...extra });

test('CAL1 · teto de tipos e arquivo privado', () => {
  const d = casa(), t = criarTiposEvento({ dados: d });
  for (let i = 0; i < LIMITE_TIPOS; i++) t.criar(novo({ titulo: `Tipo ${i}` }));
  assert.throws(() => t.criar(novo()), status(409));
  assert.equal(t.listar().length, LIMITE_TIPOS);
  process.platform !== 'win32' && assert.equal(fs.statSync(path.join(d, 'reservas', 'tipos.json')).mode & 0o777, 0o600);
  process.platform !== 'win32' && assert.equal(fs.statSync(path.join(d, 'reservas')).mode & 0o777, 0o700);
  assert.deepEqual(fs.readdirSync(path.join(d, 'reservas')), ['tipos.json']); // nenhum temporário sobra
});

test('CAL1 · arquivo corrompido ou grande demais: recusa sem sobrescrever', () => {
  const d = casa(), arq = path.join(d, 'reservas', 'tipos.json');
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  for (const bruto of ['{nao json', JSON.stringify({ versao: 1, tipos: [{ id: 'x' }] }), JSON.stringify({ versao: 2, tipos: [] }), 'x'.repeat(70 * 1024)]) {
    fs.writeFileSync(arq, bruto);
    const t = criarTiposEvento({ dados: d });
    assert.throws(() => t.listar(), status(503));
    assert.throws(() => t.criar(novo()), status(503));
    assert.equal(fs.readFileSync(arq, 'utf8'), bruto);
  }
});

test('CAL1 · entradas recusadas antes de gravar', () => {
  const d = casa(), t = criarTiposEvento({ dados: d });
  // valores exatos da linha de aceite (título vazio, 2 min, 26 min); as fronteiras 5 e 240 passam no fim deste teste
  for (const ruim of [{ titulo: 'linha\nquebrada' }, { titulo: 'x'.repeat(81) }, { duracao: 245 }, { duracao: '25' }, { duracao: 0 }, { titulo: '' }, { titulo: '   ' }, { duracao: 2 }, { duracao: 26 }, { duracao: 4 }, { encontro: 'toString' }, { opId: 'nao-uuid' }]) {
    assert.throws(() => t.criar(novo(ruim)), status(400), JSON.stringify(ruim));
  }
  assert.equal(fs.existsSync(path.join(d, 'reservas')), false);
  for (const id of [undefined, '', '../x', 't_123', 'T_0000000000000000']) assert.throws(() => t.ver(id), status(404));
  assert.throws(() => t.estado({ id: 't_0000000000000000', rev: 1, ativo: true }), status(404));
  assert.throws(() => t.estado({ id: 't_0000000000000000', rev: 1, ativo: 'sim' }), status(400));
  for (const duracao of [5, 240]) assert.equal(t.criar(novo({ duracao })).duracao, duracao); // fronteiras aceitas
});

test('CAL1 · rotas no roteador de escrita', () => {
  const leituras = [], escritas = [];
  registrarTiposEvento({ leitura: (c) => leituras.push(c), escrita: (c) => escritas.push(c) }, criarTiposEvento({ dados: casa() }));
  assert.deepEqual(leituras, ['/api/k/reservas/tipos', '/api/k/reservas/tipo']);
  assert.deepEqual(escritas, ['/api/k/reservas/tipos/criar', '/api/k/reservas/tipos/estado']);
  const ponte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(ponte, /registrarTiposEvento\(ONDA2, criarTiposEvento\(\{ dados: DADOS, somenteLeitura: SO_LEITURA \}\)\)/);
  // F4c Inkling: o botão não palpita o teto antes de a lista carregar
  assert.match(fs.readFileSync(new URL('../src/v2/TiposEvento.tsx', import.meta.url), 'utf8'), /disabled=\{ocupado \|\| !l\.dado \|\| tipos\.length >= l\.dado\.limite\}/);
  assert.match(ponte, /\|reservas\|/);
});

// F4 CAL1 (Inkling AJUSTAR 570a0d1c): a matriz do aceite também dentro da suíte, e a repetição depois de ativar.
test('CAL1 · matriz do aceite: rascunho 404, ativar, só leitura 403, restart, outro perfil 404, revisão velha 409, desativar', () => {
  const d = casa(), outro = casa(), t = criarTiposEvento({ dados: d });
  const pedido = novo({ titulo: 'Consulta da amostra', duracao: 25, encontro: 'presencial' });
  const r = t.criar(pedido);
  assert.throws(() => t.ver(r.id), (e) => e.status === 404 && !String(e.message).includes('Consulta da amostra')); // rascunho: 404 sem o título
  assert.deepEqual(t.estado({ id: r.id, rev: 1, ativo: true }), { id: r.id, rev: 2, ativo: true });
  const repeticao = t.criar(pedido);
  assert.deepEqual([repeticao.id, repeticao.rev, repeticao.ativo], [r.id, 2, true]);
  const so = criarTiposEvento({ dados: d, somenteLeitura: true });
  assert.deepEqual(so.ver(r.id), { id: r.id, rev: 2, titulo: 'Consulta da amostra', duracao: 25, encontro: 'presencial' });
  assert.throws(() => so.estado({ id: r.id, rev: 2, ativo: false }), status(403));
  assert.throws(() => so.criar(novo()), status(403));
  assert.deepEqual(criarTiposEvento({ dados: d }).ver(r.id), { id: r.id, rev: 2, titulo: 'Consulta da amostra', duracao: 25, encontro: 'presencial' }); // "restart": nova instância sobre o mesmo arquivo, mesmo ID e dados
  assert.throws(() => criarTiposEvento({ dados: outro }).ver(r.id), status(404));
  assert.throws(() => t.estado({ id: r.id, rev: 1, ativo: false }), status(409));
  t.estado({ id: r.id, rev: 2, ativo: false });
  assert.throws(() => so.ver(r.id), status(404));
});
