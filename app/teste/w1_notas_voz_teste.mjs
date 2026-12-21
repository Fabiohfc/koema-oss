// W1 · notas de voz em Reuniões: original guardado, resultado editável, busca por texto ou ID, Markdown. Espec: evidencias/retomada-maquina-a/w1-notas/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarNotasVoz, registrarNotasVoz } from '../servidor/notas_voz/notas.mjs';

const status = (n) => (e) => e.status === n;
const REUNIAO = { pasta: 'app-reuniao-1', falas: [{ quem: 'Ana', txt: 'Vamos plantar soja.' }, { quem: 'Bruno', txt: 'Fechamos sexta.' }] };
function montar(extra = {}) {
  const dados = extra.dados ?? fs.mkdtempSync(path.join(os.tmpdir(), 'w1-'));
  let t = 1_795_700_000_000;
  const notas = criarNotasVoz({ dados, agora: () => (t += 1000), lerReuniao: (p) => (p === REUNIAO.pasta ? REUNIAO : p === 'vazia' ? { pasta: 'vazia', falas: [] } : null), ...extra });
  return { dados, notas };
}

test('W1 S1 · criar por texto e por reunião; original guardado; opId idempotente', () => {
  const { notas, dados } = montar();
  const pedido = { opId: randomUUID(), titulo: 'Ideia de campo', original: 'Ver o talhão 3 amanhã.' };
  const a = notas.criar(pedido);
  assert.match(a.id, /^n_[0-9a-f]{16}$/);
  assert.deepEqual([a.original, a.resultado, a.rev, a.origem], ['Ver o talhão 3 amanhã.', 'Ver o talhão 3 amanhã.', 1, null]);
  assert.deepEqual(notas.criar(pedido), a);
  assert.throws(() => notas.criar({ ...pedido, titulo: 'Outro' }), status(409));
  const b = notas.criar({ opId: randomUUID(), titulo: 'Comitê', reuniao: REUNIAO.pasta });
  assert.equal(b.original, 'Ana: Vamos plantar soja.\nBruno: Fechamos sexta.');
  assert.deepEqual(b.origem, { reuniao: REUNIAO.pasta });
  assert.throws(() => notas.criar({ opId: randomUUID(), titulo: 'x', reuniao: 'vazia' }), status(409));
  assert.throws(() => notas.criar({ opId: randomUUID(), titulo: 'x', reuniao: 'nao-existe' }), status(404));
  for (const ruim of [{ titulo: '' }, { titulo: 'x'.repeat(121) }, { original: '' }, { original: 'a', reuniao: REUNIAO.pasta }, { opId: 'x' }]) {
    assert.throws(() => notas.criar({ opId: randomUUID(), titulo: 'ok', original: 'texto', ...ruim }), status(400), JSON.stringify(ruim));
  }
  process.platform !== 'win32' && assert.equal(fs.statSync(path.join(dados, 'notas_voz', 'notas.json')).mode & 0o777, 0o600);
});

test('W1 S1 · editar muda só resultado/título, com revisão; persiste ao reabrir', () => {
  const { notas, dados } = montar();
  const a = notas.criar({ opId: randomUUID(), titulo: 'Nota', original: 'texto cru do ditado' });
  const e = notas.editar({ id: a.id, rev: 1, resultado: 'Texto revisado com ortografia.' });
  assert.deepEqual([e.rev, e.original, e.resultado], [2, 'texto cru do ditado', 'Texto revisado com ortografia.']);
  assert.throws(() => notas.editar({ id: a.id, rev: 1, resultado: 'velha' }), status(409));
  assert.throws(() => notas.editar({ id: a.id, rev: 2, resultado: 'x', original: 'trocar' }), status(400));
  assert.throws(() => notas.editar({ id: 'n_0000000000000000', rev: 1, resultado: 'x' }), status(404));
  const relida = montar({ dados }).notas.ver(a.id);
  assert.deepEqual([relida.rev, relida.original, relida.resultado], [2, 'texto cru do ditado', 'Texto revisado com ortografia.']);
});

test('W1 S1 · busca sem acento por título, original ou resultado; por ID; Markdown; só leitura', () => {
  const { notas, dados } = montar();
  const a = notas.criar({ opId: randomUUID(), titulo: 'Colheita', original: 'milho' });
  notas.editar({ id: a.id, rev: 1, resultado: 'Previsão de colheita em março' });
  notas.criar({ opId: randomUUID(), titulo: 'Outra', original: 'nada a ver' });
  assert.deepEqual(notas.listar({ q: 'MARCO' }).itens.map((x) => x.id), [a.id]);
  assert.equal(notas.listar({ q: '' }).itens.length, 2);
  assert.deepEqual(notas.listar({ q: 'xyz' }).itens, []);
  assert.throws(() => notas.listar({ q: 'x'.repeat(201) }), status(400));
  const md = notas.markdown(a.id);
  assert.equal(md.nome, 'Colheita.md');
  assert.equal(md.texto, '# Colheita\n\n## Resultado\n\nPrevisão de colheita em março\n\n## Original\n\nmilho\n');
  const so = montar({ dados, somenteLeitura: true }).notas;
  assert.equal(so.ver(a.id).id, a.id);
  assert.throws(() => so.criar({ opId: randomUUID(), titulo: 'x', original: 'y' }), status(403));
  assert.throws(() => so.editar({ id: a.id, rev: 2, resultado: 'z' }), status(403));
});

test('W1 · rotas, ponte e tela', () => {
  const l = [], e = [];
  registrarNotasVoz({ leitura: (c) => l.push(c), escrita: (c) => e.push(c) }, montar().notas);
  assert.deepEqual(l, ['/api/k/notas-voz/lista', '/api/k/notas-voz/nota']);
  assert.deepEqual(e, ['/api/k/notas-voz/criar', '/api/k/notas-voz/editar']);
  const ponte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(ponte, /registrarNotasVoz\(ONDA2, NOTAS_VOZ\)/);
  assert.match(ponte, /\/api\/k\/notas-voz\/markdown/);
  const tela = fs.readFileSync(new URL('../src/v2/NotasVoz.tsx', import.meta.url), 'utf8');
  for (const t of ['Notas de voz', 'Nova nota', 'Criar nota desta reunião', 'Salvar resultado', 'Baixar Markdown']) assert.ok(tela.includes(t), t);
});
