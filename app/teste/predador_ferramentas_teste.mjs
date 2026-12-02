// Predador · ferramentas embarcadas: política de aprovação, ambiente filtrado, estado sem runtime e o cliente MCP contra um servidor de mentira.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FERRAMENTAS, ambiente, clienteMcp, comando, criarFerramentas } from '../servidor/predador/ferramentas.mjs';

test('aprovação: estático vai direto; o que roda código do alvo pede OK; nome novo nasce pedindo', () => {
  assert.equal(FERRAMENTAS.rea.precisaAprovar('inspect_native_exports'), false);
  for (const t of ['instrument_with_frida', 'capture_web_screenshot', 'start_gdb_session', 'ferramenta_que_ainda_nao_existe']) assert.equal(FERRAMENTAS.rea.precisaAprovar(t), true, t);
  assert.equal(FERRAMENTAS.craft.precisaAprovar('core_targets_list'), false);
  for (const t of ['web_site_open', 'settings_set', 'build_command_run', 'core_action_approve']) assert.equal(FERRAMENTAS.craft.precisaAprovar(t), true, t);
  assert.equal(FERRAMENTAS['cli-anything'].precisaAprovar('criar_cli'), false);
  assert.equal(FERRAMENTAS['cli-anything'].precisaAprovar('rodar_cli'), true);
});

test('Craft sobe em clean-room e restrito, nunca com --allow-run nem --deep', () => {
  const { args } = comando('craft', '/r', '/d', [{ path: '/a', sha256: 'f'.repeat(64), kind: 'elf' }]);
  assert.ok(args.includes('--clean-room') && args.includes('--restricted'));
  assert.ok(!args.includes('--allow-run') && !args.includes('--deep'));
  assert.equal(JSON.parse(args[args.indexOf('--target') + 1]).path, '/a');
});

test('ambiente: sem segredo nem NODE_OPTIONS; gravações na pasta da ferramenta', () => {
  const e = ambiente('/casa/.koema/predador/rea', { PATH: '/usr/bin', OPENAI_API_KEY: 'x', GH_TOKEN: 'y', NODE_OPTIONS: '--inspect', ELECTRON_RUN_AS_NODE: '1', LANG: 'C' });
  assert.equal(e.OPENAI_API_KEY, undefined); assert.equal(e.GH_TOKEN, undefined); assert.equal(e.NODE_OPTIONS, undefined); assert.equal(e.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(e.LANG, 'C'); assert.equal(e.XDG_CACHE_HOME, path.join('/casa/.koema/predador/rea', 'cache')); assert.equal(e.TMPDIR, path.join('/casa/.koema/predador/rea', 'tmp'));
});

test('sem runtime no pacote: as três aparecem faltando, com o motivo', () => {
  const e = criarFerramentas({ raiz: null, home: os.tmpdir() }).estado();
  assert.equal(e.runtime, null);
  assert.deepEqual(e.ferramentas.map((f) => [f.id, f.pronta]), [['rea', false], ['craft', false], ['cli-anything', false]]);
  assert.match(e.ferramentas[0].falta[0], /reinstale/);
});

test('cliente MCP: initialize, tools/list e tools/call por linha; saída do processo derruba os pendentes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-falso-'));
  const servidor = path.join(dir, 'falso.mjs');
  fs.writeFileSync(servidor, `import readline from 'node:readline';
    for await (const l of readline.createInterface({ input: process.stdin })) { const m = JSON.parse(l); if (m.id == null) continue;
      const result = m.method === 'initialize' ? { serverInfo: { name: 'falso' } } : m.method === 'tools/list' ? { tools: [{ name: 'eco' }] }
        : m.params.name === 'sair' ? process.exit(3) : { content: [{ type: 'text', text: JSON.stringify(m.params.arguments) }] };
      process.stdout.write('aviso solto\\n' + JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n'); }`);
  const c = clienteMcp({ cmd: process.execPath, args: [servidor], env: process.env, cwd: dir, prazoMs: 5000 });
  assert.equal((await c.pede('initialize', {})).serverInfo.name, 'falso');
  assert.deepEqual((await c.pede('tools/list', {})).tools, [{ name: 'eco' }]);
  assert.equal((await c.pede('tools/call', { name: 'eco', arguments: { a: 1 } })).content[0].text, '{"a":1}');
  await assert.rejects(c.pede('tools/call', { name: 'sair' }), /saiu/);
  assert.equal(c.vivo(), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('harness: leitura por fora vai direto; o que roda código do alvo só pelo cartão; caminho de controle é recusado', async () => {
  const { paraHarness, SERVIDOR_HARNESS } = await import('../servidor/predador/ferramentas.mjs');
  const chamadas = [];
  const falso = { lista: async (id) => ({ ferramentas: id === 'cli-anything' ? [{ nome: 'criar_cli' }] : [] }), resumoDe: (id, t) => `${id} ${t}`, executar: async (id, tool, args, o) => { chamadas.push([id, tool, o?.aprovado ?? false]); return { tool, erro: false, texto: 'ok', cortado: false }; } };
  const h = paraHarness(falso), L = h.leituras();
  assert.equal((await L.predador_analisar.roda({ ferramenta: 'rea', tool: 'inspect_native_exports', argumentos: { path: '/tmp/x' } })).texto, 'ok');
  const frida = await L.predador_analisar.roda({ ferramenta: 'rea', tool: 'instrument_with_frida', argumentos: {} });
  assert.equal(frida.erro, true); assert.match(frida.texto, /mcp_chamar/); // não roda; o motivo volta ao modelo
  assert.throws(() => h.confere({ servidor: 'predador:rea', ferramenta: 'inspect_native_exports' }), /predador_analisar/);
  assert.match(h.confere({ servidor: 'predador:cli-anything', ferramenta: 'rodar_cli', argumentos: {} }).resumo, /rodar_cli/);
  await h.chamar({ servidor: 'predador:cli-anything', ferramenta: 'rodar_cli', argumentos: {} });
  // modelo que esquece `ferramenta` e manda os argumentos como texto JSON: o servidor acha a dona pelo nome
  await L.predador_analisar.roda({ tool: 'criar_cli', argumentos: '{"nome":"x","descricao":"y"}' });
  await L.predador_analisar.roda({ ferramenta: 'criar_cli', tool: 'cli-anything', argumentos: {} }); // campos trocados
  assert.deepEqual(chamadas, [['rea', 'inspect_native_exports', false], ['cli-anything', 'rodar_cli', true], ['cli-anything', 'criar_cli', false], ['cli-anything', 'criar_cli', false]]);
  assert.ok(SERVIDOR_HARNESS.test('predador:craft') && !SERVIDOR_HARNESS.test('predador:outra'));
  // cerca de caminho no executor real (antes de ligar qualquer processo)
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'casa-')), f = criarFerramentas({ raiz: null, home: casa });
  await assert.rejects(f.executar('rea', 'inspect_native_exports', { path: path.join(casa, '.ssh', 'id_ed25519') }), /controle/);
  fs.rmSync(casa, { recursive: true, force: true });
});
