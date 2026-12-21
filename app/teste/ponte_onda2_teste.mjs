// Onda servidor 2 · a PONTE de verdade (`servidor/koema-ui.mjs`) em instância de ensaio, numa porta efêmera: o caminho vivo das partes
// novas. Conversa por FONTE (um servidor compatível com OpenAI SIMULADO, local, no lugar do modelo), `/predador`, Módulos e Forja com a
// guarda, a ferramenta "peça e eu crio" com cartão, o grafo das automações e o registro de auto-melhoria.
// Tudo SIMULADO: nenhum modelo, nenhum navegador, nenhuma placa de vídeo; a casa do processo é uma pasta vazia e tem de terminar vazia.
// Rodar: node --test teste/ponte_onda2_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { clicaHttp } from './_confirmacao.mjs';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-onda2-')));
const CASA = path.join(TMP, 'casa'), DADOS = path.join(TMP, 'dados'), RUN = path.join(TMP, 'run'), DIST = path.join(TMP, 'dist');
// `predador/area`: a pasta de cima dos casos quem cria é o dono (aqui, o teste); sem ela o Predador não sobe
for (const d of [CASA, DADOS, RUN, DIST, path.join(DADOS, 'Koema-area'), path.join(DADOS, 'predador', 'area')]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
fs.writeFileSync(path.join(DIST, 'index.html'), '<!doctype html><meta name="koema-token" content="__KOEMA_TOKEN__">');
const arvore = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? [path.join(dir, e.name) + path.sep, ...arvore(path.join(dir, e.name))] : [path.join(dir, e.name)]));

// ---- o "modelo" de mentira: servidor compatível com OpenAI, nesta máquina, com resposta em partes -------------------------------------
const vistos = [];
const PEDIDO_MODULO = 'Uma tela para ver os tokens e a paleta do app e experimentar combinações.';
const fonteSim = http.createServer(async (req, res) => {
  let bruto = ''; for await (const p of req) bruto += p;
  if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'sim-1' }] })); }
  const corpo = JSON.parse(bruto); vistos.push(corpo);
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const d = (delta, extra = {}) => res.write(`data: ${JSON.stringify({ model: 'sim-1', choices: [{ delta, ...extra }] })}\n\n`);
  const fala = corpo.messages.findLast((m) => m.role === 'user')?.content ?? '', temResultado = corpo.messages.at(-1)?.role === 'tool';
  if (/crie um módulo/.test(fala) && !temResultado) { d({ tool_calls: [{ index: 0, function: { name: 'pedir_modulo', arguments: JSON.stringify({ pedido: PEDIDO_MODULO }) } }] }); d({}, { finish_reason: 'tool_calls' }); }
  else { d({ content: temResultado ? 'Pedido aberto na Forja; ' : 'Olá da ' }); d({ content: temResultado ? 'o plano espera você.' : 'fonte local.' }); d({}, { finish_reason: 'stop' }); }
  res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 21, completion_tokens: 5 } })}\n\ndata: [DONE]\n\n`); res.end();
});
await new Promise((ok) => fonteSim.listen(0, '127.0.0.1', ok));
const URL_FONTE = `http://127.0.0.1:${fonteSim.address().port}`;

let ponte, PORTA, TOKEN, BASE, saida = '';
const pede = async (rota, { corpo, token = TOKEN, origem = BASE } = {}) => {
  const r = await fetch(BASE + rota, corpo === undefined ? { headers: token ? { 'x-koema-token': token } : {} } : { method: 'POST', body: JSON.stringify(corpo), headers: { 'content-type': 'application/json', ...(origem ? { origin: origem } : {}), ...(token ? { 'x-koema-token': token } : {}) } });
  const tipo = r.headers.get('content-type') || '';
  return { status: r.status, cab: r.headers, dado: tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
};
const ok = async (rota, opc) => { const r = await pede(rota, opc); assert.equal(r.status, 200, `${rota}: ${r.status} ${JSON.stringify(r.dado).slice(0, 300)}`); return r.dado; };
// confirmação em dois passos, como a tela: 428 devolve o texto; o segundo pedido o manda de volta no campo que a rota usa
const confirma = async (rota, corpo, campo = 'confirmacao') => { const p = await pede(rota, { corpo }); assert.equal(p.status, 428, `${rota}: ${JSON.stringify(p.dado).slice(0, 200)}`); return ok(rota, { corpo: { ...corpo, [campo]: await tk(p.dado), ...(p.dado.sha ? { sha: p.dado.sha } : {}) } }); };
const tk = (d) => clicaHttp((c, corpo) => pede(c, { corpo }), d); // onda 18e: o token do clique no diálogo, pelas rotas de confirmar

const ate = async (fn, ms = 10000) => { const fim = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > fim) return null; await new Promise((r) => setTimeout(r, 40)); } };
const conversa = async (id) => (await ok(`/api/k/h/sessao?id=${id}`));
const parada = (id, status = 'idle') => ate(async () => { const c = await conversa(id); return c.projecoes.status === status && c.projecoes.turnos.length ? c : null; });

before(async () => {
  PORTA = await new Promise((fim) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => fim(p)); }); });
  BASE = `http://127.0.0.1:${PORTA}`;
  ponte = spawn(process.execPath, [path.join(RAIZ, 'servidor', 'koema-ui.mjs')], { cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, LANG: process.env.LANG || 'C.UTF-8', HOME: CASA, USERPROFILE: CASA, XDG_RUNTIME_DIR: RUN, TMPDIR: RUN, KOEMA_UI_PORT: String(PORTA), KOEMA_UI_DADOS: DADOS, KOEMA_UI_DIST: DIST,
      KOEMA_LLM_URL: 'http://127.0.0.1:9', KOEMA_UI_MODELO_SIMULADO: '1', KOEMA_UI_SEM_DECISAO: '1', KOEMA_INBOX_PORTA: '9', KOEMA_INBOX_DIR: path.join(DADOS, 'inbox') } });
  ponte.stdout.on('data', (d) => { saida += d; }); ponte.stderr.on('data', (d) => { saida += d; });
  assert.ok(await ate(() => /Koema em http:\/\/127\.0\.0\.1:/.test(saida) || ponte.exitCode !== null, 15000), `a ponte não subiu:\n${saida}`);
  assert.equal(ponte.exitCode, null, `a ponte caiu ao subir:\n${saida}`);
  TOKEN = /content="([a-f0-9]{64})"/.exec((await (await fetch(BASE + '/')).text()))?.[1];
  assert.ok(TOKEN, 'a página servida traz o token da sessão');
});
after(async () => {
  fonteSim.closeAllConnections(); fonteSim.close();
  if (ponte && ponte.exitCode === null) { ponte.kill('SIGTERM'); await new Promise((fim) => { ponte.once('exit', fim); setTimeout(() => { ponte.kill('SIGKILL'); fim(); }, 3000).unref(); }); }
  console.log(`# pasta temporária deste teste (não apagada): ${TMP}`);
});

let SESSAO, FONTE_LOCAL;
test('parte 1 · conversa por fonte: a conversa escolhe um servidor local extra e o turno do harness responde por ele, com tokens no registro', async () => {
  SESSAO = (await ok('/api/k/h/sessao/nova', { corpo: {} })).sessao;
  FONTE_LOCAL = (await ok('/api/k/fontes/adicionar', { corpo: { nome: 'Servidor local de teste', tipo: 'local', base: `${URL_FONTE}/v1` } })).fonte.id;
  assert.deepEqual((await ok('/api/k/fontes/modelos', { corpo: { id: FONTE_LOCAL } })).modelos, ['sim-1']);
  assert.equal((await pede('/api/k/fontes/conversa/escolher', { corpo: { sessao: SESSAO, fonte: FONTE_LOCAL, modelo: 'sim-1' } })).status, 409, 'fonte desligada não conversa');
  await ok('/api/k/fontes/ligar', { corpo: { id: FONTE_LOCAL, ligada: true } });
  assert.equal((await pede('/api/k/fontes/conversa/escolher', { corpo: { sessao: SESSAO, fonte: FONTE_LOCAL, modelo: 'sim-1' }, token: null })).status, 403);
  const e = await ok('/api/k/fontes/conversa/escolher', { corpo: { sessao: SESSAO, fonte: FONTE_LOCAL, modelo: 'sim-1' } });
  assert.deepEqual([e.local, e.ferramentas], [true, true]);
  assert.deepEqual(await ok(`/api/k/fontes/conversa?sessao=${SESSAO}`), { sessao: SESSAO, fonte: FONTE_LOCAL, modelo: 'sim-1' });
  await ok('/api/k/h/enviar', { corpo: { sessao: SESSAO, texto: 'oi' } });
  const c = await parada(SESSAO);
  assert.ok(c, 'o turno terminou'); assert.deepEqual(c.projecoes.turnos.map((t) => [t.estado, t.erro]), [['completed', null]]);
  assert.equal(c.projecoes.mensagens.at(-1).texto, 'Olá da fonte local.');
  assert.equal(vistos.length, 1); assert.equal(vistos[0].model, 'sim-1'); assert.ok(vistos[0].tools.length > 0, 'fonte desta máquina recebe as ferramentas de leitura');
  const fonte = c.eventos.find((x) => x.type === 'ui.fonte').payload;
  assert.deepEqual([fonte.nome, fonte.modelo, fonte.local, fonte.ferramentas], ['Servidor local de teste', 'sim-1', true, true]);
  const passo = c.eventos.find((x) => x.type === 'step.end').payload;
  assert.deepEqual([passo.tokens, passo.entrada], [5, 21]);
  assert.equal(c.eventos.find((x) => x.type === 'ui.resposta').payload.modelo, 'sim-1', 'a linha sob a resposta diz o modelo da fonte');
});

test('parte 1 · confidencial: fonte de fora é recusada com 403 pela rota; a local segue valendo', async () => {
  // Neste ensaio Node não há safeStorage. Semear só o cadastro, sem
  // credencial, para provar que a marca é recusada antes da leitura do cofre.
  const fora = 'provedor-preexistente', arquivo = path.join(DADOS, 'fontes.json');
  const d = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  d.fontes[fora] = { id: fora, nome: 'Provedor de fora', tipo: 'api', protocolo: 'openai',
    base: 'https://fora.exemplo.invalid/v1', local: false, modelos: ['qualquer'] };
  fs.writeFileSync(arquivo, JSON.stringify(d));
  await ok('/api/k/fontes/ligar', { corpo: { id: fora, ligada: true } });
  const r = await pede('/api/k/fontes/conversa/escolher', { corpo: { sessao: SESSAO, fonte: fora, modelo: 'qualquer', confidencial: true } });
  assert.equal(r.status, 403); assert.match(r.dado.erro, /Conversa confidencial: só fontes locais/);
  assert.equal((await ok(`/api/k/fontes/conversa?sessao=${SESSAO}`)).fonte, FONTE_LOCAL, 'a recusa não troca a escolha');
  assert.equal((await pede('/api/k/fontes/ferramentas', { corpo: { id: fora, ligadas: true } })).status, 428, 'ferramentas para fora pedem o texto exato');
  assert.equal(fs.existsSync(path.join(DADOS, 'cofre-fontes')), false);
});

test('parte 2 · /predador na Conversa: não vira mensagem para o modelo; devolve o cartão e o pedido de abertura; caderno e busca respondem', async () => {
  const antes = vistos.length;
  for (const rota of ['/api/k/h/enviar', '/api/k/h/fila/adicionar', '/api/k/h/fila/editar']) {
    const r = await pede(rota, { corpo: { sessao: SESSAO, texto: '/predador uma fila de pedidos com teto e recusa explicada' } });
    assert.equal(r.status, 422, rota); assert.equal(r.dado.comando, 'predador'); assert.equal(r.dado.itens[0].tipo, 'ideia');
  }
  assert.equal(vistos.length, antes, 'nada chegou ao modelo'); assert.equal((await conversa(SESSAO)).projecoes.turnos.length, 1, 'nenhum turno nasceu');
  const cmd = await ok('/api/k/p/comando', { corpo: { texto: '/predador uma fila de pedidos com teto e recusa explicada' } });
  assert.ok(!fs.readFileSync(path.join(DADOS, 'escritas.jsonl'), 'utf8').includes('fila de pedidos'), 'o alvo não vai para o registro de escritas');
  const caso = (await ok(cmd.abrir.rota, { corpo: cmd.abrir.corpo })).caso;
  assert.ok(caso.dir.startsWith(DADOS + path.sep), 'o caso do ensaio nasce na pasta do ensaio');
  const cad = await ok(`/api/k/p/caderno?id=${caso.id}`);
  // D619 (onda 30p): ideia pura (sem alvo de terceiro) pula o portão de licença — passo já nasce 'plano', sem incógnita de portão,
  // e a lista de passos perdeu os 3 que não existem nesta rodada ("Construção", "Verificação e auditor", "Entrega para dentro da Koema").
  assert.equal(cad.estado, 'plano'); assert.equal(cad.alvo.itens[0].tipo, 'ideia'); assert.deepEqual(cad.incognitas, []); assert.equal(cad.plano.passos.length, 6);
  assert.deepEqual((await ok('/api/k/p/casos?q=ideia')).casos.map((x) => x.id), [caso.id]); assert.deepEqual((await ok('/api/k/p/casos?q=zzzz')).casos, []);
  assert.equal((await pede('/api/k/p/portao/baixar', { corpo: { caso: caso.id } })).status, 403, 'baixar continua recusando');
  assert.equal((await pede('/api/k/p/retomar', { corpo: { caso: caso.id, lancador: 'claude' } })).status, 409);
});

test('parte 4 · Módulos e Forja na ponte: leitura responde, escrita pede token, código exige vista do app', async () => {
  const m = await ok('/api/k/modulos');
  assert.deepEqual(m.modulos, []); assert.equal(m.sem_dado, undefined, 'leituras recortadas voltaram no app isolado');
  assert.equal((await pede('/m/ola/1.0.0/index.html')).status, 403, 'navegador continua sem código');
  assert.equal(typeof (await ok('/api/k/forja')), 'object');
  for (const [rota, corpo] of [['/api/k/forja/criar', { pedido: PEDIDO_MODULO }], ['/api/k/modulos/ligar', { nome: 'x' }], ['/api/k/modulos/instalar', { candidata: '/x' }], ['/api/k/forja/aprovar', { id: 'x' }]])
    for (const opc of [{ token: null }, { token: 'f'.repeat(64) }, { origem: null }]) assert.equal((await pede(rota, { corpo, ...opc })).status, 403, rota);
  assert.equal((await pede('/api/k/forja/criar', { corpo: { pedido: PEDIDO_MODULO, aprovado: true } })).status, 400, 'campo fora da lista não tem efeito: é pedido inválido');
  // teste de modelos em fila: o que faria o modelo andar responde 423
  fs.writeFileSync(path.join(DADOS, 'filas_ensaio.json'), JSON.stringify([{ pasta: '/x/fila_de_teste' }]));
  const travado = await pede('/api/k/forja/criar', { corpo: { pedido: PEDIDO_MODULO } });
  fs.rmSync(path.join(DADOS, 'filas_ensaio.json'));
  assert.equal(travado.status, 423); assert.match(travado.dado.erro, /fila_de_teste/);
  assert.deepEqual((await ok('/api/k/forja')).pedidos ?? [], [], 'nenhum pedido nasceu das recusas');
});

test('parte 4 · "peça e eu crio" pela Conversa: só com cartão; aprovado, abre o pedido na Forja; plano e instalação seguem na tela; código só abre na vista autenticada do app', async () => {
  const modo = await pede('/api/k/h/modo', { corpo: { sessao: SESSAO, modo: 'escrita_aprovada' } });
  assert.equal(modo.status, 200, JSON.stringify(modo.dado));
  await ok('/api/k/h/enviar', { corpo: { sessao: SESSAO, texto: 'crie um módulo de tokens' } });
  const esperando = await parada(SESSAO, 'waiting_approval');
  assert.ok(esperando, 'o turno parou no cartão'); assert.ok(vistos.at(-1).tools.some((f) => f.function.name === 'pedir_modulo'), 'a ferramenta é oferecida em modo de escrita');
  const cartao = esperando.projecoes.aprovacoes.find((a) => a.estado === 'pendente');
  assert.equal(cartao.ferramenta, 'pedir_modulo'); assert.deepEqual(cartao.escolhas, ['negar', 'uma_vez'], 'nunca "Nesta sessão" nem "Sempre"');
  assert.deepEqual((await ok('/api/k/forja')).pedidos ?? [], [], 'antes do cartão, nenhum pedido existe');
  const previa = await pede('/api/k/h/aprovacao/responder', { corpo: { id: cartao.id, escolha: 'uma_vez' } });
  assert.equal(previa.status, 428); assert.ok(previa.dado.resumo.includes(PEDIDO_MODULO), 'o cartão mostra o pedido inteiro');
  await ok('/api/k/h/aprovacao/responder', { corpo: { id: cartao.id, escolha: 'uma_vez', texto: await tk(previa.dado) } });
  const fim = await parada(SESSAO);
  assert.equal(fim.projecoes.chamadas.at(-1).ok, true); assert.equal(fim.projecoes.mensagens.at(-1).texto, 'Pedido aberto na Forja; o plano espera você.');
  const pedidoDe = async (id) => ok(`/api/k/forja/pedido?id=${id}`);
  const lista = (await ok('/api/k/forja')).pedidos; assert.equal(lista.length, 1);
  const id = lista[0].id, noPlano = await ate(async () => { const p = await pedidoDe(id); return p.estado === 'plano_proposto' ? p : null; });
  assert.ok(noPlano, 'a Forja andou sozinha só até o plano'); assert.deepEqual((await ok('/api/k/modulos')).modulos, [], 'nada instalado');
  // daqui em diante é a tela Módulos: aprovar o plano (texto exato), aprovar a proposta (texto e sha), ligar
  await confirma('/api/k/forja/plano', { id, decisao: 'aprovar' }, 'texto'); // onda 18e: o texto do plano sozinho não aprova; vai o token do clique
  const proposto = await ate(async () => { const p = await pedidoDe(id); return p.estado === 'proposto' ? p : null; });
  assert.ok(proposto, `a construção simulada chegou à proposta: ${JSON.stringify(await pedidoDe(id)).slice(0, 300)}`);
  await confirma('/api/k/forja/aprovar', { id, sha: proposto.proposta.sha }); // onda 18e: 428 + token do clique (o texto da proposta não confirma sozinho)
  const mod = (await ok('/api/k/modulos')).modulos[0];
  assert.deepEqual([mod.nome, mod.ligado], ['estudio-design', false], 'entra desligado');
  assert.equal((await fetch(`${BASE}/m/${mod.nome}/${mod.versao}/${mod.entrada}`)).status, 403, 'navegador sem chave do pai não recebe código');
  await ok('/api/k/modulos/ligar', { corpo: { nome: mod.nome } });
  const pagina = await fetch(`${BASE}/m/${mod.nome}/${mod.versao}/${mod.entrada}`), csp = pagina.headers.get('content-security-policy');
  assert.equal(pagina.status, 403); assert.match(csp, /frame-ancestors 'none'/);
  assert.match(await pagina.text(), /Módulos com código só abrem no app Koema/);
  const leitura = await pede(`/api/k/modulos/leitura?nome=${mod.nome}&leitura=espera.contagem`);
  assert.equal(leitura.status, 403); assert.match(leitura.dado.erro, /fora do manifesto/);
  assert.ok(arvore(path.join(DADOS, 'modulos')).length > 0 && arvore(path.join(DADOS, 'forja')).length > 0, 'módulos e forja do ensaio ficam na pasta do ensaio');
});

test('parte 6 · registro de auto-melhoria na ponte: o módulo instalado pela Forja entrou sozinho; desfazer muda o estado; a rota só aceita origem do dono', async () => {
  const l = await ok('/api/k/melhorias/lista');
  assert.equal(l.total, 1); const m = l.melhorias[0];
  assert.deepEqual([m.origem.tipo, m.estado, m.degrau, m.antes], ['forja', 'feita', 1, 'o módulo não existia']); assert.match(m.o_que, /estudio-design 1\.0\.0/); assert.match(m.por_que, /tokens e a paleta/); assert.match(m.desfazer, /Desfazer instalação/);
  assert.ok(fs.existsSync(path.join(DADOS, 'melhorias', 'registro.jsonl')), 'o registro do ensaio fica na pasta do ensaio');
  const manual = { o_que: 'Ajuste de teste', por_que: 'prova da rota', antes: 'a', depois: 'b', nao_medido: 'é só um teste', desfazer: 'não há o que desfazer', origem: { tipo: 'manual' } };
  assert.equal((await pede('/api/k/melhorias/incluir', { corpo: { ...manual, origem: { tipo: 'forja', ref: 'p-x' } } })).status, 403);
  assert.equal((await pede('/api/k/melhorias/incluir', { corpo: manual, token: null })).status, 403);
  await ok('/api/k/melhorias/incluir', { corpo: manual });
  await ok('/api/k/forja/desfazer', { corpo: { id: m.origem.ref } });
  const depois = await ok('/api/k/melhorias/lista');
  assert.deepEqual(depois.por_estado, { feita: 1, desfeita: 1, recusada: 0, barrada: 0 }); assert.deepEqual((await ok('/api/k/modulos')).modulos, [], 'o módulo saiu');
  assert.ok((await ok('/api/k/melhorias/protegidos')).protegidos.includes('servidor/koema-ui.mjs'));
});

test('parte 5 · grafo das automações na ponte: salvar um fluxo, ler o grafo derivado, gravar o desenho sem mudar o sha, testar e ler a execução no grafo', async () => {
  const definicao = { id: 'prova-grafo', nome: 'Prova grafo', gatilhos: [{ id: 'agora', tipo: 'manual' }], passos: [
    { id: 'se', tipo: 'condicao', params: { esquerda: 'a', operador: 'igual', direita: 'b', se_falso: 'pular', pular_ate: 'avisar' } },
    { id: 'meio', tipo: 'aviso_app', params: { titulo: 'Meio', texto: 'não devia rodar' } }, { id: 'avisar', tipo: 'aviso_app', params: { titulo: 'Fim', texto: 'feito' } }] };
  const s = await confirma('/api/k/f/salvar', { definicao, nova: true });
  const g = await ok(`/api/k/f/grafo?id=${s.id}`);
  assert.deepEqual(g.ligacoes.map((x) => `${x.de} -${x.saida}-> ${x.para}`), ['@gatilho:agora -dispara-> se', 'se -verdadeiro-> meio', 'se -falso-> avisar', 'meio -segue-> avisar', 'avisar -segue-> @fim']);
  assert.equal((await pede('/api/k/f/desenho', { corpo: { id: s.id, pos: { se: [10, 20] } }, token: null })).status, 403);
  await ok('/api/k/f/desenho', { corpo: { id: s.id, pos: { se: [10, 20], avisar: [300, 20] } } });
  const d = await ok(`/api/k/f/fluxo?id=${s.id}`);
  assert.deepEqual([d.versao, d.sha], [s.versao, s.sha], 'gravar o desenho não criou versão nem mudou o sha'); assert.deepEqual((await ok(`/api/k/f/desenho?id=${s.id}`)).pos, { se: [10, 20], avisar: [300, 20] });
  const t = await ok('/api/k/f/testar', { corpo: { id: s.id, versao: s.versao, sha: s.sha } });
  const x = await ok(`/api/k/f/execucao/grafo?id=${s.id}&exec=${t.exec}`);
  assert.deepEqual([x.versao, x.versao_confere, x.em_curso], [s.versao, true, false]);
  assert.deepEqual(Object.fromEntries(x.nos.filter((n) => n.classe === 'passo').map((n) => [n.id, n.estado])), { se: 'certo', meio: 'pulado', avisar: 'certo' });
  assert.deepEqual(x.ligacoes.filter((l2) => l2.percorrida).map((l2) => `${l2.de} -${l2.saida}-> ${l2.para}`), ['se -falso-> avisar', 'avisar -segue-> @fim']);
  assert.deepEqual(x.desenho.pos.se, [10, 20]);
});

test('a casa de quem roda termina vazia: nada nasceu fora da pasta do ensaio', () => {
  assert.deepEqual(arvore(CASA), []);
});
