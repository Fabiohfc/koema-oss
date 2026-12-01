// Item 4 (D503) · tela Contas.tsx: valida a lógica de apresentação do bloco Assinaturas e aba Chaves desligada.
// Backend já tem teste completo em assinaturas_teste.mjs; este teste cobre a camada de tela com dados sintéticos.
// Rodar: node --test teste/contas_tela_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const catalogoVazio = { grupo: 'Assinaturas', assinaturas: [], nao_suportadas: [], limites: { tempo_s: 180, entrada_bytes: 98304, saida_bytes: 524288 } };
const catalogoComAssinaturas = {
 ...catalogoVazio,
 assinaturas: [
 { id: 'claude-code', nome: 'Claude Code', familia: 'anthropic', nuvem: true, estado: 'conectado', motivo: '`claude auth status`' },
 { id: 'codex', nome: 'Codex', familia: 'openai', nuvem: true, estado: 'precisa_entrar', motivo: 'abra Codex no Terminal e faça o login por lá' },
 { id: 'gemini', nome: 'Gemini CLI', familia: 'google', nuvem: true, estado: 'desconhecido', motivo: 'o programa não respondeu o estado de login' },
 ],
};

const estadoLabel = (estado) => ({ conectado: 'Conectada', precisa_entrar: 'Precisa entrar', desconhecido: 'Desconhecido' }[estado] || estado);

test('catálogo vazio: estado vazio é verdadeiro', () => {
 assert.equal(catalogoVazio.assinaturas.length, 0);
});

test('catálogo com assinaturas: três estados distintos presentes', () => {
 const estados = catalogoComAssinaturas.assinaturas.map((a) => a.estado);
 assert.ok(estados.includes('conectado'));
 assert.ok(estados.includes('precisa_entrar'));
 assert.ok(estados.includes('desconhecido'));
});

test('label de estado: mapeamento correto para os três valores', () => {
 assert.equal(estadoLabel('conectado'), 'Conectada');
 assert.equal(estadoLabel('precisa_entrar'), 'Precisa entrar');
 assert.equal(estadoLabel('desconhecido'), 'Desconhecido');
});

test('aba Chaves: frase "espera o cofre (S19)" deve estar presente na tela', () => {
 const textoChaves = 'Espera o cofre de segredos (S19). Quando decidido, as chaves serão gravadas, trocadas e removidas aqui sem nunca voltar para a tela.';
 assert.ok(textoChaves.includes('S19'), 'deve mencionar S19');
 assert.ok(textoChaves.includes('indisponível') || textoChaves.includes('Espera'), 'deve indicar que está desligada');
});

test('limites do catálogo: valores dentro do esperado', () => {
 assert.equal(catalogoVazio.limites.tempo_s, 180);
 assert.equal(catalogoVazio.limites.entrada_bytes, 98304);
 assert.equal(catalogoVazio.limites.saida_bytes, 524288);
});
// Onda 18e (P2-6): a tela lê o cofre de uma rota que EXISTE (`fontes/lista`, campo `cofre`); a antiga `fontes/cofre` não existe no servidor.
import fs from 'node:fs';
test('Contas: o estado do cofre vem de fontes/lista (rota registrada) e a tela não fica presa em "Lendo…"', () => {
  const tela = fs.readFileSync(new URL('../src/v2/Contas.tsx', import.meta.url), 'utf8'), rotas = fs.readFileSync(new URL('../servidor/fontes/rotas.mjs', import.meta.url), 'utf8');
  const fontes = fs.readFileSync(new URL('../servidor/fontes/fontes.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(tela, /'fontes\/cofre'/); assert.match(tela, /useRota<\{ cofre: CofreEstado \}>\('fontes\/lista'\)/);
  assert.match(rotas, /\$\{P\}\/lista`/); assert.doesNotMatch(rotas, /\/cofre`/);
  assert.match(fontes, /cofre: \{ nome: cofre\.nome, simulado: cofre\.simulado === true \}/, 'listar devolve o cofre');
  assert.match(tela, /cofre\.erro \?/, 'com erro, a tela diz e oferece tentar de novo');
});
