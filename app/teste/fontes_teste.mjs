// Onda servidor (item D) · Fontes de modelo: descoberta de programas pelo PATH, fontes por chave e por servidor local, cofre, catálogo
// agrupado com favorito e as duas travas. SERVIDOR SIMULADO local no lugar de qualquer provedor: nada sai desta máquina.
// O único contato com algo real é o cofre do sistema (`secret-tool`), com um segredo FALSO sob um atributo de teste, apagado no fim.
// Rodar: node --test teste/fontes_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { clica, confirmaPelaTela } from './_confirmacao.mjs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { criarFontes, normalizarBase, PROTOCOLOS, RECUSA_CONFIDENCIAL } from '../servidor/fontes/fontes.mjs';
import { cofreDoSistema, cofreDeMemoria } from '../servidor/fontes/cofre.mjs';
import { registrar, P } from '../servidor/fontes/rotas.mjs';
import { noPath, descobrir, estadoDasContas } from '../servidor/assinaturas/descoberta.mjs';
import { criarAssinaturas } from '../servidor/assinaturas/assinaturas.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { fabricaFalso } from './_programa_falso.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fontes-teste-'));
const CHAVE = `sk-teste-${crypto.randomBytes(8).toString('hex')}`; // não é credencial de nada
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } assert.fail('devia ter recusado'); };

// ---- o "provedor" de mentira --------------------------------------------------------------------------------------------
const vistos = [];
const provedor = http.createServer((req, res) => {
  vistos.push({ url: req.url, cab: req.headers });
  const json = (st, o, extra = {}) => { res.writeHead(st, { 'content-type': 'application/json', ...extra }); res.end(JSON.stringify(o)); };
  if (req.url === '/v1/models') return req.headers.authorization === `Bearer ${CHAVE}` ? json(200, { data: [{ id: 'modelo-b' }, { id: 'modelo-a' }, { id: 'nome com espaço' }, { id: 'modelo-a' }] }) : json(401, { error: { message: `Incorrect API key provided: ${req.headers.authorization}` } });
  if (req.url === '/anth/v1/models') return req.headers['x-api-key'] === CHAVE && req.headers['anthropic-version'] ? json(200, { data: [{ id: 'claude-de-mentira', display_name: 'Claude de mentira' }] }) : json(401, {});
  if (req.url === '/local/v1/models') return json(200, { data: [{ id: 'local-1' }, { id: 'local-2' }] });
  if (req.url === '/redir/models') return json(302, {}, { location: '/v1/models' });
  if (req.url === '/torto/models') { res.writeHead(200); return res.end('<html>não é JSON</html>'); }
  if (req.url === '/lento/models') return; // nunca responde
  json(404, {});
});
await new Promise((ok) => provedor.listen(0, '127.0.0.1', ok));
const URL_P = `http://127.0.0.1:${provedor.address().port}`;
after(() => { provedor.closeAllConnections(); provedor.close(); });

let n = 0;
function mundo(extra = {}) {
  const arquivo = path.join(TMP, `fontes-${++n}.json`), cofre = extra.cofre ?? cofreDeMemoria();
  // O transporte de teste leva só o endpoint HTTPS cadastrado ao provedor fake de loopback.
  const buscar = (url, op) => {
    const u = new URL(url);
    if (u.hostname === '127.0.0.1' && [new URL(URL_P).port, '9'].includes(u.port)) return fetch(url.replace(/^https:/, 'http:'), op);
    throw new Error('endereço não previsto no teste');
  };
  const f = criarFontes({ arquivo, cofre, buscar, limites: { tempoMs: 400 }, ...extra });
  return { f, arquivo, cofre, disco: () => fs.readFileSync(arquivo, 'utf8') };
}
const apiConfirma = (f, corpo) => confirmaPelaTela(f.adicionar, corpo);
const URL_API = URL_P.replace(/^http:/, 'https:');
const api = (extra = {}) => ({ nome: 'Provedor de teste', tipo: 'api', protocolo: 'openai', base: `${URL_API}/v1`, chave: CHAVE, ...extra });

test('endereço-base: com chave, HTTPS fora desta máquina (D946: http só no loopback); nada de usuário, senha ou parâmetro no endereço', () => {
  assert.deepEqual(normalizarBase('https://api.exemplo.test/v1/', 'api'), { base: 'https://api.exemplo.test/v1', local: false });
  assert.deepEqual(normalizarBase('http://127.0.0.1:1234/v1', 'api'), { base: 'http://127.0.0.1:1234/v1', local: true }, 'D946: loopback por http, a chave não sai da máquina');
  assert.deepEqual(normalizarBase('http://localhost:11434/v1', 'local'), { base: 'http://localhost:11434/v1', local: true });
  assert.equal(normalizarBase('http://192.168.0.7:8080/v1', 'local').local, false, 'servidor em outra máquina da rede não conta como local');
  for (const [ruim, tipo] of [['http://api.exemplo.test/v1', 'api'], ['https://usuario:senha@api.exemplo.test/v1', 'api'], ['https://api.exemplo.test/v1?key=abc', 'api'], ['https://api.exemplo.test/v1#x', 'api'],
    ['ftp://x.test', 'local'], ['file:///etc/passwd', 'local'], ['', 'api'], [null, 'api'], ['javascript:alert(1)', 'local'], [`https://x.test/${'a'.repeat(400)}`, 'api']])
    assert.throws(() => normalizarBase(ruim, tipo), (e) => e.status === 400, `devia recusar ${ruim}`);
});

test('fonte por chave: cadastro entra desligado, a chave vai só para o cofre e não aparece em resposta nem em disco', async () => {
  const { f, cofre, disco } = mundo();
  const r = await apiConfirma(f, api());
  assert.equal(r.fonte.ligada, false); assert.equal(r.fonte.tem_chave, true); assert.equal(r.fonte.local, false); assert.equal(r.fonte.protocolo, 'openai');
  assert.equal((await cofre.ler(r.fonte.id)).segredo, CHAVE);
  const tudo = JSON.stringify([r, await f.listar(), await f.catalogo(), await f.testar({ id: r.fonte.id }), await f.buscarModelos({ id: r.fonte.id }), await f.ligar({ id: r.fonte.id, ligada: true }), await f.listar()]);
  assert.ok(!tudo.includes(CHAVE) && !disco().includes(CHAVE), 'a chave não volta em resposta nenhuma e não está no arquivo');
  process.platform !== 'win32' && assert.equal(fs.statSync(path.join(TMP, `fontes-${n}.json`)).mode & 0o777, 0o600);
  for (const ruim of [{ chave: undefined }, { chave: 'curta' }, { chave: 'com espaço dentro' }, { protocolo: 'outro' }, { tipo: 'nuvem' }, { nome: 'x' }, { nome: 'token=abcdefghijk' }, { base: 'http://fora.exemplo.test/v1' }])
    assert.equal((await pega(() => apiConfirma(f, api({ nome: 'Outra', ...ruim })))).status, 400, JSON.stringify(ruim));
  assert.equal((await pega(() => apiConfirma(f, api()))).status, 409, 'nome repetido');
});

test('buscar modelos: OpenAI e Anthropic com o cabeçalho certo; lista limpa e ordenada; a chave só vai ao endereço cadastrado', async () => {
  const { f } = mundo();
  const a = (await apiConfirma(f, api())).fonte, b = (await apiConfirma(f, api({ nome: 'Anthropic de teste', protocolo: 'anthropic', base: `${URL_API}/anth/v1` }))).fonte;
  vistos.length = 0;
  assert.deepEqual((await f.buscarModelos({ id: a.id })).modelos, ['modelo-a', 'modelo-b'], 'sem repetido, sem nome fora do formato, em ordem');
  assert.deepEqual((await f.buscarModelos({ id: b.id })).modelos, ['claude-de-mentira']);
  assert.deepEqual(vistos.map((v) => v.url), ['/v1/models', '/anth/v1/models']);
  assert.equal(vistos[0].cab.authorization, `Bearer ${CHAVE}`); assert.equal(vistos[0].cab['x-api-key'], undefined);
  assert.equal(vistos[1].cab['x-api-key'], CHAVE); assert.equal(vistos[1].cab['anthropic-version'], '2023-06-01'); assert.equal(vistos[1].cab.authorization, undefined);
  const l = (await f.listar()).fontes.find((x) => x.id === a.id);
  assert.deepEqual(l.modelos.map((m) => m.id), ['modelo-a', 'modelo-b']); assert.equal(l.ultimo_teste.ok, true); assert.ok(l.modelos_em);
  assert.deepEqual(Object.keys(PROTOCOLOS), ['openai', 'anthropic']);
});

test('testar conexão: chave recusada, redirecionamento, resposta torta e endereço mudo viram motivo em uma linha, sem eco da chave', async () => {
  const { f, cofre } = mundo();
  const a = (await apiConfirma(f, api())).fonte;
  assert.deepEqual((({ ok, status, modelos }) => ({ ok, status, modelos }))((await f.testar({ id: a.id })).teste), { ok: true, status: 200, modelos: 2 });
  await cofre.guardar(a.id, 'chave-errada-xyz-123456'); // o provedor de mentira repete a chave errada no corpo do erro
  const t = await f.testar({ id: a.id });
  assert.equal(t.teste.ok, false); assert.equal(t.teste.status, 401); assert.equal(t.teste.motivo, 'o endereço recusou a chave');
  assert.ok(!JSON.stringify(t).includes('chave-errada-xyz'), 'o corpo do erro do provedor não é repassado');
  await cofre.guardar(a.id, CHAVE);
  const casos = { redir: /redirecionou.*nada foi seguido/, torto: /não é uma lista de modelos/, lento: /sem resposta em/, nada: /respondeu 404/ };
  for (const [rota, re] of Object.entries(casos)) {
    const x = (await apiConfirma(f, api({ nome: `Caso ${rota}`, base: `${URL_API}/${rota}` }))).fonte; vistos.length = 0;
    const r = await f.testar({ id: x.id });
    assert.equal(r.teste.ok, false); assert.match(r.teste.motivo, re); assert.ok(!r.teste.motivo.includes('\n'));
    if (rota === 'redir') assert.deepEqual(vistos.map((v) => v.url), ['/redir/models'], 'o redirecionamento não foi seguido: a chave não foi ao segundo endereço');
    assert.equal((await pega(() => f.buscarModelos({ id: x.id }))).status, 502);
  }
  const morto = (await apiConfirma(f, api({ nome: 'Porta fechada', base: 'https://127.0.0.1:9/v1' }))).fonte;
  assert.match((await f.testar({ id: morto.id })).teste.motivo, /não consegui falar com o endereço/);
  assert.equal((await pega(() => f.testar({ id: 'nao-existe' }))).status, 404);
});

test('servidor local compatível: endereço além do padrão, sem chave; só o desta máquina conta como local', async () => {
  const { f, cofre } = mundo();
  const l = (await f.adicionar({ nome: 'Servidor local 2', tipo: 'local', base: `${URL_P}/local/v1` })).fonte;
  assert.deepEqual([l.tipo, l.protocolo, l.local, l.tem_chave, l.ligada], ['local', 'openai', true, false, false]);
  assert.equal((await cofre.ler(l.id)).ok, false, 'fonte local não põe nada no cofre');
  vistos.length = 0;
  assert.deepEqual((await f.buscarModelos({ id: l.id })).modelos, ['local-1', 'local-2']); assert.equal(vistos[0].cab.authorization, undefined);
  const pedidoRede = { nome: 'Servidor da rede', tipo: 'local', base: 'http://192.168.77.7:8080/v1' };
  const pendente = await pega(() => f.adicionar(pedidoRede));
  assert.equal(pendente.status, 428); assert.match(pendente.extra.resumo, /NÃO é deste computador/);
  assert.ok(!(await f.listar()).fontes.some((fonte) => fonte.nome === pedidoRede.nome), 'sem confirmação, a fonte não é criada');
  const rede = (await f.adicionar({ ...pedidoRede, confirmacao: clica(pendente.extra) })).fonte;
  assert.equal(rede.local, false);
  assert.equal((await pega(() => f.adicionar({ nome: 'Local com chave', tipo: 'local', base: `${URL_P}/local/v1`, chave: CHAVE }))).status, 400);
  assert.equal((await pega(() => f.adicionar({ nome: 'Local anthropic', tipo: 'local', protocolo: 'anthropic', base: `${URL_P}/local/v1` }))).status, 400);
});

test('ligar, desligar e remover: remover pede confirmação e apaga a chave do cofre; cofre que não apaga mantém a fonte', async () => {
  const { f, cofre, disco } = mundo();
  const a = (await apiConfirma(f, api())).fonte;
  assert.equal((await f.ligar({ id: a.id, ligada: true })).fonte.ligada, true); assert.equal((await f.ligar({ id: a.id, ligada: false })).fonte.ligada, false);
  assert.equal((await pega(() => f.ligar({ id: a.id }))).status, 400);
  await f.favorito({ fonte: a.id, modelo: 'modelo-a', favorito: true });
  const p = await pega(() => f.remover({ id: a.id }));
  assert.equal(p.status, 428); assert.match(p.extra.resumo, /A chave também é apagada do cofre/); assert.ok(!p.extra.resumo.includes(CHAVE));
  assert.equal((await pega(() => f.remover({ id: a.id, confirmacao: 'sim' }))).status, 428);
  const p2 = await pega(() => f.remover({ id: a.id })); await f.remover({ id: a.id, confirmacao: clica(p2.extra) });
  assert.equal((await cofre.ler(a.id)).ok, false, 'a chave saiu do cofre'); assert.deepEqual(JSON.parse(disco()), { fontes: {}, favoritos: [] });
  const teimoso = { ...cofreDeMemoria(), apagar: async () => ({ ok: false, motivo: 'o cofre do sistema recusou o pedido' }) }, m = mundo({ cofre: teimoso });
  const b = (await apiConfirma(m.f, api())).fonte, pb = await pega(() => m.f.remover({ id: b.id }));
  const e = await pega(() => m.f.remover({ id: b.id, confirmacao: clica(pb.extra) }));
  assert.equal(e.status, 502); assert.match(e.message, /a fonte foi mantida/); assert.equal((await m.f.listar()).fontes.length, 1);
});

test('cofre não disponível: a fonte por chave não é cadastrada, a chave não fica em lugar nenhum, e a que já existe diz "não disponível: cofre"', async () => {
  const trancado = { nome: 'trancado', guardar: async () => ({ ok: false, motivo: 'o cofre do sistema não respondeu a tempo (pode estar trancado ou pedindo senha)' }), ler: async () => ({ ok: false, motivo: 'a chave não está no cofre' }), apagar: async () => ({ ok: true }) };
  const { f, arquivo } = mundo({ cofre: trancado });
  const e = await pega(() => apiConfirma(f, api()));
  assert.equal(e.status, 503); assert.match(e.message, /^não disponível: cofre \(.*trancado/); assert.ok(!e.message.includes(CHAVE)); assert.ok(!fs.existsSync(arquivo), 'nada foi gravado');
  assert.equal((await f.adicionar({ nome: 'Local segue', tipo: 'local', base: `${URL_P}/local/v1` })).fonte.tipo, 'local', 'fonte sem chave não depende do cofre');
  // fonte que já existia e cuja chave sumiu do cofre
  const m = mundo(), a = (await apiConfirma(m.f, api())).fonte; await m.cofre.apagar(a.id); vistos.length = 0;
  const t = await m.f.testar({ id: a.id });
  assert.equal(t.teste.ok, false); assert.match(t.teste.motivo, /^não disponível: cofre \(a chave não está no cofre\)$/); assert.equal(vistos.length, 0, 'sem chave, o endereço nem é chamado');
  assert.equal((await pega(() => m.f.buscarModelos({ id: a.id }))).status, 503);
});

test('cofre do sistema (secret-tool de verdade, segredo FALSO sob atributo de teste, apagado no fim)', async (t) => {
  const servico = `koema-canvas-teste-${crypto.randomBytes(4).toString('hex')}`, cofre = cofreDoSistema({ servico, timeout: 4000 }), id = 'fonte-de-teste';
  t.after(async () => { await cofre.apagar(id); });
  const g = await cofre.guardar(id, CHAVE);
  if (!g.ok) {
    t.diagnostic(`COFRE NÃO FUNCIONOU sem interação: ${g.motivo}`);
    const { f, disco } = mundo({ cofre });
    // onda 18d: o cofre real pode falhar uma vez (lento, trancado) e responder na tentativa seguinte. Aí cadastrar dá certo e isso NÃO
    // é defeito do app: confere que a chave não foi ao disco e limpa. Só quando continua sem cofre, a recusa tem de ser 503.
    let r = null;
    try { r = await apiConfirma(f, api()); } catch (e) { assert.equal(e.status, 503, 'sem cofre, a fonte por chave fica "não disponível: cofre"'); return; }
    t.diagnostic('o cofre falhou na primeira gravação e respondeu na segunda: a fonte entrou normalmente');
    t.after(async () => { await cofre.apagar(r.fonte.id); });
    assert.ok(!disco().includes(CHAVE), 'mesmo assim a chave não vai para o disco');
    return;
  }
  // onda 18f (P2-11): o chaveiro do sistema pode RECUSAR depois de ter gravado (trancou, pediu senha, passou do tempo). A recusa é um
  // resultado válido: o app responde "não disponível: cofre…" e nada de chave vai ao disco. Só falha o teste resposta errada.
  const recusou = (motivo) => { t.diagnostic(`o chaveiro recusou no meio do teste (resultado válido): ${motivo}`); return true; };
  const lido = await cofre.ler(id);
  if (!lido.ok) return void recusou(lido.motivo);
  assert.deepEqual(lido, { ok: true, segredo: CHAVE });
  assert.equal((await cofre.ler('outra-fonte')).ok, false);
  assert.equal((await cofre.guardar('../x', CHAVE)).ok, false, 'identificador fora do formato não chega ao programa');
  // de ponta a ponta: cadastro com o cofre de verdade, consulta ao provedor de mentira, remoção que limpa o cofre
  const { f, disco } = mundo({ cofre });
  let a;
  try { a = (await apiConfirma(f, api())).fonte; } catch (e) { assert.equal(e.status, 503); assert.match(e.message, /^não disponível: cofre/); assert.ok(!fs.existsSync(path.join(TMP, `fontes-${n}.json`)) || !disco().includes(CHAVE)); return void recusou(e.message); }
  t.after(async () => { await cofre.apagar(a.id); });
  assert.ok(!disco().includes(CHAVE));
  const teste = (await f.testar({ id: a.id })).teste;
  if (!teste.ok && /^não disponível: cofre/.test(teste.motivo || '')) return void recusou(teste.motivo);
  assert.equal(teste.ok, true, 'a chave lida do cofre autentica no provedor de mentira');
  const p = await pega(() => f.remover({ id: a.id })); await f.remover({ id: a.id, confirmacao: clica(p.extra) });
  assert.equal((await cofre.ler(a.id)).ok, false, 'remover a fonte tirou a chave do cofre');
  assert.deepEqual(await cofre.apagar(id), { ok: true }); assert.equal((await cofre.ler(id)).ok, false);
  t.diagnostic('COFRE FUNCIONOU: guardar, ler e apagar pelo secret-tool, sem interação');
  const sem = cofreDoSistema({ programa: path.join(TMP, 'secret-tool-que-nao-existe') });
  assert.match((await sem.guardar(id, CHAVE)).motivo, /não está instalado/);
});

// ---- catálogo e travas ----------------------------------------------------------------------------------------------------
async function comCatalogo(extra = {}) {
  const marcas = { 'conversa-marcada': ['financeiro'] }, vivas = [];
  const m = mundo({ marcaDe: (c) => marcas[c] ?? [], filas: () => vivas, locais: async () => [{ id: 'qwen-local', nome: 'Qwen local', carregado: true }],
    contas: async () => [{ id: 'claude', nome: 'Claude Code', instalado: true, suportado: true, local: false, estado: 'logado' }, { id: 'claude-local', nome: 'Claude Code · modelo local', instalado: true, suportado: true, local: true, estado: 'desconhecido' },
      { id: 'codex', nome: 'Codex', instalado: false, estado: 'nao_instalado' }, { id: 'hermes', nome: 'Hermes', instalado: true, suportado: false, estado: 'nao_suportado' }], ...extra });
  const a = (await apiConfirma(m.f, api({ base: 'https://api.exemplo.test/v1', nome: 'Provedor de fora' }))).fonte, l = (await m.f.adicionar({ nome: 'Servidor local 2', tipo: 'local', base: `${URL_P}/local/v1` })).fonte;
  const pedidoRede = { nome: 'Servidor da rede', tipo: 'local', base: 'http://192.168.77.7:8080/v1' };
  const pendente = await pega(() => m.f.adicionar(pedidoRede));
  assert.equal(pendente.status, 428);
  const rede = (await m.f.adicionar({ ...pedidoRede, confirmacao: clica(pendente.extra) })).fonte, desligada = (await apiConfirma(m.f, api({ nome: 'Desligada' }))).fonte;
  // listas de modelos postas direto no cadastro (o provedor de fora não existe; a busca já foi testada acima)
  const d = JSON.parse(m.disco()); d.fontes[a.id].modelos = ['gpt-de-mentira', 'outro']; d.fontes[rede.id].modelos = ['rede-1']; d.fontes[desligada.id].modelos = ['x']; fs.writeFileSync(m.arquivo, JSON.stringify(d));
  await m.f.buscarModelos({ id: l.id });
  for (const x of [a, l, rede]) await m.f.ligar({ id: x.id, ligada: true });
  return { ...m, a, l, rede, desligada, vivas };
}

test('catálogo do seletor: modelos agrupados por fonte, só fonte ligada, com favorito', async () => {
  const { f, a, l, rede } = await comCatalogo();
  await f.favorito({ fonte: a.id, modelo: 'gpt-de-mentira', favorito: true }); await f.favorito({ fonte: 'local', modelo: 'qwen-local', favorito: true }); await f.favorito({ fonte: 'contas', modelo: 'claude', favorito: true });
  const c = await f.catalogo();
  assert.deepEqual(c.grupos.map((g) => [g.id, g.tipo, g.local, g.itens.map((i) => i.id)]), [['local', 'local', true, ['qwen-local']], [l.id, 'local', true, ['local-1', 'local-2']], [rede.id, 'local', false, ['rede-1']],
    ['contas', 'conta', false, ['claude', 'claude-local']], [a.id, 'api', false, ['gpt-de-mentira', 'outro']]], 'a fonte desligada, a conta não instalada e a não suportada ficam fora');
  assert.deepEqual(c.favoritos.map((x) => `${x.grupo}:${x.id}`), ['local:qwen-local', 'contas:claude', `${a.id}:gpt-de-mentira`]);
  assert.equal(c.grupos[4].itens[0].favorito, true); assert.equal(c.grupos[4].itens[1].favorito, false); assert.deepEqual(c.confidencial, { ativa: false }); assert.ok(c.grupos.every((g) => g.travado === false));
  await f.favorito({ fonte: a.id, modelo: 'gpt-de-mentira', favorito: false });
  assert.equal((await f.catalogo()).favoritos.length, 2);
  assert.equal((await pega(() => f.favorito({ fonte: '../x', modelo: 'm', favorito: true }))).status, 400);
});

test('trava de confidencial: conversa marcada só enxerga fontes locais, e usar fonte de fora é recusado no servidor', async () => {
  const { f, a, l, rede } = await comCatalogo();
  const c = await f.catalogo({ conversa: 'conversa-marcada' });
  assert.deepEqual(c.grupos.map((g) => [g.id, g.itens.map((i) => i.id)]), [['local', ['qwen-local']], [l.id, ['local-1', 'local-2']], ['contas', ['claude-local']]], 'a fonte por chave, o servidor de outra máquina e a conta de nuvem somem');
  assert.ok(c.grupos.every((g) => g.itens.every((i) => i.local)));
  assert.equal(c.confidencial.ativa, true); assert.deepEqual(c.confidencial.tipos, ['financeiro']); assert.match(c.confidencial.motivo, /^Conversa confidencial: só fontes locais \(4 opções fora desta máquina não aparecem\)\.$/); assert.equal(c.confidencial.grupos_escondidos, 2);
  assert.equal((await f.catalogo({ conversa: 'conversa-comum' })).grupos.length, 5);
  for (const fonte of [a.id, rede.id]) { const e = await pega(() => f.exigeUso({ fonte, conversa: 'conversa-marcada' })); assert.equal(e.status, 403); assert.equal(e.message, RECUSA_CONFIDENCIAL); }
  assert.equal((await pega(() => f.exigeUso({ fonte: a.id, confidencial: true }))).status, 403, 'a marca vinda da tela também trava');
  assert.deepEqual(f.exigeUso({ fonte: l.id, conversa: 'conversa-marcada' }), { ok: true, fonte: l.id, local: true });
  assert.equal(f.exigeUso({ fonte: a.id, conversa: 'conversa-comum' }).ok, true);
  const quebrada = await comCatalogo({ marcaDe: () => { throw new Error('arquivo de marcas ilegível'); } });
  assert.equal((await quebrada.f.catalogo({ conversa: 'qualquer' })).confidencial.ativa, true, 'marca que não pôde ser lida conta como confidencial');
  assert.equal((await pega(() => quebrada.f.exigeUso({ fonte: quebrada.a.id, conversa: 'qualquer' }))).status, 403);
});

test('trava de fila: com teste de modelos vivo só os grupos desta máquina ficam travados, com o motivo em uma linha', async () => {
  const { f, a, l, rede, vivas } = await comCatalogo();
  vivas.push({ pasta: '/qualquer/work/bakeoff_teste_1' });
  const c = await f.catalogo();
  assert.deepEqual(c.grupos.map((g) => [g.id, g.travado]), [['local', true], [l.id, true], [rede.id, false], ['contas', false], [a.id, false]]);
  assert.equal(c.grupos[0].motivo, 'há teste de modelos em fila (bakeoff_teste_1): a placa de vídeo está reservada para a medição'); assert.ok(!c.grupos[0].motivo.includes('\n'));
  assert.deepEqual(c.filas, ['bakeoff_teste_1']); assert.equal(c.grupos[4].motivo, undefined);
});

test('rotas: escrita sem token é recusada; a chave não aparece no registro de escritas nem em resposta de rota', async () => {
  const registro = [], hosts = new Set(), token = 't'.repeat(64);
  const rot = criarRoteador({ token, hosts, registro: (l) => registro.push(l) }), { f, disco } = mundo();
  registrar(rot, f);
  const srv = http.createServer((q, r) => rot.atende(q, r).then((ok) => { if (!ok) { r.writeHead(404); r.end(); } })); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${srv.address().port}`; hosts.add(`127.0.0.1:${srv.address().port}`);
  const post = async (rota, corpo, tk = token) => { const r = await fetch(base + P + rota, { method: 'POST', body: JSON.stringify(corpo), headers: { 'content-type': 'application/json', origin: base, ...(tk ? { 'x-koema-token': tk } : {}) } }); return { status: r.status, texto: await r.text() }; };
  const respostas = [];
  try {
    for (const rota of ['/adicionar', '/testar', '/modelos', '/ligar', '/remover', '/favorito']) assert.equal((await post(rota, api(), null)).status, 403, `${rota} sem token`);
    assert.deepEqual(JSON.parse((await (await fetch(base + P + '/lista', { headers: { 'x-koema-token': token } })).text())).fontes, [], 'a recusa não cadastrou nada');
    const previa = await post('/adicionar', api()); assert.equal(previa.status, 428);
    const a = await post('/adicionar', { ...api(), confirmacao: clica(JSON.parse(previa.texto)) }); respostas.push(a.texto); assert.equal(a.status, 200, a.texto);
    const id = JSON.parse(a.texto).fonte.id;
    for (const [rota, corpo] of [['/testar', { id }], ['/modelos', { id }], ['/ligar', { id, ligada: true }], ['/favorito', { fonte: id, modelo: 'modelo-a', favorito: true }], ['/remover', { id }], ['/adicionar', api({ chave: 'curta' })], ['/adicionar', api({ nome: 'Outra', chave: `${CHAVE} ` })]]) respostas.push((await post(rota, corpo)).texto);
    for (const rota of ['/lista', '/catalogo', '/catalogo?conversa=x']) respostas.push(await (await fetch(base + P + rota, { headers: { 'x-koema-token': token } })).text());
    assert.ok(respostas.length === 11 && !respostas.join('\n').includes(CHAVE), 'nenhuma resposta de rota traz a chave');
    assert.ok(!JSON.stringify(registro).includes(CHAVE) && !disco().includes(CHAVE), 'nem o registro de escritas nem o arquivo');
    assert.ok(registro.some((l) => l.rota === `${P}/adicionar` && l.status === 200 && /a chave foi para o cofre/.test(l.feito)));
  } finally { srv.closeAllConnections(); srv.close(); }
});

// ---- programas de conta pelo PATH -------------------------------------------------------------------------------------------
test('descoberta pelo PATH: acha o programa fora do lugar de sempre, ignora entrada relativa, pasta e arquivo sem permissão; estado sem expor nada', async () => {
  const A = fs.mkdtempSync(path.join(TMP, 'pathA-')), B = fs.mkdtempSync(path.join(TMP, 'pathB-')), padrao = fs.mkdtempSync(path.join(TMP, 'padrao-'));
  // POSIX: script #!node; Windows: .exe de verdade (lá o executável é o que tem extensão do PATHEXT; sem extensão é pulado como o "sem permissão")
  const fab = { true: await fabricaFalso(`const a=process.argv.slice(2).join(' ');if(a==='auth status')process.stdout.write(JSON.stringify({loggedIn:true,email:'dono@exemplo.test'}));else if(a==='login status')process.stdout.write('Logged in using X\\n');\n`),
    false: await fabricaFalso(`const a=process.argv.slice(2).join(' ');if(a==='auth status')process.stdout.write(JSON.stringify({loggedIn:false,email:'dono@exemplo.test'}));else if(a==='login status')process.stdout.write('Not logged in\\n');\n`) };
  const falso = (dir, nome, logado) => fab[logado](path.join(dir, nome));
  const bClaude = falso(B, 'claude', true), bCodex = falso(B, 'codex', false), bHermes = falso(B, 'hermes', true), pGemini = falso(padrao, 'gemini', true);
  fs.writeFileSync(path.join(A, 'claude'), 'sem permissão de execução', { mode: 0o644 }); fs.mkdirSync(path.join(A, 'codex'));
  const env = { PATH: ['relativa', '', A, B].join(path.delimiter) };
  assert.equal(noPath('claude', { env }), bClaude, 'pula o arquivo não executável da primeira pasta');
  assert.equal(noPath('codex', { env }), bCodex, 'pula a pasta de mesmo nome'); assert.equal(noPath('opencode', { env }), null);
  for (const ruim of ['../claude', 'Claude', 'a/b', '', null, 'x'.repeat(40)]) assert.equal(noPath(ruim, { env }), null);
  assert.equal(noPath('claude', { env: { PATH: 'relativa' } }), null, 'entrada relativa do PATH não vale (dependeria da pasta atual)');
  const lanc = [{ id: 'shell', nome: 'Shell', bin: '/bin/sh' }, ...['claude', 'codex', 'gemini', 'hermes', 'opencode'].map((id) => ({ id, nome: `Programa ${id}`, bin: path.join(padrao, id) }))];
  const achados = descobrir(lanc, { env });
  assert.deepEqual(achados.map((l) => [l.id, l.onde, l.bin]), [['shell', undefined, '/bin/sh'], ['claude', 'PATH', bClaude], ['codex', 'PATH', bCodex], ['gemini', 'padrão', pGemini],
    ['hermes', 'PATH', bHermes], ['opencode', null, path.join(padrao, 'opencode')]], 'o lugar de sempre continua valendo primeiro');
  const a = criarAssinaturas({ lancadores: achados, base: fs.mkdtempSync(path.join(TMP, 'base-')) }), contas = estadoDasContas(achados, await a.catalogo());
  assert.deepEqual(contas.map((c) => [c.id, c.instalado, c.onde, c.estado]), [['claude', true, 'PATH', 'logado'], ['codex', true, 'PATH', 'nao_logado'], ['gemini', true, 'padrão', 'desconhecido'], ['hermes', true, 'PATH', 'nao_suportado'], ['opencode', false, null, 'nao_instalado']]);
  assert.ok(!JSON.stringify(contas).includes('dono@exemplo.test'), 'o e-mail que o programa mostra no estado nunca é guardado');
  assert.match(contas[2].motivo, /não tem subcomando de estado/); assert.equal(contas[0].caminho, bClaude);
});

test('descoberta no Windows: Claude Code nativo em ~/.local/bin/claude.exe entra no catálogo (relato do time 24/11)', () => {
  const casa = 'C:\\Users\\pessoa', bin = path.win32.join(casa, '.local', 'bin', 'claude');
  const existe = new Set([`${bin}.exe`, 'C:\\Ferramentas\\codex.cmd']);
  const opc = { plataforma: 'win32', env: { PATH: 'C:\\Ferramentas;relativa', PATHEXT: '.COM;.EXE;.BAT;.CMD' }, instalado: (p) => existe.has(p) };
  const achados = descobrir([{ id: 'claude', nome: 'Claude Code', bin }, { id: 'codex', nome: 'Codex', bin: path.win32.join(casa, '.local', 'bin', 'codex') }, { id: 'kimi', nome: 'Kimi', bin: path.win32.join(casa, '.local', 'bin', 'kimi') }], opc);
  assert.deepEqual(achados.map((l) => [l.id, l.onde, l.bin]), [['claude', 'padrão', `${bin}.exe`], ['codex', 'PATH', 'C:\\Ferramentas\\codex.cmd'], ['kimi', null, path.win32.join(casa, '.local', 'bin', 'kimi')]]);
  assert.equal(noPath('claude', opc), null, 'PATH relativo continua ignorado');
});
