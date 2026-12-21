// Onda servidor · a PONTE de verdade (`servidor/koema-ui.mjs`), em instância de ensaio, numa porta efêmera, com os módulos Voz, Imagens,
// Design e Sala ligados (e, das partes 2 e 3, Fontes e Personalizar). Tudo SIMULADO: nenhum modelo, nenhum Chrome, nenhuma placa de vídeo.
// A casa do processo é uma pasta VAZIA dentro do temporário: o que a ponte gravasse "na casa de quem roda" apareceria nela, e o teste
// confere que ela termina vazia. Rodar: node --test teste/ponte_modulos_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { clicaHttp } from './_confirmacao.mjs';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-mod-')));
const CASA = path.join(TMP, 'casa'), DADOS = path.join(TMP, 'dados'), RUN = path.join(TMP, 'run'), DIST = path.join(TMP, 'dist'), FONTE = path.join(TMP, 'fonte'); // FONTE: o que o TESTE escreve para a ponte ler
for (const d of [CASA, DADOS, RUN, DIST, FONTE, path.join(DADOS, 'Koema-area')]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
fs.writeFileSync(path.join(DIST, 'index.html'), '<!doctype html><meta name="koema-token" content="__KOEMA_TOKEN__">');
// uma conversa já marcada como confidencial pela trava das assinaturas (o arquivo que `marcaDaConversa` lê)
fs.writeFileSync(path.join(DADOS, 'assinaturas_marcas.json'), JSON.stringify({ 'conversa-marcada': ['marcado_na_tela'] }));

const arvore = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? [path.join(dir, e.name) + path.sep, ...arvore(path.join(dir, e.name))] : [path.join(dir, e.name)]));
let ponte, PORTA, TOKEN, BASE, saida = '';
const pede = async (rota, { corpo, token = TOKEN, origem = BASE, metodo } = {}) => {
  const r = await fetch(BASE + rota, corpo === undefined ? { method: metodo || 'GET', headers: token ? { 'x-koema-token': token } : {} } : { method: 'POST', body: JSON.stringify(corpo),
    headers: { 'content-type': 'application/json', ...(origem ? { origin: origem } : {}), ...(token ? { 'x-koema-token': token } : {}) } });
  const tipo = r.headers.get('content-type') || '';
  return { status: r.status, cab: r.headers, dado: tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
};
const tk = (d) => clicaHttp((c, corpo) => pede(c, { corpo }), d); // onda 18e: o token do clique no diálogo, pelas rotas de confirmar

const ate = async (fn, ms = 8000) => { const fim = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > fim) return null; await new Promise((r) => setTimeout(r, 40)); } };

before(async () => {
  PORTA = await new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  BASE = `http://127.0.0.1:${PORTA}`;
  // ambiente por lista: nada da sessão de quem roda o teste chega à ponte. O motor de texto aponta para a porta 9 (ninguém escuta).
  ponte = spawn(process.execPath, [path.join(RAIZ, 'servidor', 'koema-ui.mjs')], { cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, LANG: process.env.LANG || 'C.UTF-8', HOME: CASA, USERPROFILE: CASA, XDG_RUNTIME_DIR: RUN, TMPDIR: path.join(TMP, 'run'), KOEMA_UI_PORT: String(PORTA), KOEMA_UI_DADOS: DADOS, KOEMA_UI_DIST: DIST,
      KOEMA_LLM_URL: 'http://127.0.0.1:9', KOEMA_UI_MODELO_SIMULADO: '1', KOEMA_UI_SEM_DECISAO: '1', KOEMA_INBOX_PORTA: '9', KOEMA_INBOX_DIR: path.join(DADOS, 'inbox') } });
  ponte.stdout.on('data', (d) => { saida += d; }); ponte.stderr.on('data', (d) => { saida += d; });
  assert.ok(await ate(() => /Koema em http:\/\/127\.0\.0\.1:/.test(saida) || ponte.exitCode !== null, 15000), `a ponte não subiu:\n${saida}`);
  assert.equal(ponte.exitCode, null, `a ponte caiu ao subir:\n${saida}`);
  TOKEN = /content="([a-f0-9]{64})"/.exec((await (await fetch(BASE + '/')).text()))?.[1];
  assert.ok(TOKEN, 'a página servida traz o token da sessão');
});
after(async () => { if (ponte && ponte.exitCode === null) { ponte.kill('SIGTERM'); await new Promise((ok) => { ponte.once('exit', ok); setTimeout(() => { ponte.kill('SIGKILL'); ok(); }, 3000).unref(); }); } console.log(`# pasta temporária deste teste (não apagada): ${TMP}`); });

const ESTADOS = ['/api/k/voz/estado', '/api/k/imagens/estado', '/api/k/imagens/trabalhos', '/api/k/imagens/biblioteca', '/api/k/d/sobre', '/api/k/d/sistemas', '/api/k/d/pecas',
  '/api/k/sala/visao', '/api/k/sala/linha-do-tempo', '/api/k/sala/colegas', '/api/k/fontes/lista', '/api/k/fontes/catalogo',
  '/api/k/pz/lista', '/api/k/pz/lista?aba=descobrir', '/api/k/pz/pedidos', '/api/k/pz/habilidades/carregadas'];
const ESCRITAS = { '/api/k/voz/falar': { texto: 'olá' }, '/api/k/voz/transcrever': { audio_base64: 'AAAA', mime: 'audio/wav' }, '/api/k/imagens/gerar': { pedido: 'um gato' }, '/api/k/imagens/cancelar': { id: 'x' },
  '/api/k/d/gerar': { pedido: 'uma lâmina' }, '/api/k/d/salvar': {}, '/api/k/d/exportar': {}, '/api/k/d/confidencial': {}, '/api/k/sala/colegas/conferir': {}, '/api/k/sala/colegas/salvar': {},
  ...Object.fromEntries(['adicionar', 'testar', 'modelos', 'ligar', 'remover', 'favorito'].map((r) => [`/api/k/fontes/${r}`, { nome: 'Fonte de teste', tipo: 'local', base: 'http://127.0.0.1:9/v1' }])),
  ...Object.fromEntries(['mcp/previa', 'mcp/carregar', 'mcp/desfazer', 'habilidades/previa', 'habilidades/carregar', 'habilidades/desfazer', 'procedencia/origem', 'verificar'].map((r) => [`/api/k/pz/${r}`, { bloco: '{"mcpServers":{"x":{"command":"node"}}}', escolhidos: ['x'] }])) };

test('estado: cada rota de leitura dos quatro módulos responde, e o ensaio diz que é simulado', async () => {
  const r = Object.fromEntries(await Promise.all(ESTADOS.map(async (rota) => [rota, await pede(rota)])));
  for (const [rota, x] of Object.entries(r)) assert.equal(x.status, 200, `${rota}: ${JSON.stringify(x.dado).slice(0, 200)}`);
  const voz = r['/api/k/voz/estado'].dado;
  assert.equal(voz.transcrever.disponivel, true); assert.equal(voz.falar.disponivel, true); assert.equal(voz.microfone.ligado, false); assert.equal(voz.local, true);
  assert.match(voz.avisos.join(' '), /SIMULADO/);
  const img = r['/api/k/imagens/estado'].dado;
  assert.equal(img.gerar.disponivel, true, img.gerar.motivo); assert.deepEqual(img.portao, { livre: true, motivo: null }); assert.match(img.modelo.nome, /SIMULADO/);
  assert.ok(img.biblioteca.pasta.startsWith(DADOS + path.sep) && img.motor.caminho.startsWith(DADOS + path.sep), 'biblioteca e motor do ensaio ficam na pasta do ensaio');
  const d = r['/api/k/d/sobre'].dado;
  assert.equal(d.estado.ok, true, d.estado.motivo); assert.ok(d.estado.raiz.startsWith(DADOS + path.sep)); assert.equal(d.modelos.local, true); assert.equal(d.exportar.pdf.simulado, true);
  const sala = r['/api/k/sala/visao'].dado, fonte = (n) => sala.fontes.find((f) => f.fonte === n);
  assert.equal(fonte('assinaturas').ok, true, 'a fonte de assinaturas (ativas) está ligada'); assert.equal(fonte('precisaDeMim').ok, true); assert.equal(fonte('trajetorias').ok, true);
  assert.deepEqual([sala.esperando, sala.trabalhando], [[], []], 'ensaio: a visão não traz o trabalho real de quem roda');
  assert.deepEqual(r['/api/k/sala/colegas'].dado.colegas, []);
});

test('escrita sem token, com token errado ou sem origem local é recusada, e nada acontece', async () => {
  for (const [rota, corpo] of Object.entries(ESCRITAS)) {
    for (const [como, opc] of [['sem token', { token: null }], ['token errado', { token: 'f'.repeat(64) }], ['sem origem', { origem: null }], ['origem de fora', { origem: 'http://exemplo.invalid' }]]) {
      const x = await pede(rota, { corpo, ...opc });
      assert.equal(x.status, 403, `${rota} ${como}: ${JSON.stringify(x.dado)}`);
    }
    assert.equal((await pede(rota)).status, 405, `${rota} não aceita GET`);
  }
  assert.equal((await pede('/api/k/imagens/trabalhos')).dado.trabalhos.length, 0); assert.equal((await pede('/api/k/d/pecas')).dado.pecas?.length ?? 0, 0);
});

test('voz: ouvir funciona (simulado); ditar pede o sentido Microfone ligado; nuvem não existe', async () => {
  const f = await pede('/api/k/voz/falar', { corpo: { texto: 'frase de teste' } });
  assert.equal(f.status, 200, JSON.stringify(f.dado)); assert.equal(f.dado.mime, 'audio/ogg'); assert.match(Buffer.from(f.dado.audio_base64, 'base64').toString(), /^OggS\(SIMULADO:14 caracteres\)$/);
  const t = await pede('/api/k/voz/transcrever', { corpo: { audio_base64: 'AAAA', mime: 'audio/wav' } });
  assert.equal(t.status, 403); assert.match(t.dado.erro, /Microfone desligado/);
  assert.equal((await pede('/api/k/voz/falar', { corpo: { texto: 'x', onde: 'nuvem' } })).status, 403);
  assert.deepEqual(fs.readdirSync(path.join(DADOS, 'tmp')), [], 'o temporário de áudio fica na pasta do ensaio e termina vazio');
});

test('imagens: gerar (simulado) entra na biblioteca do ensaio com proveniência; os bytes saem como imagem; a marca da conversa trava a nuvem', async () => {
  const g = await pede('/api/k/imagens/gerar', { corpo: { pedido: 'um gato de teste', conversa: 'conversa-marcada' } });
  assert.equal(g.status, 200, JSON.stringify(g.dado));
  const t = await ate(async () => { const x = (await pede(`/api/k/imagens/trabalho?id=${g.dado.trabalho}`)).dado; return ['pronto', 'falhou'].includes(x.estado) ? x : null; });
  assert.equal(t?.estado, 'pronto', JSON.stringify(t)); assert.equal(t.imagens.length, 1);
  const id = t.imagens[0], ficha = (await pede(`/api/k/imagens/imagem?id=${id}`)).dado;
  assert.equal(ficha.onde, 'local'); assert.match(ficha.modelo, /SIMULADO/); assert.deepEqual(ficha.marca, ['marcado_na_tela'], '`marcaDaConversa` devolve a lista de tipos e ela fica no registro');
  const b = await pede(`/api/k/imagens/arquivo/${id}`);
  assert.equal(b.status, 200); assert.equal(b.cab.get('content-type'), 'image/png'); assert.equal(b.cab.get('x-content-type-options'), 'nosniff');
  assert.match(b.cab.get('content-security-policy'), /img-src 'self'/, 'a política da ponte deixa a tela mostrar imagem servida por ela mesma');
  assert.ok(b.dado.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), 'os bytes são um PNG');
  assert.equal((await pede('/api/k/imagens/arquivo/..%2F..%2Fetc%2Fpasswd')).status, 400);
  assert.equal((await pede('/api/k/imagens/biblioteca')).dado.total, 1);
  const nuvem = await pede('/api/k/imagens/gerar', { corpo: { pedido: 'um gato', onde: 'nuvem', conversa: 'conversa-marcada' } });
  assert.equal(nuvem.status, 403); assert.match(nuvem.dado.erro, /confidencial/i);
  assert.equal((await pede('/api/k/imagens/gerar', { corpo: { pedido: 'um gato', onde: 'nuvem' } })).status, 501, 'sem marca: o caminho de nuvem só não existe');
  assert.equal((await pede('/api/k/imagens/gerar', { corpo: { pedido: 'slide do business plan', onde: 'nuvem' } })).status, 403, 'a régua de confidencial do app vale para o texto do pedido');
});

test('design: gerar e exportar (simulados) ficam na pasta do ensaio; confidencial não vai à nuvem', async () => {
  const g = await pede('/api/k/d/gerar', { corpo: { pedido: 'uma lâmina de teste', modelo: 'local' } }); // sem modelo, o Design vai à nuvem (nenhuma ligada no ensaio)
  assert.equal(g.status, 200, JSON.stringify(g.dado)); assert.equal(g.dado.versao, 1);
  const e = await pede('/api/k/d/exportar', { corpo: { id: g.dado.id, formato: 'pdf' } });
  assert.equal(e.status, 200, JSON.stringify(e.dado));
  const arq = fs.readdirSync(path.join(DADOS, 'Koema-area', 'design', g.dado.id, 'exportado'));
  assert.equal(arq.length, 1); assert.match(fs.readFileSync(path.join(DADOS, 'Koema-area', 'design', g.dado.id, 'exportado', arq[0]), 'utf8'), /^%PDF-1\.4\nSIMULADO/);
  assert.match((await pede(`/api/k/d/html?id=${g.dado.id}`)).dado.html ?? '', /SIMULADO: peça de ensaio/);
  const c = await pede('/api/k/d/gerar', { corpo: { pedido: 'lâmina do Business Plan', modelo: 'nuvem' } });
  assert.equal(c.status, 409, 'o detector do app (lista de tipos) chega ao Design como { sim }'); assert.match(c.dado.erro, /confidencial/i);
});

test('sala: cadastro de colega pede confirmação com o papel inteiro e grava na pasta do ensaio', async () => {
  const colega = { id: 'revisor', nome: 'Revisor', papel: 'Revisa o trabalho dos outros e aponta o que não fecha.', origem: 'assinatura', motor: 'codex', pode: { ler: true } };
  assert.equal((await pede('/api/k/sala/colegas/conferir', { corpo: colega })).dado.ok, true);
  const acima = await pede('/api/k/sala/colegas/conferir', { corpo: { ...colega, pode: { ler: true, gravar: true } } });
  assert.equal(acima.dado.ok, false); assert.equal(acima.dado.erros[0].codigo, 'acima_do_teto');
  const p = await pede('/api/k/sala/colegas/salvar', { corpo: colega });
  assert.equal(p.status, 428); assert.ok(p.dado.resumo.includes(colega.papel));
  assert.equal((await pede('/api/k/sala/colegas/salvar', { corpo: { ...colega, confirmacao: await tk(p.dado) } })).status, 200);
  assert.deepEqual((await pede('/api/k/sala/colegas')).dado.colegas.map((c) => [c.id, c.familia]), [['revisor', 'codex']]);
  assert.ok(fs.existsSync(path.join(DADOS, 'colegas', 'revisor.json')));
});

test('fontes (item D) na ponte: ponte sem Electron recusa chave, chave fora do disco, catálogo agrupado e a conversa marcada só vê o que é local', async () => {
  const CHAVE = 'sk-teste-fonte-ponte-0123456789';
  const l = (await pede('/api/k/fontes/lista')).dado;
  assert.equal(l.cofre.simulado, false, 'sem Electron não se simula um cofre de fontes'); assert.deepEqual(l.fontes, []);
  assert.ok(Array.isArray(l.contas) && l.contas.every((c) => c.instalado === false), 'ensaio: nenhum programa de conta de verdade é procurado nem rodado');
  const pedido = { nome: 'Provedor de teste', tipo: 'api', protocolo: 'openai', base: 'https://api.exemplo.invalid/v1', chave: CHAVE };
  const previa = await pede('/api/k/fontes/adicionar', { corpo: pedido });
  assert.equal(previa.status, 428);
  const a = await pede('/api/k/fontes/adicionar', { corpo: { ...pedido, confirmacao: await tk(previa.dado) } });
  assert.equal(a.status, 503);
  assert.equal(fs.existsSync(path.join(DADOS, 'fontes.json')), false);
  const b = await pede('/api/k/fontes/adicionar', { corpo: { nome: 'Servidor local de teste', tipo: 'local', base: 'http://127.0.0.1:9/v1' } });
  const id = 'fonte-preexistente';
  const arquivo = path.join(DADOS, 'fontes.json'), d = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  d.fontes[id] = { id, nome: pedido.nome, tipo: pedido.tipo, protocolo: pedido.protocolo, base: pedido.base, local: false, modelos: ['modelo'] };
  fs.writeFileSync(arquivo, JSON.stringify(d));
  const t = await pede('/api/k/fontes/testar', { corpo: { id: b.dado.fonte.id } });
  assert.equal(t.dado.teste.ok, false, 'porta fechada: o teste de conexão diz que falhou, sem derrubar nada');
  assert.equal((await pede('/api/k/fontes/ligar', { corpo: { id, ligada: true } })).status, 200);
  const cat = (await pede('/api/k/fontes/catalogo')).dado, marcada = (await pede('/api/k/fontes/catalogo?conversa=conversa-marcada')).dado;
  assert.deepEqual(cat.grupos.map((g) => g.id), ['local', 'contas', id]); assert.equal(cat.confidencial.ativa, false);
  assert.deepEqual(marcada.grupos.map((g) => g.id), ['local'], 'a marca que `marcaDaConversa` lê esconde a fonte por chave e as contas'); assert.equal(marcada.confidencial.ativa, true);
  const disco = fs.readFileSync(path.join(DADOS, 'fontes.json'), 'utf8') + fs.readFileSync(path.join(DADOS, 'escritas.jsonl'), 'utf8');
  assert.ok(!disco.includes(CHAVE) && !JSON.stringify([a.dado, t.dado, cat, marcada, (await pede('/api/k/fontes/lista')).dado]).includes(CHAVE), 'a chave não está em arquivo, registro ou resposta');
});

test('personalizar (item F) na ponte: carga de conexões e de habilidades entra desligada, só na pasta do ensaio, com procedência e desfazer', async () => {
  const SEGREDO = 'sk-segredoDaPonte0123456789abcdef', bloco = JSON.stringify({ mcpServers: { conexao_teste: { command: 'node', args: ['servidor.js'], env: { CHAVE: SEGREDO } }, com_token: { url: `https://mcp.exemplo.invalid/x?api_key=${SEGREDO}` } } });
  const pv = await pede('/api/k/pz/mcp/previa', { corpo: { bloco } });
  assert.deepEqual(pv.dado.itens.map((i) => [i.nome, i.estado]), [['conexao_teste', 'nova'], ['com_token', 'invalida']]); assert.ok(!JSON.stringify(pv.dado).includes(SEGREDO));
  const c1 = await pede('/api/k/pz/mcp/carregar', { corpo: { bloco, escolhidos: ['conexao_teste'] } }); assert.equal(c1.status, 428);
  const c2 = await pede('/api/k/pz/mcp/carregar', { corpo: { bloco, escolhidos: ['conexao_teste'], confirmacao: await tk(c1.dado) } }); assert.equal(c2.status, 200, JSON.stringify(c2.dado));
  assert.deepEqual((await pede('/api/k/o2/mcp/estado')).dado.desligadas.map((d) => d.nome), ['conexao_teste'], 'a tela de conexões da rodada 10 já enxerga a carregada como desligada');
  assert.ok(!fs.existsSync(path.join(DADOS, 'claude_ensaio.json')), 'nenhuma configuração do Claude Code foi criada nem tocada');
  fs.mkdirSync(path.join(FONTE, 'habilidade_teste'), { recursive: true }); fs.writeFileSync(path.join(FONTE, 'habilidade_teste', 'SKILL.md'), '---\nname: habilidade_teste\ndescription: só para o teste da ponte\n---\n\ncorpo\n');
  const h1 = await pede('/api/k/pz/habilidades/carregar', { corpo: { pasta: FONTE, escolhidos: ['habilidade_teste'] } }); assert.equal(h1.status, 428, JSON.stringify(h1.dado));
  const h2 = await pede('/api/k/pz/habilidades/carregar', { corpo: { pasta: FONTE, escolhidos: ['habilidade_teste'], confirmacao: await tk(h1.dado) } }); assert.equal(h2.status, 200, JSON.stringify(h2.dado));
  assert.ok(fs.existsSync(path.join(DADOS, 'habilidades_app', 'habilidade_teste', 'SKILL.md')));
  const suas = (await pede('/api/k/pz/lista')).dado;
  assert.deepEqual(suas.itens.map((i) => [i.tipo, i.nome, i.estado, i.procedencia.registrada]), [['mcp', 'conexao_teste', 'desligada', true], ['skill', 'habilidade_teste', 'desligada', true]]); assert.equal(typeof suas.ms, 'number');
  assert.equal((await pede('/api/k/pz/verificar', { corpo: { tipo: 'skill', nome: 'habilidade_teste' } })).dado.igual, true);
  assert.equal((await pede('/api/k/pz/habilidades/previa', { corpo: { origem: 'https://exemplo.invalid/pacote.zip' } })).dado.pede_decisao, true, 'origem na internet vira pedido; nada é baixado');
  const d1 = await pede('/api/k/pz/mcp/desfazer', { corpo: { carga: c2.dado.carga } }), d2 = await pede('/api/k/pz/mcp/desfazer', { corpo: { carga: c2.dado.carga, confirmacao: await tk(d1.dado) } });
  assert.equal(d2.status, 200, JSON.stringify(d2.dado)); assert.equal(d2.dado.byte_a_byte, true); assert.deepEqual((await pede('/api/k/o2/mcp/estado')).dado.desligadas, []);
  const disco = arvore(DADOS).filter((p) => !p.endsWith(path.sep) && fs.statSync(p).size < 1e6).map((p) => fs.readFileSync(p, 'latin1')).join('\n');
  assert.ok(!disco.includes(SEGREDO), 'o segredo do bloco não está em arquivo nenhum da pasta do ensaio (cadastro, cargas, procedência, registro de escritas)');
});

// Fica por ÚLTIMO de propósito: confere o que a instância deixou em disco depois de todas as escritas deste arquivo.
test('nada fora da pasta do ensaio: a casa do processo termina vazia e o registro de escritas é o do ensaio', async () => {
  assert.deepEqual(arvore(CASA), [], 'nada nasceu na casa de quem roda (~/.koema, ~/Koema-area, ~/.claude.json…)');
  assert.deepEqual(arvore(FONTE).filter((p) => !p.endsWith(path.sep)), [path.join(FONTE, 'habilidade_teste', 'SKILL.md')], 'a ponte só leu a pasta de origem: nada foi escrito nela');
  const fora = arvore(TMP).filter((p) => ![DADOS, RUN, DIST, CASA, FONTE].some((d) => p === d + path.sep || p.startsWith(d + path.sep)));
  assert.deepEqual(fora, [], 'tudo o que a ponte criou está em dados/ (ou na pasta de execução dela)');
  const naoDados = arvore(RUN).filter((p) => !p.endsWith(path.sep));
  assert.deepEqual(naoDados.filter((p) => !/\/(tmux-\d+|koema-assinaturas|koema-canvas-ensaio-\d+)\//.test(p)), [], `sobra na pasta de execução: ${naoDados.join(', ')}`);
  const linhas = fs.readFileSync(path.join(DADOS, 'escritas.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  for (const rota of ['/api/k/voz/falar', '/api/k/imagens/gerar', '/api/k/d/gerar', '/api/k/sala/colegas/salvar']) assert.ok(linhas.some((l) => l.rota === rota && l.status === 200), `falta ${rota} no registro do ensaio`);
  assert.ok(linhas.some((l) => l.status === 403 && l.erro === 'token'), 'a recusa por token fica registrada');
  assert.doesNotMatch(JSON.stringify(linhas), /frase de teste|um gato de teste|uma lâmina de teste/, 'o registro leva tamanhos, nunca o texto do pedido');
});
