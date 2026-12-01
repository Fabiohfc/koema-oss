// Onda 18 · teste do pool de contas, webhook local e passo esperar_ate.
// Sem rede real (webhook usa http.createServer em porta efêmera só para o teste), sem assinatura real.
// Rodar: node --test teste/pool_webhook_espera_teste.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { criarPool } from '../servidor/assinaturas/pool.mjs';
import { criarWebhook } from '../servidor/fluxos/webhook.mjs';
import { EXECUTORES } from '../servidor/fluxos/passos.mjs';
import { validar, LIMITES } from '../servidor/fluxos/modelo.mjs';

// ================= POOL =================

test('pool · escolhe conta saudável do provedor em round-robin por última usada', () => {
  let t = 0;
  const pool = criarPool({
    contas: [
      { id: 'c1', provedor: 'claude' },
      { id: 'c2', provedor: 'claude' },
      { id: 'x1', provedor: 'codex' },
    ],
    agora: () => t,
    janelaMs: 1000,
  });
  // primeira escolha: c1 (menos recente)
  assert.equal(pool.escolher('claude'), 'c1');
  pool.registrarUso('c1'); t += 10;
  // c2 agora é menos recente
  assert.equal(pool.escolher('claude'), 'c2');
  pool.registrarUso('c2'); t += 10;
  // volta pra c1
  assert.equal(pool.escolher('claude'), 'c1');
  // provedor sem conta retorna null
  assert.equal(pool.escolher('gemini'), null);
});

test('pool · marca limite e troca para outra conta; janela expira e volta', () => {
  let t = 1000; // começa > 0 para evitar edge case de limiteEm=0 vs "nunca marcado"
  const pool = criarPool({
    contas: [{ id: 'a', provedor: 'p' }, { id: 'b', provedor: 'p' }],
    agora: () => t,
    janelaMs: 100,
  });
  // ambas começam com ultimaUsada=-1; 'a' vem primeiro na lista
  assert.equal(pool.escolher('p'), 'a');
  pool.registrarUso('a'); // a.ultimaUsada = 1000
  pool.marcarLimite('a', 'quota'); // a.limiteEm = 1000
  // a no limite → b (única saudável)
  assert.equal(pool.escolher('p'), 'b');
  pool.registrarUso('b'); t += 10; // b.ultimaUsada = 1010
  assert.equal(pool.escolher('p'), 'b'); // a ainda no limite (1010-1000=10 < 100)
  t += 100; // t=1110: janela expirou (1110-1000=110 >= 100)
  // ambas saudáveis: a.ultimaUsada=1000, b.ultimaUsada=1010 → a é menos recente
  assert.equal(pool.escolher('p'), 'a');
});

test('pool · ehLimite reconhece marcas de quota/rate-limit', () => {
  const pool = criarPool({ contas: [] });
  assert.ok(pool.ehLimite('Rate limit exceeded', ''));
  assert.ok(pool.ehLimite('', 'HTTP 429 too many requests'));
  assert.ok(pool.ehLimite('quota exceeded', 'billing'));
  assert.ok(!pool.ehLimite('erro genérico', 'nada aqui'));
});

test('pool · resumo conta totais e quantas estão no limite', () => {
  let t = 0;
  const pool = criarPool({
    contas: [{ id: 'a', provedor: 'p' }, { id: 'b', provedor: 'p' }, { id: 'c', provedor: 'q' }],
    agora: () => t,
    janelaMs: 100,
  });
  pool.marcarLimite('a', 'x');
  const r = pool.resumo();
  assert.equal(r.contas, 3);
  assert.equal(r.provedores, 2);
  assert.equal(r.noLimite, 1);
  t += 200;
  assert.equal(pool.resumo().noLimite, 0);
});

// ================= WEBHOOK =================

test('webhook · aceita POST local com token válido e repassa evento', async () => {
  const eventos = [];
  const wh = criarWebhook({
    token: 'segredo-onda18',
    onEvento: async (e) => { eventos.push(e); return { recebido: true }; },
  });
  const server = http.createServer((req, res) => wh.handler(req, res));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const port = server.address().port;
  try {
    const post = async (body, token = 'segredo-onda18') => {
      const payload = JSON.stringify(body);
      return new Promise((ok, falha) => {
        const req = http.request({ hostname: '127.0.0.1', port, method: 'POST', path: '/', headers: { 'x-koema-token': token, 'content-type': 'application/json' } }, (res) => {
          let data = ''; res.on('data', (c) => data += c); res.on('end', () => ok({ status: res.statusCode, body: data }));
        });
        req.on('error', falha);
        req.write(payload); req.end();
      });
    };
    // OK
    const r1 = await post({ tipo: 'ci_pronto', id: 'r1', dados: { sha: 'abc' } });
    assert.equal(r1.status, 200);
    assert.deepEqual(JSON.parse(r1.body), { ok: true, recebido: true });
    assert.equal(eventos.length, 1);
    assert.equal(eventos[0].tipo, 'ci_pronto');
    assert.equal(eventos[0].id, 'r1');
    // token errado
    const r2 = await post({ tipo: 'x' }, 'errado');
    assert.equal(r2.status, 401);
    // falta tipo
    const r3 = await post({ dados: {} });
    assert.equal(r3.status, 422);
    // GET não permitido
    const r4 = await new Promise((ok) => {
      const req = http.request({ hostname: '127.0.0.1', port, method: 'GET', path: '/' }, (res) => {
        let d = ''; res.on('data', (c) => d += c); res.on('end', () => ok({ status: res.statusCode }));
      });
      req.end();
    });
    assert.equal(r4.status, 405);
  } finally {
    server.close();
  }
});

// ================= ESPERAR_ATE =================

test('esperar_ate · valida definição com passo esperar_ate (ISO e ms)', () => {
  const base = { id: 'esp', nome: 'Espera', gatilhos: [{ id: 'm', tipo: 'manual' }] };
  const iso = { ...base, passos: [{ id: 'e', tipo: 'esperar_ate', params: { ate: '2026-11-16T08:00:00Z' } }] };
  assert.ok(validar(iso).ok, JSON.stringify(validar(iso).erros));
  const ms = { ...base, passos: [{ id: 'e', tipo: 'esperar_ate', params: { ate: Date.now() + 1000 } }] };
  assert.ok(validar(ms).ok);
  const ruim = { ...base, passos: [{ id: 'e', tipo: 'esperar_ate', params: { ate: 'não é data' } }] };
  assert.ok(!validar(ruim).ok);
});

test('esperar_ate · executor espera delta curto e devolve resultado', async () => {
  const alvo = Date.now() + 80;
  const ctx = { bruto: { ate: alvo }, sinal: new AbortController().signal };
  const r = await EXECUTORES.esperar_ate({ ate: alvo }, ctx);
  assert.equal(r.ok, true);
  assert.equal(r.saida.resultado, 'ok');
  assert.ok(r.saida.esperou_ms >= 0 && r.saida.esperou_ms <= 300);
});

test('esperar_ate · passado imediato retorna esperou_ms=0', async () => {
  const alvo = Date.now() - 1000;
  const r = await EXECUTORES.esperar_ate({ ate: alvo }, { bruto: { ate: alvo }, sinal: new AbortController().signal });
  assert.equal(r.ok, true);
  assert.equal(r.saida.esperou_ms, 0);
});

test('esperar_ate · cancelamento aborta a espera', async () => {
  const ctl = new AbortController();
  const alvo = Date.now() + 10_000;
  const p = EXECUTORES.esperar_ate({ ate: alvo }, { bruto: { ate: alvo }, sinal: ctl.signal });
  setTimeout(() => ctl.abort(), 20);
  await assert.rejects(p, /cancelada/);
});