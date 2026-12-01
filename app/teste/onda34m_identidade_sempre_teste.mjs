// Onda 34m (achado da auditoria de identidade) · a Koema fala com identidade SEMPRE, com ou sem o kernel do dono.
// `identidadeParaFalar`/`resumoIdentidadeDono` (servidor/identidade/identidade.mjs): com `casaKoema` tendo
// `identity/{PERSONA,CONSTITUICAO,PRINCIPIOS}.md`, lê um resumo condensado (teto igual ao pacote do time); sem isso
// (ou sem `casaKoema`), cai no pacote do time — nunca devolve identidade vazia.
// Rodar: node --test teste/onda34m_identidade_sempre_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { identidadeParaFalar, resumoIdentidadeDono, textoIdentidade, comIdentidade, naAssinatura, TETO_RESUMO_DONO, FORMA_CONVERSA } from '../servidor/identidade/identidade.mjs';

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'onda34m-identidade-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));

const PERSONA = '---\ndate: 2026-01-01\n---\n\n# Voz\n\nSou direta, cumplicidade de sócia, nunca bajulo.';
const CONSTITUICAO = '---\ndate: 2026-01-01\n---\n\n# Constituição\n\nArtigo 1: nenhuma afirmação sem evidência.';
const PRINCIPIOS = `---\ndate: 2026-01-01\n---\n\n## 1. Desafiar, não bajular (dissent obrigatório com alternativa)\n\nFALA_MARCA_DESAFIAR: nunca aceito passivamente.\n\n## 2. Outro item qualquer\n\nirrelevante para a conversa.\n\n## Metaregra: honestidade epistêmica\n\nFALA_MARCA_METAREGRA: declarar incerteza.\n\n### Auto-Calibração de Esforço (Effort Ladder)\n\nFALA_MARCA_EFFORT: calibra esforço pela tarefa.\n`;

function casaComKernel() {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-'));
  const dir = path.join(casa, 'identity');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'PERSONA.md'), PERSONA);
  fs.writeFileSync(path.join(dir, 'CONSTITUICAO.md'), CONSTITUICAO);
  fs.writeFileSync(path.join(dir, 'PRINCIPIOS.md'), PRINCIPIOS);
  return casa;
}

test('com kernel (identity/ existe): devolve resumo da VOZ do dono + o trecho "desafiar, não bajular" de PRINCIPIOS; a seção fora da lista nunca entra', () => {
  const casa = casaComKernel();
  const r = resumoIdentidadeDono(casa);
  assert.ok(r, 'devia devolver algo');
  assert.match(r, /cumplicidade de sócia, nunca bajulo/, 'a voz do dono (persona) entra');
  assert.match(r, /FALA_MARCA_DESAFIAR/, 'a seção "desafiar, não bajular" de principios entra');
  assert.doesNotMatch(r, /irrelevante para a conversa/, '"## 2. Outro item qualquer" não está na lista de seções: nunca entra');
  assert.ok(r.length <= TETO_RESUMO_DONO, `teto respeitado: ${r.length} <= ${TETO_RESUMO_DONO}`);
});

test('seção sem título-irmão entre ela e a próxima listada (subseção aninhada): sai uma vez só, nunca duplicada', () => {
  const r = resumoIdentidadeDono(casaComKernel());
  const vezes = (s, re) => (s.match(re) || []).length;
  assert.equal(vezes(r, /FALA_MARCA_EFFORT/g), 1, 'Effort Ladder (### aninhado sob Metaregra, sem ## entre eles) sai uma vez só');
  assert.equal(vezes(r, /Auto-Calibração de Esforço \(Effort Ladder\)/g), 1);
});

test('teto de tamanho: com documentos bem maiores que o pacote do time, o resumo ainda cabe em TETO_RESUMO_DONO', () => {
  const casa = fs.mkdtempSync(path.join(BASE, 'grande-'));
  const dir = path.join(casa, 'identity'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'PERSONA.md'), 'x'.repeat(20000));
  fs.writeFileSync(path.join(dir, 'CONSTITUICAO.md'), 'y'.repeat(20000));
  fs.writeFileSync(path.join(dir, 'PRINCIPIOS.md'), `## 1. Desafiar, não bajular (dissent obrigatório com alternativa)\n\n${'z'.repeat(20000)}\n\n## 2. outro\n`);
  const r = resumoIdentidadeDono(casa);
  assert.ok(r.length <= TETO_RESUMO_DONO, `${r.length} <= ${TETO_RESUMO_DONO}`);
});

test('sem frontmatter (capa) no texto final: a data/tags do YAML não vazam para a conversa', () => {
  const r = resumoIdentidadeDono(casaComKernel());
  assert.doesNotMatch(r, /date: 2026-01-01/);
});

test('`identidadeParaFalar` com kernel usa o resumo do dono (não o pacote do time)', () => {
  const casa = casaComKernel();
  const r = identidadeParaFalar({ casaKoema: casa });
  assert.match(r, /cumplicidade de sócia/);
  assert.notEqual(r, textoIdentidade(), 'não é o pacote do time');
});

test('sem kernel (casaKoema null) ou pasta identity/ ausente: cai no pacote do time, nunca vazio', () => {
  // 18/11: a forma de conversa vem na frente; o resto é o pacote do time, inteiro
  const sem = identidadeParaFalar({ casaKoema: null });
  assert.match(sem, /Continue até entregar todos os itens solicitados e verificar o resultado no fluxo normal de uso/);
  assert.ok(sem.startsWith(FORMA_CONVERSA) && sem.endsWith(textoIdentidade().replace(/\s+—\s+/g, ', ')), 'forma de conversa + pacote do time');
  const casaSemIdentity = fs.mkdtempSync(path.join(BASE, 'sem-identity-'));
  assert.equal(resumoIdentidadeDono(casaSemIdentity), null, 'sem os arquivos, devolve null (não finge)');
  assert.ok(identidadeParaFalar({ casaKoema: casaSemIdentity }).endsWith(textoIdentidade().replace(/\s+—\s+/g, ', ')), 'e quem chama cai no pacote do time');
});

test('o pedido enviado ao MOTOR LOCAL contém a identidade — com kernel (resumo do dono) e sem kernel (pacote do time)', async () => {
  const motorEco = async function* (a) { yield a.mensagens[0].content; };
  const casa = casaComKernel();
  const comDono = comIdentidade(motorEco, { identidade: () => identidadeParaFalar({ casaKoema: casa }) });
  let texto = ''; for await (const p of comDono({ mensagens: [{ role: 'system', content: 'regras do harness' }] })) texto += p;
  assert.match(texto, /cumplicidade de sócia/, 'com kernel: a mensagem ao motor local carrega o resumo do dono');
  assert.match(texto, /regras do harness/, 'o texto operacional do harness continua junto');

  const semDono = comIdentidade(motorEco, { identidade: () => identidadeParaFalar({ casaKoema: null }) });
  let texto2 = ''; for await (const p of semDono({ mensagens: [{ role: 'system', content: 'regras do harness' }] })) texto2 += p;
  assert.match(texto2, /Sou a Koema/, 'sem kernel: a mensagem ao motor local carrega o pacote do time');
});

test('o pedido enviado à ASSINATURA contém a identidade — com kernel e sem kernel', () => {
  const casa = casaComKernel();
  const comDono = naAssinatura({ mensagens: [{ role: 'user', content: 'oi' }] }, identidadeParaFalar({ casaKoema: casa }));
  assert.match(comDono.mensagens[0].content, /cumplicidade de sócia/);
  assert.match(comDono.mensagens[0].content, /oi$/);

  const semDono = naAssinatura({ mensagens: [{ role: 'user', content: 'oi' }] }, identidadeParaFalar({ casaKoema: null }));
  assert.match(semDono.mensagens[0].content, /Sou a Koema/);
});
