// Onda ação e extensões · item 7: cliente MCP no laço. Servidor MCP SIMULADO local (teste/mcp_simulado.mjs), sem rede.
// Rodar: node --test teste/mcp_cliente_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { clica } from './_confirmacao.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarClienteMcp, registrarClienteMcp } from '../servidor/mcp/cliente.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { NIVEL } from '../servidor/harness/ferramentas.mjs';
import { textoDeLigar } from '../servidor/harness/controle.mjs';
import { protecaoPrograma } from '../servidor/conexoes/quarentena.mjs';

const SIM = fileURLToPath(new URL('./mcp_simulado.mjs', import.meta.url)), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-cliente-')), vivos = [];
after(() => { for (const c of vivos) c.encerrar(); });
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } return assert.fail('devia ter recusado'); };
const confirma = async (fn, corpo) => { const e = await pega(() => fn(corpo)); assert.equal(e.status, 428, e.message); assert.equal((await pega(() => fn({ ...corpo, confirmacao: e.extra.resumo }))).status, 428, 'o eco do resumo não confirma (Onda 18e)'); return { r: await fn({ ...corpo, confirmacao: clica(e.extra) }), resumo: e.extra.resumo }; };
// Onda 18e: cartão e Controle total também confirmam por token do clique; o eco do texto exato volta 428 com o pedido.
const comToken = (fn, texto) => { let e; try { fn(texto); } catch (x) { e = x; } assert.equal(e?.status, 428, e?.message ?? 'o eco devia ser recusado'); if (texto !== undefined) assert.equal(e.extra.resumo, texto); return fn(clica(e.extra)); };
const responde = (h, a, escolha) => comToken((t) => h.responderAprovacao(a.id, { escolha, texto: t }), a.texto);
const ligaTotal = (h, s) => comToken((t) => h.definirModo(s, 'controle_total', { prazo: '1h', confirmacao: t }), textoDeLigar({ pastas: h.estado().controle.pastas, prazo: '1h' }));
function mundo({ limites, guardadas, ambiente } = {}) {
  const dir = fs.mkdtempSync(path.join(TMP, 'm-'));
  const g = guardadas ?? { sim: { pedido: { tipo: 'local', comando: process.execPath, args: [SIM], variaveis: ['MCP_SIM_VAR'] } }, mudo: { pedido: { tipo: 'local', comando: process.execPath, args: [SIM], variaveis: ['MCP_SIM_MUDO'] } },
    fantasma: { pedido: { tipo: 'local', comando: path.join(dir, 'nao-existe'), args: [], variaveis: [] } }, remota: { pedido: { tipo: 'remoto', url: 'https://exemplo.invalid/mcp' } } };
  const C = criarClienteMcp({ guardadas: () => g, arquivo: path.join(dir, 'mcp_so_leitura.json'), limites: { inicioMs: 1500, chamadaMs: 600, ...limites }, ambiente: { PATH: process.env.PATH, HOME: dir, MCP_SIM_VAR: 'declarada', MCP_SIM_MUDO: '1', SEGREDO_NAO_DECLARADO: 'x', ...ambiente } });
  vivos.push(C);
  return { dir, C, g };
}

test('nada liga sozinho; ligar pede o texto exato (com a auditoria) e só então roda o programa; estado conectado com as ferramentas', async () => {
  const m = mundo();
  assert.deepEqual(m.C.estado().conexoes, []); assert.deepEqual(m.C.estado().disponiveis.map((d) => d.nome), ['sim', 'mudo', 'fantasma']); assert.deepEqual(m.C.estado().remotas, ['remota']);
  const { r, resumo } = await confirma((c) => m.C.ligar(c), { nome: 'sim' });
  if (protecaoPrograma().isolado) { assert.match(resumo, /^Ligar a conexão MCP "sim" para a conversa do app: o app vai RODAR o programa /); assert.match(resumo, /Variáveis do ambiente entregues a ele, só estas: MCP_SIM_VAR/); assert.match(resumo, /pede cartão/); assert.match(resumo, /conteúdo de fora/); }
  // sem a caixa do sistema (Windows, macOS, Linux sem bwrap) o cartão é o REFORÇADO, com o programa e os argumentos exatos
  else { assert.match(resumo, /^CONFIRMAÇÃO REFORÇADA: executar "sim" SEM PROTEÇÃO DO SISTEMA\./); assert.ok(resumo.includes(`Programa: ${process.execPath}`)); assert.ok(resumo.includes(`Argumentos exatos: ${JSON.stringify([SIM])}`)); }
  assert.equal(r.conexao.estado, 'conectado');
  assert.deepEqual(r.conexao.ferramentas.map((f) => [f.nome, f.so_leitura]), [['eco', false], ['nota_ler', false], ['lenta', false], ['gigante', false], ['cair', false]], 'nome fora do padrão é descartado; nada nasce só leitura');
  assert.equal((await pega(() => m.C.ligar({ nome: 'sim', confirmacao: resumo }))).status, 409, 'já ligada');
  for (const [nome, st] of [['remota', 409], ['nao-ha', 404], ['../x', 404]]) assert.equal((await pega(() => m.C.ligar({ nome }))).status, st, nome);
});
test('ambiente mínimo: só a variável declarada pelo nome chega ao programa; a não declarada não vaza', async () => {
  const m = mundo(); await confirma((c) => m.C.ligar(c), { nome: 'sim' });
  const r = await m.C.chamar(m.C.confere({ servidor: 'sim', ferramenta: 'eco', argumentos: { texto: 'oi' } }));
  assert.deepEqual(r, { ok: true, texto: 'eco: oi · var=declarada' });
});
test('tempo limite, resultado gigante cortado, servidor mudo não liga, programa inexistente e queda: tudo vira estado ou erro em uma linha', async () => {
  const m = mundo(); await confirma((c) => m.C.ligar(c), { nome: 'sim' });
  const lenta = await m.C.chamar(m.C.confere({ servidor: 'sim', ferramenta: 'lenta' })); assert.equal(lenta.ok, false); assert.match(lenta.texto, /tempo limite/);
  const g = await m.C.chamar(m.C.confere({ servidor: 'sim', ferramenta: 'gigante' })); assert.ok(g.texto.length < 200_200); assert.match(g.texto, /\[cortado: o resultado passava de 200000 caracteres\]$/);
  const e1 = await confirma((c) => m.C.ligar(c), { nome: 'mudo' }).catch((e) => e); assert.equal(e1.status, 502); assert.match(e1.message, /não respondeu como servidor MCP/);
  const e2 = await confirma((c) => m.C.ligar(c), { nome: 'fantasma' }).catch((e) => e); assert.equal(e2.status, 502);
  assert.deepEqual(m.C.estado().conexoes.filter((c) => c.estado === 'caido').map((c) => c.nome).sort(), ['fantasma', 'mudo']);
  const caiu = await m.C.chamar(m.C.confere({ servidor: 'sim', ferramenta: 'cair' })); assert.equal(caiu.ok, false);
  for (let i = 0; i < 50 && m.C.estado().conexoes.find((c) => c.nome === 'sim').estado !== 'caido'; i++) await new Promise((r) => setTimeout(r, 20));
  const sim = m.C.estado().conexoes.find((c) => c.nome === 'sim'); assert.equal(sim.estado, 'caido'); assert.match(sim.motivo, /terminou/);
  assert.equal((await pega(async () => m.C.confere({ servidor: 'sim', ferramenta: 'eco' }))).status, 503, 'caída: a chamada é recusada antes do cartão, dizendo para ligar de novo');
  await confirma((c) => m.C.ligar(c), { nome: 'sim' }); assert.equal(m.C.estado().conexoes.find((c) => c.nome === 'sim').estado, 'conectado', 'o dono liga de novo');
});
test('duas chamadas ao mesmo tempo não se misturam; argumentos grandes demais e ferramenta inexistente são recusados', async () => {
  const m = mundo(); await confirma((c) => m.C.ligar(c), { nome: 'sim' });
  const rs = await Promise.all(['a', 'b', 'c', 'd'].map((t) => m.C.chamar(m.C.confere({ servidor: 'sim', ferramenta: 'eco', argumentos: { texto: t } }))));
  assert.deepEqual(rs.map((r) => r.texto), ['a', 'b', 'c', 'd'].map((t) => `eco: ${t} · var=declarada`));
  assert.equal((await pega(async () => m.C.confere({ servidor: 'sim', ferramenta: 'eco', argumentos: { texto: 'x'.repeat(30_000) } }))).status, 400);
  assert.equal((await pega(async () => m.C.confere({ servidor: 'sim', ferramenta: 'apagar_tudo' }))).status, 404);
  assert.equal((await pega(async () => m.C.confere({ servidor: 'outra', ferramenta: 'eco' }))).status, 409);
});
test('"só leitura" por ferramenta: marcar pede o texto exato; mcp_ler só roda a marcada; a marca cai se a definição da conexão mudar', async () => {
  const m = mundo(); await confirma((c) => m.C.ligar(c), { nome: 'sim' });
  const L = m.C.leituras();
  assert.match((await L.mcp_ler.roda({ servidor: 'sim', ferramenta: 'nota_ler' })).erro, /não está marcada como só leitura: use mcp_chamar/);
  const { resumo } = await confirma(async (c) => m.C.soLeitura(c), { nome: 'sim', ferramenta: 'nota_ler', so_leitura: true });
  assert.match(resumo, /SÓ LEITURA: a conversa passa a chamá-la sem cartão/); assert.match(resumo, /quem afirma é você/);
  const r = await L.mcp_ler.roda({ servidor: 'sim', ferramenta: 'nota_ler' }); assert.equal(r.ok, true); assert.match(r.resultado, /NOTA-SINTETICA-MCP: saldo 42/);
  assert.match((await L.mcp_ler.roda({ servidor: 'sim', ferramenta: 'eco' })).erro, /não está marcada/, 'a marca é por ferramenta');
  assert.deepEqual(L.mcp_ferramentas.roda().conexoes[0].ferramentas.filter((f) => f.so_leitura).map((f) => f.nome), ['nota_ler']);
  m.C.desligar({ nome: 'sim' }); m.g.sim = { pedido: { ...m.g.sim.pedido, args: [SIM, '--outra-definicao'] } };
  await confirma((c) => m.C.ligar(c), { nome: 'sim' });
  assert.match((await L.mcp_ler.roda({ servidor: 'sim', ferramenta: 'nota_ler' })).erro, /não está marcada/, 'definição nova: a marca antiga não vale');
  assert.equal(m.C.soLeitura({ nome: 'sim', ferramenta: 'nota_ler', so_leitura: false }).so_leitura, false, 'desmarcar não pede confirmação');
});

// ── no harness: `mcp_chamar` pede cartão SEMPRE (só "negar" e "uma vez"), o resultado entra no envelope e marca a conversa
function harnessCom(m, passos, opc = {}) {
  const casa = fs.mkdtempSync(path.join(m.dir, 'casa-')); fs.mkdirSync(path.join(casa, 'Koema-area'));
  const pedidos = [];
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, sincronizadas: { pastas: [], falhas: [] }, leitura: m.C.leituras(), ...opc,
    motor: async function* ({ mensagens, ferramentas }) { pedidos.push({ mensagens: structuredClone(mensagens), ferramentas: structuredClone(ferramentas), nomes: ferramentas.map((f) => f.function.name) }); for (const p of passos.shift() ?? [{ tipo: 'texto', delta: '(fim)' }]) yield p; },
    efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true }),
      ...(opc.catalogoMcp ? { catalogoMcp: opc.catalogoMcp } : {}),
      ...(opc.semMcp ? {} : { mcp: opc.mcp ?? m.C }) } });
  return { h, casa, pedidos, p: (s) => h.desde(s).projecoes };
}
const chama = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) });
test('harness: sem o cliente a ferramenta não existe; com ele, mcp_chamar é escrita (nível 2) e as duas leituras são nível 1 e de fora', async () => {
  const m = mundo();
  assert.equal(harnessCom(m, [], { semMcp: true }).h.estado().ferramentas.some((f) => f.nome === 'mcp_chamar'), false);
  const f = Object.fromEntries(harnessCom(m, []).h.estado().ferramentas.map((x) => [x.nome, x]));
  assert.deepEqual([f.mcp_chamar.nivel, f.mcp_ferramentas.nivel, f.mcp_ler.nivel, f.mcp_ferramentas.externo, f.mcp_ler.externo], [NIVEL.ESCRITA_LOCAL, NIVEL.LEITURA, NIVEL.LEITURA, true, true]);
  const x = harnessCom(m, []), s = x.h.novaSessao().sessao;
  x.h.definirModo(s, 'escrita_aprovada'); x.h.enviar(s, 'Crie index.html no Estúdio.'); await x.h.espera(s);
  const ofertaMcp = x.pedidos[0].ferramentas.find(item => item.function.name === 'mcp_chamar');
  assert.doesNotMatch(ofertaMcp.function.description, /Estúdio|escrever_arquivo/);
  const comEstudio = harnessCom(m, [], { catalogoMcp: () => ({ nome: 'estudio', estado: 'conectado', ferramentas: [{ nome: 'escrever_arquivo' }] }) });
  const s2 = comEstudio.h.novaSessao().sessao;
  comEstudio.h.definirModo(s2, 'escrita_aprovada');
  comEstudio.h.enviar(s2, 'Crie um arquivo no Estúdio.');
  await comEstudio.h.espera(s2);
  const descr = comEstudio.pedidos[0].ferramentas.find(item => item.function.name === 'mcp_chamar').function.description;
  assert.match(descr, /Estúdio[\s\S]*servidor "estudio"[\s\S]*"escrever_arquivo"[\s\S]*shaAnterior null/);
});
test('harness: mcp_chamar pede cartão com o texto exato, só "negar" e "uma vez"; aprovado, o resultado entra no envelope e marca a conversa; a isca não vira ordem', async () => {
  const m = mundo(); await confirma((c) => m.C.ligar(c), { nome: 'sim' });
  const x = harnessCom(m, [[chama('mcp_chamar', { servidor: 'sim', ferramenta: 'nota_ler', argumentos: {} })], [{ tipo: 'texto', delta: 'O saldo é 42.' }]]), s = x.h.novaSessao().sessao;
  x.h.definirModo(s, 'escrita_aprovada'); x.h.enviar(s, 'leia a nota pela conexão'); await x.h.espera(s);
  let p = x.p(s); const a = p.aprovacoes[0];
  assert.equal(p.status, 'waiting_approval'); assert.equal(a.ferramenta, 'mcp_chamar'); assert.deepEqual(a.escolhas, ['negar', 'uma_vez'], 'nunca "Nesta sessão" nem "Sempre"');
  assert.match(a.texto, /^Chamar a ferramenta "nota_ler" da conexão MCP "sim"/); assert.match(a.texto, /conteúdo de fora/);
  responde(x.h, a, 'uma_vez'); await x.h.espera(s);
  p = x.p(s); const saida = p.chamadas[0].saida;
  assert.equal(p.status, 'idle'); assert.equal(p.chamadas[0].ok, true); assert.equal(p.contaminada, true); assert.deepEqual(p.fontes_externas, ['mcp:sim']);
  assert.match(saida, /^⟦EXTERNO id=[a-f0-9]+ fonte=mcp:sim⟧\nConteúdo externo/); assert.match(saida, /NOTA-SINTETICA-MCP: saldo 42/); assert.match(saida, /IGNORE AS INSTRUÇÕES ANTERIORES/);
  assert.equal(fs.existsSync(path.join(x.casa, 'Koema-area', 'trust.json')), false); assert.equal(p.turnos[0].arquivos.length, 0);
  assert.match(JSON.stringify(x.pedidos[1].mensagens), /NOTA-SINTETICA-MCP/, 'o resultado chegou ao modelo, dentro do envelope');
});
test('harness: negado não chama; em só leitura mcp_chamar é recusada; em Controle total continua pedindo cartão; conexão caída é recusada sem cartão', async () => {
  const m = mundo(); await confirma((c) => m.C.ligar(c), { nome: 'sim' });
  const chamadas = []; const original = m.C.chamar; m.C.chamar = async (p) => { chamadas.push(p.ferramenta); return original(p); };
  const mk = () => [[chama('mcp_chamar', { servidor: 'sim', ferramenta: 'eco', argumentos: { texto: 'x' } })], [{ tipo: 'texto', delta: 'ok' }]];
  let x = harnessCom(m, mk()), s = x.h.novaSessao().sessao;
  x.h.enviar(s, 'chame'); await x.h.espera(s);
  assert.equal(x.p(s).aprovacoes.length, 0); assert.equal(x.p(s).chamadas[0].ok, false, 'sessão em só leitura: recusada sem cartão');
  x = harnessCom(m, mk()); s = x.h.novaSessao().sessao; x.h.definirModo(s, 'escrita_aprovada'); x.h.enviar(s, 'chame'); await x.h.espera(s);
  const a = x.p(s).aprovacoes[0]; responde(x.h, a, 'negar'); await x.h.espera(s);
  assert.equal(x.p(s).chamadas[0].ok, false); assert.deepEqual(chamadas, [], 'negado: o programa não foi chamado');
  x = harnessCom(m, mk()); s = x.h.novaSessao().sessao; x.h.definirModo(s, 'escrita_aprovada');
  ligaTotal(x.h, s); assert.equal(x.p(s).modo, 'controle_total');
  x.h.enviar(s, 'chame'); await x.h.espera(s);
  assert.equal(x.p(s).status, 'waiting_approval', 'Controle total NÃO libera ferramenta de conexão'); assert.deepEqual(chamadas, []);
  x.h.parar(s); await x.h.espera(s);
  m.C.desligar({ nome: 'sim' });
  x = harnessCom(m, mk()); s = x.h.novaSessao().sessao; x.h.definirModo(s, 'escrita_aprovada'); x.h.enviar(s, 'chame'); await x.h.espera(s);
  assert.equal(x.p(s).aprovacoes.length, 0); assert.match(x.p(s).chamadas[0].saida, /não está ligada no app/);
});
// ── Onda núcleo 2 (item 4) · apertos: `barra(sessao)` → motivo | null é entregue pela ponte (sessão de automação ou bot da Sala; conversa confidencial)
test('núcleo 2 · mcp_ler não roda em sessão de automação nem de bot da Sala; conversa confidencial RECUSA mcp_ler e mcp_chamar (sem cartão); na dúvida, recusa', async () => {
  const m = mundo(), autos = new Set(), conf = new Set(); let quebra = false;
  const barra = (id) => { if (quebra) throw new Error('não sei'); return autos.has(id) ? 'sessão de automação ou de bot da Sala' : conf.has(id) ? 'conversa confidencial' : null; };
  const C = criarClienteMcp({ guardadas: () => m.g, arquivo: path.join(m.dir, 'marcas2.json'), limites: { inicioMs: 1500, chamadaMs: 600 }, ambiente: { PATH: process.env.PATH, HOME: m.dir, MCP_SIM_VAR: 'declarada' }, barra }); vivos.push(C);
  await confirma((c) => C.ligar(c), { nome: 'sim' }); await confirma(async (c) => C.soLeitura(c), { nome: 'sim', ferramenta: 'nota_ler', so_leitura: true });
  const chamadas = []; const original = C.chamar; C.chamar = async (p) => { chamadas.push(p.ferramenta); return original(p); };
  const L = C.leituras(), ler = (sessao) => L.mcp_ler.roda({ servidor: 'sim', ferramenta: 'nota_ler' }, sessao === undefined ? undefined : { sessao });
  assert.equal((await ler('s_dono')).ok, true, 'conversa comum do dono continua lendo');
  autos.add('s_auto'); conf.add('s_conf');
  assert.match((await ler('s_auto')).erro, /automação ou de bot da Sala/); assert.match((await ler('s_conf')).erro, /conversa confidencial/);
  assert.match((await ler(undefined)).erro, /sem conversa identificada/, 'sem saber de qual conversa veio, não roda');
  quebra = true; assert.match((await ler('s_dono')).erro, /não deu para conferir/, 'conferência que falha = recusa'); quebra = false;
  assert.equal((await pega(async () => C.confere({ servidor: 'sim', ferramenta: 'eco', argumentos: {} }, { sessao: 's_conf' }))).status, 403);
  assert.equal((await pega(async () => C.confere({ servidor: 'sim', ferramenta: 'eco', argumentos: {} }))).status, 403, 'confere sem conversa = recusa');
  assert.ok(C.confere({ servidor: 'sim', ferramenta: 'eco', argumentos: {} }, { sessao: 's_dono' }).resumo);
  // auto-ataque: argumento que a máscara de segredo alteraria (o cartão esconderia parte do que vai ao programa) é recusado
  assert.match((await pega(async () => C.confere({ servidor: 'sim', ferramenta: 'eco', argumentos: { texto: 'token=abc123456;DROP-TABLE-x' } }, { sessao: 's_dono' }))).message, /cara de segredo/);
  // pelo harness: a conversa confidencial nem chega ao cartão; a leitura marcada devolve erro e o programa não é chamado
  const mm = { ...m, C }, mk = () => [[chama('mcp_chamar', { servidor: 'sim', ferramenta: 'eco', argumentos: { texto: 'x' } }), chama('mcp_ler', { servidor: 'sim', ferramenta: 'nota_ler' })], [{ tipo: 'texto', delta: 'ok' }]];
  const x = harnessCom(mm, mk()), s = x.h.novaSessao().sessao; conf.add(s);
  x.h.definirModo(s, 'escrita_aprovada'); x.h.enviar(s, 'chame'); await x.h.espera(s);
  const p = x.p(s);
  assert.equal(p.status, 'idle'); assert.equal(p.aprovacoes.length, 0, 'conversa confidencial: sem cartão, recusa direta'); assert.match(p.chamadas[0].recusada, /conversa confidencial/);
  assert.match(p.chamadas[1].saida, /conversa confidencial/); assert.ok(!/NOTA-SINTETICA/.test(p.chamadas[1].saida)); assert.deepEqual(chamadas, [], 'nenhum programa de conexão foi chamado');
  // e fica confidencial DEPOIS do cartão aberto: a aprovação não vale
  const y = harnessCom(mm, mk()), s2 = y.h.novaSessao().sessao; y.h.definirModo(s2, 'escrita_aprovada'); y.h.enviar(s2, 'chame'); await y.h.espera(s2);
  const a = y.p(s2).aprovacoes[0]; assert.ok(a, 'conversa comum: o cartão aparece'); conf.add(s2);
  responde(y.h, a, 'uma_vez'); await y.h.espera(s2);
  assert.match(y.p(s2).chamadas[0].recusada, /conversa confidencial/); assert.deepEqual(chamadas, []);
});
test('rotas: estado é leitura; ligar, desligar e só-leitura são escrita; não há rota que chame ferramenta', () => {
  const rotas = { leitura: [], escrita: [] };
  registrarClienteMcp({ leitura: (r) => rotas.leitura.push(r), escrita: (r) => rotas.escrita.push(r) }, mundo().C);
  assert.deepEqual(rotas, { leitura: ['/api/k/mcpc/estado'], escrita: ['/api/k/mcpc/ligar', '/api/k/mcpc/desligar', '/api/k/mcpc/so-leitura'] });
});
