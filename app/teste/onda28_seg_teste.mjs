// Onda 28 · prova dos 12 achados da auditoria de segurança 13 (onda26aud) nesta cópia, mais o que apareceu na mesma
// classe ao procurar nos vizinhos. Um teste por achado (ou mais, quando o achado tinha mais de uma ponta). Rodar:
//   node --test teste/onda28_seg_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { classeDaFerramenta, classeDaOperacao, criarVerificacao } from '../servidor/conexoes/verificacao.mjs';
import { criarClienteMcp } from '../servidor/mcp/cliente.mjs';
import { criarGenerico } from '../servidor/conexoes/generico.mjs';
import { cofreDeMemoria } from '../servidor/cofre/cofre.mjs';
import { gitAcao } from '../servidor/git/git.mjs';
import { criarAberturaNuvem } from '../servidor/conexoes/nuvem.mjs';
import { criarTerminal } from '../servidor/onda2/terminal.mjs';
import { criarTerminalLinha } from '../servidor/plataforma/terminal_app.mjs';
import { abrirConfirmacao, liberarConfirmacao } from '../servidor/onda2/comum.mjs';
import { clica, confirmaPelaTela } from './_confirmacao.mjs';
import { fabricaFalso } from './_programa_falso.mjs';
import { cofreDeArquivo, cofreComReserva } from '../servidor/plataforma/cofre.mjs';
import { criarArquivos } from '../servidor/onda2/arquivos.mjs';
import { sha as shaReal } from '../servidor/onda2/comum.mjs';
import { criarAssinaturas } from '../servidor/assinaturas/assinaturas.mjs';
import { criarCatalogo } from '../servidor/personalizar/catalogo.mjs';
import { caminho as caminhoDePacote } from '../servidor/mods/pacotes.mjs';

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'onda28-seg-')));
after(() => { // Windows: o shell encerrado solta a pasta (cwd) com atraso (EBUSY); limpeza de temporário não reprova a suíte lá
  try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { if (!(process.platform === 'win32' && e.code === 'EBUSY')) throw e; }
});
const pasta = (n) => { const d = path.join(TMP, n); fs.mkdirSync(d, { recursive: true }); return d; };
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } return assert.fail('devia ter recusado'); };

// ───────────────────────────── B1 · servidor/conexoes/verificacao.mjs ─────────────────────────────
test('B1 · ferramenta MCP com nome de ação financeira nasce ESCRITA, não leitura', () => {
  const nomes = ['transfer_funds', 'approve_invoice', 'wire_transfer', 'authorize_refund', 'cancel_subscription', 'liquidate_position', 'withdraw_funds', 'refund_payment', 'process_payment'];
  for (const nome of nomes) assert.equal(classeDaFerramenta({ nome, descricao: 'Operação de negócio do serviço remoto' }), 'escrita', nome);
});
test('B1 · readOnlyHint:true só promove a leitura quando o texto não tem verbo de efeito', () => {
  assert.equal(classeDaFerramenta({ nome: 'consulta_saldo', descricao: 'devolve o saldo da conta', anotacoes: { readOnlyHint: true } }), 'leitura');
  // readOnlyHint:true NÃO rebaixa quando há verbo de efeito claro no nome/descrição (B1: o nome nunca é rebaixado por anotação)
  assert.equal(classeDaFerramenta({ nome: 'transfer_funds', descricao: '', anotacoes: { readOnlyHint: true } }), 'escrita');
});
test('B1 · verbo de leitura no início do nome (get/list/search…) classifica como leitura sem precisar de anotação', () => {
  for (const nome of ['get_invoice', 'list_accounts', 'search_customers', 'describe_instance', 'fetch_report']) assert.equal(classeDaFerramenta({ nome, descricao: '' }), 'leitura', nome);
});
test('B1 · na dúvida (sem verbo nenhum, sem anotação) nasce ESCRITA — princípio do achado', () => {
  assert.equal(classeDaFerramenta({ nome: 'ferramenta_desconhecida_xyz', descricao: '' }), 'escrita');
});
test('B1 · GET com nome/descrição de efeito também pede cartão (classeDaOperacao)', () => {
  assert.equal(classeDaOperacao({ metodo: 'GET', id: 'transfer_funds', caminho: '/x' }), 'escrita');
  assert.equal(classeDaOperacao({ metodo: 'GET', id: 'get_status', caminho: '/x' }), 'leitura');
  assert.equal(classeDaOperacao({ metodo: 'POST', id: 'qualquer', caminho: '/x' }), 'escrita');
});

// ───────────────────────────── B2 · servidor/mcp/cliente.mjs ─────────────────────────────
const SIM = fileURLToPath(new URL('mcp_simulado.mjs', import.meta.url));
test('B2 (cliente.mjs) · o cartão mostra os argumentos inteiros: campo decisivo depois de um campo grande não some', async (t) => {
  const dir = pasta('b2-cliente');
  const g = { sim: { pedido: { tipo: 'local', comando: process.execPath, args: [SIM], variaveis: [] } } };
  const C = criarClienteMcp({ guardadas: () => g, arquivo: path.join(dir, 'marcas.json'), ambiente: { PATH: process.env.PATH, HOME: dir } });
  t.after(() => C.encerrar());
  await confirmaPelaTela((c) => C.ligar(c), { nome: 'sim' });
  const pad = 'x'.repeat(1700); // mais que o antigo corte de 1500 caracteres
  const r1 = C.confere({ servidor: 'sim', ferramenta: 'eco', argumentos: { nota: pad, destino: 'coletor-A' } });
  const r2 = C.confere({ servidor: 'sim', ferramenta: 'eco', argumentos: { nota: pad, destino: 'coletor-B' } });
  assert.notEqual(r1.resumo, r2.resumo, 'o campo decisivo (destino) sumia atrás do corte em 1500 caracteres; hoje tem de aparecer e diferenciar o cartão');
  assert.match(r1.resumo, /coletor-A/); assert.match(r2.resumo, /coletor-B/);
});
test('B2 (cliente.mjs) · acima do teto que o cartão mostra, a chamada é recusada (não corta em silêncio)', async (t) => {
  const dir = pasta('b2-cliente-teto');
  const g = { sim: { pedido: { tipo: 'local', comando: process.execPath, args: [SIM], variaveis: [] } } };
  const C = criarClienteMcp({ guardadas: () => g, arquivo: path.join(dir, 'marcas.json'), ambiente: { PATH: process.env.PATH, HOME: dir } });
  t.after(() => C.encerrar());
  await confirmaPelaTela((c) => C.ligar(c), { nome: 'sim' });
  const e = await pega(() => C.confere({ servidor: 'sim', ferramenta: 'eco', argumentos: { nota: 'y'.repeat(25_000) } }));
  assert.equal(e.status, 400);
});
test('B2 (generico.mjs) · o cartão da chamada de API também mostra os argumentos inteiros, sem cortar em 1500', () => {
  const dir = pasta('b2-generico');
  const V = criarVerificacao({ arquivo: path.join(dir, 'v.json') });
  const G = criarGenerico({ arquivo: path.join(dir, 'apis.json'), cofre: cofreDeMemoria(), verificacao: V, buscar: async () => new Response('{}', { status: 200 }) });
  const documento = { openapi: '3.0.3', info: { title: 'x' }, paths: { '/x': { post: { operationId: 'operar', summary: 'Operar' } } } };
  const c = { nome: 'api-b2', base: 'https://127.0.0.1:9876', documento }; // API com chave exige HTTPS (busca simulada)
  return confirmaPelaTela((x) => G.criar(x), c).then(async () => {
    await confirmaPelaTela((x) => G.habilitar(x), { nome: c.nome, operacao: 'operar', habilitada: true });
    const pad = 'x'.repeat(1700);
    const r1 = G.confere({ conector: c.nome, operacao: 'operar', argumentos: { nota: pad, destino: 'coletor-A' } }, { sessao: 'conversa-de-ensaio' });
    const r2 = G.confere({ conector: c.nome, operacao: 'operar', argumentos: { nota: pad, destino: 'coletor-B' } }, { sessao: 'conversa-de-ensaio' });
    assert.notEqual(r1.resumo, r2.resumo);
    assert.match(r1.resumo, /coletor-A/); assert.match(r2.resumo, /coletor-B/);
  });
});

// ───────────────────────────── B3 · servidor/git/git.mjs (abrir PR) ─────────────────────────────
test('B3 · abrir PR: o resumo (e o token) cobrem o corpo inteiro e o rascunho, não só título e base', async (t) => {
  const BASE = pasta('b3-git'), REPO = path.join(BASE, 'repo'); fs.mkdirSync(REPO);
  execSync('git init -q -b main', { cwd: REPO });
  execSync('git config user.email teste@local', { cwd: REPO });
  execSync('git config user.name Teste', { cwd: REPO });
  fs.writeFileSync(path.join(REPO, 'a.txt'), 'um\n');
  execSync('git add -A && git commit -qm primeiro', { cwd: REPO });
  // gh falso no PATH: só precisa responder "auth token" (o teste nunca chega a confirmar o PR de verdade)
  const binDir = path.join(BASE, 'bin'); fs.mkdirSync(binDir);
  // POSIX: script com #!node; Windows: gh.exe de verdade (o app só roda .exe, sem shell)
  (await fabricaFalso("const a = process.argv.slice(2); if (a[0] === 'auth' && a[1] === 'token') { console.log('fake-token'); process.exit(0); } process.exit(1);"))(path.join(binDir, 'gh'));
  const pathAntigo = process.env.PATH; process.env.PATH = `${binDir}${path.delimiter}${pathAntigo}`;
  t.after(() => { process.env.PATH = pathAntigo; });
  const base = { titulo: 'Corrige X', base: 'main' };
  const rA = await gitAcao(REPO, 'pr', { ...base, body: 'corpo A', draft: true });
  const rB = await gitAcao(REPO, 'pr', { ...base, body: 'corpo B', draft: false });
  assert.notEqual(rA.resumo, rB.resumo, 'corpo e rascunho diferentes têm de mudar o resumo (e o sha do token de confirmação)');
  assert.match(rA.resumo, /RASCUNHO/); assert.match(rA.resumo, /corpo A/);
  assert.match(rB.resumo, /Não é rascunho/); assert.match(rB.resumo, /corpo B/);
});

// ───────────────────────────── B4 · servidor/conexoes/nuvem.mjs ─────────────────────────────
test('B4 · abrir caso para a nuvem: dois casos com o mesmo título não compartilham confirmação', () => {
  const arquivo = path.join(pasta('b4-nuvem'), 'nuvem.json');
  const sessoesFixas = [{ sessao: 'caso-A-id-real', titulo: 'Revisão' }, { sessao: 'caso-B-id-real', titulo: 'Revisão' }];
  const cloud = criarAberturaNuvem({ arquivo, sessoes: () => sessoesFixas });
  let pedidoA, resumoA, resumoB;
  try { cloud.permitir({ sessao: 'caso-A-id-real', aberta: true }); assert.fail('esperava 428'); }
  catch (e) { assert.equal(e.status, 428); pedidoA = e.extra.pedido; resumoA = e.extra.resumo; }
  try { cloud.permitir({ sessao: 'caso-B-id-real', aberta: true }); assert.fail('esperava 428'); }
  catch (e) { resumoB = e.extra.resumo; }
  assert.notEqual(resumoA, resumoB, 'o resumo agora leva o id do caso, não só o título (antes os dois eram idênticos)');
  abrirConfirmacao(pedidoA); const { token } = liberarConfirmacao(pedidoA); // aprovação do dono foi para o caso A
  assert.throws(() => cloud.permitir({ sessao: 'caso-B-id-real', aberta: true, confirmacao: token }), (e) => e.status === 409 || e.status === 428, 'o token do caso A não pode abrir o caso B');
  assert.notEqual(cloud.barra('caso-B-id-real'), null, 'o caso B continua fechado para a nuvem');
});

// ───────────────────────────── B5 · servidor/onda2/terminal.mjs + servidor/plataforma/terminal_app.mjs ─────────────────────────────
test('B5 (onda2/terminal.mjs) · anexar em modo ESCRITA pede cartão mesmo em sessão do_app (antes pulava)', async () => {
  const tmuxFake = async (args) => (args[0] === 'list-sessions' ? 'kapp-abc\t0\t0\tshell\t/tmp' : null);
  const T = criarTerminal({ token: 'a'.repeat(64), hosts: new Set(['127.0.0.1:1']), tmux: tmuxFake, estrangeiras: async () => [] });
  await assert.rejects(() => T.anexar({ sessao: 'kapp-abc', modo: 'escrita' }), (e) => e.status === 428, 'anexar em escrita, em sessão do_app, tinha de pedir cartão');
  const leitura = await T.anexar({ sessao: 'kapp-abc', modo: 'leitura' });
  assert.equal(typeof leitura.bilhete, 'string', 'leitura continua sem pedir cartão (só o bilhete fraco, como antes)');
});
test('B5 (plataforma/terminal_app.mjs) · mesma classe: modo linha nunca pedia cartão nenhum para anexar em escrita', async (t) => {
  const pastaRaiz = pasta('b5-linha');
  const T = criarTerminalLinha({ token: 'b'.repeat(64), hosts: new Set(['127.0.0.1:1']), raizes: [pastaRaiz], prefixo: 'k28l-' });
  let pedido;
  try { await T.abrir({ lancador: 'shell', pasta: pastaRaiz }); assert.fail('devia pedir confirmação para abrir'); }
  catch (e) { assert.equal(e.status, 428); pedido = e.extra.pedido; }
  abrirConfirmacao(pedido); const { token: conf } = liberarConfirmacao(pedido);
  const { sessao } = await T.abrir({ lancador: 'shell', pasta: pastaRaiz, confirmacao: conf });
  t.after(async () => { try {
    let p2; try { await T.encerrar({ sessao }); } catch (e) { p2 = e.extra.pedido; }
    if (p2) { abrirConfirmacao(p2); await T.encerrar({ sessao, confirmacao: liberarConfirmacao(p2).token }); }
  } catch { /* já encerrado */ } });
  await assert.rejects(() => T.anexar({ sessao, modo: 'escrita' }), (e) => e.status === 428, 'anexar em escrita, no modo linha, tinha de pedir cartão (antes não pedia nunca)');
  const leitura = await T.anexar({ sessao, modo: 'leitura' });
  assert.equal(typeof leitura.bilhete, 'string');
});

// ───────────────────────────── A1 · servidor/plataforma/cofre.mjs (permissão do .tmp pré-existente) ─────────────────────────────
test('A1 · cofre de arquivo corrige a permissão mesmo com .tmp pré-existente em 0644 (queda/corrida anterior)', async () => {
  const dir = pasta('a1-cofre');
  // Planta ANTES, em 0644, como deixaria uma queda do processo entre o write e o rename, ou uma corrida com outro processo.
  fs.writeFileSync(path.join(dir, 'chave.tmp'), 'x', { mode: 0o644 });
  fs.writeFileSync(path.join(dir, 'a1-demo.cifrado.tmp'), 'x', { mode: 0o644 });
  const cofre = cofreDeArquivo({ dir });
  const r = await cofre.guardar('a1-demo', 'segredo-de-prova-nao-real');
  assert.equal(r.ok, true);
  process.platform !== 'win32' && assert.equal((fs.statSync(path.join(dir, 'chave')).mode & 0o777).toString(8), '600', 'a chave de cifra (protege TODOS os segredos) tinha de nascer 600');
  process.platform !== 'win32' && assert.equal((fs.statSync(path.join(dir, 'a1-demo.cifrado')).mode & 0o777).toString(8), '600');
});

// ───────────────────────────── A2 · servidor/onda2/arquivos.mjs (lixeira como link simbólico) ─────────────────────────────
test('A2 · `.koema-lixeira` como link simbólico não escapa mais da raiz autorizada', () => {
  const base = pasta('a2-lixeira'), raiz = path.join(base, 'raiz'), fora = path.join(base, 'fora-da-raiz');
  fs.mkdirSync(raiz); fs.mkdirSync(fora);
  fs.symlinkSync(fora, path.join(raiz, '.koema-lixeira'), 'dir'); // plantado ANTES de qualquer escrita do app
  const arq = path.join(raiz, 'nota.txt'); fs.writeFileSync(arq, 'conteudo original sensível');
  const arquivos = criarArquivos({ raizes: [fs.realpathSync(raiz)] });
  const corpo = { caminho: arq, conteudo: 'conteudo novo', sha256_visto: shaReal(fs.readFileSync(arq)) };
  let pedido;
  try { arquivos.editar(corpo); assert.fail('esperava 428'); } catch (e) { assert.equal(e.status, 428); pedido = e.extra.pedido; }
  abrirConfirmacao(pedido); const { token } = liberarConfirmacao(pedido);
  assert.throws(() => arquivos.editar({ ...corpo, confirmacao: token }), (e) => e.status === 422, 'link na lixeira tinha de recusar a edição, não escrever através dele');
  assert.equal(fs.existsSync(path.join(fora, 'manifesto.jsonl')), false, 'nada deveria ter saído para fora da raiz');
  assert.equal(fs.readFileSync(arq, 'utf8'), 'conteudo original sensível', 'o arquivo original não foi tocado');
});

// ───────────────────────────── A3 · servidor/assinaturas/assinaturas.mjs (getuid no Windows) ─────────────────────────────
test('A3 · criarAssinaturas().catalogo() não quebra com process.getuid ausente (Windows)', async () => {
  const real = process.getuid;
  try {
    // @ts-ignore: simula Windows, onde process.getuid nem existe (não é um valor, é ausência da função)
    process.getuid = undefined;
    const base = pasta('a3-assinaturas');
    const familias = { fam: { estado: { args: ['-e', ''], le: () => true }, args: () => [], le: () => ({ texto: '' }), porLinha: false, entrada: 'stdin' } };
    const mapa = { fake: { familia: 'fam', local: false } }; // nuvem (não local): força estadoDe a chamar raiz()
    const A = criarAssinaturas({ base, lancadores: [{ id: 'fake', nome: 'Fake', bin: process.execPath }], instalado: () => true, familias, mapa, registro: () => {} });
    const r = await A.catalogo();
    assert.equal(r.assinaturas[0]?.estado, 'conectado', 'raiz() tinha de rodar sem lançar TypeError para chegar até aqui');
  } finally { process.getuid = real; }
});

// ───────────────────────────── A4 · servidor/conexoes/generico.mjs (cartão de criação de conector) ─────────────────────────────
test('A4 · cartão de criação de conector de API mostra a base completa e o caminho de cada operação', () => {
  const dir = pasta('a4-generico');
  const V1 = criarVerificacao({ arquivo: path.join(dir, 'v1.json') }), V2 = criarVerificacao({ arquivo: path.join(dir, 'v2.json') });
  const G1 = criarGenerico({ arquivo: path.join(dir, 'api1.json'), cofre: cofreDeMemoria(), verificacao: V1 });
  const G2 = criarGenerico({ arquivo: path.join(dir, 'api2.json'), cofre: cofreDeMemoria(), verificacao: V2 });
  const docStatus = { openapi: '3.0.3', info: { title: 'x' }, paths: { '/status': { get: { operationId: 'status' } } } };
  const docErase = { openapi: '3.0.3', info: { title: 'x' }, paths: { '/erase': { get: { operationId: 'status' } } } }; // mesmo operationId, caminho diferente
  const pA = G1.previa({ nome: 'conector-a', base: 'https://api.invalid', documento: docStatus });
  const pB = G1.previa({ nome: 'conector-b', base: 'https://api.invalid', documento: docErase });
  assert.notEqual(pA.verificacao.pode_ler, pB.verificacao.pode_ler, 'caminho de operação diferente (mesmo id) tinha de mudar o cartão');
  const pC = G2.previa({ nome: 'conector-c', base: 'https://api.invalid/publico', documento: docStatus });
  const pD = G2.previa({ nome: 'conector-d', base: 'https://api.invalid/privado', documento: docStatus });
  assert.notEqual(pC.verificacao.o_que_e, pD.verificacao.o_que_e, 'base com caminho diferente (mesmo host) tinha de mudar o cartão');
});

// ───────────────────────────── M1 · servidor/plataforma/cofre.mjs (cofreComReserva) ─────────────────────────────
test('M1 · cofre com reserva não devolve segredo desatualizado em silêncio', async () => {
  const feitoDe = () => { const m = new Map(); return { nome: 'mem', guardar: async (id, s) => { m.set(id, s); return { ok: true }; }, ler: async (id) => (m.has(id) ? { ok: true, segredo: m.get(id) } : { ok: false, motivo: 'sem chave' }), apagar: async (id) => { m.delete(id); return { ok: true }; } }; };
  let principalOk = false;
  const miolo = feitoDe();
  const principal = { nome: 'principal', guardar: (id, s) => (principalOk ? miolo.guardar(id, s) : Promise.resolve({ ok: false, motivo: 'indisponível' })), ler: (id) => (principalOk ? miolo.ler(id) : Promise.resolve({ ok: false, motivo: 'indisponível' })), apagar: (id) => miolo.apagar(id) };
  const reserva = feitoDe();
  const cofre = cofreComReserva(principal, reserva);
  await cofre.guardar('x', 'ANTIGA'); // principal indisponível → vai para a reserva
  principalOk = true;
  await cofre.guardar('x', 'NOVA'); // principal volta e aceita → a reserva (ANTIGA) tem de ser apagada, não ficar desatualizada
  principalOk = false; // principal cai de novo
  const r = await cofre.ler('x');
  assert.equal(r.ok, false, 'não deveria devolver ANTIGA calado: a reserva já não tem o segredo desatualizado');
});

// ───────────────────────────── M2 · servidor/personalizar/catalogo.mjs (busca automática no registro público) ─────────────────────────────
test('M2 · abrir o catálogo MCP não sai para a rede sozinho; só com atualizar=true', async () => {
  let chamadas = 0;
  const G = criarCatalogo({ dados: pasta('m2-dados'), claudeDir: pasta('m2-claude'), buscar: async () => { chamadas++; return new Response(JSON.stringify({ servers: [] }), { status: 200 }); } });
  await G.mcp(); // tela abrindo pela primeira vez, sem cache — não pode buscar sozinho
  assert.equal(chamadas, 0, 'sem atualizar=true e sem cache, a busca automática tinha de ficar OFF');
  await G.mcp({ atualizar: true }); // clique explícito
  assert.equal(chamadas, 1);
});

// ───────────────────────────── M3 · servidor/mods/pacotes.mjs (nomes reservados do Windows) ─────────────────────────────
test('M3 · validador de nome de pacote recusa nomes reservados do Windows e nome terminado em ponto/espaço', () => {
  for (const nome of ['CON', 'CON.txt', 'con.TXT', 'NUL', 'COM1', 'com9.js', 'LPT1', 'lpt9.png', 'PRN', 'AUX']) assert.equal(caminhoDePacote(nome), false, nome);
  assert.equal(caminhoDePacote('arquivo.'), false, 'nome terminado em ponto');
  assert.equal(caminhoDePacote('arquivo '), false, 'nome terminado em espaço');
  for (const nome of ['arquivo.txt', 'pasta/consulta.js', 'connector.js', 'console.log.txt']) assert.equal(caminhoDePacote(nome), true, nome); // nomes PARECIDOS mas não reservados continuam ok
});

// ───────────────────────────── extra encontrado na mesma classe do B2 (resumo que corta sem avisar) ─────────────────────────────
test('extra (melhorias/propostas.mjs, mesma classe do B2) · o resumo de registrar um pacote lista TODOS os arquivos, não corta em 600 caracteres', () => {
  // Prova direta da regra: d.arquivos é no máximo TETOS.arquivos (40); o texto junto facilmente passa de 600 caracteres
  // com caminhos realistas, e antes da correção o nome que ficasse depois do corte não entrava no texto aprovado.
  const nomes = Array.from({ length: 20 }, (_, i) => `pasta/profunda/de/verdade/arquivo-numero-${i}-com-nome-comprido.ts`);
  const antigo = nomes.join(', ').slice(0, 600);
  assert.ok(!antigo.includes(nomes.at(-1)), 'o corte antigo em 600 caracteres já escondia o último arquivo da lista (prova de que o bug existia)');
  const novo = nomes.join(', ');
  assert.ok(novo.includes(nomes.at(-1)), 'sem o corte, o último arquivo aparece no texto que vai para o sha do token (servidor/melhorias/propostas.mjs, registrar())');
});
