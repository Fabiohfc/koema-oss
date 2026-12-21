// N4 · bloco de dobra em Documentos (Notion: expandir e recolher dobra, exibindo/escondendo os filhos).
// Espec: evidencias/retomada-maquina-a/n4-dobra/F3.md.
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

const id = () => crypto.randomUUID();
const dobra = (texto, corpo) => ({ blockId: id(), tipo: 'dobra', texto, corpo });
const repoTemp = () => criarRepositorioDocumentos({ diretorio: fs.mkdtempSync(path.join(os.tmpdir(), 'n4-docs-')), relogio: () => 1_795_700_000_000 });
const status = (n) => (e) => e.status === n;

test('N4 S1 · dobra salva, reabre igual e restaura', () => {
  const repo = repoTemp();
  const { docId } = repo.criar({ opId: id(), titulo: 'Manual', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'Intro' }] });
  const r1 = repo.ler({ docId });
  const d = dobra('Detalhes do plantio', 'Linha um\nLinha dois');
  const r2 = repo.salvar({ opId: id(), docId, baseRev: r1.rev, titulo: r1.titulo, blocos: [...r1.blocos, d] });
  assert.deepEqual(repo.ler({ docId }).blocos[1], d);
  const r3 = repo.salvar({ opId: id(), docId, baseRev: r2.rev, titulo: r1.titulo, blocos: [...r1.blocos, { ...d, corpo: 'Trocado' }] });
  repo.restaurar({ opId: id(), docId, baseRev: r3.rev, alvoRev: r2.rev });
  assert.equal(repo.ler({ docId }).blocos[1].corpo, 'Linha um\nLinha dois');
  repo.fechar();
});

test('N4 S1 · dobra inválida é 400/413 e criar não aceita dobra', () => {
  const repo = repoTemp();
  const { docId } = repo.criar({ opId: id(), titulo: 'x', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'a' }] });
  const r = repo.ler({ docId });
  const salva = (b) => repo.salvar({ opId: id(), docId, baseRev: r.rev, titulo: r.titulo, blocos: [...r.blocos, b] });
  for (const ruim of [
    { blockId: id(), tipo: 'dobra', texto: 'sem corpo' },
    { blockId: id(), tipo: 'dobra', texto: 'duas\nlinhas', corpo: '' },
    { blockId: id(), tipo: 'dobra', texto: 'x', corpo: 3 },
    { blockId: id(), tipo: 'dobra', texto: 'x', corpo: '', aberta: true },
    { blockId: id(), tipo: 'paragrafo', texto: 'x', corpo: 'y' },
    dobra('com\x00nul', 'c'), // NUL no título
    dobra('t', 'com\x00nul'), // NUL no corpo
  ]) assert.throws(() => salva(ruim), status(400), JSON.stringify(ruim));
  // fronteira exata: título + corpo somam 16 KiB (16384 bytes) passa; 16385 = 413
  assert.throws(() => salva(dobra('x', 'y'.repeat(16 * 1024))), status(413));
  assert.throws(() => salva(dobra('é', 'y'.repeat(16 * 1024 - 1))), status(413)); // 16384 caracteres mas 16385 bytes: a soma é em bytes UTF-8
  assert.throws(() => prepararMutacao('criar', { opId: id(), titulo: 'x', blocos: [{ blockId: id(), tipo: 'paragrafo', texto: 'a' }, dobra('t', 'c')] }), status(400));
  assert.doesNotThrow(() => salva(dobra('x', 'y'.repeat(16 * 1024 - 1))));  // por último: salvar avança a revisão (baseRev das tentativas acima)
  repo.fechar();
});

test('N4 S2 · Markdown, PDF e contexto da IA', () => {
  const doc = { docId: id(), rev: 2, titulo: 'Manual', blocos: [dobra('Detalhes <b>', 'Linha *um*\nLinha dois')] };
  const md = markdownDocumento(doc);
  assert.match(md, /<details><summary>Detalhes \\<b\\><\/summary>\n\nLinha \\\*um\\\*  \nLinha dois\n\n<\/details>/);
  const html = htmlDaRevisao(doc);
  assert.match(html, /<section class="dobra"><h3>Detalhes &lt;b&gt;<\/h3><p>Linha \*um\*<\/p><p>Linha dois<\/p><\/section>/);
  assert.equal(contextoDaPagina(doc), 'Detalhes <b>\nLinha *um*\nLinha dois'); // N4 S2: título e corpo DA DOBRA entram; o título DA PÁGINA ('Manual') não entra desde o N2 r4 (N2 S2)
});

test('N4 S3 · tela: Adicionar dobra, aria-expanded, conteúdo só quando aberta, histórico', () => {
  const tela = fs.readFileSync(new URL('../src/v2/criar/Documentos.tsx', import.meta.url), 'utf8');
  assert.match(tela, /Adicionar dobra/);
  assert.match(tela, /b\.tipo === 'dobra' \? <BlocoDobraDocumento b=\{b\} indice=\{i \+ 1\}/);
  const dobraTela = fs.readFileSync(new URL('../src/v2/criar/BlocoDobraDocumento.tsx', import.meta.url), 'utf8');
  assert.match(dobraTela, /aria-expanded=\{aberta\}/);
  assert.match(dobraTela, /useState\(false\)/); // começa recolhida
  assert.match(dobraTela, /hidden=\{!aberta\}/);
  assert.match(dobraTela, /'Conteúdo da dobra ' \+ indice/);
  const hist = fs.readFileSync(new URL('../src/v2/criar/HistoricoDocumento.tsx', import.meta.url), 'utf8');
  assert.match(hist, /dobra: 'Dobra'/);
  assert.match(hist, /\{b\.texto\}<\/p>\{b\.tipo === 'dobra' && <p className="docs-historico-texto">\{b\.corpo\}<\/p>\}/); // histórico: título e corpo
  // fora do seletor de tipo: virar outro tipo perderia o corpo
  assert.match(tela, /seletorVisivel === b\.blockId && b\.tipo !== 'dobra' && (b\.tipo !== '\w+' && )*<div className="docs-tipos"/); // outros tipos (ex.: referência) também ficam fora
  assert.match(tela, /atual\.tipo !== 'dobra' (&& atual\.tipo !== '\w+' )*\? paraTipo\(/);
  // editar título/corpo suja a página; só leitura deixa os dois campos readOnly e o botão de expandir funcionando
  assert.match(tela, /editavel=\{!semEscrita && !ocupado\}\s+mudar=\{novo => \{ setBlocos\(atuais => atuais\.map\(x => x\.blockId === b\.blockId \? novo : x\)\); muda\(\); \}\}/);
  assert.equal((dobraTela.match(/readOnly=\{!editavel\}/g) || []).length, 2);
  assert.match(dobraTela, /onClick=\{\(\) => setAberta\(!aberta\)\}/);
  assert.doesNotMatch(dobraTela.split('onClick={() => setAberta(!aberta)}')[0], /disabled/); // expandir não depende de editável
  assert.match(dobraTela, /aria-label=\{\(aberta \? 'Recolher dobra ' : 'Expandir dobra '\) \+ indice\}/);
});
