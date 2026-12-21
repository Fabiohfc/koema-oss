// D503 · motor de assinatura, lado do servidor. Rodar: node --test teste/assinaturas_teste.mjs
// EXECUTOR SIMULADO: os "programas de assinatura" são um script falso criado em pasta temporária. Nenhum programa real é
// chamado, nada vai para a nuvem, nenhuma credencial é lida. A pasta temporária é removida no fim.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { fabricaFalso } from './_programa_falso.mjs';
import { criarAssinaturas, trava, montar, RECUSA_CONFIDENCIAL } from '../servidor/assinaturas/assinaturas.mjs';
import { FAMILIAS, LANCADOR, FORA, FALTA_LOGIN, SISTEMA } from '../servidor/assinaturas/tabela.mjs';
import { proporAssinatura } from '../servidor/assinaturas/automatico.mjs';
import { registrar, P } from '../servidor/assinaturas/rotas.mjs';
import { LANCADORES } from '../servidor/onda2/terminal.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const TMP = fs.mkdtempSync(path.join(process.env.ASSINATURAS_TESTE_TMP || os.tmpdir(), 'assinaturas-teste-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

// ---- o programa falso -------------------------------------------------------------------------------------------------
// Lê `<ele>.modo` (JSON) para saber o que fazer e grava em `<ele>.visto.json` o que recebeu: argumentos, ambiente, pasta, entrada.
const FALSO = `const fs = require('fs'), cp = require('child_process');
const eu = __filename, args = process.argv.slice(2);
if (args[0] === '--neto-dorme') setTimeout(() => {}, 60000); else {
const modo = JSON.parse(fs.readFileSync(eu + '.modo', 'utf8'));
if (['auth status', 'login status'].includes(args.join(' '))) {
  fs.appendFileSync(eu + '.estado.log', JSON.stringify({ env: Object.keys(process.env), cwd: process.cwd() }) + '\\n');
  if (args[0] === 'auth') process.stdout.write(JSON.stringify({ loggedIn: modo.logado !== false, email: 'dono@exemplo.test' }));
  else process.stdout.write(modo.logado === false ? 'Not logged in\\n' : 'Logged in using ChatGPT\\n');
  process.exit(modo.logado === false && args[0] === 'login' ? 1 : 0);
}
let entrada = '';
process.stdin.on('data', (d) => { entrada += d; });
process.stdin.on('end', async () => {
  const visto = { args, env: process.env, cwd: process.cwd(), na_pasta: fs.readdirSync('.'), entrada, pid: process.pid };
  const iArq = args.indexOf('--system-prompt-file'); if (iArq >= 0) visto.sistema_arquivo = fs.readFileSync(args[iArq + 1], 'utf8');
  if (modo.neto) { const neto = cp.spawn(...(process.platform === 'win32' ? [process.execPath, ['--neto-dorme']] : ['sleep', ['60']]), { stdio: modo.herda ? ['ignore', 'inherit', 'inherit'] : 'ignore' }); neto.unref(); visto.neto = neto.pid; } // unref: o falso pode sair e deixar o neto para trás
  if (modo.teimoso) process.on('SIGTERM', () => {});
  fs.writeFileSync(eu + '.visto.json', JSON.stringify(visto));
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const parte of modo.saida || []) { process.stdout.write(parte); await espera(modo.pausa || 0); }
  if (modo.gigante) process.stdout.write((modo.letra || 'x').repeat(modo.gigante));
  if (modo.stderr) process.stderr.write(modo.stderr);
  if (modo.dorme) await espera(60000);
  process.exitCode = modo.codigo || 0;
});
}
`;
let n = 0;
const gravaFalso = await fabricaFalso(FALSO); // POSIX: script com #!node; Windows: .exe de verdade (o app só roda .exe, sem shell)
function falso(modo = {}) {
  const bin = gravaFalso(path.join(TMP, `falso-${++n}`));
  fs.writeFileSync(`${bin}.modo`, JSON.stringify(modo));
  return bin;
}
const visto = (bin) => JSON.parse(fs.readFileSync(`${bin}.visto.json`, 'utf8'));
const rodou = (bin) => fs.existsSync(`${bin}.visto.json`);
const vivo = (pid) => { try { process.kill(pid, 0); } catch { return false; } if (process.platform === 'win32') return true; /* Windows: sem zumbi nem /proc */ if (!fs.existsSync('/proc')) { /* macOS: estado pelo ps */ const r = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }); return r.status === 0 && !!r.stdout.trim() && !r.stdout.trim().startsWith('Z'); } try { return fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0] !== 'Z'; } catch { return false; } };
const ate = async (fn, ms = 4000) => { const fim = Date.now() + ms; while (Date.now() < fim) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; };
const recusada = async (fn, status, re) => { await assert.rejects(async () => fn(), (e) => { assert.equal(e.status, status, e.message); if (re) assert.match(e.message, re); return true; }); };
const linhaJson = (...ev) => ev.map((e) => JSON.stringify(e) + '\n').join('');
const delta = (text) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });

// Um mundo de teste: lançadores falsos com os ids de verdade, para exercitar a tabela real de argumentos.
function mundo(modos = {}, extra = {}) {
  const bins = Object.fromEntries(Object.entries({ claude: {}, 'claude-8': {}, 'claude-local': {}, codex: {}, gemini: {}, hermes: {}, opencode: {}, 'claude-p': {}, ...modos }).map(([id, m]) => [id, falso(m)]));
  const lancadores = [{ id: 'shell', nome: 'Shell', bin: '/bin/bash' }, ...Object.entries(bins).map(([id, bin]) => ({ id, nome: `Falso ${id}`, bin })), { id: 'dsh', nome: 'DeepSeek harness', bin: path.join(TMP, 'nao-existe') }];
  const registro = [], base = fs.mkdtempSync(path.join(TMP, 'base-'));
  const a = criarAssinaturas({ lancadores, base, registro: (l) => registro.push(l), graca: 200, ...extra });
  return { a, bins, registro, base };
}
const fala = (content) => [{ role: 'user', content }];

// ---- catálogo ---------------------------------------------------------------------------------------------------------
test('catálogo: só o instalado e suportado entra; o resto aparece com o motivo; nuvem é tudo menos claude-local', async () => {
  const { a } = mundo({ codex: { logado: false } });
  const c = await a.catalogo(), ids = c.assinaturas.map((x) => x.id);
  assert.equal(c.grupo, 'Assinaturas');
  assert.deepEqual(ids.sort(), ['claude', 'claude-8', 'claude-local', 'codex', 'gemini']);
  assert.ok(!ids.includes('dsh') && !c.nao_suportadas.some((x) => x.id === 'dsh'), 'lançador não instalado some do catálogo inteiro');
  assert.ok(!ids.includes('shell') && !c.nao_suportadas.some((x) => x.id === 'shell'), 'shell não é assinatura');
  assert.deepEqual(c.nao_suportadas.map((x) => x.id).sort(), ['claude-p', 'hermes', 'opencode']);
  for (const x of c.nao_suportadas) assert.ok(x.motivo.length > 20, 'não suportado diz o motivo');
  const por = Object.fromEntries(c.assinaturas.map((x) => [x.id, x]));
  assert.deepEqual(c.assinaturas.filter((x) => !x.nuvem).map((x) => x.id), ['claude-local']);
  assert.equal(por.claude.estado, 'conectado');
  assert.equal(por.codex.estado, 'precisa_entrar');
  assert.equal(por.gemini.estado, 'desconhecido'); assert.match(por.gemini.motivo, /subcomando de estado/);
  assert.equal(por['claude-local'].estado, 'desconhecido');
  assert.ok(!JSON.stringify(c).includes('dono@exemplo.test'), 'a saída do subcomando de estado (com e-mail) não vai para o catálogo');
});

test('catálogo: o subcomando de estado roda com ambiente limpo, fora da home, e a conversa marcada bloqueia a nuvem', async () => {
  const { a, bins, base } = mundo({}, { ambiente: { PATH: process.env.PATH, HOME: path.join(TMP, 'casa'),OPENAI_API_KEY: 'sk-segredoDeTeste0123456789', KOEMA_UI_TOKEN: 'tokendaponte' }, marcaDe: (c) => (c === 'c-bp' ? ['marca_bp'] : []) });
  const c = await a.catalogo({ conversa: 'c-bp' });
  const log = JSON.parse(fs.readFileSync(`${bins.claude}.estado.log`, 'utf8').trim().split('\n')[0]);
  assert.ok(!log.env.includes('OPENAI_API_KEY') && !log.env.includes('KOEMA_UI_TOKEN'));
  assert.equal(log.cwd, fs.realpathSync(base));
  for (const x of c.assinaturas) { assert.equal(x.bloqueada, x.nuvem, x.id); if (x.nuvem) assert.equal(x.bloqueio, RECUSA_CONFIDENCIAL); }
  assert.ok((await a.catalogo({ conversa: 'outra' })).assinaturas.every((x) => !x.bloqueada));
});

test('tabela: todo id é da lista do terminal, e o terminal não foi editado', () => {
  const ids = new Set(LANCADORES.map((l) => l.id));
  for (const id of [...Object.keys(LANCADOR), ...Object.keys(FORA)]) assert.ok(ids.has(id), `${id} não está em LANCADORES`);
  for (const l of LANCADORES) assert.ok(l.id === 'shell' || LANCADOR[l.id] || FORA[l.id], `${l.id} sem linha na tabela`);
  for (const m of Object.values(LANCADOR)) assert.ok(FAMILIAS[m.familia]);
  assert.deepEqual(Object.entries(LANCADOR).filter(([, m]) => m.local).map(([id]) => id), ['claude-local'], 'D502: só claude-local não é nuvem');
  const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(AQUI, '../servidor/onda2/terminal.mjs'))).digest('hex');
  // onda28 (B5): anexar em modo escrita passou a exigir confirmação também para sessão do_app; hash revisado e atualizado de propósito (e de novo com o passe por sessão).
  // D626 (18/11): frentes do koema-sessao entram na lista e anexam SÓ em leitura (`frentes`, `tmuxF`); revisado e atualizado de propósito.
  // D645 (18/11): `empurrar` (frase fixa + Enter, só em frente, com cartão); revisado e atualizado de propósito.
  // D680 (19/11): `escrever` (texto livre + Enter, só em frente) e `despachar` (abre frente nova com ordem escrita, nunca chama o koema-sessao de teste); revisado e atualizado de propósito.
  // 24/11: claudep, codex-kotas, koema-gemini e kimi entram na lista (contas já configuradas na máquina); revisado e atualizado de propósito.
  // D773 (26/11): `escreverTodas` (o mesmo `escrever`, em todas as frentes de uma vez, lista no cartão); revisado e atualizado de propósito.
  // r21 (30/11): D903 do mainline: FRASES (lista fechada no servidor, 1 argumento sem shell); diff revisado na mescla; pin atualizado de propósito.
  // D1067 (11/12): compatibilidade tk64 + tk legado; diff e controles de autorização revisados.
  // D1058 (11/12): o terminal tmux recebe KOEMA_ESTUDIO_SESSION_FILE e KOEMA_ESTUDIO_URL por sessão; diff revisado.
  // 12/12: mescla D1067 + D1058 no enxame-integra; pin do arquivo mesclado, atualizado de propósito.
  assert.ok(sha.startsWith('3e73419f4424c0bd'), `terminal.mjs mudou (${sha.slice(0, 16)})`);
});

// ---- trava de confidencialidade ---------------------------------------------------------------------------------------
test('trava: critério do escolher.mjs sobre a frente e todas as mensagens; a marca só sobe', () => {
  assert.deepEqual(trava({ mensagens: fala('bom dia, como vai?') }), { confidencial: false, tipos: [] });
  for (const t of ['resumo do BP por favor', 'o Business Plan de 2027', 'BUSINESS PLAN', 'meu Plano de Negócios', 'cpf 123.456.789-09', 'pergunte ao Fulano'])
    assert.equal(trava({ mensagens: fala(t) }).confidencial, true, t);
  assert.equal(trava({ mensagens: fala('oi'), frente: '02 BP' }).confidencial, true, 'frente que cita BP');
  assert.equal(trava({ mensagens: [{ role: 'user', content: 'veja o BP' }, { role: 'assistant', content: 'ok' }, { role: 'user', content: 'e agora?' }] }).confidencial, true, 'mensagem antiga também conta');
  assert.deepEqual(trava({ mensagens: fala('oi') }, ['marca_bp']).tipos, ['marca_bp'], 'marca que a conversa já tem no servidor');
  assert.equal(trava({ mensagens: fala('oi'), confidencial: true }).confidencial, true);
  assert.equal(trava({ mensagens: fala('veja o BP'), confidencial: false }).confidencial, true, 'a tela não desmarca');
  assert.equal(trava({ mensagens: fala('subproduto e bpm') }).confidencial, false, 'BP dentro de outra palavra não marca');
});

test('trava: confidencial é recusado para nuvem com o id mandado direto; local passa', async () => {
  const { a, bins, registro } = mundo({}, { marcaDe: (c) => (c === 'c-marcada' ? ['origem_whatsapp'] : []) });
  const casos = [
    { assinatura: 'claude', mensagens: fala('ajuste o BP') },
    { assinatura: 'codex', mensagens: fala('revise o Business Plan') },
    { assinatura: 'gemini', mensagens: fala('oi'), frente: 'BP Plataforma' },
    { assinatura: 'claude-8', mensagens: fala('oi'), conversa: 'c-marcada' },
    { assinatura: 'claude', mensagens: fala('oi'), confidencial: true },
    { assinatura: 'codex', mensagens: fala('o BP'), confidencial: false },
  ];
  for (const c of casos) await recusada(() => a.conversar(c), 403, /confidencial: só modelo local/);
  for (const id of ['claude', 'claude-8', 'codex', 'gemini']) assert.equal(rodou(bins[id]), false, `${id} não pode ter sido chamado`);
  assert.equal(registro.filter((l) => l.desfecho === 'recusa_confidencial').length, casos.length);
  const r = await a.conversar({ assinatura: 'claude-local', mensagens: fala('ajuste o BP') }); await r.terminou;
  assert.equal(r.nuvem, false); assert.equal(rodou(bins['claude-local']), true, 'o modelo local atende conversa confidencial');
});

// ---- executor ---------------------------------------------------------------------------------------------------------
test('sem shell: metacaractere e texto com cara de opção chegam como um argumento só, e nada é executado', async () => {
  const { a, bins } = mundo({ gemini: { saida: ['ok'] } });
  const marca = path.join(TMP, 'FURADO');
  const texto = `oi"; touch ${marca}-1; $(touch ${marca}-2) \`touch ${marca}-3\` | tee ${marca}-4 & > ${marca}-5 \n --yolo '$HOME'`;
  const r = await a.conversar({ assinatura: 'gemini', mensagens: fala(texto) }); await r.terminou;
  const v = visto(bins.gemini);
  assert.equal(v.args[0], `--prompt=${texto}`); assert.equal(v.args.length, FAMILIAS.gemini.args('x').length);
  for (let i = 1; i <= 5; i++) assert.equal(fs.existsSync(`${marca}-${i}`), false, `metacaractere virou comando (${i})`);
  const h = await a.conversar({ assinatura: 'gemini', mensagens: fala('--yolo -s x') }); await h.terminou;
  assert.equal(visto(bins.gemini).args[0], '--prompt=--yolo -s x', 'texto começando com hífen fica colado à opção');
  assert.ok(!visto(bins.gemini).args.includes('--yolo'));
});

test('entrada padrão: Claude e Codex recebem o texto pela entrada, nunca nos argumentos; a tabela de argumentos é a conferida', async () => {
  const { a, bins } = mundo({ claude: { saida: [linhaJson(delta('ok'))] }, codex: { saida: ['ok'] } });
  const texto = 'segredo-do-texto $(rm -rf /) ; ls';
  for (const id of ['claude', 'codex']) { const r = await a.conversar({ assinatura: id, mensagens: fala(texto) }); await r.terminou; }
  const c = visto(bins.claude), x = visto(bins.codex);
  assert.equal(c.entrada, texto); assert.equal(x.entrada, texto);
  assert.ok(!c.args.join(' ').includes('segredo-do-texto') && !x.args.join(' ').includes('segredo-do-texto'));
  assert.deepEqual(c.args, ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--input-format', 'text', '--tools', '', '--strict-mcp-config',
    '--setting-sources', 'project', '--disable-slash-commands', '--no-session-persistence', '--system-prompt-file', c.args.at(-1)]);
  assert.equal(c.sistema_arquivo, SISTEMA, 'o sistema chega inteiro pelo arquivo');
  assert.deepEqual(x.args, ['exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '-s', 'read-only', '--color', 'never', '-']);
});

test('cancelar mata o filho e o neto, mesmo o que ignora o primeiro sinal', async () => {
  // `herda`: o neto segura a saída do programa; se só o filho morrer, o pedido nunca fecha
  for (const modo of [{ dorme: true, neto: true, saida: ['começo'] }, { dorme: true, neto: true, teimoso: true }, { dorme: true, neto: true, herda: true }]) {
    const { a, bins } = mundo({ codex: modo });
    const r = await a.conversar({ assinatura: 'codex', mensagens: fala('oi') });
    assert.ok(await ate(() => rodou(bins.codex)), 'o falso subiu');
    const v = visto(bins.codex);
    assert.ok(vivo(v.pid) && vivo(v.neto), 'filho e neto vivos antes de cancelar');
    assert.match(a.cancelar({ pedido: r.pedido }).feito, /cancelada/);
    const p = await r.terminou;
    assert.equal(p.estado, 'cancelada');
    assert.ok(await ate(() => !vivo(v.pid) && !vivo(v.neto)), `sobrou processo vivo (filho ${vivo(v.pid)}, neto ${vivo(v.neto)})`);
    const s = a.saida(r.pedido);
    assert.equal(s.acabou, true); assert.match(s.aviso, /cancelado/);
    await recusada(() => a.cancelar({ pedido: r.pedido }), 409);
  }
});

test('tempo limite: o programa que não termina é encerrado e a tela recebe o aviso', async () => {
  const { a, bins, registro } = mundo({ codex: { dorme: true, neto: true, saida: ['meia resposta'] } }, { tempoLimite: 400 });
  const r = await a.conversar({ assinatura: 'codex', mensagens: fala('oi') }), t0 = Date.now();
  const p = await r.terminou, v = visto(bins.codex);
  assert.equal(p.estado, 'tempo'); assert.ok(Date.now() - t0 < 3000);
  assert.ok(await ate(() => !vivo(v.pid) && !vivo(v.neto)), 'processo vivo depois do tempo limite');
  const s = a.saida(r.pedido);
  assert.equal(s.texto, 'meia resposta'); assert.match(s.aviso, /sem resposta completa em 0\.4 s/);
  assert.equal(registro.at(-1).desfecho, 'tempo');
});

test('prazo maior vale só para o pedido de criação, sem alterar o prazo normal', async () => {
  const { a } = mundo({ codex: { saida: ['resposta completa'], pausa: 700 } }, { tempoLimite: 200 });
  const longo = await a.conversar({ assinatura:'codex', mensagens:fala('criar'), tempoLimiteMs:2000 });
  assert.equal((await longo.terminou).estado,'fim');
  const normal = await a.conversar({ assinatura:'codex', mensagens:fala('conversar') });
  assert.equal((await normal.terminou).estado,'tempo');
});

test('teto de saída: resposta acima do teto é cortada com aviso e o programa é encerrado', async () => {
  const { a, bins } = mundo({ codex: { gigante: 300000, letra: 'é', dorme: true } }, { tetoSaida: 10000 });
  const r = await a.conversar({ assinatura: 'codex', mensagens: fala('oi') });
  const p = await r.terminou, s = a.saida(r.pedido);
  assert.equal(p.estado, 'cortada'); assert.match(s.aviso, /resposta cortada em 10 KiB/);
  assert.ok(Buffer.byteLength(s.texto) <= 10000 && Buffer.byteLength(s.texto) > 9990, `tamanho ${Buffer.byteLength(s.texto)}`);
  assert.ok(/^é+$/.test(s.texto), 'corte não deixa caractere partido');
  assert.ok(await ate(() => !vivo(visto(bins.codex).pid)), 'programa vivo depois do corte');
});

test('teto de entrada: conversa grande demais é recusada antes de rodar', async () => {
  const { a, bins } = mundo({}, { tetoEntrada: 1000 });
  await recusada(() => a.conversar({ assinatura: 'codex', mensagens: fala('a'.repeat(1001)) }), 413, /grande demais/);
  await recusada(() => a.conversar({ assinatura: 'codex', mensagens: fala('á'.repeat(600)) }), 413); // 1200 bytes em 600 caracteres
  assert.equal(rodou(bins.codex), false);
  const r = await a.conversar({ assinatura: 'codex', mensagens: fala('a'.repeat(1000)) }); await r.terminou;
  assert.equal(rodou(bins.codex), true);
});

test('teto de projeto só aumenta para conversa reconhecida e transporte stdin', async () => {
  const { a, bins } = mundo({ codex: { saida: ['ok'] } }, { tetoEntrada: 1000, tetoEntradaPorConversa: id => id === 'projeto-verificado' ? 200000 : null });
  await recusada(() => a.conversar({ assinatura: 'codex', conversa: 'outra', mensagens: fala('a'.repeat(1001)) }), 413, /grande demais/);
  const pedido = await a.conversar({ assinatura: 'codex', conversa: 'projeto-verificado', mensagens: fala('a'.repeat(160000)) });
  assert.equal((await pedido.terminou).estado, 'fim');
  assert.equal(visto(bins.codex).entrada.length, 160000);
  await recusada(() => a.conversar({ assinatura: 'gemini', conversa: 'projeto-verificado', mensagens: fala('a'.repeat(1001)) }), 413, /grande demais/);
});

test('segredo: não vai para o filho, nem para o registro, nem para a tela', async () => {
  const segredo = 'sk-segredoDeTeste0123456789abcdef', ambiente = { PATH: process.env.PATH, HOME: path.join(TMP, 'casa'),LANG: 'pt_BR.UTF-8',
    OPENAI_API_KEY: segredo, ANTHROPIC_AUTH_TOKEN: segredo, KOEMA_UI_TOKEN: segredo, GITHUB_TOKEN: segredo, SENHA_DO_BANCO: segredo, CLAUDE_CODE_SESSION_ID: 'sessao-da-ponte' };
  const { a, bins, registro } = mundo({ codex: { saida: ['resposta parcial'], stderr: `falha: token=${segredo} em uso`, codigo: 2 } }, { ambiente });
  const texto = 'texto-da-conversa-que-nao-vai-para-registro';
  const p = await (await a.conversar({ assinatura: 'codex', mensagens: fala(texto) })).terminou, v = visto(bins.codex);
  // O sistema injeta no filho variáveis que o pai não passou (libuv no Windows; __CF_USER_TEXT_ENCODING no macOS): fora da conta.
  const DO_SISTEMA = new Set(['HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'USERDOMAIN', 'USERNAME', 'USERPROFILE', 'WINDIR', '__CF_USER_TEXT_ENCODING']);
  assert.deepEqual(Object.keys(v.env).filter((k) => !['HOME', 'PATH', 'LANG', 'TERM', 'NO_COLOR'].includes(k) && !DO_SISTEMA.has(k.toUpperCase())), [], 'o filho só recebe a lista de permitidos');
  assert.ok(!JSON.stringify(v.env).includes(segredo));
  assert.equal(p.estado, 'erro');
  const tela = JSON.stringify(a.saida(p.id)), reg = JSON.stringify(registro);
  assert.ok(!tela.includes(segredo), 'segredo na mensagem de erro da tela'); assert.match(tela, /•••/);
  assert.ok(!reg.includes(segredo) && !reg.includes('sk-'), 'segredo no registro');
  assert.ok(!reg.includes(texto) && !reg.includes('resposta parcial') && !reg.includes('falha:'), 'texto, resposta ou saída de erro no registro');
  assert.deepEqual(Object.keys(registro.at(-1)).sort(), ['assinatura', 'desfecho', 'em', 'entrada_bytes', 'familia', 'ms', 'nuvem', 'pedido', 'saida_bytes']);
});

test('pasta de trabalho: própria, vazia, só do usuário, fora da home; base dentro da home é recusada', async () => {
  const { a, bins, base } = mundo({ codex: { saida: ['ok'] } });
  fs.mkdirSync(path.join(base, 'codex')); fs.writeFileSync(path.join(base, 'codex', 'sobra-de-antes.txt'), 'x');
  await (await a.conversar({ assinatura: 'codex', mensagens: fala('oi') })).terminou;
  const v = visto(bins.codex);
  assert.equal(path.dirname(v.cwd), fs.realpathSync(base)); assert.match(path.basename(v.cwd), /^codex-[0-9a-f]{12}$/, 'uma pasta própria por pedido'); assert.deepEqual(v.na_pasta, [], 'a pasta tem de estar vazia');
  assert.ok(!v.cwd.startsWith(os.homedir() + path.sep) && v.cwd !== os.homedir());
  assert.equal(fs.existsSync(v.cwd), false, 'a pasta é removida no fim');
  const n = mundo({ codex: { saida: ['ok'], neto: true } }); await (await n.a.conversar({ assinatura: 'codex', mensagens: fala('oi') })).terminou;
  // Windows: sem grupo de processo, o neto de um pai que já saiu fica fora da árvore do taskkill (precisaria de Job Object; limite
  // declarado em plataforma/processo.mjs). Lá o teste só limpa o neto; o corte com o pai VIVO (cancelar, tempo, teto) segue conferido.
  if (process.platform === 'win32') { try { process.kill(visto(n.bins.codex).neto); } catch { /* já saiu */ } }
  else assert.ok(await ate(() => !vivo(visto(n.bins.codex).neto), 2000), 'neto deixado para trás por programa que saiu normalmente');
  const casa = fs.mkdtempSync(path.join(TMP, 'casa-'));
  for (const b of [path.join(casa, 'dentro'), casa]) {
    const m = mundo({}, { home: casa, base: b });
    await recusada(() => m.a.conversar({ assinatura: 'codex', mensagens: fala('oi') }), 500, /não pode ficar na home/);
    assert.equal(rodou(m.bins.codex), false);
  }
  // Windows: sem bits de modo POSIX (chmod 0o755 não abre nada); a recusa por modo só existe no POSIX.
  if (process.platform === 'win32') return;
  const aberta = fs.mkdtempSync(path.join(TMP, 'aberta-')); fs.chmodSync(aberta, 0o755);
  await recusada(() => mundo({}, { base: aberta }).a.conversar({ assinatura: 'codex', mensagens: fala('oi') }), 500, /só do usuário/);
});

test('fluxo: o texto chega em pedaços, na ordem, e `saida` devolve só o que falta', async () => {
  const { a } = mundo({ claude: { pausa: 250, saida: [linhaJson({ type: 'system', subtype: 'init' }, delta('Olá')), linhaJson(delta(', mundo')), 'isto não é json\n' + linhaJson({ type: 'assistant', message: { content: [{ type: 'text', text: 'Olá, mundo' }] } }, { type: 'result', is_error: false, result: 'Olá, mundo' })] } });
  const partes = [], r = await a.conversar({ assinatura: 'claude', mensagens: fala('oi') }, { aoTexto: (t) => partes.push(t) });
  assert.ok(await ate(() => a.saida(r.pedido).texto === 'Olá'), 'primeiro pedaço antes do fim');
  const meio = a.saida(r.pedido); assert.equal(meio.acabou, false); assert.equal(meio.estado, 'andando');
  await r.terminou;
  const resto = a.saida(r.pedido, meio.proximo);
  assert.equal(resto.texto, ', mundo'); assert.equal(resto.acabou, true); assert.equal(resto.estado, 'fim');
  assert.deepEqual(partes, ['Olá', ', mundo'], 'sem repetir o texto da mensagem final');
  assert.equal(a.saida(r.pedido).texto, 'Olá, mundo');
});

test('fluxo do Claude: sem delta vale a mensagem; sem mensagem vale o resultado; erro do programa vira erro', async () => {
  const assistente = { type: 'assistant', message: { content: [{ type: 'text', text: 'da mensagem' }] } };
  for (const [saida, quer] of [[[linhaJson(assistente, { type: 'result', is_error: false, result: 'da mensagem' })], 'da mensagem'], [[linhaJson({ type: 'result', is_error: false, result: 'do resultado' })], 'do resultado'],
    [[JSON.stringify(delta('linha partida')).slice(0, 30), JSON.stringify(delta('linha partida')).slice(30) + '\n'], 'linha partida']]) {
    const { a } = mundo({ claude: { saida, pausa: 30 } }), p = await (await a.conversar({ assinatura: 'claude', mensagens: fala('oi') })).terminou;
    assert.equal(p.estado, 'fim'); assert.equal(a.saida(p.id).texto, quer);
  }
  const { a } = mundo({ claude: { saida: [linhaJson({ type: 'result', is_error: true, result: 'Credit balance is too low' })] } });
  const p = await (await a.conversar({ assinatura: 'claude', mensagens: fala('oi') })).terminou;
  assert.equal(p.estado, 'erro'); assert.match(a.saida(p.id).erro, /Credit balance is too low/);
});

test('precisa entrar: falha de login é classificada, vai para o catálogo e sai dele quando uma conversa funciona', async () => {
  const { a, bins, registro } = mundo({ gemini: { stderr: 'Error authenticating: IneligibleTierError: This client is no longer supported', codigo: 1 } });
  assert.equal((await a.catalogo()).assinaturas.find((x) => x.id === 'gemini').estado, 'desconhecido');
  const p = await (await a.conversar({ assinatura: 'gemini', mensagens: fala('oi') })).terminou, s = a.saida(p.id);
  assert.equal(s.estado, 'erro'); assert.equal(s.precisa_entrar, true); assert.match(s.erro, /precisa de login/);
  assert.match(s.erro, /O programa disse: Error authenticating: IneligibleTierError/, 'a primeira linha do programa ajuda a entender');
  assert.equal(registro.at(-1).desfecho, 'precisa_entrar');
  assert.equal((await a.catalogo()).assinaturas.find((x) => x.id === 'gemini').estado, 'precisa_entrar');
  fs.writeFileSync(`${bins.gemini}.modo`, JSON.stringify({ saida: ['ok'] }));
  await (await a.conversar({ assinatura: 'gemini', mensagens: fala('oi') })).terminou;
  assert.equal((await a.catalogo()).assinaturas.find((x) => x.id === 'gemini').estado, 'conectado');
  // Há programa que avisa pela saída normal e sai com código 2 (visto com o Hermes na chamada real de 12/11)
  const h = mundo({ gemini: { saida: ['⚠️ Hermes is not connected to any AI provider yet. Run `hermes model` to pick one.'], codigo: 2 } });
  const ph = await (await h.a.conversar({ assinatura: 'gemini', mensagens: fala('oi') })).terminou;
  assert.equal(h.a.saida(ph.id).precisa_entrar, true); assert.equal((await h.a.catalogo()).assinaturas.find((x) => x.id === 'gemini').estado, 'precisa_entrar');
  for (const t of ['Not logged in', 'Please run /login', 'Invalid API key', 'HTTP 401 Unauthorized', 'no Nous authentication found']) assert.match(t, FALTA_LOGIN);
  for (const t of ['rate limit exceeded', 'model overloaded', 'network unreachable']) assert.doesNotMatch(t, FALTA_LOGIN);
});

test('ativas (para a Sala): só o pedido em curso e o que terminou pedindo login; só metadado, nunca o texto', async () => {
  const { a } = mundo({ codex: { saida: ['resposta secreta'], dorme: true }, gemini: { stderr: 'Not logged in', codigo: 1 }, claude: { saida: [linhaJson({ type: 'result', result: 'ok' })] } });
  assert.deepEqual(a.ativas(), []);
  const r = await a.conversar({ assinatura: 'codex', mensagens: fala('pergunta secreta'), conversa: 's_0123456789abcdef' });
  assert.ok(await ate(() => a.saida(r.pedido).texto.length > 0));
  const [v] = a.ativas();
  assert.deepEqual(Object.keys(v).sort(), ['assinatura', 'conversa', 'estado', 'familia', 'fim', 'id', 'inicio', 'nome', 'nuvem']);
  assert.deepEqual({ id: v.id, assinatura: v.assinatura, familia: v.familia, nuvem: v.nuvem, estado: v.estado, fim: v.fim, conversa: v.conversa }, { id: r.pedido, assinatura: 'codex', familia: 'codex', nuvem: true, estado: 'andando', fim: null, conversa: 's_0123456789abcdef' });
  assert.doesNotMatch(JSON.stringify(a.ativas()), /secreta/);
  a.cancelar({ pedido: r.pedido }); await r.terminou;
  assert.deepEqual(a.ativas(), [], 'cancelado sai da lista');
  await (await a.conversar({ assinatura: 'claude', mensagens: fala('oi') })).terminou;
  assert.deepEqual(a.ativas(), [], 'terminado bem não fica na lista');
  await (await a.conversar({ assinatura: 'gemini', mensagens: fala('oi') })).terminou;
  assert.equal(a.ativas().length, 1); assert.equal(a.ativas()[0].precisa_entrar, true); assert.equal(a.ativas()[0].estado, 'erro');
  assert.doesNotMatch(JSON.stringify(a.ativas()), /Not logged in/, 'o erro do programa não sai por aqui');
});

test('pedidos: id fora do catálogo, não suportado, concorrência e mensagens inválidas', async () => {
  const { a, bins } = mundo({ codex: { dorme: true } });
  for (const id of ['opencode', 'hermes', 'claude-p', 'dsh', 'shell', 'nao-existe', '../claude', undefined, {}]) await recusada(() => a.conversar({ assinatura: id, mensagens: fala('oi') }), 404);
  assert.equal(rodou(bins.opencode), false); assert.equal(rodou(bins.hermes), false);
  for (const m of [[], 'texto', [{ role: 'system', content: 'x' }], [{ role: 'user', content: 5 }], [{ role: 'user', content: 'a\0b' }], [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'olá' }], fala('   ')])
    await recusada(() => a.conversar({ assinatura: 'gemini', mensagens: m }), 400);
  // Paralelo (07/12): a mesma assinatura atende várias conversas juntas, cada uma na sua pasta; o teto geral (3) segura a quarta.
  const rs = [await a.conversar({ assinatura: 'codex', mensagens: fala('oi') }), await a.conversar({ assinatura: 'codex', mensagens: fala('de novo') }), await a.conversar({ assinatura: 'codex', mensagens: fala('terceira') })];
  await recusada(() => a.conversar({ assinatura: 'codex', mensagens: fala('quarta') }), 409, /muitas conversas/);
  a.encerrarTudo(); for (const r of rs) assert.equal((await r.terminou).estado, 'cancelada');
  await recusada(() => a.saida('nao-existe'), 404);
  assert.equal(montar(fala('só isto')), 'só isto');
  assert.equal(montar([{ role: 'user', content: 'um' }, { role: 'assistant', content: 'dois' }, { role: 'user', content: 'três' }]),
    'Conversa até aqui. Responda só à última mensagem do usuário.\n\n[usuário]\num\n\n[assistente]\ndois\n\n[usuário]\ntrês');
});

test('fluxo assíncrono: pedaços na ordem; sinal abortado ou consumidor que desiste mata o programa; falha vira exceção', async () => {
  const { a } = mundo({ codex: { saida: ['um ', 'dois ', 'três'], pausa: 40 } });
  const partes = []; for await (const t of a.fluxo({ assinatura: 'codex', mensagens: fala('oi') })) partes.push(t);
  assert.equal(partes.join(''), 'um dois três'); assert.ok(partes.length >= 2, 'veio em mais de um pedaço');
  await assert.rejects(async () => { for await (const _ of a.fluxo({ assinatura: 'codex', mensagens: fala('o BP') })); }, (e) => e.status === 403);
  for (const como of ['sinal', 'desiste']) {
    const m = mundo({ codex: { saida: ['começo'], dorme: true, neto: true } }), ctl = new AbortController(), lidos = [];
    const consome = (async () => { for await (const t of m.a.fluxo({ assinatura: 'codex', mensagens: fala('oi') }, { sinal: ctl.signal })) { lidos.push(t); if (como === 'desiste') break; } })();
    assert.ok(await ate(() => lidos.length === 1));
    const v = visto(m.bins.codex);
    if (como === 'sinal') { ctl.abort(); await assert.rejects(consome, (e) => e.estado === 'cancelada'); } else await consome;
    assert.ok(await ate(() => !vivo(v.pid) && !vivo(v.neto)), `${como}: sobrou processo vivo`);
  }
  const f = mundo({ gemini: { stderr: 'Not logged in', codigo: 1 } });
  await assert.rejects(async () => { for await (const _ of f.a.fluxo({ assinatura: 'gemini', mensagens: fala('oi') })); }, (e) => e.precisa_entrar === true && /precisa de login/.test(e.message));
  const c = mundo({ codex: { gigante: 5000, dorme: true } }, { tetoSaida: 1000 }); let tudo = '';
  for await (const t of c.a.fluxo({ assinatura: 'codex', mensagens: fala('oi') })) tudo += t;
  assert.match(tudo, /^x{1000}\n\n\[resposta cortada em 1 KiB/);
});

// ---- rotas ------------------------------------------------------------------------------------------------------------
test('rotas: catálogo, conversar, saída em pedaços e cancelar; recusa confidencial pelo id direto na rota; escrita pede token', async () => {
  const { a, bins } = mundo({ codex: { saida: ['res', 'posta'], pausa: 60 }, gemini: { dorme: true } });
  const hosts = new Set(), token = 't'.repeat(32), rot = criarRoteador({ token, hosts });
  registrar(rot, a);
  assert.deepEqual(rot.rotas(), { leitura: [`${P}/catalogo`, `${P}/saida`, `${P}/pool`], escrita: [`${P}/conversar`, `${P}/cancelar`, `${P}/testar`] }); // pool: onda 18f (C7); testar: onda 23 (testar conexão da conta por programa)
  const srv = http.createServer(async (req, res) => { if (!(await rot.atende(req, res))) { res.writeHead(404); res.end(); } });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const h = `127.0.0.1:${srv.address().port}`; hosts.add(h);
  const pede = async (metodo, rota, corpo, tk = token) => {
    const r = await fetch(`http://${h}${rota}`, { method: metodo, headers: corpo ? { 'content-type': 'application/json', origin: `http://${h}`, 'x-koema-token': tk } : (tk ? { 'x-koema-token': tk } : {}), body: corpo ? JSON.stringify(corpo) : undefined });
    return { status: r.status, j: await r.json() };
  };
  try {
    const cat = await pede('GET', `${P}/catalogo`);
    assert.equal(cat.status, 200); assert.ok(cat.j.assinaturas.some((x) => x.id === 'codex'));
    assert.equal((await pede('POST', `${P}/conversar`, { assinatura: 'codex', mensagens: fala('oi') }, 'errado')).status, 403);
    const neg = await pede('POST', `${P}/conversar`, { assinatura: 'claude', mensagens: fala('números do BP') });
    assert.equal(neg.status, 403); assert.equal(neg.j.erro, RECUSA_CONFIDENCIAL); assert.deepEqual(neg.j.marcas, ['marca_bp']); assert.equal(rodou(bins.claude), false);
    const ok = await pede('POST', `${P}/conversar`, { assinatura: 'codex', mensagens: fala('oi') });
    assert.equal(ok.status, 200); assert.equal(ok.j.ler.rota, `${P}/saida`); assert.ok(!('terminou' in ok.j));
    let texto = '', desde = 0, ult;
    assert.ok(await ate(async () => { ult = (await pede('GET', `${P}/saida?pedido=${ok.j.pedido}&desde=${desde}`)).j; texto += ult.texto; desde = ult.proximo; return ult.acabou; }));
    assert.equal(texto, 'resposta'); assert.equal(ult.estado, 'fim');
    const longo = await pede('POST', `${P}/conversar`, { assinatura: 'gemini', mensagens: fala('oi') });
    assert.ok(await ate(() => rodou(bins.gemini)));
    assert.equal((await pede('POST', `${P}/cancelar`, { pedido: longo.j.pedido })).status, 200);
    assert.ok(await ate(async () => (await pede('GET', `${P}/saida?pedido=${longo.j.pedido}`)).j.estado === 'cancelada'));
    assert.ok(await ate(() => !vivo(visto(bins.gemini).pid)));
    assert.equal((await pede('GET', `${P}/saida?pedido=nada`)).status, 404);
    assert.equal((await pede('GET', `${P}/saida`)).status, 400);
  } finally { srv.close(); srv.closeAllConnections(); }
});

// ---- proposta do Automático -------------------------------------------------------------------------------------------
test('Automático (proposta): assinatura por tipo de trabalho, nunca com conversa confidencial', () => {
  const catalogo = [{ id: 'claude', nome: 'Claude Code', nuvem: true, estado: 'conectado' }, { id: 'codex', nome: 'Codex', nuvem: true, estado: 'precisa_entrar' }, { id: 'claude-local', nome: 'Claude local', nuvem: false, estado: 'desconhecido' }];
  const livre = { confidencial: false, tipos: [] }, bp = { confidencial: true, tipos: ['marca_bp'] }, tabela = { codigo: 'claude', numero: 'codex', extracao: 'sumiu', visao: 'claude' };
  const p = (x) => proporAssinatura({ catalogo, tabela, privacidade: livre, ...x });
  assert.deepEqual(p({ classe: 'codigo', nomeClasse: 'código' }), { id: 'claude', motivo: 'código: Claude Code pela tabela de assinaturas' });
  assert.deepEqual(p({ classe: 'conversa' }), { id: null }, 'classe sem linha na tabela fica no local');
  assert.deepEqual(proporAssinatura({ classe: 'codigo', catalogo, privacidade: livre }), { id: null }, 'sem tabela, nunca sai do local');
  const c = p({ classe: 'codigo', privacidade: bp });
  assert.equal(c.id, null); assert.match(c.aviso, /confidencial \(marca_bp\).*nuvem/); assert.ok(!c.recusa, 'no Automático, confidencial cai no local sem recusar');
  assert.match(p({ classe: 'numero' }).aviso, /precisa de login/);
  assert.match(p({ classe: 'extracao' }).aviso, /não está instalada/);
  assert.match(p({ classe: 'visao', classeFixa: true }).aviso, /não troca de motor/);
  assert.deepEqual(p({ classe: 'codigo', modo: 'qwen-local' }), { id: null }, 'modelo local fixado não é trocado');
  assert.equal(p({ classe: 'conversa', modo: 'assinatura:claude' }).id, 'claude');
  const f = p({ classe: 'conversa', modo: 'assinatura:claude', privacidade: bp });
  assert.equal(f.id, null); assert.equal(f.recusa, true, 'assinatura fixada + confidencial = recusa explicada');
  assert.equal(p({ classe: 'conversa', modo: 'assinatura:claude-local', privacidade: bp }).id, 'claude-local', 'local fixado atende confidencial');
  assert.equal(p({ classe: 'conversa', modo: 'assinatura:codex' }).recusa, true);
  assert.equal(proporAssinatura({ classe: 'codigo', tabela, privacidade: bp, catalogo: [{ id: 'claude', nome: 'Claude Code', estado: 'conectado' }] }).id, null, 'sem o campo nuvem, conta como nuvem');
});

// Onda 18f (C7): a fila de contas (pool) ligada no executor: a conversa usa a conta escolhida (pasta própria no ambiente) e, quando o
// programa avisa de limite, a próxima vai para outra conta da mesma família.
import { criarPool } from '../servidor/assinaturas/pool.mjs';
test('18f C7: pool ligado: conta escolhida vai no ambiente; limite marca e a próxima troca de conta', async () => {
  const pool = criarPool({ contas: [{ id: 'c1', provedor: 'codex', home: '/tmp/conta1', rotulo: 'Conta 1' }, { id: 'c2', provedor: 'codex', home: '/tmp/conta2', rotulo: 'Conta 2' }] });
  assert.equal(pool.escolher('codex'), 'c1');
  pool.registrarUso('c1'); assert.equal(pool.escolher('codex'), 'c2', 'round-robin');
  pool.marcarLimite('c2', 'rate limit'); pool.registrarUso('c2');
  assert.equal(pool.escolher('codex'), 'c1', 'conta no limite fica de fora');
  assert.equal(pool.ehLimite('Error: usage limit reached'), true);
  const fonte = fs.readFileSync(new URL('../servidor/assinaturas/assinaturas.mjs', import.meta.url), 'utf8');
  assert.match(fonte, /pool\?\.escolher\(a\.familia\)/); assert.match(fonte, /CODEX_HOME: conta\.home/); assert.match(fonte, /pool\.marcarLimite\(idConta/);
});

// 24/11: contas já configuradas na máquina. koema-gemini recebe a conversa pela entrada (nunca em argumento); a fila de contas só vale
// para o lançador base da família (codex-kotas traz a própria CODEX_HOME e não pode gastar nem marcar limite de conta da fila).
test('24/11: koema-gemini pela entrada padrão; fila de contas só no lançador base', async () => {
  const pool = criarPool({ contas: [{ id: 'c1', provedor: 'codex', home: '/tmp/conta1', rotulo: 'Conta 1' }] });
  const { a, bins } = mundo({ 'koema-gemini': { saida: ['ok'] }, 'codex-kotas': { saida: ['ok'] }, codex: { saida: ['ok'] } }, { pool });
  const ids = (await a.catalogo()).assinaturas.map((x) => x.id);
  for (const id of ['koema-gemini', 'codex-kotas']) assert.ok(ids.includes(id), `${id} no catálogo`);
  await (await a.conversar({ assinatura: 'koema-gemini', mensagens: fala('--yolo segredo') })).terminou;
  const g = visto(bins['koema-gemini']);
  assert.deepEqual(g.args.slice(0, 2), ['@ga', 'flash']); assert.ok(!g.args.join(' ').includes('segredo')); assert.equal(g.entrada, '--yolo segredo');
  await (await a.conversar({ assinatura: 'codex-kotas', mensagens: fala('oi') })).terminou;
  assert.equal(visto(bins['codex-kotas']).env.CODEX_HOME, undefined, 'codex-kotas não recebe conta da fila');
  assert.equal(pool.lista()[0].ultimaUsada, 0, 'codex-kotas não gasta a conta da fila');
  await (await a.conversar({ assinatura: 'codex', mensagens: fala('oi') })).terminou;
  assert.equal(visto(bins.codex).env.CODEX_HOME, '/tmp/conta1');
  for (const id of ['claudep', 'codex-kotas', 'koema-gemini', 'kimi']) assert.ok(LANCADORES.some((l) => l.id === id), `${id} em LANCADORES`);
  assert.ok(FORA.kimi && !LANCADOR.kimi);
});

test('ambiente: processos de assinatura recebem URL e arquivo da sessão do Estúdio', async () => {
  const arquivo = path.join(TMP, 'estudio-session-token');
  const url = 'http://127.0.0.1:17456';
  const { a, bins } = mundo({ codex: { saida: ['ok'] } }, { ambiente: {
    PATH: process.env.PATH, HOME: path.join(TMP, 'casa'),
    KOEMA_ESTUDIO_SESSION_FILE: arquivo, KOEMA_ESTUDIO_URL: url,
  } });
  await (await a.conversar({ assinatura: 'codex', mensagens: fala('oi') })).terminou;
  const env = visto(bins.codex).env;
  assert.equal(env.KOEMA_ESTUDIO_SESSION_FILE, arquivo);
  assert.equal(env.KOEMA_ESTUDIO_URL, url);
});

test('Windows: o filho recebe a casa e as pastas do perfil (sem elas o claude.exe não acha o login)', async () => {
  const perfil = { USERPROFILE: 'C:\\Users\\colega', APPDATA: 'C:\\Users\\colega\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\colega\\AppData\\Local', SystemRoot: 'C:\\Windows', PATHEXT: '.COM;.EXE', TEMP: 'C:\\Temp', TMP: 'C:\\Temp' };
  const { a, bins } = mundo({ codex: { saida: ['ok'] } }, { ambiente: { PATH: process.env.PATH, HOME: path.join(TMP, 'casa'), ...perfil, OPENAI_API_KEY: 'sk-segredoDeTeste0123456789' } });
  await (await a.conversar({ assinatura: 'codex', mensagens: fala('oi') })).terminou;
  const v = visto(bins.codex);
  for (const [k, val] of Object.entries(perfil)) assert.equal(v.env[k], val, `faltou ${k} no filho`);
  assert.equal(v.env.OPENAI_API_KEY, undefined, 'segredo continua fora');
});

test('Windows: claude do npm (.cmd) vira o .exe do atalho; script sem extensão nunca é escolhido', async () => {
  const { noPath, descobrir } = await import('../servidor/assinaturas/descoberta.mjs');
  const npm = 'C:\\Users\\colega\\AppData\\Roaming\\npm', exe = `${npm}\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe`;
  const existe = new Set([`${npm}\\claude`, `${npm}\\claude.cmd`, exe]);
  const shim = '@ECHO off\r\nCALL :find_dp0\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n';
  const opc = { plataforma: 'win32', env: { PATH: npm, PATHEXT: '.COM;.EXE;.BAT;.CMD' }, instalado: (p) => existe.has(p), ler: (p) => (p.endsWith('claude.cmd') ? shim : '') };
  assert.equal(noPath('claude', opc), exe);
  assert.equal(descobrir([{ id: 'claude', bin: 'claude' }], opc)[0].bin, exe);
  assert.equal(noPath('claude', { ...opc, ler: () => '"%dp0%\\..\\..\\fora.exe" %*' }), `${npm}\\claude.cmd`, 'alvo fora da pasta do atalho não vale (fica o .cmd, como antes)');
  assert.equal(noPath('claude', { ...opc, ler: () => 'node cli.js %*' }), `${npm}\\claude.cmd`, '.cmd sem .exe fica como antes (limite conhecido)');
  assert.equal(noPath('claude', { ...opc, plataforma: 'linux', env: { PATH: '/usr/bin' }, instalado: (p) => p === '/usr/bin/claude' }), '/usr/bin/claude');
});

test('Windows: checagem de login que LANÇA no spawn (.cmd → EINVAL) não derruba o catálogo; vira "desconhecido" só daquele programa', async () => {
  // No Linux o mesmo erro síncrono vem de um valor de ambiente com byte nulo (ERR_INVALID_ARG_VALUE no spawn).
  const { a } = mundo({}, { ambiente: { PATH: process.env.PATH, HOME: path.join(TMP, 'casa'), LANG: 'pt\u0000BR' } });
  const c = await a.catalogo();
  assert.ok(c.assinaturas.length > 0, 'catálogo continua listando');
  assert.ok(c.assinaturas.filter((x) => !x.local).every((x) => x.estado === 'desconhecido'), JSON.stringify(c.assinaturas.map((x) => [x.id, x.estado])));
});

test('Windows: sistema grande vai por arquivo (--system-prompt-file), nunca na linha de comando (spawn ENAMETOOLONG no maquina-b, r18)', async () => {
  // O catálogo de ferramentas (D859) passou o limite de ~32 mil caracteres da linha de comando do Windows. No Linux o limite é maior:
  // por isso o arquivo vale em toda plataforma, e o teste daqui cobre o caminho que roda lá.
  const { a, bins } = mundo({ claude: { saida: [linhaJson(delta('ok'))] } });
  const grande = 'catálogo ' + 'x'.repeat(40000);
  // caminho real do maquina-b: motor de ferramentas (D859) com esquema, que manda o sistema inteiro (sem corte de 20 mil)
  await (await a.conversar({ assinatura: 'claude', mensagens: fala('oi'), sistema: grande, esquema: { type: 'object' } })).terminou;
  const c = visto(bins.claude);
  assert.ok(c.args.every((x) => x.length < 8000), `argumento gigante na linha de comando: ${Math.max(...c.args.map((x) => x.length))} caracteres`);
  assert.ok(!c.args.includes('--system-prompt'), 'sistema não vai como argumento');
  assert.equal(c.sistema_arquivo, grande, 'o sistema chega inteiro pelo arquivo');
});
