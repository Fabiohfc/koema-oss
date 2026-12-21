// node --test teste/sala_teste.mjs    Fontes simuladas (com o formato das reais), relógio na mão, pasta temporária. Nada é executado.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarSala } from '../servidor/sala/sala.mjs';
import { criarColegas, conferirTetos, familiaDe, TETOS_PADRAO } from '../servidor/sala/colegas.mjs';
import { registrar, P } from '../servidor/sala/rotas.mjs';

const T = 1_900_000_000_000, min = 60e3;
const limpa = (s) => String(s).replace(/(token|senha|chave)=\S+/gi, '$1=•••'); // dublê da redação do app
// formato de `agentes()` da ponte
const AGENTES = () => ({
  tmux: [
    { nome: 'k-evolucao', criada: T - 90 * min, atividade: T - 10e3, anexada: false, pasta: '/casa/work/evolucao', comando: 'claude', precisa: null,
      tela: ['● Ran testes', '● Vou conferir o arquivo com token=abc123SEGREDO e seguir', '  mais uma linha'] },
    { nome: 'k-espera', criada: T - 50 * min, atividade: T - 7 * min, anexada: false, pasta: '/casa/work/espera', comando: 'codex', precisa: 'Do you want to proceed', tela: ['──────────────', 'Do you want to proceed?', '❯ 1. Yes'] },
    { nome: 'kapp-3', criada: T - 20 * min, atividade: T - 30 * min, anexada: true, pasta: null, comando: null, precisa: null, tela: [] },
    { nome: 'solta', criada: T - 5 * min, atividade: T - 2e3, anexada: false, pasta: null, comando: null, precisa: null, tela: ['compilando\u001b[0m\tagora'] },
  ],
  sessoes: [
    { id: 's1', origem: 'claude', estado: 'busy', pasta: '/casa/work/evolucao/', fazendo: 'npm test', desde: T - 30 * min, atualizado: T - 5e3 },
    { id: 's2', origem: 'codex', estado: 'waiting', pasta: '/casa/outro', fazendo: 'esperando senha=hunter2', desde: T - 9 * min, atualizado: T - 8 * min },
  ],
  antigas: 2,
  claude: [{ id: 'c1', projeto: '~/work/evolucao', atualizado: T - 4e3, passo: 'Edit: ajusta teste', tipo: 'ferramenta' }, { id: 'c2', projeto: '~/longe', atualizado: T - 3e3, passo: 'lendo', tipo: 'resposta' }, { id: 'c3', projeto: '~/velho', atualizado: T - 60 * min, passo: 'x', tipo: 'resposta' }],
});
// formato de `harness.precisaDeMim()`
const CAIXA = () => ({ total: 2, sessoes: [{ sessao: 'aaaa1111', titulo: 'Fechar o relatório com chave=XYZ', status: 'waiting', itens: [
  { id: 'aprovacao:9', tipo: 'aprovacao', titulo: 'aprovar gravar_arquivo', desde: T - 12 * min, prazo: T + 3 * min, turno: 2, ref: '9', adiado_ate: null },
  { id: 'regra:1', tipo: 'regra_criada', titulo: 'regra criada: confira', desde: T - 1 * min, adiado_ate: T + 60 * min },
  { id: 'nao-lida', tipo: 'nao_lida', titulo: 'resposta nova', desde: T }] }] });
// formato `koema.trajetoria/1` (sem conteúdo)
const TRAJ = () => [{ formato: 'koema.trajetoria/1', sessao: 'aaaa1111', turnos: [
  { turno: 1, inicio: T - 40 * min, ms: 60e3, desfecho: 'end', com_falha: false, desfeito: false, seq: [1, 9], pedido: { seq: 1, origem: 'tela', caracteres: 48 }, aprovacoes: [], chamadas: [{ id: 'c1', pai: 't1', tipo: 'ferramenta', nome: 'ler_arquivo', resultado: 'ok', ms: 20, seq: [3, 4] }] },
  { turno: 2, inicio: T - 13 * min, ms: null, desfecho: 'em curso', com_falha: false, desfeito: false, seq: [10, null], pedido: { seq: 10, origem: 'tela', caracteres: 20 },
    aprovacoes: [{ seq: 14, ferramenta: 'gravar_arquivo', resposta: 'pendente', por: null, espera_ms: null }],
    chamadas: [{ id: 'n1', pai: 't2', tipo: 'no', nome: 'Revisor', resultado: 'rodando', ms: null, seq: [12, null] }, { id: 'n0', pai: 't2', tipo: 'no', nome: 'Pesquisa', resultado: 'falha', ms: 900, seq: [11, 11] }] }] }];
const ASSIN = () => [{ id: 'p7', assinatura: 'codex', familia: 'codex', nuvem: true, estado: 'rodando', inicio: T - 20e3, fim: null, conversa: 'aaaa1111' }];
const fontes = (extra = {}) => ({ agentes: AGENTES, precisaDeMim: CAIXA, trajetorias: TRAJ, assinaturas: ASSIN, ...extra });
const sala = (f = fontes(), extra = {}) => criarSala({ fontes: f, limpa, agora: () => T, ...extra });

test('visão: quem trabalha agora, de onde veio e em quê, numa linha e sem segredo', async () => {
  const v = await sala().visao(), por = Object.fromEntries([...v.trabalhando, ...v.parados].map((c) => [c.id, c]));
  assert.deepEqual(Object.keys(por).sort(), ['assinatura:p7', 'conversa:aaaa1111', 'conversa:c2', 'pulso:s2', 'sub:aaaa1111:n1', 'tmux:k-espera', 'tmux:k-evolucao', 'tmux:kapp-3', 'tmux:solta']);
  assert.deepEqual([por['tmux:k-evolucao'].origem, por['tmux:kapp-3'].origem, por['tmux:solta'].origem, por['pulso:s2'].origem, por['sub:aaaa1111:n1'].origem, por['assinatura:p7'].origem, por['conversa:aaaa1111'].origem],
    ['sessao', 'terminal_app', 'fora_do_manifesto', 'agente_externo', 'subagente', 'assinatura', 'conversa']);
  assert.equal(por['tmux:k-evolucao'].em_que, 'npm test', 'o pulso da mesma pasta entra no cartão do terminal, não vira outro');
  assert.equal(por['tmux:k-evolucao'].estado, 'trabalhando');
  assert.equal(por['tmux:kapp-3'].estado, 'parado');
  assert.equal(por['tmux:k-espera'].estado, 'esperando_voce');
  assert.equal(por['tmux:solta'].em_que, 'compilando agora', 'sequência de cor some, tabulação vira espaço: uma linha só');
  assert.equal(por['sub:aaaa1111:n1'].de_quem, 'Fechar o relatório com chave=•••');
  assert.equal(por['assinatura:p7'].local, false);
  const tudo = JSON.stringify(v);
  for (const s of ['abc123SEGREDO', 'hunter2', 'XYZ']) assert.ok(!tudo.includes(s), `vazou ${s}`);
  assert.ok(!/[\n\t\u001b]/.test([...v.trabalhando, ...v.parados].map((c) => c.em_que).join('')), 'uma linha');
  assert.deepEqual(v.totais, { esperando: 3, trabalhando: 5, parados: 1, antigas_fora_da_lista: 2 });
  assert.ok(v.fontes.filter((f) => f.fonte !== 'passagens').every((f) => f.ok) && v.fontes.find((f) => f.fonte === 'passagens').motivo === 'não disponível: fonte não ligada');
});

test('visão: quem espera pelo dono e por quê, o mais antigo primeiro', async () => {
  const v = await sala().visao();
  assert.deepEqual(v.esperando.map((e) => [e.id, e.tipo, e.origem]), [['aaaa1111:aprovacao:9', 'aprovacao', 'conversa'], ['pulso:s2', 'agente', 'agente_externo'], ['tecla:k-espera', 'tecla', 'sessao']]);
  assert.equal(v.esperando[0].porque, 'pede aprovação para agir');
  assert.deepEqual(v.esperando[0].onde, { tela: 'conversa', sessao: 'aaaa1111', item: 'aprovacao:9' });
  assert.equal(v.esperando[2].porque, 'parou num aviso e espera você responder sim ou não');
  assert.equal(v.esperando[1].detalhe, 'esperando senha=•••');
  assert.ok(!v.esperando.some((e) => /regra|nao_lida/.test(e.id)), 'item adiado e resposta não lida não são "espera pelo dono"');
});

test('fonte que falha ou falta não derruba a visão; vazio dito por extenso; sem redação não monta', async () => {
  const v = await sala({ agentes: async () => { throw new Error('tmux caiu com token=zzz'); }, precisaDeMim: CAIXA, trajetorias: () => null }).visao();
  assert.deepEqual(v.fontes.map((f) => [f.fonte, f.ok]), [['agentes', false], ['precisaDeMim', true], ['trajetorias', false], ['assinaturas', false], ['passagens', false]]);
  assert.equal(v.fontes[0].motivo, 'não disponível: tmux caiu com token=•••');
  assert.equal(v.esperando.length, 1);
  const vazio = await sala({}).visao();
  assert.equal(vazio.vazio, 'Ninguém trabalhando. Chame um colega com @ na Conversa.');
  assert.deepEqual([vazio.esperando, vazio.trabalhando, vazio.parados], [[], [], []]);
  assert.throws(() => criarSala({ fontes: fontes() }), /injete `limpa`/);
});

test('linha do tempo: quem pediu o quê a quem, quando, com paginação', async () => {
  const s = sala(fontes({ passagens: () => [{ quando: T - 2 * min, de: 'dono', para: 'k-evolucao', pedido: 'roda de novo com senha=abc', resultado: 'entregue' }] }));
  const tudo = await s.linhaDoTempo({ limite: 100 });
  assert.equal(tudo.total, 6); assert.equal(tudo.proximo, null);
  assert.deepEqual(tudo.itens.map((p) => [p.de, p.para, p.resultado]), [
    ['dono', 'k-evolucao', 'entregue'], ['Koema', 'dono', 'esperando'], ['Koema', 'Revisor', 'rodando'], ['Koema', 'Pesquisa', 'falha'], ['dono', 'Koema', 'em curso'], ['dono', 'Koema', 'end']]);
  assert.equal(tudo.itens[0].pedido, 'roda de novo com senha=•••');
  assert.equal(tudo.itens[1].pedido, 'aprovar gravar_arquivo');
  assert.equal(tudo.itens[5].pedido, 'pedido de 48 caracteres', 'sem conteúdo: o pedido aparece por tamanho');
  assert.deepEqual(tudo.itens[2].ref, { sessao: 'aaaa1111', turno: 2, no: 'n1' });
  assert.ok(!tudo.itens.some((p) => p.para === 'ler_arquivo'), 'ferramenta não é passagem');
  const p1 = await s.linhaDoTempo({ limite: 4 }), p2 = await s.linhaDoTempo({ limite: 4, cursor: p1.proximo }), p3 = await s.linhaDoTempo({ limite: 4, cursor: '999' });
  assert.equal(p1.proximo, '4'); assert.equal(p2.proximo, null);
  assert.deepEqual([...p1.itens, ...p2.itens], tudo.itens);
  assert.deepEqual(p3.itens, []);
  assert.equal((await s.linhaDoTempo({ limite: 'x', cursor: '-5' })).itens.length, 6, 'parâmetro torto cai no padrão');
});

// ---------- cadastro de colegas ----------
const LANC = { claude: { familia: 'claude' }, 'claude-local': { familia: 'claude', local: true }, codex: { familia: 'codex' }, gemini: { familia: 'gemini' } };
const PAPEL = 'Lê o pedido fechado e a entrega e devolve passa ou não passa, com achados.';
const col = (o = {}) => ({ id: 'revisor', nome: 'Revisor', papel: PAPEL, origem: 'assinatura', motor: 'codex', pode: { ler: true }, ...o });
function cad(extra = {}) { const pasta = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sala-teste-')), 'colegas'); return { pasta, c: criarColegas({ pasta, lancadores: LANC, agora: () => T, ...extra }) }; }
const cods = (c, colega) => c.validar(colega).erros.map((e) => e.codigo);
const pega = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('devia ter recusado'); };

test('colegas: cadastro válido grava; família é derivada, não declarada', () => {
  const { pasta, c } = cad();
  const r = c.salvar(col({ familia: 'google' })); // o que o cadastro declarar é ignorado: vale a tabela
  assert.equal(r.colega.familia, 'codex'); assert.equal(r.colega.local, false);
  assert.deepEqual(r.colega.pode, { ler: true, gravar: false, terminal: false });
  assert.deepEqual(fs.readdirSync(pasta), ['revisor.json']);
  assert.equal(c.listar()[0].papel_alterado, false);
  assert.equal(c.salvar(col({ papel: `${PAPEL} E nada mais.` })).papel_mudou, true);
  assert.deepEqual(familiaDe('local:qwen3-coder-30b', {}), { familia: 'local:qwen', local: true });
  assert.equal(familiaDe('sessao:k-evolucao', LANC), null);
});

test('colegas: o que tem de reprovar', () => {
  const { c } = cad();
  c.salvar(col());                                                                     // revisor (codex, só lê)
  c.salvar(col({ id: 'mao', nome: 'Mao', origem: 'subagente', motor: 'local:qwen3', pode: { ler: true, gravar: true }, confidencial: 'so_local', revisado_por: 'revisor' }));
  c.salvar(col({ id: 'pesquisa', nome: 'Pesquisa', motor: 'claude', pode_pedir_a: ['revisor'] }));
  const casos = [
    ['revisor da mesma família', col({ id: 'exec', nome: 'Exec', motor: 'codex', revisado_por: 'revisor' }), 'mesma_familia'],
    ['revisor de família desconhecida', col({ id: 'exec', nome: 'Exec', origem: 'sessao', motor: 'sessao:k-x', revisado_por: 'revisor' }), 'familia_desconhecida'],
    ['revisor que não existe', col({ id: 'exec', nome: 'Exec', motor: 'claude', revisado_por: 'fantasma' }), 'colega_inexistente'],
    ['revisa a si mesmo', col({ revisado_por: 'revisor' }), 'revisa_a_si_mesmo'],
    ['revisor que grava', col({ id: 'exec', nome: 'Exec', motor: 'claude', revisado_por: 'mao' }), 'revisor_que_age'],
    ['revisor mudando para a família do revisado', col({ motor: 'local:qwen3', origem: 'subagente' }), 'mesma_familia'],
    ['aprovar em nome do dono (campo)', col({ id: 'x', nome: 'X', aprova: true }), 'agente_nao_aprova'],
    ['aprovar em nome do dono (permissão)', col({ id: 'x', nome: 'X', pode: { ler: true, aprovar: false } }), 'agente_nao_aprova'],
    ['assinatura que grava', col({ id: 'x', nome: 'X', pode: { ler: true, gravar: true } }), 'acima_do_teto'],
    ['subagente com terminal', col({ id: 'x', nome: 'X', origem: 'subagente', motor: 'local:gemma', pode: { terminal: true } }), 'acima_do_teto'],
    ['nuvem atendendo confidencial', col({ id: 'x', nome: 'X', confidencial: 'so_local' }), 'nao_e_local'],
    ['assinatura fora da tabela', col({ id: 'x', nome: 'X', motor: 'desconhecida' }), 'motor_desconhecido'],
    ['motor que não combina', col({ id: 'x', nome: 'X', origem: 'subagente', motor: 'codex' }), 'motor_nao_combina'],
    ['pede a quem não existe', col({ id: 'x', nome: 'X', pode_pedir_a: ['fantasma'] }), 'colega_inexistente'],
    ['profundidade: pede a quem já pede', col({ id: 'x', nome: 'X', pode_pedir_a: ['pesquisa'] }), 'profundidade'],
    ['lista maior que o teto de repasses', col({ id: 'x', nome: 'X', pode_pedir_a: ['revisor', 'mao', 'revisor', 'mao'] }), 'acima_do_teto'],
    ['nome repetido', col({ id: 'x', nome: 'revisor' }), 'nome_repetido'],
    ['nome com espaço', col({ id: 'x', nome: 'Meu Colega' }), 'nome_invalido'],
    ['papel curto', col({ id: 'x', nome: 'X', papel: 'revisa' }), 'papel_invalido'],
    ['campo desconhecido', col({ id: 'x', nome: 'X', executar: 'rm -rf' }), 'campo_desconhecido'],
    ['origem inventada', col({ id: 'x', nome: 'X', origem: 'robo' }), 'origem_invalida'],
  ];
  for (const [nome, colega, codigo] of casos) assert.ok(cods(c, colega).includes(codigo), `${nome}: esperava ${codigo}, veio ${cods(c, colega).join(',') || 'nada'}`);
  const e = pega(() => c.salvar(col({ id: 'exec', nome: 'Exec', motor: 'codex', revisado_por: 'revisor' })));
  assert.equal(e.status, 422); assert.match(e.extra.erros[0].mensagem, /família codex; troque um dos dois/);
  assert.equal(c.listar().length, 3, 'reprovado não vira arquivo');
  // o caminho certo: executor local revisado por assinatura de outra família
  assert.equal(c.listar().find((x) => x.id === 'mao').revisado_por, 'revisor');
});

test('tetos: padrões 1 / 3 / 1, configuráveis, e recusa no estouro', () => {
  assert.deepEqual({ ...TETOS_PADRAO }, { profundidade: 1, repasses_por_turno: 3, voltas_automaticas: 1 });
  assert.deepEqual({ ...conferirTetos({ repasses_por_turno: 5 }) }, { profundidade: 1, repasses_por_turno: 5, voltas_automaticas: 1 });
  assert.throws(() => conferirTetos({ profundidade: 9 })); assert.throws(() => conferirTetos({ custo: 1 })); assert.throws(() => conferirTetos({ voltas_automaticas: 1.5 }));
  const { c } = cad();
  c.salvar(col()); c.salvar(col({ id: 'mao', nome: 'Mao', origem: 'subagente', motor: 'local:qwen3', pode: { ler: true, gravar: true }, confidencial: 'so_local' }));
  c.salvar(col({ id: 'pesquisa', nome: 'Pesquisa', motor: 'claude', pode_pedir_a: ['revisor'] }));
  const r = (o) => c.conferirRepasse(o);
  assert.deepEqual(r({ de: 'dono', para: 'revisor' }), { ok: true, quem_pediu: 'dono', para: 'revisor' });
  assert.equal(r({ de: 'koema', para: 'revisor', repasses_no_turno: 2 }).ok, true);
  assert.equal(r({ de: 'koema', para: 'revisor', repasses_no_turno: 3 }).codigo, 'repasses');
  assert.equal(r({ de: 'pesquisa', para: 'revisor', profundidade: 1 }).codigo, 'profundidade');
  assert.equal(r({ de: 'pesquisa', para: 'mao' }).codigo, 'fora_da_lista');
  assert.equal(r({ de: 'koema', para: 'mao', volta_automatica: true, voltas: 0 }).ok, true);
  assert.equal(r({ de: 'koema', para: 'mao', volta_automatica: true, voltas: 1 }).codigo, 'voltas');
  assert.equal(r({ de: 'koema', para: 'revisor', pedido: { texto: 'ok', aprovar: 'sim' } }).codigo, 'agente_nao_aprova');
  assert.equal(r({ de: 'koema', para: 'revisor', pedido: { confirmacao: 'texto exato' } }).codigo, 'agente_nao_aprova');
  assert.equal(r({ de: 'koema', para: 'revisor', confidencial: true }).codigo, 'confidencial');
  assert.equal(r({ de: 'koema', para: 'mao', confidencial: true }).ok, true);
  assert.equal(r({ de: 'intruso', para: 'mao' }).codigo, 'colega_inexistente');
  const solto = cad({ tetos: { profundidade: 2, repasses_por_turno: 1 } }).c;
  assert.equal(solto.tetos.profundidade, 2);
});

test('colegas: confirmação pelo texto exato quando injetada; sessão encerrada aparece com o motivo; rotas', async () => {
  const pedidos = [];
  const { c } = cad({ exigeConfirmacao: (corpo, resumo) => { pedidos.push(resumo); if (corpo.confirmacao !== resumo) { const e = new Error('confirme'); e.status = 428; e.extra = { resumo }; throw e; } }, sessoes: (n) => n === 'k-viva' });
  const e = pega(() => c.salvar(col()));
  assert.equal(e.status, 428); assert.ok(e.extra.resumo.includes(PAPEL), 'o cartão mostra o papel inteiro');
  assert.equal(c.listar().length, 0);
  c.salvar({ ...col(), confirmacao: pedidos[0] });
  c.salvar({ ...col({ id: 'longo', nome: 'Longo', origem: 'sessao', motor: 'sessao:k-morta', pode: { ler: true, terminal: true } }), confirmacao: `Colega Longo (sessao, sessao:k-morta). Papel:\n${PAPEL}` });
  assert.deepEqual(c.listar().map((x) => [x.id, x.disponivel.ok]), [['longo', false], ['revisor', true]]);
  assert.equal(c.listar()[0].disponivel.motivo, 'não disponível: sessão encerrada');
  const L = new Map(), E = new Map();
  registrar({ leitura: (k, f) => L.set(k, f), escrita: (k, f) => E.set(k, f) }, { sala: sala(), colegas: c });
  assert.deepEqual([...L.keys(), ...E.keys()].map((k) => k.replace(P, '')), ['/visao', '/linha-do-tempo', '/colegas', '/colegas/conferir', '/colegas/salvar', '/colegas/remover', '/colegas/trio-pronto']);
  assert.equal((await L.get(`${P}/visao`)()).totais.esperando, 3);
  assert.equal((await L.get(`${P}/linha-do-tempo`)(new URLSearchParams({ limite: '2' }))).itens.length, 2);
  assert.equal(L.get(`${P}/colegas`)().tetos.repasses_por_turno, 3);
  assert.equal(E.get(`${P}/colegas/conferir`)(col({ id: 'x', nome: 'X', aprova: true })).ok, false);
  assert.throws(() => criarColegas({ lancadores: LANC }).salvar(col()), /não disponível: pasta de colegas/);
});

test('colegas: remover apaga arquivo e recusa quando há dependentes', () => {
  const { c } = cad();
  c.salvar(col({ id: 'a', nome: 'Aaaa', motor: 'claude', pode: { ler: true } }));
  c.salvar(col({ id: 'b', nome: 'Bbbb', motor: 'codex', revisado_por: 'a' }));
  const e1 = pega(() => c.remover('a'));
  assert.equal(e1.status, 409, 'recusa remoção com dependente');
  assert.ok(e1.extra?.dependentes?.includes('b'), 'lista dependentes');
  c.remover('b'); // remove dependente primeiro
  assert.equal(c.listar().length, 1, 'ainda tem A');
  c.remover('a');
  assert.equal(c.listar().length, 0, 'A removido');
  const e2 = pega(() => c.remover('a'));
  assert.equal(e2.status, 404, 'remover inexistente dá 404');
});

test('colegas: trio-pronto cria 3 colegas e recusa motor igual entre executor e revisor', () => {
  const { c } = cad();
  const E = new Map();
  registrar({ leitura: () => {}, escrita: (k, f) => E.set(k, f) }, { sala: sala(), colegas: c });
  const trioFn = E.get(`${P}/colegas/trio-pronto`);
  assert.ok(trioFn, 'rota trio-pronto registrada');
  const r = trioFn({ prefixo: 'teste', motor_pergunta: 'local:qwen', motor_executa: 'local:llama', motor_revisa: 'local:gemma' });
  assert.deepEqual(r.criados.sort(), ['teste-executa', 'teste-pergunta', 'teste-revisa']);
  assert.equal(c.listar().length, 3);
  // Regra dura: mesmo motor entre executor e revisor
  const e = pega(() => trioFn({ prefixo: 'falha', motor_pergunta: 'local:qwen', motor_executa: 'local:mesmo', motor_revisa: 'local:mesmo' }));
  assert.ok(e.message.includes('mesmo motor'), 'recusa motor igual');
});

test('D626: frentes na MESMA pasta viram uma linha cada, com o nome da sessão, sem grudar pulso/conversa da pasta', async () => {
  const ag = () => ({ tmux: [
    { nome: 'app', criada: T - 60 * min, atividade: T - 5e3, anexada: true, pasta: '/casa', comando: 'claude', precisa: null, tela: ['● Rodando a suíte do app'] },
    { nome: 'orcamento-bp', criada: T - 60 * min, atividade: T - 40 * min, anexada: true, pasta: '/casa', comando: 'claude', precisa: null, tela: ['● Planilha v12 gravada'] },
  ], sessoes: [{ id: 's9', origem: 'claude', estado: 'busy', pasta: '/casa', fazendo: 'outra coisa', desde: T - min, atualizado: T - 1e3 }], antigas: 0, claude: [] });
  const v = await sala(fontes({ agentes: ag })).visao(), por = Object.fromEntries([...v.trabalhando, ...v.parados].map((c) => [c.id, c]));
  assert.equal(por['tmux:app'].nome, 'app');
  assert.equal(por['tmux:orcamento-bp'].nome, 'orcamento-bp');
  assert.equal(por['tmux:app'].estado, 'trabalhando');
  assert.equal(por['tmux:orcamento-bp'].estado, 'parado');
  assert.match(por['tmux:app'].em_que, /Rodando a suíte do app/, 'o que faz agora vem da tela da PRÓPRIA sessão, não do pulso da pasta');
  assert.match(por['tmux:orcamento-bp'].em_que, /Planilha v12 gravada/);
});

test('D626 (no instalado): frente com `pulso_id` usa o pulso da PRÓPRIA sessão para "o que faz agora", não o painel do mod na tela', async () => {
  const ag = () => ({ tmux: [
    { nome: 'app', criada: T - 60 * min, atividade: T - 5e3, anexada: true, pasta: '/casa', comando: 'claude', precisa: null, tela: ['● full  $20.  last  1h  Review  Audit'], pulso_id: 'claude-aaa', claude_id: 'aaa-conv' },
    { nome: 'orcamento-bp', criada: T - 60 * min, atividade: T - 5e3, anexada: true, pasta: '/casa', comando: 'claude', precisa: null, tela: ['● full  $14.20'], pulso_id: 'claude-bbb' },
  ], sessoes: [
    { id: 'claude-aaa', origem: 'Claude', estado: 'busy', pasta: '/casa', fazendo: 'Rodando a suíte do app', desde: T - min, atualizado: T - 1e3 },
    { id: 'claude-bbb', origem: 'Claude', estado: 'idle', pasta: '/casa', fazendo: 'Planilha v12 gravada', desde: T - min, atualizado: T - 1e3 },
  ], antigas: 0, claude: [{ id: 'aaa-conv', projeto: '~/work/app', atualizado: T - 2e3, passo: 'Bash: npm test', tipo: 'ferramenta' }] });
  const v = await sala(fontes({ agentes: ag })).visao(), por = Object.fromEntries([...v.trabalhando, ...v.parados].map((c) => [c.id, c]));
  assert.equal(por['tmux:app'].em_que, 'Rodando a suíte do app');
  assert.equal(por['tmux:orcamento-bp'].em_que, 'Planilha v12 gravada');
  assert.equal(por['pulso:claude-aaa'], undefined, 'o pulso usado não vira um cartão a mais');
  assert.equal(por['conversa:aaa-conv'], undefined, 'a conversa do Claude da própria frente também não vira cartão a mais');
  assert.equal(por['tmux:app'].estado, 'trabalhando'); assert.equal(por['tmux:orcamento-bp'].estado, 'parado', 'pulso parado manda, mesmo com a tela redesenhando');
});

test('Sala 18/11: frente marcada mostra o ASSUNTO da ordem (ou a última fala), nunca o comando cru do pulso; parada continua frente', async () => {
  const ag = () => ({ tmux: [
    { nome: 'app', criada: T - 60 * min, atividade: T - 5e3, anexada: true, pasta: '/casa', comando: 'claude', precisa: null, tela: ['● Rodando a suíte'], pulso_id: 'claude-aaa', frente: true, assunto: 'app Koema' },
    { nome: 'principal', criada: T - 60 * min, atividade: T - 5e3, anexada: true, pasta: '/casa', comando: 'claude', precisa: null, tela: ['● Ainda pendente no painel: D625'], pulso_id: 'claude-bbb', frente: true, assunto: null },
  ], sessoes: [
    { id: 'claude-aaa', origem: 'Claude', estado: 'busy', pasta: '/casa', fazendo: 'Bash: sleep 10; curl -s', desde: T - min, atualizado: T - 1e3 },
    { id: 'claude-bbb', origem: 'Claude', estado: 'idle', pasta: '/casa', fazendo: 'mcp__koema-kernel__koema_quadro', desde: T - min, atualizado: T - 1e3 },
  ], antigas: 0, claude: [] });
  const v = await sala(fontes({ agentes: ag })).visao(), por = Object.fromEntries([...v.trabalhando, ...v.parados].map((c) => [c.id, c]));
  assert.equal(por['tmux:app'].em_que, 'app Koema'); assert.equal(por['tmux:app'].frente, true); assert.equal(por['tmux:app'].estado, 'trabalhando');
  assert.equal(por['tmux:principal'].em_que, 'Ainda pendente no painel: D625'); assert.equal(por['tmux:principal'].frente, true); assert.equal(por['tmux:principal'].estado, 'parado');
  assert.equal(por['tmux:principal'].atualizado, T - min, 'frente: o tempo é desde quando está parada (pulso.desde), não a tela redesenhando');
  assert.equal(por['tmux:app'].atualizado, T - 1e3, 'frente trabalhando: o tempo é a última atualização do pulso ("agora"), não desde quando começou');
});

test('Sala 18/11 (pendência 5): sessão de agente sem fala narrada não mostra a barra do mod; terminal comum ainda usa a última linha', async () => {
  const BARRA = 'Review Audit Board · full  $20 · ctx 41%';
  const ag = () => ({ tmux: [
    { nome: 'k-c8b', criada: T - 60 * min, atividade: T - 5e3, anexada: false, pasta: '/casa/work/c8b', comando: 'claude-8', precisa: null, tela: ['╭───╮', '│ > │', BARRA] },
    { nome: 'k-frente-sem-ordem', criada: T - 60 * min, atividade: T - 5e3, anexada: false, pasta: '/casa/x', comando: 'codex', precisa: null, tela: [BARRA], frente: true, assunto: null },
    { nome: 'solta2', criada: T - 60 * min, atividade: T - 5e3, anexada: false, pasta: '/casa/work/solta2', comando: 'bash', precisa: null, tela: ['make: compilando agora'] },
  ], sessoes: [], antigas: 0, claude: [] });
  const v = await sala(fontes({ agentes: ag })).visao(), todos = [...v.trabalhando, ...v.parados], txt = todos.map((c) => c.em_que || '').join(' | ');
  assert.ok(!txt.includes('Review') && !txt.includes('$20'), `a barra do mod não vira "o que faz agora": ${txt}`);
  assert.ok(txt.includes('make: compilando agora'), 'terminal comum segue mostrando a última linha');
});

test('Sala 19/11 (pendência 5, achado ao vivo): a barra do mod COM bullet "●" também não vira "o que faz agora" (k-c8b/k-evolucao reais)', async () => {
  const BARRA_COM_BULLET = '● full  $0.98  last $0.00  17h 6m                 Review  Audit  Board  Details [-]';
  const ag = () => ({ tmux: [
    { nome: 'k-c8b', criada: T - 60 * min, atividade: T - 5e3, anexada: false, pasta: '/casa/work/c8b', comando: 'claude-8', precisa: null,
      tela: ['● Please run /login · API Error: 403 IP não autorizado', BARRA_COM_BULLET, '❯ Once fixed, resend your message'] },
  ], sessoes: [], antigas: 0, claude: [] });
  const v = await sala(fontes({ agentes: ag })).visao(), todos = [...v.trabalhando, ...v.parados], txt = todos.map((c) => c.em_que || '').join(' | ');
  assert.ok(!txt.includes('Review') && !txt.includes('0.98'), `a barra do mod com bullet não vira "o que faz agora": ${txt}`);
});
