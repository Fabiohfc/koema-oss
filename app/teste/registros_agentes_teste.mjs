import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lerRegistroAgente } from '../servidor/importacao/registros_agentes.mjs';
import { lerCodex, importarParaHarness } from '../servidor/importacao/importador.mjs';
import { lerFonte } from '../servidor/importacao/leitor_notas.mjs';
import { criarImportacaoMemoria } from '../servidor/importacao/rotas_memoria.mjs';
import { criarMemoriaLocal } from '../servidor/identidade/memoria_local.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { abrirConfirmacao, liberarConfirmacao } from '../servidor/onda2/comum.mjs';

function preparar(contexto) {
  const casa = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'koema-registros-')));
  contexto.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const gravar = (relativo, linhas) => {
    const arquivo = path.join(casa, relativo); fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, typeof linhas === 'string' ? linhas : linhas.map(linha => JSON.stringify(linha)).join('\n'));
    return arquivo;
  };
  return { casa, gravar };
}
function tokenPara(fn, corpo) {
  try { fn(corpo); assert.fail('deveria exigir confirmação'); }
  catch (erro) {
    assert.equal(erro.status, 428);
    abrirConfirmacao(erro.extra.pedido);
    return liberarConfirmacao(erro.extra.pedido).token;
  }
}

test('Codex JSONL atual: não duplica event_msg, não importa raciocínio e preserva respostas consecutivas', contexto => {
  const { casa, gravar } = preparar(contexto);
  const arquivo = gravar('.codex-padrao/sessions/2026/11/24/rollout.jsonl', [
    { type: 'session_meta', payload: { id: 'original', timestamp: '2026-11-24T00:00:00Z' } },
    { type: 'event_msg', payload: { type: 'user_message', message: 'Pergunta original' } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Pergunta original' }] } },
    { type: 'response_item', payload: { type: 'reasoning', summary: [{ text: 'não importar raciocínio' }] } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Primeira resposta' }] } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Complemento da resposta' }] } },
  ]);
  const registro = lerRegistroAgente(arquivo);
  assert.deepEqual(registro.mensagens.map(mensagem => mensagem.content), ['Pergunta original', 'Primeira resposta', 'Complemento da resposta']);
  const sessoes = lerCodex(path.join(casa, '.codex-padrao/sessions'));
  assert.equal(sessoes.length, 1);
  const harness = criarHarness({ home: casa, raiz: casa, dir: path.join(casa, 'harness'), sincronizadas: { pastas: [], falhas: [] }, motor: async function* () {} });
  const importada = importarParaHarness(harness, sessoes[0]);
  assert.deepEqual(harness.desde(importada.sessao).projecoes.mensagens.map(mensagem => mensagem.texto), registro.mensagens.map(mensagem => mensagem.content));
  assert.equal(importarParaHarness(harness, sessoes[0]).ja_estava, true);
});

test('registro longo vira partes completas com proveniência; linha inválida não é escondida', contexto => {
  const { gravar } = preparar(contexto);
  const texto = 'Dado sintético preservado. '.repeat(4000);
  const arquivo = gravar('.claude/projects/demo/registro.jsonl', [{ type: 'user', message: { content: texto } }]);
  const fonte = { id: 'registro', programa: 'Claude Code', tipo: 'registro_agente', caminho: arquivo };
  const notas = lerFonte(fonte);
  assert.ok(notas.length > 1);
  assert.equal(notas.map(nota => nota.conteudo.split('\n\n').slice(1).join('\n\n')).join(''), texto);
  fs.appendFileSync(arquivo, '\n{"quebrado":');
  assert.throws(() => lerFonte(fonte), /linha.*inválida/);
});

test('nota Markdown que aponta para outro arquivo por link não é importada', contexto => {
  const { casa, gravar } = preparar(contexto);
  const segredo = gravar('.ssh/id_rsa', 'SEGREDO_SINTETICO');
  const caminho = path.join(casa, 'MEMORY.md');
  fs.symlinkSync(segredo, caminho);
  assert.deepEqual(lerFonte({ id: 'nota', programa: 'Memória', tipo: 'arquivo_unico', caminho }), []);
});

test('varredura e importação passam por autorizações separadas; lote alterado pede nova confirmação', async contexto => {
  const { casa, gravar } = preparar(contexto);
  const arquivo = gravar('projeto/AGENTS.md', '# Nota\nPreferência de apresentação: usar tabelas curtas.');
  const dados = path.join(casa, 'app');
  const memoriaLocal = criarMemoriaLocal({ dir: path.join(dados, 'memoria') });
  const importacao = criarImportacaoMemoria({ casa, dados, memoriaLocal, raizesVarredura: [{ id: 'teste', caminho: path.join(casa, 'projeto') }] });
  const procura = { raizes: ['teste'] };
  const confirmacao = tokenPara(importacao.buscarNoComputador, procura);
  assert.equal(importacao.varredura().status, 'nao_iniciada');
  importacao.buscarNoComputador({ ...procura, confirmacao });
  await importacao.esperarVarredura();
  const fonte = importacao.mapa().find(item => item.descoberto);
  assert.ok(fonte);
  const pedido = { fontes: [fonte.id] };
  assert.equal(importacao.previa(pedido).aceitas, 1);
  const tokenImportar = tokenPara(importacao.importar, pedido);
  fs.writeFileSync(arquivo, '# Nota\nPreferência de apresentação: usar diagramas simples.');
  assert.throws(() => importacao.importar({ ...pedido, confirmacao: tokenImportar }), /confirmação não bate/);
  const novo = tokenPara(importacao.importar, pedido);
  assert.equal(importacao.importar({ ...pedido, confirmacao: novo }).importadas, 1);
  assert.ok(memoriaLocal.listar().some(nota => nota.texto.includes('diagramas simples')));
});
