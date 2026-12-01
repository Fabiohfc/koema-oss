// Testes da rota raw de preview de artefatos (previa.mjs).
// Valida: HMAC scoped por id/versão, recusa de host/origin/site estrangeiro,
// headers de segurança isolados (CSP própria, no-store, nosniff, no-referrer),
// ausência de token global na URL, e rejeição de id/versão inválidos.
// NÃO toca em artefatos_teste/transporte (outro agente).
import { strict as assert } from 'node:assert';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { criarHandlerPreview, derivarChave, montarPreviewUrl, CSP_PREVIEW } from '../servidor/artefatos/previa.mjs';

const TOKEN_SESSAO = crypto.randomBytes(32).toString('hex');
const HOST_VALIDO = '127.0.0.1:3030';
const HOSTS = new Set([HOST_VALIDO]);

function fakeRes() {
  const r = { statusCode: null, headers: {}, body: '' };
  r.writeHead = (status, headers) => { r.statusCode = status; Object.assign(r.headers, headers); };
  r.end = (body) => { r.body = body ?? ''; };
  return r;
}

function fakeReq(url, opts = {}) {
  const u = new URL(url, `http://${HOST_VALIDO}`);
  return {
    method: opts.method || 'GET',
    url: u.pathname + u.search,
    headers: {
      host: opts.host ?? HOST_VALIDO,
      origin: opts.origin ?? `http://${HOST_VALIDO}`,
      'sec-fetch-site': opts.site ?? 'same-origin',
      ...(opts.headers || {}),
    },
  };
}

const HTML_EXEMPLO = '<html><head><title>Teste</title></head><body><script>document.body.textContent="ok";</script></body></html>';

test('derivarChave: mesma entrada produz mesmo HMAC; entradas diferentes produzem HMACs distintos', () => {
  const k1 = derivarChave(TOKEN_SESSAO, 'abc-123', 1);
  const k2 = derivarChave(TOKEN_SESSAO, 'abc-123', 1);
  const k3 = derivarChave(TOKEN_SESSAO, 'abc-123', 2);
  const k4 = derivarChave(TOKEN_SESSAO, 'xyz-999', 1);
  assert.equal(k1, k2, 'mesma entrada deve produzir chave igual');
  assert.notEqual(k1, k3, 'versão diferente deve produzir chave diferente');
  assert.notEqual(k1, k4, 'id diferente deve produzir chave diferente');
  assert.ok(/^[a-f0-9]{64}$/.test(k1), 'chave deve ser hex sha256');
});

test('derivarChave: retorna null para entradas inválidas', () => {
  assert.equal(derivarChave(null, 'abc', 1), null);
  assert.equal(derivarChave('', 'abc', 1), null);
  assert.equal(derivarChave(TOKEN_SESSAO, '', 1), null);
  assert.equal(derivarChave(TOKEN_SESSAO, 'abc', 0), null);
  assert.equal(derivarChave(TOKEN_SESSAO, 'abc', -1), null);
  assert.equal(derivarChave(TOKEN_SESSAO, 'abc', 1.5), null);
});

test('montarPreviewUrl: gera URL relativa com chave HMAC, sem token global', () => {
  const chave = derivarChave(TOKEN_SESSAO, 'meu-artefato', 3);
  const url = montarPreviewUrl('meu-artefato', 3, chave);
  assert.ok(url.startsWith('/api/k/d/artefatos/preview/meu-artefato/3?k='));
  assert.ok(url.includes(encodeURIComponent(chave)));
  // A URL NÃO deve conter o token de sessão global
  assert.ok(!url.includes(TOKEN_SESSAO), 'URL não deve expor token global');
});

test('handler: serve HTML 200 com CSP isolada e headers de segurança quando chave válida', async () => {
  const lerHtml = (id, v) => ({ html: HTML_EXEMPLO, nome: 'teste' });
  const handler = criarHandlerPreview({ lerHtml, hosts: HOSTS });
  const chave = derivarChave(TOKEN_SESSAO, 'abc-def', 1);
  const url = montarPreviewUrl('abc-def', 1, chave);
  const req = fakeReq(`http://${HOST_VALIDO}${url}`);
  const res = fakeRes();

  const atendido = await handler.atende(req, res);
  assert.equal(atendido, true);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'text/html; charset=utf-8');
  assert.equal(res.headers['content-security-policy'], CSP_PREVIEW);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['referrer-policy'], 'no-referrer');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.body, HTML_EXEMPLO);
});

test('handler: recusa 403 quando host fora da lista', async () => {
  const handler = criarHandlerPreview({ lerHtml: () => ({ html: 'x', nome: 'x' }), hosts: HOSTS });
  const chave = derivarChave(TOKEN_SESSAO, 'abc-def', 1);
  const url = montarPreviewUrl('abc-def', 1, chave);
  const req = fakeReq(`http://evil.com${url}`, { host: 'evil.com' });
  const res = fakeRes();

  await handler.atende(req, res);
  assert.equal(res.statusCode, 403);
  assert.match(res.body, /host/i);
});

test('handler: recusa 403 quando Sec-Fetch-Site é cross-site', async () => {
  const handler = criarHandlerPreview({ lerHtml: () => ({ html: 'x', nome: 'x' }), hosts: HOSTS });
  const chave = derivarChave(TOKEN_SESSAO, 'abc-def', 1);
  const url = montarPreviewUrl('abc-def', 1, chave);
  const req = fakeReq(`http://${HOST_VALIDO}${url}`, { site: 'cross-site' });
  const res = fakeRes();

  await handler.atende(req, res);
  assert.equal(res.statusCode, 403);
  assert.match(res.body, /origem/i);
});

test('handler: recusa 403 quando origin é estrangeiro', async () => {
  const handler = criarHandlerPreview({ lerHtml: () => ({ html: 'x', nome: 'x' }), hosts: HOSTS });
  const chave = derivarChave(TOKEN_SESSAO, 'abc-def', 1);
  const url = montarPreviewUrl('abc-def', 1, chave);
  const req = fakeReq(`http://${HOST_VALIDO}${url}`, { origin: 'http://malicioso.com' });
  const res = fakeRes();

  await handler.atende(req, res);
  assert.equal(res.statusCode, 403);
  assert.match(res.body, /origem/i);
});

test('handler: aceita Sec-Fetch-Site "none" (iframe sandboxed)', async () => {
  const handler = criarHandlerPreview({ lerHtml: () => ({ html: HTML_EXEMPLO, nome: 'x' }), hosts: HOSTS });
  const chave = derivarChave(TOKEN_SESSAO, 'abc-def', 1);
  const url = montarPreviewUrl('abc-def', 1, chave);
  const req = fakeReq(`http://${HOST_VALIDO}${url}`, { site: 'none', origin: undefined });
  delete req.headers.origin;
  const res = fakeRes();

  await handler.atende(req, res);
  assert.equal(res.statusCode, 200);
});

test('handler: recusa 400 para id inválido', async () => {
  const handler = criarHandlerPreview({ lerHtml: () => ({ html: 'x', nome: 'x' }), hosts: HOSTS });
  const req = fakeReq(`http://${HOST_VALIDO}/api/k/d/artefatos/preview/INVALIDO!!/1?k=abc`);
  const res = fakeRes();

  await handler.atende(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body, /id inválido/i);
});

test('handler: recusa 400 para versão inválida (não inteira, zero, negativa)', async () => {
  const handler = criarHandlerPreview({ lerHtml: () => ({ html: 'x', nome: 'x' }), hosts: HOSTS });
  for (const v of ['0', '-1', 'abc', '1.5']) {
    const req = fakeReq(`http://${HOST_VALIDO}/api/k/d/artefatos/preview/abc-def/${v}?k=x`);
    const res = fakeRes();
    await handler.atende(req, res);
    assert.equal(res.statusCode, 400, `versão ${v} deve ser recusada`);
    assert.match(res.body, /versão inválida/i);
  }
});

test('handler: recusa 405 para método não GET', async () => {
  const handler = criarHandlerPreview({ lerHtml: () => ({ html: 'x', nome: 'x' }), hosts: HOSTS });
  const chave = derivarChave(TOKEN_SESSAO, 'abc-def', 1);
  const url = montarPreviewUrl('abc-def', 1, chave);
  const req = fakeReq(`http://${HOST_VALIDO}${url}`, { method: 'POST' });
  const res = fakeRes();

  await handler.atende(req, res);
  assert.equal(res.statusCode, 405);
});

test('handler: delega erro de lerHtml com status correto', async () => {
  const err = new Error('artefato não existe');
  err.status = 404;
  const handler = criarHandlerPreview({ lerHtml: () => { throw err; }, hosts: HOSTS });
  const chave = derivarChave(TOKEN_SESSAO, 'abc-def', 1);
  const url = montarPreviewUrl('abc-def', 1, chave);
  const req = fakeReq(`http://${HOST_VALIDO}${url}`);
  const res = fakeRes();

  await handler.atende(req, res);
  assert.equal(res.statusCode, 404);
  assert.match(res.body, /não existe/i);
});

test('handler: retorna false para caminho fora do prefixo (não interfere em outras rotas)', async () => {
  const handler = criarHandlerPreview({ lerHtml: () => ({ html: 'x', nome: 'x' }), hosts: HOSTS });
  const req = fakeReq(`http://${HOST_VALIDO}/api/k/d/artefatos/ler?id=abc`);
  const res = fakeRes();

  const atendido = await handler.atende(req, res);
  assert.equal(atendido, false);
  assert.equal(res.statusCode, null, 'resposta não deve ter sido escrita');
});

test('CSP_PREVIEW restringe scripts e origem também no documento aberto diretamente', () => {
  assert.ok(CSP_PREVIEW.includes("default-src 'none'"));
  assert.ok(CSP_PREVIEW.includes("script-src 'unsafe-inline'"));
  assert.ok(CSP_PREVIEW.includes("style-src 'unsafe-inline'"));
  assert.ok(CSP_PREVIEW.includes("connect-src 'none'"));
  assert.ok(CSP_PREVIEW.includes("object-src 'none'"));
  assert.ok(CSP_PREVIEW.includes("base-uri 'none'"));
  assert.ok(CSP_PREVIEW.includes("form-action 'none'"));
  assert.ok(CSP_PREVIEW.includes("frame-ancestors 'self'"));
  assert.ok(CSP_PREVIEW.includes('sandbox allow-scripts'));
});

test('chaves de tokens diferentes são distintas (isolamento entre sessões)', () => {
  const token2 = crypto.randomBytes(32).toString('hex');
  const k1 = derivarChave(TOKEN_SESSAO, 'abc', 1);
  const k2 = derivarChave(token2, 'abc', 1);
  assert.notEqual(k1, k2, 'tokens de sessão diferentes devem produzir chaves diferentes');
});
