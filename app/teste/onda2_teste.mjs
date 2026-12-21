// Onda 2 · prova das travas e do caminho feliz, com efeitos simulados. Rodar: node --test teste/onda2_teste.mjs
// Nada aqui toca em estado real: quadro, WhatsApp, motor e sessões são simulados; arquivos só em pasta temporária.
// Única exceção, combinada: o terminal cria e encerra sessões tmux próprias `kapp-teste-*` rodando um shell.
import { clica } from './_confirmacao.mjs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { criarRoteador, sha } from '../servidor/onda2/comum.mjs';
import { registrar } from '../servidor/onda2/rotas.mjs';
import { criarArquivos, LIXEIRA } from '../servidor/onda2/arquivos.mjs';
import { criarTerminal, LANCADORES, CAMINHO_WS, desescapa } from '../servidor/onda2/terminal.mjs';
import { filasVivas } from '../servidor/onda2/modelo.mjs';
import { criarMcp } from '../servidor/onda2/mcp.mjs';
import { TETO } from '../servidor/onda2/quadro.mjs';

const TOKEN = 'a'.repeat(64);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'onda2-'));
// Rodada 10 (correção): as sessões `kapp-teste-*` deste teste nascem num servidor tmux PRÓPRIO (TMUX_TMPDIR nesta pasta temporária), nunca no
// padrão, que é o que a produção do dono lista. Vale para todo `tmux` que este processo chama, inclusive o attach do canal.
process.env.TMUX_TMPDIR = TMP; delete process.env.TMUX;
// onda de tela 1: as chamadas DESTE arquivo vão pelo soquete explícito (-S) e recusam sem a pasta dele (por TMUX_TMPDIR, pasta inexistente = servidor padrão de quem roda)
const SOQ_TMUX = path.join(TMP, `tmux-${process.getuid?.() ?? 0}`, 'default'); fs.mkdirSync(path.dirname(SOQ_TMUX), { recursive: true, mode: 0o700 });
const tmuxDoTeste = (args, opc = {}) => { if (!fs.existsSync(path.dirname(SOQ_TMUX))) throw new Error('recusado: a pasta do soquete do teste não existe'); return execFileSync('tmux', ['-S', SOQ_TMUX, ...args], opc); };
// Onda servidor 4: a casa do shell das sessões também é a pasta temporária (o servidor tmux herda o ambiente de quem o sobe). Antes o
// shell lia o arquivo de partida e gravava o histórico de comandos na casa de quem roda o teste.
process.env.HOME = TMP; process.env.HISTFILE = '/dev/null'; // sem histórico: senão ele nasce em TMP enquanto o `after` a apaga
const RAIZ =path.join(TMP, 'raiz'), FORA = path.join(TMP, 'fora');
fs.mkdirSync(RAIZ); fs.mkdirSync(FORA); fs.mkdirSync(path.join(RAIZ, '.git'));
fs.writeFileSync(path.join(RAIZ, 'nota.md'), 'antes\n'); fs.writeFileSync(path.join(FORA, 'alheio.txt'), 'intocado');
fs.symlinkSync(FORA, path.join(RAIZ, 'atalho'));

// Efeitos simulados, com contagem do que "aconteceu".
const feito = { kernel: [], reinicios: 0, carregas: [], descarregas: [], tmux: [] };
const quadroFalso = { frentes: [{ id: 'f1', assunto: 'x' }], pendencias: [{ texto: 'Assinar o contrato A' }, { texto: 'Assinar o contrato A (via digital)' }, { texto: 'Ligar para o banco' }] };
let filas = [];
const efeitos = {
  quadro: { lerQuadro: () => quadroFalso, kernel: async (cs) => { feito.kernel.push(...cs); return cs.map((c) => ({ ok: true, dado: { acao: c.acao, removidas: 1 } })); } },
  arquivos: criarArquivos({ raizes: [fs.realpathSync(RAIZ)] }),
  whatsapp: { ativo: async () => 'active', cauda: () => '2026-11-12T13:58:31.992Z pronto', reiniciar: async () => { feito.reinicios++; return true; } },
  modelo: { filas: () => filas, modelos: async () => ['modelo-a', 'modelo-b'], rodando: async () => [{ model: 'modelo-a', proxy: 'http://localhost:1' }], ocupado: async () => false,
    carrega: (id) => feito.carregas.push(id), descarrega: async (id) => { feito.descarregas.push(id); return true; } },
  sessao: { manifesto: () => ['k-teste', 'k-morta'], tmux: async (args) => { feito.tmux.push(args); return args[0] === 'list-sessions' ? 'k-teste\nk-fora\n' : args[0] === 'capture-pane' ? 'linha 1\nDo you want to proceed? (y/n)\n' : ''; } },
};
const PREFIXO = 'kapp-teste-';
const tmuxVivas = () => { try { return tmuxDoTeste(['list-sessions', '-F', '#{session_name}'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean); } catch { return []; } }; // servidor do teste sem sessão = não está no ar
const ALHEIAS_ANTES = tmuxVivas().filter((n) => !n.startsWith(PREFIXO)).sort().join(',');

const hosts = new Set(), log = [];
function sobe(soLeitura) {
  const roteador = criarRoteador({ token: TOKEN, hosts, soLeitura, registro: (l) => log.push(l) });
  const terminal = criarTerminal({ token: TOKEN, hosts, registro: (l) => log.push(l), prefixo: PREFIXO, raizes: [fs.realpathSync(RAIZ)], maxSessoes: 2, estrangeiras: async () => [],
    lancadores: [{ id: 'shell', nome: 'Shell', bin: '/bin/bash' }, { id: 'dsh', nome: 'DeepSeek harness', bin: '/nao/existe/dsh' }] });
  registrar(roteador, { ...efeitos, terminal });
  const srv = http.createServer(async (req, res) => { if (!await roteador.atende(req, res)) { res.writeHead(404); res.end('{}'); } });
  srv.on('upgrade', (req, soq) => { if (soLeitura || !terminal.atendeUpgrade(req, soq)) soq.destroy(); });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => { hosts.add(`127.0.0.1:${srv.address().port}`); ok({ srv, roteador, porta: srv.address().port }); }));
}
const A = await sobe(false), RO = await sobe(true);
after(() => {
  A.srv.close(); RO.srv.close(); A.srv.closeAllConnections(); RO.srv.closeAllConnections();
  for (const n of tmuxVivas().filter((x) => /^kapp-teste-[a-z0-9]+$/.test(x))) tmuxDoTeste(['kill-session', '-t', `=${n}`]); // só as nossas, por nome exato
  try { tmuxDoTeste(['kill-server'], { stdio: 'ignore' }); } catch { /* já saiu sozinho: sem sessão o servidor do teste encerra */ }
  fs.rmSync(TMP, { recursive: true, force: true });
});

function pede(rota, { corpo, porta = A.porta, token = TOKEN, origem = `http://127.0.0.1:${porta}`, host, metodo } = {}) {
  return new Promise((ok, erro) => {
    const dado = corpo === undefined ? null : JSON.stringify(corpo);
    const cab = { ...(dado ? { 'content-type': 'application/json' } : {}), ...(origem ? { origin: origem } : {}), ...(token ? { 'x-koema-token': token } : {}), ...(host ? { host } : {}) };
    const r = http.request({ host: '127.0.0.1', port: porta, path: rota, method: metodo || (dado ? 'POST' : 'GET'), headers: cab }, (res) => {
      let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => ok({ status: res.statusCode, ...JSON.parse(t || '{}') }));
    });
    r.on('error', erro); r.end(dado);
  });
}
// Faz o pedido em dois passos como a tela: 1º sem confirmação (428 + resumo + pedido), 2º com o token do clique no diálogo (onda 18e).
async function confirma(rota, corpo) {
  const previa = await pede(rota, { corpo });
  assert.equal(previa.status, 428, `${rota}: prévia devia pedir confirmação, veio ${previa.status} ${previa.erro}`);
  return { previa, r: await pede(rota, { corpo: { ...corpo, confirmacao: clica(previa) } }) };
}
const nada = () => ({ k: feito.kernel.length, r: feito.reinicios, c: feito.carregas.length, d: feito.descarregas.length, t: feito.tmux.filter((a) => a[0] === 'send-keys').length, arq: fs.readFileSync(path.join(RAIZ, 'nota.md'), 'utf8'), ses: tmuxVivas().length });

// Um pedido válido por rota de escrita (para provar que a recusa vem da trava, não de pedido torto).
const VALIDOS = {
  '/api/k/o2/pendencia/concluir': { texto: 'Ligar para o banco' },
  '/api/k/o2/pendencia/reabrir': { texto: 'Pendência nova' },
  '/api/k/o2/missao/decompor': { assunto: 'Fechar o mês', tarefas: ['Conciliar bancos', 'Revisar provisões'] },
  '/api/k/o2/missao/desfazer': { id: 'missao-fechar-o-mes' },
  '/api/k/o2/arquivo/editar': { caminho: path.join(RAIZ, 'nota.md'), conteudo: 'depois\n', sha256_visto: sha('antes\n') },
  '/api/k/o2/arquivo/criar': { caminho: path.join(RAIZ, 'novo.txt'), conteudo: 'oi' },
  '/api/k/o2/arquivo/mover': { de: path.join(RAIZ, 'nota.md'), para: path.join(RAIZ, 'nota2.md') },
  '/api/k/o2/arquivo/lixeira': { caminho: path.join(RAIZ, 'nota.md') },
  '/api/k/o2/arquivo/restaurar': { id: 'abc12345-0123abcd' },
  '/api/k/o2/whatsapp/reconectar': {},
  '/api/k/o2/modelo/carregar': { modelo: 'modelo-b' },
  '/api/k/o2/modelo/descarregar': { modelo: 'modelo-a' },
  '/api/k/o2/sessao/enviar': { nome: 'k-teste', texto: 'y', teclas: ['Enter'], visto: sha('linha 1\nDo you want to proceed? (y/n)') },
  '/api/k/o2/terminal/abrir': { lancador: 'shell', pasta: RAIZ },
  '/api/k/o2/terminal/encerrar': { sessao: 'kapp-teste-00000000' },
  '/api/k/o2/terminal/anexar': { sessao: 'kapp-teste-00000000', modo: 'escrita' },
  '/api/k/o2/terminal/empurrar': { sessao: 'app' }, /* D645: sem frentes nesta instância = 503 antes do cartão */
  '/api/k/o2/terminal/escrever': { sessao: 'app', texto: 'teste' }, /* D680: sem frentes nesta instância = 503 antes do cartão */
  '/api/k/o2/terminal/despachar': { nome: 'nova-frente', ordem: 'ordem de teste' }, /* D680: sem frentes nesta instância = 503 antes do cartão */
};
// Rotas cuja prévia depende de algo que só existe depois (item na lixeira, frente criada, sessão aberta): a confirmação delas é provada no teste próprio.
const PREVIA_DEPOIS = new Set(['/api/k/o2/missao/desfazer', '/api/k/o2/arquivo/restaurar', '/api/k/o2/terminal/encerrar', '/api/k/o2/terminal/anexar', '/api/k/o2/terminal/empurrar', '/api/k/o2/terminal/escrever', '/api/k/o2/terminal/despachar']);

test('toda rota de escrita tem pedido de teste', () => assert.deepEqual(A.roteador.rotas().escrita.sort(), Object.keys(VALIDOS).sort()));

test('escrita recusada sem token, com token errado, sem Origin, com Origin ou Host de fora, e no modo só leitura', async () => {
  const antes = nada();
  for (const [rota, corpo] of Object.entries(VALIDOS)) {
    assert.equal((await pede(rota, { corpo, token: null })).status, 403, `${rota} sem token`);
    assert.equal((await pede(rota, { corpo, token: 'b'.repeat(64) })).status, 403, `${rota} token errado`);
    assert.equal((await pede(rota, { corpo, origem: null })).status, 403, `${rota} sem Origin`);
    assert.equal((await pede(rota, { corpo, origem: 'http://evil.example' })).status, 403, `${rota} Origin de fora`);
    assert.equal((await pede(rota, { corpo, host: 'evil.example' })).status, 403, `${rota} Host de fora`);
    const ro = await pede(rota, { corpo, porta: RO.porta });
    assert.ok(ro.status === 403 || ro.status === 404, `${rota} em só leitura: ${ro.status}`);
    assert.equal((await pede(rota, { metodo: 'GET' })).status, 405, `${rota} por GET`);
  }
  assert.deepEqual(nada(), antes, 'nenhum efeito aconteceu');
});

test('escrita recusada sem confirmação (428 com o resumo), com o eco do resumo e com confirmação qualquer (428: não é token do clique)', async () => {
  const antes = nada();
  // Windows: sem /bin/bash nem tmux o terminal recusa antes (409 não instalado), sem chegar à prévia.
  for (const [rota, corpo] of Object.entries(VALIDOS).filter(([r]) => !PREVIA_DEPOIS.has(r) && !(process.platform === 'win32' && r === '/api/k/o2/terminal/abrir'))) {
    const previa = await pede(rota, { corpo });
    assert.equal(previa.status, 428, `${rota} sem confirmação: ${previa.status} ${previa.erro}`);
    assert.ok(previa.resumo.length > 10, `${rota} devolve o resumo a mostrar`);
    assert.equal((await pede(rota, { corpo: { ...corpo, confirmacao: 'sim' } })).status, 428, `${rota} confirmação genérica`);
    assert.equal((await pede(rota, { corpo: { ...corpo, confirmacao: previa.resumo } })).status, 428, `${rota} eco do resumo não confirma`);
    assert.equal((await pede(rota, { corpo: { ...corpo, confirmacao: previa.resumo + ' ' } })).status, 428, `${rota} confirmação quase igual`);
  }
  assert.deepEqual(nada(), antes, 'nenhum efeito aconteceu');
});

test('confirmação de um pedido não serve para outro', async () => {
  const a = await pede('/api/k/o2/sessao/enviar', { corpo: VALIDOS['/api/k/o2/sessao/enviar'] });
  const r = await pede('/api/k/o2/sessao/enviar', { corpo: { ...VALIDOS['/api/k/o2/sessao/enviar'], texto: 'n', confirmacao: clica(a) } });
  assert.equal(r.status, 409);
  assert.equal(feito.tmux.filter((x) => x[0] === 'send-keys').length, 0);
});

test('modo só leitura: o terminal nem existe (rota e canal)', async () => {
  assert.equal((await pede('/api/k/o2/terminal/catalogo', { porta: RO.porta })).status, 404);
  assert.ok(!RO.roteador.rotas().escrita.some((r) => r.includes('terminal')));
});

test('pendência: conclui pelo kernel só a que a tela mostrou; recusa texto ambíguo e inexistente', async () => {
  const { r } = await confirma('/api/k/o2/pendencia/concluir', { texto: 'Ligar para o banco' });
  assert.equal(r.status, 200);
  assert.deepEqual(feito.kernel.at(-1), { acao: 'resolver', texto: 'Ligar para o banco' });
  assert.equal(r.desfazer.rota, '/api/k/o2/pendencia/reabrir');
  const n = feito.kernel.length;
  // "Assinar o contrato A" também está contido na outra pendência: o kernel removeria as duas
  assert.equal((await pede('/api/k/o2/pendencia/concluir', { corpo: { texto: 'Assinar o contrato A' } })).status, 409);
  assert.equal((await pede('/api/k/o2/pendencia/concluir', { corpo: { texto: 'não existe' } })).status, 404);
  assert.equal((await pede('/api/k/o2/pendencia/concluir', { corpo: { texto: 'a\nb' } })).status, 400);
  assert.equal(feito.kernel.length, n);
});

test('missão: grava frente e pendências pelo kernel; recusa quando passaria do teto do quadro', async () => {
  const { previa, r } = await confirma('/api/k/o2/missao/decompor', VALIDOS['/api/k/o2/missao/decompor']);
  assert.match(previa.resumo, /1\. Conciliar bancos\n2\. Revisar provisões/);
  assert.equal(r.status, 200); assert.equal(r.id, 'missao-fechar-o-mes');
  assert.deepEqual(feito.kernel.slice(-3).map((c) => c.acao), ['frente', 'pendencia', 'pendencia']);
  assert.equal(feito.kernel.at(-1).texto, '[missao-fechar-o-mes] 2/2: Revisar provisões');
  const cheio = { ...efeitos.quadro, lerQuadro: () => ({ frentes: [], pendencias: Array.from({ length: TETO.pendencias - 1 }, (_x, i) => ({ texto: `p${i}` })) }) };
  const { decomporMissao } = await import('../servidor/onda2/quadro.mjs');
  await assert.rejects(() => decomporMissao(VALIDOS['/api/k/o2/missao/decompor'], cheio), (e) => e.status === 409 && /apagaria/.test(e.message));
  await assert.rejects(() => decomporMissao({ assunto: 'x'.repeat(5), tarefas: [] }, cheio), (e) => e.status === 400);
});

test('arquivos: travessia, fora da raiz, link para fora, segredo, .git e lixeira são recusados', async () => {
  const fora = [path.join(RAIZ, '..', 'fora', 'x.txt'), path.join(FORA, 'x.txt'), '/etc/cron.d/x', path.join(RAIZ, 'atalho', 'x.txt'), 'relativo.txt', `${RAIZ}/a\0b`,
    path.join(RAIZ, '.env'), path.join(RAIZ, 'sub', '.env.local'), path.join(RAIZ, 'id_rsa'), path.join(RAIZ, 'chave.pem'), path.join(RAIZ, '.git', 'hooks', 'pre-commit'), path.join(RAIZ, LIXEIRA, 'x')];
  for (const caminho of fora) {
    const r = await pede('/api/k/o2/arquivo/criar', { corpo: { caminho, conteudo: 'x' } });
    assert.ok(r.status === 403 || r.status === 400, `criar ${caminho}: ${r.status}`);
    assert.ok([403, 400].includes((await pede('/api/k/o2/arquivo/mover', { corpo: { de: path.join(RAIZ, 'nota.md'), para: caminho } })).status), `mover para ${caminho}`);
  }
  assert.equal((await pede('/api/k/o2/arquivo/lixeira', { corpo: { caminho: path.join(RAIZ, 'atalho') } })).status, 403, 'link simbólico');
  assert.equal((await pede('/api/k/o2/arquivo/lixeira', { corpo: { caminho: path.join(FORA, 'alheio.txt') } })).status, 403);
  assert.equal(fs.readFileSync(path.join(FORA, 'alheio.txt'), 'utf8'), 'intocado');
  assert.deepEqual(fs.readdirSync(FORA), ['alheio.txt']);
  assert.equal(criarArquivos({ raizes: [] }).raizes.length, 0);
  assert.throws(() => criarArquivos({ raizes: [] }).criar({ caminho: path.join(RAIZ, 'z'), conteudo: '' }), (e) => e.status === 403);
});

test('arquivos: editar só se o disco ainda é o que a tela leu; criar, mover, lixeira e desfazer', async () => {
  const nota = path.join(RAIZ, 'nota.md');
  assert.equal((await pede('/api/k/o2/arquivo/editar', { corpo: { caminho: nota, conteudo: 'x', sha256_visto: sha('outra coisa') } })).status, 409, 'conteúdo visto não bate');
  const ed = await confirma('/api/k/o2/arquivo/editar', VALIDOS['/api/k/o2/arquivo/editar']);
  assert.equal(ed.r.status, 200); assert.equal(fs.readFileSync(nota, 'utf8'), 'depois\n');
  assert.equal((await pede('/api/k/o2/arquivo/editar', { corpo: VALIDOS['/api/k/o2/arquivo/editar'] })).status, 409, 'repetir a mesma edição: o disco já mudou');
  const volta = await confirma(ed.r.desfazer.rota, ed.r.desfazer.corpo);
  assert.equal(volta.r.status, 200); assert.equal(fs.readFileSync(nota, 'utf8'), 'antes\n');
  assert.equal((await pede(ed.r.desfazer.rota, { corpo: ed.r.desfazer.corpo })).status, 409, 'restaurar duas vezes');

  const cr = await confirma('/api/k/o2/arquivo/criar', VALIDOS['/api/k/o2/arquivo/criar']);
  assert.equal(cr.r.status, 200); assert.equal(fs.readFileSync(path.join(RAIZ, 'novo.txt'), 'utf8'), 'oi');
  assert.equal((await pede('/api/k/o2/arquivo/criar', { corpo: VALIDOS['/api/k/o2/arquivo/criar'] })).status, 409, 'já existe');
  const mv = await confirma('/api/k/o2/arquivo/mover', { de: path.join(RAIZ, 'novo.txt'), para: path.join(RAIZ, 'movido.txt') });
  assert.equal(mv.r.status, 200); assert.ok(fs.existsSync(path.join(RAIZ, 'movido.txt')) && !fs.existsSync(path.join(RAIZ, 'novo.txt')));
  assert.equal((await pede('/api/k/o2/arquivo/mover', { corpo: { de: path.join(RAIZ, 'movido.txt'), para: nota } })).status, 409, 'não sobrescreve');
  const lx = await confirma('/api/k/o2/arquivo/lixeira', { caminho: path.join(RAIZ, 'movido.txt') });
  assert.equal(lx.r.status, 200); assert.ok(!fs.existsSync(path.join(RAIZ, 'movido.txt')));
  assert.equal(fs.readFileSync(path.join(RAIZ, LIXEIRA, lx.r.id, 'movido.txt'), 'utf8'), 'oi', 'nada é apagado: está na lixeira');
  assert.match(fs.readFileSync(path.join(RAIZ, LIXEIRA, 'manifesto.jsonl'), 'utf8'), new RegExp(lx.r.id));
  const rs = await confirma('/api/k/o2/arquivo/restaurar', { id: lx.r.id });
  assert.equal(rs.r.status, 200); assert.equal(fs.readFileSync(path.join(RAIZ, 'movido.txt'), 'utf8'), 'oi');
});

test('WhatsApp: reconectar reinicia só o daemon; com QR pendente não reinicia e devolve a página do código', async () => {
  assert.equal((await pede('/api/k/o2/whatsapp')).estado, 'pronto');
  const { previa, r } = await confirma('/api/k/o2/whatsapp/reconectar', {});
  assert.match(previa.resumo, /koema-whatsapp\.service/); assert.equal(r.status, 200); assert.equal(feito.reinicios, 1);
  const { reconectar, estado } = await import('../servidor/onda2/whatsapp.mjs');
  const comQr = { ...efeitos.whatsapp, cauda: () => '2026-11-12T13:58:31.992Z pronto\n2026-11-12T14:10:00.000Z desconectado: LOGOUT\n2026-11-12T14:10:40.000Z qr: código novo em qr.png' };
  assert.equal((await estado(comQr)).precisa_pareamento, true);
  await assert.rejects(() => reconectar({ confirmacao: previa.resumo }, comQr), (e) => e.status === 409 && e.extra.precisa_pareamento && /qr\.html$/.test(e.extra.qr_pagina));
  assert.equal(feito.reinicios, 1);
  assert.ok(!fs.readFileSync(new URL('../servidor/onda2/whatsapp.mjs', import.meta.url), 'utf8').split('\n').some((l) => !l.trim().startsWith('//') && /whatsapp\/reset|:3000/.test(l)), 'o módulo não chama o reset do gateway');
});

test('modelo: nome com injeção ou fora da lista é recusado; fila de bake-off viva trava; caminho feliz', async () => {
  for (const modelo of ['../../api/models/unload', 'modelo-a?x=1', 'modelo a', 'modelo-a/x', '', 'a'.repeat(81), ['modelo-a'], '$(id)'])
    assert.equal((await pede('/api/k/o2/modelo/descarregar', { corpo: { modelo } })).status, 400, `nome ${JSON.stringify(modelo)}`);
  assert.equal((await pede('/api/k/o2/modelo/carregar', { corpo: { modelo: 'modelo-z' } })).status, 404);
  assert.equal((await pede('/api/k/o2/modelo/carregar', { corpo: { modelo: 'modelo-a' } })).status, 409, 'já carregado');
  filas = [{ pasta: '/home/x/work/bakeoff_y', pid: 123, sinal: 'processo' }];
  const previa = await pede('/api/k/o2/modelo/carregar', { corpo: { modelo: 'modelo-b' } });
  assert.equal(previa.status, 423); assert.match(previa.erro, /bake-off/);
  assert.equal((await pede('/api/k/o2/modelo/descarregar', { corpo: { modelo: 'modelo-a', confirmacao: 'qualquer' } })).status, 423);
  filas = [];
  const c = await confirma('/api/k/o2/modelo/carregar', { modelo: 'modelo-b' });
  assert.match(c.previa.resumo, /Sai da memória: modelo-a/); assert.equal(c.r.status, 200); assert.deepEqual(feito.carregas, ['modelo-b']);
  const d = await confirma('/api/k/o2/modelo/descarregar', { modelo: 'modelo-a' });
  assert.equal(d.r.status, 200); assert.deepEqual(feito.descarregas, ['modelo-a']); assert.deepEqual(d.r.desfazer.corpo, { modelo: 'modelo-a' });
});

test('modelo: a detecção de fila viva enxerga processo e log recente, só em ~/work/bakeoff_*', () => {
  const work = path.join(TMP, 'work'), proc = path.join(TMP, 'proc');
  for (const d of ['bakeoff_a', 'bakeoff_b', 'bakeoff_velho', 'outra']) fs.mkdirSync(path.join(work, d), { recursive: true });
  fs.writeFileSync(path.join(work, 'bakeoff_b', 'fila.log'), 'x'); fs.writeFileSync(path.join(work, 'bakeoff_velho', 'fila.log'), 'x');
  fs.utimesSync(path.join(work, 'bakeoff_velho', 'fila.log'), new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3));
  const p = (pid, cmd, cwd) => { fs.mkdirSync(path.join(proc, pid), { recursive: true }); fs.writeFileSync(path.join(proc, pid, 'cmdline'), cmd.join('\0')); fs.symlinkSync(cwd, path.join(proc, pid, 'cwd')); };
  p('11', ['bash', './fila.sh'], path.join(work, 'bakeoff_a')); p('12', ['bash', './fila.sh'], path.join(work, 'outra')); p('13', ['vim', 'fila.sh'], path.join(work, 'bakeoff_velho'));
  assert.deepEqual(filasVivas({ work, proc }).map((f) => [path.basename(f.pasta), f.pid, f.sinal]), [['bakeoff_a', 11, 'processo'], ['bakeoff_b', null, 'log recente']]);
});

test('sessão tmux: nome com injeção ou fora da lista é recusado antes de chegar ao tmux', async () => {
  const antes = feito.tmux.length;
  for (const nome of ['k-teste; touch /tmp/x', 'k-teste:0.1', '=k-teste', '$(id)', 'k-teste\nk-fora', '-t', '', 'k teste', '../k-teste', ['k-teste']])
    assert.equal((await pede('/api/k/o2/sessao/enviar', { corpo: { nome, texto: 'y' } })).status, 400, `nome ${JSON.stringify(nome)}`);
  assert.equal(feito.tmux.length, antes, 'o tmux nem foi chamado');
  assert.equal((await pede('/api/k/o2/sessao/enviar', { corpo: { nome: 'k-fora', texto: 'y' } })).status, 403, 'viva, mas fora do manifesto');
  assert.equal((await pede('/api/k/o2/sessao/enviar', { corpo: { nome: 'k-morta', texto: 'y' } })).status, 403, 'no manifesto, mas encerrada');
  assert.equal((await pede('/api/k/o2/sessao?nome=k-fora')).status, 403);
  assert.equal((await pede(`/api/k/o2/sessao?nome=${encodeURIComponent('k-teste;id')}`)).status, 400);
  for (const corpo of [{ texto: 'a\nrm -rf x' }, { texto: 'a\u001b[A' }, { teclas: ['C-z'] }, { teclas: ['Enter; ls'] }, { texto: 'x'.repeat(2001) }, {}])
    assert.equal((await pede('/api/k/o2/sessao/enviar', { corpo: { nome: 'k-teste', visto: 'x', ...corpo } })).status, 400, JSON.stringify(corpo).slice(0, 40));
  assert.equal(feito.tmux.filter((a) => a[0] === 'send-keys').length, 0);
});

test('sessão tmux: leitura ao vivo, e envio só com a tela que foi lida e o texto exato confirmado', async () => {
  const tela = await pede('/api/k/o2/sessao?nome=k-teste');
  assert.equal(tela.status, 200); assert.equal(tela.precisa, 'Do you want to proceed'); assert.deepEqual(tela.tela, ['linha 1', 'Do you want to proceed? (y/n)']);
  assert.equal((await pede('/api/k/o2/sessao/enviar', { corpo: { nome: 'k-teste', texto: 'y', visto: 'tela-antiga' } })).status, 409, 'a tela mudou');
  const corpo = { nome: 'k-teste', texto: '-y "$(id)"; ls', teclas: ['Enter'], visto: tela.visto };
  const { previa, r } = await confirma('/api/k/o2/sessao/enviar', corpo);
  assert.ok(previa.resumo.includes(JSON.stringify(corpo.texto)), 'o resumo traz o texto exato');
  assert.equal(r.status, 200);
  assert.deepEqual(feito.tmux.filter((a) => a[0] === 'send-keys'), [['send-keys', '-t', '=k-teste:', '-l', '--', '-y "$(id)"; ls'], ['send-keys', '-t', '=k-teste:', 'Enter']], 'texto literal, um argumento, alvo exato');
});

test('log próprio: registra o que foi feito e as recusas, sem token nem conteúdo de arquivo', () => {
  assert.ok(log.some((l) => l.status === 200 && /Concluir a pendência/.test(l.feito) && l.em && l.quem && l.rota));
  assert.ok(log.some((l) => l.status === 403 && l.erro === 'token'));
  const tudo = JSON.stringify(log);
  assert.ok(!tudo.includes(TOKEN) && !tudo.includes('depois\\n'));
  assert.ok(!log.some((l) => l.status === 428), 'a prévia não é registrada como escrita');
});

// ---------- terminal embutido ----------
const ws = (protocolos, { origem = `http://127.0.0.1:${A.porta}`, porta = A.porta } = {}) => new Promise((ok) => {
  const s = net.connect(porta, '127.0.0.1'); let buf = Buffer.alloc(0), aberto = false; const textos = [];
  s.on('connect', () => s.write(`GET ${CAMINHO_WS} HTTP/1.1\r\nHost: 127.0.0.1:${porta}\r\n${origem ? `Origin: ${origem}\r\n` : ''}Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\n${protocolos ? `Sec-WebSocket-Protocol: ${protocolos.join(', ')}\r\n` : ''}\r\n`));
  const api = { textos, saida: () => textos.filter((m) => m.t === 's').map((m) => m.d).join(''), fecha: () => s.destroy(),
    manda: (o) => { const d = Buffer.from(JSON.stringify(o)), m = crypto.randomBytes(4), h = d.length < 126 ? Buffer.from([0x81, 0x80 | d.length]) : Buffer.from([0x81, 0xfe, d.length >> 8, d.length & 255]); s.write(Buffer.concat([h, m, Buffer.from(d.map((b, i) => b ^ m[i & 3]))])); },
    espera: async (re, ms = 6000) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { if (re.test(api.saida())) return true; await new Promise((r) => setTimeout(r, 50)); } return false; } };
  s.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    if (!aberto) { const fim = buf.indexOf('\r\n\r\n'); if (fim < 0) return; const cab = buf.subarray(0, fim).toString(); buf = buf.subarray(fim + 4); aberto = true; ok({ status: Number(cab.split(' ')[1]), cab, ...api }); }
    for (;;) { if (buf.length < 2) break; let n = buf[1] & 127, p = 2; if (n === 126) { if (buf.length < 4) break; n = buf.readUInt16BE(2); p = 4; } else if (n === 127) { if (buf.length < 10) break; n = Number(buf.readBigUInt64BE(2)); p = 10; }
      if (buf.length < p + n) break; if ((buf[0] & 15) === 1) textos.push(JSON.parse(buf.subarray(p, p + n).toString())); buf = buf.subarray(p + n); }
  });
  s.on('close', () => { if (!aberto) ok({ status: 0, ...api }); });
  s.on('error', () => {});
});

test('terminal: catálogo fixo diz o que está instalado; dsh aparece como não instalado', { skip: process.platform === 'win32' && 'terminal do app é tmux + /bin/bash: não existe no Windows' }, async () => {
  const c = await pede('/api/k/o2/terminal/catalogo');
  assert.deepEqual(c.lancadores.map((l) => [l.id, l.instalado]), [['shell', true], ['dsh', false]]);
  const real = Object.fromEntries(LANCADORES.map((l) => [l.id, l]));
  assert.ok(real.shell && real.claude && real.codex && real.opencode && real.hermes && real.gemini && real.dsh && !real['hermes-acp']);
  assert.ok(LANCADORES.every((l) => path.isAbsolute(l.bin)), 'todo comando é caminho absoluto');
  assert.equal(criarTerminal({ token: TOKEN, hosts }).catalogo().lancadores.find((l) => l.id === 'dsh').instalado, false);
});

test('terminal: recusa lançador fora do catálogo, comando livre, pasta fora das raízes e nome de sessão com injeção', { skip: process.platform === 'win32' && 'terminal do app é tmux + /bin/bash: não existe no Windows' }, async () => {
  const antes = tmuxVivas().length;
  for (const lancador of ['bash -c id', '/bin/sh', 'shell; id', '../shell', ['shell'], undefined])
    assert.equal((await pede('/api/k/o2/terminal/abrir', { corpo: { lancador, pasta: RAIZ } })).status, 400, `lançador ${JSON.stringify(lancador)}`);
  assert.equal((await pede('/api/k/o2/terminal/abrir', { corpo: { lancador: 'dsh', pasta: RAIZ } })).status, 409, 'não instalado');
  for (const pasta of [FORA, '/', '/etc', path.join(RAIZ, 'atalho'), path.join(RAIZ, '..', 'fora'), HOMEDIR()])
    assert.equal((await pede('/api/k/o2/terminal/abrir', { corpo: { lancador: 'shell', pasta } })).status, 403, `pasta ${pasta}`);
  for (const pasta of ['relativa', path.join(RAIZ, 'nao-existe'), path.join(RAIZ, 'nota.md'), 7])
    assert.equal((await pede('/api/k/o2/terminal/abrir', { corpo: { lancador: 'shell', pasta } })).status, 400, `pasta ${pasta}`);
  const extra = await pede('/api/k/o2/terminal/abrir', { corpo: { lancador: 'shell', pasta: RAIZ, comando: 'id', env: { LD_PRELOAD: '/x' }, args: ['-c', 'id'] } });
  assert.equal(extra.status, 428); assert.ok(!/LD_PRELOAD|-c id/.test(extra.resumo), 'campo a mais do cliente é ignorado');
  const alheia = tmuxVivas().find((n) => !n.startsWith('kapp-'));
  for (const sessao of ['kapp-teste-a; id', '=kapp-teste-a', 'kapp-teste-a:0', 'kapp-teste-', '$(id)', alheia, 'k-c8b', undefined].filter((x) => x !== undefined || true)) {
    assert.equal((await pede('/api/k/o2/terminal/encerrar', { corpo: { sessao, confirmacao: 'x' } })).status, 403, `encerrar ${JSON.stringify(sessao)}`);
    assert.equal((await pede('/api/k/o2/terminal/anexar', { corpo: { sessao, modo: 'escrita', confirmacao: 'x' } })).status, 404, `anexar ${JSON.stringify(sessao)}`);
  }
  assert.equal((await pede('/api/k/o2/terminal/encerrar', { corpo: { sessao: 'kapp-teste-00000000' } })).status, 404, 'do app, mas não existe');
  assert.equal(tmuxVivas().length, antes);
});
function HOMEDIR() { return os.homedir(); }

test('terminal: cria uma sessão própria de verdade, leva e traz uma linha pelo canal, respeita o limite e encerra',
  { skip: spawnSync('tmux', ['-V']).status !== 0 && 'sem tmux nesta máquina (Windows não tem; o runner do macOS não traz)' }, async () => {
  const ab = await confirma('/api/k/o2/terminal/abrir', { lancador: 'shell', pasta: RAIZ });
  assert.equal(ab.r.status, 200); assert.match(ab.previa.resumo, /Shell \(\/bin\/bash\) na pasta/);
  const nome = ab.r.sessao; assert.match(nome, /^kapp-teste-[0-9a-f]{8}$/); assert.ok(tmuxVivas().includes(nome));
  const lista = (await pede('/api/k/o2/terminal/sessoes')).sessoes.find((s) => s.nome === nome);
  assert.equal(lista.do_app, true); assert.equal(lista.lancador, 'shell'); assert.equal(lista.pasta, fs.realpathSync(RAIZ));

  // B5: anexar em modo escrita agora pede cartão também para sessão do_app (antes pulava a confirmação).
  const b1 = (await confirma('/api/k/o2/terminal/anexar', { sessao: nome, modo: 'escrita' })).r;
  assert.equal(b1.status, 200);
  // passe: a confirmação devolve o passe da sessão; com ele, anexar de novo não pede cartão; sem ele ou com outro, pede.
  assert.match(String(b1.passe), /^[0-9a-f]{48}$/, 'a confirmação de anexar devolve o passe da sessão');
  assert.equal((await pede('/api/k/o2/terminal/anexar', { corpo: { sessao: nome, modo: 'escrita', passe: b1.passe } })).status, 200, 'com o passe, anexar em escrita não repete o cartão');
  assert.equal((await pede('/api/k/o2/terminal/anexar', { corpo: { sessao: nome, modo: 'escrita', passe: 'f'.repeat(48) } })).status, 428, 'passe errado: pede o cartão');
  assert.equal((await pede('/api/k/o2/terminal/anexar', { corpo: { sessao: nome, modo: 'escrita' } })).status, 428, 'sem passe: pede o cartão');
  assert.equal((await pede('/api/k/o2/terminal/anexar', { corpo: { sessao: nome, modo: 'leitura' } })).passe, undefined, 'anexar em leitura nunca entrega passe');
  const protos = ['koema-term', `tk.${TOKEN}`, `bilhete.${b1.bilhete}`];
  assert.equal((await ws(['koema-term', `bilhete.${b1.bilhete}`])).status, 403, 'canal sem token');
  assert.equal((await ws(['koema-term', `tk.${'b'.repeat(64)}`, `bilhete.${b1.bilhete}`])).status, 403, 'canal com token errado');
  assert.equal((await ws(['koema-term', 'tk.', `bilhete.${b1.bilhete}`])).status, 403, 'token legado vazio');
  const conflito = ['koema-term', `tk.${TOKEN}`, `tk64.${Buffer.from('d'.repeat(64)).toString('base64url')}`, `bilhete.${b1.bilhete}`];
  assert.equal((await ws(conflito)).status, 403, 'formatos conflitantes');
  assert.equal((await ws(protos, { origem: 'http://evil.example' })).status, 403, 'canal com Origin de fora');
  assert.equal((await ws(protos, { origem: null })).status, 403, 'canal sem Origin');
  assert.equal((await ws(['koema-term', `tk.${TOKEN}`, 'bilhete.' + '0'.repeat(48)])).status, 403, 'canal sem bilhete válido');
  assert.notEqual((await ws(protos, { porta: RO.porta })).status, 101, 'canal no modo só leitura');
  const c = await ws(protos);
  assert.equal(c.status, 101); assert.match(c.cab, /Sec-WebSocket-Protocol: koema-term/);
  assert.equal((await ws(protos)).status, 403, 'bilhete vale uma vez só');
  c.manda({ t: 'r', c: 97, l: 31 });
  c.manda({ t: 'e', d: 'echo ida-$((20+22))-çã; tput cols; pwd\r' });
  assert.ok(await c.espera(/ida-42-çã[\s\S]*\b97\b[\s\S]*onda2-\w+\/raiz/), `a linha foi e a saída voltou (com acento, com o tamanho novo e na pasta escolhida): ${JSON.stringify(c.saida().slice(-200))}`);
  c.manda({ t: 'x', d: 'kill-session -a\n' }); c.manda({ t: 'r', c: '97; kill-server', l: 31 }); // mensagem torta é ignorada
  c.fecha();

  // modo leitura: a tecla não chega
  const b2 = await pede('/api/k/o2/terminal/anexar', { corpo: { sessao: nome, modo: 'leitura' } });
  const l = await ws(['koema-term', `tk64.${Buffer.from(TOKEN).toString('base64url')}`, `bilhete.${b2.bilhete}`]);
  l.manda({ t: 'e', d: 'echo nao-devia-$((1+1))\r' });
  assert.equal(await l.espera(/nao-devia-2/, 1200), false, 'em leitura nada é digitado');
  l.fecha();

  const ab2 = await confirma('/api/k/o2/terminal/abrir', { lancador: 'shell', pasta: RAIZ });
  assert.equal(ab2.r.status, 200);
  assert.equal((await pede('/api/k/o2/terminal/abrir', { corpo: { lancador: 'shell', pasta: RAIZ } })).status, 409, 'limite de sessões do app');
  for (const s of [nome, ab2.r.sessao]) {
    const en = await confirma('/api/k/o2/terminal/encerrar', { sessao: s });
    assert.equal(en.r.status, 200); assert.ok(!tmuxVivas().includes(s));
  }
  assert.ok(log.some((x) => x.o_que === 'terminal anexado' && x.sessao === nome && x.modo === 'escrita') && log.some((x) => x.o_que === 'terminal desanexado'));
  assert.ok(!JSON.stringify(log).includes('ida-'), 'o que foi digitado não vai para o log');
  assert.equal(tmuxVivas().filter((n) => !n.startsWith(PREFIXO)).sort().join(','), ALHEIAS_ANTES, 'as sessões que já existiam seguem iguais');
});

test('terminal: a saída do tmux é desescapada byte a byte', () => {
  assert.equal(desescapa(Buffer.from('a\\015\\012b\\134c\\03')).toString('latin1'), 'a\r\nb\\c\\03');
});

// ───────────────────────── Rodada 10 · adicionar conexão MCP ao Claude Code (arquivo FICTÍCIO na pasta temporária)
test('mcp: adiciona com confirmação exata e cópia antes; segredo não entra nem volta; desfazer restaura ou tira só a conexão', () => {
  const arq = path.join(TMP, 'claude.json'), copias = path.join(TMP, 'copias'), SEGREDO = 'sk-' + 'x'.repeat(30);
  const original = JSON.stringify({ outra: 1, mcpServers: { velha: { command: 'v', env: { CHAVE: SEGREDO } } } });
  fs.writeFileSync(arq, original, { mode: 0o600 });
  const m = criarMcp({ arquivo: arq, copias });
  const recusa = (fn, status) => { try { fn(); } catch (e) { assert.equal(e.status, status, e.message); return e; } assert.fail(`devia recusar com ${status}`); };
  const pedido = { nome: 'nova', tipo: 'local', comando: '/usr/bin/node', args: ['servidor.mjs', '--porta=1'], variaveis: ['NOTAS_DIR'] };
  // validação: nada disso chega ao arquivo
  recusa(() => m.adicionar({ ...pedido, comando: 'node; rm -rf x' }), 400);
  recusa(() => m.adicionar({ ...pedido, args: [`--token=${SEGREDO}`] }), 400);
  recusa(() => m.adicionar({ ...pedido, variaveis: ['A=b'] }), 400);
  recusa(() => m.adicionar({ nome: 'r', tipo: 'remoto', url: 'http://exemplo.dev/mcp' }), 400);
  recusa(() => m.adicionar({ nome: 'r', tipo: 'remoto', url: 'https://u:senha@exemplo.dev/mcp' }), 400);
  recusa(() => m.adicionar({ ...pedido, nome: 'velha' }), 409);
  const previa = recusa(() => m.adicionar(pedido), 428);
  assert.ok(!previa.extra.resumo.includes(SEGREDO) && previa.extra.resumo.includes('NOTAS_DIR') && previa.extra.resumo.includes(arq));
  recusa(() => m.adicionar({ ...pedido, confirmacao: 'sim' }), 428); recusa(() => m.adicionar({ ...pedido, confirmacao: previa.extra.resumo }), 428); // nem eco nem texto qualquer
  assert.equal(fs.readFileSync(arq, 'utf8'), original, 'sem a confirmação exata o arquivo não muda');
  assert.ok(!fs.existsSync(copias), 'nem cópia nasce antes da confirmação');
  const r = m.adicionar({ ...pedido, confirmacao: clica(previa.extra) });
  assert.equal(fs.readFileSync(path.join(copias, r.copia), 'utf8'), original, 'a cópia é o arquivo de antes, inteiro');
  const depois = JSON.parse(fs.readFileSync(arq, 'utf8'));
  assert.deepEqual(depois.mcpServers.nova, { type: 'stdio', command: '/usr/bin/node', args: ['servidor.mjs', '--porta=1'], env: { NOTAS_DIR: '${NOTAS_DIR}' } });
  assert.deepEqual([depois.outra, depois.mcpServers.velha.env.CHAVE], [1, SEGREDO], 'o resto do arquivo fica igual');
  process.platform !== 'win32' && assert.equal(fs.statSync(arq).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(r).includes(SEGREDO), 'a resposta não traz env de servidor que já existia');
  // desfazer com o arquivo intacto: a cópia volta byte a byte
  const d1 = recusa(() => m.desfazer(r.desfazer.corpo), 428);
  m.desfazer({ ...r.desfazer.corpo, confirmacao: clica(d1.extra) });
  assert.equal(fs.readFileSync(arq, 'utf8'), original);
  // desfazer depois de o arquivo mudar por fora: sai só a conexão; a mudança de fora fica
  const p2 = recusa(() => m.adicionar(pedido), 428), r2 = m.adicionar({ ...pedido, confirmacao: clica(p2.extra) });
  fs.writeFileSync(arq, JSON.stringify({ ...JSON.parse(fs.readFileSync(arq, 'utf8')), mexido_por_fora: true }));
  const d2 = recusa(() => m.desfazer(r2.desfazer.corpo), 428);
  assert.match(d2.extra.resumo, /NÃO é restaurada/);
  m.desfazer({ ...r2.desfazer.corpo, confirmacao: clica(d2.extra) });
  const fim = JSON.parse(fs.readFileSync(arq, 'utf8'));
  assert.ok(fim.mexido_por_fora && !fim.mcpServers.nova && fim.mcpServers.velha);
  recusa(() => m.desfazer({ copia: '../../etc/passwd' }), 400);
  // arquivo torto ou ausente: não mexe nem cria
  fs.writeFileSync(arq, '{ torto');
  recusa(() => m.adicionar(pedido), 409);
  assert.equal(fs.readFileSync(arq, 'utf8'), '{ torto');
  recusa(() => criarMcp({ arquivo: path.join(TMP, 'nao_existe.json'), copias }).adicionar(pedido), 409);
  assert.ok(!fs.existsSync(path.join(TMP, 'nao_existe.json')));
});
