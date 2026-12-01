// Onda núcleo 2 (item 3) · visão única de tarefa: PROJEÇÃO do registro da conversa, com duas escritas da tela (marcar, encerrar).
// Motor simulado, casa de mentira em pasta temporária. Rodar: node --test teste/tarefa_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { textoDeLigar } from '../servidor/harness/controle.mjs';
import { tarefaDe, registrarTarefas, ESTADOS_TAREFA } from '../servidor/tarefas/tarefa.mjs';
import { Recusa } from '../servidor/onda2/comum.mjs';
import { clica } from './_confirmacao.mjs';
// Onda 18e · o clique: sem confirmação o servidor volta 428 com `pedido`; o diálogo libera o token de uso único.
const tokenDo = (f) => { try { f(); } catch (e) { if (e?.status === 428 && e.extra?.pedido) return clica(e.extra); throw e; } throw new Error('devia pedir confirmação'); };
const respondeAprov = (h, id, corpo = {}, ...resto) => { try { return h.responderAprovacao(id, { ...corpo, texto: undefined }, ...resto); } catch (e) { if (e?.status !== 428 || !e.extra?.pedido) throw e; return h.responderAprovacao(id, { ...corpo, texto: clica(e.extra) }, ...resto); } };

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'tarefa-teste-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const chama = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) }), diz = (t) => ({ tipo: 'texto', delta: t });
function mundo() {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-')), raiz = path.join(casa, 'Koema-area'), dir = path.join(casa, 'estado'), passos = [], ocultas = new Set();
  fs.mkdirSync(raiz);
  const motor = async function* () { const p = passos.shift() ?? [diz('(fim)')]; if (p === 'quebra') throw new Error('o motor caiu'); for (const x of p) yield x; };
  const cria = () => criarHarness({ dir, raiz, home: casa, motor, sincronizadas: { pastas: [], falhas: [] }, controle: { pastas: [raiz] },
    efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true }), caixa: { rodar: async (texto, o) => ({ codigo: 0, saida: `saida de ${texto}`, ms: 3, integra: true, cwd: o.cwd, novos: [] }), falaComFora: () => false } } });
  const m = { casa, raiz, passos, ocultas, cria, h: cria(), rotas: {} };
  m.liga = () => { m.rotas = {}; registrarTarefas({ leitura: (r, f) => { m.rotas[`GET ${r}`] = f; }, escrita: (r, f) => { m.rotas[`POST ${r}`] = f; } }, m.h, { ignorar: (id) => ocultas.has(id) }); }; m.liga();
  m.lista = () => m.rotas['GET /api/k/h/tarefas']();
  m.ver = (s) => m.rotas['GET /api/k/h/tarefa'](new Map([['id', s]])).tarefa;
  m.marca = (c) => m.rotas['POST /api/k/h/tarefa/marcar'](c); m.encerra = (c) => m.rotas['POST /api/k/h/tarefa/encerrar'](c);
  m.turno = async (s, texto, ...p) => { passos.push(...p); m.h.enviar(s, texto); await m.h.espera(s); return m.h.desde(s).projecoes; };
  m.aprova = async (s, escolha = 'uma_vez') => { const a = m.h.desde(s).projecoes.aprovacoes.find((x) => x.estado === 'pendente'); respondeAprov(m.h, a.id, { escolha }); await m.h.espera(s); };
  m.ev = (s) => m.h.logDe(s).eventos();
  return m;
}
const recusa = (st) => (e) => e instanceof Recusa && e.status === st;

test('conversa comum não é tarefa; marcar é ato da tela, fica no registro, e a tarefa nasce "esperando você" com o ponto exato da última resposta', async () => {
  const m = mundo(), s = m.h.novaSessao().sessao;
  await m.turno(s, 'Monte a ata da reunião de <b>terça</b>.', [diz('Aqui está a ata.')]);
  assert.equal(tarefaDe(m.ev(s)), null); assert.deepEqual(m.lista().tarefas, []); assert.equal(m.ver(s), null);
  assert.throws(() => m.encerra({ sessao: s }), recusa(404)); assert.throws(() => m.marca({ sessao: s, criterio: 'x'.repeat(301) }), recusa(400)); assert.throws(() => m.marca({}), recusa(400));
  const r = m.marca({ sessao: s, criterio: 'ata gravada e revisada' }), e = m.ev(s).at(-1);
  assert.deepEqual([e.type, e.origin, e.payload], ['task.marked', 'tela', { criterio: 'ata gravada e revisada' }]);
  const t = r.tarefa; assert.equal(t.objetivo, 'Monte a ata da reunião de <b>terça</b>.', 'o texto do pedido, como texto'); assert.equal(t.criterio, 'ata gravada e revisada'); assert.equal(t.origem, 'gesto');
  assert.equal(t.estado, 'esperando'); assert.equal(t.bloqueio.tipo, 'conferir'); assert.equal(t.bloqueio.turno, 1); assert.equal(m.ev(s)[t.bloqueio.seq - 1].type, 'message.end', 'o ponto exato é a última resposta');
  assert.deepEqual(t.etapa, { n: 1, de: 1, texto: 'Monte a ata da reunião de <b>terça</b>.', estado: 'feita' });
  assert.throws(() => m.marca({ sessao: s }), recusa(409));
  assert.deepEqual(m.lista().por_estado, { esperando: 1, andando: 0, parou: 0, concluida: 0 }); assert.deepEqual(Object.keys(m.lista().por_estado), ESTADOS_TAREFA);
});

test('bloqueio = cartão ou pergunta pendente, com o seq e o turno do pedido; resolvido, a tarefa anda; o resultado traz arquivo, comando, fonte lida e a entrega', async () => {
  const m = mundo(), s = m.h.novaSessao().sessao; m.h.definirModo(s, 'escrita_aprovada'); m.marca({ sessao: s });
  await m.turno(s, 'Grave a ata.', [chama('gravar_arquivo', { caminho: 'atas/ata.md', conteudo: '# Ata\n' })], [diz('Gravei a ata em atas/ata.md.')]);
  let t = m.ver(s); const ask = m.ev(s).find((e) => e.type === 'approval.ask');
  assert.equal(t.estado, 'esperando'); assert.deepEqual([t.bloqueio.tipo, t.bloqueio.seq, t.bloqueio.turno, t.bloqueio.ref], ['cartao', ask.seq, 1, ask.payload.id]); assert.ok(t.bloqueio.prazo > 0); assert.match(t.bloqueio.texto, /aprovar gravar_arquivo/);
  await m.aprova(s); t = m.ver(s);
  assert.equal(t.bloqueio.tipo, 'conferir'); assert.deepEqual(t.resultado.arquivos.map((a) => [a.turno, path.basename(a.caminho), a.acao]), [[1, 'ata.md', 'criado']]); assert.equal(t.resultado.entrega.texto, 'Gravei a ata em atas/ata.md.');
  assert.deepEqual(t.tempo.map((x) => x.tipo), ['tarefa', 'pedido', 'cartao', 'cartao', 'arquivo', 'resposta']); assert.ok(t.tempo.every((x) => x.seq > 0 && m.ev(s)[x.seq - 1]), 'cada linha aponta um evento do registro');
  // pergunta
  await m.turno(s, 'Qual período?', [chama('perguntar', { pergunta: 'De qual mês é o fechamento?' })]);
  t = m.ver(s); assert.deepEqual([t.estado, t.bloqueio.tipo, t.bloqueio.turno], ['esperando', 'pergunta', 2]); assert.equal(m.ev(s)[t.bloqueio.seq - 1].type, 'question.ask');
  m.h.responderPergunta(s, { pergunta: m.h.desde(s).projecoes.perguntas[0].id, texto: 'outubro' }); await m.h.espera(s);
  assert.equal(m.ver(s).bloqueio.tipo, 'conferir');
  // comando na caixa (Controle total) e leitura
  m.h.definirModo(s, 'controle_total', { prazo: '1h', confirmacao: tokenDo(() => m.h.definirModo(s, 'controle_total', { prazo: '1h' })) });
  await m.turno(s, 'Rode os testes.', [chama('rodar_comando', { comando: 'node --test' })], [diz('Testes rodados.')]);
  t = m.ver(s); assert.deepEqual(t.resultado.comandos.map((c) => [c.turno, c.comando, c.ok]), [[3, 'node --test', true]]); assert.match(t.resultado.comandos[0].saida, /saida de node --test/); assert.match(t.resultado.comandos[0].resumo, /^rodou em caixa de areia/);
  assert.ok(t.tempo.some((x) => x.tipo === 'comando' && /caixa de areia/.test(x.texto))); assert.deepEqual(t.resultado.fontes_de_fora, ['caixa_de_areia']);
  assert.deepEqual(t.etapas.map((x) => x.estado), ['feita', 'feita', 'feita']); assert.equal(t.etapas_feitas, 3);
});

test('turno que abre plano vira tarefa sozinho (bloqueio: plano a decidir, etapas do plano); turno que cai = "parou" com o motivo', async () => {
  const m = mundo(), s = m.h.novaSessao().sessao; m.h.definirModo(s, 'escrita_aprovada'); m.h.planejar(s, true);
  await m.turno(s, 'Planeje a ata e a pendência.', [chama('propor_plano', { titulo: 'Ata e pendência', passos: [{ texto: 'Gravar a ata', escreve: ['atas/ata.md'] }, { texto: 'Abrir a pendência', escreve: ['pendência'] }] })]);
  const t = m.ver(s), pl = m.ev(s).find((e) => e.type === 'plan.proposed');
  assert.ok(t, 'nasceu sem gesto'); assert.equal(t.origem, 'plano'); assert.equal(t.objetivo, 'Ata e pendência'); assert.deepEqual([t.estado, t.bloqueio.tipo, t.bloqueio.seq], ['esperando', 'plano', pl.seq]);
  assert.deepEqual(t.etapas.map((x) => [x.texto, x.estado]), [['Gravar a ata', 'a decidir'], ['Abrir a pendência', 'a decidir']]); assert.equal(t.desde, pl.ts);
  assert.equal(m.marca({ sessao: s, criterio: 'as duas feitas' }).tarefa.origem, 'plano e gesto', 'tarefa nascida de plano aceita o gesto (para dar o critério)');
  const q = mundo(), s2 = q.h.novaSessao().sessao; q.marca({ sessao: s2 }); await q.turno(s2, 'Faça.', 'quebra');
  const t2 = q.ver(s2); assert.deepEqual([t2.estado, t2.bloqueio.tipo, t2.bloqueio.turno], ['parou', 'erro', 1]); assert.match(t2.bloqueio.texto, /o motor caiu/); assert.equal(q.ev(s2)[t2.bloqueio.seq - 1].type, 'turn.end');
  assert.deepEqual(q.lista().por_estado, { esperando: 0, andando: 0, parou: 1, concluida: 0 });
});

test('encerrar e reabrir ficam no registro; evento que não veio da tela não marca nem encerra; conversa tirada da lista some; reabrir o app retoma (é só o registro)', async () => {
  const m = mundo(), s = m.h.novaSessao().sessao, outra = m.h.novaSessao().sessao;
  await m.turno(s, 'Tarefa um.', [diz('feito')]); await m.turno(outra, 'Conversa dois.', [diz('ok')]);
  m.h.logDe(outra).acrescenta('task.marked', {}, { origem: 'servidor' }); assert.equal(m.ver(outra), null, 'evento forjado sem origem de tela não cria tarefa');
  m.marca({ sessao: s }); m.h.logDe(s).acrescenta('task.closed', { nota: 'forjado' }, { origem: 'servidor' }); assert.equal(m.ver(s).estado, 'esperando', 'evento forjado não encerra');
  const r = m.encerra({ sessao: s, nota: 'conferido' }), e = m.ev(s).at(-1);
  assert.deepEqual([e.type, e.origin, e.payload], ['task.closed', 'tela', { nota: 'conferido' }]); assert.equal(r.tarefa.estado, 'concluida'); assert.equal(r.tarefa.encerrada.nota, 'conferido'); assert.equal(r.tarefa.bloqueio, null);
  assert.throws(() => m.encerra({ sessao: s }), recusa(409));
  // reabrir o app: harness novo sobre o MESMO diretório; a tarefa é a mesma, sem nenhum arquivo próprio de tarefa
  assert.deepEqual(fs.readdirSync(path.join(m.casa, 'estado')).filter((n) => /taref/i.test(n)), []);
  m.h = m.cria(); m.liga(); assert.deepEqual(m.lista().tarefas.map((t) => [t.sessao, t.estado]), [[s, 'concluida']]);
  assert.equal(m.marca({ sessao: s }).tarefa.estado, 'esperando', 'marcar de novo reabre'); assert.equal(m.ver(s).encerrada, null);
  await m.turno(s, 'Outro pedido, depois.', [diz('ok')]); m.marca({ sessao: s, criterio: 'novo critério' }); m.encerra({ sessao: s }); m.marca({ sessao: s });
  assert.equal(m.ver(s).objetivo, 'Tarefa um.', 'o objetivo é o do nascimento: não muda ao guardar critério, encerrar ou reabrir'); assert.equal(m.ver(s).criterio, 'novo critério', 'reabrir sem critério mantém o último informado');
  assert.deepEqual(m.ver(s).tempo.filter((x) => x.tipo === 'tarefa').length, 6, 'cada marcar, encerrar e reabrir está na linha do tempo');
  m.ocultas.add(s); assert.deepEqual(m.lista().tarefas, []);
});
