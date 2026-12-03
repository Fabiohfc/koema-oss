import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tarefaDe } from '../servidor/tarefas/tarefa.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { registrar, P } from '../servidor/harness/rotas.mjs';
import { clica } from './_confirmacao.mjs';
import { projetar } from '../servidor/harness/log.mjs';

test('projeção acompanha o objetivo real e seus estados', () => {
  const ev = [];
  const adiciona = (type, payload = {}, origin = 'servidor') => ev.push({ session_id: 's', seq: ev.length + 1, type, payload, origin });
  assert.equal(projetar(ev).objetivo, null);
  adiciona('task.marked', { proximo: 'Objetivo real', objetivo: true }, 'tela');
  assert.deepEqual(projetar(ev).objetivo, { texto: 'Objetivo real', estado: 'andando' });
  adiciona('question.ask', { id: 'q', pergunta: 'Confirma?' });
  assert.equal(projetar(ev).objetivo.estado, 'esperando');
  adiciona('question.reply', { id: 'q' });
  adiciona('task.updated', { estado: 'parou' });
  assert.equal(projetar(ev).objetivo.estado, 'parou');
  adiciona('task.marked', { proximo: 'Outro objetivo', objetivo: true }, 'tela');
  adiciona('objetivo.juiz', { cumprido: true });
  assert.deepEqual(projetar(ev).objetivo, { texto: 'Outro objetivo', estado: 'concluido' });
  adiciona('task.marked', { proximo: 'Último', objetivo: true }, 'tela');
  adiciona('task.closed', {}, 'tela');
  assert.equal(projetar(ev).objetivo.estado, 'concluido');
});

const texto = delta => ({ tipo: 'texto', delta });
const grava = caminho => ({ tipo: 'chamada', nome: 'gravar_arquivo', args: JSON.stringify({ caminho, conteudo: 'feito\n' }) });
function mundo(t, { limites = {}, roteiro = () => [texto('Etapa concluída.')], nome = 'motor-a' } = {}) {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'objetivo-teste-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const raiz = path.join(casa, 'area'); fs.mkdirSync(raiz);
  const pedidos = [];
  const motor = { [nome]: async function* (entrada) {
    pedidos.push(entrada);
    for (const parte of roteiro(pedidos.length, entrada)) yield parte;
  } }[nome];
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz, home: casa, motor,
    sincronizadas: { pastas: [], falhas: [] }, limites: { prazoAprovacaoMs: 40, ...limites } });
  const s = h.novaSessao().sessao; h.definirModo(s, 'escrita_aprovada');
  const leituras = new Map(), escritas = new Map();
  registrar({ leitura: (p, f) => leituras.set(p, f), escrita: (p, f) => escritas.set(p, f) }, h);
  const eventos = () => h.desde(s).eventos;
  const aguarda = async () => { await h.espera(s); for (let i = 0; i < 20; i++) await new Promise(setImmediate); };
  const objetivo = () => escritas.get(`${P}/objetivo`)({ sessao: s, texto: 'Entregar relatório', criterio: 'Relatório pronto' }, { origem: { id: 'janela', tipo: 'tela' } });
  const juiz = () => leituras.get(`${P}/juiz`)(new URLSearchParams({ id: s }));
  const pendente = () => h.desde(s).projecoes.aprovacoes.find(a => a.estado === 'pendente');
  const responde = (id, escolha) => {
    try { return h.responderAprovacao(id, { escolha }); }
    catch (e) { if (e.status !== 428 || !e.extra?.pedido) throw e; return h.responderAprovacao(id, { escolha, texto: clica(e.extra) }); }
  };
  return { h, s, raiz, pedidos, eventos, aguarda, objetivo, juiz, pendente, responde };
}

test('rota objetivo registra tarefa e inicia turno', async t => {
  const m = mundo(t, { limites: { retomadasMax: 0 } });
  const r = m.objetivo(); await m.aguarda();
  assert.equal(r.turno, 1);
  const tarefa = m.eventos().find(e => e.type === 'task.marked');
  assert.equal(tarefa.payload.proximo, 'Entregar relatório');
  assert.equal(tarefa.payload.criterio, 'Relatório pronto');
  assert.equal(m.eventos().find(e => e.type === 'message.user').payload.text, 'Entregar relatório');
  assert.equal(m.pedidos.length, 2);
  assert.equal(m.pedidos[1].ferramentas.length, 0);
});

test('juiz não cumprido retoma com motivo e exige cartão novo apesar da concessão de sessão', async t => {
  const m = mundo(t, { limites: { retomadasMax: 1 }, roteiro: n => n === 1 ? [grava('primeiro.txt')] : n === 2 ? [texto('Etapa concluída.')] : n === 3 ? [texto('{"cumprido":false,"motivo":"falta revisão"}')] : [grava('segundo.txt')] });
  m.objetivo(); await m.aguarda();
  const primeiro = m.pendente(); assert.ok(primeiro);
  m.responde(primeiro.id, 'sessao'); await m.aguarda();
  const r = await m.juiz(); await m.aguarda();
  assert.deepEqual(r, { cumprido: false, motivo: 'falta revisão' });
  const msg = m.eventos().find(e => e.type === 'message.user' && e.payload.text.startsWith('Continue o objetivo'));
  assert.ok(msg); assert.match(msg.payload.text, /falta revisão/);
  const segundo = m.pendente(); assert.ok(segundo); assert.notEqual(segundo.id, primeiro.id);
  assert.equal(fs.existsSync(path.join(m.raiz, 'segundo.txt')), false);
  assert.ok(m.eventos().some(e => e.type === 'turn.start' && e.turn === msg.turn && e.payload.cliente?.id === 'continua_auto'));
});

test('juiz não encolhe o objetivo: pede o próximo passo e a retomada manda contornar o obstáculo (missão s_668d seq 1682)', async t => {
  const m = mundo(t, { limites: { retomadasMax: 1 }, roteiro: n => n === 1 ? [texto('Etapa concluída.')] : n === 2 ? [texto('{"cumprido":false,"motivo":"o mod é Windows-only"}')] : [texto('ok')] });
  m.objetivo(); await m.aguarda();
  await m.juiz(); await m.aguarda();
  const pedidoJuiz = JSON.stringify(m.pedidos[1].mensagens);
  assert.match(pedidoJuiz, /Nunca declare o objetivo impossível/);
  assert.match(pedidoJuiz, /próximo passo concreto/);
  const msg = m.eventos().find(e => e.type === 'message.user' && e.payload.text.startsWith('Continue o objetivo'));
  assert.match(msg.payload.text, /Windows-only/);
  assert.match(msg.payload.text, /Obstáculo não encerra nem encolhe o objetivo/);
});

test('dois turnos só lendo: a retomada exige ação; um turno só ainda não (missão s_668d turnos 34-36)', async t => {
  const m = mundo(t, { limites: { retomadasMax: 2 }, roteiro: n => [texto(n % 2 ? 'Só li o README.' : '{"cumprido":false,"motivo":"falta instalar"}')] });
  m.objetivo(); await m.aguarda();
  const retomadas = m.eventos().filter(e => e.type === 'message.user' && e.payload.text.startsWith('Continue o objetivo'));
  assert.equal(retomadas.length, 2);
  assert.doesNotMatch(retomadas[0].payload.text, /chega de leitura/, 'um turno só lendo ainda não pede ação');
  assert.match(retomadas[1].payload.text, /Os últimos 2 turnos só leram e anotaram: chega de leitura/);
});

test('ls com 2>&1 | head conta como leitura na contagem de turnos só lendo (missão s_668d turno 37)', async t => {
  const ls = { tipo: 'chamada', nome: 'terminal_enviar', args: JSON.stringify({ terminal: 'kapp-x', texto: 'ls ~/jogo 2>&1 | head -20; echo ===; which proton' }) };
  let passos = 0;
  const m = mundo(t, { limites: { retomadasMax: 2 }, roteiro: (n, entrada) => {
    if (!entrada.ferramentas.length) return [texto('{"cumprido":false,"motivo":"falta instalar"}')];
    passos++;
    return passos === 1 ? [ls] : [texto('Só li.')];
  } });
  m.objetivo(); await m.aguarda();
  const ap = m.pendente(); if (ap) { m.responde(ap.id, 'uma_vez'); await m.aguarda(); }
  const retomadas = m.eventos().filter(e => e.type === 'message.user' && e.payload.text.startsWith('Continue o objetivo'));
  assert.match(retomadas.at(-1).payload.text, /chega de leitura/);
});

test('chamada negada não conta como ação na contagem de turnos só lendo (missão s_668d seq 2185)', async t => {
  const apt = { tipo: 'chamada', nome: 'terminal_enviar', args: JSON.stringify({ terminal: 'kapp-x', texto: 'apt list --installed | grep mingw' }) };
  let passos = 0;
  const m = mundo(t, { limites: { retomadasMax: 2 }, roteiro: (n, entrada) => {
    if (!entrada.ferramentas.length) return [texto('{"cumprido":false,"motivo":"falta instalar"}')];
    passos++;
    return passos === 1 ? [apt] : [texto('Só li.')];
  } });
  m.objetivo(); await m.aguarda();
  const ap = m.pendente(); if (ap) { m.responde(ap.id, 'negar'); await m.aguarda(); }
  const retomadas = m.eventos().filter(e => e.type === 'message.user' && e.payload.text.startsWith('Continue o objetivo'));
  assert.match(retomadas.at(-1).payload.text, /chega de leitura/);
});

test('turno que grava arquivo zera a contagem de turnos só lendo', async t => {
  let passos = 0;
  const m = mundo(t, { limites: { retomadasMax: 2 }, roteiro: (n, entrada) => {
    if (!entrada.ferramentas.length) return [texto('{"cumprido":false,"motivo":"falta instalar"}')];
    passos++;
    return passos === 2 ? [grava('passo.md')] : [texto('Só li.')];
  } });
  m.objetivo(); await m.aguarda();
  const ap = m.pendente(); if (ap) { m.responde(ap.id, 'uma_vez'); await m.aguarda(); }
  const retomadas = m.eventos().filter(e => e.type === 'message.user' && e.payload.text.startsWith('Continue o objetivo'));
  // turno que agiu também zera o teto de retomadas (missão s_668d turnos 55-59): 1 antes + 2 depois de gravar
  assert.equal(retomadas.length, 3, 'houve retomada depois do turno que gravou');
  for (const r of retomadas) assert.doesNotMatch(r.payload.text, /chega de leitura/);
});

test('turnos que agem não gastam o teto de retomadas; o teto absoluto ainda para (missão s_668d turnos 55-59)', async t => {
  let n = 0;
  const m = mundo(t, { limites: { retomadasMax: 1, retomadasTeto: 4 }, roteiro: (_, entrada) => {
    if (!entrada.ferramentas.length) return [texto('{"cumprido":false,"motivo":"ainda não compila"}')];
    return ++n % 2 ? [grava(`passo${n}.md`)] : [texto('Etapa.')]; // cada turno: grava uma vez e fecha
  } });
  m.objetivo(); await m.aguarda();
  for (let i = 0; i < 12; i++) { const ap = m.pendente(); if (!ap) break; m.responde(ap.id, 'uma_vez'); await m.aguarda(); }
  const ev = m.eventos();
  const retomadas = ev.filter(e => e.type === 'message.user' && e.payload.text.startsWith('Continue o objetivo'));
  assert.equal(retomadas.length, 4, 'agindo, passa do retomadasMax 1 e para só no teto absoluto 4');
  assert.ok(ev.some(e => e.type === 'task.updated' && e.payload.estado === 'parou' && /teto/i.test(e.payload.motivo)));
});

test('juiz cumprido fecha objetivo sem retomada', async t => {
  const m = mundo(t, { limites: { retomadasMax: 0 }, roteiro: n => [texto(n === 1 ? 'Relatório pronto.' : '{"cumprido":true,"motivo":"pronto"}')] });
  m.objetivo(); await m.aguarda();
  const r = await m.juiz(); await m.aguarda();
  assert.deepEqual(r, { cumprido: true, motivo: 'pronto' });
  assert.ok(m.eventos().some(e => e.type === 'task.closed' && /pronto/.test(e.payload.nota)));
  assert.equal(tarefaDe(m.eventos()).estado, 'concluida');
  assert.equal(m.eventos().filter(e => e.type === 'turn.start' && e.payload.cliente?.id === 'continua_auto').length, 0);
});

test('teto de retomadas sem progresso para e registra motivo', async t => {
  const m = mundo(t, { limites: { retomadasMax: 2 }, roteiro: n => [texto(n % 2 ? 'Sem progresso.' : '{\"cumprido\":false,\"motivo\":\"falta revisão\"}')] });
  m.objetivo(); await m.aguarda();
  const ev = m.eventos();
  assert.equal(ev.filter(e => e.type === 'turn.start' && e.payload.cliente?.id === 'continua_auto').length, 2);
  assert.ok(ev.some(e => e.type === 'task.updated' && e.payload.estado === 'parou' && /teto/i.test(e.payload.motivo)));
  assert.equal(tarefaDe(ev).estado, 'parou');
});

for (const nome of ['motor-alfa', 'motor-beta']) {
  test(`juiz usa ${nome} e interpreta resultado sem ferramentas`, async t => {
    const m = mundo(t, { nome, limites: { retomadasMax: 0 }, roteiro: n => [texto(n === 1 ? 'Trabalho concluído.' : '{"cumprido":true,"motivo":"pronto"}')] });
    m.objetivo(); await m.aguarda();
    const r = await m.juiz(); await m.aguarda();
    assert.deepEqual(r, { cumprido: true, motivo: 'pronto' });
    assert.equal(m.pedidos.length, 2);
    assert.equal(m.pedidos[1].ferramentas.length, 0);
    assert.ok(m.eventos().some(e => e.type === 'task.closed'));
  });
}

test('guarda de retomada automática exige cartão novo após concessão de sessão', async t => {
  const m = mundo(t, { limites: { retomadasMax: 1 }, roteiro: n => n === 1 ? [grava('primeiro.txt')] : n === 2 ? [texto('Primeira etapa concluída.')] : n === 3 ? [texto('{\"cumprido\":false,\"motivo\":\"falta etapa\"}')] : [grava('segundo.txt')] });
  m.objetivo(); await m.aguarda();
  const primeiro = m.pendente(); assert.ok(primeiro);
  m.responde(primeiro.id, 'sessao'); await m.aguarda();
  assert.equal(fs.readFileSync(path.join(m.raiz, 'primeiro.txt'), 'utf8'), 'feito\n');
  const segundo = m.pendente(); assert.ok(segundo);
  assert.notEqual(segundo.id, primeiro.id);
  assert.equal(fs.existsSync(path.join(m.raiz, 'segundo.txt')), false);
  const ask = m.eventos().find(e => e.type === 'approval.ask' && e.payload.id === segundo.id);
  assert.ok(m.eventos().some(e => e.type === 'turn.start' && e.turn === ask.turn && e.payload.cliente?.id === 'continua_auto'));
  m.responde(segundo.id, 'uma_vez'); await m.aguarda();
  assert.equal(fs.readFileSync(path.join(m.raiz, 'segundo.txt'), 'utf8'), 'feito\n');
});


test('erro do juiz não cria laço nem turno adicional', async t => {
  const m = mundo(t, { roteiro: n => [texto(n === 1 ? 'Resultado' : 'JSON inválido')] });
  m.objetivo(); await m.aguarda();
  assert.equal(m.pedidos.length, 2);
  assert.equal(m.eventos().filter(e => e.type === 'turn.start').length, 1);
  assert.ok(m.eventos().some(e => e.type === 'objetivo.juiz' && e.payload.erro));
});

test('juiz aceita JSON dentro de texto e não registra mensagem extra', async t => {
  const m = mundo(t, { roteiro: n => [texto(n === 1 ? 'Resultado' : 'Avaliação: {"cumprido":true,"motivo":"pronto"} fim')] });
  m.objetivo(); await m.aguarda();
  assert.equal(m.eventos().filter(e => e.type === 'message.user').length, 1);
  assert.equal(m.eventos().filter(e => e.type === 'turn.start').length, 1);
  assert.ok(m.eventos().some(e => e.type === 'objetivo.juiz' && e.payload.cumprido));
});

 test('plano proposto suspende julgamento e continuação até decisão e turno seguinte', async t => {
  const m = mundo(t, { roteiro: n => n === 1 ? [{ tipo: 'chamada', nome: 'propor_plano', args: JSON.stringify({ titulo: 'Plano', passos: [{ texto: 'Executar' }] }) }] : [texto(n === 2 ? 'Executado' : '{"cumprido":true,"motivo":"pronto"}')] });
  m.h.planejar(m.s, true); m.objetivo(); await m.aguarda();
  assert.equal(m.eventos().filter(e => e.type === 'plan.proposed').length, 1);
  assert.equal(m.h.desde(m.s).projecoes.objetivo.estado, 'esperando');
  assert.equal(m.eventos().filter(e => e.type === 'objetivo.juiz').length, 0);
  assert.equal(m.eventos().filter(e => e.type === 'turn.start').length, 1);
  const plano = m.h.desde(m.s).projecoes.plano.atual;
  let confirmacao;
  try { m.h.decidirPlano(m.s, { plano: plano.id, decisao: 'aprovar' }); } catch (e) { if (e.status !== 428 || !e.extra?.pedido) throw e; confirmacao = clica(e.extra); }
  assert.ok(confirmacao);
  m.h.decidirPlano(m.s, { plano: plano.id, decisao: 'aprovar', texto: confirmacao });
  assert.equal(m.h.desde(m.s).projecoes.objetivo.estado, 'andando');
  await m.aguarda(); // aprovar já abre o turno de execução (antes exigia mandar 'Continue')
  assert.ok(m.eventos().some(e => e.type === 'objetivo.juiz'));
 });

test('objetivo em modo plano: aprovar o plano abre o turno de execução na hora', async t => {
  const plano = { titulo: 'Relatório', passos: [{ texto: 'Gravar o relatório', escreve: ['relatorio.md'] }], pendencias: [], riscos: [] };
  const m = mundo(t, { limites: { retomadasMax: 0 }, roteiro: n => n === 1 ? [{ tipo: 'chamada', nome: 'propor_plano', args: JSON.stringify(plano) }] : [texto('Executando.')] });
  m.h.planejar(m.s, true);
  m.objetivo(); await m.aguarda();
  const a = m.h.desde(m.s).projecoes.plano.atual;
  assert.equal(a.estado, 'proposto');
  assert.equal(m.eventos().filter(e => e.type === 'turn.start').length, 1, 'plano pendente segura a retomada');
  let token; try { m.h.decidirPlano(m.s, { plano: a.id, decisao: 'aprovar' }); } catch (e) { token = clica(e.extra); }
  m.h.decidirPlano(m.s, { plano: a.id, decisao: 'aprovar', texto: token }); await m.aguarda();
  const inicios = m.eventos().filter(e => e.type === 'turn.start');
  assert.equal(inicios.length, 2);
  assert.equal(inicios[1].payload.cliente.id, 'continua_auto');
  assert.match(m.eventos().findLast(e => e.type === 'message.user').payload.text, /^Plano aprovado/);
});

test('partida: objetivo com plano aprovado e sem turno depois volta a andar; sem plano aprovado, nada', async t => {
  const plano = { titulo: 'Relatório', passos: [{ texto: 'Gravar o relatório' }] };
  const m = mundo(t, { limites: { retomadasMax: 0 }, roteiro: n => n === 1 ? [{ tipo: 'chamada', nome: 'propor_plano', args: JSON.stringify(plano) }] : [texto('Executando.')] });
  m.h.planejar(m.s, true); m.objetivo(); await m.aguarda();
  assert.deepEqual(m.h.retomarObjetivos(), [], 'plano ainda proposto: espera a decisão');
  const a = m.h.desde(m.s).projecoes.plano.atual;
  // aprovação gravada como na versão antiga (sem abrir turno), para simular o app reaberto depois dela
  m.h.logDe(m.s).acrescenta('plan.decided', { id: a.id, decision: 'approved', texto: a.texto, sha: a.sha }, { origem: 'tela' });
  const r = m.h.retomarObjetivos(); await m.aguarda();
  assert.equal(r.length, 1); assert.equal(r[0].sessao, m.s);
  assert.equal(m.eventos().filter(e => e.type === 'turn.start').at(-1).payload.cliente.id, 'continua_auto');
  assert.deepEqual(m.h.retomarObjetivos(), [], 'já houve turno depois da aprovação: não repete');
});

test('partida: turno do objetivo interrompido por reinício retoma uma vez; duas quedas seguidas não', async t => {
  const m = mundo(t, { limites: { retomadasMax: 0 }, roteiro: () => [texto('Etapa.')] });
  m.objetivo(); await m.aguarda();
  const log = m.h.logDe(m.s);
  const queda = () => { const turno = m.h.desde(m.s).projecoes.turnos.length + 1;
    log.acrescenta('turn.start', { modo: 'escrita_aprovada' }, { turno, origem: 'tela' });
    log.acrescenta('turn.end', { reason: 'interrupted', retomada: true }, { turno }); };
  queda();
  const r = m.h.retomarObjetivos(); await m.aguarda();
  assert.equal(r.length, 1);
  assert.match(m.eventos().findLast(e => e.type === 'message.user').payload.text, /reiniciou no meio/);
  assert.match(m.eventos().findLast(e => e.type === 'message.user').payload.text, /Obstáculo não encerra nem encolhe o objetivo/, 'retomada após reinício também manda contornar (missão s_668d turno 37)');
  queda(); queda();
  assert.deepEqual(m.h.retomarObjetivos(), [], 'duas quedas seguidas: não insiste');
});

test('partida: duas instalações seguidas com trabalho feito em cada turno ainda retomam (só reinício sem progresso trava)', async t => {
  const m = mundo(t, { limites: { retomadasMax: 0 }, roteiro: () => [texto('Etapa.')] });
  m.objetivo(); await m.aguarda();
  const log = m.h.logDe(m.s);
  const quedaComTrabalho = () => { const turno = m.h.desde(m.s).projecoes.turnos.length + 1;
    log.acrescenta('turn.start', { modo: 'escrita_aprovada' }, { turno, origem: 'tela' });
    log.acrescenta('tool.end', { call_id: `c_${turno}_1_1`, ok: true, resumo: 'lido' }, { turno });
    log.acrescenta('turn.end', { reason: 'interrupted', retomada: true }, { turno }); };
  quedaComTrabalho(); quedaComTrabalho();
  const r = m.h.retomarObjetivos(); await m.aguarda();
  assert.equal(r.length, 1, 'missão 02/12: instalações da 1.1.21 e 1.1.22 seguidas, com progresso, não são laço');
});

test('turno do objetivo que termina em erro passa pelo juiz e retoma', async t => {
  const m = mundo(t, { limites: { retomadasMax: 1 }, roteiro: n => {
    if (n === 1) throw new Error('falha do motor no meio');
    if (n === 2) return [texto('{"cumprido":false,"motivo":"faltou terminar"}')];
    return [texto('Etapa concluída.')];
  } });
  m.objetivo(); await m.aguarda(); await m.aguarda();
  assert.equal(m.eventos().find(e => e.type === 'turn.end').payload.reason, 'error');
  assert.ok(m.eventos().some(e => e.type === 'objetivo.juiz' && e.payload.cumprido === false));
  assert.match(m.eventos().findLast(e => e.type === 'message.user').payload.text, /^Continue o objetivo/);
});

test('partida: objetivo parado por erro volta a andar uma vez', async t => {
  const m = mundo(t, { limites: { retomadasMax: 0 }, roteiro: () => [texto('Etapa.')] });
  m.objetivo(); await m.aguarda();
  const log = m.h.logDe(m.s), turno = m.h.desde(m.s).projecoes.turnos.length + 1;
  log.acrescenta('turn.start', { modo: 'escrita_aprovada' }, { turno, origem: 'tela' });
  log.acrescenta('turn.end', { reason: 'error', erro: 'contexto: excedem o orçamento' }, { turno });
  const r = m.h.retomarObjetivos(); await m.aguarda();
  assert.equal(r.length, 1);
  assert.match(m.eventos().findLast(e => e.type === 'message.user').payload.text, /erro: contexto/);
});

test('partida: erro seguido de outro erro ainda retoma (a trava é só para reinícios seguidos)', async t => {
  const m = mundo(t, { limites: { retomadasMax: 0 }, roteiro: () => [texto('Etapa.')] });
  m.objetivo(); await m.aguarda();
  const log = m.h.logDe(m.s);
  for (const erro of ['contexto: excedem', 'teto de tempo por turno']) {
    const turno = m.h.desde(m.s).projecoes.turnos.length + 1;
    log.acrescenta('turn.start', { modo: 'escrita_aprovada' }, { turno, origem: 'tela' });
    log.acrescenta('turn.end', { reason: 'error', erro }, { turno });
  }
  assert.equal(m.h.retomarObjetivos().length, 1); await m.aguarda();
});
