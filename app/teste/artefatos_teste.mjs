// Testes do backend de Artefatos interativos (servidor/artefatos/).
// Cobre: criação, revisão, versionamento, conflito otimista, prompt vazio,
// timeout do modelo, traversal de id, exportação ZIP e CSP/sandbox.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { criarArtefatos, RecusaArtefato } from '../servidor/artefatos/artefatos.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'artefatos-teste-'));

function modeloFake({ html = '<html><body>ok</body></html>', erro = null, atraso = 0 } = {}) {
  return async ({ prompt, htmlAnterior }) => {
    if (atraso > 0) await new Promise((r) => setTimeout(r, atraso));
    if (erro) throw erro;
    if (!prompt || !prompt.trim()) throw new Error('prompt vazio no modelo');
    // simula revisão: se há htmlAnterior, devolve variação
    if (htmlAnterior) return `<html><body>revisao-${Date.now()}-${Math.random()}</body></html>`;
    return html;
  };
}

test('criar artefato por prompt gera versão 1 e meta', async () => {
  const raiz = tmp();
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake() }, agora: () => 1700000000000 });
  const r = await a.criar({ prompt: 'calculadora simples', nome: 'calc' });
  assert.equal(r.versao, 1);
  assert.ok(r.id.startsWith('20231114-calc'));
  assert.equal(r.html, '<html><body>ok</body></html>');
  assert.equal(r.sandbox, 'allow-scripts');
  assert.ok(r.csp.includes("default-src 'none'"));
  // verifica arquivos em disco
  const pasta = path.join(raiz, r.id);
  assert.ok(fs.existsSync(path.join(pasta, 'meta.json')));
  assert.ok(fs.existsSync(path.join(pasta, 'versoes', '0001.html')));
});

test('listar devolve artefatos ordenados por atualização', async () => {
  const raiz = tmp();
  let t = 1700000000000;
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake() }, agora: () => t });
  await a.criar({ prompt: 'a', nome: 'aaa' });
  t += 1000;
  await a.criar({ prompt: 'b', nome: 'bbb' });
  const lista = a.listar();
  assert.equal(lista.length, 2);
  assert.equal(lista[0].nome, 'bbb'); // mais recente primeiro
});

test('ler versão específica retorna HTML com CSP e base correta', async () => {
  const raiz = tmp();
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake() }, agora: () => 1700000000000 });
  const c = await a.criar({ prompt: 'x', nome: 'x' });
  const l = a.ler(c.id, 1);
  // ler.html inclui CSP injetada
  assert.ok(l.html.includes('<meta http-equiv="Content-Security-Policy"'));
  assert.ok(l.html.includes("default-src 'none'"));
  // meta CSP deve vir ANTES de qualquer <script> no HTML retornado
  const posMeta = l.html.indexOf('<meta http-equiv="Content-Security-Policy"');
  const posScript = l.html.indexOf('<script');
  if (posScript !== -1) assert.ok(posMeta < posScript, 'meta CSP deve preceder script');
  // base é sha do HTML BRUTO (sem CSP), não do html retornado
  const htmlBruto = fs.readFileSync(path.join(raiz, c.id, 'versoes', '0001.html'), 'utf8');
  const shaEsperado = crypto.createHash('sha256').update(htmlBruto).digest('hex');
  assert.equal(l.base, shaEsperado);
  assert.equal(l.versao, 1);
});

test('revisar incrementa versão e mantém modelo', async () => {
  const raiz = tmp();
  let t = 1700000000000;
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake() }, agora: () => t });
  const c = await a.criar({ prompt: 'original', nome: 'rev', destino: 'local' });
  const base = a.ler(c.id, 1).base;
  t += 1000;
  const r = await a.revisar({ id: c.id, prompt: 'melhore', base });
  assert.equal(r.versao, 2);
  assert.ok(r.html.includes('revisao-'));
  assert.equal(r.modelo, 'local');
  // versão 1 intacta no disco (HTML bruto sem CSP)
  const v1Bruto = fs.readFileSync(path.join(raiz, c.id, 'versoes', '0001.html'), 'utf8');
  assert.equal(v1Bruto, '<html><body>ok</body></html>');
});

test('salvar com controle otimista aceita base correta', async () => {
  const raiz = tmp();
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake() }, agora: () => 1700000000000 });
  const c = await a.criar({ prompt: 'base', nome: 'otm' });
  // lê base atual via ler.base (sha do HTML bruto)
  const atual = a.ler(c.id, 1);
  assert.ok(atual.base, 'ler deve devolver base');
  const s = a.salvar({ id: c.id, html: '<html>novo</html>', base: atual.base });
  assert.equal(s.versao, 2);
  assert.equal(s.html, '<html>novo</html>');
});

test('salvar sem base devolve 400', async () => {
  const raiz = tmp();
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake() }, agora: () => 1700000000000 });
  const c = await a.criar({ prompt: 'sem base', nome: 'sb' });
  assert.throws(() => a.salvar({ id: c.id, html: '<html>x</html>' }), (e) => {
    assert.equal(e.status, 400);
    assert.ok(e.message.includes('base'));
    return true;
  });
});

test('salvar com base errada devolve 409 conflito', async () => {
  const raiz = tmp();
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake() }, agora: () => 1700000000000 });
  const c = await a.criar({ prompt: 'conflito', nome: 'cfl' });
  assert.throws(() => a.salvar({ id: c.id, html: '<html>x</html>', base: 'sha-invalido' }), (e) => {
    assert.equal(e.status, 409);
    assert.ok(e.message.includes('conflito'));
    return true;
  });
});

test('duas revisões paralelas: uma aceita e outra rejeitada 409', async () => {
  const raiz = tmp();
  let t = 1700000000000;
  // modelo lento para garantir sobreposição das revisões
  const lento = modeloFake({ atraso: 50 });
  const a = criarArtefatos({ raiz, modelos: { local: lento }, agora: () => t });
  const c = await a.criar({ prompt: 'paralelo', nome: 'par' });
  const base = a.ler(c.id, 1).base;
  // duas revisões concorrentes com a MESMA base
  const p1 = a.revisar({ id: c.id, prompt: 'rev1', base });
  const p2 = a.revisar({ id: c.id, prompt: 'rev2', base });
  const resultados = await Promise.allSettled([p1, p2]);
  const aceitos = resultados.filter((r) => r.status === 'fulfilled');
  const rejeitados = resultados.filter((r) => r.status === 'rejected');
  assert.equal(aceitos.length, 1, 'exatamente uma revisão deve ser aceita');
  assert.equal(rejeitados.length, 1, 'exatamente uma revisão deve ser rejeitada');
  assert.equal(rejeitados[0].reason.status, 409);
  assert.ok(rejeitados[0].reason.message.includes('conflito'));
});

test('prompt vazio recusa 400 na criação', async () => {
  const raiz = tmp();
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake() } });
  await assert.rejects(() => a.criar({ prompt: '', nome: 'vazio' }), (e) => {
    assert.equal(e.status, 400);
    return true;
  });
});

test('modelo que falha devolve 502 sem peça visível', async () => {
  const raiz = tmp();
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake({ erro: new Error('timeout') }) } });
  await assert.rejects(() => a.criar({ prompt: 'falha', nome: 'err' }), (e) => {
    assert.equal(e.status, 502);
    assert.ok(e.message.includes('timeout'));
    return true;
  });
  // nenhum artefato deve ter sido criado em disco
  const dirs = fs.readdirSync(raiz).filter((d) => fs.statSync(path.join(raiz, d)).isDirectory());
  assert.equal(dirs.length, 0, 'nenhuma pasta de artefato deve existir após erro do modelo');
});

test('resposta vazia do modelo devolve 502 sem peça visível', async () => {
  const raiz = tmp();
  const a = criarArtefatos({ raiz, modelos: { local: async () => '' } });
  await assert.rejects(() => a.criar({ prompt: 'vazia', nome: 'vz' }), (e) => {
    assert.equal(e.status, 502);
    assert.ok(e.message.includes('vazia'));
    return true;
  });
  const dirs = fs.readdirSync(raiz).filter((d) => fs.statSync(path.join(raiz, d)).isDirectory());
  assert.equal(dirs.length, 0, 'nenhuma pasta de artefato deve existir após resposta vazia');
});

test('traversal no id é recusado', async () => {
  const raiz = tmp();
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake() } });
  for (const mal of ['../etc/passwd', 'foo/bar', '..\\windows', 'a/b']) {
    assert.throws(() => a.ler(mal, 1), (e) => {
      assert.equal(e.status, 400);
      return true;
    });
  }
});

test('exportarZip devolve buffer ZIP com entradas reais index.html e meta.json', async () => {
  const raiz = tmp();
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake() }, agora: () => 1700000000000 });
  const c = await a.criar({ prompt: 'zip', nome: 'zp' });
  const z = a.exportarZip(c.id, 1);
  assert.ok(Buffer.isBuffer(z.zip));
  assert.ok(z.nome.endsWith('.zip'));
  assert.equal(z.mime, 'application/zip');
  // valida estrutura mínima do ZIP (magic bytes PK\x03\x04)
  assert.equal(z.zip[0], 0x50); // P
  assert.equal(z.zip[1], 0x4b); // K
  // verifica que contém index.html e meta.json como entradas reais no ZIP
  const texto = z.zip.toString('latin1');
  assert.ok(texto.includes('index.html'), 'ZIP deve conter entrada index.html');
  assert.ok(texto.includes('meta.json'), 'ZIP deve conter entrada meta.json');
  // o conteúdo do HTML dentro do ZIP deve incluir CSP
  assert.ok(texto.includes('Content-Security-Policy'), 'index.html no ZIP deve ter CSP');
  // meta NÃO deve conter credenciais (chave, token, secret)
  assert.ok(!texto.includes('sk-'));
  assert.ok(!texto.includes('token'));
});

test('CSP_PREVIEW bloqueia rede e same-origin', () => {
  const { CSP_PREVIEW } = criarArtefatos({ raiz: tmp(), modelos: {} })._interno;
  assert.ok(CSP_PREVIEW.includes("default-src 'none'"));
  assert.ok(!CSP_PREVIEW.includes('allow-same-origin'));
  assert.ok(CSP_PREVIEW.includes("script-src 'unsafe-inline'"));
  assert.ok(CSP_PREVIEW.includes("form-action 'none'"));
  assert.ok(CSP_PREVIEW.includes("frame-ancestors 'self'"));
  assert.ok(CSP_PREVIEW.includes('sandbox allow-scripts'));
});

test('HTML acima de 1MB é recusado', async () => {
  const raiz = tmp();
  const grande = 'x'.repeat(1024 * 1024 + 1);
  const a = criarArtefatos({ raiz, modelos: { local: async () => grande } });
  await assert.rejects(() => a.criar({ prompt: 'grande', nome: 'big' }), (e) => {
    assert.equal(e.status, 413);
    return true;
  });
});

test('versões lista todas as versões com sha e bytes', async () => {
  const raiz = tmp();
  let t = 1700000000000;
  const a = criarArtefatos({ raiz, modelos: { local: modeloFake() }, agora: () => t });
  const c = await a.criar({ prompt: 'v', nome: 'ver' });
  t += 1000;
  const base = a.ler(c.id, 1).base;
  await a.revisar({ id: c.id, prompt: 'v2', base });
  const vs = a.versoes(c.id);
  assert.equal(vs.length, 2);
  assert.equal(vs[0].versao, 1);
  assert.equal(vs[1].versao, 2);
  assert.ok(vs[0].sha256);
  assert.ok(vs[1].bytes > 0);
});

test('nenhum modelo configurado devolve 503', async () => {
  const raiz = tmp();
  const a = criarArtefatos({ raiz, modelos: {} });
  await assert.rejects(() => a.criar({ prompt: 'sem modelo', nome: 'sm' }), (e) => {
    assert.equal(e.status, 503);
    assert.ok(e.message.includes('nenhum modelo'));
    return true;
  });
});
