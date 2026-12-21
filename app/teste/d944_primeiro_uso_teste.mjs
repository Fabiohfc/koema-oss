// D944 · primeiro uso: importação automática das memórias conferidas (uma vez só) e skills da máquina no índice. Casa fictícia.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarImportacaoMemoria } from '../servidor/importacao/rotas_memoria.mjs';
import { criarMemoriaLocal } from '../servidor/identidade/memoria_local.mjs';
import { instalarIndice, leiturasDoPacote, PACOTE } from '../servidor/identidade/identidade.mjs';

// D947: o pacote cresce; conta as skills de verdade em vez de fixar um número
const NO_PACOTE = fs.readdirSync(path.join(PACOTE, 'habilidades')).filter((d) => fs.existsSync(path.join(PACOTE, 'habilidades', d, 'SKILL.md'))).length;

const casaFicticia = () => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'd944-'));
  const escreve = (rel, txt) => { const p = path.join(casa, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); };
  escreve('.claude/CLAUDE.md', '# Preferências\nResponder em português, direto.\n');
  escreve('.gemini/GEMINI.md', '# Gemini\nUsar tabelas curtas.\n');
  escreve('.claude/skills/minha-skill/SKILL.md', '---\nname: minha-skill\ndescription: skill de teste da casa fictícia\n---\ncorpo\n');
  escreve('.koema/skills/outra/SKILL.md', '---\nname: outra\ndescription: skill do lugar novo\n---\ncorpo\n');
  escreve('.claude/skills/sem-capa/LEIAME.md', 'não é skill\n');
  return casa;
};

test('importação automática grava as fontes conferidas, uma vez só, e é desfazível', () => {
  const casa = casaFicticia(), dados = path.join(casa, 'dados');
  const imp = criarImportacaoMemoria({ memoriaLocal: criarMemoriaLocal({ dir: path.join(dados, 'memoria') }), dados, casa, plataforma: 'linux', raizesVarredura: [] });
  const r = imp.importarAutomatico();
  assert.ok(r.importadas >= 2, `esperava >= 2 notas, veio ${r.importadas}`);
  assert.ok(r.fontes.includes('claude_md') && r.fontes.includes('gemini_md'));
  assert.ok(!r.fontes.includes('claude_skills'), 'listagem de skills não vira nota');
  const de_novo = imp.importarAutomatico();
  assert.equal(de_novo.importadas, 0);
  assert.ok(de_novo.ja_feito);
  assert.equal(imp.lotes().filter((l) => l.automatico).length, 1);
});

test('sem memória local (dono) não importa nada', () => {
  const casa = casaFicticia();
  const imp = criarImportacaoMemoria({ memoriaLocal: null, dados: path.join(casa, 'dados'), casa, plataforma: 'linux', raizesVarredura: [] });
  assert.equal(imp.importarAutomatico().importadas, 0);
});

test('índice soma o pacote com as skills da máquina, sem repetir nome', () => {
  const casa = casaFicticia(), destino = path.join(casa, 'dados', 'indice.tsv');
  instalarIndice(destino, undefined, [path.join(casa, '.koema', 'skills'), path.join(casa, '.claude', 'skills'), path.join(casa, 'nao-existe')]);
  const linhas = fs.readFileSync(destino, 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t'));
  const nomes = linhas.map((l) => l[1]);
  assert.equal(linhas.filter((l) => l[2] === 'pacote-inicial').length, NO_PACOTE);
  assert.ok(nomes.includes('minha-skill') && nomes.includes('outra'));
  assert.ok(!nomes.includes('sem-capa'));
  assert.equal(new Set(nomes).size, nomes.length);
  assert.equal(linhas.find((l) => l[1] === 'minha-skill')[2], 'maquina');
});

test('a conversa lista e lê as skills da máquina, dizendo a origem', () => {
  const casa = casaFicticia(), l = leiturasDoPacote(undefined, [path.join(casa, '.claude', 'skills')]);
  const lista = l.habilidades_iniciais.roda();
  assert.equal(lista.find((h) => h.nome === 'minha-skill').origem, 'deste computador');
  assert.equal(lista.filter((h) => h.origem === 'do app').length, NO_PACOTE);
  assert.equal(l.habilidade_inicial_ler.roda({ nome: 'minha-skill' }).passos, 'corpo');
});
