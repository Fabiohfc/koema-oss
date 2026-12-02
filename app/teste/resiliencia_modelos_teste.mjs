import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fluxoResiliente, classificarFalha } from '../servidor/harness/falhas.mjs';
import { reterLeiturasReservadas, RETIDO_LOCAL } from '../servidor/harness/contexto_reservado.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { criarTerminal } from '../servidor/onda2/terminal.mjs';
import { criarTerminaisDoApp } from '../servidor/onda2/terminais_app.mjs';
import { abrirConfirmacao, liberarConfirmacao } from '../servidor/onda2/comum.mjs';
import { motorAssinatura } from '../servidor/assinaturas/motor.mjs';
import { trava } from '../servidor/assinaturas/assinaturas.mjs';

const coletar = async fluxo => { const partes = []; for await (const parte of fluxo) partes.push(parte); return partes; };
const diz = texto => ({ tipo: 'texto', delta: texto });
const chama = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) });
function mundo(contexto, motor, extra = {}) {
  const casa = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'koema-resiliencia-')));
  contexto.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const raiz = path.join(casa, 'area'); fs.mkdirSync(raiz);
  const harness = criarHarness({ home: casa, raiz, dir: path.join(casa, 'estado'), motor, sincronizadas: { pastas: [], falhas: [] }, ...extra });
  return { casa, raiz, harness };
}
function aprovar(harness, id) {
  try { harness.responderAprovacao(id, { escolha: 'uma_vez' }); }
  catch (erro) {
    assert.equal(erro.status, 428);
    abrirConfirmacao(erro.extra.pedido);
    const token = liberarConfirmacao(erro.extra.pedido).token;
    return harness.responderAprovacao(id, { escolha: 'uma_vez', texto: token });
  }
}

test('recupera uma falha transitória antes da resposta, somente uma vez', async () => {
  let chamadas = 0;
  const eventos = [];
  const motor = async function* () { if (++chamadas === 1) throw Object.assign(new Error('indisponível'), { status: 503 }); yield diz('ok'); };
  assert.deepEqual(await coletar(fluxoResiliente(motor, {}, { esperar: async () => {}, aoRepetir: evento => eventos.push(evento) })), [diz('ok')]);
  assert.equal(chamadas, 2); assert.equal(eventos.length, 1);
  chamadas = 0;
  await assert.rejects(() => coletar(fluxoResiliente(async function* () { chamadas++; throw Object.assign(new Error('limite'), { status: 429 }); }, {}, { esperar: async () => {} })));
  assert.equal(chamadas, 2);
});

test('não repete depois de texto ou pedido de ferramenta, nem em bloqueio de privacidade', async () => {
  for (const primeira of [diz('parcial'), chama('gravar_arquivo', { caminho: 'x.md', conteudo: 'x' })]) {
    let chamadas = 0;
    await assert.rejects(() => coletar(fluxoResiliente(async function* () { chamadas++; yield primeira; throw Object.assign(new Error('queda'), { status: 503 }); }, {}, { esperar: async () => {} })));
    assert.equal(chamadas, 1);
  }
  let chamadas = 0;
  await assert.rejects(() => coletar(fluxoResiliente(async function* () { chamadas++; throw new Error('Conversa confidencial: só modelo local.'); }, {}, { esperar: async () => {} })));
  assert.equal(chamadas, 1);
  assert.equal(classificarFalha('Conversa confidencial: só modelo local.').tipo, 'privacidade');
  assert.equal(classificarFalha(Object.assign(new Error('quota'), { status: 429 })).tipo, 'temporaria');
});

test('cancelamento durante a recuperação não faz nova chamada', async () => {
  const controle = new AbortController();
  let chamadas = 0;
  const motor = async function* () { chamadas++; throw Object.assign(new Error('HTTP 503'), { status: 503 }); };
  await assert.rejects(() => coletar(fluxoResiliente(motor, { sinal: controle.signal }, {
    aoRepetir: () => controle.abort(new Error('cancelado pelo usuário')),
  })), /cancelado pelo usuário/);
  assert.equal(chamadas, 1);
  for (const erro of ['confirmação inválida, vencida ou já usada', 'Conversa confidencial', 'context length exceeded']) {
    assert.equal(classificarFalha(Object.assign(new Error(erro), { status: 503 })).podeRepetir, false);
  }
});

test('preserva resposta parcial e classifica a falha sem repetir ação já executada', async contexto => {
  let passos = 0, efeitos = 0;
  const { harness } = mundo(contexto, async function* () {
    passos++;
    if (passos === 1) { yield chama('leitura_teste', {}); return; }
    yield diz('Texto parcial preservado');
    throw Object.assign(new Error('HTTP 503'), { status: 503 });
  }, { leitura: { leitura_teste: { descricao: 'Leitura simulada', parametros: {}, roda: () => { efeitos++; return 'ok'; } } } });
  const sessao = harness.novaSessao().sessao;
  harness.enviar(sessao, 'Leia e responda.');
  await harness.espera(sessao);
  const estado = harness.desde(sessao).projecoes;
  assert.equal(efeitos, 1); assert.equal(passos, 2);
  assert.equal(estado.turnos[0].estado, 'error');
  assert.equal(estado.turnos[0].falha.tipo, 'temporaria');
  assert.ok(estado.mensagens.some(item => item.texto === 'Texto parcial preservado'));
});

test('interrompe a terceira repetição sem avanço e deixa a sessão utilizável', async contexto => {
  let chamadas = 0;
  const { harness } = mundo(contexto, async function* () { yield chama('falha_teste', {}); }, {
    leitura: { falha_teste: { descricao: 'Leitura com falha', parametros: {}, roda: () => { chamadas++; throw new Error('falhou'); } } },
  });
  const sessao = harness.novaSessao().sessao;
  harness.enviar(sessao, 'Consulte uma vez e explique.');
  await harness.espera(sessao);
  assert.equal(chamadas, 2);
  assert.equal(harness.desde(sessao).projecoes.status, 'idle');
  assert.equal(harness.desde(sessao).projecoes.turnos[0].falha.tipo, 'repeticao');
});

test('retém somente leituras reservadas, preservando o original e bloqueios explícitos', () => {
  const mensagens = [
    { role: 'user', content: 'Verifique o código.' },
    { role: 'tool', tool_call_id: 'memoria', content: 'Nota da memória sobre o business plan com valores privados.' },
    { role: 'tool', tool_call_id: 'status', content: 'Compilação concluída.' },
  ];
  const original = structuredClone(mensagens);
  const resultado = reterLeiturasReservadas(mensagens);
  assert.deepEqual(mensagens, original);
  assert.equal(resultado.retidos.length, 1);
  assert.equal(resultado.mensagens[1].content, RETIDO_LOCAL);
  assert.equal(resultado.mensagens[2].content, 'Compilação concluída.');
  assert.equal(trava({ mensagens: [{ role: 'user', content: JSON.stringify(resultado.mensagens) }] }).confidencial, false);
  assert.equal(trava({ mensagens: [{ role: 'user', content: JSON.stringify(resultado.mensagens) }] }, ['marcado_na_tela']).confidencial, true);
  const pessoal = reterLeiturasReservadas([{ role: 'user', content: 'Analise o CPF 123.456.789-00.' }]);
  assert.equal(trava({ mensagens: pessoal.mensagens }).confidencial, true);
  const derivados = reterLeiturasReservadas([
    { role: 'assistant', tool_calls: [{ id: 'memoria', function: { name: 'buscar', arguments: '{"query":"business plan"}' } }] },
    { role: 'user', content: 'Continue a tarefa. [ESTADO DA SESSÃO]\nbusiness plan\n[/ESTADO]' },
    { role: 'assistant', content: 'O business plan contém dados privados.' },
  ]);
  assert.equal(derivados.retidos.length, 2);
  assert.ok(!derivados.mensagens[0].tool_calls[0].function.arguments.includes('business plan'));
  assert.ok(derivados.mensagens[1].content.startsWith('Continue a tarefa.'));
  assert.equal(derivados.mensagens[2].content, 'O business plan contém dados privados.');
  assert.equal(trava({ mensagens: derivados.mensagens }).confidencial, true);
});

test('assinatura recebe contexto sem a leitura reservada; modelo local mantém a leitura', async () => {
  const mensagens = [{ role: 'user', content: 'Continue a tarefa técnica.' }, { role: 'tool', content: 'Memória: business plan reservado.', tool_call_id: 'memoria' }];
  for (const foraDaMaquina of [true, false]) {
    let enviado;
    const motor = motorAssinatura({ assinatura: 'simulado', foraDaMaquina, assinaturas: { fluxo: async function* (corpo) {
      enviado = corpo;
      yield JSON.stringify({ texto: 'Continuação sem inventar dados retidos.', chamadas: [] });
    } } });
    const resultado = await coletar(motor({ mensagens, ferramentas: [] }));
    assert.equal(JSON.stringify(enviado).includes('business plan reservado'), !foraDaMaquina);
    assert.equal(resultado.some(item => item.tipo === 'retencao'), foraDaMaquina);
  }
});

test('terminal real do módulo abre após um cartão do harness, sem consumir confirmação duas vezes', async contexto => {
  let passos = 0;
  const { harness, raiz } = mundo(contexto, async function* () {
    if (++passos === 1) yield chama('terminal_abrir', { pasta: raiz });
    else yield diz('Terminal aberto.');
  });
  let aberturas = 0;
  const terminal = criarTerminal({ token: 't'.repeat(64), hosts: new Set(), raizes: [raiz], estrangeiras: () => [],
    lancadores: [{ id: 'shell', nome: 'Shell', bin: process.platform === 'win32' ? process.env.ComSpec : '/bin/bash' }], // o shell só precisa existir (tmux é falso)
    tmux: async args => { if (args[0] === 'new-session') aberturas++; return ''; },
  });
  const integracao = criarTerminaisDoApp({ tmux: async () => '', prepararAbrir: terminal.prepararAbrir });
  let etapa = 0;
  const executor = criarHarness({ home: path.dirname(raiz), raiz, dir: path.join(path.dirname(raiz), 'executor'), sincronizadas: { pastas: [], falhas: [] },
    motor: async function* () { if (++etapa === 1) yield chama('terminal_abrir', { pasta: raiz }); else yield diz('Aberto.'); },
    efeitos: { terminais: integracao } });
  await assert.rejects(() => terminal.abrir({ lancador: 'shell', pasta: raiz }), erro => erro.status === 428);
  assert.equal(aberturas, 0);
  const sessao = executor.novaSessao().sessao; executor.definirModo(sessao, 'escrita_aprovada');
  executor.enviar(sessao, 'Abra o terminal nesta pasta.');
  await executor.espera(sessao);
  assert.equal(aberturas, 0);
  const cartao = executor.desde(sessao).projecoes.aprovacoes.find(item => item.estado === 'pendente');
  assert.ok(cartao);
  aprovar(executor, cartao.id);
  await executor.espera(sessao);
  assert.equal(aberturas, 1);
  assert.equal(executor.desde(sessao).projecoes.chamadas[0].ok, true);
  assert.equal(executor.desde(sessao).projecoes.turnos[0].estado, 'completed');
  assert.equal(harness.estado().ocupado, false);
  const capacidade = await terminal.prepararAbrir({ lancador: 'shell', pasta: raiz });
  await capacidade.executar();
  await assert.rejects(() => capacidade.executar());
  assert.equal(aberturas, 2);
});
