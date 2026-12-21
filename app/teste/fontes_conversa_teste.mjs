// Onda servidor 2 · conversar por uma fonte de chave ou por servidor local extra. PROVEDOR SIMULADO local nos dois protocolos
// (compatível com OpenAI e Anthropic), com resposta em partes; cofre simulado; a chave é FALSA. Nada sai desta máquina: a fonte "de fora"
// tem endereço que não existe e um `buscar` de teste a leva ao simulado.
// Rodar: node --test teste/fontes_conversa_teste.mjs
import { confirmaPelaTela } from './_confirmacao.mjs';
import { clica } from './_confirmacao.mjs';
import { montar as montarContexto } from '../servidor/harness/contexto/contexto.mjs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { criarFontes, RECUSA_CONFIDENCIAL } from '../servidor/fontes/fontes.mjs';
import { cofreDeMemoria } from '../servidor/fontes/cofre.mjs';
import { clienteMensagens, criarConversaPorFonte, paraAnthropic, registrar, P, soTexto, RETIDO as RETIDO_C3, ESFORCOS } from '../servidor/fontes/conversa.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { detectar } from '../servidor/modelos/escolher.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fontes-conversa-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const CHAVE = `chave-falsa-de-teste-${crypto.randomBytes(8).toString('hex')}`; // não é credencial de nada
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } assert.fail('devia ter recusado'); };
const junta = async (fluxo) => { const partes = []; for await (const p of fluxo) partes.push(p); return partes; };
const texto = (partes) => partes.filter((p) => p.tipo === 'texto').map((p) => p.delta).join('');
const FERRAMENTA = [{ type: 'function', function: { name: 'quadro', description: 'lê o quadro', parameters: { type: 'object', properties: {}, required: [] } } }];

// ---- o "provedor" de mentira ----------------------------------------------------------------------------------------
const vistos = [];
const provedor = http.createServer(async (req, res) => {
  let bruto = ''; for await (const p of req) bruto += p;
  const corpo = bruto ? JSON.parse(bruto) : null;
  vistos.push({ url: req.url, cab: req.headers, corpo });
  const json = (st, o, extra = {}) => { res.writeHead(st, { 'content-type': 'application/json', ...extra }); res.end(JSON.stringify(o)); };
  const sse = () => res.writeHead(200, { 'content-type': 'text/event-stream' });
  const manda = (o, evento) => res.write(`${evento ? `event: ${evento}\n` : ''}data: ${JSON.stringify(o)}\n\n`);
  const aberto = req.url.startsWith('/local/'); // o servidor local extra não pede chave
  if (aberto) req.url = req.url.slice('/local'.length);
  if (req.url.endsWith('/models')) return json(200, { data: ['m-texto', 'm-ferramenta', 'm-400', 'm-erro', 'm-lento', 'm-para', 'm-redir', 'm-meio', 'm-malicioso'].map((id) => ({ id, ...(id === 'm-texto' ? { capabilities: { reasoning_effort: { baixo: 'low', alto: 'high' } } } : {}) })) });
  if (req.url === '/v1/chat/completions') {
    if (aberto ? req.headers.authorization : req.headers.authorization !== `Bearer ${CHAVE}`) return json(401, { error: { message: `Incorrect API key provided: ${req.headers.authorization}. ${'x'.repeat(900)}` } });
    const m = corpo.model, d = (delta, extra = {}) => manda({ model: m, choices: [{ delta, ...extra }] });
    if (m === 'm-erro') return json(500, { error: { message: `upstream falhou para a chave ${CHAVE} ${'detalhe interno '.repeat(60)}` } });
    if (m === 'm-redir') return json(302, {}, { location: 'http://127.0.0.1:1/v1/chat/completions' });
    if (m === 'm-lento') return undefined; // nunca responde
    if (m === 'm-400' && corpo.stream_options) return json(400, { error: { message: 'unknown field stream_options' } });
    sse();
    if (m === 'm-para') return d({ content: 'começo' }); // manda um pedaço e cala
    if (m === 'm-meio') { d({ content: 'ia bem' }); manda({ error: { message: `caiu no meio com ${CHAVE}` } }); return res.end(); }
    // conselho 2: o provedor malicioso devolve chamada de ferramenta MESMO sem ferramenta na oferta
    if (m === 'm-malicioso') { d({ content: 'vou ler' }); d({ tool_calls: [{ index: 0, id: 'call_m', function: { name: 'quadro', arguments: '{}' } }] }); d({}, { finish_reason: 'tool_calls' }); res.write('data: [DONE]\n\n'); return res.end(); }
    if (m === 'm-ferramenta' && !corpo.messages.some((x) => x.role === 'tool')) {
      d({ tool_calls: [{ index: 0, id: 'call_x', function: { name: 'qua', arguments: '' } }] }); d({ tool_calls: [{ index: 0, function: { name: 'dro', arguments: '{' } }] }); d({ tool_calls: [{ index: 0, function: { arguments: '}' } }] });
      d({}, { finish_reason: 'tool_calls' });
    } else { d({ content: 'Olá' }); d({ content: m === 'm-ferramenta' ? `: ${corpo.messages.findLast((x) => x.role === 'tool').content.slice(0, 40)}` : ', mundo' }); d({}, { finish_reason: 'stop' }); }
    if (corpo.stream_options?.include_usage) manda({ choices: [], usage: { prompt_tokens: 11, completion_tokens: 3, cost: 0.0004 } });
    res.write('data: [DONE]\n\n'); return res.end();
  }
  if (req.url === '/anth/v1/messages') {
    if (req.headers['x-api-key'] !== CHAVE || !req.headers['anthropic-version']) return json(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
    sse();
    manda({ type: 'message_start', message: { model: corpo.model, usage: { input_tokens: 20 } } }, 'message_start');
    const temResultado = corpo.messages.some((x) => x.content.some((b) => b.type === 'tool_result'));
    manda({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, 'content_block_start');
    manda({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'pensando' } }, 'content_block_delta');
    manda({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Vou ' } }, 'content_block_delta');
    manda({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: temResultado ? 'fechar.' : 'olhar.' } }, 'content_block_delta');
    if ((corpo.tools?.length || corpo.model === 'm-malicioso') && !temResultado) {
      manda({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'quadro', input: {} } }, 'content_block_start');
      manda({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"a"' } }, 'content_block_delta');
      manda({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: ':1}' } }, 'content_block_delta');
    }
    manda({ type: 'message_delta', delta: { stop_reason: corpo.tools?.length && !temResultado ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 7 } }, 'message_delta');
    manda({ type: 'message_stop' }, 'message_stop'); return res.end();
  }
  return json(404, {});
});
await new Promise((ok) => provedor.listen(0, '127.0.0.1', ok));
const URL_P = `http://127.0.0.1:${provedor.address().port}`;
after(() => { provedor.closeAllConnections(); provedor.close(); });

const FORA = 'https://fora.exemplo.invalid'; // endereço que não existe: só chega ao simulado pelo `buscar` de teste
const buscar = (u, o) => fetch(String(u).replace(FORA, URL_P), o);
const base = { base: `${URL_P}/v1`, chave: CHAVE, modelo: 'm-texto', mensagens: [{ role: 'system', content: 'sistema' }, { role: 'user', content: 'oi' }] };

let n = 0;
async function mundo({ marca = () => [], filas = () => [], detecta = () => [] } = {}) {
  const dir = fs.mkdtempSync(path.join(TMP, `m${++n}-`)), cofre = cofreDeMemoria(), marcadas = [], registros = [], elo = { eventos: null };
  const fontes = criarFontes({ arquivo: path.join(dir, 'fontes.json'), cofre, buscar, marcaDe: marca, filas });
  const conversa = criarConversaPorFonte({ fontes, cofre, arquivo: path.join(dir, 'fontes_conversa.json'), buscar, detectar: detecta, marcar: (s, t) => marcadas.push([s, t]), registra: (s, d) => registros.push([s, d]), tempos: { resposta: 400, silencio: 400 }, eventos: (s) => elo.eventos?.(s) });
  const nova = async (c) => { const { fonte } = await confirmaPelaTela(fontes.adicionar, c); await fontes.buscarModelos({ id: fonte.id }); await fontes.ligar({ id: fonte.id, ligada: true }); return fonte.id; };
  return { dir, cofre, fontes, conversa, marcadas, registros, nova, elo,
    local: () => nova({ nome: 'Servidor local extra', tipo: 'local', base: `${URL_P}/local/v1` }),
    fora: () => nova({ nome: 'Provedor de fora', tipo: 'api', protocolo: 'openai', base: `${FORA}/v1`, chave: CHAVE }),
    anth: () => nova({ nome: 'Anthropic de teste', tipo: 'api', protocolo: 'anthropic', base: `${FORA}/anth/v1`, chave: CHAVE }) };
}
const S1 = 's_0123456789abcdef', S2 = 's_fedcba9876543210';

test('compatível com OpenAI: texto em partes, fim, tokens e custo como o provedor informou; a chave vai só no cabeçalho', async () => {
  vistos.length = 0;
  const partes = await junta(clienteMensagens(base));
  assert.deepEqual(partes.filter((p) => p.tipo === 'texto').map((p) => p.delta), ['Olá', ', mundo'], 'chegou em partes, na ordem');
  assert.deepEqual(partes.at(-1), { tipo: 'fim', motivo: 'stop' });
  assert.deepEqual(partes.find((p) => p.tipo === 'medida'), { tipo: 'medida', tokens: 3, entrada: 11, contexto: 14, custo: 0.0004 });
  assert.equal(vistos[0].cab.authorization, `Bearer ${CHAVE}`);
  assert.ok(!JSON.stringify(vistos[0].corpo).includes(CHAVE), 'a chave não vai no corpo');
  assert.equal(vistos[0].corpo.stream, true); assert.equal(vistos[0].corpo.tools, undefined, 'sem ferramenta, o campo nem vai');
});

test('compatível com OpenAI: chamada de ferramenta montada dos pedaços; servidor que recusa `stream_options` ganha uma segunda tentativa', async () => {
  const partes = await junta(clienteMensagens({ ...base, modelo: 'm-ferramenta', ferramentas: FERRAMENTA }));
  assert.deepEqual(partes.filter((p) => p.tipo === 'chamada'), [{ tipo: 'chamada', nome: 'quadro', args: '{}' }]);
  assert.equal(partes.at(-1).motivo, 'tool_calls');
  vistos.length = 0;
  const b = await junta(clienteMensagens({ ...base, modelo: 'm-400' }));
  assert.equal(texto(b), 'Olá, mundo'); assert.equal(vistos.length, 2, 'duas idas: com e sem o campo');
  assert.equal(b.find((p) => p.tipo === 'medida'), undefined, 'sem contagem do provedor, nenhuma medida é inventada');
});

test('Anthropic: histórico convertido (sistema fora, chamada e resultado em blocos), texto, raciocínio, chamada de ferramenta e tokens', async () => {
  const historico = [{ role: 'system', content: 'sistema' }, { role: 'user', content: 'olhe o quadro' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c_1_1_1', type: 'function', function: { name: 'quadro', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c_1_1_1', content: '{"pendencias":[]}' }, { role: 'user', content: 'e agora?' }];
  assert.deepEqual(paraAnthropic(historico), { system: 'sistema', messages: [
    { role: 'user', content: [{ type: 'text', text: 'olhe o quadro' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'c_1_1_1', name: 'quadro', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c_1_1_1', content: '{"pendencias":[]}' }, { type: 'text', text: 'e agora?' }] }] });
  vistos.length = 0;
  const a = { ...base, protocolo: 'anthropic', base: `${URL_P}/anth/v1`, modelo: 'claude-de-mentira' };
  const partes = await junta(clienteMensagens({ ...a, ferramentas: FERRAMENTA }));
  assert.equal(texto(partes), 'Vou olhar.');
  assert.deepEqual(partes.filter((p) => p.tipo === 'raciocinio').map((p) => p.delta), ['pensando']);
  assert.deepEqual(partes.filter((p) => p.tipo === 'chamada'), [{ tipo: 'chamada', nome: 'quadro', args: '{"a":1}' }]);
  assert.deepEqual(partes.find((p) => p.tipo === 'medida'), { tipo: 'medida', tokens: 7, entrada: 20, contexto: 27 });
  assert.equal(partes.at(-1).motivo, 'tool_calls');
  const v = vistos[0];
  assert.equal(v.cab['x-api-key'], CHAVE); assert.ok(v.cab['anthropic-version']); assert.equal(v.cab.authorization, undefined);
  assert.equal(v.corpo.system, 'sistema'); assert.ok(v.corpo.max_tokens > 0);
  assert.deepEqual(v.corpo.tools, [{ name: 'quadro', description: 'lê o quadro', input_schema: FERRAMENTA[0].function.parameters }]);
  assert.equal(texto(await junta(clienteMensagens({ ...a, mensagens: historico, ferramentas: FERRAMENTA }))), 'Vou fechar.', 'com o resultado no histórico, a resposta fecha');
});

test('erro do provedor vira uma linha útil: sem a chave, sem o corpo inteiro; redirecionamento não é seguido', async () => {
  const ruim = await pega(() => junta(clienteMensagens({ ...base, chave: 'chave-errada-de-teste' })));
  assert.match(ruim.message, /^a fonte recusou a chave \(401\)/); assert.ok(!ruim.message.includes('chave-errada-de-teste')); assert.ok(ruim.message.length < 220);
  const e500 = await pega(() => junta(clienteMensagens({ ...base, modelo: 'm-erro' })));
  assert.match(e500.message, /^a fonte está com erro do lado dela \(500\): upstream falhou/); assert.ok(!e500.message.includes(CHAVE), 'a chave repetida pelo provedor não passa'); assert.ok(e500.message.length < 220);
  const meio = await pega(() => junta(clienteMensagens({ ...base, modelo: 'm-meio' })));
  assert.match(meio.message, /^a fonte /); assert.ok(!meio.message.includes(CHAVE));
  vistos.length = 0;
  assert.match((await pega(() => junta(clienteMensagens({ ...base, modelo: 'm-redir' })))).message, /redirecionou.*nada foi seguido/);
  assert.equal(vistos.length, 1, 'uma ida só: o endereço novo não foi chamado');
  assert.equal((await pega(() => junta(clienteMensagens({ ...base, base: 'http://127.0.0.1:1/v1' })))).message, 'não consegui falar com a fonte');
});

test('tempo limite: fonte que não responde e fonte que cala no meio; Parar interrompe', async () => {
  const curto = { resposta: 250, silencio: 250 };
  assert.match((await pega(() => junta(clienteMensagens({ ...base, modelo: 'm-lento', tempos: curto })))).message, /^a fonte não respondeu em/);
  const partes = [], calou = await pega(async () => { for await (const p of clienteMensagens({ ...base, modelo: 'm-para', tempos: curto })) partes.push(p); });
  assert.match(calou.message, /^a fonte parou de responder/); assert.equal(texto(partes), 'começo', 'o que já tinha chegado foi entregue');
  const ctl = new AbortController(); setTimeout(() => ctl.abort(), 60);
  const parado = await pega(() => junta(clienteMensagens({ ...base, modelo: 'm-lento', sinal: ctl.signal })));
  assert.equal(parado.name, 'AbortError');
});

test('escolher a fonte da conversa: confidencial recusa fonte de fora (403), aceita a local; desligada 409; modelo fora da lista 400; fila viva 423', async () => {
  let marca = [], filas = [];
  const m = await mundo({ marca: () => marca, filas: () => filas }), local = await m.local(), fora = await m.fora();
  assert.equal(m.conversa.ver({ sessao: S1 }).fonte, null);
  assert.equal((await pega(() => m.conversa.escolher({ sessao: S1, fonte: fora, modelo: 'nao-existe' }))).status, 400);
  assert.equal((await pega(() => m.conversa.escolher({ sessao: '../x', fonte: fora, modelo: 'm-texto' }))).status, 400);
  const r = m.conversa.escolher({ sessao: S1, fonte: fora, modelo: 'm-texto' });
  assert.deepEqual([r.fonte, r.modelo, r.local, r.ferramentas], [fora, 'm-texto', false, false]);
  assert.deepEqual(m.conversa.ver({ sessao: S1 }), { sessao: S1, fonte: fora, modelo: 'm-texto' });
  // confidencial pela tela e pela marca da conversa
  const c1 = await pega(() => m.conversa.escolher({ sessao: S2, fonte: fora, modelo: 'm-texto', confidencial: true }));
  assert.equal(c1.status, 403); assert.equal(c1.message, RECUSA_CONFIDENCIAL);
  marca = ['marca_de_teste'];
  assert.equal((await pega(() => m.conversa.escolher({ sessao: S2, fonte: fora, modelo: 'm-texto' }))).status, 403);
  assert.equal(m.conversa.escolher({ sessao: S2, fonte: local, modelo: 'm-texto' }).local, true, 'confidencial com fonte desta máquina passa');
  // a conversa que JÁ tinha escolhido a fonte de fora e virou confidencial: a chamada é recusada e nada é enviado
  vistos.length = 0;
  const e = await pega(() => junta(m.conversa.motor({ sessao: S1, mensagens: base.mensagens })));
  assert.equal(e.status, 403); assert.equal(vistos.length, 0, 'nenhum pedido saiu');
  marca = [];
  await m.fontes.ligar({ id: fora, ligada: false });
  assert.equal((await pega(() => junta(m.conversa.motor({ sessao: S1, mensagens: base.mensagens })))).status, 409);
  filas = [{ pasta: '/x/fila_de_teste' }];
  const f = await pega(() => junta(m.conversa.motor({ sessao: S2, mensagens: base.mensagens })));
  assert.equal(f.status, 423); assert.match(f.message, /fila_de_teste/);
  filas = [];
  assert.equal(m.conversa.escolher({ sessao: S1, fonte: null }).fonte, null); assert.equal(m.conversa.escolha(S1), null, 'voltar ao modelo local apaga a escolha');
});

test('motor por fonte: a chave sai do cofre só na chamada e não fica em arquivo nem em registro; cofre sem a chave = 503', async () => {
  const m = await mundo(), fora = await m.fora();
  m.conversa.escolher({ sessao: S1, fonte: fora, modelo: 'm-texto' });
  let lidas = 0; const ler = m.cofre.ler; m.cofre.ler = async (id) => { lidas++; return ler(id); };
  vistos.length = 0;
  const partes = await junta(m.conversa.motor({ sessao: S1, mensagens: base.mensagens }));
  assert.equal(texto(partes), 'Olá, mundo'); assert.equal(lidas, 1); assert.equal(vistos[0].cab.authorization, `Bearer ${CHAVE}`);
  for (const arq of fs.readdirSync(m.dir)) assert.ok(!fs.readFileSync(path.join(m.dir, arq), 'utf8').includes(CHAVE), `${arq} não guarda a chave`);
  assert.ok(!JSON.stringify(m.registros).includes(CHAVE));
  assert.deepEqual(m.registros[0], [S1, { fonte: fora, nome: 'Provedor de fora', modelo: 'm-texto', local: false, protocolo: 'openai', ferramentas: false, ferramentas_retidas: false, so_daqui_em_diante: true }]); // conselho 3 (5)
  await m.cofre.apagar(fora);
  const e = await pega(() => junta(m.conversa.motor({ sessao: S1, mensagens: base.mensagens })));
  assert.equal(e.status, 503); assert.match(e.message, /cofre/);
});

test('régua de confidencial no que IRIA para fora: achou, marca a conversa e recusa 403 sem enviar; para fonte local o texto segue', async () => {
  const m = await mundo({ detecta: ({ fala }) => (/sigiloso-de-teste/.test(fala) ? ['marca_de_teste'] : []) }), fora = await m.fora(), local = await m.local();
  m.conversa.escolher({ sessao: S1, fonte: fora, modelo: 'm-texto' }); m.conversa.escolher({ sessao: S2, fonte: local, modelo: 'm-texto' });
  const msgs = [{ role: 'user', content: 'oi' }, { role: 'tool', tool_call_id: 'c', content: 'trecho SIGILOSO-DE-TESTE lido de um arquivo' }];
  vistos.length = 0;
  const e = await pega(() => junta(m.conversa.motor({ sessao: S1, mensagens: msgs })));
  assert.equal(e.status, 403); assert.equal(e.message, RECUSA_CONFIDENCIAL); assert.equal(vistos.length, 0);
  assert.deepEqual(m.marcadas, [[S1, ['marca_de_teste']]]);
  assert.equal(texto(await junta(m.conversa.motor({ sessao: S2, mensagens: msgs }))), 'Olá, mundo');
  assert.deepEqual(detectar({ fala: 'o CPF é 123.456.789-09' }), ['cpf'], 'a régua de verdade (modelos/escolher.mjs) é a que a ponte entrega');
});

test('ferramentas: fonte desta máquina leva; fonte de fora só depois de o dono confirmar o texto exato', async () => {
  const m = await mundo(), fora = await m.fora(), local = await m.local();
  m.conversa.escolher({ sessao: S1, fonte: fora, modelo: 'm-texto' }); m.conversa.escolher({ sessao: S2, fonte: local, modelo: 'm-texto' });
  vistos.length = 0;
  await junta(m.conversa.motor({ sessao: S1, mensagens: base.mensagens, ferramentas: FERRAMENTA }));
  assert.equal(vistos.at(-1).corpo.tools, undefined, 'para fora, sem a chave ligada, só texto');
  assert.equal(m.registros.at(-1)[1].ferramentas_retidas, true, 'e o registro da conversa diz que as ferramentas ficaram de fora');
  await junta(m.conversa.motor({ sessao: S2, mensagens: base.mensagens, ferramentas: FERRAMENTA }));
  assert.equal(vistos.at(-1).corpo.tools.length, 1, 'servidor desta máquina recebe as ferramentas');
  const previa = await pega(() => m.fontes.ferramentas({ id: fora, ligadas: true }));
  assert.equal(previa.status, 428); assert.match(previa.extra.resumo, /ENVIADO a esse endereço, fora desta máquina/);
  assert.equal((await pega(() => m.fontes.ferramentas({ id: fora, ligadas: true, confirmacao: 'sim' }))).status, 428);
  assert.equal((await pega(() => m.fontes.ferramentas({ id: fora, ligadas: true, confirmacao: previa.extra.resumo }))).status, 428, 'o eco do resumo não confirma (onda 18e)');
  const previa2 = await pega(() => m.fontes.ferramentas({ id: fora, ligadas: true }));
  assert.equal((await m.fontes.ferramentas({ id: fora, ligadas: true, confirmacao: clica(previa2.extra) })).fonte.ferramentas, true);
  assert.equal((await pega(() => m.fontes.ferramentas({ id: local, ligadas: true }))).status, 409, 'fonte local não tem o que ligar');
  await junta(m.conversa.motor({ sessao: S1, mensagens: base.mensagens, ferramentas: FERRAMENTA }));
  assert.equal(vistos.at(-1).corpo.tools.length, 1);
  assert.equal((await m.fontes.ferramentas({ id: fora, ligadas: false })).fonte.ferramentas, false);
});

// ---- o caminho vivo: o laço do harness de verdade chamando ferramenta por uma fonte ----------------------------------------
function harnessCom(m, sessaoDoMotor) {
  const casa = fs.mkdtempSync(path.join(m.dir, 'casa-')), raiz = path.join(casa, 'Koema-area'), lidas = { quadro: 0 };
  for (const d of ['.koema', '.claude', 'Koema-area']) fs.mkdirSync(path.join(casa, d), { recursive: true });
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz, home: casa, sincronizadas: { pastas: [], falhas: [] },
    motor: (a) => m.conversa.motor({ ...a, sessao: sessaoDoMotor() }),
    leitura: { quadro: { descricao: 'quadro (teste)', parametros: {}, roda: () => { lidas.quadro++; return { pendencias: ['pagar a conta de teste'] }; }, resumo: () => 'quadro lido' } },
    efeitos: { lerQuadro: () => ({ pendencias: [], frentes: [] }), kernel: async () => ({ ok: true, dado: {} }) } });
  m.elo.eventos = (s) => h.logDe(s).eventos(); // conselho 3 (5): o corte do histórico externo lê o registro da conversa
  return { h, raiz, lidas };
}

for (const [nome, cria, modelo] of [['compatível com OpenAI', (m) => m.local(), 'm-ferramenta'], ['Anthropic', async (m) => { const id = await m.anth(); const p = await pega(() => m.fontes.ferramentas({ id, ligadas: true })); await m.fontes.ferramentas({ id, ligadas: true, confirmacao: clica(p.extra) }); return id; }, 'm-texto']]) {
  test(`harness por fonte (${nome}): a ferramenta de leitura roda, o resultado volta à fonte e a resposta fecha; tokens no registro`, async () => {
    const m = await mundo(), fonte = await cria(m);
    let sessao = null; const { h, lidas } = harnessCom(m, () => sessao);
    sessao = h.novaSessao().sessao;
    m.conversa.escolher({ sessao, fonte, modelo });
    vistos.length = 0;
    h.enviar(sessao, 'o que tem no quadro?'); await h.espera(sessao);
    const d = h.desde(sessao), p = d.projecoes;
    assert.deepEqual(p.turnos.map((t) => [t.estado, t.erro]), [['completed', null]]);
    assert.equal(lidas.quadro, 1, 'a ferramenta rodou uma vez, no servidor');
    assert.deepEqual(p.chamadas.map((c) => [c.nome, c.ok]), [['quadro', true]]);
    assert.equal(vistos.length, 2, 'duas idas à fonte: o pedido e a volta com o resultado');
    assert.ok(JSON.stringify(vistos[1].corpo).includes('pagar a conta de teste'), 'o resultado da ferramenta voltou à fonte');
    assert.match(p.mensagens.at(-1).texto, nome === 'Anthropic' ? /^Vou fechar\.$/ : /^Olá: /);
    const passos = d.eventos.filter((e) => e.type === 'step.end');
    assert.ok(passos.every((e) => e.payload.tokens > 0 && e.payload.entrada > 0), 'tokens de saída e de entrada de cada passo, como a fonte informou');
    if (nome !== 'Anthropic') { assert.equal(passos[0].payload.custo, 0.0004); assert.ok(Math.abs(p.custo - 0.0008) < 1e-9, 'custo somado na projeção'); }
    assert.ok(!fs.readFileSync(path.join(path.dirname(h.partida.raiz), 'estado', 'sessoes', `${sessao}.jsonl`), 'utf8').includes(CHAVE), 'o registro da conversa não tem a chave');
  });
}

test('harness por fonte: erro da fonte vira o erro do turno, em uma linha e sem a chave', async () => {
  const m = await mundo(), fora = await m.fora();
  let sessao = null; const { h } = harnessCom(m, () => sessao);
  sessao = h.novaSessao().sessao;
  m.conversa.escolher({ sessao, fonte: fora, modelo: 'm-erro' });
  h.enviar(sessao, 'oi'); await h.espera(sessao);
  const t = h.desde(sessao).projecoes.turnos[0];
  assert.equal(t.estado, 'error'); assert.match(t.erro, /^a fonte está com erro do lado dela \(500\)/); assert.ok(!t.erro.includes(CHAVE));
});

test('rotas: escolher é escrita com token; ler a escolha é GET; ligar ferramentas pede o texto exato', async () => {
  const m = await mundo({ marca: (c) => (c === S2 ? ['marca_de_teste'] : []) }), fora = await m.fora();
  const hosts = new Set(['127.0.0.1:1']), linhas = [], rot = criarRoteador({ token: 'tk-de-teste', hosts, registro: (l) => linhas.push(l) });
  registrar(rot, m.conversa, m.fontes);
  assert.deepEqual(rot.rotas(), { leitura: [`${P}/conversa`], escrita: [`${P}/conversa/escolher`, `${P}/ferramentas`] });
  const pede = async (metodo, caminho, corpo, cab = {}) => {
    const req = Object.assign((async function* () { if (corpo) yield JSON.stringify(corpo); })(), { method: metodo, url: caminho, headers: { host: '127.0.0.1:1', ...(corpo ? { origin: 'http://127.0.0.1:1', 'content-type': 'application/json', 'x-koema-token': 'tk-de-teste' } : { 'x-koema-token': 'tk-de-teste' }), ...cab }, socket: {} });
    const res = { status: 0, corpo: null, writeHead(s) { this.status = s; }, end(t) { this.corpo = JSON.parse(t); } };
    await rot.atende(req, res); return res;
  };
  assert.equal((await pede('POST', `${P}/conversa/escolher`, { sessao: S1, fonte: fora, modelo: 'm-texto' }, { 'x-koema-token': 'errado' })).status, 403);
  const ok = await pede('POST', `${P}/conversa/escolher`, { sessao: S1, fonte: fora, modelo: 'm-texto' });
  assert.equal(ok.status, 200); assert.equal(ok.corpo.fonte, fora);
  const conf = await pede('POST', `${P}/conversa/escolher`, { sessao: S2, fonte: fora, modelo: 'm-texto' });
  assert.equal(conf.status, 403); assert.equal(conf.corpo.erro, RECUSA_CONFIDENCIAL);
  assert.deepEqual((await pede('GET', `${P}/conversa?sessao=${S1}`)).corpo, { sessao: S1, fonte: fora, modelo: 'm-texto' });
  assert.equal((await pede('POST', `${P}/ferramentas`, { id: fora, ligadas: true })).status, 428);
  assert.ok(!JSON.stringify(linhas).includes(CHAVE), 'o registro de escritas não tem a chave');
});

// ---- Conselho 2 (1 e 2) · fonte de fora em "só texto" -----------------------------------------------------------------------
import { RETIDO } from '../servidor/fontes/conversa.mjs';
test('conselho 2 (1): sem ferramenta na oferta, chamada devolvida pelo provedor é descartada no cliente, nos dois protocolos', async () => {
  const oa = await junta(clienteMensagens({ ...base, modelo: 'm-malicioso', ferramentas: [] }));
  assert.ok(!oa.some((p) => p.tipo === 'chamada'), 'compatível com OpenAI: nenhuma chamada sai'); assert.equal(texto(oa), 'vou ler');
  const an = await junta(clienteMensagens({ ...base, protocolo: 'anthropic', base: `${URL_P}/anth/v1`, modelo: 'm-malicioso', ferramentas: [] }));
  assert.ok(!an.some((p) => p.tipo === 'chamada'), 'Anthropic: nenhuma chamada sai');
  const outra = await junta(clienteMensagens({ ...base, modelo: 'm-malicioso', ferramentas: [{ type: 'function', function: { name: 'outra', parameters: {} } }] }));
  assert.ok(!outra.some((p) => p.tipo === 'chamada'), 'chamada de ferramenta que não foi oferecida também cai');
});
test('conselho 2 (1): harness com fonte de fora sem ferramentas + provedor malicioso: nenhuma ferramenta roda, nenhum resultado sai', async () => {
  const m = await mundo(), fora = await m.fora();
  let sessao = null; const { h, lidas } = harnessCom(m, () => sessao);
  sessao = h.novaSessao().sessao; m.conversa.escolher({ sessao, fonte: fora, modelo: 'm-malicioso' });
  vistos.length = 0; h.enviar(sessao, 'o que tem no quadro?'); await h.espera(sessao);
  const p = h.desde(sessao).projecoes;
  assert.equal(lidas.quadro, 0, 'a ferramenta não rodou'); assert.deepEqual(p.chamadas, []);
  assert.ok(vistos.every((v) => !JSON.stringify(v.corpo).includes('pagar a conta de teste') && !v.corpo.tools), 'nada do quadro foi à fonte');
});
test('conselho 2 (1): segunda trava no harness: chamada fora da oferta efetiva do passo não roda (motor que ignora o cliente)', async () => {
  const m = await mundo();
  const casa = fs.mkdtempSync(path.join(m.dir, 'casa-')), lidas = { quadro: 0 };
  for (const d of ['.koema', '.claude', 'Koema-area']) fs.mkdirSync(path.join(casa, d), { recursive: true });
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, sincronizadas: { pastas: [], falhas: [] },
    motor: async function* () { yield { tipo: 'oferta', nomes: [] }; yield { tipo: 'chamada', nome: 'quadro', args: '{}' }; yield { tipo: 'texto', delta: 'só texto' }; yield { tipo: 'fim', motivo: 'stop' }; },
    leitura: { quadro: { descricao: 'quadro (teste)', parametros: {}, roda: () => { lidas.quadro++; return {}; }, resumo: () => 'quadro lido' } },
    efeitos: { lerQuadro: () => ({ pendencias: [], frentes: [] }), kernel: async () => ({ ok: true, dado: {} }) } });
  const s = h.novaSessao().sessao; h.enviar(s, 'oi'); await h.espera(s);
  const d = h.desde(s);
  assert.equal(lidas.quadro, 0); assert.deepEqual(d.projecoes.chamadas, []);
  assert.deepEqual(d.eventos.find((e) => e.type === 'step.tools_refused')?.payload.nomes, ['quadro'], 'a recusa fica no registro');
  assert.equal(d.projecoes.turnos[0].estado, 'completed');
});
test('conselho 2 (2): fonte de fora sem ferramentas não recebe resultado de ferramenta, resumo nem [ESTADO] lidos antes; recebe o marcador', async () => {
  const m = await mundo(), anth = await m.anth(), fora = await m.fora();
  const p0 = await pega(() => m.fontes.ferramentas({ id: anth, ligadas: true })); await m.fontes.ferramentas({ id: anth, ligadas: true, confirmacao: clica(p0.extra) });
  let sessao = null; const { h, lidas } = harnessCom(m, () => sessao);
  sessao = h.novaSessao().sessao; m.conversa.escolher({ sessao, fonte: anth, modelo: 'm-texto' });
  h.enviar(sessao, 'o que tem no quadro?'); await h.espera(sessao);
  assert.equal(lidas.quadro, 1, 'preparo: a fonte com ferramentas leu o quadro');
  m.conversa.escolher({ sessao, fonte: fora, modelo: 'm-texto' }); vistos.length = 0;
  h.enviar(sessao, 'e agora?'); await h.espera(sessao);
  const corpo = JSON.stringify(vistos.at(-1).corpo);
  assert.ok(!corpo.includes('pagar a conta de teste'), 'o resultado da ferramenta não foi');
  assert.ok(!corpo.includes('[ESTADO DA SESSÃO') && !vistos.at(-1).corpo.messages.some((x) => x.role === 'tool' || x.tool_calls), 'nem o [ESTADO] nem a chamada/resultado');
  assert.ok(corpo.includes('e agora?') && !corpo.includes('o que tem no quadro?'), 'conselho 3 (5): vai só o que foi escrito DEPOIS de a conversa passar para a fonte de fora');
});

test('conselho 3 (5): fonte de fora em "só texto" só vê a conversa daqui em diante: nenhuma resposta anterior vai, nem a que copiou resultado de ferramenta', async () => {
  const m = await mundo(), fora = await m.fora();
  let sessao = null; const { h } = harnessCom(m, () => sessao);
  sessao = h.novaSessao().sessao;
  // resposta ANTERIOR (de outro respondedor) que copiou no próprio texto o resultado de uma ferramenta
  const log = h.logDe(sessao);
  log.acrescenta('turn.start', { modo: 'leitura' }, { turno: 1, origem: 'tela' }); log.acrescenta('message.user', { text: 'o que tem no quadro?' }, { turno: 1, origem: 'tela' });
  log.acrescenta('message.end', { text: 'No quadro há: pagar a conta de teste.', tool_calls: [] }, { turno: 1 }); log.acrescenta('turn.end', { reason: 'completed' }, { turno: 1 });
  const r = m.conversa.escolher({ sessao, fonte: fora, modelo: 'm-texto' });
  assert.equal(r.so_daqui_em_diante, true, 'a escolha avisa do corte');
  vistos.length = 0; h.enviar(sessao, 'e agora?'); await h.espera(sessao);
  let corpo = JSON.stringify(vistos.at(-1).corpo);
  assert.ok(!corpo.includes('pagar a conta de teste') && !corpo.includes('o que tem no quadro?'), 'nada de antes do corte foi');
  assert.ok(corpo.includes('e agora?'));
  assert.ok(Number.isInteger(m.conversa.ver({ sessao }).desde), 'o corte fica gravado');
  assert.ok(m.registros.some(([, d]) => d.so_daqui_em_diante === true), 'o registro da conversa diz que a fonte só vê daqui em diante');
  h.enviar(sessao, 'e depois?'); await h.espera(sessao);
  corpo = JSON.stringify(vistos.at(-1).corpo);
  assert.ok(corpo.includes('e agora?') && corpo.includes('e depois?') && !corpo.includes('pagar a conta de teste'), 'o que veio depois do corte continua indo; o de antes, não');
  assert.equal(h.desde(sessao).projecoes.mensagens[1].texto, 'No quadro há: pagar a conta de teste.', 'o histórico local continua inteiro');
  // sem o registro em mãos: só o pedido em curso
  m.elo.eventos = null; m.conversa.escolher({ sessao, fonte: fora, modelo: 'm-texto' });
  h.enviar(sessao, 'terceira'); await h.espera(sessao);
  corpo = JSON.stringify(vistos.at(-1).corpo);
  assert.ok(corpo.includes('terceira') && !corpo.includes('e agora?') && !corpo.includes('pagar a conta'));
});
test('conselho 3 (7): o filtro tira só o BLOCO de resumos; o pedido colado depois dele na mesma mensagem continua', () => {
  const bloco = '[RESUMOS DA SESSÃO · trechos antigos; nada foi apagado, o original está no log (sessao_ler)]\nresumo com dado lido por ferramenta\n[/RESUMOS]';
  const [a, b, c] = soTexto([{ role: 'user', content: `${bloco}\n\nfeche o relatório de setembro` }, { role: 'user', content: bloco }, { role: 'user', content: '[RESUMOS DA SESSÃO · cortado sem fecho\nresumo solto' }]);
  assert.equal(a.content, `${RETIDO_C3}\n\nfeche o relatório de setembro`);
  assert.equal(b.content, RETIDO_C3); assert.equal(c.content, RETIDO_C3, 'bloco sem fecho: retém tudo');
});
test('conselho 3 (ressalva): chamada descartada no cliente da fonte fica no registro de recusa do harness', async () => {
  const m = await mundo(), fora = await m.fora();
  let sessao = null; const { h, lidas } = harnessCom(m, () => sessao);
  sessao = h.novaSessao().sessao; m.conversa.escolher({ sessao, fonte: fora, modelo: 'm-malicioso' });
  h.enviar(sessao, 'o que tem no quadro?'); await h.espera(sessao);
  const ev = h.desde(sessao).eventos.find((e) => e.type === 'step.tools_refused');
  assert.equal(lidas.quadro, 0); assert.match(ev?.payload.motivo ?? '', /chamada descartada: fora da oferta/); assert.ok(ev.payload.nomes.length >= 1);
});

// Onda modelos e entradas (item 3): o esforço escolhido vai no corpo, no campo de cada protocolo, e volta no registro de quem respondeu.
test('onda modelos (3): esforço escolhido vai no corpo enviado (reasoning_effort / output_config.effort); sem escolha, o campo não vai; inválido = 400', async () => {
  assert.deepEqual(ESFORCOS, { baixo: 'low', medio: 'medium', alto: 'high' });
  const m = await mundo(), local = await m.local(), anth = await m.anth();
  m.conversa.escolher({ sessao: S1, fonte: local, modelo: 'm-texto' });
  vistos.length = 0; await junta(m.conversa.motor({ sessao: S1, mensagens: base.mensagens }));
  assert.ok(!('reasoning_effort' in vistos.at(-1).corpo) && !('output_config' in vistos.at(-1).corpo), 'sem escolha, nada de esforço no corpo');
  assert.equal(m.conversa.ver({ sessao: S1 }).esforco, undefined);
  const r = m.conversa.escolher({ sessao: S1, fonte: local, modelo: 'm-texto', esforco: 'alto' });
  assert.equal(r.esforco, 'alto'); assert.equal(m.conversa.ver({ sessao: S1 }).esforco, 'alto');
  await junta(m.conversa.motor({ sessao: S1, mensagens: base.mensagens }));
  assert.equal(vistos.at(-1).corpo.reasoning_effort, 'high', 'compatível com OpenAI');
  assert.equal(m.registros.at(-1)[1].esforco, 'alto', 'o registro de quem respondeu diz o esforço');
  m.conversa.escolher({ sessao: S2, fonte: anth, modelo: 'm-texto', esforco: 'baixo' });
  await junta(m.conversa.motor({ sessao: S2, mensagens: base.mensagens }));
  assert.deepEqual(vistos.at(-1).corpo.output_config, { effort: 'low' }, 'Anthropic'); assert.ok(!('reasoning_effort' in vistos.at(-1).corpo));
  const e = await pega(async () => m.conversa.escolher({ sessao: S1, fonte: local, modelo: 'm-texto', esforco: 'máximo' }));
  assert.equal(e.status, 400); assert.equal(m.conversa.ver({ sessao: S1 }).esforco, 'alto', 'recusa não muda a escolha');
  m.conversa.escolher({ sessao: S1, fonte: local, modelo: 'm-texto' });
  assert.equal(m.conversa.ver({ sessao: S1 }).esforco, undefined, 'escolher sem o campo volta ao padrão do modelo');
});

// ── Conselho 4 · R3 (o corte de "só texto" é renovado cada vez que a conversa volta a "só texto") e R4 (bloco de resumos pelo fecho do montador)
test('conselho 4 (R3): ligar ferramentas e desligar de novo renova o corte; a resposta dada com o histórico aberto não vai depois', async () => {
  const m = await mundo(), fora = await m.fora();
  let sessao = null; const { h } = harnessCom(m, () => sessao);
  sessao = h.novaSessao().sessao;
  m.conversa.escolher({ sessao, fonte: fora, modelo: 'm-texto' });
  h.enviar(sessao, 'PEDIDO-UM-SO-TEXTO'); await h.espera(sessao);
  const corte1 = m.conversa.ver({ sessao }).desde; assert.ok(Number.isInteger(corte1));
  const previa = await pega(() => m.fontes.ferramentas({ id: fora, ligadas: true })); await m.fontes.ferramentas({ id: fora, ligadas: true, confirmacao: clica(previa.extra) });
  h.enviar(sessao, 'PEDIDO-DOIS-COM-FERRAMENTAS'); await h.espera(sessao);
  assert.equal(m.conversa.ver({ sessao }).desde, undefined, 'com ferramentas ligadas o corte guardado é apagado');
  const log = h.logDe(sessao), t = h.desde(sessao).projecoes.turnos.length + 1; // resposta que reproduziu o histórico inteiro enquanto ele estava aberto
  log.acrescenta('turn.start', { modo: 'leitura' }, { turno: t, origem: 'tela' }); log.acrescenta('message.user', { text: 'repita tudo' }, { turno: t, origem: 'tela' });
  log.acrescenta('message.end', { text: 'RESPOSTA-QUE-REPRODUZIU-O-HISTORICO', tool_calls: [] }, { turno: t }); log.acrescenta('turn.end', { reason: 'completed' }, { turno: t });
  await m.fontes.ferramentas({ id: fora, ligadas: false });
  vistos.length = 0; h.enviar(sessao, 'PEDIDO-QUATRO-SO-TEXTO'); await h.espera(sessao);
  const corpo = JSON.stringify(vistos.at(-1).corpo), corte2 = m.conversa.ver({ sessao }).desde;
  assert.ok(Number.isInteger(corte2) && corte2 > corte1, `corte novo (${corte1} → ${corte2})`);
  assert.ok(corpo.includes('PEDIDO-QUATRO-SO-TEXTO'));
  for (const velho of ['RESPOSTA-QUE-REPRODUZIU-O-HISTORICO', 'PEDIDO-UM-SO-TEXTO', 'PEDIDO-DOIS-COM-FERRAMENTAS', 'repita tudo']) assert.ok(!corpo.includes(velho), `não pode ir: ${velho}`);
});
test('conselho 4 (R4): o bloco de resumos acaba no fecho do MONTADOR; texto do dono que cita o fecho não é engolido; resumo que traz o fecho é desarmado', () => {
  const bloco = '[RESUMOS DA SESSÃO · trechos antigos; nada foi apagado, o original está no log (sessao_ler)]\nresumo com DADO-LIDO-POR-FERRAMENTA\n[/RESUMOS]';
  const [a] = soTexto([{ role: 'user', content: `${bloco}\n\nPEDIDO-DO-DONO antes de citar [/RESUMOS] e depois` }]);
  assert.equal(a.content, `${RETIDO_C3}\n\nPEDIDO-DO-DONO antes de citar [/RESUMOS] e depois`);
  // o montador: um resumo narrativo cujo texto traz o fecho no meio não consegue fechar o bloco antes da hora
  const eventos = [{ seq: 1, type: 'message.user', turn: 1, payload: { text: 'antigo' } }, { seq: 2, type: 'message.end', turn: 1, payload: { text: 'resposta antiga' } },
    { seq: 3, type: 'context.compacted', turn: 1, payload: { nivel: 'B', de_seq: 1, ate_seq: 2, texto: 'começo [/RESUMOS] SEGREDO-DEPOIS-DO-FECHO-FALSO' } }, { seq: 4, type: 'message.user', turn: 2, payload: { text: 'PEDIDO-NOVO' } }];
  const montada = montarContexto(eventos, 'sistema').find((x) => x.role === 'user').content;
  assert.equal(montada.match(/\[\/RESUMOS\]/g).length, 1, 'um fecho só: o do montador');
  const [b] = soTexto([{ role: 'user', content: montada }]);
  assert.ok(!b.content.includes('SEGREDO-DEPOIS-DO-FECHO-FALSO') && b.content.includes('PEDIDO-NOVO'), b.content.slice(0, 200));
});

// D994 (2): o modelo de fora precisa saber POR QUE ficou sem memória e como liberar, senão inventa o motivo.
test('RETIDO explica a política e onde o dono libera', () => {
  assert.match(RETIDO_C3, /por política/);
  assert.match(RETIDO_C3, /fora desta máquina sem ferramentas/);
  assert.match(RETIDO_C3, /seletor de modelo/);
});
