// FIX-ELEGIVEL (bug do Fábio, 26/11, perfil real): Conversa com inkling-26b fixado respondeu "o modelo fixado inkling-26b não é elegível
// na política local" (escolher.mjs, R1, ramo sessao.fixado) a "Koema cria uma conexão direta com a alexa aqui de casa".
// Causa: routing-policy.json de 31/10 lista só 3 modelos; catálogo e motor têm 11+. Regra nova: elegível = do catálogo, vivo no motor, não
// descartado (a mesma fonte do seletor). Fixado não elegível/indisponível: segue no Automático com aviso de uma linha, nunca ok:false.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { escolher } from '../servidor/modelos/escolher.mjs';
import { criarModelos } from '../servidor/modelos/loja.mjs';

const medida = (valor) => ({ valor, fonte: 'teste', data: '2026-11-26' });
const ficha = (estado, ctx = 131072, ferr = true) => ({ nome: 'x', motor: 'local', estado, capacidades: { contexto: medida(ctx), ferramentas: medida(ferr), visao: medida(false) }, medidas: { tok_s: medida(10), notas: {} } });
// Espelha o maquina-a em 26/11: política antiga com 3 modelos; catálogo e motor com inkling-26b sob demanda.
const CATALOGO = () => ({ modelos: { 'heretic-27b': ficha('residente'), 'heretic-27b-low': ficha('sob_demanda'), 'jumbo-27b': ficha('sob_demanda'),
  'inkling-26b': ficha('sob_demanda'), 'velho-9b': ficha('descartado'), 'sem-ferramenta': ficha('sob_demanda', 131072, false) } });
const POLITICA = () => ({ version: 1, default_model: 'heretic-27b', models: { 'heretic-27b': {}, 'heretic-27b-low': {}, 'jumbo-27b': {} }, minimum_speedup: 1.15, max_evaluation_age_days: 30, evaluations: [] });
const vivo = (extra = {}) => ({ ok: true, carregado: 'heretic-27b', ocupado: false, estadoFixado: 'ready', modelos: { 'heretic-27b': {}, 'heretic-27b-low': {}, 'jumbo-27b': {}, 'inkling-26b': {}, 'velho-9b': {}, 'sem-ferramenta': {} }, ...extra });
const est = (v = {}) => ({ catalogo: CATALOGO(), politica: POLITICA(), avaliacoes: { lidas: [] }, vivo: vivo(v), filas: [], agora: Date.parse('2026-11-26T22:00:00Z') });
const ALEXA = { fala: 'Koema cria uma conexão direta com a alexa aqui de casa', tokens: 40 };
const fix = (modo) => ({ modo, fixado: modo });

test('print do Fábio: inkling-26b fixado (catálogo + motor, fora da política antiga) responde, sem recusa', () => {
  const d = escolher(ALEXA, fix('inkling-26b'), est());
  assert.equal(d.ok, true, d.motivo);
  assert.equal(d.modelo, 'inkling-26b'); assert.equal(d.regra, 'manual');
  assert.doesNotMatch(d.motivo, /não é elegível/);
});

test('fixado descartado, fora do motor, indisponível ou incapaz: segue no Automático com aviso de uma linha, nunca ok:false', () => {
  const casos = [
    ['velho-9b', est(), /velho-9b/],
    ['fantasma-1b', est(), /fantasma-1b/],
    ['inkling-26b', est({ estadoFixado: 'stopped' }), /inkling-26b.*não está disponível/],
    ['sem-ferramenta', est(), /sem-ferramenta.*não atende/],
  ];
  for (const [modo, e, aviso] of casos) {
    const d = escolher({ ...ALEXA, ferramentas: modo === 'sem-ferramenta' }, fix(modo), e);
    assert.equal(d.ok, true, `${modo}: ${d.motivo}`);
    assert.equal(d.modelo, 'heretic-27b', modo);
    assert.match(d.motivo, aviso, modo); assert.match(d.motivo, /segui no Automático/, modo);
    assert.ok(!d.motivo.includes('\n'), 'uma linha');
    assert.ok(d.avisos.some((a) => /segui no Automático/.test(a)), modo);
    assert.equal(d.fixado_ignorado, modo);
  }
  // sem fixado de turno (só modo manual): mesma regra
  const m = escolher(ALEXA, { modo: 'velho-9b' }, est());
  assert.equal(m.ok, true); assert.equal(m.modelo, 'heretic-27b');
});

test('motor fora do ar continua recusa explicada (não há modelo nenhum para seguir)', () => {
  const d = escolher(ALEXA, fix('inkling-26b'), { ...est(), vivo: { ok: false, modelos: {} } });
  assert.equal(d.ok, false); assert.equal(d.regra, 'R2');
});

test('seletor e escolha usam a mesma fonte: modo() lista elegíveis do catálogo sem descartados; fixar descartado ou fora do catálogo dá 400', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-elegivel-'));
  const arqPolitica = path.join(dir, 'routing-policy.json'), semente = path.join(dir, 'semente.json');
  fs.writeFileSync(arqPolitica, JSON.stringify(POLITICA())); fs.writeFileSync(semente, JSON.stringify(CATALOGO()));
  const antes = fs.readFileSync(arqPolitica, 'utf8');
  const m = criarModelos({ dir: path.join(dir, 'estado'), politica: arqPolitica, semente, llm: 'http://127.0.0.1:1', work: dir, buscar: async () => ({ ok: false, json: async () => null }), filas: () => [] });
  assert.deepEqual(m.modo().elegiveis.sort(), ['heretic-27b', 'heretic-27b-low', 'inkling-26b', 'jumbo-27b', 'sem-ferramenta']);
  assert.equal(m.definirModo({ modo: 'inkling-26b', conversa: 's_0123456789abcdef' }).modo, 'inkling-26b');
  for (const modo of ['velho-9b', 'fantasma-1b']) assert.throws(() => m.definirModo({ modo, conversa: 's_0123456789abcdef' }), (e) => e.status === 400, modo);
  assert.equal(fs.readFileSync(arqPolitica, 'utf8'), antes, 'a política não é reescrita');
});

test('tela: o seletor da conversa filtra a lista do motor pelos elegíveis do servidor', () => {
  const modelo = fs.readFileSync(new URL('../src/v2/Modelo.tsx', import.meta.url), 'utf8');
  const conversa = fs.readFileSync(new URL('../src/v2/Conversa.tsx', import.meta.url), 'utf8');
  assert.match(modelo, /elegiveis/); assert.match(modelo, /\.filter\(\(x\) => !modo\?\.elegiveis \|\| modo\.elegiveis\.includes\(x\.id\)\)/);
  assert.match(conversa, /elegiveis: modo\.elegiveis/);
});

test('ordem do Fábio: a conversa do dono (rota sessao/nova e ramificar) abre em "escreve com aprovação"; sessões internas e instância só leitura em leitura', async () => {
  const { criarHarness } = await import('../servidor/harness/harness.mjs');
  const { registrar } = await import('../servidor/harness/rotas.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-elegivel-h-')), raiz = path.join(home, 'area'); fs.mkdirSync(raiz);
  const motor = async function* () {};
  const h = criarHarness({ home, raiz, dir: path.join(home, 'estado'), motor, sincronizadas: { pastas: [], falhas: [] } });
  assert.equal(h.estado().modo_padrao, 'escrita_aprovada');
  const rotas = {}; registrar({ leitura: (p, f) => { rotas[p] = f; }, escrita: (p, f) => { rotas[p] = f; }, get: () => {}, post: () => {} }, h);
  const n = rotas['/api/k/h/sessao/nova']({});
  assert.equal(n.modo, 'escrita_aprovada');
  assert.equal(h.desde(n.sessao).projecoes.modo, 'escrita_aprovada');
  assert.equal(h.novaSessao().modo, 'leitura', 'sessão interna (automação, bot, agente) continua nascendo em leitura');
  const ro = criarHarness({ home, raiz, dir: path.join(home, 'estado-ro'), motor, soLeitura: true, sincronizadas: { pastas: [], falhas: [] } });
  assert.equal(ro.novaSessao({ modo: 'escrita_aprovada' }).modo, 'leitura');
  assert.equal(ro.estado().modo_padrao, 'leitura');
  const ramo = fs.readFileSync(new URL('../servidor/harness/rotas.mjs', import.meta.url), 'utf8');
  assert.match(ramo, /const nova = harness\.novaSessao\(\{ modo: 'escrita_aprovada' \}\)\.sessao/);
});

test('ponte: turno cujo fixado deixou de valer sai pelo caminho do Automático (sem esperar nem postar no fixado)', () => {
  const ui = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(ui, /if \(fixado && d\?\.fixado_ignorado\) \{ despacho\.fechar\(\); despacho = null; fixado = null; \}/);
  assert.ok(ui.indexOf('d?.fixado_ignorado') < ui.indexOf('if (fixado) await despacho.aguardar(d, MODELOS.lerRunning);'), 'antes da espera pelo fixado');
});
