// Onda ação e extensões · item 4: gatilho por EVENTO em Automações ("quando X, faça Y"), com teto de disparos por hora e histórico.
// Relógio simulado, fonte de eventos de mentira, pasta temporária. Rodar: node --test teste/fluxos_evento_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMotor, frase } from '../servidor/fluxos/motor.mjs';
import { validar, EVENTOS } from '../servidor/fluxos/modelo.mjs';
const BASE = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'fluxos-evento-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const MIN = 60_000, T0 = new Date(2026, 10, 13, 10).getTime();
const def = (id, gat, passos) => ({ id, nome: id, gatilhos: [gat], passos: passos ?? [{ id: 'avisar', tipo: 'aviso_app', params: { titulo: 'evento', texto: 'chegou' } }] });
const erros = (d) => { const r = validar(d); return r.ok ? [] : r.erros; };
function mundo(fonte = {}) {
  const dir = fs.mkdtempSync(path.join(BASE, 'm-')), t = { v: T0 }, pedidos = [];
  const m = criarMotor({ dir, agora: () => t.v, leituras: { quadro: async () => ({ pendencias: [] }) }, eventos: (g) => { pedidos.push(g.evento); return typeof fonte[g.evento] === 'function' ? fonte[g.evento](g) : fonte[g.evento] ?? null; } });
  const ativa = (d) => { const s = m.acervo.salvarRascunho(d); m.acervo.ativar(s.id, s.versao, s.sha); return s; };
  const hist = (id) => m.historico(id, { limite: 50 }).map((e) => [e.resultado, e.gatilho?.tipo ?? null, e.motivo ?? null]);
  return { m, t, ativa, hist, pedidos, passa: async (min) => { t.v += min * MIN; return m.tique(); } };
}

test('validação: os quatro eventos; pasta só (e obrigatória) em arquivo_novo; fluxo só em automacao_terminou; teto por hora de 1 a 12', () => {
  assert.deepEqual(EVENTOS, ['decisao_nova', 'pendencia_nova', 'arquivo_novo', 'automacao_terminou', 'webhook']); // webhook: onda 18f (C7)
  for (const g of [{ evento: 'decisao_nova' }, { evento: 'pendencia_nova', max_por_hora: 12 }, { evento: 'arquivo_novo', pasta: '/tmp/area/entrada' }, { evento: 'automacao_terminou' }, { evento: 'automacao_terminou', fluxo: 'outra' }])
    assert.deepEqual(erros(def('ok', { id: 'g', tipo: 'evento', ...g })), [], JSON.stringify(g));
  for (const g of [{}, { evento: 'email_novo' }, { evento: 'arquivo_novo' }, { evento: 'arquivo_novo', pasta: 'relativa' }, { evento: 'arquivo_novo', pasta: '/tmp/../etc' }, { evento: 'decisao_nova', pasta: '/tmp' }, { evento: 'decisao_nova', fluxo: 'x' },
    { evento: 'decisao_nova', max_por_hora: 0 }, { evento: 'decisao_nova', max_por_hora: 13 }, { evento: 'decisao_nova', max_por_hora: 1.5 }, { evento: 'decisao_nova', comando: 'rm' }])
    assert.notDeepEqual(erros(def('ruim', { id: 'g', tipo: 'evento', ...g })), [], JSON.stringify(g));
  assert.notDeepEqual(erros(def('m', { id: 'g', tipo: 'evento', evento: 'decisao_nova', max_por_hora: 5 }, [{ id: 'p', tipo: 'pedir_koema', params: { pedido: 'resuma' } }])), [], 'com passo de modelo o teto é 4');
  assert.equal(frase(def('f', { id: 'g', tipo: 'evento', evento: 'arquivo_novo', pasta: '/tmp/area', max_por_hora: 2 })), 'quando aparecer arquivo novo em /tmp/area, até 2 por hora');
  assert.equal(frase(def('f', { id: 'g', tipo: 'evento', evento: 'decisao_nova' })), 'quando chegar decisão nova, até 4 por hora');
});
test('o que já existia NÃO dispara (linha de base); chave nova dispara uma vez; vários eventos no mesmo tique = um disparo; fica no histórico', async () => {
  const dec = ['D1', 'D2'], x = mundo({ decisao_nova: () => [...dec] });
  x.ativa(def('quando-decisao', { id: 'g', tipo: 'evento', evento: 'decisao_nova' }));
  assert.equal((await x.passa(1)).rodou, 0, 'primeira olhada: só a linha de base'); assert.deepEqual(x.hist('quando-decisao'), []);
  assert.equal((await x.passa(1)).rodou, 0, 'nada novo');
  dec.push('D3', 'D4');
  assert.equal((await x.passa(1)).rodou, 1, 'duas decisões novas no mesmo tique = um disparo');
  assert.deepEqual(x.hist('quando-decisao'), [['certo', 'evento', null]]);
  assert.equal((await x.passa(1)).rodou, 0, 'as mesmas chaves não disparam de novo');
  dec.splice(0, 2); assert.equal((await x.passa(1)).rodou, 0, 'decisão que saiu da lista não é evento');
  assert.equal(x.m.avisos({ limite: 10 }).avisos?.length ?? x.m.avisos({ limite: 10 }).length, 1, 'o passo de aviso rodou uma vez');
});
test('teto por hora: acima dele o evento não dispara e fica anotado como pulada, com o motivo; na hora seguinte volta a disparar', async () => {
  let n = 0; const x = mundo({ pendencia_nova: () => Array.from({ length: n }, (_, i) => `P${i}`) });
  x.ativa(def('quando-pendencia', { id: 'g', tipo: 'evento', evento: 'pendencia_nova', max_por_hora: 2 }));
  await x.passa(1);
  const rodou = []; for (let i = 0; i < 4; i++) { n++; rodou.push((await x.passa(5)).rodou); }
  assert.deepEqual(rodou, [1, 1, 0, 0], 'dois disparos na hora; o 3º e o 4º ficam de fora');
  const h = x.hist('quando-pendencia');
  assert.equal(h.filter(([r]) => r === 'certo').length, 2); assert.equal(h.filter(([r, , m]) => r === 'pulada' && /teto de 2 disparo\(s\) por hora/.test(m)).length, 2);
  n++; assert.equal((await x.passa(61)).rodou, 1, 'passada a hora, evento novo volta a disparar');
});
test('fonte indisponível não dispara nem inventa; "automação terminou" dispara a outra, não a si mesma, e respeita o filtro por fluxo', async () => {
  const x = mundo({ decisao_nova: null });
  x.ativa(def('sem-fonte', { id: 'g', tipo: 'evento', evento: 'decisao_nova' }));
  assert.equal((await x.passa(1)).rodou, 0); assert.equal((await x.passa(1)).rodou, 0);
  assert.equal(x.hist('sem-fonte').length, 1, 'dito uma vez só'); assert.match(x.hist('sem-fonte')[0][2], /não tem fonte disponível agora: não dispara/);
  x.ativa(def('origem', { id: 'g', tipo: 'manual' })); x.ativa(def('outra', { id: 'g', tipo: 'manual' }));
  x.ativa(def('depois-da-origem', { id: 'g', tipo: 'evento', evento: 'automacao_terminou', fluxo: 'origem' }));
  x.ativa(def('depois-de-qualquer', { id: 'g', tipo: 'evento', evento: 'automacao_terminou', max_por_hora: 3 }));
  await x.passa(1);
  await x.m.rodarAgora('outra'); assert.equal((await x.passa(1)).rodou, 1, 'só "depois-de-qualquer" (a filtrada espera a origem)');
  assert.deepEqual([x.hist('depois-da-origem').length, x.hist('depois-de-qualquer').filter(([r]) => r === 'certo').length], [0, 1]);
  await x.m.rodarAgora('origem'); await x.passa(1);
  assert.equal(x.hist('depois-da-origem').filter(([r]) => r === 'certo').length, 1);
  for (let i = 0; i < 6; i++) await x.passa(1); // "depois-de-qualquer" ouve também a "depois-da-origem" e a si mesma NÃO: sem laço infinito
  const q = x.hist('depois-de-qualquer');
  assert.ok(q.filter(([r]) => r === 'certo').length <= 3, `no máximo o teto por hora (${q.length})`);
  assert.equal(x.hist('depois-da-origem').filter(([r]) => r === 'certo').length, 1, 'a filtrada não entra em laço');
});
