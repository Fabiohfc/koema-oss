// Execute dentro de unshare -rn: nenhum provedor externo nem chave real participa desta prova.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once, EventEmitter } from 'node:events';
import { pastasDoApp } from '../servidor/plataforma/pastas.mjs';
import { separarRaizes } from '../servidor/plataforma/ambiente.mjs';
import { conversaFalaComFora } from '../servidor/plataforma/motores.mjs';
import { achar, noPath } from '../servidor/plataforma/binarios.mjs';
import { decidir, conferirPartida } from '../servidor/plataforma/partida.mjs';
import { gpusDoWindows, gpusDoNvidiaSmi, memDoMeminfo, lerMaquina, gpusDoSys } from '../servidor/plataforma/maquina.mjs';
import { portaLivre } from '../servidor/plataforma/portas.mjs';
import { abrirLinha, escolherTerminal, shellDaPlataforma } from '../servidor/plataforma/terminal.mjs';
import { criarTerminalLinha, tmuxDoTerminal } from '../servidor/plataforma/terminal_app.mjs';
import { cofreDeArquivo, cofreDoWindows } from '../servidor/plataforma/cofre.mjs';
import { criarSaude } from '../servidor/saude/saude.mjs';
import { criarAtualizacao } from '../servidor/saude/atualizacao.mjs';
import { criarPrimeira } from '../servidor/primeira/primeira.mjs';
import { opcoesDeModelo } from '../servidor/primeira/modelos_locais.mjs';
import { PACOTE, textoIdentidade, comIdentidade, naAssinatura, gerarIndice, habilidadesDoPacote } from '../servidor/identidade/identidade.mjs';
import { criarMemoriaLocal, bm25 } from '../servidor/identidade/memoria_local.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { abrirConfirmacao, liberarConfirmacao } from '../servidor/onda2/comum.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const temporaria = () => fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'onda19e-')));
const json = (p, d) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(d)); };

test('19e · pastas XDG e Windows, sem depender do SO que executa o teste', () => {
  const w = pastasDoApp({ plataforma: 'win32', casa: 'C:\\Users\\Pessoa', env: { APPDATA: 'D:\\Perfil', LOCALAPPDATA: 'D:\\Local' } });
  assert.equal(w.dados, 'D:\\Perfil\\koema-canvas');
  assert.equal(w.cache, 'D:\\Local\\koema-canvas\\cache');
  assert.deepEqual(separarRaizes('C:\\Pasta;D:\\Outra', 'win32'), ['C:\\Pasta', 'D:\\Outra']);
  assert.equal(pastasDoApp({ plataforma: 'linux', casa: '/casa', env: { XDG_DATA_HOME: 'relativo', XDG_CONFIG_HOME: '/cfg' } }).dados, '/casa/.local/share/koema-canvas');
  assert.equal(pastasDoApp({ plataforma: 'linux', casa: '/casa', env: { XDG_CONFIG_HOME: '/cfg' } }).config, '/cfg/koema-canvas');
  const d = decidir({ plataforma: 'win32', casa: 'C:\\Users\\Pessoa', env: {}, existe: () => false });
  assert.equal(d.modo, 'portatil'); assert.equal(d.kernel, null); assert.match(d.hub, /^C:\\/);
  assert.equal(decidir({ plataforma: 'linux', casa: '/casa', env: {}, existe: (p) => p === '/casa/.koema' }).modo, 'portatil');
  const dono = decidir({ plataforma: 'linux', casa: '/casa', env: {}, existe: (p) => p.endsWith('/koema.py') });
  assert.equal(dono.hub, '/casa/.koema/memoria'); assert.equal(dono.kernel, '/casa/.koema/koema.py'); // D887-2: sem hub em lugar nenhum, o padrão é o da Koema
  assert.equal(decidir({ plataforma: 'linux', casa: '/casa', env: {}, existe: (p) => p.endsWith('/koema.py') || p === '/casa/.claude/koema-memory' }).hub, '/casa/.claude/koema-memory'); // só o antigo existe: compatibilidade
  assert.ok(conferirPartida(dono, { aqui: '/copia/servidor', env: {} }));
  const vazio = decidir({ plataforma: 'linux', casa: '/casa', env: {}, existe: () => false });
  assert.match(conferirPartida(vazio, { aqui: '/copia/servidor', env: {}, doApp: false }), /não há pasta de dados de ensaio/);
  assert.equal(conferirPartida(vazio, { aqui: '/copia/servidor', env: {}, doApp: true }), null);
  assert.equal(conferirPartida(vazio, { aqui: '/copia/servidor', env: { KOEMA_UI_PORTATIL: '1' }, doApp: false }), null);
  const ensaio = decidir({ plataforma: 'linux', casa: '/casa', env: { KOEMA_UI_DADOS: '/ensaio/dados' }, existe: () => false });
  assert.equal(ensaio.dados, '/ensaio/dados'); assert.equal(conferirPartida(ensaio, { aqui: '/copia/servidor', env: {}, doApp: false }), null);
});

test('19e · descoberta Windows e não encontrado explícito', () => {
  const env = { Path: '.;C:\\Program Files\\Git\\cmd', PATHEXT: '.EXE;.CMD' };
  assert.equal(noPath('git', { plataforma: 'win32', env, existe: (p) => p === 'C:\\Program Files\\Git\\cmd\\git.exe' }), 'C:\\Program Files\\Git\\cmd\\git.exe');
  assert.match(achar('git', { env: { PATH: '' }, existe: () => false }).motivo, /não encontrado/);
  assert.equal(shellDaPlataforma({ plataforma: 'win32', env: {} }).programa, 'cmd.exe');
  assert.equal(escolherTerminal({}).id, 'linha');
});

test('19e · hardware ausente é null; interpreta Linux e Windows', async () => {
  assert.equal(memDoMeminfo('MemTotal: 8388608 kB\nMemAvailable: 4194304 kB').total_gib, 8);
  assert.equal(gpusDoWindows('[{"Name":"GPU","AdapterRAM":2147483648}]')[0].vram_gib, 2);
  assert.equal(gpusDoNvidiaSmi('GPU, 8192, 3')[0].vram_gib, 8);
  const m = await lerMaquina({ plataforma: 'win32', sistema: { cpus: () => [], totalmem: () => { throw Error(); }, freemem: () => { throw Error(); } } });
  assert.equal(m.ram.total_gib, null); assert.equal(m.cpu.modelo, null); assert.deepEqual(m.gpus, []);
  assert.ok(opcoesDeModelo({ ram_gib: 8 }).opcoes.find((x) => x.recomendado).cabe);
});

test('19e · defeito 7: GPU por /sys ignora a dock DisplayLink (evdi) e nunca inventa memória nem mostra o nome cru do card', () => {
  // Máquina de mentira: card0 e card2 são a dock DisplayLink (driver evdi — não é placa de vídeo), card1 é a GPU de verdade (amdgpu).
  const DRIVER = { card0: 'evdi', card1: 'amdgpu', card2: 'evdi' };
  const listar = () => ['card0', 'card1', 'card2', 'version'];
  const ENOENT = () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); };
  const ler = (p) => {
    if (p === '/sys/class/drm/card1/device/mem_info_vram_total') return String(16 * 1024 ** 3);
    if (p === '/sys/class/drm/card1/device/gpu_busy_percent') return '7';
    if (p === '/sys/class/drm/card1/device/product_name') return 'AMD Radeon Graphics';
    return ENOENT();
  };
  const lerLink = (p) => `../../../../bus/pci/drivers/${DRIVER[/card\d+/.exec(p)[0]]}`;
  const gpus = gpusDoSys({ listar, ler, lerLink });
  assert.equal(gpus.length, 1, 'a dock não conta como GPU');
  assert.deepEqual(gpus[0], { nome: 'AMD Radeon Graphics', vram_gib: 16, uso_pct: 7 });
  // Só dock, nenhuma placa de verdade: não trava, não inventa número e não mostra "card0" cru.
  const soDock = gpusDoSys({ listar: () => ['card0'], ler: ENOENT, lerLink: () => '../../../../bus/platform/drivers/evdi' });
  assert.equal(soDock.length, 1); assert.equal(soDock[0].nome, 'placa de vídeo integrada'); assert.equal(soDock[0].vram_gib, null);
});

test('19e · terminal em modo linha executa e fecha somente o próprio filho', async () => {
  const linha = abrirLinha({ pasta: temporaria(), env: { PATH: process.env.PATH } });
  try { linha.enviar('echo ONDA19E_LINHA'); let saida = ''; for (let i = 0; i < 40 && !saida.includes('ONDA19E_LINHA'); i++) { await pausa(25); saida += linha.ler().texto; } assert.match(saida, /ONDA19E_LINHA/); }
  finally { const terminou = new Promise((r) => linha.aoSair(r)); linha.fechar(); await terminou; }
});

test('19e · fallback do app preserva confirmação, raízes, token, Origin e bilhete de uso único', async () => {
  const pasta = temporaria(), token = 'a'.repeat(64), host = '127.0.0.1:45670';
  const terminal = criarTerminalLinha({ token, hosts: new Set([host]), raizes: [pasta], prefixo: 'k19e-', pty: null }); // fallback sem node-pty
  assert.equal(terminal.catalogo().modo, 'linha');
  await assert.rejects(() => terminal.abrir({ lancador: 'shell', pasta: path.dirname(pasta) }), (e) => e.status === 403);
  let confirmacao;
  try { await terminal.abrir({ lancador: 'shell', pasta }); assert.fail('abriu sem confirmação'); }
  catch (e) { assert.equal(e.status, 428); abrirConfirmacao(e.extra.pedido); confirmacao = liberarConfirmacao(e.extra.pedido).token; }
  const { sessao } = await terminal.abrir({ lancador: 'shell', pasta, confirmacao });
  const backend = tmuxDoTerminal(() => assert.fail('não deve chamar tmux'), { usarLinha: () => true });
  assert.equal(await backend(['list-sessions', '-F', '#{pane_current_path}']), '', 'cwd desconhecido nunca se apresenta como a pasta inicial: conserva aprovação do harness');
  class Socket extends EventEmitter { writable = true; dados = []; write(d) { this.dados.push(Buffer.from(d)); return true; } end(d) { if (d) this.write(d); this.writable = false; this.emit('close'); } }
  // Mesma classe do B5 (onda2/terminal.mjs): anexar em modo escrita também pede cartão aqui (terminal_app.mjs, modo linha).
  let confirmacaoAnexar;
  try { await terminal.anexar({ sessao, modo: 'escrita' }); assert.fail('anexou em escrita sem confirmação'); }
  catch (e) { assert.equal(e.status, 428); abrirConfirmacao(e.extra.pedido); confirmacaoAnexar = liberarConfirmacao(e.extra.pedido).token; }
  const preferido = await terminal.anexar({ sessao, modo: 'leitura' });
  const socket64 = new Socket();
  const req64 = { url: preferido.caminho, headers: { host, origin: `http://${host}`,
    'sec-websocket-key': Buffer.alloc(16).toString('base64'),
    'sec-websocket-protocol': `koema-term, tk64.${Buffer.from(token).toString('base64url')}, bilhete.${preferido.bilhete}` } };
  terminal.atendeUpgrade(req64, socket64);
  assert.match(socket64.dados[0].toString(), /101 Switching/, 'tk64 preferido'); socket64.end();
  const bilhete = await terminal.anexar({ sessao, modo: 'escrita', confirmacao: confirmacaoAnexar });
  const req = { url: bilhete.caminho, headers: { host, origin: `http://${host}`, 'sec-websocket-key': Buffer.alloc(16).toString('base64'), 'sec-websocket-protocol': `koema-term, tk.${token}, bilhete.${bilhete.bilhete}` } };
  const negado = new Socket(); terminal.atendeUpgrade({ ...req, headers: { ...req.headers, origin: 'http://127.0.0.1:9' } }, negado);
  assert.match(Buffer.concat(negado.dados).toString(), /403/);
  const socket = new Socket(); terminal.atendeUpgrade(req, socket); assert.match(socket.dados[0].toString(), /101 Switching/);
  const repetido = new Socket(); terminal.atendeUpgrade(req, repetido); assert.match(Buffer.concat(repetido.dados).toString(), /403/);
  try {
    const b = Buffer.from(JSON.stringify({ t: 'e', d: 'echo CANAL19E_OK\r' })), mask = Buffer.from([1, 2, 3, 4]);
    socket.emit('data', Buffer.concat([Buffer.from([0x81, 0x80 | b.length]), mask, Buffer.from(b.map((x, i) => x ^ mask[i % 4]))]));
    for (let i = 0; i < 30 && !Buffer.concat(socket.dados).toString().includes('CANAL19E_OK\\r\\n'); i++) await pausa(50);
    assert.match(Buffer.concat(socket.dados).toString(), /CANAL19E_OK/);
    assert.equal((await terminal.sessoes()).length, 1);
  } finally { socket.end(); terminal.fechar(); for (let i = 0; i < 30 && (await terminal.sessoes()).length; i++) await pausa(25); }
  assert.equal((await terminal.sessoes()).length, 0);
});

test('19e · saúde detecta e conserta pasta ausente e porta ocupada', async () => {
  const base = temporaria(), dados = path.join(base, 'dados');
  const preferida = 45670, sonda = async (p) => p !== preferida;
  {
    const livre = await portaLivre(preferida, { livre: sonda });
    assert.notEqual(livre.porta, preferida); assert.equal(livre.preferida, false);
    const saude = criarSaude({ dados, porta: livre.porta, portaPreferida: preferida, livre: sonda, arquivoPorta: path.join(dados, 'porta.json'), pastas: () => [{ nome: 'dados', caminho: dados }] });
    let s = await saude.verificar();
    assert.equal(s.itens.find((x) => x.id === 'pastas').estado, 'falha');
    assert.equal(s.itens.find((x) => x.id === 'porta').estado, 'atencao');
    await saude.consertar({ id: 'criar_pastas' }); await saude.consertar({ id: 'fixar_porta' });
    s = await saude.verificar();
    assert.equal(s.itens.find((x) => x.id === 'pastas').estado, 'ok'); assert.equal(s.itens.find((x) => x.id === 'porta').estado, 'ok');
  }
});

test('19e · cofres sobrevivem à recriação; DPAPI por contrato sem chamar Windows', async () => {
  const dir = temporaria(), a = cofreDeArquivo({ dir });
  assert.ok((await a.guardar('teste', 'segredo-ficticio')).ok);
  assert.equal((await cofreDeArquivo({ dir }).ler('teste')).segredo, 'segredo-ficticio');
  assert.ok(!(await a.guardar('../fora', 'x')).ok);
  const ps = cofreDoWindows({ dir: path.join(dir, 'win'), rodar: async (script, dado) => script.includes('::Protect(') ? Buffer.from(dado).toString('base64') : Buffer.from(dado, 'base64').toString() });
  assert.ok((await ps.guardar('teste', 'somente-falso')).ok); assert.equal((await ps.ler('teste')).segredo, 'somente-falso');
});

test('19e · atualização desligada não faz rede; manifesto local só informa', async () => {
  const dir = temporaria(), config = path.join(dir, 'config.json'); let chamadas = 0;
  const at = criarAtualizacao({ config, buscar: async () => { chamadas++; throw Error('rede indevida'); } });
  assert.ok((await at.procurar()).desligada); assert.equal(chamadas, 0);
  const manifesto = path.join(dir, 'manifesto.json'); json(manifesto, { versao: '99.0.0', notas: 'ensaio' }); json(config, { ligada: true, manifesto });
  assert.equal((await at.procurar()).ha, true); assert.equal(chamadas, 0);
});

test('19e · download só nasce depois da confirmação e usa processo simulado', async () => {
  let processos = 0;
  const p = criarPrimeira({ arquivo: path.join(temporaria(), 'primeira.json'), achar: () => ({ caminho: '/ollama-ficticio' }),
    exigeConfirmacao: (c) => { if (c.confirmacao !== 'clique-explicito') throw Error('confirmação necessária'); },
    criarProcesso: () => { processos++; return { on() {}, stdout: { on() {} }, stderr: { on() {} } }; } });
  assert.throws(() => p.baixar({ modelo: 'llama3.2:1b' }), /confirmação/); assert.equal(processos, 0);
  p.baixar({ modelo: 'llama3.2:1b', confirmacao: 'clique-explicito' }); assert.equal(processos, 1);
});

test('19e · primeira conversa retoma e nuvem exige opt-in a CADA conversa', async () => {
  const dados = temporaria(), arquivo = path.join(dados, 'primeira.json');
  const criar = () => criarPrimeira({ arquivo, dados, raizTrabalho: path.join(dados, 'area'), precisaPorModo: true, assinaturas: { fluxo: async function* () { yield 'falso'; } } });
  criar().passo({ passo: 'motor' }); assert.equal(criar().estado().passo, 'motor');
  json(arquivo, { concluida: true, motor: { tipo: 'conta', conta: 'codex', nome: 'Conta simulada', local: false } });
  const a = 's_' + 'a'.repeat(16), b = 's_' + 'b'.repeat(16), p = criar();
  assert.throws(() => p.motorDaConta(a), (e) => e.status === 409);
  assert.throws(() => p.consentir({ sessao: a, aceito: false }), (e) => e.status === 400);
  p.consentir({ sessao: a, aceito: true }); assert.equal(criar().consentimento(a).precisa, false);
  assert.equal(criar().consentimento(b).precisa, true);
  assert.throws(() => criar().motorDaConta(b), (e) => e.status === 409);
  assert.equal(typeof criar().motorDaConta(a), 'function');
  assert.equal(conversaFalaComFora(null, { tipo: 'conta', local: false }), true, 'conta padrão de fora não pode parecer motor local para as travas de memória');
  assert.equal(conversaFalaComFora({ local: true }, { tipo: 'conta', local: false }), false, 'fonte local escolhida na conversa tem precedência');
  assert.equal(conversaFalaComFora(null, null), false, 'comportamento legado do motor local');
});

test('19e · identidade local e CLI recebem o pacote; índice gerado e denylist opcional', async () => {
  const todos = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? todos(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  const texto = todos(PACOTE).map((p) => fs.readFileSync(p, 'utf8')).join('\n');
  const deny = process.env.KOEMA_IDENTIDADE_DENYLIST;
  if (deny) for (const termo of fs.readFileSync(deny, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))) assert.ok(!texto.toLocaleLowerCase('pt-BR').includes(termo.toLocaleLowerCase('pt-BR')), 'pacote contém termo da denylist (valor omitido)');
  else {
    assert.match(textoIdentidade(), /^# Koema: identidade inicial/);
    assert.doesNotMatch(textoIdentidade(), /TEXTO PROVISÓRIO: será escrito pelo responsável/);
  }
  assert.ok(habilidadesDoPacote().length >= 6);
  assert.equal(fs.readFileSync(path.join(PACOTE, 'indice_habilidades.tsv'), 'utf8'), gerarIndice());
  let recebido;
  const motor = comIdentidade(async function* (a) { recebido = a; yield { tipo: 'texto', delta: 'ok' }; });
  for await (const _ of motor({ mensagens: [{ role: 'user', content: 'oi' }] })) { /* consome */ }
  assert.equal(recebido.mensagens[0].content, textoIdentidade());
  assert.ok(naAssinatura({ mensagens: [{ role: 'user', content: 'oi' }] }).mensagens[0].content.includes(textoIdentidade()));
});

test('19e · BM25 encontra termos com acentos e memória começa vazia', () => {
  const m = criarMemoriaLocal({ dir: temporaria() }); assert.deepEqual(m.buscar('marfim'), []);
  m.guardar({ titulo: 'Reunião', conteudo: 'Projeto Marfim fecha na terça-feira.' });
  assert.match(criarMemoriaLocal({ dir: m.dir }).buscar('reuniao marfim')[0].texto, /terça/);
  assert.deepEqual(bm25([], 'qualquer'), []);
});

test('19e · memória pelo harness: aprovar nota, recriar mecanismo e recordar em OUTRA conversa', async () => {
  const home = temporaria(), raiz = path.join(home, 'area'), dir = path.join(home, 'harness'), notas = path.join(home, 'memoria');
  fs.mkdirSync(raiz);
  const passos = [[{ tipo: 'chamada', nome: 'propor_memoria', args: JSON.stringify({ titulo: 'Projeto Marfim', conteudo: 'O código do projeto Marfim é 7419.' }) }], [{ tipo: 'texto', delta: 'Nota salva.' }]];
  const montar = (motor) => {
    const memoria = criarMemoriaLocal({ dir: notas });
    return criarHarness({ home, raiz, dir, sincronizadas: { pastas: [], falhas: [] }, motor, efeitos: memoria.efeitos,
      leitura: { koema_recall: { descricao: 'Busca a memória local', parametros: { query: { type: 'string' } }, roda: ({ query }) => memoria.buscar(query), resumo: (r) => JSON.stringify(r) } } });
  };
  let h = montar(async function* () { yield* passos.shift() || []; });
  const primeira = h.novaSessao().sessao; h.definirModo(primeira, 'escrita_aprovada'); h.enviar(primeira, 'Guarde o código'); await h.espera(primeira);
  const a = h.desde(primeira).projecoes.aprovacoes.find((x) => x.estado === 'pendente'); assert.ok(a);
  try { h.responderAprovacao(a.id, { escolha: 'uma_vez' }); assert.fail('faltou confirmação'); }
  catch (e) { assert.equal(e.status, 428); abrirConfirmacao(e.extra.pedido); h.responderAprovacao(a.id, { escolha: 'uma_vez', texto: liberarConfirmacao(e.extra.pedido).token }); }
  await h.espera(primeira); assert.equal(criarMemoriaLocal({ dir: notas }).listar().length, 1);
  let turno = 0, lembrado = '';
  h = montar(async function* ({ mensagens }) {
    if (turno++ === 0) yield { tipo: 'chamada', nome: 'koema_recall', args: '{"query":"Marfim"}' };
    else { lembrado = JSON.stringify(mensagens); yield { tipo: 'texto', delta: 'O código é 7419.' }; }
  });
  const nova = h.novaSessao().sessao; assert.notEqual(nova, primeira); h.enviar(nova, 'Qual é o código do Marfim?'); await h.espera(nova);
  assert.match(lembrado, /7419/); assert.match(JSON.stringify(h.desde(nova)), /O código é 7419/);
});

async function subir(home, baseMotor, t) {
  const porta = (await portaLivre(0)).porta, chave = crypto.randomBytes(32).toString('hex');
  const env = { HOME: home, USERPROFILE: home, PATH: process.env.PATH, TMPDIR: process.env.TMPDIR || os.tmpdir(), KOEMA_UI_PORTATIL: '1', KOEMA_UI_PORT: String(porta), KOEMA_UI_CHAVE_FD: '3',
    KOEMA_PRIMEIRA_MOTORES: JSON.stringify([{ id: 'falso', nome: 'Motor do teste', base: baseMotor }]), KOEMA_LLM_URL: baseMotor.replace(/\/v1$/, ''), KOEMA_GATEWAY_PORT: '9', KOEMA_UI_SEM_DECISAO: '1' };
  const filho = spawn(process.execPath, [path.join(RAIZ, 'servidor/koema-ui.mjs')], { env, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
  filho.stdio[3].on('error', () => {}).end(chave + '\n');
  let log = ''; filho.stdout.on('data', (x) => { log += x; }); filho.stderr.on('data', (x) => { log += x; });
  const fechar = async () => { if (filho.exitCode !== null || filho.signalCode) return; const fim = once(filho, 'exit'); filho.kill(); await fim; };
  t.after(fechar);
  const origem = `http://127.0.0.1:${porta}`; let html = '';
  for (let i = 0; i < 120; i++) {
    if (filho.exitCode !== null) assert.fail('ponte não subiu: ' + log.slice(-1800));
    try { html = await (await fetch(origem)).text(); if (html.includes('koema-token')) break; } catch { /* partida */ }
    await pausa(50);
  }
  const token = /name="koema-token" content="([a-f0-9]+)"/.exec(html)?.[1]; assert.ok(token, 'token do HTML');
  const pede = async (metodo, rota, corpo, extra = {}) => {
    const r = await fetch(origem + rota, { method: metodo, headers: { 'x-koema-token': token, origin: origem, 'content-type': 'application/json', ...extra }, ...(metodo === 'POST' ? { body: JSON.stringify(corpo || {}) } : {}) });
    return { status: r.status, dado: await r.json() };
  };
  const post = async (rota, corpo) => { const r = await pede('POST', rota, corpo); assert.equal(r.status, 200, `${rota}: ${JSON.stringify(r.dado)}`); return r.dado; };
  const aguardar = async (sessao, condicao) => { for (let i = 0; i < 160; i++) { const r = await pede('GET', `/api/k/h/sessao?id=${sessao}&desde=0`); if (condicao(r.dado)) return r.dado; await pausa(50); } assert.fail('conversa não chegou ao estado esperado'); };
  return { post, pede, fechar, aguardar, html, chave, pid: filho.pid };
}

test('19e · EMPTY HOME, primeira conversa, resposta, nota aprovada e recall em nova conversa após reinício', { timeout: 45000 }, async (t) => {
  const home = path.join(temporaria(), 'casa'); fs.mkdirSync(home);
  const recebidos = [], falso = http.createServer(async (req, res) => {
    if (req.url.endsWith('/models')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'motor-teste' }] })); }
    if (!req.url.endsWith('/chat/completions')) { res.writeHead(404); return res.end(); }
    let b = ''; for await (const p of req) b += p;
    const c = JSON.parse(b); recebidos.push(c);
    const ultima = c.messages.at(-1), texto = c.messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
    let delta;
    if (ultima.role === 'tool') delta = { content: `Registro lembrado: ${ultima.content}` };
    else if (texto.includes('GUARDAR_MARFIM')) delta = { tool_calls: [{ index: 0, id: 'call-nota', type: 'function', function: { name: 'propor_memoria', arguments: JSON.stringify({ titulo: 'Projeto Marfim', conteudo: 'O projeto Marfim usa o código 7419.' }) } }] };
    else if (texto.includes('LEMBRAR_MARFIM')) delta = { tool_calls: [{ index: 0, id: 'call-recall', type: 'function', function: { name: 'koema_recall', arguments: '{"query":"Marfim"}' } }] };
    else delta = { content: 'pronto, estou respondendo pelo motor local' };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`);
  });
  falso.listen(0, '127.0.0.1'); await once(falso, 'listening'); t.after(async () => { falso.closeAllConnections(); await new Promise((r) => falso.close(r)); });
  const base = `http://127.0.0.1:${falso.address().port}/v1`;
  let p = await subir(home, base, t);
  assert.match(p.html, /<title>Koema<\/title>/);
  assert.equal((await p.pede('GET', '/api/k/o2/primeira/estado')).dado.precisa, true);
  assert.equal((await p.pede('POST', '/api/k/o2/primeira/passo', { passo: 'motor' }, { 'x-koema-token': '' })).status, 403);
  await p.post('/api/k/o2/primeira/passo', { passo: 'computador' });
  const pc = (await p.pede('GET', '/api/k/o2/primeira/computador')).dado; assert.equal(pc.motores.locais[0].id, 'falso');
  await p.post('/api/k/o2/primeira/motor/local', { id: 'falso' });
  assert.equal((await p.post('/api/k/o2/primeira/testar')).teste.ok, true);
  await p.post('/api/k/o2/primeira/padroes/aplicar');
  const fim = await p.post('/api/k/o2/primeira/concluir', { papel: 'operacoes' });
  await p.post('/api/k/h/enviar', { sessao: fim.sessao, texto: 'Olá' });
  await p.aguardar(fim.sessao, (e) => e.eventos.some((x) => x.type === 'message.end' && /pronto/.test(x.payload.text)));
  assert.ok(recebidos.some((c) => c.messages.some((m) => m.role === 'system' && m.content.includes(textoIdentidade()))));
  assert.ok(recebidos.every((c) => !JSON.stringify(c.messages).includes('TEXTO PROVISÓRIO')));
  await p.aguardar(fim.sessao, (e) => e.projecoes.status === 'idle');
  // TIME-PORTATIL 1.1.4 (item 2 + ordem de fábrica, F4): abrir NÃO cria a área; a escrita já vale em modo aprovação e a área nasce na
  // primeira escrita aprovada (provado em teste/time114_item4_teste.mjs).
  // r23 (decisão do Fábio, 30/11): o primeiro uso (`concluir`) agora cria a pasta de trabalho sozinho, para o padrão escreve-com-aprovação valer; abrir o app depois não cria nada.
  assert.equal(fs.existsSync(path.join(home, 'Koema-area')), true, 'r23: o primeiro uso prepara a pasta de trabalho');
  assert.equal((await p.pede('GET', '/api/k/h/estado')).dado.escrita, true, 'escrita liberada de fábrica, com aprovação');
  await p.fechar();
  p = await subir(home, base, t);
  await p.post('/api/k/h/modo', { sessao: fim.sessao, modo: 'escrita_aprovada' });
  await p.post('/api/k/h/enviar', { sessao: fim.sessao, texto: 'GUARDAR_MARFIM: guarde esta informação' });
  const e = await p.aguardar(fim.sessao, (e) => e.projecoes.status === 'waiting_approval'), a = e.projecoes.aprovacoes.at(-1);
  const corpo = { id: a.id, escolha: 'uma_vez', texto: a.texto };
  const previa = await p.pede('POST', '/api/k/h/aprovacao/responder', corpo); assert.equal(previa.status, 428);
  const abertura = await p.post('/api/k/o2/confirmar/abrir', { pedido: previa.dado.pedido });
  const libera = await p.pede('POST', '/api/k/o2/confirmar/liberar', { pedido: previa.dado.pedido }, { 'x-koema-app': p.chave });
  assert.equal(libera.status, 200, JSON.stringify({ abertura, erro: libera.dado.erro }));
  await p.post('/api/k/h/aprovacao/responder', { ...corpo, texto: libera.dado.token });
  await p.aguardar(fim.sessao, (e) => e.eventos.some((x) => x.type === 'side.effect'));
  await p.fechar();
  p = await subir(home, base, t);
  assert.equal((await p.pede('GET', '/api/k/o2/primeira/estado')).dado.precisa, false);
  const nova = await p.post('/api/k/h/sessao/nova'); assert.notEqual(nova.sessao, fim.sessao);
  await p.post('/api/k/h/enviar', { sessao: nova.sessao, texto: 'LEMBRAR_MARFIM: qual é o código?' });
  await p.aguardar(nova.sessao, (e) => e.eventos.some((x) => x.type === 'message.end' && /7419/.test(x.payload.text)));
  const prefs = JSON.parse(fs.readFileSync(path.join(pastasDoApp({ casa: home, env: {} }).dados, 'prefs_servidor.json'), 'utf8'));
  assert.equal(prefs.confiarPastasAutomaticamente, false); assert.deepEqual(prefs.raizesProjeto, []);
  await p.fechar(); assert.equal(fs.existsSync(path.join(home, '.koema')), false);
});

test('19e · nomes visíveis e ícones não são o hexágono antigo', () => {
  const main = fs.readFileSync(path.join(RAIZ, 'electron/main.ts'), 'utf8'), pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json')));
  assert.ok(!main.includes('Koema Canvas')); assert.equal(pkg.build.productName, 'Koema');
  assert.equal(pkg.build.appId, 'com.koema.canvas'); assert.ok(pkg.build.linux.target.includes('deb'));
  const hash = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  const antigo = path.join(RAIZ, '../koema_canvas_v2_onda18_integra2/public/koema_icon.svg');
  if (fs.existsSync(antigo)) assert.notEqual(hash(path.join(RAIZ, 'build/icon.png')), hash(antigo));
  for (const n of [16, 24, 32, 48, 64, 128, 256, 512]) assert.ok(fs.statSync(path.join(RAIZ, `build/icons/${n}x${n}.png`)).size > 100);
  assert.equal(fs.readFileSync(path.join(RAIZ, 'build/icon.ico')).readUInt16LE(4), 7);
  for (const relativo of ['src/App.tsx', 'src/nav.ts', 'src/v2/Config.tsx', 'index.html', 'public/manifest.json']) assert.ok(!fs.readFileSync(path.join(RAIZ, relativo), 'utf8').includes('Koema Canvas'), relativo);
  // build:web pode existir sem um novo build Electron. Os dist de desktop
  // antigos não descrevem estas fontes; o teste de pacote confere o desktop.
  for (const relativo of ['dist-web/assets']) {
    const dir = path.join(RAIZ, relativo);
    if (fs.existsSync(dir)) for (const n of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) assert.ok(!fs.readFileSync(path.join(dir, n), 'utf8').includes('Koema Canvas'), 'nome visível no código compilado');
  }
});

test('19e · pacote Linux contém ponte, renderer e ícones do avatar', (t) => {
  const resources = path.join(RAIZ, 'dist/linux-unpacked/resources');
  const asar = path.join(resources, 'app.asar');
  const fontes = ['package.json', 'electron/main.ts', 'servidor/koema-ui.mjs', 'servidor/plataforma/partida.mjs', 'build/icon.png'];
  if (!fs.existsSync(asar) || fs.statSync(asar).mtimeMs < Math.max(...fontes.map((p) => fs.statSync(path.join(RAIZ, p)).mtimeMs))) return t.skip('nenhum pacote Linux destas fontes foi construído; gerar com npm run build e repetir este teste');
  assert.ok(fs.existsSync(path.join(resources, 'servidor/koema-ui.mjs')));
  assert.ok(fs.existsSync(path.join(resources, 'dist-web/index.html')));
  for (const n of [16, 32, 48, 256]) {
    const arq = `icones/${n}x${n}.png`, esperado = fs.readFileSync(path.join(RAIZ, `build/icons/${n}x${n}.png`));
    assert.deepEqual(fs.readFileSync(path.join(resources, arq)), esperado);
  }
});
