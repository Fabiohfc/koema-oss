import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarRoteador, registrarConfirmacao, exigeConfirmacao } from '../servidor/onda2/comum.mjs';
// O módulo do celular mora numa pasta de trabalho local (fora do repositório público): sem ele, o teste fica pulado.
const ENTRADA = new URL('../../../Documents/Codex/2026-11-21-koema-deixei-algumas-coisas-rodando-mo/celular/entrada.mjs', import.meta.url);
const SEM_CELULAR = !fs.existsSync(ENTRADA) && 'falta o módulo local do celular (entrada.mjs), fora do repositório público';
const { criarEntrada, criarEstado } = SEM_CELULAR ? {} : await import(ENTRADA.href);

test('celular pareado confirma somente seu diálogo; navegador comum, revogação e repetição recusados', { skip: SEM_CELULAR }, async (context) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-confirmacao-mobile-'));
  const arquivo = path.join(pasta, 'estado.json'), estado = criarEstado(arquivo);
  const token = crypto.randomBytes(32).toString('hex'), hosts = new Set();
  const roteador = criarRoteador({ token, hosts });
  registrarConfirmacao(roteador, undefined, { estadoCelular: arquivo });
  let executadas = 0;
  roteador.escrita('/acao', (corpo) => {
    exigeConfirmacao(corpo, 'Carregar o modelo de teste');
    executadas += 1;
    return { executadas };
  });
  const upstream = http.createServer(async (req, res) => {
    if (!await roteador.atende(req, res)) { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const destino = `127.0.0.1:${upstream.address().port}`;
  hosts.add(destino);
  const origem = 'https://koema.example.ts.net';
  const entrada = criarEntrada({ origem, estado, upstream: `http://${destino}` });
  await new Promise(resolve => entrada.listen(0, '127.0.0.1', resolve));
  context.after(async () => {
    entrada.closeAllConnections(); upstream.closeAllConnections();
    await Promise.all([new Promise(resolve => entrada.close(resolve)), new Promise(resolve => upstream.close(resolve))]);
    fs.rmSync(pasta, { recursive: true });
  });
  function pedir(rota, { corpo, cookie, janela = 'janela-1', headers = {}, direto = false } = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port: direto ? upstream.address().port : entrada.address().port,
        path: rota, method: corpo === undefined ? 'GET' : 'POST',
        headers: {
          host: direto ? destino : new URL(origem).host,
          origin: direto ? `http://${destino}` : origem,
          'content-type': 'application/json', 'x-koema-token': token,
          'x-koema-origem': janela, ...(cookie ? { cookie } : {}), ...headers,
        },
      }, res => {
        let texto = '';
        res.on('data', parte => texto += parte);
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, dado: JSON.parse(texto) }));
      });
      req.on('error', reject);
      req.end(corpo === undefined ? undefined : JSON.stringify(corpo));
    });
  }
  async function parear() {
    const resposta = await pedir('/_celular/entrar', { corpo: { codigo: estado.convidar() } });
    assert.equal(resposta.status, 200);
    return resposta.headers['set-cookie'][0].split(';')[0];
  }
  const prefixo = '/api/k/o2/confirmar';
  assert.equal((await pedir(`${prefixo}/modo`)).status, 401);
  assert.equal((await pedir(`${prefixo}/modo`, { direto: true })).dado.http_libera, false);
  const cookie = await parear(), outro = await parear();
  assert.equal((await pedir(`${prefixo}/modo`, { cookie })).dado.http_libera, true);
  const inicial = await pedir('/acao', { cookie, corpo: {} });
  assert.equal(inicial.status, 428);
  const pedido = inicial.dado.pedido;
  assert.equal((await pedir(`${prefixo}/liberar`, { cookie, corpo: { pedido } })).status, 403);
  assert.equal((await pedir(`${prefixo}/abrir`, { cookie, corpo: { pedido } })).status, 200);
  assert.equal((await pedir(`${prefixo}/liberar`, { cookie: outro, corpo: { pedido } })).status, 403);
  assert.equal((await pedir(`${prefixo}/liberar`, { cookie, janela: 'outra', corpo: { pedido } })).status, 403);
  assert.equal((await pedir(`${prefixo}/abrir`, { cookie: outro, corpo: { pedido } })).status, 403);
  assert.equal((await pedir(`${prefixo}/liberar`, { direto: true, corpo: { pedido } })).status, 403);
  assert.equal((await pedir(`${prefixo}/liberar`, { cookie, corpo: { pedido }, headers: { origin: 'https://evil.invalid' } })).status, 403);
  const liberado = await pedir(`${prefixo}/liberar`, { cookie, corpo: { pedido } });
  assert.equal(liberado.status, 200);
  assert.equal((await pedir('/acao', { cookie, corpo: { confirmacao: liberado.dado.token } })).status, 200);
  assert.equal((await pedir('/acao', { cookie, corpo: { confirmacao: liberado.dado.token } })).status, 428);
  assert.equal((await pedir(`${prefixo}/liberar`, { cookie, corpo: { pedido } })).status, 404);
  const pendente = (await pedir('/acao', { cookie, corpo: {} })).dado.pedido;
  await pedir(`${prefixo}/abrir`, { cookie, corpo: { pedido: pendente } });
  const credencial = cookie.split('=')[1];
  const salvo = estado.ler();
  delete salvo.sessoes[crypto.createHash('sha256').update(credencial).digest('hex')];
  estado.salvar(salvo);
  assert.equal((await pedir(`${prefixo}/liberar`, { cookie, corpo: { pedido: pendente } })).status, 401);
  assert.equal((await pedir(`${prefixo}/liberar`, {
    direto: true, corpo: { pedido: pendente }, headers: { 'x-koema-celular-sessao': credencial },
  })).status, 403);
  assert.equal((await pedir(`${prefixo}/modo`, {
    direto: true, headers: { 'x-koema-celular-sessao': token },
  })).dado.http_libera, false);
  const hashOutro = crypto.createHash('sha256').update(outro.split('=')[1]).digest('hex');
  const expirado = estado.ler();
  expirado.sessoes[hashOutro].expira = Date.now() - 1;
  estado.salvar(expirado);
  assert.equal((await pedir(`${prefixo}/modo`, {
    direto: true, headers: { 'x-koema-celular-sessao': outro.split('=')[1] },
  })).dado.http_libera, false);
  fs.writeFileSync(arquivo, '{');
  assert.equal((await pedir(`${prefixo}/modo`, {
    direto: true, headers: { 'x-koema-celular-sessao': credencial },
  })).dado.http_libera, false);
  assert.equal(executadas, 1);
});
