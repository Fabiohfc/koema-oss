// Onda 18c (P0-1) · Personalizar › Descobrir: catálogos (índice local, registro MCP com cache, marketplaces do Claude Code) e Instalar
// (texto exato no resumo, cópia de antes, desfazer). Registro MCP = servidor FALSO em 127.0.0.1; tudo em pasta temporária.
// Rodar: node --test teste/catalogo_personalizar_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { clica } from './_confirmacao.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { criarProcedencia } from '../servidor/personalizar/procedencia.mjs';
import { criarCargaMcp } from '../servidor/personalizar/mcp_massa.mjs';
import { criarCargaHabilidades } from '../servidor/personalizar/habilidades_massa.mjs';
import { criarPersonalizar } from '../servidor/personalizar/personalizar.mjs';
import { criarCatalogo, confirmaComAnexo, doRegistro, registrar } from '../servidor/personalizar/catalogo.mjs';
import { linhasDe } from '../servidor/onda1/skills.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'catalogo-teste-')));
after(() => console.log(`# pasta temporária deste teste (não apagada): ${TMP}`));
const require_mkfifo = (c) => { const r = spawnSync('mkfifo', [c]); assert.equal(r.status, 0, 'mkfifo'); };
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } assert.fail('devia ter recusado'); };
const confirma = async (fn, corpo) => { const e = await pega(() => fn(corpo)); assert.equal(e.status, 428, e.message); assert.equal((await pega(() => fn({ ...corpo, confirmacao: e.extra.resumo }))).status, 428, 'o eco do resumo não confirma (Onda 18e)'); return { resumo: e.extra.resumo, r: await fn({ ...corpo, confirmacao: clica(e.extra) }) }; };

// registro falso: 2 páginas; registra cada consulta para provar que nada de quem usa sai
const consultas = [];
const PAG = { '': { servers: [{ server: { name: 'io.github.exemplo/clima', title: 'Clima', description: 'Previsão do tempo', version: '1.2.0', packages: [{ registryType: 'npm', identifier: '@exemplo/clima', version: '1.2.0', transport: { type: 'stdio' }, environmentVariables: [{ name: 'CLIMA_CHAVE', isSecret: true }] }] } }], metadata: { nextCursor: 'c1' } },
  c1: { servers: [{ server: { name: 'com.exemplo/remoto', description: 'Na nuvem', version: '2.0.0', remotes: [{ type: 'streamable-http', url: 'https://mcp.exemplo.test/mcp' }] } }, { server: { name: 'com.exemplo/sem-jeito', description: 'Nada instalável', version: '1' } }], metadata: {} } };
let fora = false;
const srv = http.createServer((req, res) => { consultas.push(req.url); if (fora) { res.writeHead(503); return res.end(); } const c = new URL(req.url, 'http://x').searchParams.get('cursor') ?? ''; res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(PAG[c])); });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); after(() => srv.close());
const REG = `http://127.0.0.1:${srv.address().port}`;

function mundo() {
  const d = fs.mkdtempSync(path.join(TMP, 'm')), dados = path.join(d, 'dados'), claudeDir = path.join(d, 'casa', '.claude'), arsenal = path.join(d, 'arsenal');
  fs.mkdirSync(path.join(arsenal, 'resumir'), { recursive: true }); fs.mkdirSync(dados, { recursive: true });
  fs.writeFileSync(path.join(arsenal, 'resumir', 'SKILL.md'), '---\nname: resumir\ndescription: Resume textos longos\n---\n\n# Resumir\nFaça um resumo.\n');
  fs.writeFileSync(path.join(arsenal, 'resumir', 'exemplo.txt'), 'exemplo');
  const indice = path.join(d, 'indice.tsv'); fs.writeFileSync(indice, `#TYPE\tNAME\tSCOPE\tCATEGORY\tDESC\tPATH\nskill\tresumir\tarsenal-koema\ttexto\tResume textos longos\t${arsenal}/resumir/SKILL.md\nskill\tminha\tuser\t\tJá é minha\t/x/SKILL.md\n`);
  // marketplace do Claude Code configurado localmente
  const mk = path.join(d, 'mk'); fs.mkdirSync(path.join(mk, '.claude-plugin'), { recursive: true }); fs.mkdirSync(path.join(claudeDir, 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(mk, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'loja', plugins: [{ name: 'revisor', description: 'Revisa código', author: { name: 'Fulano' }, category: 'dev', source: './plugins/revisor' }, { name: 'remoto', description: 'Só na internet', source: { source: 'github', repo: 'x/y' } }] }));
  fs.mkdirSync(path.join(mk, 'plugins', 'revisor', '.claude-plugin'), { recursive: true }); fs.writeFileSync(path.join(mk, 'plugins', 'revisor', '.claude-plugin', 'plugin.json'), '{"name":"revisor"}'); fs.writeFileSync(path.join(mk, 'plugins', 'revisor', 'LEIA.md'), '# revisor\n'); fs.writeFileSync(path.join(mk, 'plugins', 'revisor', 'hook.sh'), '#!/bin/sh\necho x\n', { mode: 0o755 });
  fs.writeFileSync(path.join(claudeDir, 'plugins', 'known_marketplaces.json'), JSON.stringify({ loja: { installLocation: mk } }));
  const settingsAntes = '{\n  "model": "x",\n  "enabledPlugins": { "outro@loja": true }\n}\n'; fs.writeFileSync(path.join(claudeDir, 'settings.json'), settingsAntes);
  const procedencia = criarProcedencia({ arquivo: path.join(dados, 'procedencia.json') }), cargas = path.join(dados, 'cargas');
  const hab = (extra = {}) => criarCargaHabilidades({ pasta: path.join(dados, 'habilidades'), estado: path.join(dados, 'habilidades.json'), cargas, pedidos: path.join(dados, 'pedidos.jsonl'), procedencia, ...extra });
  const mcpCarga = (extra = {}) => criarCargaMcp({ arquivo: path.join(d, 'claude.json'), desligadas: path.join(dados, 'mcp_desligadas.json'), cargas, procedencia, ...extra });
  const principal = hab({ conhecidas: (n) => linhasDe(indice)?.find((r) => r.nome === n)?.caminho ?? null }), mcpPrincipal = mcpCarga();
  const personalizar = criarPersonalizar({ indice, procedencia, habilidades: principal, cargaMcp: mcpPrincipal });
  const cat = (extra = {}) => criarCatalogo({ personalizar, linhas: () => linhasDe(indice), dados, claudeDir, pluginsDir: path.join(d, 'casa', '.koema', 'plugins'), registro: REG, habilidades: hab({ exigeConfirmacao: confirmaComAnexo() }), cargaMcp: mcpCarga({ exigeConfirmacao: confirmaComAnexo() }), ...extra });
  return { d, dados, claudeDir, settingsAntes, principal, mcpPrincipal, cat };
}

test('habilidades: catálogo = índice local, só o que ainda não é seu; busca roda no servidor', () => {
  const m = mundo(), c = m.cat().skills({ q: '' });
  assert.deepEqual(c.itens.map((i) => i.nome), ['resumir']); assert.equal(c.total, 1); assert.equal(c.offline, true);
  assert.equal(m.cat().skills({ q: 'nada-disso' }).itens.length, 0);
});

test('habilidades: instalar mostra o SKILL.md exato, grava DESLIGADA, e o desfazer da carga devolve', async () => {
  const m = mundo(), cat = m.cat();
  const { resumo, r } = await confirma((c) => cat.skillInstalar(c), { id: 'arsenal-koema|resumir' });
  assert.match(resumo, /Texto exato do SKILL\.md/); assert.match(resumo, /# Resumir\nFaça um resumo\./); assert.match(resumo, /exemplo\.txt/);
  assert.deepEqual(r.nomes, ['resumir']); assert.equal(r.desligadas, true);
  assert.equal(m.principal.carregadas().find((h) => h.nome === 'resumir').ligada, false);
  await confirma((c) => m.principal.desfazer(c), { carga: r.carga });
  assert.equal(fs.existsSync(path.join(m.dados, 'habilidades', 'resumir')), false);
  assert.equal((await pega(() => cat.skillInstalar({ id: 'arsenal-koema|nao-existe' }))).status, 404);
});

test('a tela não consegue injetar o texto do anexo: o registrar descarta __anexo', async () => {
  const m = mundo(), rotas = new Map(); registrar({ leitura: () => {}, escrita: (p, fn) => rotas.set(p, fn) }, m.cat());
  const e = await pega(() => rotas.get('/api/k/pz/habilidades/instalar')({ id: 'arsenal-koema|resumir', __anexo: 'MENTIRA' }));
  assert.equal(e.status, 428); assert.doesNotMatch(e.extra.resumo, /MENTIRA/); assert.match(e.extra.resumo, /Texto exato do SKILL\.md/);
});

test('MCP: lê o registro (GET, só limit/version/cursor), guarda cache, converte pacote e remoto', async () => {
  const m = mundo(); consultas.length = 0;
  // M2 (onda28): abrir a tela não busca mais sozinho; o clique explícito em "atualizar" é o que dispara a busca.
  const c = await m.cat().mcp({ atualizar: true });
  assert.equal(c.offline, false); assert.equal(c.total, 3);
  for (const q of consultas) assert.deepEqual([...new URL(q, 'http://x').searchParams.keys()].sort().filter((k) => k !== 'cursor'), ['limit', 'version'], q);
  assert.ok(fs.existsSync(path.join(m.dados, 'catalogo', 'mcp_registro.json')));
  const [clima, remoto, sem] = ['io.github.exemplo/clima', 'com.exemplo/remoto', 'com.exemplo/sem-jeito'].map((id) => c.itens.find((i) => i.id === id));
  assert.equal(clima.instalavel, true); assert.equal(remoto.instalavel, true); assert.equal(sem.instalavel, false); assert.ok(sem.motivo);
  assert.ok(!('bloco' in clima), 'o bloco não vai para a tela');
});

test('MCP: sem rede, o catálogo vem do cache e diz de quando é (funciona offline de verdade)', async () => {
  const m = mundo(); await m.cat().mcp({ atualizar: true }); // M2: popula o cache com um clique explícito
  fora = true; try {
    const c = await m.cat().mcp({ atualizar: true });
    assert.equal(c.offline, true); assert.equal(c.total, 3); assert.match(c.aviso, /cache de \d{2}\/\d{2}\/\d{4}/);
    const semRede = await m.cat({ rede: false }).mcp({}); assert.equal(semRede.total, 3); assert.equal(semRede.offline, true);
  } finally { fora = false; }
  const vazio = await mundo().cat({ rede: false }).mcp({}); assert.equal(vazio.total, 0); assert.match(vazio.aviso, /sem cache/);
});

test('MCP: instalar mostra o bloco exato, grava DESLIGADA com variável por referência, e desfaz', async () => {
  const m = mundo(), cat = m.cat(); await cat.mcp({ atualizar: true }); // M2: popula o cache com um clique explícito
  const { resumo, r } = await confirma((c) => cat.mcpInstalar(c), { id: 'io.github.exemplo/clima' });
  assert.match(resumo, /"command": "npx"/); assert.match(resumo, /@exemplo\/clima@1\.2\.0/); assert.match(resumo, /"CLIMA_CHAVE": "\$\{CLIMA_CHAVE\}"/);
  const desl = JSON.parse(fs.readFileSync(path.join(m.dados, 'mcp_desligadas.json'), 'utf8'));
  assert.deepEqual(desl.clima.pedido.variaveis, ['CLIMA_CHAVE']); assert.equal(r.desligadas, true);
  assert.ok(m.mcpPrincipal.cargas().some((x) => x.carga === r.carga));
  await confirma((c) => m.mcpPrincipal.desfazer(c), { carga: r.carga });
  assert.equal(fs.existsSync(path.join(m.dados, 'mcp_desligadas.json')), false);
  assert.equal((await pega(() => cat.mcpInstalar({ id: 'com.exemplo/sem-jeito' }))).status, 409);
});

test('plugins (D904): lista nada cria em disco; Claude Code só leitura; importar = cópia confirmada; ligar = marca própria; desfazer byte a byte', async () => {
  const m = mundo(), cat = m.cat(), casa = path.join(m.d, 'casa'), lista = cat.plugins();
  assert.deepEqual(lista.itens.map((i) => [i.id, i.fonte, i.importavel]), [['revisor@loja', 'marketplace', true], ['remoto@loja', 'marketplace', false]]); assert.match(lista.itens[1].motivo, /não baixa nada/);
  assert.equal(fs.existsSync(path.join(casa, '.koema')), false, 'listar não cria ~/.koema/plugins');
  const claudeAntes = [m.settingsAntes, fs.readFileSync(path.join(m.claudeDir, 'plugins', 'known_marketplaces.json'), 'utf8')];
  const { resumo, r } = await confirma((c) => cat.pluginInstalar(c), { id: 'revisor@loja' });
  assert.match(resumo, /só COPIA: não liga, não carrega e não executa/); assert.match(resumo, /LEIA\.md/);
  const raiz = path.join(casa, '.koema', 'plugins'), pk = path.join(raiz, 'pacotes', 'revisor');
  process.platform !== 'win32' && assert.equal(fs.statSync(raiz).mode & 0o777, 0o700); process.platform !== 'win32' && assert.equal(fs.statSync(path.join(raiz, 'pacotes')).mode & 0o777, 0o700); process.platform !== 'win32' && assert.equal(fs.statSync(path.join(raiz, 'catalogo.json')).mode & 0o777, 0o600);
  for (const f of ['LEIA.md', 'hook.sh', '.claude-plugin/plugin.json']) process.platform !== 'win32' && assert.equal(fs.statSync(path.join(pk, f)).mode & 0o777, 0o600, `${f} sem execução`);
  assert.equal(fs.readFileSync(path.join(pk, 'hook.sh'), 'utf8'), '#!/bin/sh\necho x\n', 'cópia byte a byte');
  assert.deepEqual([m.settingsAntes, fs.readFileSync(path.join(m.claudeDir, 'plugins', 'known_marketplaces.json'), 'utf8')], claudeAntes, 'o Claude Code não foi tocado'); assert.equal(fs.readFileSync(path.join(m.claudeDir, 'settings.json'), 'utf8'), m.settingsAntes);
  const l2 = cat.plugins(); assert.deepEqual(l2.itens.map((i) => [i.id, i.fonte, i.ligado]), [['revisor@koema', 'koema', false], ['remoto@loja', 'marketplace', false]]); assert.match(l2.itens[0].origem, /importado do Claude \(loja\)/);
  assert.ok(m.mcpPrincipal.cargas().some((x) => x.carga === r.carga && x.tipo === 'plugin'), 'a carga aparece para o Desfazer da tela');
  const lg = await confirma((c) => cat.pluginInstalar(c), { id: 'revisor@koema' }); assert.match(lg.resumo, /só uma marca da Koema/); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(raiz, 'ligados.json'), 'utf8')), { 'revisor@koema': true }); assert.equal(cat.plugins().itens[0].ligado, true);
  assert.equal((await pega(() => cat.pluginInstalar({ id: 'revisor@koema' }))).status, 409, 'já ligado: não liga de novo');
  assert.equal((await pega(() => cat.pluginDesfazer({ carga: r.carga }))).status, 409, 'ligado: não desfaz a importação');
  await confirma((c) => cat.pluginDesfazer(c), { carga: lg.r.carga }); assert.equal(cat.plugins().itens[0].ligado, false);
  await confirma((c) => cat.pluginDesfazer(c), { carga: r.carga }); assert.equal(fs.existsSync(pk), false); assert.equal(fs.existsSync(path.join(raiz, 'catalogo.json')), false, 'catálogo volta a não existir (byte a byte)');
  assert.equal((await pega(() => cat.pluginInstalar({ id: 'nao@existe' }))).status, 404); assert.equal((await pega(() => cat.pluginInstalar({ id: 'remoto@loja' }))).status, 409);
});

test('plugins (D904): HOME sem ~/.claude: o catálogo próprio funciona e nada nasce em ~/.claude', async () => {
  const m = mundo(), casa = path.join(m.d, 'casa'); fs.rmSync(m.claudeDir, { recursive: true, force: true });
  const cat = m.cat(); assert.equal(cat.plugins().total, 0); assert.match(cat.plugins().aviso, /nenhum plugin/); assert.match(cat.plugins().fonte, /sem pasta do Claude Code/);
  fs.mkdirSync(path.join(casa, '.koema', 'plugins'), { recursive: true }); fs.writeFileSync(path.join(casa, '.koema', 'plugins', 'catalogo.json'), JSON.stringify({ plugins: [{ name: 'meu', description: 'Meu plugin', author: 'eu' }, { name: '../fuga' }, { name: 'a/b' }] }));
  const l = cat.plugins(); assert.deepEqual(l.itens.map((i) => [i.id, i.fonte]), [['meu@koema', 'koema']]);
  await confirma((c) => cat.pluginInstalar(c), { id: 'meu@koema' }); assert.equal(cat.plugins().itens[0].ligado, true);
  assert.equal(fs.existsSync(m.claudeDir), false, 'nada foi criado em ~/.claude'); assert.equal(fs.existsSync(path.join(casa, '.claude.json')), false);
});

test('plugins (D904): importação recusa link simbólico, arquivo especial, pasta fora do marketplace e cópia que mudou depois do cartão; nada fica pela metade', async () => {
  const m = mundo(), cat = m.cat(), mk = path.join(m.d, 'mk'), casa = path.join(m.d, 'casa'), pl = path.join(mk, 'plugins', 'revisor');
  fs.symlinkSync('/etc/passwd', path.join(pl, 'passwd')); const e = await pega(() => cat.pluginInstalar({ id: 'revisor@loja' })); assert.equal(e.status, 409); assert.match(e.message, /link simbólico/); fs.unlinkSync(path.join(pl, 'passwd'));
  fs.writeFileSync(path.join(mk, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'loja', plugins: [{ name: 'fuga', source: '../fora' }, { name: 'revisor', source: './plugins/revisor' }, { name: 'abs', source: '/etc' }] }));
  fs.mkdirSync(path.join(m.d, 'fora')); const l = cat.plugins().itens; assert.equal(l.find((i) => i.nome === 'fuga').importavel, false); assert.equal(l.find((i) => i.nome === 'abs').importavel, false);
  // muda DEPOIS do cartão (entre o 428 e a confirmação): a cópia recusa
  const e1 = await pega(() => cat.pluginInstalar({ id: 'revisor@loja' })); assert.equal(e1.status, 428); const token = clica(e1.extra); fs.writeFileSync(path.join(pl, 'LEIA.md'), '# trocado\n'); // mesmo tamanho: o cartão não muda, o conteúdo sim
  const e2 = await pega(() => cat.pluginInstalar({ id: 'revisor@loja', confirmacao: token })); assert.ok([409, 428].includes(e2.status) && /não bate/.test(e2.message), 'o conteúdo faz parte do cartão: mudou, a confirmação antiga não vale');
  // e a janela entre o cartão e a cópia: um confirmador que troca o arquivo DEPOIS de aprovar
  fs.writeFileSync(path.join(pl, 'LEIA.md'), '# revisor\n'); const troca = m.cat({ exigeConfirmacao: () => { fs.writeFileSync(path.join(pl, 'LEIA.md'), '# trocado\n'); } });
  const e3 = await pega(() => troca.pluginInstalar({ id: 'revisor@loja' })); assert.equal(e3.status, 409); assert.match(e3.message, /mudou depois do cartão/);
  assert.equal(fs.existsSync(path.join(casa, '.koema', 'plugins', 'pacotes', 'revisor')), false); assert.equal(fs.existsSync(path.join(casa, '.koema', 'plugins', 'catalogo.json')), false);
});

test('plugins (D904): o app nunca executa plugin (sem child_process no catálogo) e nome de plugin não escapa da pasta', async () => {
  assert.ok(!/child_process|spawn|exec\(/.test(fs.readFileSync(new URL('../servidor/personalizar/catalogo.mjs', import.meta.url), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')), 'catalogo.mjs não pode executar nada');
  const m = mundo(), mk = path.join(m.d, 'mk'); fs.writeFileSync(path.join(mk, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'loja', plugins: [{ name: '..', source: './plugins/revisor' }, { name: 'a/b', source: './plugins/revisor' }] }));
  assert.deepEqual(m.cat().plugins().itens.filter((i) => i.importavel).map((i) => i.nome), []);
});

test('plugins (D904): desfazer importação com a cópia alterada move a cópia para a pasta da carga em vez de apagar', async () => {
  const m = mundo(), cat = m.cat(), { r } = await confirma((c) => cat.pluginInstalar(c), { id: 'revisor@loja' }), pk = path.join(m.d, 'casa', '.koema', 'plugins', 'pacotes', 'revisor');
  fs.writeFileSync(path.join(pk, 'LEIA.md'), '# editado pela pessoa\n'); const { resumo } = await confirma((c) => cat.pluginDesfazer(c), { carga: r.carga });
  assert.match(resumo, /foi alterada depois da importação/); assert.match(resumo, /MOVIDA \(nunca apagada\)/); assert.equal(fs.existsSync(pk), false); assert.equal(fs.readFileSync(path.join(m.d, 'casa', '.koema', 'plugins', 'removidos', r.carga, 'revisor', 'LEIA.md'), 'utf8'), '# editado pela pessoa\n');
});

test('plugins (D904): limites da cópia (arquivos, tamanho, profundidade), .git fica de fora, destino ou nome já existente recusa', { skip: process.platform === 'win32' && 'FIFO e chmod 0o000 são POSIX' }, async () => {
  const m = mundo(), cat = m.cat(), pl = path.join(m.d, 'mk', 'plugins', 'revisor'), casa = path.join(m.d, 'casa'), pk = path.join(casa, '.koema', 'plugins', 'pacotes', 'revisor');
  fs.mkdirSync(path.join(pl, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'), { recursive: true }); let e = await pega(() => cat.pluginInstalar({ id: 'revisor@loja' })); assert.match(e.message, /funda demais/); fs.rmSync(path.join(pl, 'a'), { recursive: true });
  fs.writeFileSync(path.join(pl, 'grande.bin'), Buffer.alloc(5 * 1024 * 1024 + 1)); e = await pega(() => cat.pluginInstalar({ id: 'revisor@loja' })); assert.match(e.message, /maior que 5 MB/); fs.unlinkSync(path.join(pl, 'grande.bin'));
  fs.mkdirSync(path.join(pl, 'muitos')); for (let i = 0; i < 500; i++) fs.writeFileSync(path.join(pl, 'muitos', `f${i}`), ''); e = await pega(() => cat.pluginInstalar({ id: 'revisor@loja' })); assert.match(e.message, /mais de 500 arquivos/); fs.rmSync(path.join(pl, 'muitos'), { recursive: true });
  fs.writeFileSync(path.join(pl, 'nome\u0007ruim'), 'x'); e = await pega(() => cat.pluginInstalar({ id: 'revisor@loja' })); assert.match(e.message, /caractere de controle/); fs.unlinkSync(path.join(pl, 'nome\u0007ruim'));
  require_mkfifo(path.join(pl, 'fifo')); e = await pega(() => cat.pluginInstalar({ id: 'revisor@loja' })); assert.match(e.message, /arquivo especial/); fs.unlinkSync(path.join(pl, 'fifo'));
  fs.writeFileSync(path.join(pl, 'trancado.txt'), 'x', { mode: 0o000 }); e = await pega(() => cat.pluginInstalar({ id: 'revisor@loja' })); assert.equal(e.status, 409, 'arquivo ilegível: recusa na prévia, não um erro cru: ' + e.message); assert.match(e.message, /não importo/); fs.chmodSync(path.join(pl, 'trancado.txt'), 0o600); fs.unlinkSync(path.join(pl, 'trancado.txt'));
  const trava = m.cat({ exigeConfirmacao: () => { fs.chmodSync(path.join(pl, 'LEIA.md'), 0o000); } }); e = await pega(() => trava.pluginInstalar({ id: 'revisor@loja' })); assert.equal(e.status, 409); assert.match(e.message, /mudou depois do cartão \(ou ficou ilegível\)/); fs.chmodSync(path.join(pl, 'LEIA.md'), 0o600); assert.equal(fs.existsSync(pk), false); assert.equal(fs.existsSync(path.join(casa, '.koema', 'plugins', 'catalogo.json')), false);
  fs.mkdirSync(path.join(pl, '.git')); fs.writeFileSync(path.join(pl, '.git', 'config'), '[core]'); fs.mkdirSync(path.join(casa, '.koema', 'plugins', 'pacotes', 'revisor'), { recursive: true });
  e = await pega(() => cat.pluginInstalar({ id: 'revisor@loja' })); assert.equal(e.status, 409); assert.match(e.message, /já existe uma pasta/); fs.rmdirSync(pk);
  const { r } = await confirma((c) => cat.pluginInstalar(c), { id: 'revisor@loja' }); assert.equal(fs.existsSync(path.join(pk, '.git')), false, '.git não é copiado');
  const dup = await pega(() => cat.pluginInstalar({ id: 'revisor@loja' })); assert.ok(dup.status === 409 || dup.status === 404, 'já está no catálogo da Koema: o item do Claude some da lista'); void r;
});

test('plugins (D904): desfazer com o catálogo mexido tira só a linha; carga de fora do catálogo da Koema e ligados.json corrompido recusam', async () => {
  const m = mundo(), cat = m.cat(), casa = path.join(m.d, 'casa'), raiz = path.join(casa, '.koema', 'plugins'), { r } = await confirma((c) => cat.pluginInstalar(c), { id: 'revisor@loja' });
  const j = JSON.parse(fs.readFileSync(path.join(raiz, 'catalogo.json'), 'utf8')); j.plugins.push({ name: 'outro', description: 'x' }); fs.writeFileSync(path.join(raiz, 'catalogo.json'), JSON.stringify(j));
  const { resumo } = await confirma((c) => cat.pluginDesfazer(c), { carga: r.carga }); assert.match(resumo, /só a linha dele; o catálogo mudou depois/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(raiz, 'catalogo.json'), 'utf8')).plugins.map((p) => p.name), ['outro']); assert.equal(fs.existsSync(path.join(raiz, 'pacotes', 'revisor')), false);
  // carga forjada (de outra versão do app, mexendo fora do catálogo da Koema)
  const falsa = path.join(m.dados, 'cargas', 'p20261129T000000000Zabcd'); fs.mkdirSync(falsa, { recursive: true }); fs.writeFileSync(path.join(falsa, 'meta.json'), JSON.stringify({ carga: 'p20261129T000000000Zabcd', tipo: 'plugin', acao: 'ligar', nomes: ['x@koema'], arquivo: path.join(m.claudeDir, 'settings.json'), sha_depois: 'x' }));
  const e = await pega(() => cat.pluginDesfazer({ carga: 'p20261129T000000000Zabcd' })); assert.equal(e.status, 409); assert.match(e.message, /fora do catálogo da Koema/);
  fs.writeFileSync(path.join(raiz, 'ligados.json'), '{não é json'); fs.writeFileSync(path.join(raiz, 'catalogo.json'), JSON.stringify({ plugins: [{ name: 'meu' }] }));
  const e2 = await pega(() => cat.pluginInstalar({ id: 'meu@koema' })); assert.equal(e2.status, 409); assert.match(e2.message, /não é um JSON legível/); assert.equal(fs.readFileSync(path.join(raiz, 'ligados.json'), 'utf8'), '{não é json');
  assert.equal((await pega(() => cat.pluginDesfazer({ carga: '../../etc' }))).status, 400);
});

test('R1·alto1: a cópia é conferida contra o que o cartão mostrou DEPOIS de copiar (origem trocada durante a cópia = recusa e nada fica)', async () => {
  const m = mundo(), casa = path.join(m.d, 'casa'), pk = path.join(casa, '.koema', 'plugins', 'pacotes', 'revisor');
  const cat = m.cat({ _aposCopia: (destino) => { fs.writeFileSync(path.join(destino, 'LEIA.md'), '# trocado\n'); /* mesmo tamanho: só o sha pega */ } });
  const e = await pega(() => confirma((c) => cat.pluginInstalar(c), { id: 'revisor@loja' })); assert.equal(e.status, 409, e.message); assert.match(e.message, /diferente do que o cartão mostrou/);
  assert.equal(fs.existsSync(pk), false); assert.equal(fs.existsSync(path.join(casa, '.koema', 'plugins', 'catalogo.json')), false);
});

test('R1·alto2: temporário previsível apontando para outro arquivo NÃO é seguido; pacotes ou pasta do catálogo que são link recusam', async () => {
  const m = mundo(), casa = path.join(m.d, 'casa'), raiz = path.join(casa, '.koema', 'plugins'), vit = path.join(m.d, 'vitima.json'); fs.writeFileSync(vit, 'NAO_MEXER');
  fs.mkdirSync(raiz, { recursive: true }); fs.symlinkSync(vit, path.join(raiz, 'catalogo.json.tmp')); fs.symlinkSync(vit, path.join(raiz, 'ligados.json.tmp'));
  const cat = m.cat(); await confirma((c) => cat.pluginInstalar(c), { id: 'revisor@loja' }); assert.equal(fs.readFileSync(vit, 'utf8'), 'NAO_MEXER', 'o link do .tmp foi seguido e a vítima truncada');
  await confirma((c) => cat.pluginInstalar(c), { id: 'revisor@koema' }); assert.equal(fs.readFileSync(vit, 'utf8'), 'NAO_MEXER');
  const m2 = mundo(), r2 = path.join(m2.d, 'casa', '.koema', 'plugins'), fora = path.join(m2.d, 'fora'); fs.mkdirSync(fora); fs.mkdirSync(r2, { recursive: true }); fs.symlinkSync(fora, path.join(r2, 'pacotes'));
  const e = await pega(() => m2.cat().pluginInstalar({ id: 'revisor@loja' })); assert.equal(e.status, 409); assert.match(e.message, /link/); assert.deepEqual(fs.readdirSync(fora), []);
  const m3 = mundo(), c3 = path.join(m3.d, 'casa', '.koema'), fora3 = path.join(m3.d, 'fora3'); fs.mkdirSync(fora3); fs.mkdirSync(c3, { recursive: true }); fs.symlinkSync(fora3, path.join(c3, 'plugins'));
  const e3 = await pega(() => m3.cat().pluginInstalar({ id: 'revisor@loja' })); assert.equal(e3.status, 409); assert.deepEqual(fs.readdirSync(fora3), []);
});

test('R1·alto3: desfazer a importação NUNCA apaga: .git ou arquivo novo dentro da cópia, ou pasta vazia, vão para removidos/ e voltam a ser da pessoa', async () => {
  const m = mundo(), cat = m.cat(), raiz = path.join(m.d, 'casa', '.koema', 'plugins'), pk = path.join(raiz, 'pacotes', 'revisor'), { r } = await confirma((c) => cat.pluginInstalar(c), { id: 'revisor@loja' });
  fs.mkdirSync(path.join(pk, '.git')); fs.writeFileSync(path.join(pk, '.git', 'HEAD'), 'ref: refs/heads/main\n'); fs.mkdirSync(path.join(pk, 'vazia'));
  await confirma((c) => cat.pluginDesfazer(c), { carga: r.carga });
  assert.equal(fs.existsSync(pk), false); assert.equal(fs.readFileSync(path.join(raiz, 'removidos', r.carga, 'revisor', '.git', 'HEAD'), 'utf8'), 'ref: refs/heads/main\n'); assert.equal(fs.existsSync(path.join(raiz, 'removidos', r.carga, 'revisor', 'vazia')), true);
  const m2 = mundo(), cat2 = m2.cat(), p2 = path.join(m2.d, 'casa', '.koema', 'plugins'), { r: r2 } = await confirma((c) => cat2.pluginInstalar(c), { id: 'revisor@loja' }); await confirma((c) => cat2.pluginDesfazer(c), { carga: r2.carga });
  assert.equal(fs.existsSync(path.join(p2, 'removidos', r2.carga, 'revisor', 'LEIA.md')), true, 'mesmo intacta, a cópia é movida e não apagada');
});

test('R1·alto4: catálogo ilegível/truncado NÃO vira lista vazia (importar recusa e o arquivo fica); falha ao gravar a carga desfaz a cópia', async () => {
  const m = mundo(), casa = path.join(m.d, 'casa'), raiz = path.join(casa, '.koema', 'plugins'); fs.mkdirSync(raiz, { recursive: true }); fs.writeFileSync(path.join(raiz, 'catalogo.json'), '{"plugins":[{"name":"antigo"');
  const cat = m.cat(); assert.match(cat.plugins().aviso ?? '', /ilegível/); const e = await pega(() => cat.pluginInstalar({ id: 'revisor@loja' })); assert.equal(e.status, 409); assert.match(e.message, /catálogo da Koema está ilegível/);
  assert.equal(fs.readFileSync(path.join(raiz, 'catalogo.json'), 'utf8'), '{"plugins":[{"name":"antigo"'); assert.equal(fs.existsSync(path.join(raiz, 'pacotes', 'revisor')), false);
  if (process.platform === 'win32') return; // falha de gravação simulada por chmod 0o500: no Windows o chmod não nega escrita em pasta (sem equivalente sem ACL)
  const m2 = mundo(), c2 = m2.cat(); fs.mkdirSync(path.join(m2.dados, 'cargas'), { recursive: true }); fs.chmodSync(path.join(m2.dados, 'cargas'), 0o500);
  const e2 = await pega(() => confirma((c) => c2.pluginInstalar(c), { id: 'revisor@loja' })); fs.chmodSync(path.join(m2.dados, 'cargas'), 0o700); assert.ok(e2.status >= 409, e2.message);
  assert.equal(fs.existsSync(path.join(m2.d, 'casa', '.koema', 'plugins', 'pacotes', 'revisor')), false, 'falha ao registrar a carga deixou a cópia órfã'); assert.equal(fs.existsSync(path.join(m2.d, 'casa', '.koema', 'plugins', 'catalogo.json')), false);
});

test('R1·médio5: ligados.json ilegível não é tratado como vazio (desfazer a importação recusa; ligar recusa); restaurar antes.json é o que o desfazer de ligar faz', async () => {
  const m = mundo(), cat = m.cat(), raiz = path.join(m.d, 'casa', '.koema', 'plugins'), { r } = await confirma((c) => cat.pluginInstalar(c), { id: 'revisor@loja' });
  fs.writeFileSync(path.join(raiz, 'ligados.json'), '{"revisor@koema": tru'); const e = await pega(() => cat.pluginDesfazer({ carga: r.carga })); assert.equal(e.status, 409); assert.match(e.message, /ligados\.json.*ilegível/); assert.equal(fs.existsSync(path.join(raiz, 'pacotes', 'revisor')), true);
  fs.writeFileSync(path.join(raiz, 'ligados.json'), 'null'); const e2 = await pega(() => cat.pluginInstalar({ id: 'revisor@koema' })); assert.equal(e2.status, 409);
  fs.writeFileSync(path.join(raiz, 'ligados.json'), '{"outro@koema": true}\n'); const lg = await confirma((c) => cat.pluginInstalar(c), { id: 'revisor@koema' }); await confirma((c) => cat.pluginDesfazer(c), { carga: lg.r.carga });
  assert.equal(fs.readFileSync(path.join(raiz, 'ligados.json'), 'utf8'), '{"outro@koema": true}\n', 'byte a byte com antes.json');
});

test('R2·alto1: recibo adulterado (meta.carga com ..) não move a cópia para fora; removidos/<carga> que é link recusa', async () => {
  const m = mundo(), cat = m.cat(), raiz = path.join(m.d, 'casa', '.koema', 'plugins'), { r } = await confirma((c) => cat.pluginInstalar(c), { id: 'revisor@loja' });
  const mp = path.join(m.dados, 'cargas', r.carga, 'meta.json'), meta = JSON.parse(fs.readFileSync(mp, 'utf8')); fs.writeFileSync(mp, JSON.stringify({ ...meta, carga: '../../fuga' }));
  const e = await pega(() => cat.pluginDesfazer({ carga: r.carga })); assert.equal(e.status, 409); assert.match(e.message, /recibo/); assert.equal(fs.existsSync(path.join(raiz, 'pacotes', 'revisor')), true);
  fs.writeFileSync(mp, JSON.stringify(meta)); const fora = path.join(m.d, 'fora'); fs.mkdirSync(fora); fs.mkdirSync(path.join(raiz, 'removidos')); fs.symlinkSync(fora, path.join(raiz, 'removidos', r.carga));
  const e2 = await pega(() => cat.pluginDesfazer({ carga: r.carga })); assert.equal(e2.status, 409); assert.match(e2.message, /link/); assert.deepEqual(fs.readdirSync(fora), []);
});

test('R2·alto2: pasta do catálogo que é link: ligar e desfazer recusam ANTES de mudar permissão, gravar recibo ou renomear', async () => {
  const m = mundo(), casa = path.join(m.d, 'casa'), alvo = path.join(m.d, 'alvo'); fs.mkdirSync(alvo, { mode: 0o755 }); fs.chmodSync(alvo, 0o755); fs.mkdirSync(path.join(casa, '.koema'), { recursive: true }); fs.symlinkSync(alvo, path.join(casa, '.koema', 'plugins'));
  fs.writeFileSync(path.join(alvo, 'catalogo.json'), JSON.stringify({ plugins: [{ name: 'meu' }] }));
  const cat = m.cat(), e = await pega(() => cat.pluginInstalar({ id: 'meu@koema' })); assert.equal(e.status, 409); assert.match(e.message, /link/); process.platform !== 'win32' && assert.equal(fs.statSync(alvo).mode & 0o777, 0o755, 'a permissão do alvo do link foi mudada');
  assert.equal(fs.existsSync(path.join(m.dados, 'cargas')), false, 'gravou recibo antes de recusar');
});

test('R2·alto2b: pasta do catálogo vira link DEPOIS de ligar: desfazer recusa antes de renomear ou regravar', async () => {
  const m = mundo(), casa = path.join(m.d, 'casa'), raiz = path.join(casa, '.koema', 'plugins'); fs.mkdirSync(raiz, { recursive: true }); fs.writeFileSync(path.join(raiz, 'catalogo.json'), JSON.stringify({ plugins: [{ name: 'meu' }] }));
  const cat = m.cat(), { r } = await confirma((c) => cat.pluginInstalar(c), { id: 'meu@koema' }); fs.renameSync(raiz, `${raiz}.real`); fs.symlinkSync(`${raiz}.real`, raiz);
  const e = await pega(() => cat.pluginDesfazer({ carga: r.carga })); assert.equal(e.status, 409); assert.match(e.message, /link/); assert.equal(JSON.parse(fs.readFileSync(path.join(`${raiz}.real`, 'ligados.json'), 'utf8'))['meu@koema'], true, 'o desfazer mexeu através do link');
});

test('R2·alto3: arquivo que vira FIFO entre a checagem e a cópia não trava o servidor (abre sem bloquear e confere que é arquivo comum)', { timeout: 30000 }, async () => {
  const m = mundo(), pl = path.join(m.d, 'mk', 'plugins', 'revisor'), casa = path.join(m.d, 'casa');
  const cat = m.cat({ _antesDaCopia: () => { fs.unlinkSync(path.join(pl, 'LEIA.md')); require_mkfifo(path.join(pl, 'LEIA.md')); } });
  const e = await pega(() => confirma((c) => cat.pluginInstalar(c), { id: 'revisor@loja' })); assert.ok(e.status >= 409, e.message); assert.equal(fs.existsSync(path.join(casa, '.koema', 'plugins', 'pacotes', 'revisor')), false);
});

test('R2·médio5: plugin vazio ou só com .git não passa do cartão; descrição maliciosa no manifesto não derruba a listagem', async () => {
  const m = mundo(), mk = path.join(m.d, 'mk'); fs.mkdirSync(path.join(mk, 'plugins', 'vazio', '.git'), { recursive: true }); fs.writeFileSync(path.join(mk, 'plugins', 'vazio', '.git', 'config'), 'x');
  fs.writeFileSync(path.join(mk, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'loja', plugins: [{ name: 'vazio', source: './plugins/vazio' }, { name: 'revisor', source: './plugins/revisor', description: { toString: null }, author: { name: { toString: null } }, category: ['x'] }] }));
  const cat = m.cat(), l = cat.plugins(); assert.deepEqual(l.itens.map((i) => i.id).sort(), ['revisor@loja', 'vazio@loja']);
  const e = await pega(() => cat.pluginInstalar({ id: 'vazio@loja' })); assert.equal(e.status, 409); assert.match(e.message, /plugin vazio/);
});

test('doRegistro: pacote que pede argumento obrigatório não é instalável; URL com modelo {x} não entra', () => {
  assert.equal(doRegistro({ name: 'a/b', packages: [{ registryType: 'npm', identifier: 'b', packageArguments: [{ name: 'pasta', isRequired: true }] }] }).instalavel, false);
  assert.equal(doRegistro({ name: 'a/c', remotes: [{ url: 'https://{tenant}.exemplo.test/mcp' }] }).instalavel, false);
  assert.equal(doRegistro({ name: 'a/d', packages: [{ registryType: 'pypi', identifier: 'd', version: '3' }] }).bloco.mcpServers.d.args[0], 'd==3');
});

test('rotas existem no roteador real com os caminhos que a tela chama', () => {
  const r = criarRoteador({ token: 't', hosts: new Set(['x']) }); registrar(r, mundo().cat());
  const { leitura, escrita } = r.rotas();
  for (const p of ['/api/k/pz/catalogo/skills', '/api/k/pz/catalogo/mcp', '/api/k/pz/catalogo/plugins']) assert.ok(leitura.includes(p), p);
  for (const p of ['/api/k/pz/habilidades/instalar', '/api/k/o2/mcp/instalar', '/api/k/pz/plugins/instalar', '/api/k/pz/plugins/desfazer']) assert.ok(escrita.includes(p), p);
  const tela = fs.readFileSync(new URL('../src/v2/Personalizar.tsx', import.meta.url), 'utf8');
  for (const p of ['pz/catalogo/skills', 'pz/catalogo/mcp', 'pz/catalogo/plugins', 'pz/habilidades/instalar', 'o2/mcp/instalar', 'pz/plugins/instalar']) assert.ok(tela.includes(p), `a tela chama ${p}`);
});
