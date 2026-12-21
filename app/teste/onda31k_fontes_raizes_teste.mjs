// Onda 31k · "o último X": buscar nas pastas liberadas (reaproveita servidor/onda1/arquivos.mjs), ler só depois de
// confirmação, nunca sozinho, nunca fora da jaula. node --test teste/onda31k_fontes_raizes_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buscarUltimo, lerFonteDaRaiz } from '../servidor/criar/fontes_raizes.mjs';

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'onda31k-fontes-'));
const RAIZ = path.join(BASE, 'work');
fs.mkdirSync(path.join(RAIZ, 'sub'), { recursive: true });
fs.writeFileSync(path.join(RAIZ, 'MR-fpa-setembro.md'), '# MR de setembro\nReceita cresceu 9%.');
fs.writeFileSync(path.join(RAIZ, 'sub', 'MR-fpa-outubro.md'), '# MR de outubro\nReceita cresceu 12%.');
fs.writeFileSync(path.join(RAIZ, 'segredo.env'), 'TOKEN=abc');
// mtime explícito: evita teste instável por resolução de relógio do sistema de arquivos
const dia = (n) => new Date(2026, 0, n);
fs.utimesSync(path.join(RAIZ, 'MR-fpa-setembro.md'), dia(1), dia(1));
fs.utimesSync(path.join(RAIZ, 'sub', 'MR-fpa-outubro.md'), dia(2), dia(2));
const RAIZES = { work: RAIZ };

test('buscarUltimo: acha os dois MRs por nome, mais recente primeiro, sem o .env', () => {
  // outubro foi escrito por último (mtime maior)
  const r = buscarUltimo(RAIZES, 'work', 'mr-fpa');
  assert.equal(r.candidatos.length, 2);
  assert.match(r.candidatos[0].caminho, /outubro/);
  assert.ok(!r.candidatos.some((c) => c.caminho.includes('segredo')));
});

test('buscarUltimo: busca sem resultado volta lista vazia, nunca inventa um arquivo', () => {
  const r = buscarUltimo(RAIZES, 'work', 'nao-existe-isso-aqui');
  assert.deepEqual(r.candidatos, []);
});

test('lerFonteDaRaiz: lê o arquivo confirmado (texto puro) dentro da jaula', async () => {
  const r = await lerFonteDaRaiz(RAIZES, 'work', 'MR-fpa-setembro.md');
  assert.equal(r.ok, true);
  assert.match(r.texto, /Receita cresceu 9%/);
});

test('lerFonteDaRaiz: caminho fora da raiz é recusado, não lido', async () => {
  await assert.rejects(() => lerFonteDaRaiz(RAIZES, 'work', '../../../etc/passwd'), /fora da raiz|caminho inválido/);
});

test('lerFonteDaRaiz: raiz inexistente é recusada', async () => {
  await assert.rejects(() => lerFonteDaRaiz(RAIZES, 'nao-existe', 'x.md'), /raiz não permitida/);
});
