// D887 · fatia 1 · RED/GREEN dos 2 ALTOS da 1ª rodada do Codex: (1) config da Koema ilegível NÃO vira "ausente" (não some com as conexões); (2) Desfazer não apaga uma conexão SUBSTITUTA de mesmo nome.
// Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/d887_1_r1_red_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { clica } from './_confirmacao.mjs';
import { criarMcp } from '../servidor/onda2/mcp.mjs';

const TMP = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'd887-1r1-'));
const pasta = () => fs.mkdtempSync(path.join(TMP, 'p-'));
const recusa = (fn, status) => { try { fn(); } catch (e) { assert.equal(e.status, status, e.message); return e; } assert.fail(`devia recusar com ${status}`); };
const PEDIDO = { nome: 'notas', tipo: 'local', comando: '/usr/bin/node', args: ['a.mjs'], variaveis: [] };
const adiciona = (m, corpo) => { const e = recusa(() => m.adicionar(corpo), 428); return m.adicionar({ ...corpo, confirmacao: clica(e.extra) }); };

test('ALTO 1 · config da Koema EXISTE mas não pode ser lida: adicionar recusa (409) e o arquivo não é tocado', { skip: process.getuid?.() === 0 }, () => {
  const d = pasta(), arq = path.join(d, 'mcp.json'), conteudo = JSON.stringify({ versao: 1, mcpServers: { velha: { type: 'stdio', command: '/bin/x', args: [] } } });
  // ilegível de verdade: POSIX por modo 000; Windows (modo não tira leitura) por ACL que nega leitura a Todos (S-1-1-0)
  const trava = (sim) => (process.platform === 'win32' ? execFileSync('icacls', [arq, sim ? '/deny' : '/remove:d', '*S-1-1-0' + (sim ? ':(R)' : '')], { stdio: 'ignore' }) : fs.chmodSync(arq, sim ? 0o000 : 0o600));
  fs.writeFileSync(arq, conteudo, { mode: 0o600 }); trava(true);
  try { const m = criarMcp({ arquivo: arq, copias: path.join(d, 'c'), destino: 'koema' }); recusa(() => m.adicionar({ ...PEDIDO }), 409); recusa(() => m.adicionar({ ...PEDIDO, confirmacao: 'x' }), 409); }
  finally { trava(false); }
  assert.equal(fs.readFileSync(arq, 'utf8'), conteudo); assert.deepEqual(fs.readdirSync(d).filter((f) => f.endsWith('.tmp')), []);
});
test('ALTO 1b · config da Koema que é uma PASTA (não-arquivo) também recusa em vez de virar "vazia"', () => {
  const d = pasta(), arq = path.join(d, 'mcp.json'); fs.mkdirSync(arq); const m = criarMcp({ arquivo: arq, copias: path.join(d, 'c'), destino: 'koema' }); recusa(() => m.adicionar({ ...PEDIDO }), 409);
});
test('ALTO 2 · Desfazer NÃO apaga uma conexão substituta de mesmo nome (arquivo mudou e a entrada já não é a adicionada)', () => {
  const d = pasta(), arq = path.join(d, 'mcp.json'), m = criarMcp({ arquivo: arq, copias: path.join(d, 'c'), destino: 'koema' }), r = adiciona(m, PEDIDO);
  const j = JSON.parse(fs.readFileSync(arq, 'utf8')); j.mcpServers.notas = { type: 'stdio', command: '/bin/outra', args: ['--x'] }; fs.writeFileSync(arq, JSON.stringify(j));
  recusa(() => m.desfazer({ copia: r.copia }), 409); recusa(() => m.desfazer({ copia: r.copia, confirmacao: 'x' }), 409);
  assert.equal(JSON.parse(fs.readFileSync(arq, 'utf8')).mcpServers.notas.command, '/bin/outra', 'a substituta foi apagada');
});
test('ALTO 2b · regressão: mexeram em OUTRA chave e a conexão adicionada segue igual → desfazer tira só ela', () => {
  const d = pasta(), arq = path.join(d, 'mcp.json'), m = criarMcp({ arquivo: arq, copias: path.join(d, 'c'), destino: 'koema' }), r = adiciona(m, PEDIDO);
  const j = JSON.parse(fs.readFileSync(arq, 'utf8')); j.outra = 1; j.mcpServers.vizinha = { type: 'stdio', command: '/bin/v', args: [] }; fs.writeFileSync(arq, JSON.stringify(j));
  const e = recusa(() => m.desfazer({ copia: r.copia }), 428); m.desfazer({ copia: r.copia, confirmacao: clica(e.extra) });
  const f = JSON.parse(fs.readFileSync(arq, 'utf8')); assert.ok(!Object.hasOwn(f.mcpServers, 'notas')); assert.ok(Object.hasOwn(f.mcpServers, 'vizinha')); assert.equal(f.outra, 1);
});

// ---- 2ª rodada: ALTO (cópia/meta de OUTRO destino não pode apagar conexão da Koema) + médio de compatibilidade do modo Claude ----
test('R2 ALTO · cópia antiga (meta SEM destino, feita quando o app gravava no Claude) NÃO desfaz nada na config da Koema, mesmo com conexão de mesmo nome', () => {
  const d = pasta(), arq = path.join(d, 'mcp.json'), copias = path.join(d, 'c'), m = criarMcp({ arquivo: arq, copias, destino: 'koema' });
  adiciona(m, PEDIDO); const antes = fs.readFileSync(arq, 'utf8');
  fs.mkdirSync(copias, { recursive: true }); const nome = 'claude.json.20260101T000000000Z.bak'; fs.writeFileSync(path.join(copias, nome), '{"mcpServers":{}}\n'); fs.writeFileSync(path.join(copias, `${nome}.meta`), JSON.stringify({ nome: 'notas', sha_depois: 'x'.repeat(64) }));
  const e = recusa(() => m.desfazer({ copia: nome }), 404); assert.ok(e); recusa(() => m.desfazer({ copia: nome, confirmacao: 'x' }), 404); assert.equal(fs.readFileSync(arq, 'utf8'), antes);
});
test('R2 MÉDIO · modo Claude (sem destino) continua IDÊNTICO: editou a entrada adicionada → Desfazer ainda tira a conexão pelo nome; e cópia da Koema não vale no modo Claude', () => {
  const d = pasta(), arq = path.join(d, 'claude.json'), copias = path.join(d, 'c'); fs.writeFileSync(arq, '{"mcpServers":{}}\n', { mode: 0o600 }); const m = criarMcp({ arquivo: arq, copias }), r = adiciona(m, PEDIDO);
  const j = JSON.parse(fs.readFileSync(arq, 'utf8')); j.mcpServers.notas.args = ['editado']; fs.writeFileSync(arq, JSON.stringify(j)); const e = recusa(() => m.desfazer({ copia: r.copia }), 428); m.desfazer({ copia: r.copia, confirmacao: clica(e.extra) });
  assert.ok(!Object.hasOwn(JSON.parse(fs.readFileSync(arq, 'utf8')).mcpServers, 'notas'));
  const dk = pasta(), mk = criarMcp({ arquivo: path.join(dk, 'mcp.json'), copias: path.join(dk, 'c'), destino: 'koema' }), rk = adiciona(mk, PEDIDO);
  const cl = pasta(); fs.writeFileSync(path.join(cl, 'claude.json'), '{"mcpServers":{}}\n', { mode: 0o600 }); const mc = criarMcp({ arquivo: path.join(cl, 'claude.json'), copias: path.join(dk, 'c') }); recusa(() => mc.desfazer({ copia: rk.copia }), 404);
});
