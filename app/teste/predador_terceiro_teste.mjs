// Onda 30p (D619) · "Predador (ideia sem alvo de terceiro pula o portão de licença)". Decisão aprovada pelo Fábio depois do uso real:
// o portão de licença (nível 0/1/2/3/PARA + "por quê") só existe quando o caso TEM alvo de terceiro (arquivo, pasta, link, app, peça
// da Koema). Ideia pura (só texto escrito pela pessoa) segue direto para o plano. A decisão é do SERVIDOR, pela origem de cada item
// (o tipo que o reconhecedor deu), nunca por um campo que a pessoa marca; na dúvida (ideia que cola um link ou um trecho de código de
// terceiro) CONTA como alvo de terceiro. Rodar: node --test teste/predador_terceiro_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarPredador } from './_predador_fixture.mjs';
import { itemTemAlvoDeTerceiro, temAlvoDeTerceiro, nivelProposto } from '../servidor/predador/predador.mjs';
import { criarReconhecedor } from '../servidor/predador/reconhecer.mjs';
import { clica } from './_confirmacao.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'predador-terceiro-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const LANC = [{ id: 'claude', nome: 'Claude Code', instalado: true }, { id: 'claude-local', nome: 'Claude Code · modelo local', instalado: true }];
let serie = 0;
function ambiente() {
  const base = path.join(TMP, `a-${++serie}`), casa = path.join(base, 'casa'), raiz = path.join(base, 'area', 'predador'), relogio = { agora: Date.parse('2026-11-17T09:00:00Z') };
  fs.mkdirSync(path.join(base, 'area'), { recursive: true }); fs.mkdirSync(casa);
  return { base, casa, raiz, relogio, P: criarPredador({ raiz, chave: crypto.randomBytes(32), home: casa, agora: () => relogio.agora, sincronizadas: { pastas: [], falhas: [] }, lancadores: () => LANC, copia: async () => ({ ok: true, resumo: 'limpo' }), propor: async () => ({ ok: true }) }) };
}
async function confirma(fn, corpo) {
  let token;
  try { await fn(corpo); } catch (e) { assert.equal(e.status, 428, e.message); token = clica(e.extra); }
  assert.ok(token, 'a ação devia pedir confirmação na tela');
  return fn({ ...corpo, confirmacao: token });
}
async function recusaCom(fn, status, re) {
  try { await fn(); } catch (e) { assert.equal(e.status, status, `esperava ${status}, veio ${e.status}: ${e.message}`); if (re) assert.match(e.message, re); return e; }
  assert.fail(`devia recusar com ${status}`);
}
const REPO = path.join(TMP, 'repo-mit'); fs.mkdirSync(REPO, { recursive: true });
fs.writeFileSync(path.join(REPO, 'LICENSE-MIT'), 'MIT'); fs.writeFileSync(path.join(REPO, 'src.js'), 'x');
const SEM_LICENCA = path.join(TMP, 'repo-sem-licenca'); fs.mkdirSync(SEM_LICENCA, { recursive: true }); fs.writeFileSync(path.join(SEM_LICENCA, 'main.py'), 'print(1)');

// ---- 1. a função pura: a régua de "tem alvo de terceiro", linha a linha ------------------------------------------------------------

test('itemTemAlvoDeTerceiro: ideia pura não tem alvo de terceiro; qualquer outro tipo tem', () => {
  assert.equal(itemTemAlvoDeTerceiro('ideia', 'uma fila com teto e recusa explicada'), false);
  for (const tipo of ['binario_app', 'repositorio', 'site_servico', 'extensao', 'skill_prompt', 'documento', 'video_artigo', 'koema'])
    assert.equal(itemTemAlvoDeTerceiro(tipo, 'qualquer texto'), true, `tipo ${tipo} é sempre alvo de terceiro`);
});

test('itemTemAlvoDeTerceiro: tentativa de burlar — ideia em texto que cola um link ou um trecho de código conta como alvo de terceiro', () => {
  // (a) link NO MEIO do texto (não é o texto inteiro, senão o reconhecedor já classificaria como site/repositório): na dúvida, pede o portão.
  assert.equal(itemTemAlvoDeTerceiro('ideia', 'quero algo parecido com https://github.com/alguem/projeto, mas mais simples'), true);
  assert.equal(itemTemAlvoDeTerceiro('ideia', 'vi isso num link http://exemplo.test/pagina e quero igual'), true);
  // (b) trecho de código colado (bloco de crases), mesmo sem link
  assert.equal(itemTemAlvoDeTerceiro('ideia', 'faça igual a isto:\n```\nfunction fila() { return []; }\n```'), true);
  // (c) cabeçalho de copyright/licença colado junto com a ideia
  assert.equal(itemTemAlvoDeTerceiro('ideia', 'Copyright 2024 Alguem Inc. Licensed under the MIT License. quero uma fila assim'), true);
  assert.equal(itemTemAlvoDeTerceiro('ideia', 'SPDX-License-Identifier: GPL-3.0; quero algo parecido'), true);
  // controle: ideia comprida e sem nenhum sinal continua sem alvo de terceiro
  assert.equal(itemTemAlvoDeTerceiro('ideia', 'uma fila de pedidos com teto, recusa explicada e métrica de fila cheia, para o app nunca travar em silêncio'), false);
});

test('temAlvoDeTerceiro: basta UM item com alvo de terceiro para o caso inteiro valer o portão', () => {
  assert.equal(temAlvoDeTerceiro([{ tipo: 'ideia', texto: 'ideia 1' }, { tipo: 'ideia', texto: 'ideia 2' }]), false);
  assert.equal(temAlvoDeTerceiro([{ tipo: 'ideia', texto: 'ideia 1' }, { tipo: 'repositorio', texto: null }]), true);
  assert.equal(temAlvoDeTerceiro([]), false, 'lista vazia: nada de terceiro (recusado em outro lugar por falta de alvo)');
});

// ---- 2. proposta de nível (item 2): o que dá para propor com o que já foi lido por fora -------------------------------------------

test('nivelProposto: sem item nenhum propõe caixa-preta; com licença conhecida propõe pelo que viu; sem achar, propõe cauteloso', () => {
  assert.match(nivelProposto([]).porque, /caixa-preta/); assert.equal(nivelProposto([]).nivel, 1);
  const mit = nivelProposto([{ licenca: { nivel_provavel: 0, texto: 'o nome do arquivo indica licença permissiva' } }]);
  assert.equal(mit.nivel, 0); assert.match(mit.porque, /permissiva/);
  const semLicenca = nivelProposto([{ licenca: { nivel_provavel: null, texto: 'não achei' } }]);
  assert.equal(semLicenca.nivel, 1); assert.match(semLicenca.porque, /Não achei a licença/);
  // dois itens, um conhecido (nível 0) e outro desconhecido: a proposta fica no mais cauteloso visto
  const misto = nivelProposto([{ licenca: { nivel_provavel: 0, texto: 'MIT' } }, { licenca: { nivel_provavel: null, texto: 'não achei' } }]);
  assert.equal(misto.nivel, 1);
  for (const r of [mit, semLicenca, misto]) assert.ok(r.porque.length >= 20, 'motivo gerado pela Koema sempre tem tamanho de sobra para o registro');
});

// ---- 3. ponta a ponta no servidor: os dois lados --------------------------------------------------------------------------------

test('ideia pura (só texto): pula o portão de licença — sem nível, sem NIVEL.md, direto para "plano"; aprova sem registrar nível', async () => {
  const a = ambiente();
  const aberto = a.P.abrir({ itens: [{ texto: 'Uma fila de pedidos com teto e recusa explicada, para o app nunca estourar em silêncio.' }] });
  assert.equal(aberto.caso.tipo, 'ideia'); assert.equal(aberto.caso.tem_alvo_terceiro, false); assert.equal(aberto.caso.passo, 'plano'); assert.equal(aberto.caso.nivel, null);
  assert.ok(!fs.existsSync(path.join(aberto.caso.dir, 'NIVEL.md')), 'NIVEL.md nunca é escrito quando não há portão');
  const lida = await a.P.caso(aberto.caso.id);
  assert.equal(lida.nivel_proposto, null, 'sem alvo de terceiro, não existe proposta de nível (não se aplica)');
  assert.deepEqual(lida.linha_do_tempo[1], { n: 2, passo: 'Plano de estudo', portao: 'plano', estado: 'esperando_voce', quando: null, falta: 'sua aprovação' });
  // aprova direto, sem chamar a rota de nível nenhuma vez
  const ok = await confirma(a.P.planoAprovar, { caso: aberto.caso.id });
  assert.equal(ok.caso.plano.aprovado, true); assert.equal(ok.caso.passo, 'pronto_para_despachar');
});

test('ideia que cola um link de terceiro no meio do texto: o portão de licença volta a valer (na dúvida, pede o portão)', async () => {
  const a = ambiente();
  const aberto = a.P.abrir({ itens: [{ texto: 'quero algo parecido com https://github.com/alguem/projeto, mas mais simples e em português' }] });
  assert.equal(aberto.caso.tipo, 'ideia', 'o reconhecedor ainda vê "ideia": o link está no meio do texto, não é o texto inteiro');
  assert.equal(aberto.caso.tem_alvo_terceiro, true); assert.equal(aberto.caso.passo, 'licenca');
  await recusaCom(() => a.P.planoAprovar({ caso: aberto.caso.id }), 409, /portão de licença/);
  const lida = await a.P.caso(aberto.caso.id);
  assert.ok(lida.nivel_proposto, 'com alvo de terceiro e sem nível ainda, a Koema propõe um');
  assert.equal(lida.nivel_proposto.nivel, 1, 'sem licença nenhuma lida por fora, a proposta é cautelosa (caixa-preta)');
});

test('ideia que cola um trecho de código entre crases: também conta como alvo de terceiro', async () => {
  const a = ambiente();
  const aberto = a.P.abrir({ itens: [{ texto: 'faço assim:\n```\nfunction fila() { return []; }\n```\né parecido com o que eu quero' }] });
  assert.equal(aberto.caso.tem_alvo_terceiro, true); assert.equal(aberto.caso.passo, 'licenca');
});

test('alvo de terceiro de verdade (repositório com licença declarada): a Koema propõe o nível pela licença lida; confirmar sem mudar nada registra', async () => {
  const a = ambiente(), reconhecer = criarReconhecedor({ home: a.casa });
  const r = reconhecer({ caminho: REPO });
  assert.equal(r.licenca.nivel_provavel, 0, 'controle: o repositório-isca tem LICENSE-MIT, o reconhecedor já vê a licença por fora');
  const aberto = a.P.abrir({ itens: [{ caminho: REPO }] });
  assert.equal(aberto.caso.tem_alvo_terceiro, true); assert.equal(aberto.caso.passo, 'licenca');
  const antes = await a.P.caso(aberto.caso.id);
  assert.equal(antes.nivel_proposto.nivel, 0); assert.match(antes.nivel_proposto.porque, /permissiva/);
  // "por quê" vira opcional: um clique (nivel sem nada) usa a proposta inteira, e o motivo gravado diz que foi a Koema quem propôs
  const r2 = a.P.nivel({ caso: aberto.caso.id });
  assert.equal(r2.caso.nivel.nivel, 0);
  const nivelMd = fs.readFileSync(path.join(aberto.caso.dir, 'NIVEL.md'), 'utf8');
  assert.match(nivelMd, /Nível: 0/); assert.match(nivelMd, /proposto pela Koema; confirmado sem mudar o texto/);
  await confirma(a.P.planoAprovar, { caso: aberto.caso.id });
  // o registro do motivo continua existindo e pode ser editado pela pessoa (chamando a rota de novo, com o próprio texto); mudar o
  // nível derruba a aprovação de novo (regra de sempre, D499): a pessoa precisa aprovar outra vez.
  a.P.nivel({ caso: aberto.caso.id, nivel: 1, porque: 'Reli os termos: prefiro ir mais devagar, só como caixa-preta.' });
  const depois = await a.P.caso(aberto.caso.id);
  assert.equal(depois.caso.nivel.nivel, 1); assert.equal(depois.caso.plano.aprovado, false);
  assert.match(fs.readFileSync(path.join(aberto.caso.dir, 'NIVEL.md'), 'utf8'), /Reli os termos/);
  await confirma(a.P.planoAprovar, { caso: aberto.caso.id }); // aprova de novo, com o nível editado pela pessoa
});

test('alvo de terceiro sem licença achada por fora: a proposta é cautelosa, e o "por quê" curto demais continua sendo recusado (validação não sumiu)', async () => {
  const a = ambiente(), id = a.P.abrir({ itens: [{ caminho: SEM_LICENCA }] }).caso.id;
  const prop = (await a.P.caso(id)).nivel_proposto;
  assert.equal(prop.nivel, 1); assert.match(prop.porque, /Não achei a licença por fora/);
  await recusaCom(() => a.P.nivel({ caso: id, nivel: 0, porque: 'curto' }), 400, /por quê/, 'texto digitado curto demais ainda recusa, mesmo com o texto livre agora opcional');
  await recusaCom(() => a.P.planoAprovar({ caso: id }), 409, /portão de licença/, 'continua travado: nunca chamou a rota de nível');
});
