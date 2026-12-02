// Onda 18 · Teste do módulo de pareamento: criar código, confirmar, validar token, revogar.
// Roda isolado: pasta temporária em .tmp_testes (não /tmp, que já ficou sem inodes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(AQUI, '..');
const TMP = path.join(RAIZ, '.tmp_testes', 'pareamento_' + process.pid);
fs.mkdirSync(TMP, { recursive: true });

const { criarPareamento } = await import(pathToFileURL(path.join(RAIZ, 'servidor', 'pareamento.mjs')).href);

const arquivo = path.join(TMP, 'pareamento.json');
let agora = Date.now();
const p = criarPareamento({ arquivo, agora: () => agora });

test('criar código devolve codigo, segredo e expira', () => {
 const r = p.criar();
 assert.ok(/^\d{6}$/.test(r.codigo), 'código de 6 dígitos');
 assert.ok(/^[0-9a-f]{64}$/.test(r.segredo), 'segredo de 32 bytes hex');
 assert.ok(r.expira > agora, 'expira no futuro');
});

test('confirmar com código+segredo válidos devolve token', () => {
 const c = p.criar();
 const r = p.confirmar({ codigo: c.codigo, segredo: c.segredo });
 assert.equal(r.erro, undefined);
 assert.ok(r.ok);
 assert.ok(/^[0-9a-f]{64}$/.test(r.token), 'token de 32 bytes hex');
 assert.ok(r.nome.startsWith('Celular'));
});

test('confirmar com código errado devolve erro', () => {
 const c = p.criar();
 const r = p.confirmar({ codigo: '000000', segredo: c.segredo });
 assert.ok(r.erro, 'deve ter erro');
});

test('confirmar com segredo errado devolve erro', () => {
 const c = p.criar();
 const r = p.confirmar({ codigo: c.codigo, segredo: 'a'.repeat(64) });
 assert.ok(r.erro, 'deve ter erro');
});

test('validar token válido devolve ok e nome', () => {
 const c = p.criar();
 const conf = p.confirmar({ codigo: c.codigo, segredo: c.segredo });
 const v = p.validar(conf.token);
 assert.ok(v?.ok);
 assert.equal(v.nome, conf.nome);
});

test('validar token inválido devolve null', () => {
 assert.equal(p.validar('invalido'), null);
 assert.equal(p.validar(''), null);
 assert.equal(p.validar(null), null);
});

test('revogar remove aparelho', () => {
 const c = p.criar();
 const conf = p.confirmar({ codigo: c.codigo, segredo: c.segredo });
 const listaAntes = p.listar();
 assert.ok(listaAntes.some((a) => a.id === conf.id));
 p.revogar(conf.id);
 const listaDepois = p.listar();
 assert.ok(!listaDepois.some((a) => a.id === conf.id));
 assert.equal(p.validar(conf.token), null, 'token revogado não valida');
});

test('código expirado não confirma', () => {
 const c = p.criar();
 agora += 11 * 60 * 1000;
 const r = p.confirmar({ codigo: c.codigo, segredo: c.segredo });
 assert.ok(r.erro, 'código expirado deve falhar');
 agora -= 11 * 60 * 1000; // restaura para não afetar outros testes
});

test('listar devolve aparelhos pareados', () => {
 const c1 = p.criar();
 p.confirmar({ codigo: c1.codigo, segredo: c1.segredo });
 const c2 = p.criar();
 p.confirmar({ codigo: c2.codigo, segredo: c2.segredo });
 const lista = p.listar();
 assert.ok(lista.length >= 2);
});

// Limpeza
fs.rmSync(TMP, { recursive: true, force: true });