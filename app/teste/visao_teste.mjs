// Onda servidor 3 · visão na conversa: a imagem anexada (arquivo local) vira parte de imagem nos dois protocolos, com teto de tamanho,
// recusa clara quando o modelo não lê imagem e a mesma trava de confidencial do texto. Servidor SIMULADO (um `fetch` de mentira):
// nenhum provedor, nenhum modelo. Rodar: node --test teste/visao_teste.mjs
import { clica } from './_confirmacao.mjs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lerImagem, comImagens, parteOpenAI, parteAnthropic, criarVisao, registrarVisao, LIMITES_VISAO } from '../servidor/fontes/visao.mjs';
import { clienteMensagens, paraAnthropic, criarConversaPorFonte } from '../servidor/fontes/conversa.mjs';
import { RECUSA_CONFIDENCIAL } from '../servidor/fontes/fontes.mjs';
import { detectar } from '../servidor/modelos/escolher.mjs';
import { Recusa } from '../servidor/onda2/comum.mjs';

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'visao-')));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('corpo de mentira')]), JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('jfif')]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]), GIF = Buffer.from('GIF89a........');
const arq = (nome, dados) => { const p = path.join(TMP, nome); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, dados); return p; };
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } return assert.fail('devia ter recusado'); };
// servidor de mentira nos dois protocolos: guarda o corpo que chegou e responde em partes
function servidor() {
  const pedidos = [], sse = (linhas) => new Response(new ReadableStream({ start(c) { for (const l of linhas) c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(l)}\n\n`)); c.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  const buscar = async (url, o) => { const corpo = JSON.parse(o.body); pedidos.push({ url, corpo, cab: o.headers });
    return String(url).endsWith('/messages') ? sse([{ type: 'content_block_delta', delta: { type: 'text_delta', text: 'vejo um gato' } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' } }]) : sse([{ choices: [{ delta: { content: 'vejo um gato' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }]); };
  return { pedidos, buscar };
}
const junta = async (fluxo) => { let t = ''; for await (const p of fluxo) if (p.tipo === 'texto') t += p.delta; return t; };

test('lerImagem: tipo pelo conteúdo (PNG, JPEG, GIF, WebP), anexo do app por id, e as recusas (tamanho, link, pasta, não é imagem, caminho de controle)', () => {
  const anexos = path.join(TMP, 'anexos'), id = '0123456789abcdef-foto da obra.png'; arq(`anexos/${id}`, PNG);
  for (const [nome, dados, mime] of [['a.png', PNG, 'image/png'], ['b.jpeg', JPG, 'image/jpeg'], ['c.webp', WEBP, 'image/webp'], ['d.gif', GIF, 'image/gif'], ['sem_extensao', PNG, 'image/png'], ['mente.txt', JPG, 'image/jpeg']]) {
    const i = lerImagem(arq(nome, dados)); assert.deepEqual([i.nome, i.mime, i.bytes], [nome, mime, dados.length]); assert.match(i.sha256, /^[0-9a-f]{64}$/); assert.ok(i.dados.equals(dados));
  }
  assert.deepEqual([lerImagem(id, { anexos }).nome, lerImagem(id, { anexos }).mime], ['foto da obra.png', 'image/png'], 'anexo do app entra pelo id');
  const recusa = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof Recusa, String(e)); return [e.status, e.message]; } return assert.fail('devia ter recusado'); };
  assert.equal(recusa(() => lerImagem(arq('texto.png', 'isto é texto, não imagem')))[0], 415); assert.match(recusa(() => lerImagem(arq('texto2.png', 'x')))[1], /não é uma imagem que o app envia \(PNG, JPEG, GIF ou WebP, conferido pelo conteúdo\)/);
  assert.deepEqual(recusa(() => lerImagem(arq('grande.png', Buffer.concat([PNG, Buffer.alloc(2048)])), { limites: { ...LIMITES_VISAO, bytes: 1024 } }))[0], 413);
  assert.match(recusa(() => lerImagem(arq('grande.png', Buffer.concat([PNG, Buffer.alloc(6 << 20)]))))[1], /imagem grande demais: grande\.png tem 6 MiB; o teto é 5 MiB por imagem/);
  fs.symlinkSync(path.join(TMP, 'a.png'), path.join(TMP, 'elo.png')); assert.match(recusa(() => lerImagem(path.join(TMP, 'elo.png')))[1], /não é um arquivo comum/);
  assert.equal(recusa(() => lerImagem(TMP))[0], 400); assert.equal(recusa(() => lerImagem(path.join(TMP, 'nao-existe.png')))[0], 404);
  for (const ruim of [null, '', 'relativo.png', '../a.png', `${id}/../x`, 'a\u0000.png']) assert.equal(recusa(() => lerImagem(ruim, { anexos }))[0], 400, String(ruim));
  assert.deepEqual(recusa(() => lerImagem(path.join(TMP, 'a.png'), { proibido: () => 'caminho de controle (~/.ssh)' })), [403, 'imagem: a.png fica em caminho que o app não lê para enviar (caminho de controle (~/.ssh))']);
});

test('as partes de imagem nos dois protocolos chegam ao servidor: compatível com OpenAI (image_url em data:) e Anthropic (bloco image em base64)', async () => {
  const img = lerImagem(arq('gato.png', PNG)), b64 = PNG.toString('base64');
  assert.deepEqual(parteOpenAI(img), { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } }); assert.deepEqual(parteAnthropic(img), { type: 'image', source: { type: 'base64', media_type: 'image/png', data: b64 } });
  const historico = [{ role: 'system', content: 'sistema' }, { role: 'user', content: 'antes' }, { role: 'assistant', content: 'ok' }, { role: 'user', content: 'o que há na foto?' }];
  const com = comImagens(historico, [img, lerImagem(arq('b.jpeg', JPG))]);
  assert.equal(historico[3].content, 'o que há na foto?', 'a lista recebida não muda'); assert.equal(com[1].content, 'antes', 'só a ÚLTIMA mensagem do usuário ganha a imagem');
  assert.deepEqual(com[3].content.map((p) => p.type), ['text', 'image_url', 'image_url']); assert.equal(com[3].content[0].text, 'o que há na foto?');
  assert.deepEqual(paraAnthropic(com).messages.at(-1), { role: 'user', content: [{ type: 'text', text: 'o que há na foto?' }, parteAnthropic(img), { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: JPG.toString('base64') } }] });
  assert.deepEqual(paraAnthropic([{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://fora.exemplo.invalid/x.png' } }, { type: 'text', text: 'só texto' }] }]).messages, [{ role: 'user', content: [{ type: 'text', text: 'só texto' }] }], 'endereço de imagem que não é data: não segue');
  const a = servidor(), o = servidor();
  assert.equal(await junta(clienteMensagens({ protocolo: 'openai', base: 'http://127.0.0.1:9/v1', modelo: 'm', mensagens: com, buscar: o.buscar })), 'vejo um gato');
  assert.deepEqual(o.pedidos[0].corpo.messages.at(-1).content, com[3].content);
  assert.equal(await junta(clienteMensagens({ protocolo: 'anthropic', base: 'https://fora.exemplo.invalid/v1', chave: 'chave-falsa-0123456789', modelo: 'm', mensagens: com, buscar: a.buscar })), 'vejo um gato');
  assert.equal(a.pedidos[0].corpo.system, 'sistema'); assert.deepEqual(a.pedidos[0].corpo.messages.at(-1).content.map((p) => [p.type, p.source?.media_type ?? null]), [['text', null], ['image', 'image/png'], ['image', 'image/jpeg']]);
  assert.ok(!JSON.stringify(a.pedidos[0].corpo).includes('chave-falsa'), 'a chave vai só no cabeçalho');
});

// ---- a conferência antes do envio ------------------------------------------------------------------------------------------------
function mundo({ local = null, escolha = null, marcada = false } = {}) {
  const d = fs.mkdtempSync(path.join(TMP, 'm-')), marcas = [], FONTES_DE_MENTIRA = { loc: { id: 'loc', nome: 'Servidor local', base: 'http://127.0.0.1:9/v1', local: true, modelos: ['cego', 'vidente'] }, fora: { id: 'fora', nome: 'Provedor de fora', base: 'https://fora.exemplo.invalid/v1', local: false, modelos: ['cego', 'vidente'] } };
  const fontes = { paraUso({ fonte, conversa }) { const f = FONTES_DE_MENTIRA[fonte]; if (!f) throw new Recusa(404, 'fonte não encontrada'); if (conversa && marcada && !f.local) throw new Recusa(403, RECUSA_CONFIDENCIAL); return f; } };
  const V = criarVisao({ arquivo: path.join(d, 'fontes_visao.json'), fontes, escolha: () => escolha, local: async () => local, detectar, marcar: (s, tipos) => marcas.push([s, tipos]) });
  return { d, V, marcas };
}
const declara = async (m, fonte, modelo = 'vidente') => { const e = await pega(() => m.V.declarar({ fonte, modelo, le_imagem: true })); assert.equal(e.status, 428); return { r: m.V.declarar({ fonte, modelo, le_imagem: true, confirmacao: clica(e.extra) }), resumo: e.extra.resumo }; };

test('declarar: o dono diz que um modelo de uma fonte lê imagem, com o texto exato; para fonte de fora o texto diz que a imagem passa a ser enviada', async () => {
  const m = mundo();
  assert.match((await declara(m, 'loc')).resumo, /Declarar que o modelo vidente da fonte "Servidor local".*lê imagem\.\nA fonte é desta máquina: a imagem não sai dela\./);
  assert.match((await declara(m, 'fora')).resumo, /A fonte fica FORA desta máquina: toda imagem anexada numa conversa que responde por ela passa a ser ENVIADA a esse endereço\.\nConversa confidencial continua só com fonte desta máquina\./);
  assert.deepEqual((await m.V.estado()).declaradas, { loc: ['vidente'], fora: ['vidente'] }); assert.equal(m.V.declarado('fora', 'vidente'), true); assert.equal(m.V.declarado('fora', 'cego'), false);
  assert.equal((await pega(() => m.V.declarar({ fonte: 'fora', modelo: 'inventado', le_imagem: true }))).status, 400); assert.equal((await pega(() => m.V.declarar({ fonte: 'fora', modelo: 'cego' }))).status, 400);
  assert.equal(m.V.declarar({ fonte: 'fora', modelo: 'vidente', le_imagem: false }).le_imagem, false, 'tirar a declaração não pede confirmação'); assert.equal(m.V.declarado('fora', 'vidente'), false);
  const rotas = { leitura: [], escrita: [] }; registrarVisao({ leitura: (r) => rotas.leitura.push(r), escrita: (r) => rotas.escrita.push(r) }, m.V);
  assert.deepEqual(rotas, { leitura: ['/api/k/fontes/visao'], escrita: ['/api/k/fontes/visao/declarar'] });
});

test('preparar: modelo que não lê imagem é recusado ANTES de qualquer envio, com a saída dita; o que lê recebe as imagens; tetos de quantidade e de tamanho', async () => {
  const foto = arq('p/foto.png', PNG), cego = mundo({ escolha: { fonte: 'loc', modelo: 'cego' } });
  const e = await pega(() => cego.V.preparar({ sessao: 's_1', texto: 'olha', imagens: [foto] }));
  assert.equal(e.status, 422); assert.equal(e.extra.sem_visao, true); assert.match(e.message, /o modelo cego de "Servidor local" não está declarado como modelo que lê imagem: nada foi enviado\. Declare-o.*escolha outro modelo ou mande sem a imagem/);
  const ve = mundo({ escolha: { fonte: 'loc', modelo: 'vidente' } }); await declara(ve, 'loc');
  const r = await ve.V.preparar({ sessao: 's_1', texto: 'olha', imagens: [foto, arq('p/b.jpeg', JPG)] });
  assert.deepEqual(r.imagens.map((i) => [i.nome, i.mime]), [['foto.png', 'image/png'], ['b.jpeg', 'image/jpeg']]); assert.deepEqual(r.por, { fonte: 'loc', nome: 'Servidor local', modelo: 'vidente', local: true });
  ve.V.prender('s_1', 3, r.imagens); assert.equal(ve.V.doTurno('s_1', 3), r.imagens); assert.equal(ve.V.doTurno('s_1', 4), null, 'a imagem vale só no turno em que foi anexada');
  for (const ruim of [undefined, [], 'foto.png', Array(LIMITES_VISAO.imagens + 1).fill(foto)]) assert.equal((await pega(() => ve.V.preparar({ sessao: 's_1', imagens: ruim }))).status, 400);
  const juntas = mundo({ escolha: { fonte: 'loc', modelo: 'vidente' } }); await declara(juntas, 'loc');
  const pesada = arq('p/pesada.png', Buffer.concat([PNG, Buffer.alloc(4 << 20)]));
  assert.match((await pega(() => juntas.V.preparar({ sessao: 's_1', imagens: [pesada, pesada, pesada, pesada] }))).message, /imagens grandes demais juntas: 16 MiB; o teto é 12 MiB por mensagem/);
  assert.equal((await pega(() => ve.V.preparar({ sessao: 's_1', imagens: [arq('p/nao.png', 'texto')] }))).status, 415);
  // motor local: vale o que o servidor de modelos informa do modelo carregado
  assert.match((await pega(() => mundo({ local: { modelo: 'qwen-texto', visao: false } }).V.preparar({ sessao: 's_1', imagens: [foto] }))).message, /o modelo carregado \(qwen-texto\) não lê imagem: nada foi enviado\. Troque para um modelo com visão ou mande sem a imagem/);
  assert.equal((await pega(() => mundo({ local: { modelo: 'x', visao: null } }).V.preparar({ sessao: 's_1', imagens: [foto] }))).status, 422, 'visão não informada = não lê');
  assert.equal((await pega(() => mundo().V.preparar({ sessao: 's_1', imagens: [foto] }))).status, 503, 'sem modelo carregado');
  assert.deepEqual((await mundo({ local: { modelo: 'gemma-visao', visao: true } }).V.preparar({ sessao: 's_1', imagens: [foto] })).por, { fonte: null, nome: 'Neste computador', modelo: 'gemma-visao', local: true });
  await assert.rejects(() => mundo({ local: { modelo: 'qwen-texto', visao: false } }).V.confereLocal(), /o modelo carregado \(qwen-texto\) não lê imagem: a imagem não foi enviada/);
});

test('trava de confidencial igual à do texto: conversa marcada só com fonte desta máquina; fala ou NOME da imagem que cai na régua marca a conversa e recusa antes de sair', async () => {
  const foto = arq('q/foto.png', PNG), marcada = mundo({ escolha: { fonte: 'fora', modelo: 'vidente' }, marcada: true }); await declara(marcada, 'fora');
  const e = await pega(() => marcada.V.preparar({ sessao: 's_1', texto: 'olha', imagens: [foto] })); assert.equal(e.status, 403); assert.equal(e.message, RECUSA_CONFIDENCIAL);
  const fora = mundo({ escolha: { fonte: 'fora', modelo: 'vidente' } }); await declara(fora, 'fora');
  assert.equal((await fora.V.preparar({ sessao: 's_1', texto: 'o que há na foto?', imagens: [foto] })).por.local, false, 'sem marca e sem nada na régua, segue');
  // a régua de verdade (modelos/escolher.mjs), sem inventar palavra: o que ela pega no texto tem de pegar no nome do arquivo
  const palavra = ['plano de negócios', 'business plan'].find((p) => detectar({ fala: p }).length > 0);
  assert.ok(palavra, 'a régua de confidencial reconhece ao menos um termo conhecido');
  const pelaFala = await pega(() => fora.V.preparar({ sessao: 's_2', texto: `isto é ${palavra}`, imagens: [foto] }));
  assert.equal(pelaFala.status, 403); assert.equal(pelaFala.message, RECUSA_CONFIDENCIAL); assert.equal(fora.marcas.at(-1)[0], 's_2');
  const pelaNome = await pega(() => fora.V.preparar({ sessao: 's_3', texto: 'olha', imagens: [arq(`q/${palavra} do trimestre.png`, PNG)] }));
  assert.equal(pelaNome.status, 403); assert.equal(fora.marcas.at(-1)[0], 's_3'); assert.ok(fora.marcas.at(-1)[1].length > 0);
  // fonte desta máquina: o mesmo conteúdo segue (o dado não sai)
  const dentro = mundo({ escolha: { fonte: 'loc', modelo: 'vidente' }, marcada: true }); await declara(dentro, 'loc');
  assert.equal((await dentro.V.preparar({ sessao: 's_4', texto: `isto é ${palavra}`, imagens: [foto] })).por.local, true); assert.deepEqual(dentro.marcas, []);
});

test('pelo motor da conversa por fonte: a imagem segue nos dois protocolos, e o texto das partes passa pela régua antes de sair', async () => {
  const s = servidor(), d = fs.mkdtempSync(path.join(TMP, 'c-')), sessao = 's_0123456789abcdef', marcas = [];
  const fonte = (protocolo, local) => ({ id: 'f', nome: 'Fonte', tipo: local ? 'local' : 'api', protocolo, base: local ? 'http://127.0.0.1:9/v1' : 'https://fora.exemplo.invalid/v1', local, modelos: ['vidente'], ferramentas: local });
  const palavra = ['plano de negócios', 'business plan'].find((p) => detectar({ fala: p }).length > 0), img = lerImagem(arq('r/foto.png', PNG));
  for (const [protocolo, local, tipoDaParte] of [['openai', true, 'image_url'], ['anthropic', false, 'image']]) {
    const C = criarConversaPorFonte({ fontes: { paraUso: () => fonte(protocolo, local) }, cofre: { ler: async () => ({ ok: true, segredo: 'chave-falsa-0123456789' }) }, arquivo: path.join(d, `${protocolo}.json`), buscar: s.buscar, detectar, marcar: (id, t) => marcas.push([id, t]) });
    C.escolher({ sessao, fonte: 'f', modelo: 'vidente' });
    assert.equal(await junta(C.motor({ sessao, mensagens: comImagens([{ role: 'user', content: 'o que há na foto?' }], [img]) })), 'vejo um gato');
    assert.equal(s.pedidos.at(-1).corpo.messages.at(-1).content.at(-1).type, tipoDaParte, protocolo);
    if (!local) { const antes = s.pedidos.length, e = await pega(() => junta(C.motor({ sessao, mensagens: comImagens([{ role: 'user', content: `isto é ${palavra}` }], [img]) })));
      assert.equal(e.status, 403); assert.equal(s.pedidos.length, antes, 'nada saiu'); assert.equal(marcas.length, 1); }
  }
});
