// D887 · fatia 3 · o Codex (assinatura) passa a ser executor do laço de tarefas: saída estruturada por `exec --output-schema <arquivo>`.
// EXECUTOR SIMULADO (programa falso em pasta temporária): nenhum Codex real é chamado, nada vai para a nuvem. Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/d887_3_codex_esquema_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarAssinaturas } from '../servidor/assinaturas/assinaturas.mjs';
import { FAMILIAS, EXECUTA_AGENTE } from '../servidor/assinaturas/tabela.mjs';
import { motorAssinatura } from '../servidor/assinaturas/motor.mjs';
import { fabricaFalso } from './_programa_falso.mjs';

const TMP = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'd887-3-')), BASE = fs.mkdtempSync(path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', 'd887-3-base-')); // a pasta de trabalho das assinaturas não pode ficar na home
after(() => { fs.rmSync(BASE, { recursive: true, force: true }); fs.rmSync(TMP, { recursive: true, force: true }); });
const FALSO = `const fs = require('fs'), eu = __filename, modo = JSON.parse(fs.readFileSync(eu + '.modo', 'utf8')), args = process.argv.slice(2);
if (['auth status', 'login status'].includes(args.join(' '))) { process.stdout.write(args[0] === 'auth' ? JSON.stringify({ loggedIn: true }) : 'Logged in using ChatGPT\\n'); process.exit(0); }
let entrada = ''; process.stdin.on('data', (d) => { entrada += d; });
process.stdin.on('end', () => {
  const i = args.indexOf('--output-schema'), arq = i >= 0 ? args[i + 1] : null, visto = { args, entrada, cwd: process.cwd(), arq };
  if (arq && fs.existsSync(arq)) { visto.esquema = fs.readFileSync(arq, 'utf8'); visto.modo_arq = fs.statSync(arq).mode & 0o777; }
  fs.writeFileSync(eu + '.visto.json', JSON.stringify(visto)); process.stdout.write(modo.saida ?? '');
});
`;
const gravaFalso = await fabricaFalso(FALSO); // POSIX: script com #!node; Windows: .exe de verdade (o app só roda .exe)
let n = 0;
function mundo(saida, id = 'codex') {
  const bin = gravaFalso(path.join(TMP, `falso-${++n}`)); fs.writeFileSync(`${bin}.modo`, JSON.stringify({ saida }));
  const lancadores = [{ id: 'claude', nome: 'F claude', bin }, { id, nome: `F ${id}`, bin }, { id: 'gemini', nome: 'F gemini', bin }];
  const a = criarAssinaturas({ lancadores, base: fs.mkdtempSync(path.join(BASE, 'b-')), registro: () => {}, graca: 200 });
  return { a, bin, visto: () => JSON.parse(fs.readFileSync(`${bin}.visto.json`, 'utf8')) };
}
const esquema = { type: 'object', additionalProperties: false, properties: { texto: { type: 'string' }, chamadas: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { nome: { type: 'string', enum: ['estado_teste'] }, args: { type: 'string' } }, required: ['nome', 'args'] } } }, required: ['texto', 'chamadas'] };
const coleta = async (it) => { let s = ''; for await (const p of it) s += p; return s; };

test('Codex + esquema: `--output-schema <arquivo>` na pasta do pedido (0600), esquema íntegro no arquivo, NUNCA inline nos argumentos nem no stdin', async () => {
  const passo = JSON.stringify({ texto: 'ok', chamadas: [] }), { a, visto } = mundo(passo);
  const s = await coleta(a.fluxo({ assinatura: 'codex', conversa: 'c1', sistema: 'INSTRUCAO-DE-PASSO', esquema, mensagens: [{ role: 'user', content: 'qual o estado?' }] }));
  assert.equal(s, passo); const v = visto(), i = v.args.indexOf('--output-schema');
  assert.ok(i > 0 && v.args[i + 1] === v.arq && path.basename(v.arq) === 'esquema.json' && path.dirname(v.arq) === v.cwd, JSON.stringify(v.args));
  assert.deepEqual(JSON.parse(v.esquema), esquema); if (process.platform !== 'win32') assert.equal(v.modo_arq, 0o600); /* Windows: sem bits de modo POSIX */ assert.ok(!fs.existsSync(v.arq) && !fs.existsSync(v.cwd), 'o esquema/pasta do pedido sobreviveu ao fim do pedido');
  assert.ok(!v.args.some((x) => x.includes('"properties"')), 'esquema inline nos argumentos'); assert.ok(!v.entrada.includes('"additionalProperties"'), 'esquema no stdin');
  assert.ok(v.entrada.includes('INSTRUCAO-DE-PASSO') && v.entrada.includes('qual o estado?') && v.entrada.indexOf('INSTRUCAO-DE-PASSO') < v.entrada.indexOf('qual o estado?'), 'a instrução de sistema não chegou ao Codex');
  assert.ok(v.args.includes('read-only') && !v.args.includes('workspace-write'), 'saída estruturada não pode abrir escrita');
});
test('Codex SEM esquema: argumentos e entrada IDÊNTICOS ao comportamento antigo (sem --output-schema, sem instrução de sistema na frente)', async () => {
  const { a, visto } = mundo('oi'); await coleta(a.fluxo({ assinatura: 'codex', conversa: 'c2', sistema: 'IGNORADA-COMO-ANTES', mensagens: [{ role: 'user', content: 'oi?' }] }));
  const v = visto(); assert.ok(!v.args.includes('--output-schema')); assert.ok(!v.entrada.includes('IGNORADA-COMO-ANTES')); assert.deepEqual(FAMILIAS.codex.args('', '', {}).slice(0, 2), ['exec', '--skip-git-repo-check']);
});
test('esquema continua recusado (422) para quem não suporta (gemini) e continua valendo para o Claude (--json-schema)', async () => {
  const { a, visto } = mundo('{}'); await assert.rejects(async () => coleta(a.fluxo({ assinatura: 'gemini', conversa: 'c3', esquema, mensagens: [{ role: 'user', content: 'x' }] })), (e) => e.status === 422 && /Claude Code e Codex/.test(e.message));
  await coleta(a.fluxo({ assinatura: 'claude', conversa: 'c4', esquema, mensagens: [{ role: 'user', content: 'x' }] }).catch?.(() => {}) ?? a.fluxo({ assinatura: 'claude', conversa: 'c4', esquema, mensagens: [{ role: 'user', content: 'x' }] })).catch(() => {});
  assert.ok(visto().args.includes('--json-schema'));
});
test('MOTOR do harness com Codex: o passo estruturado vira oferta + chamada (o mesmo caminho do Claude)', async () => {
  const passo = JSON.stringify({ texto: 'vou ler', chamadas: [{ nome: 'estado_teste', args: '{}' }] }), { a, visto } = mundo(passo);
  const ferramentas = [{ type: 'function', function: { name: 'estado_teste', description: 'estado', parameters: { type: 'object', properties: {} } } }];
  const ev = []; for await (const e of motorAssinatura({ assinaturas: a, assinatura: 'codex', sessao: 'c5' })({ mensagens: [{ role: 'user', content: 'qual o estado do teste?' }], ferramentas })) ev.push(e);
  assert.deepEqual(ev.map((e) => e.tipo), ['oferta', 'texto', 'chamada', 'fim']); assert.equal(ev[2].nome, 'estado_teste'); assert.equal(ev.at(-1).motivo, 'tool_calls');
  const v = visto(); assert.deepEqual(JSON.parse(v.esquema).properties.chamadas.items.properties.nome.enum, ['estado_teste']); assert.ok(v.entrada.includes('planejador de próximo passo'));
});
test('executor de tarefas: Claude e Codex entram, o resto não — e o servidor usa essa lista', () => {
  assert.deepEqual([...EXECUTA_AGENTE].sort(), ['claude', 'codex']); const fonte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.ok(fonte.includes('EXECUTA_AGENTE.has(LANCADOR[corpo.assinatura]?.familia)') && !/familia !== 'claude'\) recusaEscrita/.test(fonte));
});

// ---- R1 do Codex: ALTO (saída estruturada nunca abre escrita, nem com permissão de controle total) + médio (esquema parcial não sobrevive a falha) ----
test('R1 ALTO · com esquema o Codex é SEMPRE read-only e sem --add-dir, mesmo com modo controle_total e pastas (o lançador mantém a garantia)', () => {
  const com = FAMILIAS.codex.args('', '', { modo: 'controle_total', pastas: ['/projeto'], esquemaArquivo: '/p/esquema.json' });
  assert.ok(com.includes('--output-schema') && com.includes('read-only') && !com.includes('workspace-write') && !com.includes('--add-dir'), JSON.stringify(com));
  const sem = FAMILIAS.codex.args('', '', { modo: 'controle_total', pastas: ['/projeto'] }); assert.ok(sem.includes('workspace-write') && sem.includes('--add-dir'), 'sem esquema o controle total continua igual ao de antes');
});
test('R1 MÉDIO · falha ao gravar o esquema remove a pasta do pedido (nada sobra) e o erro sobe', async () => {
  const { a } = mundo('x'); const antes = fs.readdirSync(BASE).flatMap((d) => fs.readdirSync(path.join(BASE, d)));
  const circular = {}; circular.eu = circular; // JSON.stringify lança antes de gravar
  await assert.rejects(async () => coleta(a.fluxo({ assinatura: 'codex', conversa: 'c9', esquema: circular, mensagens: [{ role: 'user', content: 'x' }] })));
  assert.deepEqual(fs.readdirSync(BASE).flatMap((d) => fs.readdirSync(path.join(BASE, d))).filter((n) => !antes.includes(n)), [], 'sobrou pasta de pedido');
});
