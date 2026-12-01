// D887 · fatia 5 · esquema de saída validado pelo app para qualquer família (Criar/Deck/Artefatos), com assinaturas falsas (nenhum modelo real).
// Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/d887_5_esquema_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { validarEsquema, compativelComEstrito, extrairObjeto } from '../servidor/design/esquema_valida.mjs';
import { esquemaRoteiro, esquemaPeca } from '../servidor/design/esquema_saida.mjs';
import { criarGeradorNuvem } from '../servidor/design/gerador_nuvem.mjs';
import { criarGeradorArtefatos } from '../servidor/artefatos/gerador.mjs';

const ESQ = { type: 'object', additionalProperties: false, required: ['html'], properties: { html: { type: 'string', minLength: 1 } } };

test('validarEsquema: tipo, obrigatório, extra, enum, const, faixa, texto, lista, anyOf e caminho do erro', () => {
  const v = (x, e) => validarEsquema(x, e).map((r) => `${r.onde}: ${r.mensagem}`);
  assert.deepEqual(v({ html: 'a' }, ESQ), []);
  assert.match(v({}, ESQ)[0], /\$\.html: campo obrigatório/); assert.match(v({ html: 'a', x: 1 }, ESQ)[0], /\$\.x: campo não previsto/); assert.match(v({ html: 3 }, ESQ)[0], /deve ser string, veio number/); assert.match(v({ html: '' }, ESQ)[0], /curto demais/);
  assert.match(v('x', { enum: ['a', 'b'] })[0], /fora da lista/); assert.match(v(2, { const: 1 })[0], /exatamente 1/); assert.match(v(5, { type: 'integer', maximum: 3 })[0], /maior que o máximo/); assert.match(v(1.5, { type: 'integer' })[0], /deve ser integer/);
  assert.match(v('A', { type: 'string', pattern: '^[a-z]+$' })[0], /formato inválido/); assert.match(v([1], { type: 'array', minItems: 2 })[0], /poucos itens/); assert.match(v([1, 2, 3], { type: 'array', maxItems: 2 })[0], /itens demais/);
  assert.match(v([{ a: 1 }, { a: 'x' }], { type: 'array', items: { type: 'object', properties: { a: { type: 'number' } } } })[0], /^\$\[1\]\.a: deve ser number/);
  assert.deepEqual(v(3, { anyOf: [{ type: 'number' }, { type: 'string' }] }), []); assert.match(v(true, { anyOf: [{ type: 'number' }, { type: 'string' }] })[0], /nenhuma das formas/);
  assert.match(v(NaN, { type: 'number' })[0], /deve ser number/);
});

test('validarEsquema: o roteiro e a peça REAIS do app: válidos passam, inválidos dizem onde', () => {
  const ok = { slides: [{ titulo: 't', evidencia: 'e', composicao: 'c' }] };
  assert.deepEqual(validarEsquema(ok, esquemaRoteiro(1)), []);
  const r = validarEsquema({ slides: [{ titulo: 't', evidencia: 'e' }] }, esquemaRoteiro(1)); assert.equal(r[0].onde, '$.slides[0].composicao');
  assert.match(validarEsquema({ slides: [] }, esquemaRoteiro(2))[0].mensagem, /poucos itens/);
  const peca = { formato: 1, tipo: 'lamina', nome: 'n', quadro: { largura: 1920, altura: 1080 }, sistema: 's', paginas: [{ id: 'p1', elementos: [{ id: 'e1', tipo: 'titulo', caixa: [0, 0, 10, 10], texto: 'oi' }] }] };
  assert.deepEqual(validarEsquema(peca, esquemaPeca({ tipo: 'lamina', sistema: 's' })), []);
  assert.ok(validarEsquema({ ...peca, quadro: { largura: 100, altura: 1080 } }, esquemaPeca({ tipo: 'lamina', sistema: 's' })).length);
});

test('compativelComEstrito: o roteiro serve ao modo estrito; a peça (campos opcionais) NÃO; {html} serve', () => {
  assert.equal(compativelComEstrito(ESQ), true); assert.equal(compativelComEstrito(esquemaRoteiro(3)), true); assert.equal(compativelComEstrito(esquemaPeca({ tipo: 'lamina' })), false);
  assert.equal(compativelComEstrito({ type: 'object', required: ['a'], properties: { a: { type: 'string' }, b: { type: 'string' } }, additionalProperties: false }), false, 'campo b opcional');
  assert.equal(compativelComEstrito({ type: 'object', required: ['a'], properties: { a: { type: 'string' } } }), false, 'sem additionalProperties:false');
  assert.equal(compativelComEstrito(null), false);
});

test('extrairObjeto: JSON puro, em cerca, com prosa em volta; array, texto sem objeto e vazio dão null', () => {
  assert.deepEqual(extrairObjeto('{"a":1}'), { a: 1 }); assert.deepEqual(extrairObjeto('Claro!\n```json\n{"a":2}\n```\nPronto'), { a: 2 }); assert.deepEqual(extrairObjeto('aqui: {"a":3} fim'), { a: 3 }); assert.deepEqual(extrairObjeto('nota {x}\n```json\n{"a":4}\n```\nfim {y}'), { a: 4 }, 'cerca com chaves soltas em volta');
  assert.equal(extrairObjeto('[1,2]'), null); assert.equal(extrairObjeto('sem json'), null); assert.equal(extrairObjeto(''), null); assert.equal(extrairObjeto(null), null);
});

// ── R1 do Codex, cada um reproduzido antes de corrigir ───────────────────────────────────────────────────────────
test('R1·alto1: lista longa é conferida INTEIRA (item inválido depois do 500º é pego); erros limitados', () => {
  const lista = [...Array(600).fill(1), 'x']; const r = validarEsquema(lista, { type: 'array', items: { type: 'integer' } });
  assert.ok(r.some((e) => e.onde === '$[600]'), 'o item 601 inválido passou'); const mil = validarEsquema(Array(5000).fill('x'), { type: 'array', items: { type: 'integer' } }); assert.ok(mil.length <= 51, 'erros sem teto');
  assert.ok(validarEsquema(Object.fromEntries([...Array(3000).keys()].map((i) => [`k${i}`, 1])), { type: 'object', properties: {}, additionalProperties: false }).length <= 51);
});
test('R1·alto2: anyOf NÃO dispensa as restrições irmãs (required junto de anyOf)', () => {
  const e = { required: ['html'], anyOf: [{ type: 'object' }] }; assert.ok(validarEsquema({}, e).some((x) => /obrigatório/.test(x.mensagem))); assert.deepEqual(validarEsquema({ html: 'a' }, e), []);
});
test('R1·médio3: array no envelope NÃO vira sucesso pelo recorte do objeto interno', () => {
  assert.equal(extrairObjeto('[{"html":"ok"}]'), null); assert.equal(extrairObjeto('Segue [{"html":"ok"}]'), null); assert.equal(extrairObjeto('```json\n[{"html":"ok"}]\n```'), null); assert.deepEqual(extrairObjeto('Segue {"html":"ok"}'), { html: 'ok' });
});
test('R1·médio4: pattern não roda em texto acima do limite (sem travar com regex catastrófica)', () => {
  const t0 = Date.now(); const r = validarEsquema('a'.repeat(60) + '!', { type: 'string', pattern: '^(a+)+$', maxLength: 10 }); assert.ok(Date.now() - t0 < 1500, 'travou na regex'); assert.ok(r.some((e) => /longo demais/.test(e.mensagem)));
  const r2 = validarEsquema('a'.repeat(60000), { type: 'string', pattern: '^a+$' }); assert.ok(r2.some((e) => /longo demais para conferir/.test(e.mensagem)));
});
test('R1·médio5: estrito recusa required fora de properties e confere o próprio objeto mesmo com anyOf', () => {
  assert.equal(compativelComEstrito({ type: 'object', additionalProperties: false, required: ['a', 'fantasma'], properties: { a: { type: 'string' } } }), false);
  assert.equal(compativelComEstrito({ type: 'object', required: ['a'], properties: { a: { type: 'string' }, b: { type: 'string' } }, additionalProperties: false, anyOf: [{ type: 'object', properties: {}, required: [], additionalProperties: false }] }), false);
});
test('R1·baixo6: minimum e maxLength são conferidos', () => {
  assert.match(validarEsquema(1, { type: 'number', minimum: 5 })[0].mensagem, /menor que o mínimo/); assert.match(validarEsquema('abcd', { type: 'string', maxLength: 3 })[0].mensagem, /longo demais/);
});

// ── R2 do Codex (1 alto, 3 médios, 1 baixo), cada um reproduzido antes de corrigir ────────────────────────────────
test('R2·alto1: pattern com quantificador aninhado NÃO roda (nem sem maxLength): erro dito, sem travar', () => {
  const t0 = Date.now(); const r = validarEsquema('a'.repeat(60) + '!', { type: 'string', pattern: '^(a+)+$' }); assert.ok(Date.now() - t0 < 1500, 'travou na regex'); assert.ok(r.some((e) => /padrão não suportado/.test(e.mensagem)));
  assert.deepEqual(validarEsquema('abc', { type: 'string', pattern: '^[a-z]+$' }), []); assert.deepEqual(validarEsquema('ab-1', { type: 'string', pattern: '^[a-z][a-z0-9_-]*$' }), []);
});
test('R2·médio2: objeto dentro de array NÃO é objeto, e prosa com chaves soltas não esconde o objeto válido', () => {
  assert.equal(extrairObjeto('Segue [0, {"html":"ok"}]'), null); assert.deepEqual(extrairObjeto('Metadado {x}. Resultado {"html":"ok"}'), { html: 'ok' });
  assert.deepEqual(extrairObjeto('ver [1] depois {"html":"a [ b } c"}'), { html: 'a [ b } c' }, 'colchete/chave dentro de string'); assert.equal(extrairObjeto('só {x} e {y}'), null);
});
test('R2·médio3: tamanho de texto conta pontos de código (como o JSON Schema), não unidades UTF-16', () => {
  assert.deepEqual(validarEsquema('😀', { type: 'string', maxLength: 1 }), []); assert.match(validarEsquema('😀', { type: 'string', minLength: 2 })[0].mensagem, /curto demais/);
});
test('R2·médio4: inteiro grande demais para representar sem perda é erro (não vira outro valor em silêncio)', async () => {
  const r = await roda('gemini', '{"n":9007199254740993}', { type: 'object', additionalProperties: false, required: ['n'], properties: { n: { type: 'integer' } } });
  assert.match(r.e?.message ?? '', /inteiro grande demais/); const ok = await roda('gemini', '{"n":42}', { type: 'object', additionalProperties: false, required: ['n'], properties: { n: { type: 'integer' } } }); assert.equal(ok.r.texto, '{"n":42}');
});
test('R2·baixo5: o esquema que o Deck manda ao Codex é o do ROTEIRO (conteúdo e quantidade de slides)', async () => {
  const a = fake('codex', '{}'); const g = criarGeradorNuvem({ assinaturas: a }); await g({ pedido: 'p', brief: { tipo: 'deck' }, contrato: {}, sistema: { id: 's' }, fase: 'roteiro', quantidade: 3 });
  const e = a.pedidos[0].esquema; assert.equal(e.properties.slides.minItems, 3); assert.equal(e.properties.slides.maxItems, 3); assert.deepEqual(e.properties.slides.items.required, ['titulo', 'evidencia', 'composicao']);
});

// ── gerador por assinatura: quem recebe o esquema nativo, e a conferência do app para todos ─────────────────────
function fake(id, texto) {
  const pedidos = [];
  return { pedidos, catalogo: async () => ({ assinaturas: [{ id, nome: id, estado: 'conectado', nuvem: true, bloqueada: false }] }), trava: () => ({ confidencial: false }),
    conversar: async (c) => { pedidos.push(c); return { pedido: 'p' }; }, saida: () => ({ acabou: true, texto }) };
}
const roda = async (id, texto, esquema = ESQ) => { const a = fake(id, texto); const g = criarGeradorNuvem({ assinaturas: a }); try { return { r: await g.gerarTexto({ prompt: 'faça', esquema }), a }; } catch (e) { return { e, a }; } };

test('Claude e Codex recebem o esquema NATIVO (Codex só se estrito); Gemini/outras não; Codex com esquema não estrito não recebe', async () => {
  assert.ok((await roda('claude', '{"html":"<p>"}')).a.pedidos[0].esquema);
  assert.ok((await roda('codex', '{"html":"<p>"}')).a.pedidos[0].esquema, 'codex com {html} (estrito) deve receber');
  assert.equal((await roda('gemini', '{"html":"<p>"}')).a.pedidos[0].esquema, undefined);
  const opcional = { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { type: 'string' }, b: { type: 'string' } } };
  assert.equal((await roda('codex', '{"a":"x"}', opcional)).a.pedidos[0].esquema, undefined, 'codex receberia esquema que o modo estrito recusa');
});

test('qualquer família: JSON com prosa/cerca é aceito e NORMALIZADO; fora do esquema vira erro dito (sem html adiante)', async () => {
  for (const id of ['claude', 'codex', 'gemini']) {
    const { r } = await roda(id, 'Aqui está:\n```json\n{"html":"<p>oi</p>"}\n```'); assert.equal(r.texto, '{"html":"<p>oi</p>"}', id);
    const x = await roda(id, '{"html":""}'); assert.match(x.e.message, /saída fora do esquema: \$\.html texto curto demais/, id);
    const y = await roda(id, 'não sei responder'); assert.match(y.e.message, /não é um objeto JSON/, id);
    const z = await roda(id, '{"html":"a","extra":1}'); assert.match(z.e.message, /\$\.extra campo não previsto/, id);
  }
});

test('API (fonte): a resposta também é conferida contra o esquema', async () => {
  const fontes = { listar: async () => ({ fontes: [{ id: 'f1', nome: 'F', ligada: true, modelos: ['m1'] }] }), paraUso: () => ({ id: 'f1', tipo: 'local', protocolo: 'openai', base: 'http://x', modelos: ['m1'] }) };
  const corpo = (t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`;
  const com = (t) => criarGeradorNuvem({ assinaturas: fake('claude', ''), fontes, buscar: async () => new Response(corpo(t), { status: 200, headers: { 'content-type': 'text/event-stream' } }) });
  const d = { tipo: 'fonte', fonte: 'f1', modelo: 'm1' };
  assert.equal((await com('{"html":"<b>"}').gerarTexto({ prompt: 'p', destino: d, esquema: ESQ })).texto, '{"html":"<b>"}');
  await assert.rejects(() => com('{"html":7}').gerarTexto({ prompt: 'p', destino: d, esquema: ESQ }), /saída fora do esquema: \$\.html deve ser string/);
  assert.equal((await com('texto livre').gerarTexto({ prompt: 'p', destino: d })).texto, 'texto livre', 'sem esquema nada muda');
});

test('Artefatos pelo gerador: com resposta de família sem saída estruturada (prosa + cerca) entrega o html; resposta fora do esquema falha com a causa', async () => {
  const mk = (t) => criarGeradorArtefatos(criarGeradorNuvem({ assinaturas: fake('gemini', t) }));
  assert.equal((await mk('Segue:\n```json\n{"html":"<h1>ok</h1>"}\n```')({ prompt: 'x' })).html, '<h1>ok</h1>');
  await assert.rejects(() => mk('{"html":""}')({ prompt: 'x' }), /saída fora do esquema/);
});

test('Deck: o roteiro vai ao Codex como esquema nativo (estrito) e a peça não; no Gemini nenhum dos dois', async () => {
  const chama = async (id, fase) => { const a = fake(id, '{}'); const g = criarGeradorNuvem({ assinaturas: a }); await g({ pedido: 'p', brief: { tipo: 'deck' }, contrato: {}, sistema: { id: 's' }, fase, quantidade: 3, roteiro: { slides: [{}, {}, {}] } }); return a.pedidos[0]; };
  assert.ok((await chama('codex', 'roteiro')).esquema); assert.equal((await chama('codex', 'peca')).esquema, undefined); assert.ok((await chama('claude', 'peca')).esquema); assert.equal((await chama('gemini', 'roteiro')).esquema, undefined);
});
