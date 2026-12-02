// TIME-PORTATIL F1 · primeiro uso: raiz criada sob demanda via POST /h/criar-raiz com confirmação.
// Rodar: HOME=$(mktemp -d) node --test teste/portatil_primeiro_uso_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { registrar, P } from '../servidor/harness/rotas.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { clica, clicaHttp } from './_confirmacao.mjs';

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'f1-primeiro-uso-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));

function perfilPortatil() {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-'));
  const raiz = path.join(casa, 'Koema-area'); // NÃO existe ainda
  const dir = path.join(casa, 'estado');
  fs.mkdirSync(dir, { recursive: true });
  const motor = async function* () { yield { tipo: 'texto', delta: 'ok' }; };
  const h = criarHarness({
    dir, raiz, home: casa, portatil: true,
    prepararRaiz: () => fs.mkdirSync(raiz, { recursive: true }),
    motor, agora: Date.now, sincronizadas: { pastas: [], falhas: [] },
    leitura: {}, efeitos: {}
  });
  return { casa, raiz, dir, h };
}

test('F1 · estado sinaliza preguicosa quando raiz não existe e prepararRaiz foi entregue', () => {
  const p = perfilPortatil();
  const e = p.h.estado();
  assert.equal(e.preguicosa, true, 'preguicosa deve ser true no primeiro uso');
  assert.equal(e.escrita, true, 'escrita já vale (com aprovação) mesmo sem a pasta');
  assert.ok(!fs.existsSync(p.raiz), 'a raiz ainda não existe');
});

test('F1 · criarRaiz direto (sem HTTP) cria a pasta e reconfere', () => {
  const p = perfilPortatil();
  assert.equal(fs.existsSync(p.raiz), false);
  // Primeiro chamada sem token → 428
  let pedido;
  try { p.h.criarRaiz(undefined); } catch (e) { if (e.status === 428 && e.extra?.pedido) pedido = e.extra.pedido; else throw e; }
  assert.ok(pedido, 'devia pedir confirmação');
  const token = clica({ pedido });
  const r = p.h.criarRaiz(token);
  assert.equal(r.criado, true);
  assert.equal(fs.existsSync(p.raiz), true);
  // Segunda chamada: já existe
  const r2 = p.h.criarRaiz('qualquer');
  assert.equal(r2.ja_existe, true);
});

test('F1 · rota POST /h/criar-raiz funciona via HTTP com confirmação', async () => {
  const p = perfilPortatil();
  const token = 'k'.repeat(64);
  let roteador;
  const servidor = http.createServer(async (req, res) => {
    if (!(await roteador.atende(req, res))) { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const porta = servidor.address().port;
  const host = `127.0.0.1:${porta}`;
  roteador = criarRoteador({ token, hosts: new Set([host]) });
  registrar(roteador, p.h);
  const base = `http://${host}`;
  const posta = async (rota, corpo) => {
    const r = await fetch(`${base}${rota}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base, 'x-koema-token': token },
      body: JSON.stringify(corpo)
    });
    return { status: r.status, dado: await r.json().catch(() => ({})) };
  };
  try {
    // Sem confirmação → 428
    const r1 = await posta(`${P}/criar-raiz`, {});
    assert.equal(r1.status, 428);
    assert.ok(r1.dado.pedido);
    // Token via clica() in-process (mesmo mecanismo da tela; rotas de confirmar não estão no roteador do teste)
    const tk = clica(r1.dado);
    const r2 = await posta(`${P}/criar-raiz`, { confirmacao: tk });
    assert.equal(r2.status, 200);
    assert.equal(r2.dado.criado, true);
    assert.equal(fs.existsSync(p.raiz), true);
    // Estado agora não é mais preguicosa
    const est = await fetch(`${base}${P}/estado`, { headers: { origin: base, 'x-koema-token': token } }).then((r) => r.json());
    assert.equal(est.preguicosa, false);
  } finally {
    servidor.close();
  }
});

test('F1 · criarRaiz recusa se prepararRaiz não foi entregue', () => {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-sem-prep-'));
  const raiz = path.join(casa, 'Koema-area');
  const dir = path.join(casa, 'estado');
  fs.mkdirSync(dir, { recursive: true });
  const motor = async function* () { yield { tipo: 'texto', delta: 'ok' }; };
  const h = criarHarness({ dir, raiz, home: casa, portatil: true, motor, agora: Date.now, sincronizadas: { pastas: [], falhas: [] }, leitura: {}, efeitos: {} });
  // Sem prepararRaiz, estado não marca preguicosa (não há como criar)
  assert.equal(h.estado().preguicosa, false);
  // E criarRaiz recusa 503
  assert.throws(() => h.criarRaiz('x'), (e) => e.status === 503);
});