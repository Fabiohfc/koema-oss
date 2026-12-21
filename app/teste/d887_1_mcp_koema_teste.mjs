// D887 · fatia 1 · o "Ligar" do MCP grava na configuração da KOEMA (<KOEMA_HOME>/mcp.json) e o cliente MCP PRÓPRIO do app usa essa configuração, sem o arquivo nem o CLI do Claude.
// Dados fictícios. Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/d887_1_mcp_koema_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clica } from './_confirmacao.mjs';
import { criarMcp } from '../servidor/onda2/mcp.mjs';
import { lerConfigKoema } from '../servidor/mcp/config_koema.mjs';
import { criarClienteMcp } from '../servidor/mcp/cliente.mjs';

const SIM = fileURLToPath(new URL('./mcp_simulado.mjs', import.meta.url)), TMP = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'd887-1-')), vivos = [];
after(() => { for (const c of vivos) c.encerrar(); });
const pasta = () => fs.mkdtempSync(path.join(TMP, 'p-'));
const recusa = (fn, status) => { try { fn(); } catch (e) { assert.equal(e.status, status, e.message); return e; } assert.fail(`devia recusar com ${status}`); };
const PEDIDO = { nome: 'notas', tipo: 'local', comando: '/usr/bin/node', args: ['servidor.mjs', '--porta=1'], variaveis: ['NOTAS_DIR'] };
const adiciona = (m, corpo) => { const e = recusa(() => m.adicionar(corpo), 428); return { previa: e.extra.resumo, r: m.adicionar({ ...corpo, confirmacao: clica(e.extra) }) }; };

test('Koema: adicionar CRIA a configuração da Koema do zero (0600), com o texto exato que fala da Koema e nunca do Claude Code', () => {
  const d = pasta(), arq = path.join(d, 'koema_home', 'mcp.json'), m = criarMcp({ arquivo: arq, copias: path.join(d, 'copias'), destino: 'koema' });
  const { previa, r } = adiciona(m, PEDIDO);
  assert.match(previa, /configuração da Koema/); assert.ok(!/Claude/.test(previa), `o texto ainda fala do Claude: ${previa}`); assert.ok(previa.includes(arq));
  assert.deepEqual(JSON.parse(fs.readFileSync(arq, 'utf8')), { versao: 1, mcpServers: { notas: { type: 'stdio', command: '/usr/bin/node', args: ['servidor.mjs', '--porta=1'], env: { NOTAS_DIR: '${NOTAS_DIR}' } } } });
  if (process.platform !== 'win32') assert.equal(fs.statSync(arq).mode & 0o777, 0o600); // Windows: sem bits de modo (ACL da pasta do usuário)
  assert.ok(!/Claude/.test(r.feito), r.feito);
  recusa(() => m.adicionar({ ...PEDIDO, nome: 'outra', confirmacao: 'x' }), 428); recusa(() => m.adicionar({ ...PEDIDO, nome: 'notas' }), 409); assert.match(previa, /nada liga sozinho/);
});
test('Koema: o arquivo e o CLI do Claude NÃO são tocados (HOME com um .claude.json sentinela fica idêntico; nenhum é criado em HOME limpo)', () => {
  const home = pasta(), sentinela = path.join(home, '.claude.json'), antes = '{"mcpServers":{"x":{"command":"y"}}}\n'; fs.writeFileSync(sentinela, antes); const limpo = pasta(), HOME0 = process.env.HOME; process.env.HOME = home;
  try {
    const d = pasta(), m = criarMcp({ arquivo: path.join(d, 'mcp.json'), copias: path.join(d, 'c'), destino: 'koema' }); adiciona(m, PEDIDO);
    assert.equal(fs.readFileSync(sentinela, 'utf8'), antes); process.env.HOME = limpo; const m2 = criarMcp({ arquivo: path.join(d, 'mcp2.json'), copias: path.join(d, 'c2'), destino: 'koema' }); adiciona(m2, { ...PEDIDO, nome: 'outra' });
    assert.ok(!fs.existsSync(path.join(limpo, '.claude.json')), 'criou um .claude.json');
  } finally { process.env.HOME = HOME0; }
});
test('Koema: guardar DESLIGADA → ligar grava na config da Koema e tira da lista das desligadas; duplicata na config recusa (409) falando da Koema; segredo continua recusado', () => {
  const d = pasta(), arq = path.join(d, 'mcp.json'), m = criarMcp({ arquivo: arq, copias: path.join(d, 'c'), destino: 'koema' });
  const g = recusa(() => m.guardar(PEDIDO), 428); m.guardar({ ...PEDIDO, confirmacao: clica(g.extra) }); assert.deepEqual(m.desligadas().map((x) => x.nome), ['notas']); assert.ok(!fs.existsSync(arq), 'guardar não escreve na config');
  const l = recusa(() => m.ligar({ nome: 'notas' }), 428); const r = m.ligar({ nome: 'notas', confirmacao: clica(l.extra) }); assert.deepEqual(m.desligadas(), []); assert.ok(Object.hasOwn(JSON.parse(fs.readFileSync(arq, 'utf8')).mcpServers, 'notas')); assert.ok(!/Claude/.test(r.feito));
  const dup = recusa(() => m.guardar({ ...PEDIDO, nome: 'notas' }), 409); assert.match(dup.message, /Koema/); assert.ok(!/Claude/.test(dup.message), dup.message);
  recusa(() => m.adicionar({ ...PEDIDO, nome: 'seg', args: ['--token=sk-' + 'x'.repeat(30)] }), 400);
});
test('Koema: desfazer devolve a config a um estado VÁLIDO (vazia se foi criada pela adição) ou tira só a conexão se mexeram depois', () => {
  const d = pasta(), arq = path.join(d, 'mcp.json'), m = criarMcp({ arquivo: arq, copias: path.join(d, 'c'), destino: 'koema' }), { r } = adiciona(m, PEDIDO);
  const e = recusa(() => m.desfazer({ copia: r.copia }), 428); m.desfazer({ copia: r.copia, confirmacao: clica(e.extra) }); assert.deepEqual(JSON.parse(fs.readFileSync(arq, 'utf8')), { versao: 1, mcpServers: {} });
  const { r: r2 } = adiciona(m, PEDIDO); const j = JSON.parse(fs.readFileSync(arq, 'utf8')); j.outra = 1; fs.writeFileSync(arq, JSON.stringify(j)); const e2 = recusa(() => m.desfazer({ copia: r2.copia }), 428); m.desfazer({ copia: r2.copia, confirmacao: clica(e2.extra) });
  assert.deepEqual(JSON.parse(fs.readFileSync(arq, 'utf8')), { versao: 1, mcpServers: {}, outra: 1 });
});
test('compatibilidade: SEM `destino` o comportamento antigo continua (arquivo do Claude inexistente = 409 "não crio um do zero", texto fala do Claude Code)', () => {
  const d = pasta(), m = criarMcp({ arquivo: path.join(d, 'nao_existe.json'), copias: path.join(d, 'c') }); const e = recusa(() => m.adicionar(PEDIDO), 409); assert.match(e.message, /Claude Code/);
  const arq = path.join(d, 'claude.json'); fs.writeFileSync(arq, '{"mcpServers":{}}', { mode: 0o600 }); const m2 = criarMcp({ arquivo: arq, copias: path.join(d, 'c') }); const p = recusa(() => m2.adicionar(PEDIDO), 428); assert.match(p.extra.resumo, /configuração do Claude Code/);
});
test('lerConfigKoema: converte stdio→local e http→remoto como "pedido" do cliente; devolve só NOMES de variável; descarta nome inválido, tipo desconhecido e arquivo ilegível', () => {
  const d = pasta(), arq = path.join(d, 'mcp.json'); fs.writeFileSync(arq, JSON.stringify({ versao: 1, mcpServers: { sim: { type: 'stdio', command: '/bin/x', args: ['a'], env: { K: '${K}' } }, web: { type: 'http', url: 'https://exemplo.invalid/mcp' }, 'ruim nome': { type: 'stdio', command: 'z' }, esquisito: { type: 'ftp', url: 'x' } } }));
  assert.deepEqual(lerConfigKoema(arq), { sim: { pedido: { tipo: 'local', comando: '/bin/x', args: ['a'], variaveis: ['K'] } }, web: { pedido: { tipo: 'remoto', url: 'https://exemplo.invalid/mcp' } } });
  assert.deepEqual(lerConfigKoema(path.join(d, 'nao-existe.json')), {}); fs.writeFileSync(arq, '{lixo'); assert.deepEqual(lerConfigKoema(arq), {});
});
test('CLIENTE PRÓPRIO: uma conexão que entrou pela config da Koema é ligada pelo cliente do app (sem Claude), lista as ferramentas e chama uma', async () => {
  const d = pasta(), arq = path.join(d, 'mcp.json'), m = criarMcp({ arquivo: arq, copias: path.join(d, 'c'), destino: 'koema' }); adiciona(m, { nome: 'sim', tipo: 'local', comando: process.execPath, args: [SIM], variaveis: [] });
  const C = criarClienteMcp({ guardadas: () => lerConfigKoema(arq), arquivo: path.join(d, 'mcp_so_leitura.json'), limites: { inicioMs: 4000, chamadaMs: 3000 }, ambiente: { PATH: process.env.PATH, HOME: d } }); vivos.push(C);
  assert.deepEqual(C.estado().disponiveis.map((x) => x.nome), ['sim']); const e = await C.ligar({ nome: 'sim' }).then(() => assert.fail('devia pedir confirmação'), (x) => x); assert.equal(e.status, 428);
  const r = await C.ligar({ nome: 'sim', confirmacao: clica(e.extra) }); assert.equal(r.conexao.estado, 'conectado'); assert.ok(r.conexao.ferramentas.some((f) => f.nome === 'eco'));
});
