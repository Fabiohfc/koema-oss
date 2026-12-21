// Onda servidor (item F) · Personalizar: carga em massa de conexões MCP e de habilidades, procedência, verificar atualização e a
// listagem Suas × Descobrir. Tudo em pasta temporária, com arquivos de mentira; a rede não é usada (o `fetch` global fica trocado por
// uma função que falha o teste se for chamada). Rodar: node --test teste/personalizar_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { lerZip, ZipInvalido } from '../servidor/personalizar/zip.mjs';
import { criarProcedencia, normalizarOrigem, gitDe, SEM_ORIGEM } from '../servidor/personalizar/procedencia.mjs';
import { criarCargaMcp } from '../servidor/personalizar/mcp_massa.mjs';
import { criarCargaHabilidades } from '../servidor/personalizar/habilidades_massa.mjs';
import { criarPersonalizar, registrar, P } from '../servidor/personalizar/personalizar.mjs';
import { criarMcp } from '../servidor/onda2/mcp.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { clica } from './_confirmacao.mjs';

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'personalizar-teste-')));
after(() => console.log(`# pasta temporária deste teste (não apagada): ${TMP}`));
const redeChamada = [];
globalThis.fetch = async (u) => { redeChamada.push(String(u)); throw new Error('a rede não pode ser usada neste teste'); };
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } assert.fail('devia ter recusado'); };
const confirma = async (fn, corpo) => { const e = await pega(() => fn(corpo)); assert.equal(e.status, 428, e.message); assert.equal((await pega(() => fn({ ...corpo, confirmacao: e.extra.resumo }))).status, 428, 'o eco do resumo não confirma (Onda 18e)'); return fn({ ...corpo, confirmacao: clica(e.extra) }); };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const arvore = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? arvore(path.join(dir, e.name)) : [path.join(dir, e.name)])) : []);
const SEGREDO = 'sk-segredoDeMentira0123456789abcdef', TOKEN_URL = 'tokendementira987654321';

// ---- um escritor de zip mínimo, para montar também os zips hostis que programa nenhum escreve --------------------------------
function zipDe(entradas) {
  const partes = [], centrais = []; let pos = 0;
  for (const e of entradas) {
    const nome = Buffer.from(e.nome), bruto = Buffer.from(e.dados ?? ''), comp = e.deflate ? zlib.deflateRawSync(bruto) : bruto, crc = zlib.crc32(bruto), metodo = e.deflate ? 8 : 0, tam = e.declarado ?? bruto.length;
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(metodo, 8); l.writeUInt32LE(crc, 14); l.writeUInt32LE(comp.length, 18); l.writeUInt32LE(tam, 22); l.writeUInt16LE(nome.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(0x031e, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(metodo, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(tam, 24);
    c.writeUInt16LE(nome.length, 28); c.writeUInt32LE(((e.modo ?? 0o100644) << 16) >>> 0, 38); c.writeUInt32LE(pos, 42);
    partes.push(l, nome, comp); centrais.push(c, nome); pos += 30 + nome.length + comp.length;
  }
  const dir = Buffer.concat(centrais), fim = Buffer.alloc(22); fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(entradas.length, 8); fim.writeUInt16LE(entradas.length, 10); fim.writeUInt32LE(dir.length, 12); fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, dir, fim]);
}
const skillMd = (nome, desc, corpo = 'Faça a coisa.') => `---\nname: ${nome}\ndescription: ${desc}\n---\n\n# ${nome}\n\n${corpo}\n`;

let n = 0;
function mundo(extra = {}) {
  const d = path.join(TMP, `m${++n}`), dados = path.join(d, 'dados'); fs.mkdirSync(dados, { recursive: true });
  const claude = path.join(d, 'claude.json'), desligadas = path.join(dados, 'mcp_desligadas.json'), T = { t: Date.parse('2030-01-15T10:00:00Z') }, agora = () => (T.t += 1000);
  fs.writeFileSync(claude, JSON.stringify({ outraChave: 1, mcpServers: { existente: { command: 'node', args: ['servidor.js'], env: { CHAVE_DO_DONO: SEGREDO } }, igual: { type: 'http', url: 'https://mcp.exemplo.test/igual' } } }, null, 2));
  const procedencia = criarProcedencia({ arquivo: path.join(dados, 'procedencia.json'), agora });
  const mcpO2 = criarMcp({ arquivo: claude, copias: path.join(dados, 'mcp_copias'), agora });
  const cargaMcp = criarCargaMcp({ arquivo: claude, desligadas, cargas: path.join(dados, 'cargas'), procedencia, agora });
  const habilidades = criarCargaHabilidades({ pasta: path.join(dados, 'habilidades'), estado: path.join(dados, 'habilidades.json'), cargas: path.join(dados, 'cargas'), pedidos: path.join(dados, 'pedidos_decisao.jsonl'), procedencia, agora, ...extra.habilidades });
  return { d, dados, claude, desligadas, procedencia, mcpO2, cargaMcp, habilidades, T };
}
const BLOCO = () => ({ mcpServers: {
  nova_local: { command: 'npx', args: ['-y', 'servidor-de-teste'], env: { API_TOKEN: SEGREDO, POR_REFERENCIA: '${POR_REFERENCIA}' } },
  nova_remota: { type: 'http', url: 'https://mcp.exemplo.test/sse?projeto=alfa', headers: { Authorization: `Bearer ${SEGREDO}` } },
  igual: { url: 'https://mcp.exemplo.test/igual' },
  existente: { command: 'python3', args: ['outro.py'] },
  sem_programa: { args: ['x'] },
  token_no_endereco: { url: `https://mcp.exemplo.test/mcp?api_key=${TOKEN_URL}` },
  chave_no_argumento: { command: 'node', args: ['--chave', SEGREDO] },
  'nome ruim!': { command: 'node' },
} });

test('zip: lê guardado e comprimido, marca link, respeita o teto mesmo com tamanho mentido, recusa lixo; lê o zip do programa `zip`', (t) => {
  const z = lerZip(zipDe([{ nome: 'a/SKILL.md', dados: 'olá' }, { nome: 'a/grande.txt', dados: 'x'.repeat(5000), deflate: true }, { nome: 'a/atalho', dados: '/etc/passwd', modo: 0o120777 }, { nome: 'a/pasta/' }, { nome: 'a/mente.txt', dados: 'y'.repeat(9000), deflate: true, declarado: 10 }]));
  assert.deepEqual(z.map((e) => [e.nome, e.tamanho, e.link, e.pasta]), [['a/SKILL.md', 4, false, false], ['a/grande.txt', 5000, false, false], ['a/atalho', 11, true, false], ['a/pasta/', 0, false, true], ['a/mente.txt', 10, false, false]]);
  assert.equal(z[0].ler(100).toString(), 'olá'); assert.equal(z[1].ler(6000).length, 5000);
  assert.throws(() => z[1].ler(100), ZipInvalido, 'tamanho declarado acima do teto'); assert.throws(() => z[4].ler(1000), ZipInvalido, 'o tamanho declarado mentia: o teto vale na descompressão');
  for (const lixo of [Buffer.from('não é zip'), Buffer.alloc(40), null]) assert.throws(() => lerZip(lixo), ZipInvalido);
  assert.throws(() => lerZip(zipDe([{ nome: 'a' }, { nome: 'b' }]), { maxEntradas: 1 }), ZipInvalido);
  if (spawnSync('zip', ['-v']).status !== 0) return t.diagnostic('programa `zip` ausente: compatibilidade com zip de verdade NÃO conferida');
  const dir = fs.mkdtempSync(path.join(TMP, 'zipreal-')); fs.mkdirSync(path.join(dir, 'h1')); fs.writeFileSync(path.join(dir, 'h1', 'SKILL.md'), skillMd('h1', 'de verdade').repeat(40));
  assert.equal(spawnSync('zip', ['-q', '-r', 'real.zip', 'h1'], { cwd: dir }).status, 0);
  const real = lerZip(fs.readFileSync(path.join(dir, 'real.zip'))).find((e) => e.nome === 'h1/SKILL.md');
  assert.equal(real.ler(1 << 20).toString(), skillMd('h1', 'de verdade').repeat(40), 'o conteúdo comprimido pelo programa de verdade volta igual');
});

test('MCP · prévia: nova, já existe, conflito de nome e inválida, com o motivo; segredo do bloco nunca aparece', async () => {
  const m = mundo();
  const G = { nome: 'guardada', tipo: 'local', comando: 'node', args: ['a.js'] }, eg = await pega(() => m.mcpO2.guardar(G));
  assert.equal(eg.status, 428); assert.equal(eg.extra.resumo, `Guardar a conexão "guardada" DESLIGADA, só neste app, neste computador: programa node com os argumentos "a.js".\nNada muda na configuração do Claude Code agora: ela só entra lá quando você clicar em Ligar, com outra confirmação.`);
  await m.mcpO2.guardar({ ...G, confirmacao: clica(eg.extra) }); // Onda 18e: o clique no diálogo, não o eco do texto
  const bloco = BLOCO(); bloco.mcpServers.guardada = { command: 'node', args: ['a.js'] }; bloco.mcpServers.guardada_outra = { command: 'node', args: ['b.js'] };
  const antes = [fs.readFileSync(m.claude), fs.readFileSync(m.desligadas)], p = m.cargaMcp.previa({ bloco: JSON.stringify(bloco) });
  const por = Object.fromEntries(p.itens.map((i) => [i.nome, i]));
  assert.deepEqual(Object.fromEntries(p.itens.map((i) => [i.nome, i.estado])), { nova_local: 'nova', nova_remota: 'nova', igual: 'ja_existe', existente: 'conflito', sem_programa: 'invalida', token_no_endereco: 'invalida', chave_no_argumento: 'invalida', 'nome ruim!': 'invalida', guardada: 'ja_existe', guardada_outra: 'nova' });
  assert.deepEqual(p.totais, { nova: 3, ja_existe: 2, conflito: 1, invalida: 4 }); assert.deepEqual(p.origem, { tipo: 'colado', valor: 'colado à mão' });
  assert.match(por.existente.motivo, /já existe uma conexão com esse nome na configuração do Claude Code, com outro conteúdo/); assert.match(por.igual.motivo, /já está na configuração do Claude Code/); assert.match(por.guardada.motivo, /desligada, neste app/);
  assert.match(por.sem_programa.motivo, /não tem `command` nem `url`/); assert.match(por.token_no_endereco.motivo, /chave|token/); assert.match(por.chave_no_argumento.motivo, /chave ou token/); assert.match(por['nome ruim!'].motivo, /^nome:/);
  assert.match(por.nova_local.avisos.join(' '), /1 variável\(is\) de ambiente vinham com valor \(API_TOKEN=•••\): o valor NÃO foi guardado/);
  assert.equal(por.nova_remota.linha, 'na internet, em https://mcp.exemplo.test/sse?projeto=•••'); assert.match(por.nova_remota.avisos.join(' '), /1 cabeçalho do bloco não foi guardado/);
  assert.ok(!JSON.stringify(p).includes(SEGREDO) && !JSON.stringify(p).includes(TOKEN_URL) && !JSON.stringify(p).includes('alfa'), 'nem chave de env, nem cabeçalho, nem token de endereço, nem valor de parâmetro');
  assert.deepEqual([fs.readFileSync(m.claude), fs.readFileSync(m.desligadas)], antes, 'a prévia não grava nada'); assert.ok(!fs.existsSync(path.join(m.dados, 'cargas')));
  for (const ruim of [{}, { bloco: 'não é json' }, { bloco: '[]' }, { bloco: '{"mcpServers": []}' }, { bloco: '{}', arquivo: '/x' }, { arquivo: 'relativo.json' }, { arquivo: path.join(m.d, 'nao-existe.json') }]) assert.equal((await pega(() => m.cargaMcp.previa(ruim))).status, 400, JSON.stringify(ruim));
  assert.equal(m.cargaMcp.previa({ bloco: JSON.stringify(bloco.mcpServers) }).itens.length, 10, 'aceita também só o mapa de dentro');
});

test('MCP · carregar: só os escolhidos, todos desligados, sem tocar no Claude Code; desfazer devolve o arquivo byte a byte', async () => {
  const m = mundo(), bloco = JSON.stringify(BLOCO());
  const esquisito = '{\n\t"antiga":   {"pedido": {"nome":"antiga","tipo":"local","comando":"node","args":[],"variaveis":[]}, "em": 1}\n}\n\n'; // formatação própria: tem de voltar idêntica
  fs.writeFileSync(m.desligadas, esquisito);
  const claudeAntes = sha(fs.readFileSync(m.claude));
  assert.equal((await pega(() => m.cargaMcp.carregar({ bloco, escolhidos: [] }))).status, 400);
  const naoNova = await pega(() => m.cargaMcp.carregar({ bloco, escolhidos: ['nova_local', 'existente', 'token_no_endereco'] }));
  assert.equal(naoNova.status, 409); assert.match(naoNova.message, /existente \(conflito\), token_no_endereco \(invalida\)/); assert.ok(!JSON.stringify(naoNova.extra).includes(TOKEN_URL));
  assert.equal((await pega(() => m.cargaMcp.carregar({ bloco, escolhidos: ['nao_esta'] }))).status, 400);
  const previa428 = await pega(() => m.cargaMcp.carregar({ bloco, escolhidos: ['nova_local', 'nova_remota'] }));
  assert.match(previa428.extra.resumo, /TODAS DESLIGADAS/); assert.ok(!previa428.extra.resumo.includes(SEGREDO) && !previa428.extra.resumo.includes('alfa'));
  assert.equal(fs.readFileSync(m.desligadas, 'utf8'), esquisito, 'sem confirmação nada muda');
  const r = await confirma((c) => m.cargaMcp.carregar(c), { bloco, escolhidos: ['nova_local', 'nova_remota'] });
  assert.deepEqual(r.nomes, ['nova_local', 'nova_remota']); assert.equal(r.desligadas, true);
  const d = JSON.parse(fs.readFileSync(m.desligadas, 'utf8'));
  assert.deepEqual(Object.keys(d), ['antiga', 'nova_local', 'nova_remota']); assert.deepEqual(d.nova_local.pedido, { nome: 'nova_local', tipo: 'local', comando: 'npx', args: ['-y', 'servidor-de-teste'], variaveis: ['API_TOKEN', 'POR_REFERENCIA'] });
  assert.equal(sha(fs.readFileSync(m.claude)), claudeAntes, 'a configuração do Claude Code não mudou: tudo entrou desligado');
  assert.deepEqual(m.mcpO2.desligadas().map((x) => x.nome), ['antiga', 'nova_local', 'nova_remota'], 'o módulo da rodada 10 enxerga as carregadas como desligadas (o Ligar de sempre vale para elas)');
  const emDisco = arvore(m.dados).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  assert.ok(!emDisco.includes(SEGREDO), 'o valor da variável e o cabeçalho não estão em arquivo nenhum do app'); assert.ok(!r.feito.includes(SEGREDO));
  const pr = m.procedencia.de('mcp', 'nova_local');
  assert.deepEqual([pr.origem, pr.presente, pr.historico.length, pr.extra.carga, pr.sha256.length], [{ tipo: 'colado', valor: 'colado à mão' }, true, 1, r.carga, 64]); assert.equal(pr.por, 'dono (tela local)');
  assert.equal(m.cargaMcp.previa({ bloco }).itens.find((i) => i.nome === 'nova_local').estado, 'ja_existe');
  const u = await confirma((c) => m.cargaMcp.desfazer(c), { carga: r.carga });
  assert.equal(u.byte_a_byte, true); assert.equal(fs.readFileSync(m.desligadas, 'utf8'), esquisito, 'voltou byte a byte, com a formatação que tinha');
  assert.equal(m.procedencia.de('mcp', 'nova_local').presente, false); assert.equal((await pega(() => m.cargaMcp.desfazer({ carga: r.carga }))).status, 409, 'não desfaz duas vezes');
  for (const ruim of ['../x', 'c1', '', null]) assert.equal((await pega(() => m.cargaMcp.desfazer({ carga: ruim }))).status, 400);
});

test('MCP · desfazer: arquivo que não existia volta a não existir; arquivo mexido depois só perde as conexões da carga', async () => {
  const m = mundo(), bloco = JSON.stringify(BLOCO());
  const r = await confirma((c) => m.cargaMcp.carregar(c), { bloco, escolhidos: ['nova_local'] });
  assert.ok(fs.existsSync(m.desligadas)); await confirma((c) => m.cargaMcp.desfazer(c), { carga: r.carga });
  assert.ok(!fs.existsSync(m.desligadas), 'antes da carga o arquivo não existia'); assert.ok(fs.existsSync(path.join(m.dados, 'cargas', r.carga, 'criado_pela_carga.json')), 'e nada foi apagado: ficou na pasta da carga');
  const r2 = await confirma((c) => m.cargaMcp.carregar(c), { bloco, escolhidos: ['nova_local', 'nova_remota'] });
  const d = JSON.parse(fs.readFileSync(m.desligadas, 'utf8')); d.posta_depois = { pedido: { nome: 'posta_depois', tipo: 'local', comando: 'node', args: [], variaveis: [] }, em: 5 }; delete d.nova_remota; fs.writeFileSync(m.desligadas, JSON.stringify(d));
  const e = await pega(() => m.cargaMcp.desfazer({ carga: r2.carga }));
  assert.equal(e.status, 428); assert.match(e.extra.resumo, /mudou depois dela, então NÃO volta por cima\. Saem só as conexões desta carga que continuam guardadas: nova_local\.$/);
  const u = await m.cargaMcp.desfazer({ carga: r2.carga, confirmacao: clica(e.extra) });
  assert.equal(u.byte_a_byte, false); assert.deepEqual(u.saiu, ['nova_local']); assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(m.desligadas, 'utf8'))), ['posta_depois']);
});

test('MCP · de arquivo de configuração: lê, registra o caminho como origem, e recusa link, pasta e arquivo grande', async () => {
  const m = mundo(), cfg = path.join(m.d, 'config_de_fora.json'); fs.writeFileSync(cfg, JSON.stringify(BLOCO()));
  const p = m.cargaMcp.previa({ arquivo: cfg });
  assert.deepEqual(p.origem, { tipo: 'caminho', valor: cfg }); assert.equal(p.totais.nova, 2); assert.ok(!JSON.stringify(p).includes(SEGREDO));
  await confirma((c) => m.cargaMcp.carregar(c), { arquivo: cfg, escolhidos: ['nova_local'] });
  assert.deepEqual(m.procedencia.de('mcp', 'nova_local').origem, { tipo: 'caminho', valor: cfg });
  fs.symlinkSync(cfg, path.join(m.d, 'atalho.json')); fs.writeFileSync(path.join(m.d, 'grande.json'), ' '.repeat((1 << 20) + 1));
  assert.equal((await pega(() => m.cargaMcp.previa({ arquivo: path.join(m.d, 'atalho.json') }))).status, 400); assert.equal((await pega(() => m.cargaMcp.previa({ arquivo: m.d }))).status, 400);
  assert.equal((await pega(() => m.cargaMcp.previa({ arquivo: path.join(m.d, 'grande.json') }))).status, 413);
});

// ---- habilidades ----------------------------------------------------------------------------------------------------------
function pastaDeHabilidades(d) {
  const src = path.join(d, 'origem'), poe = (rel, txt) => { const p = path.join(src, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); };
  poe('alfa/SKILL.md', skillMd('Alfa de verdade', 'Faz a tarefa alfa. token=segredoqualquer123')); poe('alfa/scripts/roda.sh', '#!/bin/sh\necho oi\n'); fs.chmodSync(path.join(src, 'alfa/scripts/roda.sh'), 0o755);
  poe('com_link/SKILL.md', skillMd('com_link', 'tem link')); fs.symlinkSync('/etc/passwd', path.join(src, 'com_link', 'atalho'));
  poe('grande/SKILL.md', skillMd('grande', 'tem arquivo grande')); poe('grande/dados.bin', 'x'.repeat(5000));
  poe('grupo/delta/SKILL.md', skillMd('delta', 'aninhada')); poe('grupo/delta/sub/SKILL.md', 'arquivo de dentro, não é outra habilidade');
  poe('nome ruim!/SKILL.md', skillMd('x', 'nome fora do padrão')); poe('eco/SKILL.md', skillMd('eco', 'já existe na máquina, mais antiga')); poe('foxtrot/SKILL.md', skillMd('foxtrot', 'igual à da máquina'));
  poe('solto.txt', 'arquivo fora de qualquer habilidade');
  return src;
}

test('habilidades · prévia de pasta: nome, descrição, tamanho e estado por item; link, arquivo grande e nome ruim são recusados com o motivo', async () => {
  const fora = fs.mkdtempSync(path.join(TMP, 'catalogo-')); fs.writeFileSync(path.join(fora, 'eco.md'), 'versão antiga'); fs.utimesSync(path.join(fora, 'eco.md'), 1, 1); fs.writeFileSync(path.join(fora, 'foxtrot.md'), skillMd('foxtrot', 'igual à da máquina'));
  const m = mundo({ habilidades: { limites: { arquivoBytes: 4000 }, conhecidas: (nome) => ({ eco: path.join(fora, 'eco.md'), foxtrot: path.join(fora, 'foxtrot.md') })[nome] ?? null } }), src = pastaDeHabilidades(m.d);
  const p = m.habilidades.previa({ pasta: src }), por = Object.fromEntries(p.itens.map((i) => [i.nome, i]));
  assert.deepEqual(Object.fromEntries(p.itens.map((i) => [i.nome, i.estado])), { alfa: 'nova', com_link: 'invalida', eco: 'mais_nova', foxtrot: 'ja_existe', grande: 'invalida', 'nome ruim!': 'invalida', delta: 'nova' });
  assert.deepEqual([por.alfa.nome_declarado, por.alfa.descricao, por.alfa.arquivos, por.alfa.sha256.length], ['Alfa de verdade', 'Faz a tarefa alfa. token=•••', 2, 64], 'descrição passa pela redação de segredo');
  assert.equal(por.alfa.bytes, fs.statSync(path.join(src, 'alfa/SKILL.md')).size + fs.statSync(path.join(src, 'alfa/scripts/roda.sh')).size);
  assert.match(por.com_link.motivo, /tem link simbólico \(atalho\): link não entra/); assert.match(por.grande.motivo, /arquivo grande demais \(dados\.bin, 5000 bytes; teto 4000\)/); assert.match(por['nome ruim!'].motivo, /nome da pasta fora do padrão/);
  assert.equal(por.delta.arquivos, 2, 'SKILL.md de subpasta pertence à habilidade de cima'); assert.match(por.eco.motivo, /catálogo desta máquina, mais antiga/); assert.match(por.foxtrot.motivo, /mesmo SKILL\.md/);
  assert.equal(p.ignorados, 1); assert.deepEqual(p.totais, { nova: 2, invalida: 3, mais_nova: 1, ja_existe: 1 }); assert.deepEqual(arvore(m.dados), [], 'a prévia não grava nada');
  for (const ruim of [{}, { pasta: 'relativa' }, { pasta: path.join(m.d, 'nao-existe') }, { pasta: src, zip: src }, { pasta: path.join(src, 'solto.txt') }]) assert.equal((await pega(() => m.habilidades.previa(ruim))).status, 400);
  const vazia = path.join(m.d, 'vazia'); fs.mkdirSync(vazia); assert.match((await pega(() => m.habilidades.previa({ pasta: vazia }))).message, /nenhuma pasta com um arquivo SKILL\.md/);
  fs.symlinkSync(src, path.join(m.d, 'atalho_para_origem')); assert.equal((await pega(() => m.habilidades.previa({ pasta: path.join(m.d, 'atalho_para_origem') }))).status, 400, 'a própria pasta não pode ser um link');
});

test('habilidades · carregar: entra desligada e não confiável, sem permissão de execução, com procedência; desfazer devolve a versão anterior', async () => {
  const m = mundo(), src = pastaDeHabilidades(m.d), H = m.habilidades, dest = path.join(m.dados, 'habilidades');
  const recusa = await pega(() => H.carregar({ pasta: src, escolhidos: ['alfa', 'com_link'] }));
  assert.equal(recusa.status, 409); assert.match(recusa.message, /com_link \(tem link simbólico/);
  const r1 = await confirma((c) => H.carregar(c), { pasta: src, escolhidos: ['alfa', 'delta'] });
  assert.deepEqual([r1.nomes, r1.desligadas, r1.confiaveis], [['alfa', 'delta'], true, false]);
  assert.deepEqual(arvore(dest).map((f) => path.relative(dest, f).split(path.sep).join('/')).sort(), ['alfa/SKILL.md', 'alfa/scripts/roda.sh', 'delta/SKILL.md', 'delta/sub/SKILL.md']);
  process.platform !== 'win32' && assert.equal(fs.statSync(path.join(dest, 'alfa/scripts/roda.sh')).mode & 0o777, 0o600, 'o script chega sem permissão de execução');
  assert.deepEqual(H.carregadas().map((h) => [h.nome, h.ligada, h.confiavel, h.carga]), [['alfa', false, false, r1.carga], ['delta', false, false, r1.carga]]);
  const pr = m.procedencia.de('habilidade', 'alfa'), v1 = fs.readFileSync(path.join(dest, 'alfa/SKILL.md'), 'utf8');
  assert.deepEqual(pr.origem, { tipo: 'caminho', valor: path.join(src, 'alfa') }); assert.equal(pr.sha256, H.previa({ pasta: src }).itens.find((i) => i.nome === 'alfa').sha256); assert.match(pr.historico[0].acao, /desligada, não confiável/);
  assert.equal(H.previa({ pasta: src }).itens.find((i) => i.nome === 'alfa').estado, 'ja_existe');
  // a origem muda: vira "mais nova"; carregar de novo substitui e guarda a de antes
  fs.writeFileSync(path.join(src, 'alfa/SKILL.md'), skillMd('Alfa de verdade', 'versão dois')); fs.utimesSync(path.join(src, 'alfa/SKILL.md'), new Date('2031-01-01'), new Date('2031-01-01'));
  assert.equal(H.previa({ pasta: src }).itens.find((i) => i.nome === 'alfa').estado, 'mais_nova');
  const r2 = await confirma((c) => H.carregar(c), { pasta: src, escolhidos: ['alfa'] });
  assert.match(fs.readFileSync(path.join(dest, 'alfa/SKILL.md'), 'utf8'), /versão dois/); assert.equal(m.procedencia.de('habilidade', 'alfa').historico.length, 2); assert.ok(m.procedencia.de('habilidade', 'alfa').historico[1].sha256_antes);
  const u2 = await confirma((c) => H.desfazer(c), { carga: r2.carga });
  assert.deepEqual(u2.voltou, ['alfa']); assert.equal(fs.readFileSync(path.join(dest, 'alfa/SKILL.md'), 'utf8'), v1, 'voltou a versão de antes da segunda carga'); assert.equal(H.carregadas().find((h) => h.nome === 'alfa').carga, r1.carga);
  // desfazer a primeira com uma habilidade mexida depois: a mexida fica e a resposta diz por quê
  fs.appendFileSync(path.join(dest, 'delta/SKILL.md'), '\nmexi por fora\n');
  const e = await pega(() => H.desfazer({ carga: r1.carga }));
  assert.match(e.extra.resumo, /NÃO volta: delta \(foi alterada depois da carga\)/); assert.match(e.extra.resumo, /Nada é apagado/);
  const u1 = await H.desfazer({ carga: r1.carga, confirmacao: clica(e.extra) });
  assert.deepEqual([u1.voltou, u1.nao_voltou], [['alfa'], [{ nome: 'delta', motivo: 'foi alterada depois da carga' }]]); assert.deepEqual(H.carregadas().map((h) => h.nome), ['delta']);
  assert.ok(fs.existsSync(path.join(m.dados, 'cargas', r1.carga, 'desfeito', 'alfa', 'SKILL.md')), 'o que saiu ficou guardado na pasta da carga'); assert.equal(m.procedencia.de('habilidade', 'alfa').presente, false);
  assert.equal((await pega(() => H.desfazer({ carga: r1.carga }))).status, 409);
});

test('habilidades · zip: carrega o que é são; caminho com ".." ou absoluto recusa o zip inteiro; link, arquivo grande e tamanho mentido invalidam o item', async () => {
  const m = mundo({ habilidades: { limites: { arquivoBytes: 4000 } } }), H = m.habilidades, z = (nome, entradas) => { const p = path.join(m.d, nome); fs.writeFileSync(p, zipDe(entradas)); return p; };
  const bom = z('pacote.zip', [{ nome: 'pacote/' }, { nome: 'pacote/um/SKILL.md', dados: skillMd('um', 'primeira'), deflate: true }, { nome: 'pacote/um/ref/nota.md', dados: 'nota' }, { nome: 'pacote/dois/SKILL.md', dados: skillMd('dois', 'segunda') },
    { nome: 'pacote/com_link/SKILL.md', dados: skillMd('com_link', 'x') }, { nome: 'pacote/com_link/atalho', dados: '../../../etc/passwd', modo: 0o120777 },
    { nome: 'pacote/grande/SKILL.md', dados: skillMd('grande', 'x') }, { nome: 'pacote/grande/bolo.bin', dados: 'x'.repeat(5000), deflate: true },
    { nome: 'pacote/mentira/SKILL.md', dados: skillMd('mentira', 'x') }, { nome: 'pacote/mentira/bomba.txt', dados: 'y'.repeat(60000), deflate: true, declarado: 12 }]);
  const p = H.previa({ zip: bom });
  assert.deepEqual(Object.fromEntries(p.itens.map((i) => [i.nome, i.estado])), { com_link: 'invalida', dois: 'nova', grande: 'invalida', mentira: 'invalida', um: 'nova' });
  const por = Object.fromEntries(p.itens.map((i) => [i.nome, i.motivo]));
  assert.match(por.com_link, /link simbólico/); assert.match(por.grande, /arquivo grande demais \(bolo\.bin, 5000 bytes/); assert.match(por.mentira, /não consegui descomprimir/);
  const r = await confirma((c) => H.carregar(c), { zip: bom, escolhidos: ['um', 'dois'] });
  assert.deepEqual(arvore(path.join(m.dados, 'habilidades')).map((f) => path.relative(m.dados, f).split(path.sep).join('/')).sort(), ['habilidades/dois/SKILL.md', 'habilidades/um/SKILL.md', 'habilidades/um/ref/nota.md']);
  assert.deepEqual(m.procedencia.de('habilidade', 'um').extra, { carga: r.carga, raiz_no_zip: 'pacote/um' }); assert.equal(m.procedencia.de('habilidade', 'um').origem.valor, bom);
  for (const [nome, entradas, re] of [['sobe.zip', [{ nome: 'ok/SKILL.md', dados: 'x' }, { nome: 'ok/../../fora/SKILL.md', dados: 'x' }], /caminho com "\.\." dentro do zip/], ['absoluto.zip', [{ nome: '/etc/cron.d/SKILL.md', dados: 'x' }], /caminho absoluto dentro do zip/],
    ['disco.zip', [{ nome: 'C:/Windows/SKILL.md', dados: 'x' }], /caminho absoluto/], ['barra.zip', [{ nome: 'a\\..\\SKILL.md', dados: 'x' }], /barra invertida/]]) {
    const e = await pega(() => H.previa({ zip: z(nome, entradas) })); assert.equal(e.status, 400, nome); assert.match(e.message, re);
    assert.equal((await pega(() => H.carregar({ zip: path.join(m.d, nome), escolhidos: ['ok'], confirmacao: 'x' }))).status, 400, 'carregar também recusa');
  }
  fs.writeFileSync(path.join(m.d, 'lixo.zip'), 'isto não é um zip de verdade, só tem o nome'); assert.match((await pega(() => H.previa({ zip: path.join(m.d, 'lixo.zip') }))).message, /zip recusado/);
  assert.deepEqual(arvore(m.d).filter((f) => !f.startsWith(m.dados + path.sep) && !f.endsWith('.zip') && !f.endsWith('claude.json')), [], 'nada foi escrito fora da pasta de dados (nenhum "fora/", nenhum caminho absoluto)');
  assert.ok(!fs.existsSync(path.join(m.dados, 'fora')) && !fs.existsSync(path.join(TMP, 'fora')));
});

test('origem na internet: nada é baixado; vira um pedido gravado para decisão', async () => {
  const m = mundo(), H = m.habilidades; redeChamada.length = 0;
  for (const corpo of [{ origem: 'https://usuario:senha@exemplo.test/pacote.zip' }, { zip: 'https://exemplo.test/outro.zip' }, { pasta: 'http://exemplo.test/pasta' }]) {
    const r = H.previa(corpo); assert.equal(r.pede_decisao, true); assert.equal(r.baixado, false); assert.equal(r.pedido.estado, 'aguarda decisão');
    assert.equal(H.carregar({ ...corpo, escolhidos: ['x'], confirmacao: 'x' }).pede_decisao, true, 'carregar também não baixa');
  }
  const pedidos = H.pedidos();
  assert.equal(pedidos.length, 6); assert.equal(pedidos[0].origem, 'https://exemplo.test/pacote.zip', 'usuário e senha do endereço não são guardados'); assert.ok(!fs.readFileSync(path.join(m.dados, 'pedidos_decisao.jsonl'), 'utf8').includes('senha'));
  assert.deepEqual(redeChamada, [], 'a rede não foi chamada'); assert.ok(!fs.existsSync(path.join(m.dados, 'habilidades')));
  assert.equal((await pega(() => H.previa({ origem: 'ftp://exemplo.test/x.zip' }))).status, 400);
});

// ---- procedência e verificar atualização ----------------------------------------------------------------------------------------
test('procedência: origem, versão, data, quem, sha256 e histórico; origem editável; o que já existia é lido do disco sem rede', async () => {
  const m = mundo(), P0 = m.procedencia;
  const a = P0.registrar({ tipo: 'habilidade', nome: 'alfa', origem: 'https://dono:segredo123@exemplo.test/repo.git', versao: '1.2.0', commit: 'a'.repeat(40), sha256: 'b'.repeat(64) });
  assert.deepEqual([a.origem, a.versao, a.commit, a.por, a.sha256, a.historico.length], [{ tipo: 'endereco', valor: 'https://exemplo.test/repo.git' }, '1.2.0', 'a'.repeat(40), 'dono (tela local)', 'b'.repeat(64), 1]); assert.match(a.entrada, /^2030-01-15T/);
  const b = P0.registrar({ tipo: 'habilidade', nome: 'alfa', sha256: 'c'.repeat(64), versao: '1.3.0', acao: 'atualização' });
  assert.deepEqual([b.origem.valor, b.versao, b.entrada, b.historico.length, b.historico[1].sha256_antes], ['https://exemplo.test/repo.git', '1.3.0', a.entrada, 2, 'b'.repeat(64)], 'a entrada não muda; a atualização vai para o histórico');
  const c = P0.editarOrigem({ tipo: 'habilidade', nome: 'alfa', origem: '/caminho/local/alfa' });
  assert.deepEqual([c.origem, c.historico[2].acao, c.historico[2].de.valor, c.historico[2].para.valor], [{ tipo: 'caminho', valor: path.normalize('/caminho/local/alfa') }, 'origem editada', 'https://exemplo.test/repo.git', path.normalize('/caminho/local/alfa')]);
  assert.deepEqual(P0.editarOrigem({ tipo: 'mcp', nome: 'antiga', origem: 'colado' }).origem, { tipo: 'colado', valor: 'colado à mão' }, 'item que já existia ganha registro ao editar');
  assert.deepEqual(P0.resumo('habilidade', 'nunca-vista'), { registrada: false, origem: SEM_ORIGEM, tipo_origem: null, entrada: null, sha256: null });
  for (const ruim of ['javascript:alert(1)', 'relativo/sem/barra', 'x'.repeat(600), 'linha\nquebrada', { valor: 5 }]) assert.throws(() => normalizarOrigem(ruim), (e) => e.status === 400);
  assert.equal(normalizarOrigem(null), null); process.platform !== 'win32' && assert.equal(fs.statSync(P0.arquivo).mode & 0o777, 0o600); assert.ok(!fs.readFileSync(P0.arquivo, 'utf8').includes('segredo123'));
  for (const [tipo, nome] of [['../x', 'a'], ['habilidade', '../../etc'], ['habilidade', '']]) assert.throws(() => P0.de(tipo, nome), (e) => e.status === 400);
  // um repositório de mentira em volta do item: commit e endereço saem dos arquivos de .git, sem rodar o git e sem a credencial do endereço
  const repo = path.join(m.d, 'repo'), commit = 'd'.repeat(40); fs.mkdirSync(path.join(repo, '.git/refs/heads'), { recursive: true }); fs.mkdirSync(path.join(repo, 'skills/beta'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.git/HEAD'), 'ref: refs/heads/main\n'); fs.writeFileSync(path.join(repo, '.git/refs/heads/main'), `${commit}\n`);
  fs.writeFileSync(path.join(repo, '.git/config'), '[core]\n\tbare = false\n[remote "origin"]\n\turl = https://dono:ghp_abcdefghijklmnopqrstuvwx@exemplo.test/time/arsenal.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n');
  fs.writeFileSync(path.join(repo, 'skills/beta/SKILL.md'), skillMd('beta', 'do repositório'));
  const dv = P0.derivar(path.join(repo, 'skills/beta/SKILL.md'));
  assert.deepEqual([dv.derivada, dv.commit, dv.ramo, dv.origem, dv.sha256], [true, commit, 'main', { tipo: 'endereco', valor: 'https://exemplo.test/time/arsenal.git' }, sha(fs.readFileSync(path.join(repo, 'skills/beta/SKILL.md')))]);
  assert.match(dv.origem_texto, /lida do repositório em disco, não confirmada/); assert.match(dv.entrada_fonte, /data de modificação/); assert.ok(!JSON.stringify(dv).includes('ghp_'));
  fs.writeFileSync(path.join(repo, '.git/HEAD'), `${'e'.repeat(40)}\n`); assert.equal(gitDe(path.join(repo, 'skills'), { agora: Date.now() + 120e3 }).commit, 'e'.repeat(40), 'cabeça solta');
  const solto = path.join(m.d, 'solto.md'); fs.writeFileSync(solto, 'x');
  assert.deepEqual([P0.derivar(solto).origem, P0.derivar(solto).origem_texto, P0.derivar(solto).commit], [null, SEM_ORIGEM, null]); assert.equal(P0.derivar(path.join(m.d, 'nao-existe')).existe, false);
});

function comTudo(extra = {}) {
  const m = mundo(extra), indice = path.join(m.d, 'INDICE.tsv');
  const linhas = ['#TYPE\tNAME\tSCOPE\tCATEGORY\tDESC\tPATH', ...Array.from({ length: 6000 }, (_, i) => {
    const tipo = i % 20 === 0 ? 'agent' : i % 33 === 0 ? 'command' : 'skill', escopo = i % 10 === 0 ? 'local-claude' : i % 7 === 0 ? 'external' : 'arsenal-teste';
    return `${tipo}\titem-${String(i).padStart(4, '0')}\t${escopo}\tcat${i % 5}\tDescrição do item ${i}${i % 500 === 0 ? ' especial planilha' : ''}\t${path.join(m.d, 'acervo', `item-${i}`, 'SKILL.md')}`;
  })];
  fs.writeFileSync(indice, linhas.join('\n') + '\n');
  const conexoes = () => [...Object.keys(JSON.parse(fs.readFileSync(m.claude, 'utf8')).mcpServers).map((nome) => ({ nome, ligada: true, linha: null })), ...Object.entries(tentaJson(m.desligadas)).map(([nome, d]) => ({ nome, ligada: false, linha: `programa ${d.pedido.comando ?? d.pedido.url}`, pedido: d.pedido }))];
  const pz = criarPersonalizar({ indice, procedencia: m.procedencia, habilidades: m.habilidades, cargaMcp: m.cargaMcp, conexoes, casa: m.d });
  return { ...m, indice, pz };
}
const tentaJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return {}; } };

test('verificar atualização: origem local compara direto e devolve a diferença; origem na internet pede decisão sem tocar a rede', async () => {
  const m = comTudo(), src = pastaDeHabilidades(m.d); redeChamada.length = 0;
  await confirma((c) => m.habilidades.carregar(c), { pasta: src, escolhidos: ['alfa', 'delta'] });
  const igual = m.pz.verificar({ tipo: 'skill', nome: 'alfa' });
  assert.deepEqual([igual.verificado, igual.igual, igual.tem_atualizacao, igual.alterados, igual.novos_na_origem, igual.so_aqui], [true, true, false, [], [], []]); assert.equal(igual.sha256_aqui, igual.sha256_na_origem);
  fs.writeFileSync(path.join(src, 'alfa/SKILL.md'), skillMd('Alfa de verdade', 'Faz a tarefa alfa.', 'Faça a coisa.\nE mais esta linha.')); fs.writeFileSync(path.join(src, 'alfa/novo.md'), 'novo'); fs.rmSync(path.join(src, 'alfa/scripts/roda.sh'));
  const dif = m.pz.verificar({ tipo: 'habilidade', nome: 'alfa' });
  assert.deepEqual([dif.verificado, dif.igual, dif.tem_atualizacao, dif.novos_na_origem, dif.so_aqui], [true, false, true, ['novo.md'], ['scripts/roda.sh']]);
  assert.deepEqual(dif.alterados.map((a) => [a.arquivo, a.linhas_a_mais, a.linhas_a_menos]), [['SKILL.md', 2, 1]]); assert.notEqual(dif.sha256_aqui, dif.sha256_na_origem); assert.match(dif.feito, /há diferença/);
  assert.match(fs.readFileSync(path.join(m.dados, 'habilidades/alfa/SKILL.md'), 'utf8'), /token=segredoqualquer123/, 'verificar não altera o que está carregado');
  fs.renameSync(path.join(src, 'grupo', 'delta'), path.join(src, 'grupo', 'delta_mudou_de_lugar'));
  assert.deepEqual((({ verificado, motivo }) => [verificado, /não está mais lá/.test(motivo)])(m.pz.verificar({ tipo: 'habilidade', nome: 'delta' })), [false, true]);
  // origem na internet: grava o pedido, não acessa a rede
  m.pz.editarOrigem({ tipo: 'habilidade', nome: 'alfa', origem: 'https://exemplo.test/repo/alfa' });
  const net = m.pz.verificar({ tipo: 'habilidade', nome: 'alfa' });
  assert.deepEqual([net.pede_decisao, net.baixado, net.verificado, net.pedido.origem], [true, false, false, 'https://exemplo.test/repo/alfa']); assert.match(net.feito, /a rede NÃO foi acessada/);
  assert.equal(m.habilidades.pedidos().length, 1); assert.deepEqual(redeChamada, []);
  // sem origem, colado, e conexão MCP vinda de arquivo
  assert.equal((await pega(() => m.pz.verificar({ tipo: 'skill', nome: 'item-0010' }))).status, 409);
  const cfg = path.join(m.d, 'cfg.json'); fs.writeFileSync(cfg, JSON.stringify(BLOCO()));
  await confirma((c) => m.cargaMcp.carregar(c), { arquivo: cfg, escolhidos: ['nova_local'] }); await confirma((c) => m.cargaMcp.carregar(c), { bloco: JSON.stringify(BLOCO()), escolhidos: ['nova_remota'] });
  assert.equal(m.pz.verificar({ tipo: 'mcp', nome: 'nova_local' }).igual, true); assert.equal(m.pz.verificar({ tipo: 'mcp', nome: 'nova_remota' }).motivo, 'colado à mão: não há de onde comparar');
  const b = BLOCO(); b.mcpServers.nova_local.args = ['-y', 'servidor-de-teste@2']; fs.writeFileSync(cfg, JSON.stringify(b));
  const mv = m.pz.verificar({ tipo: 'mcp', nome: 'nova_local' });
  assert.deepEqual([mv.verificado, mv.igual, mv.tem_atualizacao], [true, false, true]); assert.match(mv.na_origem, /servidor-de-teste@2/); assert.ok(!JSON.stringify(mv).includes(SEGREDO));
});

test('listagem para a tela: Suas × Descobrir, por tipo, busca, filtro e paginação, com o catálogo inteiro (6.000 itens) e o tempo medido', async () => {
  const m = comTudo(), src = pastaDeHabilidades(m.d);
  await confirma((c) => m.habilidades.carregar(c), { pasta: src, escolhidos: ['alfa'] }); await confirma((c) => m.cargaMcp.carregar(c), { bloco: JSON.stringify(BLOCO()), escolhidos: ['nova_local'] });
  const suas = m.pz.lista({}), desc = m.pz.lista({ aba: 'descobrir' });
  assert.deepEqual(suas.total_geral, { suas: 600 + 4, descobrir: 5400 }); assert.equal(suas.total, 604); assert.equal(desc.total, 5400);
  assert.deepEqual(suas.itens.slice(0, 4).map((i) => [i.tipo, i.nome, i.estado]), [['mcp', 'existente', 'ligada'], ['mcp', 'igual', 'ligada'], ['mcp', 'nova_local', 'desligada'], ['skill', 'alfa', 'desligada']], 'conexões e habilidades do app vêm antes do índice');
  assert.deepEqual([suas.pagina, suas.paginas, suas.por, suas.itens.length], [1, 13, 50, 50]); assert.equal(suas.itens[3].confiavel, false); assert.equal(suas.itens[3].procedencia.registrada, true); assert.equal(suas.itens[5].procedencia.origem, SEM_ORIGEM);
  assert.ok(suas.itens.every((i) => !('baixo' in i))); assert.match(suas.itens[4].caminho, /^~[\\/]acervo[\\/]/, 'o caminho sai relativo à casa');
  assert.ok(desc.por_tipo.command > 0 && desc.por_tipo.skill > 0); assert.equal(m.pz.lista({ aba: 'descobrir', tipo: 'command' }).achados, desc.por_tipo.command); assert.equal(Object.values(desc.por_tipo).reduce((a, b) => a + b, 0), 5400);
  assert.ok(m.pz.lista({ aba: 'descobrir', tipo: 'command' }).itens.every((i) => i.tipo === 'command' && i.aba === 'descobrir'));
  assert.deepEqual(m.pz.lista({ q: 'ESPECIAL planilha' }).itens.map((i) => i.nome), Array.from({ length: 12 }, (_, i) => `item-${String(i * 500).padStart(4, '0')}`), 'busca por dois termos, sem diferenciar maiúscula');
  assert.equal(m.pz.lista({ aba: 'descobrir', q: 'especial' }).achados, 0, 'a busca vale dentro da aba');
  const ult = m.pz.lista({ aba: 'descobrir', por: '200', pagina: '27' }); assert.deepEqual([ult.pagina, ult.paginas, ult.itens.length], [27, 27, 200]); assert.equal(m.pz.lista({ aba: 'descobrir', por: '9999', pagina: '999' }).pagina, 27, 'página e tamanho fora do limite são ajustados');
  assert.deepEqual(m.pz.lista({ filtro: 'desligadas' }).itens.map((i) => i.nome), ['nova_local', 'alfa']); assert.deepEqual(m.pz.lista({ filtro: 'ligadas' }).itens.map((i) => i.nome), ['existente', 'igual']);
  assert.deepEqual(m.pz.lista({ filtro: 'nao_confiaveis' }).itens.map((i) => i.nome), ['alfa']); assert.deepEqual(m.pz.lista({ filtro: 'com_origem' }).itens.map((i) => i.nome), ['nova_local', 'alfa']); assert.equal(m.pz.lista({ filtro: 'sem_origem' }).achados, 602);
  for (const ruim of [{ aba: 'outra' }, { tipo: '../x' }, { q: 'x'.repeat(101) }, { filtro: 'tudo' }]) assert.equal((await pega(() => m.pz.lista(ruim))).status, 400);
  // tempo: a consulta mais cara (busca sem resultado em toda a aba Descobrir) e a primeira página, depois de aquecido
  const tempos = Array.from({ length: 20 }, () => [m.pz.lista({ aba: 'descobrir' }).ms, m.pz.lista({ aba: 'descobrir', q: 'termo que não existe em lugar nenhum' }).ms]);
  const med = (k) => tempos.map((x) => x[k]).sort((a, b) => a - b)[10];
  console.log(`# listagem com 6.000 itens de mentira: primeira página ${med(0)} ms, busca que varre tudo ${med(1)} ms (mediana de 20, no servidor)`);
  assert.ok(med(0) < 250 && med(1) < 250, 'a listagem do catálogo inteiro responde em menos de 250 ms');
  // ficha de procedência
  const f1 = m.pz.procedenciaDe({ tipo: 'skill', nome: 'alfa' }); assert.deepEqual([f1.registrada, f1.origem.tipo, f1.editavel, f1.do_disco.existe], [true, 'caminho', true, true]);
  const f2 = m.pz.procedenciaDe({ tipo: 'skill', nome: 'item-0011' }); assert.deepEqual([f2.registrada, f2.origem_texto, f2.existe], [false, SEM_ORIGEM, false]);
  assert.equal((await pega(() => m.pz.procedenciaDe({ tipo: 'skill', nome: 'nao-existe' }))).status, 404);
});

test('rotas: leitura responde, escrita sem token é recusada, e o registro de escritas não leva segredo do bloco', async () => {
  const m = comTudo(), registro = [], hosts = new Set(), token = 'k'.repeat(64), rot = criarRoteador({ token, hosts, registro: (l) => registro.push(l) });
  registrar(rot, { personalizar: m.pz, cargaMcp: m.cargaMcp, habilidades: m.habilidades });
  const srv = http.createServer((q, r) => rot.atende(q, r).then((ok) => { if (!ok) { r.writeHead(404); r.end(); } })); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${srv.address().port}`; hosts.add(`127.0.0.1:${srv.address().port}`);
  const real = http.request, pede = (rota, corpo, tk = token) => new Promise((ok, erro) => { // http direto: o `fetch` global está trocado neste arquivo
    const dados = corpo === undefined ? null : JSON.stringify(corpo), q = real(base + P + rota, { method: dados ? 'POST' : 'GET', headers: dados ? { 'content-type': 'application/json', origin: base, ...(tk ? { 'x-koema-token': tk } : {}) } : (tk ? { 'x-koema-token': tk } : {}) },
      (r) => { let t = ''; r.on('data', (x) => { t += x; }); r.on('end', () => ok({ status: r.statusCode, dado: JSON.parse(t) })); }); q.on('error', erro); q.end(dados ?? undefined); });
  try {
    for (const rota of ['/lista', '/lista?aba=descobrir&tipo=skill&q=item&pagina=2&por=10', '/procedencia?tipo=skill&nome=item-0010', '/pedidos', '/habilidades/carregadas']) assert.equal((await pede(rota)).status, 200, rota);
    assert.equal((await pede('/lista?aba=descobrir&pagina=2&por=10')).dado.itens.length, 10);
    const bloco = JSON.stringify(BLOCO());
    for (const rota of ['/mcp/previa', '/mcp/carregar', '/mcp/desfazer', '/habilidades/previa', '/habilidades/carregar', '/habilidades/desfazer', '/procedencia/origem', '/verificar']) assert.equal((await pede(rota, { bloco }, null)).status, 403, `${rota} sem token`);
    assert.ok(!fs.existsSync(m.desligadas), 'a recusa não gravou nada');
    const pv = await pede('/mcp/previa', { bloco }); assert.equal(pv.status, 200); assert.equal(pv.dado.totais.nova, 2);
    const c1 = await pede('/mcp/carregar', { bloco, escolhidos: ['nova_local', 'nova_remota'] }); assert.equal(c1.status, 428);
    assert.equal((await pede('/mcp/carregar', { bloco, escolhidos: ['nova_local', 'nova_remota'], confirmacao: c1.dado.resumo })).status, 428, 'Onda 18e: o eco do resumo não confirma');
    const c2 = await pede('/mcp/carregar', { bloco, escolhidos: ['nova_local', 'nova_remota'], confirmacao: clica(c1.dado) }); assert.equal(c2.status, 200, JSON.stringify(c2.dado));
    const ruim = await pede('/mcp/carregar', { bloco, escolhidos: ['token_no_endereco'] }); assert.equal(ruim.status, 409);
    assert.equal((await pede('/procedencia/origem', { tipo: 'skill', nome: 'item-0010', origem: '/um/caminho/local' })).status, 200);
    assert.equal((await pede('/habilidades/previa', { origem: 'https://exemplo.test/pacote.zip' })).dado.pede_decisao, true);
    const tudo = JSON.stringify([registro, pv.dado, c1.dado, c2.dado, ruim.dado]);
    assert.ok(!tudo.includes(SEGREDO) && !tudo.includes(TOKEN_URL) && !tudo.includes('alfa'), 'nem resposta nem registro de escritas levam segredo do bloco');
    assert.ok(registro.some((l) => l.rota === `${P}/mcp/carregar` && l.status === 200 && /todas desligadas/.test(l.feito)));
  } finally { srv.closeAllConnections(); srv.close(); }
});
