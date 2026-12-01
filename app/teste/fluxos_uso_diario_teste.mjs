// Onda uso diário · item 10: gatilho por DIA DO MÊS e cancelar execução em curso (servidor/fluxos). Relógio simulado, leituras de mentira,
// pasta temporária. Rodar: node --test teste/fluxos_uso_diario_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMotor, ocorrencias, proxima, frase } from '../servidor/fluxos/motor.mjs';
import { validar } from '../servidor/fluxos/modelo.mjs';
import { Recusa } from '../servidor/onda2/comum.mjs';
const BASE = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'fluxos-diario-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const em = (mes, dia, h, m = 0) => new Date(2026, mes, dia, h, m).getTime();
const def = (gat, passos) => ({ id: 'mensal', nome: 'Mensal', gatilhos: [gat], passos: passos ?? [{ id: 'ler', tipo: 'ler_fonte', params: { fonte: 'quadro' } }] });
const erros = (d) => { const r = validar(d); return r.ok ? [] : r.erros.map((x) => (typeof x === 'string' ? x : `${x.campo}: ${x.msg}`)).join(' | '); };

test('dia do mês: valida, conta as ocorrências certas (31 não roda em mês curto), próxima e frase', () => {
  const g = { id: 'g', tipo: 'horario', hora: '09:00', dias_mes: [1, 15, 31] };
  assert.deepEqual(erros(def(g)), []);
  const d = def(g), ocs = [];
  for (let t = em(10, 1, 0); t < em(11, 31, 23); t += 86_400_000) { const o = ocorrencias(d, t, t + 86_400_000, 0); if (o.n) { const x = new Date(o.ultima); ocs.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`); }; }
  // novembro tem 30 dias: só 1 e 15; dezembro: 1, 15 e 31
  assert.deepEqual(ocs, ['2026-11-01', '2026-11-15', '2026-12-01', '2026-12-15', '2026-12-31'], 'novembro sem 31; dezembro com 31');
  assert.equal(new Date(proxima(d, em(10, 16, 10), 0)).getDate(), 1, 'depois de 15/11 a próxima é 1/12 (30/11 não existe na lista e 31/11 não existe)');
  assert.equal(frase(d), 'dia 1, 15, 31 de cada mês às 09:00');
});
test('dia do mês: recusas da validação', () => {
  for (const g of [{ dias_mes: [] }, { dias_mes: [0] }, { dias_mes: [32] }, { dias_mes: [2, 2] }, { dias_mes: [1.5] }, { dias_mes: [1], dias: [1] }, { dias_mes: [1], dia_util: true }, { dias_mes: '1' }])
    assert.notDeepEqual(erros(def({ id: 'g', tipo: 'horario', hora: '09:00', ...g })), [], JSON.stringify(g));
});
test('cancelar: interrompe o passo em curso, fecha como "cancelada" (não falha), e só vale para fluxo rodando', async () => {
  let solta; const lento = () => new Promise((r) => { solta = r; }); // a leitura nunca termina sozinha
  const dir = fs.mkdtempSync(path.join(BASE, 'm-')), t = { v: em(10, 13, 10) };
  const m = criarMotor({ dir, agora: () => t.v, leituras: { quadro: lento } });
  const s = m.acervo.salvarRascunho(def({ id: 'g', tipo: 'manual' }, [{ id: 'ler', tipo: 'ler_fonte', params: { fonte: 'quadro' } }, { id: 'avisar', tipo: 'aviso_app', params: { titulo: 'x', texto: 'y' } }]));
  m.acervo.ativar(s.id, s.versao, s.sha);
  assert.throws(() => m.cancelar('mensal'), (e) => e instanceof Recusa && e.status === 409, 'parado: nada a cancelar');
  const rodando = m.rodarAgora('mensal');
  for (let i = 0; i < 50 && !solta; i++) await new Promise((r) => setImmediate(r));
  assert.ok(solta, 'a leitura começou');
  assert.equal(m.cancelar('mensal').cancelando, true);
  const r = await rodando;
  assert.equal(r.resultado, 'cancelada'); assert.equal(r.erro, 'cancelada por você');
  assert.deepEqual(r.passos.map((p) => [p.id, p.estado]), [['ler', 'cancelado']], 'o passo seguinte não rodou');
  assert.equal(m.avisos().filter((a) => /Falhou/.test(a.titulo)).length, 0, 'cancelar não vira aviso de falha');
  assert.throws(() => m.cancelar('mensal'), (e) => e.status === 409, 'depois de cancelada não está mais rodando');
  solta({});
});
// Conselho 3 (8): cancelar não pode servir para escapar do teto diário somado de pedidos ao modelo.
test('conselho 3 (8): passo "pedir à Koema" cancelado continua contado no teto diário do modelo', async () => {
  let comecou = false, solta; const pedir = () => { comecou = true; return new Promise((r) => { solta = r; }); };
  const dir = fs.mkdtempSync(path.join(BASE, 'm-')), t = { v: em(10, 13, 10) };
  const m = criarMotor({ dir, agora: () => t.v, pedir, modeloPronto: async () => true });
  const s = m.acervo.salvarRascunho(def({ id: 'g', tipo: 'manual' }, [{ id: 'p', tipo: 'pedir_koema', params: { pedido: 'resuma o dia' } }]));
  m.acervo.ativar(s.id, s.versao, s.sha);
  assert.equal(m.estado().modelo_hoje.pedidos, 0);
  const rodando = m.rodarAgora('mensal');
  for (let i = 0; i < 200 && !comecou; i++) await new Promise((r) => setImmediate(r));
  assert.ok(comecou, 'o pedido ao modelo começou');
  assert.equal(m.estado().modelo_hoje.pedidos, 1, 'reservado ao iniciar');
  m.cancelar('mensal');
  assert.equal((await rodando).resultado, 'cancelada');
  assert.equal(m.estado().modelo_hoje.pedidos, 1, 'cancelado: o pedido continua contado');
  solta({ ok: false }); // solta o pedido preso para o relógio do prazo do passo não segurar o processo do teste
});
// Conselho 4 (R5): o consumo PARCIAL do passo cancelado entra no teto diário de tokens quando o turno de fato para.
test('conselho 4 (R5): tokens consumidos até o cancelamento são somados ao teto diário', async () => {
  let comecou = false, solta; const pedir = () => { comecou = true; return new Promise((r) => { solta = r; }); };
  const dir = fs.mkdtempSync(path.join(BASE, 'm-')), t = { v: em(10, 13, 10) };
  const m = criarMotor({ dir, agora: () => t.v, pedir, modeloPronto: async () => true });
  const s = m.acervo.salvarRascunho(def({ id: 'g', tipo: 'manual' }, [{ id: 'p', tipo: 'pedir_koema', params: { pedido: 'resuma o dia' } }]));
  m.acervo.ativar(s.id, s.versao, s.sha);
  const rodando = m.rodarAgora('mensal');
  for (let i = 0; i < 200 && !comecou; i++) await new Promise((r) => setImmediate(r));
  m.cancelar('mensal');
  assert.equal((await rodando).resultado, 'cancelada');
  assert.equal(m.estado().modelo_hoje.tokens, 0, 'o turno ainda não parou: nada medido');
  solta({ ok: false, tokens: 321, erro: 'parado' }); // o turno do harness para e diz quanto gastou até ali
  for (let i = 0; i < 50 && m.estado().modelo_hoje.tokens === 0; i++) await new Promise((r) => setImmediate(r));
  assert.equal(m.estado().modelo_hoje.tokens, 321, 'consumo parcial contado');
  assert.equal(m.estado().modelo_hoje.pedidos, 1);
});
