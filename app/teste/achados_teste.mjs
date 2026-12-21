import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { fixado, textoFixado } from '../servidor/harness/contexto/contexto.mjs';
import { leiturasDeTerminal } from '../servidor/onda2/terminais_app.mjs';

// Missão 02/12: depois da compactação (índice sem saídas) o modelo relia o README nos turnos 9 e 11.
// `tarefas.achado` grava o fato no registro e ele volta no [ESTADO] em todo pedido.
test('achado anotado pelo modelo fica no registro e aparece no [ESTADO]; achado inválido é recusado com o motivo', async t => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'achados-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const raiz = path.join(casa, 'area'); fs.mkdirSync(raiz);
  const roteiro = [
    [{ tipo: 'chamada', nome: 'tarefas', args: JSON.stringify({ achado: 'README do shadow-of-war: não há mod coop pronto; caminho é host authority + sync de estado' }) }],
    [{ tipo: 'chamada', nome: 'tarefas', args: JSON.stringify({ achado: 'linha\ncom quebra' }) }],
    [{ tipo: 'texto', delta: 'fim' }]];
  let n = 0;
  const motor = async function* () { for (const p of roteiro[n++] ?? [{ tipo: 'texto', delta: 'fim' }]) yield p; };
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz, home: casa, motor, tarefas: true, sincronizadas: { pastas: [], falhas: [] } });
  const s = h.novaSessao().sessao;
  h.enviar(s, 'teste'); await h.espera(s);
  const ev = h.logDe(s).eventos(), fins = ev.filter(e => e.type === 'tool.end');
  assert.equal(fins[0].payload.ok, true); assert.equal(fins[0].payload.resumo, 'achado anotado');
  assert.equal(fins[1].payload.ok, false); assert.match(fins[1].payload.resumo + fins[1].payload.saida, /achado: texto de 1 a 300 caracteres/);
  assert.equal(ev.filter(e => e.type === 'todo.note').length, 1);
  const estado = textoFixado(fixado(ev));
  assert.match(estado, /Achados anotados por você \(1; confira aqui antes de repetir uma leitura\)/);
  assert.match(estado, /não há mod coop pronto/);
});

test('[ESTADO] lista os comandos já enviados ao terminal, com turno e seq, para o modelo ver a repetição', () => {
  const ev = [{ session_id: 's', seq: 1, turn: 1, type: 'message.user', payload: { text: 'x' } },
    { session_id: 's', seq: 2, turn: 1, type: 'side.effect', payload: { tipo: 'terminal', texto: 'kapp-1: ls -la ~/coop-anything/ [Enter]' } }];
  const estado = textoFixado(fixado(ev));
  assert.match(estado, /Já enviado ao terminal nesta conversa \(1;/);
  assert.match(estado, /turno 1 \(seq 2\): kapp-1: ls -la ~\/coop-anything\//);
});

test('nota do app (Enter / anotar) chega ao modelo FORA do envelope de conteúdo externo; a tela continua dentro', async t => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'nota-app-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const raiz = path.join(casa, 'area'); fs.mkdirSync(raiz);
  const tela = ['saida do ls', 'eu@pc:~$ '];
  const leitura = leiturasDeTerminal({ ler: async (nome) => ({ nome, comando: 'bash', tela, visto: tela.join('\n') }) });
  const roteiro = [[{ tipo: 'chamada', nome: 'terminal_ler', args: JSON.stringify({ terminal: 'kapp-a' }) }], [{ tipo: 'texto', delta: 'fim' }]];
  let n = 0;
  const motor = async function* () { for (const p of roteiro[n++] ?? [{ tipo: 'texto', delta: 'fim' }]) yield p; };
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz, home: casa, motor, leitura, sincronizadas: { pastas: [], falhas: [] } });
  const s = h.novaSessao().sessao;
  h.enviar(s, 'teste'); await h.espera(s);
  const saida = h.logDe(s).eventos().find(e => e.type === 'tool.end').payload.saida;
  const nota = saida.indexOf('[nota do app Koema'), fecho = saida.lastIndexOf('⟧');
  assert.ok(saida.includes('saida do ls'));
  assert.ok(nota > 0, 'nota presente');
  assert.ok(nota > saida.lastIndexOf('saida do ls'), 'nota depois do conteúdo da tela');
  assert.match(saida.slice(nota), /anote agora com tarefas\.achado/);
  assert.ok(!saida.slice(nota).includes('saida do ls'), 'nada da tela na nota');
});

// Missão s_668d (turnos 26-27): a compactação levou a resposta do dono à pergunta e o modelo perguntou de novo duas vezes.
test('[ESTADO] traz as respostas do dono às perguntas do modelo (sobrevivem à compactação)', () => {
  const ev = [{ session_id: 's', seq: 1, turn: 1, type: 'message.user', payload: { text: 'x' } },
    { session_id: 's', seq: 2, turn: 1, type: 'question.ask', payload: { id: 'q1', call_id: 'c1', pergunta: 'Clono o repo alpha?', opcoes: ['Clonar', 'Não'] } },
    { session_id: 's', seq: 3, turn: 1, type: 'question.reply', payload: { id: 'q1', call_id: 'c1', by: 'fabio-tela', texto: 'Clonar e instalar o repo alpha', opcao: 1 } },
    { session_id: 's', seq: 4, turn: 1, type: 'question.ask', payload: { id: 'q2', call_id: 'c2', pergunta: 'E o build?' } },
    { session_id: 's', seq: 5, turn: 1, type: 'question.reply', payload: { id: 'q2', call_id: 'c2', by: 'prazo' } }];
  const estado = textoFixado(fixado(ev));
  assert.match(estado, /Respostas da pessoa às suas perguntas \(2;/);
  assert.match(estado, /turno 1 \(seq 2\): "Clonar e instalar o repo alpha"/);
  assert.match(estado, /turno 1 \(seq 4\): sem resposta no prazo/);
  assert.match(estado, /seq 2\): Clono o repo alpha\?/);
});
