// OB5 item 5 parte P · paleta Ctrl K inclui "Verificar o que falta" e alcança seções de Configurações.
// Valida a lógica de busca da paleta sem renderizar React: extrai o array `acoes` e a função de filtro
// diretamente do fonte e prova que os termos de "falta" casam com a ação certa.
// Rodar: node --test teste/paleta_falta_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fonte = readFileSync('src/components/layout/CommandPalette.tsx', 'utf8');

// Extrai o bloco `const acoes: ... = [...]` do fonte (array estático de tuples [slug, label, hints])
const match = fonte.match(/const\s+acoes[^=]*=\s*\[([\s\S]*?)\];/);
assert.ok(match, 'bloco `const acoes` encontrado no fonte da paleta');

// Parse simples: cada entrada é ['slug', 'label', 'hints']
const entradas = [];
const reEntrada = /\['([^']+)',\s*'([^']+)',\s*'([^']+)'\]/g;
let m;
while ((m = reEntrada.exec(match[1])) !== null) entradas.push([m[1], m[2], m[3]]);

const semAcento = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Replica a lógica de filtro da paleta (CommandPalette.tsx linha ~46):
// acoes.filter(([, nome, dicas]) => sem(`${nome} ${dicas}`).includes(t))
const acha = (termo) => {
  const t = semAcento(termo);
  return entradas.filter(([, nome, dicas]) => semAcento(`${nome} ${dicas}`).includes(t));
};

test('paleta tem ação "Verificar o que falta"', () => {
  const falta = entradas.find(([, label]) => label === 'Verificar o que falta');
  assert.ok(falta, 'ação "Verificar o que falta" presente no array acoes');
  assert.equal(falta[0], 'config/contas', 'destino correto: config/contas');
});

test('busca por "falta" encontra a ação', () => {
  const r = acha('falta');
  assert.ok(r.some(([, l]) => l === 'Verificar o que falta'), '"falta" casa com a ação');
});

test('busca por "verificar" encontra a ação', () => {
  const r = acha('verificar');
  assert.ok(r.some(([, l]) => l === 'Verificar o que falta'), '"verificar" casa com a ação');
});

test('busca por "pendencia" encontra a ação', () => {
  const r = acha('pendencia');
  assert.ok(r.some(([, l]) => l === 'Verificar o que falta'), '"pendencia" casa com a ação');
});

test('busca por "bloqueio" encontra a ação', () => {
  const r = acha('bloqueio');
  assert.ok(r.some(([, l]) => l === 'Verificar o que falta'), '"bloqueio" casa com a ação');
});

test('ações existentes continuam funcionando: "adicionar conexão"', () => {
  const r = acha('conexao');
  assert.ok(r.some(([, l]) => l.includes('Adicionar conexão')), 'ação MCP preservada');
});

test('ações existentes continuam funcionando: "entrar numa assinatura"', () => {
  const r = acha('assinatura');
  assert.ok(r.some(([, l]) => l.includes('Entrar')), 'ação contas preservada');
});

// OB5 parte P: as 5 entradas diretas da paleta (adicionar conexão, adicionar habilidade, contas, chave, entrar no Claude) + Personalizar
test('paleta tem ação "Adicionar conexão (MCP)"', () => {
  const r = acha('conexao');
  assert.ok(r.some(([, l]) => l.includes('Adicionar conexão')), '"Adicionar conexão" presente');
});

test('paleta tem ação "Adicionar habilidade"', () => {
  const r = acha('habilidade');
  assert.ok(r.some(([, l]) => l.includes('Adicionar habilidade')), '"Adicionar habilidade" presente');
});

test('paleta tem ação "Contas e chaves"', () => {
  const r = acha('contas');
  assert.ok(r.some(([, l]) => l === 'Contas e chaves'), '"Contas e chaves" presente');
});

test('paleta tem ação "Entrar no Claude"', () => {
  const r = acha('claude');
  assert.ok(r.some(([, l]) => l === 'Entrar no Claude'), '"Entrar no Claude" presente');
});

test('paleta tem ação "Personalizar"', () => {
  const r = acha('personalizar');
  assert.ok(r.some(([, l]) => l === 'Personalizar'), '"Personalizar" presente');
});

test('busca por "chave" encontra "Contas e chaves"', () => {
  const r = acha('chave');
  assert.ok(r.some(([, l]) => l === 'Contas e chaves'), '"chave" casa com Contas e chaves');
});

test('total de ações diretas na paleta é pelo menos 6', () => {
  assert.ok(entradas.length >= 6, `esperava >=6 ações, veio ${entradas.length}`);
});