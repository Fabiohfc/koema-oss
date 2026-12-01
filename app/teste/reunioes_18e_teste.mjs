// Onda 18e (P2-14) · Reuniões: um nome só ("fala") com número coerente com a transcrição; "Outros assuntos" por último; hora sem segundos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const fonte = fs.readFileSync(new URL('../src/v2/ReunioesLogica.ts', import.meta.url), 'utf8');
const { agrupaReunioes, horaCurta, falasDe, diaDaSemana, organizaResumo } = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(fonte)).toString('base64'));

test('falas da voz = falas dela na transcrição; sem transcrição, os trechos do áudio, com o mesmo nome', () => {
  const d = { falas: [{ quem: 'Pessoa 1', txt: 'a', hora: '13:00:00' }], pendentes: [] };
  assert.equal(falasDe(d, { chave: 'Pessoa 1', trechos: 3 }), '1 fala');
  assert.equal(falasDe(d, { chave: 'Pessoa 2', trechos: 3 }), 'nenhuma fala na transcrição');
  assert.equal(falasDe({ falas: [] }, { chave: 'Pessoa 1', trechos: 3 }), '3 falas no áudio');
});
test('hora sem segundos; "Outros assuntos" sempre no fim; linha da semana sem mês e ano', () => {
  assert.equal(horaCurta('13:05:22'), '13:05'); assert.equal(horaCurta('9:05'), '9:05');
  const lista = [{ pasta: 'a', titulo: 'conversa solta', inicio: '2026-11-10T12:00:00Z' }, { pasta: 'b', titulo: 'Contrato com cliente', inicio: '2026-11-09T12:00:00Z' }];
  const g = agrupaReunioes(lista, 'assunto'); assert.equal(g.at(-1).titulo, 'Outros assuntos'); assert.ok(g.length >= 2);
  assert.doesNotMatch(diaDaSemana('2026-11-10T12:00:00Z'), /2026|novembro/);
});
test('resumo: "Outros assuntos" depois dos temas', () => {
  const r = organizaResumo('<h2>Resumo</h2><p>Revisão da busca.</p><h2>Riscos</h2><p>Testar em janela estreita.</p>');
  assert.equal(r.topicos.at(-1).titulo, 'Outros assuntos'); assert.ok(r.topicos.length >= 2, JSON.stringify(r.topicos));
});
