// Onda modelos e entradas (item 1) · pergunta estruturada do agente à pessoa. Motor simulado (roteiro), casa de mentira em pasta temporária.
// Rodar: node --test teste/perguntar_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { NIVEL } from '../servidor/harness/ferramentas.mjs';
import { Recusa } from '../servidor/onda2/comum.mjs';

const BASE = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'perguntar-teste-')); // não é apagada no fim
const chama = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) }), diz = (t) => ({ tipo: 'texto', delta: t });
function mundo(limites) {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-')), raiz = path.join(casa, 'Koema-area'), dir = path.join(casa, 'estado');
  fs.mkdirSync(raiz);
  const relogio = { t: 1_800_000_000_000 }, pedidos = [], passos = [];
  const motor = async function* ({ mensagens, ferramentas }) { pedidos.push({ mensagens: structuredClone(mensagens), nomes: ferramentas.map((f) => f.function.name) }); for (const p of passos.shift() ?? [diz('(fim)')]) yield p; };
  const cria = () => criarHarness({ dir, raiz, home: casa, motor, agora: () => relogio.t++, limites, sincronizadas: { pastas: [], falhas: [] }, efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true }) } });
  const m = { casa, raiz, dir, relogio, pedidos, passos, cria, h: cria() };
  m.p = (s) => m.h.desde(s).projecoes;
  return m;
}
const ultimaSaida = (m, s) => JSON.parse(m.p(s).chamadas.at(-1).saida);

test('perguntar é leitura, é oferecida em só leitura, pausa o turno e a resposta volta como resultado da ferramenta', async () => {
  const m = mundo(), { sessao: s } = m.h.novaSessao();
  assert.equal(m.h.estado().ferramentas.find((f) => f.nome === 'perguntar').nivel, NIVEL.LEITURA);
  m.passos.push([chama('perguntar', { pergunta: 'Qual  entidade?\n<b>x</b>', opcoes: ['Brasil', 'EUA'], por_que: 'o plano de contas muda' })], [diz('Certo: Brasil.')]);
  m.h.enviar(s, 'feche o mês'); await m.h.espera(s);
  let p = m.p(s);
  assert.ok(m.pedidos[0].nomes.includes('perguntar'), 'oferecida em modo leitura');
  assert.equal(p.status, 'waiting_approval'); assert.equal(p.aprovacoes.length, 0, 'pergunta não é aprovação');
  const q = p.perguntas[0];
  assert.deepEqual([q.estado, q.pergunta, q.opcoes, q.por_que], ['pendente', 'Qual entidade? <b>x</b>', ['Brasil', 'EUA'], 'o plano de contas muda']); // texto de uma linha, sem interpretar
  assert.equal(m.pedidos.length, 1, 'o motor não foi chamado de novo enquanto espera');
  assert.equal(m.h.precisaDeMim().itens.find((i) => i.tipo === 'pergunta')?.sessao, s, 'entra em "precisa de você"');
  assert.throws(() => m.h.enviar(s, 'outra'), (e) => e instanceof Recusa && e.status === 409 && /pergunta aberta/.test(e.message));
  assert.throws(() => m.h.responderPergunta(s, { pergunta: q.id, opcao: 3 }), (e) => e.status === 400);
  assert.throws(() => m.h.responderPergunta(s, { pergunta: 'q_outra', opcao: 1 }), (e) => e.status === 409);
  // recarregar a tela = pedir de novo a projeção: a pergunta continua lá
  assert.equal(m.h.desde(s, 0).projecoes.perguntas[0].estado, 'pendente');
  m.h.responderPergunta(s, { pergunta: q.id, opcao: 1 }); await m.h.espera(s);
  p = m.p(s);
  assert.equal(p.status, 'idle'); assert.equal(p.turnos.length, 1, 'o MESMO turno continuou'); assert.equal(p.turnos[0].estado, 'completed');
  assert.deepEqual(JSON.parse(p.chamadas[0].saida), { ok: true, resposta: 'Brasil', opcao: 1 });
  assert.match(JSON.stringify(m.pedidos[1].mensagens), /Brasil/, 'a resposta chegou ao modelo como resultado da ferramenta');
  assert.equal(p.perguntas[0].estado, 'respondida'); assert.equal(p.contaminada, false);
  assert.throws(() => m.h.responderPergunta(s, { pergunta: q.id, opcao: 1 }), (e) => e.status === 409, 'não responde duas vezes');
  assert.equal(m.h.precisaDeMim().por_tipo.pergunta, 0);
});

test('texto livre; prazo sem resposta = o turno segue com "sem resposta"', async () => {
  const m = mundo({ prazoPerguntaMs: 50 }), { sessao: s } = m.h.novaSessao();
  m.passos.push([chama('perguntar', { pergunta: 'Qual o período?' })], [chama('perguntar', { pergunta: 'E a moeda?' })], [diz('Sigo sem a moeda.')]);
  m.h.enviar(s, 'monte o relatório'); await m.h.espera(s);
  assert.throws(() => m.h.responderPergunta(s, { pergunta: m.p(s).perguntas[0].id, texto: '  ' }), (e) => e.status === 400);
  m.h.responderPergunta(s, { pergunta: m.p(s).perguntas[0].id, texto: ' set/26 ' }); await m.h.espera(s);
  assert.deepEqual(JSON.parse(m.p(s).chamadas[0].saida), { ok: true, resposta: 'set/26' });
  assert.equal(m.p(s).perguntas[1].estado, 'pendente');
  m.relogio.t += 1000; m.h.venceAprovacoes(); await m.h.espera(s); // o relógio do teste passa do prazo
  const p = m.p(s);
  assert.equal(p.status, 'idle'); assert.equal(p.turnos[0].estado, 'completed'); assert.equal(p.perguntas[1].estado, 'sem_resposta');
  assert.equal(ultimaSaida(m, s).sem_resposta, true);
  assert.match(p.mensagens.at(-1).texto, /Sigo sem/);
});

test('pergunta inválida é recusada sem pausar; Parar fecha a pergunta; não dispensa cartão de escrita', async () => {
  const m = mundo(), { sessao: s } = m.h.novaSessao();
  m.passos.push([chama('perguntar', { pergunta: 'ok', opcoes: ['a', 'b', 'c', 'd', 'e'] })], [diz('fim')]);
  m.h.enviar(s, 'x'); await m.h.espera(s);
  assert.equal(m.p(s).perguntas.length, 0); assert.equal(m.p(s).chamadas[0].codigo, 400); assert.equal(m.p(s).status, 'idle');
  m.passos.push([chama('perguntar', { pergunta: 'Posso gravar?', opcoes: ['Sim', 'Não'] })]);
  m.h.enviar(s, 'y'); await m.h.espera(s);
  assert.equal(m.h.parar(s).parado, true);
  let p = m.p(s);
  assert.deepEqual([p.status, p.perguntas[0].estado, p.turnos.at(-1).estado], ['idle', 'encerrada', 'interrupted']);
  // "Sim" numa pergunta não vira aprovação: a escrita seguinte pede o cartão do mesmo jeito
  m.h.definirModo(s, 'escrita_aprovada');
  m.passos.push([chama('perguntar', { pergunta: 'Posso gravar a ata?', opcoes: ['Sim', 'Não'] })], [chama('gravar_arquivo', { caminho: 'ata.md', conteudo: 'ata\n' })]);
  m.h.enviar(s, 'z'); await m.h.espera(s);
  m.h.responderPergunta(s, { pergunta: m.p(s).perguntas.at(-1).id, opcao: 1 }); await m.h.espera(s);
  p = m.p(s);
  assert.equal(p.aprovacoes.filter((a) => a.estado === 'pendente').length, 1, 'o cartão de escrita continua sendo pedido');
  assert.equal(fs.existsSync(path.join(m.raiz, 'ata.md')), false);
  m.h.parar(s);
});

test('ponte reiniciada com pergunta aberta: o turno fica interrompido, nada fica preso', async () => {
  const m = mundo(), { sessao: s } = m.h.novaSessao();
  m.passos.push([chama('perguntar', { pergunta: 'Qual cliente?' })]);
  m.h.enviar(s, 'x'); await m.h.espera(s);
  const h2 = m.cria(), p = h2.desde(s).projecoes;
  assert.deepEqual([p.status, p.perguntas[0].estado, p.turnos[0].estado], ['idle', 'encerrada', 'interrupted']);
});

// Conselho 4 (R6a): a janela que respondeu fica no registro e na projeção (resposta de outra janela do mesmo dono é legítima; faltava o rastro).
test('conselho 4 (R6a): question.reply guarda a janela que respondeu; o prazo não tem janela', async () => {
  const m = mundo(), { sessao: s } = m.h.novaSessao();
  m.passos.push([chama('perguntar', { pergunta: 'Qual entidade?', opcoes: ['Brasil', 'EUA'] })], [diz('Certo.')]);
  m.h.enviar(s, 'feche o mês'); await m.h.espera(s);
  m.h.responderPergunta(s, { pergunta: m.p(s).perguntas[0].id, opcao: 2 }, { id: 'janela-b-0123', tipo: 'navegador' }); await m.h.espera(s);
  const ev = m.h.logDe(s).eventos().find((e) => e.type === 'question.reply');
  assert.deepEqual(ev.payload.cliente, { id: 'janela-b-0123', tipo: 'navegador' }); assert.equal(ev.origin, 'tela');
  assert.equal(m.p(s).perguntas[0].cliente.id, 'janela-b-0123'); assert.equal(m.p(s).perguntas[0].resposta, 'EUA');
});
