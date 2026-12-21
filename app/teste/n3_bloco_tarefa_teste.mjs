// N3 · bloco de tarefa marcável em Documentos (Notion: marcar/desmarcar tarefa dentro da página, persistindo após reabrir).
// Espec: evidencias/retomada-maquina-a/n3-tarefa/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarRepositorioDocumentos, prepararMutacao } from '../servidor/documentos/repositorio.mjs';
import { markdownDocumento } from '../servidor/documentos/rotas.mjs';
import { htmlDaRevisao } from '../servidor/documentos/pdf.mjs';
import { contextoDaPagina } from '../servidor/documentos/ia.mjs';
import { lerMarkdown } from '../src/v2/criar/markdown-local.ts';

const id = () => crypto.randomUUID();
const tarefa = (texto, feita = false) => ({ blockId: id(), tipo: 'tarefa', texto, feita });
const repoTemp = () => criarRepositorioDocumentos({ diretorio: fs.mkdtempSync(path.join(os.tmpdir(), 'n3-docs-')), relogio: () => 1_795_700_000_000 });
const status = (n) => (e) => e.status === n;

test('N3 S1 · marcar, salvar, reabrir e restaurar mantêm o estado da tarefa', () => {
  const repo = repoTemp();
  const t = tarefa('Enviar ata sintética');
  const { docId } = repo.criar({ opId: id(), titulo: 'Lista', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'Antes' }, t] });
  const r1 = repo.ler({ docId });
  assert.deepEqual(r1.blocos[1], t);
  const marcada = { ...t, feita: true };
  const r2 = repo.salvar({ opId: id(), docId, baseRev: r1.rev, titulo: r1.titulo, blocos: [r1.blocos[0], marcada] });
  assert.deepEqual(repo.ler({ docId }).blocos[1], marcada);
  const r3 = repo.salvar({ opId: id(), docId, baseRev: r2.rev, titulo: r1.titulo, blocos: [r1.blocos[0], t] });
  assert.equal(repo.ler({ docId }).blocos[1].feita, false);
  repo.restaurar({ opId: id(), docId, baseRev: r3.rev, alvoRev: r2.rev });
  assert.equal(repo.ler({ docId }).blocos[1].feita, true);
  repo.fechar();
});

test('N3 S1 · bloco tarefa inválido é 400', () => {
  const base = () => ({ opId: id(), titulo: 'x', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'a' }] });
  for (const ruim of [
    { blockId: id(), tipo: 'tarefa', texto: 'sem estado' },
    { blockId: id(), tipo: 'tarefa', texto: 'x', feita: 'sim' },
    { blockId: id(), tipo: 'tarefa', texto: 'duas\nlinhas', feita: false },
    { blockId: id(), tipo: 'tarefa', texto: 'x', feita: false, extra: 1 },
    { blockId: id(), tipo: 'paragrafo', texto: 'x', feita: true },
  ]) {
    const p = base(); p.blocos.push(ruim);
    assert.throws(() => prepararMutacao('criar', p), status(400), JSON.stringify(ruim));
  }
});

test('N3 S2 · Markdown, PDF e contexto da IA', () => {
  const doc = { docId: id(), rev: 2, titulo: 'Lista', blocos: [tarefa('Feita *mesmo*', true), tarefa('Aberta')] };
  const md = markdownDocumento(doc);
  assert.match(md, /^- \[x\] Feita \\\*mesmo\\\*$/m);
  assert.match(md, /^- \[ \] Aberta$/m);
  const html = htmlDaRevisao(doc);
  assert.match(html, /☑ Feita \*mesmo\*/);
  assert.match(html, /☐ Aberta/);
  assert.equal(contextoDaPagina(doc), '- [x] Feita *mesmo*\n- [ ] Aberta'); // rebase sobre N2 r4: o título não entra no contexto (N2 S2)
});

test('N3 S2 · importar Markdown com lista de tarefas', () => {
  const r = lerMarkdown(new TextEncoder().encode('# Plano\n\n- [x] Primeira\n  * [ ] Segunda\n+ [X] Terceira\n- item comum\n'));
  assert.deepEqual(r.blocos, [
    { tipo: 'tarefa', texto: 'Primeira', feita: true },
    { tipo: 'tarefa', texto: 'Segunda', feita: false },
    { tipo: 'tarefa', texto: 'Terceira', feita: true },
    { tipo: 'paragrafo', texto: '- item comum' },
  ]);
  assert.doesNotThrow(() => prepararMutacao('criar', { opId: id(), titulo: r.titulo, blocos: r.blocos.map((b) => ({ blockId: id(), ...b })) }));
});

test('N3 S3 · tela: Tarefa no seletor, caixa acessível, histórico', () => {
  const tela = fs.readFileSync(new URL('../src/v2/criar/Documentos.tsx', import.meta.url), 'utf8');
  assert.match(tela, /tarefa: 'Tarefa'/);
  assert.match(tela, /'Concluir tarefa ' \+ \(i \+ 1\)/);
  const hist = fs.readFileSync(new URL('../src/v2/criar/HistoricoDocumento.tsx', import.meta.url), 'utf8');
  assert.match(hist, /tarefa: 'Tarefa'/);
});
