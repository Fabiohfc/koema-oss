import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { comporSistema, criarEstudio, registrarEstudio } from '../servidor/estudio/estudio.mjs';
import { criarMemoriaEstudio } from '../servidor/estudio/od/memoria.mjs';

const assets = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../servidor/estudio/od',
);
const memoryBody = '### Profile\n\n- Locale / Language: Português de Ensaio\n\n'
  + '### Verified rules\n\n- **Paleta sintética** — Usar azul de ensaio.';

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'od029-memory-'));
  const sent = [];
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const api = criarEstudio({
    raiz: path.join(temp, 'dados'),
    assets,
    harness: () => ({
      novaSessao: () => ({ sessao: `s-${sent.length}` }),
      enviar: (sessao, texto) => {
        sent.push({ sessao, texto, prompt: api.sistemaDaSessao(sessao) });
        return { sessao, turno: sent.length };
      },
      desde: () => ({ eventos: [] }),
    }),
  });
  return { api, sent, temp };
}

test('OD029 · od-next-prompt-recipe insere memória no contexto instruction', () => {
  const prompt = comporSistema({
    politica: true,
    cenarioAuto: true,
    agenteDeFabrica: true,
    kind: 'prototype',
    texto: 'Criar protótipo sintético.',
    memoria: memoryBody,
  });
  assert.match(prompt, /<od-next-context kind="instruction" name="personal-memory">/);
  assert.ok(prompt.includes(memoryBody));
});

test('OD029 · od-next-prompt-recipe omite contexto de memória em branco', () => {
  const prompt = comporSistema({
    politica: true,
    cenarioAuto: true,
    agenteDeFabrica: true,
    kind: 'prototype',
    texto: 'Criar protótipo sintético.',
    memoria: '  \n ',
  });
  assert.doesNotMatch(prompt, /name="personal-memory"/);
});

test('OD029 · memória gravada na tela de um projeto aparece no envio de outro', async t => {
  const { api, sent } = fixture(t);
  const origem = api.criarProjeto({ nome: 'Projeto Sintético A', kind: 'document' });
  const destino = api.criarProjeto({ nome: 'Projeto Sintético B', kind: 'document' });
  const writes = {};
  registrarEstudio({
    leitura: () => {},
    escrita: (route, handler) => { writes[route] = handler; },
  }, api);
  writes['/api/k/estudio/projeto']({
    acao: 'memoria/entrada/salvar',
    projeto: origem.id,
    item: {
      nome: 'Regra azul de ensaio', tipo: 'rule',
      texto: 'Usar azul de ensaio.',
    },
  });
  await api.enviar({ projeto: destino.id, texto: 'Pedido sintético um.' });
  assert.match(sent[0].prompt, /Usar azul de ensaio/);
});

test('OD029 · configuração enabled e profileEnabled controla o corpo do perfil', async t => {
  const { api, sent } = fixture(t);
  const project = api.criarProjeto({ nome: 'Projeto Sintético', kind: 'document' });
  api.salvarEntradaMemoria(project.id, {
    nome: 'Idioma de ensaio', tipo: 'profile',
    texto: '- Locale / Language: Português de ensaio.',
  });
  api.configurarMemoria(project.id, { profileEnabled: false });
  await api.enviar({ projeto: project.id, texto: 'Primeiro pedido.' });
  assert.doesNotMatch(sent[0].prompt, /Português de ensaio/);
  api.configurarMemoria(project.id, { profileEnabled: true, enabled: false });
  await api.enviar({ projeto: project.id, texto: 'Segundo pedido.' });
  assert.doesNotMatch(sent[1].prompt, /Português de ensaio/);
  api.configurarMemoria(project.id, { enabled: true });
  await api.enviar({ projeto: project.id, texto: 'Terceiro pedido.' });
  assert.match(sent[2].prompt, /Português de ensaio/);
});

test('OD029 · cada envio recompõe o store e falha de composição é best-effort', async t => {
  const { api, sent, temp } = fixture(t);
  const project = api.criarProjeto({ nome: 'Projeto Sintético', kind: 'document' });
  const profileDir = path.join(temp, 'dados', 'memoria-perfil');
  const memory = criarMemoriaEstudio();
  memory.salvarEntrada(profileDir, {
    name: 'Regra sintética', description: 'Versão um.', type: 'rule', body: 'Versão um.',
  });
  await api.enviar({ projeto: project.id, texto: 'Primeiro pedido.' });
  memory.salvarEntrada(profileDir, {
    name: 'Regra sintética', description: 'Versão dois.', type: 'rule', body: 'Versão dois.',
  });
  await api.enviar({ projeto: project.id, texto: 'Segundo pedido.' });
  assert.match(sent[0].prompt, /Versão um/);
  assert.match(sent[1].prompt, /Versão dois/);
  fs.writeFileSync(path.join(profileDir, '.estudio-memory-config.json'), '{ inválido');
  await api.enviar({ projeto: project.id, texto: 'Terceiro pedido.' });
  assert.equal(sent[2].texto, 'Terceiro pedido.');
  assert.doesNotMatch(sent[2].prompt, /Versão dois/);
});

test('OD029 · índice aceita somente links de ids OD válidos com sufixo .md', t => {
  const { temp } = fixture(t);
  const profileDir = path.join(temp, 'dados', 'memoria-perfil');
  fs.mkdirSync(profileDir, { recursive: true });
  const memory = criarMemoriaEstudio();
  const entry = memory.salvarEntrada(profileDir, {
    name: 'Índice válido', description: '', type: 'rule', body: 'Marcador válido.',
  });
  const indexPath = path.join(profileDir, '.estudio-memory-index.md');
  fs.writeFileSync(indexPath, `- [válido](${entry.id}.md)\n`);
  assert.match(memory.comporCorpo(profileDir), /Marcador válido/);
  fs.writeFileSync(indexPath, [
    `- [sem extensão](${entry.id})`,
    `- [hífen](id-invalido.md)`,
    `- [caminho](../${entry.id}.md)`,
  ].join('\n'));
  assert.doesNotMatch(memory.comporCorpo(profileDir), /Marcador válido/);
});
