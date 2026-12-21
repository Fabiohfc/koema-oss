// Teste do isolamento por tarefa (worktree) · linha "Isolamento por tarefa (worktree)" do tabelão.
// Cobre: abrir, escrever na cópia (não na fonte), diff, aplicar com confirmação, descartar,
// listagem e estados. Motor simulado; casa e raiz em pasta temporária isolada.
// Rodar: node teste/worktree_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { Recusa } from '../servidor/onda2/comum.mjs';
import { exigeConfirmacao } from '../servidor/onda2/comum.mjs';
import { clica } from './_confirmacao.mjs';
import { TETOS } from '../servidor/harness/worktree.mjs';
// Onda 18e · o clique: sem confirmação o servidor volta 428 com `pedido`; o diálogo libera o token de uso único.
// `resumo`, quando dado, é o texto exato que o 428 tem de mostrar.
const tokenDo = (f, resumo) => { try { f(); } catch (e) { if (e?.status === 428 && e.extra?.pedido) { if (resumo !== undefined) assert.equal(e.extra.resumo, resumo); return clica(e.extra); } throw e; } throw new Error('devia pedir confirmação'); };
const respondeAprov = (h, id, corpo = {}, ...resto) => { try { return h.responderAprovacao(id, { ...corpo, texto: undefined }, ...resto); } catch (e) { if (e?.status !== 428 || !e.extra?.pedido) throw e; return h.responderAprovacao(id, { ...corpo, texto: clica(e.extra) }, ...resto); } };

// A raiz de escrita NÃO pode cair dentro do código do Canvas (PROIBIDOS.absolutos em ferramentas.mjs).
// TMPDIR do ambiente aponta para .tmp_testes dentro do projeto; usar /tmp direto para a raiz de escrita.
// Arquivos de estado do teste ficam em .tmp_testes (via KOEMA_TESTE_TMP), mas a raiz de escrita vai para /tmp.
const RAIZ_BASE = process.platform === 'win32' ? fs.realpathSync.native(os.tmpdir()) : '/tmp'; // Windows: fora do código do app é o TEMP do usuário
const BASE = fs.mkdtempSync(path.join(RAIZ_BASE, 'wt-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const chama = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) });
const diz = (t) => ({ tipo: 'texto', delta: t });

function mundo({ semWorktree = false, vazia = false } = {}) {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-'));
  const raiz = path.join(casa, 'Koema-area');
  const wtPasta = path.join(casa, 'worktrees');
  // Mesma estrutura de harness_teste.mjs: .koema/trust.json e .claude/settings.json são exigidos por conferirRaiz
  for (const d of ['.koema', '.claude', 'fora', path.relative(casa, raiz)]) fs.mkdirSync(path.join(casa, d), { recursive: true });
  fs.writeFileSync(path.join(casa, '.koema/trust.json'), '{"confiado":["kernel"]}\n');
  fs.writeFileSync(path.join(casa, '.claude/settings.json'), '{"hooks":{}}\n');
  // Arquivos iniciais na raiz-fonte
  if (!vazia) {
    fs.writeFileSync(path.join(raiz, 'nota.md'), 'conteúdo original\n');
    fs.mkdirSync(path.join(raiz, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(raiz, 'sub/dado.txt'), 'dado v1\n');
  }
  const relogio = { t: 1_800_000_000_000 };
  const rot = { passos: [], pedidos: [] };
  rot.motor = async function* ({ mensagens, ferramentas, sinal }) {
    rot.pedidos.push({ mensagens: structuredClone(mensagens), ferramentas: ferramentas.map((f) => f.function.name) });
    const p = rot.passos.shift() ?? [diz('(fim)')];
    for (const parte of (typeof p === 'function' ? await p({ mensagens, sinal }) : p)) yield parte;
  };
  const leitura = {
    quadro: { descricao: 'quadro (teste)', parametros: {}, roda: () => ({ pendencias: [] }), resumo: () => 'quadro lido' },
  };
  const efeitos = {
    lerQuadro: () => ({ pendencias: [], frentes: [] }),
    kernel: async () => ({ ok: true, dado: {} }),
  };
  const dir = path.join(casa, 'estado-harness');
  const h = criarHarness({
    dir, raiz, home: casa, motor: rot.motor, leitura, efeitos,
    agora: () => relogio.t,
    ...(semWorktree ? {} : { worktree: { pasta: wtPasta } }),
    sincronizadas: { pastas: [], falhas: [] },
  });
  return { casa, raiz, wtPasta, dir, h, rot, relogio };
}

test('WT1 · abrir worktree copia a raiz; escrita vai para a cópia, não para a fonte', async () => {
  const m = mundo();
  const { sessao } = m.h.novaSessao();
  m.h.definirModo(sessao, 'escrita_aprovada');
  // Abre worktree
  const r = m.h.worktree.abrir({ sessao, nome: 'tarefa 1' });
  assert.ok(r.id.startsWith('wt-'), 'id do worktree');
  assert.equal(r.arquivos, 2, 'copia os 2 arquivos da raiz');
  assert.ok(fs.existsSync(path.join(r.copia, 'nota.md')), 'nota.md existe na cópia');
  // Escrita via harness vai para a cópia
  m.rot.passos.push([chama('gravar_arquivo', { caminho: 'nota.md', conteudo: 'alterado na cópia\n' })]);
  m.h.enviar(sessao, 'escreve na nota');
  await m.h.espera(sessao);
  // Aprova a escrita
  const proj = m.h.desde(sessao).projecoes;
  const aprov = proj.aprovacoes.find((a) => a.estado === 'pendente');
  assert.ok(aprov, 'pedido de aprovação aberto');
  respondeAprov(m.h, aprov.id, { escolha: 'uma_vez' });
  await m.h.espera(sessao);
  // A FONTE não mudou
  assert.equal(fs.readFileSync(path.join(m.raiz, 'nota.md'), 'utf8'), 'conteúdo original\n', 'fonte intacta');
  // A CÓPIA mudou
  const copiaNota = fs.readFileSync(path.join(m.h.worktree.copiaDe(r.id), 'nota.md'), 'utf8');
  assert.equal(copiaNota, 'alterado na cópia\n', 'cópia recebeu a escrita');
});

test('WT2 · diff mostra as mudanças entre cópia e fonte', async () => {
  const m = mundo();
  const { sessao } = m.h.novaSessao();
  m.h.definirModo(sessao, 'escrita_aprovada');
  const r = m.h.worktree.abrir({ sessao, nome: 'diff teste' });
  // Altera um arquivo e cria outro novo na cópia
  fs.writeFileSync(path.join(m.h.worktree.copiaDe(r.id), 'nota.md'), 'versão nova\n');
  fs.writeFileSync(path.join(m.h.worktree.copiaDe(r.id), 'novo.txt'), 'arquivo novo\n');
  const d = m.h.worktree.diff(r.id);
  assert.equal(d.total, 2, 'dois arquivos mudaram');
  const alterado = d.arquivos.find((a) => a.caminho === 'nota.md');
  const novo = d.arquivos.find((a) => a.caminho === 'novo.txt');
  assert.equal(alterado.tipo, 'alterado');
  assert.ok(alterado.linhas[0] > 0 || alterado.linhas[1] > 0, 'diff tem linhas');
  assert.equal(novo.tipo, 'novo');
});

test('WT3 · aplicar com confirmação copia as mudanças para a fonte', async () => {
  const m = mundo();
  const { sessao } = m.h.novaSessao();
  m.h.definirModo(sessao, 'escrita_aprovada');
  const r = m.h.worktree.abrir({ sessao, nome: 'aplicar teste' });
  fs.writeFileSync(path.join(m.h.worktree.copiaDe(r.id), 'nota.md'), 'aplicado\n');
  fs.writeFileSync(path.join(m.h.worktree.copiaDe(r.id), 'extra.md'), 'extra\n');
  // Sem confirmação → 428 com o resumo exato no corpo do erro
  let resumoExato = null, clique = null;
  try { m.h.worktree.aplicar(r.id, {}); assert.fail('deveria recusar sem confirmação'); } catch (e) {
    assert.ok(e instanceof Recusa && e.status === 428, 'esperava 428 sem confirmação');
    resumoExato = e.extra?.resumo; clique = clica(e.extra);
    assert.ok(typeof resumoExato === 'string' && resumoExato.length > 0, 'o erro 428 deve trazer o resumo exato');
  }
  // Com confirmação de outro texto → 409; o eco do resumo exato não vale mais (428)
  try { m.h.worktree.aplicar(r.id, { confirmacao: tokenDo(() => exigeConfirmacao({}, 'texto errado')) }); assert.fail('deveria recusar confirmação errada'); } catch (e) { assert.ok(e instanceof Recusa && e.status === 409); }
  try { m.h.worktree.aplicar(r.id, { confirmacao: resumoExato }); assert.fail('o eco não confirma'); } catch (e) { assert.ok(e instanceof Recusa && e.status === 428); }
  // Confirmação correta: o token do clique no diálogo do 428
  m.h.worktree.aplicar(r.id, { confirmacao: clique });
  // Fonte agora tem as mudanças
  assert.equal(fs.readFileSync(path.join(m.raiz, 'nota.md'), 'utf8'), 'aplicado\n', 'nota.md aplicada na fonte');
  assert.equal(fs.readFileSync(path.join(m.raiz, 'extra.md'), 'utf8'), 'extra\n', 'extra.md criado na fonte');
  // Estado mudou para aplicada
  const lista = m.h.worktree.listar();
  assert.equal(lista.find((w) => w.id === r.id).estado, 'aplicada');
});

test('WT4 · descartar apaga a cópia e marca como descartada; fonte fica intacta', async () => {
  const m = mundo();
  const { sessao } = m.h.novaSessao();
  m.h.definirModo(sessao, 'escrita_aprovada');
  const r = m.h.worktree.abrir({ sessao, nome: 'descartar teste' });
  fs.writeFileSync(path.join(m.h.worktree.copiaDe(r.id), 'nota.md'), 'não vai aplicar\n');
  // Descarta
  m.h.worktree.descartar(r.id, { confirmacao: tokenDo(() => m.h.worktree.descartar(r.id, {}), `Descartar o isolamento da tarefa "descartar teste": a cópia é apagada e nada do que mudou nela vai para a pasta de trabalho.\nDetalhe técnico: ${r.id}`) });
  // Fonte intacta
  assert.equal(fs.readFileSync(path.join(m.raiz, 'nota.md'), 'utf8'), 'conteúdo original\n');
  // Cópia sumiu
  assert.ok(!fs.existsSync(m.h.worktree.copiaDe(r.id)), 'cópia removida');
  // Estado
  assert.equal(m.h.worktree.listar().find((w) => w.id === r.id).estado, 'descartada');
});

test('WT5 · alvoDe redireciona para a cópia quando worktree está aberto', async () => {
  const m = mundo();
  const { sessao } = m.h.novaSessao();
  m.h.definirModo(sessao, 'escrita_aprovada');
  const r = m.h.worktree.abrir({ sessao, nome: 'alvo teste' });
  // Escreve via ferramenta: o caminho relativo é o mesmo, mas o alvo real é a cópia
  m.rot.passos.push([chama('gravar_arquivo', { caminho: 'sub/dado.txt', conteudo: 'v2 na cópia\n' })]);
  m.h.enviar(sessao, 'atualiza dado');
  await m.h.espera(sessao);
  const proj = m.h.desde(sessao).projecoes;
  const aprov = proj.aprovacoes.find((a) => a.estado === 'pendente');
  assert.ok(aprov);
  respondeAprov(m.h, aprov.id, { escolha: 'uma_vez' });
  await m.h.espera(sessao);
  // Fonte intacta
  assert.equal(fs.readFileSync(path.join(m.raiz, 'sub/dado.txt'), 'utf8'), 'dado v1\n');
  // Cópia alterada
  assert.equal(fs.readFileSync(path.join(m.h.worktree.copiaDe(r.id), 'sub/dado.txt'), 'utf8'), 'v2 na cópia\n');
});

test('WT6 · listar devolve todos os worktrees com estado correto', async () => {
  const m = mundo();
  const { sessao } = m.h.novaSessao();
  m.h.definirModo(sessao, 'escrita_aprovada');
  const r1 = m.h.worktree.abrir({ sessao, nome: 'lista 1' });
  const r2 = m.h.worktree.abrir({ sessao, nome: 'lista 2' });
  let lista = m.h.worktree.listar();
  assert.equal(lista.length, 2);
  assert.ok(lista.every((w) => w.estado === 'aberta'));
  // Descarta um
  m.h.worktree.descartar(r1.id, { confirmacao: tokenDo(() => m.h.worktree.descartar(r1.id, {}), `Descartar o isolamento da tarefa "lista 1": a cópia é apagada e nada do que mudou nela vai para a pasta de trabalho.\nDetalhe técnico: ${r1.id}`) });
  lista = m.h.worktree.listar();
  assert.equal(lista.find((w) => w.id === r1.id).estado, 'descartada');
  assert.equal(lista.find((w) => w.id === r2.id).estado, 'aberta');
});

// D606 (19/11) · a lacuna que o tabelão citava ("worktree por tarefa do laço da conversa não existe;
// o laço escreve direto em ~/Koema-area/"): até aqui, todo teste acima chamava `worktree.abrir()` à
// mão ANTES de escrever. Os testes WT7-WT11 provam que agora a PRIMEIRA escrita da sessão abre o
// worktree sozinha — ninguém mais precisa lembrar de abrir, e a área viva nunca recebe escrita direta.

test('WT7 (D606) · a PRIMEIRA escrita da sessão abre o worktree sozinha, sem worktree.abrir() explícito antes', async () => {
  const m = mundo();
  const { sessao } = m.h.novaSessao();
  m.h.definirModo(sessao, 'escrita_aprovada');
  assert.equal(m.h.worktree.listar().length, 0, 'nenhum worktree aberto ainda');
  m.rot.passos.push([chama('gravar_arquivo', { caminho: 'nota.md', conteudo: 'sem abrir antes\n' })]);
  m.h.enviar(sessao, 'escreve direto');
  await m.h.espera(sessao);
  const aprov = m.h.desde(sessao).projecoes.aprovacoes.find((a) => a.estado === 'pendente');
  assert.ok(aprov, 'pedido de aprovação aberto mesmo sem worktree.abrir() explícito');
  respondeAprov(m.h, aprov.id, { escolha: 'uma_vez' });
  await m.h.espera(sessao);
  const lista = m.h.worktree.listar();
  assert.equal(lista.length, 1, 'um worktree foi aberto automaticamente');
  assert.equal(lista[0].sessao, sessao); assert.equal(lista[0].estado, 'aberta');
  assert.equal(fs.readFileSync(path.join(m.raiz, 'nota.md'), 'utf8'), 'conteúdo original\n', 'área viva nunca recebe a escrita direta');
  assert.equal(fs.readFileSync(path.join(m.h.worktree.copiaDe(lista[0].id), 'nota.md'), 'utf8'), 'sem abrir antes\n');
});

test('WT8 (D606) · a 2ª escrita da MESMA sessão reusa o worktree já aberto (não abre outro)', async () => {
  const m = mundo();
  const { sessao } = m.h.novaSessao();
  m.h.definirModo(sessao, 'escrita_aprovada');
  m.rot.passos.push([chama('gravar_arquivo', { caminho: 'a.txt', conteudo: '1\n' })]);
  m.h.enviar(sessao, 'primeira');
  await m.h.espera(sessao);
  respondeAprov(m.h, m.h.desde(sessao).projecoes.aprovacoes.find((a) => a.estado === 'pendente').id, { escolha: 'uma_vez' });
  await m.h.espera(sessao);
  assert.equal(m.h.worktree.listar().length, 1, 'um worktree depois da 1ª escrita');
  m.rot.passos.push([chama('gravar_arquivo', { caminho: 'b.txt', conteudo: '2\n' })]);
  m.h.enviar(sessao, 'segunda');
  await m.h.espera(sessao);
  respondeAprov(m.h, m.h.desde(sessao).projecoes.aprovacoes.find((a) => a.estado === 'pendente').id, { escolha: 'uma_vez' });
  await m.h.espera(sessao);
  const lista = m.h.worktree.listar();
  assert.equal(lista.length, 1, 'continua UM worktree só: a 2ª escrita reusou, não abriu outro');
  const copia = m.h.worktree.copiaDe(lista[0].id);
  assert.equal(fs.readFileSync(path.join(copia, 'a.txt'), 'utf8'), '1\n');
  assert.equal(fs.readFileSync(path.join(copia, 'b.txt'), 'utf8'), '2\n');
});

test('WT9 (D606) · sessões DIFERENTES nunca compartilham a cópia, cada uma com o worktree dela', async () => {
  const m = mundo();
  const s1 = m.h.novaSessao().sessao, s2 = m.h.novaSessao().sessao;
  m.h.definirModo(s1, 'escrita_aprovada'); m.h.definirModo(s2, 'escrita_aprovada');
  m.rot.passos.push([chama('gravar_arquivo', { caminho: 'nota.md', conteudo: 'sessão 1\n' })]);
  m.h.enviar(s1, 'escreve 1'); await m.h.espera(s1);
  respondeAprov(m.h, m.h.desde(s1).projecoes.aprovacoes.find((a) => a.estado === 'pendente').id, { escolha: 'uma_vez' });
  await m.h.espera(s1);
  m.rot.passos.push([chama('gravar_arquivo', { caminho: 'nota.md', conteudo: 'sessão 2\n' })]);
  m.h.enviar(s2, 'escreve 2'); await m.h.espera(s2);
  respondeAprov(m.h, m.h.desde(s2).projecoes.aprovacoes.find((a) => a.estado === 'pendente').id, { escolha: 'uma_vez' });
  await m.h.espera(s2);
  const lista = m.h.worktree.listar();
  assert.equal(lista.length, 2, 'duas sessões, dois worktrees');
  const wt1 = lista.find((w) => w.sessao === s1), wt2 = lista.find((w) => w.sessao === s2);
  assert.equal(fs.readFileSync(path.join(m.h.worktree.copiaDe(wt1.id), 'nota.md'), 'utf8'), 'sessão 1\n');
  assert.equal(fs.readFileSync(path.join(m.h.worktree.copiaDe(wt2.id), 'nota.md'), 'utf8'), 'sessão 2\n');
  assert.equal(fs.readFileSync(path.join(m.raiz, 'nota.md'), 'utf8'), 'conteúdo original\n', 'fonte intacta até alguém aplicar um dos dois');
});

test('WT10 (D606) · sem `worktree` configurado no harness, nada muda: escrita direta na raiz (compatibilidade)', async () => {
  const m = mundo({ semWorktree: true });
  assert.equal(m.h.worktree, null, 'módulo de worktree nem existe nesta instância');
  const { sessao } = m.h.novaSessao();
  m.h.definirModo(sessao, 'escrita_aprovada');
  m.rot.passos.push([chama('gravar_arquivo', { caminho: 'nota.md', conteudo: 'direto na raiz\n' })]);
  m.h.enviar(sessao, 'escreve'); await m.h.espera(sessao);
  respondeAprov(m.h, m.h.desde(sessao).projecoes.aprovacoes.find((a) => a.estado === 'pendente').id, { escolha: 'uma_vez' });
  await m.h.espera(sessao);
  assert.equal(fs.readFileSync(path.join(m.raiz, 'nota.md'), 'utf8'), 'direto na raiz\n', 'comportamento anterior preservado quando a instância não configura worktree');
});

test('WT11 (D606) · teto de worktrees abertos (TETOS.abertas) vale também para a abertura automática: a sessão seguinte recusa com erro honesto, não escreve direto', async () => {
  const m = mundo();
  for (let i = 0; i < TETOS.abertas; i++) {
    const { sessao } = m.h.novaSessao();
    m.h.definirModo(sessao, 'escrita_aprovada');
    m.rot.passos.push([chama('gravar_arquivo', { caminho: `arq${i}.txt`, conteudo: `${i}\n` })]);
    m.h.enviar(sessao, `escreve ${i}`); await m.h.espera(sessao);
    respondeAprov(m.h, m.h.desde(sessao).projecoes.aprovacoes.find((a) => a.estado === 'pendente').id, { escolha: 'uma_vez' });
    await m.h.espera(sessao);
  }
  assert.equal(m.h.worktree.listar().filter((w) => w.estado === 'aberta').length, TETOS.abertas, 'as primeiras abriram até o teto, uma por sessão');
  // 4ª sessão: a escrita tenta abrir o 4º worktree e esbarra no teto — vira falha de ferramenta visível no turno, NUNCA escrita direta na raiz
  const { sessao: s4 } = m.h.novaSessao();
  m.h.definirModo(s4, 'escrita_aprovada');
  m.rot.passos.push([chama('gravar_arquivo', { caminho: 'quarto.txt', conteudo: 'não pode\n' })]);
  m.h.enviar(s4, 'escreve 4'); await m.h.espera(s4);
  const d = m.h.desde(s4);
  const aprov = d.projecoes.aprovacoes.find((a) => a.estado === 'pendente');
  assert.ok(!aprov, 'não chegou a pedir aprovação: a abertura do worktree falhou antes');
  const recusado = d.eventos.find((e) => e.type === 'tool.refused');
  assert.ok(recusado, 'a ferramenta foi recusada (tool.refused), não ficou pendurada nem fingiu sucesso');
  assert.match(recusado.payload.motivo, new RegExp(`limite de ${TETOS.abertas} worktrees abertos atingido`), 'o motivo é o erro honesto do teto, não escondido');
  assert.ok(!fs.existsSync(path.join(m.raiz, 'quarto.txt')), 'nada foi escrito na área viva: nem o arquivo nem o fallback silencioso');
});

test('WT portátil · área vazia recebe a primeira escrita só após cartão e aplicação', async () => {
  const m = mundo({ vazia: true });
  const { sessao } = m.h.novaSessao();
  m.h.definirModo(sessao, 'escrita_aprovada');
  const caminho = 'ata.md', conteudo = 'Ata sintética\n';
  m.rot.passos.push([chama('gravar_arquivo', { caminho, conteudo })]);
  m.h.enviar(sessao, 'grave a ata de ensaio');
  await m.h.espera(sessao);
  const aprov = m.h.desde(sessao).projecoes.aprovacoes.find(a => a.estado === 'pendente');
  const abertura = m.h.worktree.listar().find(w => w.sessao === sessao && w.estado === 'aberta');
  assert.ok(abertura, 'o isolamento D606 ainda é obrigatório');
  const copia = m.h.worktree.copiaDe(abertura.id);
  assert.ok(fs.existsSync(copia) && fs.statSync(copia).isDirectory(), 'uma fonte vazia ainda precisa de uma pasta real de cópia');
  assert.ok(aprov, 'é necessário o cartão antes da primeira gravação');
  assert.deepEqual(fs.readdirSync(copia), []);
  assert.deepEqual(fs.readdirSync(m.raiz), []);
  respondeAprov(m.h, aprov.id, { escolha: 'uma_vez' });
  await m.h.espera(sessao);
  assert.equal(fs.readFileSync(path.join(copia, caminho), 'utf8'), conteudo);
  assert.deepEqual(fs.readdirSync(m.raiz), [], 'cartão da ferramenta não aplica a cópia');
  const token = tokenDo(() => m.h.worktree.aplicar(abertura.id, {}));
  assert.deepEqual(fs.readdirSync(m.raiz), [], 'pedir confirmação não aplica a cópia');
  m.h.worktree.aplicar(abertura.id, { confirmacao: token });
  assert.equal(fs.readFileSync(path.join(m.raiz, caminho), 'utf8'), conteudo);
});
