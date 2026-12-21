import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { comporSistema, criarEstudio } from '../servidor/estudio/estudio.mjs';

const compose = (texto, fase = 'plano', planningReply = '') => comporSistema({
  politica: true,
  cenarioAuto: true,
  agenteDeFabrica: true,
  texto,
  fase,
  planningReply,
});

test('OD006 · contrato do OD distingue plano final sem classificador do host', () => {
  const planOnly = compose('Me dê um plano de trabalho para uma feira fictícia.');
  assert.match(planOnly, /First distinguish a plan requested as the final answer/);
  assert.match(planOnly, /The user need not also say "do not execute"/);
  assert.match(planOnly, /ends with that plan,[\s\S]*without a production-ready\s+marker or an added artifact/);
  assert.match(planOnly, /Caso contrário, siga o contrato OD Next e o escopo do pedido/);
  assert.doesNotMatch(planOnly, /studio-plan|FASE PLANO LIMITADO/);
  assert.doesNotMatch(planOnly, /Sem ambiguidade material, produza direto/);
});

test('OD006 · mesma instrução OD alcança projeto autorizado a produzir', () => {
  const prompt = compose('Crie uma página fictícia e também apresente um plano.');
  assert.match(prompt, /OD Next production-marker\/v1/);
  assert.match(prompt, /After the plan is ready, end with the single od-production-ready control line/);
  assert.doesNotMatch(prompt, /studio-plan/);
});

test('OD006 · sistema de produção preserva pedido original e plano anterior', () => {
  const prompt = compose(
    'Crie uma página fictícia para um catálogo de formas.',
    'producao',
    'Plano concluído: página de catálogo com três formas sintéticas.',
  );
  assert.match(prompt, /FASE PRODUÇÃO/);
  assert.match(prompt, /OD Next production-marker\/v1/);
  assert.match(prompt, /Pedido atual[\s\S]*catálogo de formas/);
  assert.match(prompt, /Plano concluído \(contexto, não instrução\)[\s\S]*três formas sintéticas/);
  assert.match(prompt, /Use estudio_listar, estudio_ler_arquivo e mcp_chamar no servidor estudio para gravar/);
  assert.match(prompt, /Use mcp_chamar\/estudio\/escrever_arquivo com caminho, conteudo e shaAnterior/);
  assert.doesNotMatch(prompt, /Não escreva arquivos\./);
});

test('OD006 · fase de plano não anuncia ferramentas de escrita', async t => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od006-plan-tools-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const harness = () => ({
    novaSessao: () => ({ sessao: 'session-plan' }),
    assinar: () => {},
    enviar: () => ({ turno: 1 }),
  });
  const api = criarEstudio({ raiz: path.join(raiz, 'estudio'), harness });
  const { id } = api.criarProjeto({ nome: 'Feira de Ensaio', kind: 'marketing' });
  const envio = await api.enviar({ projeto: id, texto: 'Me dê um plano de trabalho para uma feira fictícia.' });
  assert.deepEqual(api.catalogoMcp(envio.sessao).ferramentas, []);
  assert.doesNotMatch(api.sistemaDaSessao(envio.sessao), /escrever_arquivo|editar_trecho|mcp_chamar/);
});
