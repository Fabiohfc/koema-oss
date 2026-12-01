import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { criarProjetos, criarClienteOpenDesign, caminhoProjeto } from '../servidor/criar/projetos.mjs';
import { registrarProjetos } from '../servidor/criar/projetos_rotas.mjs';
import { criarRoteador, registrarConfirmacao } from '../servidor/onda2/comum.mjs';

function mundo(contexto, opcoes = {}) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-projetos-'));
  contexto.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const chamadas = [], arquivos = new Map();
  let run = null;
  const cliente = criarClienteOpenDesign({ fetchImpl: async (url, init) => {
    const rota = url.pathname, corpo = init.body ? JSON.parse(init.body) : null;
    chamadas.push({ rota, corpo, method: init.method });
    const resposta = dado => new Response(JSON.stringify(dado), { status: 200 });
    if (opcoes.responder) {
      const especial = await opcoes.responder({ rota, corpo, init });
      if (especial) return especial;
    }
    if (rota === '/api/projects') return resposta({ project: { id: corpo.id }, conversationId: 'conversa-do-projeto' });
    if (rota === '/api/agents') return resposta({ agents: [{ id: 'codex', label: 'Codex', available: true }] });
    if (rota.endsWith('/files') && init.method === 'POST') { arquivos.set(corpo.name, corpo.content); return resposta({ file: { name: corpo.name } }); }
    if (rota.endsWith('/files')) return resposta({ files: [...arquivos].map(([nome, texto]) => ({ path: nome, name: nome, type: 'file', size: Buffer.byteLength(texto) })) });
    if (rota.includes('/files/')) return new Response(arquivos.get(decodeURIComponent(rota.split('/files/')[1])) || '');
    if (rota === '/api/runs') {
      run = { id: 'run-' + crypto.randomUUID(), projectId: corpo.projectId, conversationId: corpo.conversationId, status: 'running' };
      return new Response(JSON.stringify({ runId: run.id, conversationId: run.conversationId }), { status: 202 });
    }
    if (rota.endsWith('/cancel')) { run.status = 'canceled'; return resposta({ ok: true }); }
    if (rota.startsWith('/api/runs/')) return resposta(run);
    throw Error('Rota não prevista: ' + rota);
  } });
  const projetos = criarProjetos({ raiz, cliente });
  return { raiz, cliente, projetos, chamadas, arquivos, run: () => run };
}
const novo = projetos => projetos.criar({ chave: crypto.randomUUID(), nome: 'Prova de criação', perfil: 'prototype' });
const pedido = id => ({ id, chave: crypto.randomUUID(), pedido: 'Crie uma calculadora com os dados das fontes.', agente: 'codex', modelo: 'modelo-teste' });

test('criação é idempotente, conserva conversa e só lista projetos da Koema', async contexto => {
  const ambiente = mundo(contexto), entrada = { chave: crypto.randomUUID(), nome: 'Projeto', perfil: 'ppt' };
  const primeiro = await ambiente.projetos.criar(entrada);
  assert.equal((await ambiente.projetos.criar(entrada)).id, primeiro.id);
  assert.equal(ambiente.chamadas.filter(item => item.rota === '/api/projects').length, 1);
  assert.equal(ambiente.projetos.listar()[0].conversa, 'conversa-do-projeto');
  await assert.rejects(ambiente.projetos.criar({ ...entrada, nome: 'Outro' }), erro => erro.status === 409);
  assert.throws(() => ambiente.projetos.ler('projeto-de-outro-app'), erro => erro.status === 400);
  const reaberto = criarProjetos({ raiz: ambiente.raiz, cliente: ambiente.cliente });
  assert.equal(reaberto.ler(primeiro.id).nome, 'Projeto');
});

test('fontes preservam conteúdo e hash; execução e revisão usam o mesmo projeto e conversa', async contexto => {
  const ambiente = mundo(contexto), projeto = await novo(ambiente.projetos);
  const fontes = await ambiente.projetos.fonte({ id: projeto.id, nome: 'dados.csv', texto: 'mes,receita\noutubro,120' });
  assert.match(fontes.fontes[0].sha256, /^[a-f0-9]{64}$/);
  const entrada = pedido(projeto.id);
  const primeira = await ambiente.projetos.executar(entrada);
  assert.equal((await ambiente.projetos.executar(entrada)).runId, primeira.runId);
  assert.equal(ambiente.chamadas.filter(item => item.rota === '/api/runs').length, 1);
  await assert.rejects(ambiente.projetos.executar(pedido(projeto.id)), erro => erro.status === 409);
  await assert.rejects(ambiente.projetos.fonte({ id: projeto.id, nome: 'nova.txt', texto: 'texto' }), erro => erro.status === 409);
  ambiente.run().status = 'succeeded';
  ambiente.run().strategyTask = { terminal: false };
  await assert.rejects(ambiente.projetos.executar(pedido(projeto.id)), erro => erro.status === 409);
  ambiente.run().strategyTask.terminal = true;
  await ambiente.projetos.executar({ ...pedido(projeto.id), pedido: 'Mude apenas o título.' });
  const chamadas = ambiente.chamadas.filter(item => item.rota === '/api/runs');
  assert.equal(chamadas[0].corpo.projectId, chamadas[1].corpo.projectId);
  assert.equal(chamadas[0].corpo.conversationId, chamadas[1].corpo.conversationId);
  assert.equal(chamadas[0].corpo.model, 'modelo-teste');
});

test('cancelamento se limita ao run do projeto; resposta de outro projeto é recusada', async contexto => {
  const ambiente = mundo(contexto), projeto = await novo(ambiente.projetos);
  await ambiente.projetos.executar(pedido(projeto.id));
  ambiente.run().projectId = 'fora-da-koema';
  await assert.rejects(ambiente.projetos.cancelar({ id: projeto.id }), erro => erro.status === 502);
  assert.equal(ambiente.chamadas.filter(item => item.rota.endsWith('/cancel')).length, 0);
  ambiente.run().projectId = projeto.id;
  await ambiente.projetos.cancelar({ id: projeto.id });
  assert.equal(ambiente.run().status, 'canceled');
});

test('confidencial não sai para runtime não verificado', async contexto => {
  const ambiente = mundo(contexto);
  const projeto = await ambiente.projetos.criar({ chave: crypto.randomUUID(), nome: 'Confidencial', confidencial: true });
  await assert.rejects(ambiente.projetos.executar(pedido(projeto.id)), erro => erro.status === 403);
  assert.equal(ambiente.chamadas.some(item => item.rota === '/api/runs'), false);
});

test('resultado de envio incerto é persistido e impede repetição', async contexto => {
  const ambiente = mundo(contexto, { responder: ({ rota }) => { if (rota === '/api/runs') throw Error('transporte perdido'); } });
  const projeto = await novo(ambiente.projetos), entrada = pedido(projeto.id);
  await assert.rejects(ambiente.projetos.executar(entrada), erro => erro.extra.resultado_incerto === true);
  const reaberto = criarProjetos({ raiz: ambiente.raiz, cliente: ambiente.cliente });
  await assert.rejects(reaberto.executar(entrada), erro => erro.status === 409);
  assert.equal(ambiente.chamadas.filter(item => item.rota === '/api/runs').length, 1);
});

test('falha no corpo da resposta mutante continua sendo resultado incerto', async () => {
  const cliente = criarClienteOpenDesign({ fetchImpl: async () => new Response(new ReadableStream({
    start(controller) { controller.error(new Error('stream interrompido')); },
  })) });
  await assert.rejects(cliente.pedir('/api/runs', { method: 'POST', corpo: {} }), erro => erro.extra.resultado_incerto === true);
});

test('reconcilia resposta perdida pelo identificador sem repetir a geração', async contexto => {
  let perdido;
  const ambiente = mundo(contexto, { responder: ({ rota, corpo, init }) => {
    if (rota === '/api/runs' && init.method === 'POST') {
      perdido = { id: 'run-recuperado', projectId: corpo.projectId, conversationId: corpo.conversationId,
        agentId: corpo.agentId, clientRequestId: corpo.clientRequestId, status: 'succeeded' };
      throw Error('resposta perdida depois de aceitar');
    }
    if (rota === '/api/runs' && init.method === 'GET') return new Response(JSON.stringify({ runs: [perdido] }));
  } });
  const projeto = await novo(ambiente.projetos), entrada = pedido(projeto.id);
  await assert.rejects(ambiente.projetos.executar(entrada));
  const resultado = await ambiente.projetos.reconciliar({ id: projeto.id });
  assert.equal(resultado.reconciliado, true);
  assert.equal(resultado.projeto.pendente, null);
  assert.equal((await ambiente.projetos.executar(entrada)).runId, 'run-recuperado');
  assert.equal(ambiente.chamadas.filter(item => item.rota === '/api/runs' && item.method === 'POST').length, 1);
});

test('reconciliação não confunde execução de outra conversa', async contexto => {
  let perdido;
  const ambiente = mundo(contexto, { responder: ({ rota, corpo, init }) => {
    if (rota === '/api/runs' && init.method === 'POST') {
      perdido = { id: 'outro-run', projectId: corpo.projectId, conversationId: 'outra-conversa',
        agentId: corpo.agentId, clientRequestId: corpo.clientRequestId };
      throw Error('transporte');
    }
    if (rota === '/api/runs' && init.method === 'GET') return new Response(JSON.stringify({ runs: [perdido] }));
  } });
  const projeto = await novo(ambiente.projetos);
  await assert.rejects(ambiente.projetos.executar(pedido(projeto.id)));
  const resultado = await ambiente.projetos.reconciliar({ id: projeto.id });
  assert.equal(resultado.reconciliado, false);
  assert.ok(resultado.projeto.pendente);
});

test('prévia tem versões imutáveis e não dá acesso a caminhos arbitrários', async contexto => {
  const ambiente = mundo(contexto), projeto = await novo(ambiente.projetos);
  ambiente.arquivos.set('index.html', '<h1>Versão 1</h1>');
  const primeira = await ambiente.projetos.previa({ id: projeto.id, nome: 'index.html' });
  assert.equal((await ambiente.projetos.previa({ id: projeto.id, nome: 'index.html' })).versao, 1);
  ambiente.arquivos.set('index.html', '<h1>Versão 2</h1>');
  assert.equal((await ambiente.projetos.previa({ id: projeto.id, nome: 'index.html' })).versao, 2);
  assert.equal(ambiente.projetos.lerPrevia(projeto.id, primeira.versao).html, '<h1>Versão 1</h1>');
  for (const nome of ['../segredo', '/etc/passwd', 'fontes/../../arquivo', '%2e%2e/x', 'a\\b', '.env', 'a?x']) {
    assert.throws(() => caminhoProjeto(nome), erro => erro.status === 400);
  }
  fs.writeFileSync(path.join(ambiente.raiz, projeto.id, 'previas/1.html'), 'alterado');
  assert.throws(() => ambiente.projetos.lerPrevia(projeto.id, 1), erro => erro.status === 409);
});

test('API exige confirmação humana; prévia usa capacidade restrita e CSP sem rede', async contexto => {
  const ambiente = mundo(contexto), hosts = new Set(), token = crypto.randomBytes(32).toString('hex');
  const rotas = criarRoteador({ token, hosts });
  registrarConfirmacao(rotas, undefined, { ensaio: true });
  const preview = registrarProjetos(rotas, ambiente.projetos, { token, hosts });
  const servidor = http.createServer(async (req, res) => {
    if (await preview.atende(req, res)) return;
    if (!await rotas.atende(req, res)) { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve));
  contexto.after(() => { servidor.closeAllConnections(); servidor.close(); });
  const host = `127.0.0.1:${servidor.address().port}`, base = `http://${host}`;
  hosts.add(host);
  const post = async (rota, corpo, origem = base) => {
    const response = await fetch(base + '/api/k/' + rota, { method: 'POST', headers: { origin: origem, 'content-type': 'application/json', 'x-koema-token': token }, body: JSON.stringify(corpo) });
    return { status: response.status, dado: await response.json() };
  };
  const projeto = await novo(ambiente.projetos), entrada = pedido(projeto.id);
  assert.equal((await post('d/projetos/executar', entrada, 'https://fora.invalid')).status, 403);
  const aviso = await post('d/projetos/executar', entrada);
  assert.equal(aviso.status, 428);
  assert.equal(ambiente.run(), null);
  await post('o2/confirmar/abrir', { pedido: aviso.dado.pedido });
  const confirmado = await post('o2/confirmar/liberar', { pedido: aviso.dado.pedido });
  assert.equal((await post('d/projetos/executar', { ...entrada, confirmacao: confirmado.dado.token })).status, 200);
  ambiente.arquivos.set('index.html', '<html><button onclick="this.textContent=42">Calcular</button></html>');
  const render = await post('d/projetos/previa', { id: projeto.id, nome: 'index.html' });
  assert.equal(render.status, 200);
  assert.ok(!render.dado.preview_url.includes(token));
  const pagina = await fetch(base + render.dado.preview_url);
  assert.equal(pagina.status, 200);
  assert.match(pagina.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(await pagina.text(), /Calcular/);
  assert.equal((await fetch(base + render.dado.preview_url.replace(/k=.*/, 'k=' + '0'.repeat(64)))).status, 403);
  assert.equal((await fetch(base + render.dado.preview_url, { headers: { origin: 'https://fora.invalid' } })).status, 403);
});

test('motor é apenas loopback e nunca segue redirecionamento', async () => {
  for (const origem of ['https://127.0.0.1:7456', 'http://example.com', 'http://127.0.0.1:7456/caminho', 'http://user:pass@127.0.0.1:7456']) assert.throws(() => criarClienteOpenDesign({ origem }));
  const cliente = criarClienteOpenDesign({ fetchImpl: async (_url, init) => {
    assert.equal(init.redirect, 'error'); return new Response('{}');
  } });
  await cliente.pedir('/api/projects');
  await assert.rejects(cliente.pedir('http://fora.invalid/api/projects'), erro => erro.status === 400);
});

test('modelo omitido ou default não aciona executor nem escolhe outra conta', async contexto => {
  const ambiente = mundo(contexto), projeto = await novo(ambiente.projetos);
  for (const modelo of [undefined, '', 'default']) {
    await assert.rejects(ambiente.projetos.executar({ ...pedido(projeto.id), modelo }), erro => erro.status === 400);
  }
  assert.equal(ambiente.chamadas.some(item => item.rota === '/api/runs'), false);
});

test('ligar motor só chama inicializador quando há falha de conexão e não contorna recusa', async contexto => {
  const ambiente = mundo(contexto);
  let ativo = false, inicializacoes = 0;
  const projetos = criarProjetos({ raiz: ambiente.raiz, cliente: {
    pedir: async () => { if (!ativo) throw Object.assign(new Error('sem conexão'), { status: 503 }); return { projects: [] }; },
  }, iniciarMotor: async () => { inicializacoes++; ativo = true; } });
  assert.equal((await projetos.ligar()).ligado, true);
  assert.equal((await projetos.ligar()).ja_ativo, true);
  assert.equal(inicializacoes, 1);
  const negado = criarProjetos({ raiz: ambiente.raiz, cliente: {
    pedir: async () => { throw Object.assign(new Error('recusado'), { status: 403 }); },
  }, iniciarMotor: async () => { inicializacoes++; } });
  await assert.rejects(negado.ligar(), erro => erro.status === 403);
  assert.equal(inicializacoes, 1);
});

test('leitura textual não corrompe arquivos binários silenciosamente', async contexto => {
  const ambiente = mundo(contexto), projeto = await novo(ambiente.projetos);
  await assert.rejects(ambiente.projetos.arquivo({ id: projeto.id, nome: 'imagem.png' }), erro => erro.status === 415);
});
