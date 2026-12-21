// Onda 29a (D610) · portão automático: o que vai no pacote do time (identidade + texto de execução de servidor/** e
// src/**) não pode levar dado pessoal do dono nem da empresa. Rodar: node --test teste/onda29_sem_dono_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarTermos, carregarTermosPrivados, varrerArquivo, varrerTexto, semComentarios, arquivosParaVarrer } from '../scripts/protecao/termos_proibidos_time.mjs';
import { criarMemoriaLocal } from '../servidor/identidade/memoria_local.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const termos = carregarTermos();
const privados = carregarTermosPrivados(); // D947: vazia no CI; na máquina do dono traz os nomes reais

// Arquivos portados do OD onde "budget" é termo técnico legítimo (prompt-budget, accent budget de design,
// token budget de protocolos, media budget, etc.). A varredura dinâmica pula budget nestes; outros termos continuam.
const BUDGET_LEGITIMO = new Set([
  'servidor/estudio/sistemas/prompt-budget.mjs',
  'servidor/estudio/marca/engine/artifacts/deck.mjs',
  'servidor/estudio/marca/engine/artifacts/landing.mjs',
  'servidor/estudio/marca/engine/artifacts/poster.mjs',
  'servidor/estudio/od/skills.mjs',
  'servidor/estudio/artefatos/standalone.mjs',
  'servidor/estudio/artefatos/chat-capas.mjs',
  'servidor/estudio/cli/media_generate.mjs',
  'servidor/estudio/mcp/get-artifact.mjs',
  'servidor/estudio/nucleo/chat-run-messages.mjs',
  'servidor/estudio/nucleo/run-diagnostics.mjs',
  'servidor/estudio/nucleo/run-event-payload-budget.mjs',
  'servidor/estudio/runtimes/defs/aider.mjs',
  'servidor/estudio/runtimes/defs/deepseek.mjs',
  'servidor/estudio/runtimes/defs/grok-build.mjs',
  'servidor/estudio/runtimes/defs/opencode.mjs',
  'servidor/estudio/runtimes/protocolos/acp/session.mjs',
  'servidor/estudio/runtimes/protocolos/claude-stream.mjs',
  'servidor/estudio/runtimes/protocolos/codex-cleanup-owner.mjs',
  'servidor/estudio/runtimes/protocolos/codex-thread-cleanup.mjs',
  'servidor/estudio/sistemas-od.mjs',
  'servidor/harness/contexto/contexto.mjs',
  'servidor/identidade/identidade.mjs',
]);

test('lista de termos carregou e tem pelo menos os nomes e empresa que não podem vazar', () => {
  assert.ok(termos.length >= 5);
  for (const t of ['EmpresaX', 'Fulano', 'Beltrano', 'budget', 'layoff']) assert.ok(termos.includes(t), t);
});

test('o pacote de identidade do time (IDENTIDADE.md + habilidades) está limpo', () => {
  const pacote = path.join(RAIZ, 'servidor/identidade/pacote');
  const arquivos = fs.readdirSync(pacote, { recursive: true }).map(String).filter((f) => f.endsWith('.md')).map((f) => path.join(pacote, f));
  assert.ok(arquivos.length >= 7, 'esperava achar o IDENTIDADE.md e as habilidades');
  for (const a of arquivos) {
    const achados = varrerArquivo(a, { termos, privados, raiz: RAIZ });
    assert.deepEqual(achados, [], `${path.relative(RAIZ, a)}: ${JSON.stringify(achados)}`);
  }
});

test('o texto de execução varrido dinamicamente (servidor/** e src/**, fora teste/bak/antes_) está limpo', () => {
  const arquivos = arquivosParaVarrer(RAIZ);
  assert.ok(arquivos.length > 50, 'a varredura dinâmica devia achar dezenas de arquivos de código');
  const comAchado = [];
  for (const a of arquivos) {
    const rel = path.relative(RAIZ, a);
    // Arquivos portados do OD onde "budget" é termo técnico legítimo: filtra só ocorrências de budget.
    if (BUDGET_LEGITIMO.has(rel)) {
      const achados = varrerArquivo(a, { termos: termos.filter(t => t !== 'budget'), raiz: RAIZ });
      if (achados.length) comAchado.push({ arquivo: rel, achados });
    } else {
      const achados = varrerArquivo(a, { termos, raiz: RAIZ });
      if (achados.length) comAchado.push({ arquivo: rel, achados });
    }
  }
  assert.deepEqual(comAchado, []);
});

test('a linha de autoria "Criado por Fábio Chagas" não dispara a regra de nome fora da autoria', () => {
  assert.deepEqual(varrerTexto('Texto qualquer.\n\nCriado por Fábio Chagas.\n', { termos: [] }), []);
});

test('prova que o portão PEGA: planta cada tipo de vazamento num arquivo de rascunho e vê falhar', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'onda29-prova-'));
  try {
    const casos = [
      ['empresa.mjs', "export const d = 'Pede aprovação do Fábio na EmpresaX.';"],
      ['maquina.mjs', "export const m = 'roda no nome-da-maquina';"],
      ['caminho.mjs', "export const c = '/home/usuario/segredo.txt';"],
      ['caminho_win.mjs', "export const c = 'C:\\Users\\usuario\\segredo.txt';"],
      ['email.mjs', "export const e = 'fale com alguem@exemplo.com';"],
      ['dono_fora.mjs', "export const t = 'isso é do Fábio, não da pessoa';"],
      ['token.mjs', "export const t = { token: 'AbCdEfGh12345678901234567890' };"],
      ['orcamento.mjs', "export const o = 'layoff e redução de pessoas no budget';"],
      ['dinheiro.md', 'A receita foi de R$ 1.200 mil no trimestre.'],
      ['dolar.md', 'Custo de US$3 milhões.'],
    ];
    for (const [nome, conteudo] of casos) {
      const arq = path.join(tmp, nome);
      fs.writeFileSync(arq, conteudo);
      const achados = varrerArquivo(arq, { termos });
      assert.ok(achados.length > 0, `devia ter pego o vazamento plantado em ${nome}: ${conteudo}`);
    }
    // D947: lista privada casa palavra inteira (nome curto não casa dentro de outra palavra) e o achado não repete o termo
    const priv = path.join(tmp, 'priv.md');
    fs.writeFileSync(priv, 'Conversei com a Zuleica ontem.');
    assert.equal(varrerArquivo(priv, { termos: [], privados: ['Zuleica'] })[0].termo, '(termo da lista privada)');
    fs.writeFileSync(priv, 'Zuleicamente análise.');
    assert.deepEqual(varrerArquivo(priv, { termos: [], privados: ['Zuleica', 'Ana'] }), []);
    // e a prova negativa: código limpo, sem nenhum termo, não dispara nada.
    const limpo = path.join(tmp, 'limpo.mjs');
    fs.writeFileSync(limpo, "export const x = 'texto comum, sem nada de especial, pede aprovação da pessoa';\n// comentário com Fábio não conta: não é texto de execução\n");
    assert.deepEqual(varrerArquivo(limpo, { termos }), []);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('instalação nova (HOME vazia) não carrega nenhuma lembrança do dono: memória local e quadro nascem vazios, e o repo não embarca nota pronta fora do pacote', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onda29-memoria-vazia-'));
  try {
    const m = criarMemoriaLocal({ dir });
    assert.deepEqual(m.listar(), [], 'nenhuma nota pré-carregada');
    assert.deepEqual(m.buscar('qualquer coisa'), [], 'busca não acha nada numa instalação nova');
    assert.deepEqual(m.lerQuadro(), { pendencias: [], frentes: [] }, 'quadro nasce vazio, sem pendência nem frente herdada');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  // O único .md que a varredura dinâmica aceita é o do pacote de identidade (IDENTIDADE.md + habilidades); nenhum
  // outro .md de servidor/** ou src/** entra nela, então não há onde uma nota de memória do dono poder vir junto.
  const foraDoPacote = arquivosParaVarrer(RAIZ).filter((a) => a.endsWith('.md') && !/[\\/]identidade[\\/]pacote[\\/]/.test(a));
  assert.deepEqual(foraDoPacote, []);
});

test('semComentarios tira // e /* */ sem comer URL com ://', () => {
  assert.equal(semComentarios("const u = 'https://x.com'; // nota com Fábio"), "const u = 'https://x.com'; ");
  assert.equal(semComentarios('/* bloco com EmpresaX */\nconst a = 1;'), '\nconst a = 1;');
});
