// D680 (aprovada 19/11) · 2º e 3º degraus do D626: "despachar frente pela conversa" e "escrever numa frente". Mesmo
// padrão testado e aprovado do D645 (empurrar): cartão de confirmação, mundo sintético (tmux de mentira).
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarTerminal } from '../servidor/onda2/terminal.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

const T = () => fs.mkdtempSync(path.join(os.tmpdir(), 'd680-frentes-'));

function mundo({ frentesDir } = {}) {
  const enviados = [], despachados = [];
  const frentes = { socket: '/tmp/nao-usado.sock', tmux: async (args) => { if (args[0] === 'list-sessions') return 'app\t1795004660\t1\t/casa\nmodelos\t1795002698\t0\t/casa\n'; enviados.push(args); return ''; } };
  const T2 = criarTerminal({ token: 't', hosts: [], raizes: ['/tmp'], estrangeiras: async () => ['de-fora'], tmux: async (args) => (args[0] === 'list-sessions' ? 'de-fora\t1\t0\t\t\n' : ''), frentes,
    frentesDir: frentesDir ?? T(), lancarFrente: (nome, caminhoOrdem) => despachados.push({ nome, caminhoOrdem }), agora: () => new Date(2026, 10, 19, 22, 10).getTime() }); // hora LOCAL: a pasta frentes_<data> usa o dia local, e o CI roda em UTC
  return { T: T2, enviados, despachados };
}

// ═══ escrever numa frente (3º degrau) ═══

test('D680 escrever: sem confirmação, recusa (428) e nada chega à sessão', async () => {
  const { T: TT, enviados } = mundo();
  await assert.rejects(() => TT.escrever({ sessao: 'modelos', texto: 'oi' }), (e) => e.status === 428);
  assert.equal(enviados.length, 0);
});

test('D680 escrever: confirmado, manda o texto literal (com -- antes) e depois Enter, só na sessão da frente', async () => {
  const { T: TT, enviados } = mundo();
  const r = await confirmaPelaTela(TT.escrever, { sessao: 'modelos', texto: 'pare e me avise quando terminar' });
  assert.deepEqual(enviados, [['send-keys', '-t', '=modelos:', '-l', '--', 'pare e me avise quando terminar'], ['send-keys', '-t', '=modelos:', 'Enter']]);
  assert.match(r.feito, /Escrever na frente modelos/);
});

test('D680 escrever: texto vazio, com quebra de linha ou acima do teto é recusado (400), antes mesmo da confirmação', async () => {
  const { T: TT, enviados } = mundo();
  await assert.rejects(() => TT.escrever({ sessao: 'modelos', texto: '' }), (e) => e.status === 400);
  await assert.rejects(() => TT.escrever({ sessao: 'modelos', texto: '   ' }), (e) => e.status === 400);
  await assert.rejects(() => TT.escrever({ sessao: 'modelos', texto: 'linha 1\nlinha 2' }), (e) => e.status === 400);
  await assert.rejects(() => TT.escrever({ sessao: 'modelos', texto: 'x'.repeat(2001) }), (e) => e.status === 400);
  assert.equal(enviados.length, 0);
});

test('D680 escrever: sessão que não é frente (de fora) é recusada (403); inexistente dá 404', async () => {
  const { T: TT } = mundo();
  await assert.rejects(() => TT.escrever({ sessao: 'de-fora', texto: 'oi', confirmado: true }), (e) => e.status === 403);
  await assert.rejects(() => TT.escrever({ sessao: 'nao-existe', texto: 'oi', confirmado: true }), (e) => e.status === 404);
});

test('D680 escrever: sem servidor de frentes, recusa (503)', async () => {
  const TT = criarTerminal({ token: 't', hosts: [], raizes: ['/tmp'], estrangeiras: async () => [], tmux: async () => '' });
  await assert.rejects(() => TT.escrever({ sessao: 'app', texto: 'oi', confirmado: true }), (e) => e.status === 503);
});

// ═══ despachar frente pela conversa (2º degrau) ═══

test('D680 despachar: sem confirmação, recusa (428) e nenhuma frente é lançada', async () => {
  const { T: TT, despachados } = mundo();
  await assert.rejects(() => TT.despachar({ nome: 'nova-frente', ordem: 'Leia o relatório X e resuma.' }), (e) => e.status === 428);
  assert.equal(despachados.length, 0);
});

test('D680 despachar: confirmado, escreve o arquivo de ordem com o cabeçalho + a ordem exata, e lança a frente com o caminho certo', async () => {
  const dir = T();
  const { T: TT, despachados } = mundo({ frentesDir: dir });
  const r = await confirmaPelaTela(TT.despachar, { nome: 'nova-frente', ordem: 'Leia o relatório X e resuma em 3 linhas.' });
  assert.equal(despachados.length, 1);
  assert.equal(despachados[0].nome, 'nova-frente');
  const caminho = path.join(dir, 'frentes_2026-11-19', 'nova-frente.md');
  assert.equal(despachados[0].caminhoOrdem, caminho);
  const conteudo = fs.readFileSync(caminho, 'utf8');
  assert.match(conteudo, /^# Frente: nova-frente \(sessão aberta em .* pela Sala do app\)/);
  assert.match(conteudo, /Leia o relatório X e resuma em 3 linhas\./);
  assert.match(r.feito, /Despachar a frente nova-frente/);
});

test('D680 despachar: a ordem no cartão é a MESMA que vai para o arquivo (a tela não troca o texto depois de confirmado)', async () => {
  const dir = T();
  const { T: TT } = mundo({ frentesDir: dir });
  await assert.rejects(() => TT.despachar({ nome: 'outra', ordem: 'Ordem A', confirmacao: 'token-de-mentira' }), (e) => e.status === 428);
  // confirma com a ordem A, mas tenta usar o token enviando ordem B: a confirmação não bate (sha do resumo difere)
  let pedido; try { await TT.despachar({ nome: 'outra', ordem: 'Ordem A' }); } catch (e) { pedido = e.extra?.pedido; }
  const { abrirConfirmacao, liberarConfirmacao } = await import('../servidor/onda2/comum.mjs');
  abrirConfirmacao(pedido); const token = liberarConfirmacao(pedido).token;
  await assert.rejects(() => TT.despachar({ nome: 'outra', ordem: 'Ordem B (trocada)', confirmacao: token }), (e) => e.status === 409);
});

test('D680 despachar: nome inválido (400); nome que já existe como sessão viva (409)', async () => {
  const { T: TT } = mundo();
  await assert.rejects(() => TT.despachar({ nome: 'nome com espaço', ordem: 'x', confirmado: true }), (e) => e.status === 400);
  await assert.rejects(() => TT.despachar({ nome: 'modelos', ordem: 'x', confirmado: true }), (e) => e.status === 409); // "modelos" já existe (mundo())
});

test('D680 despachar: ordem vazia, com caractere de controle (fora de quebra de linha) ou acima do teto é recusada (400)', async () => {
  const { T: TT } = mundo();
  await assert.rejects(() => TT.despachar({ nome: 'x1', ordem: '', confirmado: true }), (e) => e.status === 400);
  await assert.rejects(() => TT.despachar({ nome: 'x2', ordem: 'linha\x07com sino', confirmado: true }), (e) => e.status === 400);
  await assert.rejects(() => TT.despachar({ nome: 'x3', ordem: 'y'.repeat(20001), confirmado: true }), (e) => e.status === 400);
  await assert.rejects(() => TT.despachar({ nome: 'x4', ordem: 'linha 1\nlinha 2\nlinha 3' }), (e) => e.status === 428); // multilinha É aceita (só falha na confirmação, de propósito)
});

test('D680 despachar: já existe ordem escrita no mesmo caminho (409) — não sobrescreve o que já está lá', async () => {
  const dir = T();
  const { T: TT } = mundo({ frentesDir: dir });
  await confirmaPelaTela(TT.despachar, { nome: 'repetida', ordem: 'primeira ordem' });
  await assert.rejects(() => confirmaPelaTela(TT.despachar, { nome: 'repetida', ordem: 'segunda ordem' }), (e) => e.status === 409);
  const caminho = path.join(dir, 'frentes_2026-11-19', 'repetida.md');
  assert.match(fs.readFileSync(caminho, 'utf8'), /primeira ordem/);
});

test('D680 despachar: sem suporte a frentes nesta instância, recusa (503)', async () => {
  const TT = criarTerminal({ token: 't', hosts: [], raizes: ['/tmp'], estrangeiras: async () => [], tmux: async () => '' });
  await assert.rejects(() => TT.despachar({ nome: 'x', ordem: 'y', confirmado: true }), (e) => e.status === 503);
});
