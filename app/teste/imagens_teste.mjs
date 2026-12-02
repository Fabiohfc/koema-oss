// Imagens, lado do servidor. Rodar: node --test teste/imagens_teste.mjs
// EXECUTOR SIMULADO: nenhum modelo é carregado e a placa de vídeo não é tocada. O "motor" é uma função do teste ou um
// programa falso em pasta temporária. A biblioteca é sempre uma pasta temporária, nunca a do dono.
// O único teste com o motor de verdade é o último, e só roda com KOEMA_IMAGEM_TESTE_REAL=1.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { criarImagens, portaoPadrao, PROPORCOES, MODELO, RECUSA_CONFIDENCIAL } from '../servidor/imagens/imagens.mjs';
import { registrar, P } from '../servidor/imagens/rotas.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { fabricaFalso } from './_programa_falso.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'imagens-teste-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const recusada = async (fn, status, re) => { await assert.rejects(async () => fn(), (e) => { assert.equal(e.status, status, e.message); if (re) assert.match(e.message, re); return true; }); };
const ate = async (fn, ms = 4000) => { const fim = Date.now() + ms; while (Date.now() < fim) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 5)); } return false; };
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('png-falso')]);
const LIVRE = async () => ({ livre: true });

// Uma instalação de mentira (motor e modelos são arquivos vazios) e um executor que o teste controla.
const SD = `motor/bin/sd-cli${process.platform === 'win32' ? '.exe' : ''}`; // o motor que o app procura (no Windows, o .exe)
let n = 0;
function monta({ gera, portao = LIVRE, limites, semBiblioteca = false, semMotor = false, marcas, real = false } = {}) {
  const base = path.join(TMP, `caso-${++n}`), raiz = path.join(base, 'instalacao'), biblioteca = path.join(base, semBiblioteca ? 'nao-existe/imagens' : 'area/imagens'), dados = path.join(base, 'dados');
  fs.mkdirSync(path.join(raiz, 'motor/bin'), { recursive: true }); fs.mkdirSync(path.join(raiz, 'modelos'), { recursive: true }); fs.mkdirSync(path.join(base, 'area'), { recursive: true });
  if (!semMotor) fs.writeFileSync(path.join(raiz, SD), '', { mode: 0o755 });
  for (const f of [MODELO.difusao, MODELO.vae, MODELO.llm]) fs.writeFileSync(path.join(raiz, 'modelos', f), '');
  fs.writeFileSync(path.join(raiz, 'SHA256SUMS'), `abc123  modelos/${MODELO.difusao}\nfff  modelos/${MODELO.vae}\n`);
  const chamadas = [];
  const executar = async (cmd, args, o) => {
    if (args[0] === '--version') return { ok: true, codigo: 0, saida: 'motor-de-teste commit 0000000\n' };
    const c = { cmd, args, o, saida: args[args.indexOf('-o') + 1], pedido: args[args.indexOf('-p') + 1] }; chamadas.push(c);
    const r = gera ? await gera(c) : (fs.writeFileSync(c.saida, PNG), { ok: true, codigo: 0, saida: '' });
    return { ok: true, codigo: 0, saida: '', ...r };
  };
  let agora = Date.parse('2026-11-13T01:42:00');
  const im = criarImagens({ ...(real ? {} : { executar }), relogio: () => (agora += 1000), dados, portao, raiz, biblioteca, marcas, espera: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))), sorteio: () => 777, limites, ambiente: { PATH: process.env.PATH, HOME: base, KOEMA_UI_TOKEN: 'segredo-da-ponte' } });
  const pronto = async (id, estado = 'pronto') => { assert.ok(await ate(() => im.trabalho(id).estado === estado), `esperava ${estado}, está ${JSON.stringify(im.trabalho(id))}`); return im.trabalho(id); };
  const arquivos = () => (fs.existsSync(biblioteca) ? fs.readdirSync(biblioteca, { recursive: true }).map((x) => String(x).split(path.sep).join('/')).sort() : []);
  return { im, chamadas, base, raiz, biblioteca, dados, pronto, arquivos, parciais: () => (fs.existsSync(path.join(dados, 'imagens_parciais')) ? fs.readdirSync(path.join(dados, 'imagens_parciais')) : []) };
}

test('estado: motor ausente = "não disponível" com o motivo e o que instalar; gerar recusa com 503', async () => {
  const m = monta({ semMotor: true });
  const e = await m.im.estado();
  assert.equal(e.gerar.disponivel, false); assert.equal(e.motor.presente, false); assert.equal(e.motor.versao, null);
  assert.match(e.gerar.motivo, /^não disponível: falta motor \(.*sd-cli(\.exe)?\).*O que instalar: .*stable-diffusion\.cpp.*KOEMA_IMAGEM_RAIZ.*não baixa nada/);
  assert.deepEqual(e.modelo.arquivos.map((a) => a.presente), [true, true, true]);
  await recusada(() => m.im.gerar({ pedido: 'um gato' }), 503, /não disponível: falta motor/);
  assert.deepEqual(e.proporcoes.map((p) => p.nome), Object.keys(PROPORCOES)); assert.equal(e.onde.local, true); assert.match(e.onde.nuvem, /não disponível/);
});

test('estado: modelo ausente e pasta da biblioteca sem pai também viram motivo', async () => {
  const m = monta(); fs.rmSync(path.join(m.raiz, 'modelos', MODELO.vae));
  assert.match((await m.im.estado()).gerar.motivo, /falta vae/);
  const s = monta({ semBiblioteca: true }), e = await s.im.estado();
  assert.equal(e.gerar.disponivel, false); assert.match(e.biblioteca.motivo, /não disponível: a pasta .* não existe: crie-a ou ajuste KOEMA_IMAGENS_BIBLIOTECA/);
  await recusada(() => s.im.gerar({ pedido: 'x' }), 503);
  assert.ok(!fs.existsSync(path.dirname(s.biblioteca)), 'o módulo não cria a pasta de cima');
});

test('gerar: a linha medida vai como lista de argumentos; PNG, registro de proveniência e índice nascem na biblioteca', async () => {
  const m = monta({ gera: (c) => { c.o.aoTexto('  |======>    | 3/8 -   9.69s/it - ETA 00:48\r'); fs.writeFileSync(c.saida, PNG); return {}; } });
  const e = await m.im.estado(); assert.equal(e.gerar.disponivel, true); assert.equal(e.motor.versao, 'motor-de-teste commit 0000000');
  const r = await m.im.gerar({ pedido: '  A cup of coffee\non a wooden table ', proporcao: '16:9', quantidade: 2, semente: 42, conversa: 'c-1' });
  assert.equal(r.onde, 'local'); assert.equal(r.semente, 42); assert.doesNotMatch(r.feito, /coffee/, 'o log de escritas não leva o pedido');
  const t = await m.pronto(r.trabalho);
  assert.equal(t.imagens.length, 2); assert.equal(t.texto, 'pronto');
  const mod = path.join(m.raiz, 'modelos');
  assert.deepEqual(m.chamadas[0].args, ['--diffusion-model', path.join(mod, MODELO.difusao), '--vae', path.join(mod, MODELO.vae), '--llm', path.join(mod, MODELO.llm),
    '-p', 'A cup of coffee on a wooden table', '--cfg-scale', '1.0', '--steps', '8', '-H', '768', '-W', '1344', '-s', '42', '-v', '-o', m.chamadas[0].saida]);
  assert.equal(m.chamadas[1].args[m.chamadas[1].args.indexOf('-s') + 1], '43', 'a segunda imagem usa a semente seguinte');
  assert.equal(m.chamadas[0].cmd, path.join(m.raiz, SD));
  assert.equal(m.chamadas[0].o.env.LD_LIBRARY_PATH, path.join(m.raiz, 'motor/bin')); assert.equal(m.chamadas[0].o.env.KOEMA_UI_TOKEN, undefined);
  assert.ok(m.chamadas[0].saida.startsWith(path.join(m.dados, 'imagens_parciais')), 'a imagem nasce fora da biblioteca');
  const [a, b] = t.imagens;
  assert.match(a, /^20261113-01\d\d-[0-9a-f]{4}$/);
  assert.deepEqual(m.arquivos(), ['2026-11', `2026-11/${a}.json`, `2026-11/${a}.png`, `2026-11/${b}.json`, `2026-11/${b}.png`, 'indice.jsonl'].sort());
  const ficha = JSON.parse(fs.readFileSync(path.join(m.biblioteca, '2026-11', `${a}.json`), 'utf8'));
  assert.deepEqual({ ...ficha, criada: null, segundos: null }, { id: a, criada: null, onde: 'local', servico: null, modelo: 'z-image-turbo', arquivo_modelo: MODELO.difusao, sha256_modelo: 'abc123',
    motor: 'motor-de-teste commit 0000000', pedido: 'A cup of coffee on a wooden table', proporcao: '16:9', largura: 1344, altura: 768, passos: 8, semente: 42, segundos: null,
    mae: null, referencias: [], acao: 'gerar', conversa: 'c-1', marca: [], trabalho: r.trabalho });
  assert.ok(!Number.isNaN(Date.parse(ficha.criada))); assert.ok(ficha.segundos > 0);
  assert.equal(fs.readFileSync(path.join(m.biblioteca, 'indice.jsonl'), 'utf8').trim().split('\n').length, 2);
  assert.deepEqual(m.parciais(), []);
  assert.equal(m.im.arquivo(a).ficha.semente, 42); assert.equal(m.im.arquivo(b).bytes, PNG.length);
});

test('progresso: o passo que o motor informa aparece no trabalho enquanto gera', async () => {
  let solta; const m = monta({ gera: async (c) => { c.o.aoTexto('  |###   | 15/386 -  10.74MB/s\r  |==>   | 3/8 -   9.69s/it - ETA 00:48\r'); await new Promise((r) => { solta = r; }); fs.writeFileSync(c.saida, PNG); return {}; } });
  const r = await m.im.gerar({ pedido: 'x' });
  assert.ok(await ate(() => m.im.trabalho(r.trabalho).progresso?.passo === 3));
  assert.deepEqual(m.im.trabalho(r.trabalho).progresso, { imagem: 1, de: 1, passo: 3, passos: 8 }); assert.equal(m.im.trabalho(r.trabalho).estado, 'gerando');
  solta(); await m.pronto(r.trabalho);
});

test('pedido com caracteres de shell não vira comando nem opção (executor de verdade, motor falso)', async () => {
  const m = monta({ real: true }), marca = path.join(m.base, 'INVADIU');
  // o motor falso grava o que recebeu e escreve um PNG; se algo passasse por shell, o arquivo INVADIU nasceria
  const bin = (await fabricaFalso(`const fs=require('fs'),a=process.argv.slice(2);if(a[0]==='--version'){console.log('falso 1');process.exit(0)}\nfs.writeFileSync(__filename+'.visto.json',JSON.stringify({a,env:Object.keys(process.env)}));process.stdout.write('  |=>  | 8/8 -  1.00s/it\\r');fs.writeFileSync(a[a.indexOf('-o')+1],Buffer.from([0x89,0x50,0x4e,0x47,1,2,3]));\n`))(path.join(m.raiz, 'motor/bin/sd-cli'));
  const pedido = `gato"; touch ${marca}; $(touch ${marca}) \`touch ${marca}\` | tee ${marca} && > ${marca} 'x' --output /etc/passwd -o ${marca}`;
  const t = await m.pronto((await m.im.gerar({ pedido })).trabalho);
  const visto = JSON.parse(fs.readFileSync(`${bin}.visto.json`, 'utf8'));
  assert.equal(visto.a[visto.a.indexOf('-p') + 1], pedido, 'o pedido chegou inteiro, como UM argumento');
  assert.equal(visto.a.filter((x) => x === '-o').length, 1); assert.equal(visto.a.length, 21);
  assert.ok(!fs.existsSync(marca), 'nada do pedido foi executado');
  assert.ok(!visto.env.includes('KOEMA_UI_TOKEN'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(m.biblioteca, '2026-11', `${t.imagens[0]}.json`), 'utf8')).pedido, pedido);
  // pedido que começa com traço não pode ser lido como opção: ganha um espaço na frente
  await m.pronto((await m.im.gerar({ pedido: '--help me draw' })).trabalho);
  const v2 = JSON.parse(fs.readFileSync(`${bin}.visto.json`, 'utf8'));
  assert.equal(v2.a[v2.a.indexOf('-p') + 1], ' --help me draw');
});

test('fila: um por vez, com posição; fila cheia = 429', async () => {
  let juntos = 0, pico = 0; const soltar = [];
  const m = monta({ limites: { fila: 2 }, gera: async (c) => { pico = Math.max(pico, ++juntos); await new Promise((r) => soltar.push(r)); juntos--; fs.writeFileSync(c.saida, PNG); return {}; } });
  const a = await m.im.gerar({ pedido: 'a' });
  assert.ok(await ate(() => m.im.trabalho(a.trabalho).estado === 'gerando'));
  const b = await m.im.gerar({ pedido: 'b' }), c = await m.im.gerar({ pedido: 'c' });
  assert.deepEqual([b.posicao, c.posicao], [1, 2]);
  await recusada(() => m.im.gerar({ pedido: 'd' }), 429, /fila cheia/);
  assert.equal(m.im.trabalho(c.trabalho).texto, 'na fila'); assert.equal(m.im.trabalho(c.trabalho).posicao, 2);
  assert.equal((await m.im.estado()).fila.esperando, 2);
  for (const id of [a, b, c]) { assert.ok(await ate(() => soltar.length === 1)); soltar.shift()(); await m.pronto(id.trabalho); }
  assert.equal(pico, 1); assert.equal(m.chamadas.length, 3); assert.deepEqual(m.chamadas.map((x) => x.pedido), ['a', 'b', 'c']);
});

test('cancelar: na fila não chega a rodar; gerando mata o motor e não deixa nada; terminado = 409', async () => {
  let abortou = false;
  const m = monta({ gera: (c) => new Promise((ok) => { c.o.sinal.addEventListener('abort', () => { abortou = true; fs.writeFileSync(c.saida, PNG.subarray(0, 5)); ok({ ok: false, codigo: 'SIGTERM' }); }); }) });
  const a = await m.im.gerar({ pedido: 'a', quantidade: 2 }), b = await m.im.gerar({ pedido: 'b' });
  assert.ok(await ate(() => m.im.trabalho(a.trabalho).estado === 'gerando'));
  assert.equal((await m.im.cancelar({ id: b.trabalho })).imagens_prontas, 0);
  assert.equal(m.im.trabalho(b.trabalho).estado, 'cancelado');
  await m.im.cancelar({ id: a.trabalho });
  assert.equal(m.im.trabalho(a.trabalho).estado, 'cancelado'); assert.ok(abortou, 'o sinal de parada chegou ao executor');
  await m.im.ocioso();
  assert.equal(m.chamadas.length, 1, 'nem a segunda imagem do primeiro nem o segundo trabalho rodaram');
  assert.deepEqual(m.parciais(), []); assert.deepEqual(m.arquivos(), []);
  assert.equal(m.im.trabalho(a.trabalho).estado, 'cancelado', 'não volta para "falhou" depois que o motor morre');
  await recusada(() => m.im.cancelar({ id: a.trabalho }), 409, /já terminou \(cancelado\)/);
  await recusada(() => m.im.cancelar({ id: 'nao-existe' }), 404);
  await recusada(() => m.im.trabalho('nao-existe'), 404);
});

test('cancelar com o executor de verdade: mata o grupo do processo (motor e neto)', async () => {
  const m = monta({ real: true });
  // neto: `sleep` no POSIX; no Windows (sem sleep) o próprio falso com --neto, que só dorme
  const bin = (await fabricaFalso(`const fs=require('fs'),cp=require('child_process'),a=process.argv.slice(2);if(a[0]==='--version'){console.log('falso 1');process.exit(0)}\nif(a[0]==='--neto'){setTimeout(()=>{},60000)}else{const neto=process.platform==='win32'?cp.spawn(process.execPath,['--neto'],{stdio:'ignore'}):cp.spawn('sleep',['60'],{stdio:'ignore'});fs.writeFileSync(__filename+'.pids',JSON.stringify([process.pid,neto.pid]));setTimeout(()=>{},60000);}\n`))(path.join(m.raiz, 'motor/bin/sd-cli'));
  const r = await m.im.gerar({ pedido: 'demorado' });
  assert.ok(await ate(() => fs.existsSync(`${bin}.pids`)));
  const pids = JSON.parse(fs.readFileSync(`${bin}.pids`, 'utf8'));
  const vivo = (pid) => { try { process.kill(pid, 0); if (process.platform === 'win32') return true; if (!fs.existsSync('/proc')) { /* macOS: estado pelo ps */ const r = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }); return r.status === 0 && !!r.stdout.trim() && !r.stdout.trim().startsWith('Z'); } return fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0] !== 'Z'; } catch { return false; } };
  assert.ok(pids.every(vivo));
  await m.im.cancelar({ id: r.trabalho }); await m.im.ocioso();
  assert.ok(await ate(() => !pids.some(vivo)), 'motor e neto morreram');
  assert.equal(m.im.trabalho(r.trabalho).estado, 'cancelado'); assert.deepEqual(m.arquivos(), []);
});

test('portão: segura com o motivo à vista, libera, e é conferido antes de CADA imagem', async () => {
  let ocupado = true, consultas = 0;
  const m = monta({ portao: async () => { consultas++; return ocupado ? { livre: false, motivo: 'há um teste de modelos de texto rodando (processo 123)' } : { livre: true }; } });
  const r = await m.im.gerar({ pedido: 'x', quantidade: 2 });
  assert.ok(await ate(() => m.im.trabalho(r.trabalho).motivo));
  const t = m.im.trabalho(r.trabalho);
  assert.equal(t.estado, 'na_fila'); assert.equal(t.texto, 'na fila: aguardando a placa de vídeo: há um teste de modelos de texto rodando (processo 123)');
  assert.match((await m.im.estado()).portao.motivo, /aguardando a placa de vídeo/);
  await new Promise((r2) => setTimeout(r2, 30));
  assert.equal(m.chamadas.length, 0, 'segurou: o motor não foi chamado');
  const antes = consultas; ocupado = false;
  const fim = await m.pronto(r.trabalho);
  assert.equal(fim.imagens.length, 2); assert.equal(fim.motivo, null);
  assert.ok(consultas - antes >= 2, 'uma consulta ao portão por imagem');
  // portão que quebra segura (não libera por engano)
  let quebra = true; const q = monta({ portao: async () => { if (quebra) throw new Error('sem leitura'); return { livre: true }; } });
  const rq = await q.im.gerar({ pedido: 'y' });
  assert.ok(await ate(() => /não consegui ler o estado da placa/.test(q.im.trabalho(rq.trabalho).motivo || '')));
  assert.equal(q.chamadas.length, 0); quebra = false; await q.pronto(rq.trabalho);
  // cancelar enquanto espera o portão
  const c = monta({ portao: async () => ({ livre: false, motivo: 'ocupada' }) });
  const rc = await c.im.gerar({ pedido: 'z' }); await c.im.cancelar({ id: rc.trabalho }); await c.im.ocioso();
  assert.equal(c.im.trabalho(rc.trabalho).estado, 'cancelado'); assert.equal(c.chamadas.length, 0);
});

test('portão padrão: processo com --alias bench ou fila em rodada seguram; "aguardando" e arquivo ausente liberam', async () => {
  const d = fs.mkdtempSync(path.join(TMP, 'portao-')), proc = path.join(d, 'proc');
  const pid = (num, ...args) => { fs.mkdirSync(path.join(proc, String(num)), { recursive: true }); fs.writeFileSync(path.join(proc, String(num), 'cmdline'), args.join('\0') + '\0'); };
  pid(10, 'bash', 'fila.sh'); pid(11, 'llama-server', '--alias', 'heretic', '--port', '1'); fs.mkdirSync(path.join(proc, 'self'));
  const fila = (nome, ...linhas) => { const f = path.join(d, nome, 'fila.log'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, linhas.join('\n') + '\n'); return f; };
  const a = fila('bakeoff_a', 'rodada 1', '2026-11-13 00:18:03 aguardando maquina parada: load=4.05'), b = fila('bakeoff_b', '2026-11-12 21:02:31 inicio D475 (pid 1); espera D465 e download');
  const p = portaoPadrao({ proc, filas: [a, b, path.join(d, 'nao-existe/fila.log')] });
  assert.deepEqual(await p(), { livre: true, motivo: null });
  fs.appendFileSync(a, '2026-11-13 02:00:00 rodada 3: modelo x, tarefa 12\n');
  assert.deepEqual(await p(), { livre: false, motivo: 'a fila de testes bakeoff_a está em rodada' });
  fs.appendFileSync(a, '2026-11-15 01:52:29 PARADA pelo Fábio: r3 interrompida\n');
  assert.deepEqual(await p(), { livre: true, motivo: null });
  fs.appendFileSync(a, '2026-11-15 02:00:00 rodada 4: retomada após PARADA\n');
  assert.deepEqual(await p(), { livre: false, motivo: 'a fila de testes bakeoff_a está em rodada' });
  fs.appendFileSync(a, '2026-11-15 03:00:00 FIM\n');
  assert.equal((await p()).livre, true);
  pid(12, 'llama-server', '--model', 'x.gguf', '--alias', 'bench', '--port', '8099');
  assert.deepEqual(await p(), { livre: false, motivo: 'há um teste de modelos de texto rodando (processo 12)' });
  // lista de filas pela variável de ambiente
  fs.rmSync(path.join(proc, '12'), { recursive: true }); fs.appendFileSync(b, 'rodando modelo y\n');
  assert.equal((await portaoPadrao({ proc, ambiente: { KOEMA_IMAGEM_FILAS: [a, b].join(path.delimiter) } })()).livre, false);
  assert.equal((await portaoPadrao({ proc, ambiente: { KOEMA_IMAGEM_FILAS: a } })()).livre, true);
});

test('validação: pedido, proporção de lista fechada, quantidade de 1 a 4, semente', async () => {
  const m = monta();
  await recusada(() => m.im.gerar({}), 400, /falta o pedido/);
  await recusada(() => m.im.gerar({ pedido: ' \n\t ' }), 400);
  await recusada(() => m.im.gerar({ pedido: ['x'] }), 400);
  await recusada(() => m.im.gerar({ pedido: 'x'.repeat(1501) }), 413, /teto 1500/);
  for (const proporcao of ['2:1', '1024x1024', 'constructor', 7]) await recusada(() => m.im.gerar({ pedido: 'x', proporcao }), 400, /proporção fora da lista: 1:1, 16:9, 9:16, 4:3, 3:2/);
  for (const quantidade of [0, 5, 1.5, '2', -1]) await recusada(() => m.im.gerar({ pedido: 'x', quantidade }), 400, /quantidade de 1 a 4/);
  for (const semente of [-1, 1.5, '42', 2 ** 31]) await recusada(() => m.im.gerar({ pedido: 'x', semente }), 400, /semente/);
  assert.equal(m.chamadas.length, 0); assert.deepEqual(m.im.trabalhos(), []);
  const r = await m.im.gerar({ pedido: 'x'.repeat(1500) }); assert.equal(r.semente, 777, 'sem semente, sorteia');
  const t = await m.pronto(r.trabalho); assert.equal(t.proporcao, '1:1'); assert.equal(t.quantidade, 1);
  assert.deepEqual(m.chamadas[0].args.slice(m.chamadas[0].args.indexOf('-H'), m.chamadas[0].args.indexOf('-H') + 4), ['-H', '1024', '-W', '1024']);
});

test('trava de confidencial: marcado + destino fora da máquina = 403; local segue e a marca fica no registro', async () => {
  const m = monta({ marcas: (pedido) => (/\bBP\b/.test(pedido) ? ['bp'] : []) });
  await recusada(() => m.im.gerar({ pedido: 'capa do BP', onde: 'nuvem' }), 403, new RegExp(RECUSA_CONFIDENCIAL));
  await recusada(() => m.im.gerar({ pedido: 'um gato', onde: 'nuvem', confidencial: true }), 403);
  await recusada(() => m.im.gerar({ pedido: 'um gato', onde: 'codex' }), 501, /nuvem ainda não existe/);
  assert.equal(m.chamadas.length, 0);
  const t = await m.pronto((await m.im.gerar({ pedido: 'capa do BP', onde: 'local', confidencial: true })).trabalho);
  const ficha = m.im.arquivo(t.imagens[0]).ficha;
  assert.deepEqual(ficha.marca, ['marcado como confidencial', 'bp']); assert.equal(ficha.onde, 'local');
  // detector que quebra não libera: vira marca
  const q = monta({ marcas: () => { throw new Error('x'); } });
  await recusada(() => q.im.gerar({ pedido: 'um gato', onde: 'nuvem' }), 403);
});

test('motor que falha: o trabalho fica "falhou" com mensagem útil, nada entra na biblioteca, e a fila segue', async () => {
  let vez = 0;
  const m = monta({ gera: (c) => { vez++; if (vez === 1) return { ok: false, codigo: 1, saida: 'carregando\n[E] vk::Device::allocateMemory: ErrorOutOfDeviceMemory token=abcdef123456\n' }; if (vez === 2) return {}; if (vez === 3) return { ok: false, codigo: null, tempo: true }; if (vez === 4) return { ok: false, codigo: 'ENOENT' }; fs.writeFileSync(c.saida, PNG); return {}; } });
  const ids = []; for (const p of ['a', 'b', 'c', 'd', 'e']) ids.push((await m.im.gerar({ pedido: p })).trabalho);
  const [a, b, c, d] = await Promise.all(ids.slice(0, 4).map((id) => m.pronto(id, 'falhou')));
  assert.match(a.erro, /o motor falhou \(código 1\): .*ErrorOutOfDeviceMemory/); assert.doesNotMatch(a.erro, /abcdef123456/); assert.equal(a.texto, 'falhou');
  assert.match(b.erro, /não deixou uma imagem válida/); assert.match(c.erro, /passou de 15 min/); assert.match(d.erro, /não consegui executar o motor/);
  const e = await m.pronto(ids[4]);
  assert.deepEqual(m.arquivos(), ['2026-11', `2026-11/${e.imagens[0]}.json`, `2026-11/${e.imagens[0]}.png`, 'indice.jsonl']); assert.deepEqual(m.parciais(), []);
});

test('biblioteca paginada: da mais nova para a mais antiga, com busca; arquivo só por id válido e de dentro da biblioteca', async () => {
  const m = monta();
  for (const p of ['gato um', 'cachorro', 'gato dois', 'trator', 'gato três']) await m.pronto((await m.im.gerar({ pedido: p })).trabalho);
  fs.appendFileSync(path.join(m.biblioteca, 'indice.jsonl'), 'linha estragada\n{"id":"../../etc/passwd","pedido":"gato"}\n');
  const p1 = m.im.biblioteca({ por: '2' });
  assert.deepEqual([p1.total, p1.pagina, p1.por, p1.paginas], [5, 1, 2, 3]); assert.deepEqual(p1.itens.map((f) => f.pedido), ['gato três', 'trator']);
  assert.deepEqual(m.im.biblioteca({ por: 2, pagina: 3 }).itens.map((f) => f.pedido), ['gato um']);
  assert.deepEqual(m.im.biblioteca({ por: 2, pagina: 99 }).pagina, 3);
  assert.equal(m.im.biblioteca({ por: 100000 }).por, 100); assert.equal(m.im.biblioteca({ pagina: 'x', por: '-3' }).por, 24);
  assert.deepEqual(m.im.biblioteca({ busca: 'GATO' }).itens.map((f) => f.pedido), ['gato três', 'gato dois', 'gato um']);
  assert.equal(m.im.biblioteca({ busca: 'nada' }).total, 0);
  const id = p1.itens[0].id;
  assert.equal(m.im.arquivo(id).caminho, path.join(m.biblioteca, '2026-11', `${id}.png`));
  for (const ruim of ['../../etc/passwd', `${id}/../x`, '', null, `${id}.png`, '20261113-0142-zzzz']) await recusada(() => m.im.arquivo(ruim), 400, /id de imagem inválido/);
  await recusada(() => m.im.arquivo('20261113-0142-0000'), 404);
  // biblioteca vazia e sem índice não é erro
  assert.deepEqual(monta().im.biblioteca().itens, []);
});

test('rotas na ponte: leitura aberta ao Host; escrita pede Origin e token; os bytes da imagem saem pelo atendeArquivo', async () => {
  const m = monta(), notas = [];
  const srv = http.createServer(async (req, res) => { if (await r.atendeArquivo(req, res)) return; if (!await rot.atende(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const host = `127.0.0.1:${srv.address().port}`;
  const rot = criarRoteador({ token: 'tk-de-teste', hosts: new Set([host]), registro: (l) => notas.push(l) });
  const r = registrar(rot, m.im);
  try {
    assert.deepEqual(rot.rotas(), { leitura: ['estado', 'trabalho', 'trabalhos', 'biblioteca', 'imagem'].map((x) => `${P}/${x}`), escrita: ['gerar', 'cancelar'].map((x) => `${P}/${x}`) });
    const get = (rota, cab) => fetch(`http://${host}${P}/${rota}`, { headers: { 'x-koema-token': 'tk-de-teste', ...cab } });
    const post = (rota, corpo, cab = {}) => fetch(`http://${host}${P}/${rota}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://${host}`, 'x-koema-token': 'tk-de-teste', ...cab }, body: JSON.stringify(corpo) });
    assert.equal((await (await get('estado')).json()).gerar.disponivel, true);
    assert.equal((await post('gerar', { pedido: 'pedido secreto' }, { 'x-koema-token': 'errado' })).status, 403);
    assert.equal((await post('gerar', { pedido: 'pedido secreto' }, { origin: 'http://site.exemplo' })).status, 403);
    assert.equal((await post('gerar', { pedido: 'x', proporcao: '7:7' })).status, 400);
    assert.equal(m.chamadas.length, 0);
    const g = await (await post('gerar', { pedido: 'pedido secreto' })).json();
    assert.equal(g.ok, true); assert.deepEqual(g.ler, { rota: `${P}/trabalho`, id: g.trabalho });
    assert.ok(await ate(async () => (await (await get(`trabalho?id=${g.trabalho}`)).json()).estado === 'pronto'));
    assert.ok(!JSON.stringify(notas).includes('pedido secreto'), 'o registro de escritas não guarda o pedido');
    const id = (await (await get('biblioteca')).json()).itens[0].id;
    assert.equal((await (await get(`imagem?id=${id}`)).json()).pedido, 'pedido secreto');
    const img = await get(`arquivo/${id}`);
    assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png'); assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
    assert.equal((await get('arquivo/..%2F..%2Fetc%2Fpasswd')).status, 400); assert.equal((await get('arquivo/20261113-0142-0000')).status, 404);
    const outroHost = await new Promise((ok) => http.get({ host: '127.0.0.1', port: srv.address().port, path: `${P}/arquivo/${id}`, headers: { host: 'outro.exemplo' } }, (x) => { x.resume(); ok(x.statusCode); }));
    assert.equal(outroHost, 403, 'Host fora da lista não lê imagem');
    assert.equal((await get('trabalho?id=nada')).status, 404);
    assert.equal((await post('cancelar', { id: g.trabalho })).status, 409);
  } finally { srv.close(); }
});

// TESTE REAL (opcional): o motor de verdade, UMA imagem, na pasta de teste (nunca na biblioteca do dono). Só gera se o portão liberar.
test('REAL: uma imagem 1024×1024 pelo motor instalado', { skip: process.env.KOEMA_IMAGEM_TESTE_REAL !== '1' && 'só com KOEMA_IMAGEM_TESTE_REAL=1', timeout: 20 * 60_000 }, async (t) => {
  const pasta = fs.mkdtempSync(path.join(process.env.KOEMA_IMAGEM_TESTE_PASTA || os.tmpdir(), 'imagens-real-')), portao = portaoPadrao();
  const livre = await portao();
  if (!livre.livre) return t.skip(`portão fechado: ${livre.motivo}`);
  const im = criarImagens({ portao, dados: path.join(pasta, 'dados'), biblioteca: path.join(pasta, 'biblioteca') });
  const e = await im.estado(); assert.equal(e.gerar.disponivel, true, e.gerar.motivo);
  const t0 = Date.now(), r = await im.gerar({ pedido: 'A red bicycle leaning against a white wall, afternoon light, photograph', semente: 7 });
  let ultimo = '';
  assert.ok(await ate(() => { const x = im.trabalho(r.trabalho); const s = `${x.texto} ${x.progresso ? `${x.progresso.passo}/${x.progresso.passos}` : ''}`; if (s !== ultimo) console.log(`# REAL ${((Date.now() - t0) / 1000).toFixed(0)}s ${ultimo = s}`); return ['pronto', 'falhou', 'cancelado'].includes(x.estado); }, 19 * 60_000));
  const fim = im.trabalho(r.trabalho); assert.equal(fim.estado, 'pronto', fim.erro);
  const a = im.arquivo(fim.imagens[0]);
  console.log(`# REAL parede=${((Date.now() - t0) / 1000).toFixed(1)}s png=${a.caminho} bytes=${a.bytes}`);
  console.log(`# REAL ficha=${JSON.stringify(a.ficha)}`);
  assert.ok(a.caminho.startsWith(pasta)); assert.ok(a.bytes > 100_000);
  assert.equal(a.ficha.semente, 7); assert.equal(a.ficha.largura, 1024); assert.match(a.ficha.motor, /stable-diffusion/); assert.ok(a.ficha.sha256_modelo);
  assert.deepEqual(fs.readdirSync(path.join(pasta, 'biblioteca')).sort(), [path.basename(path.dirname(a.caminho)), 'indice.jsonl'].sort());
});
