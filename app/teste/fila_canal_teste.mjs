// Teste da fila durável de canal (onda 18): append-only, índice, idempotência por chave, reentrega após queda,
// estado visível. Não toca em rede nem em canal real; tudo em pasta temporária isolada.
// Rodar: node teste/fila_canal_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as F from '../servidor/fila_canal.mjs';

const AGORA = Date.parse('2026-11-16T12:00:00Z');
const dirBase = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fila-canal-teste-'));

test('enfileirar: valida campos obrigatórios e cria item pendente com payload em disco', () => {
  const dir = dirBase();
  const r = F.enfileirar(dir, { direcao: 'saida', canal: 'whatsapp', chave: 'wa-ana-1', payload: { texto: 'oi' }, resumo: 'Responder Ana' }, AGORA);
  assert.equal(r.ok, true);
  assert.equal(r.status, 201);
  assert.equal(r.situacao, 'pendente');
  assert.match(r.id, /^[0-9a-f]{16}$/);
  // payload gravado
  const p = F.lerPayload(dir, r.id);
  assert.deepEqual(p, { texto: 'oi' });
  // evento no log append-only
  const log = fs.readFileSync(path.join(dir, 'fila.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(log.length, 1);
  assert.equal(log[0].tipo, 'criado');
  assert.equal(log[0].chave, 'wa-ana-1');
});

test('idempotência: mesma chave pendente devolve o existente sem duplicar; chave diferente cria novo', () => {
  const dir = dirBase();
  const a = F.enfileirar(dir, { direcao: 'saida', canal: 'whatsapp', chave: 'wa-ana-1', payload: { texto: 'v1' }, resumo: 'A' }, AGORA);
  const b = F.enfileirar(dir, { direcao: 'saida', canal: 'whatsapp', chave: 'wa-ana-1', payload: { texto: 'v2' }, resumo: 'B' }, AGORA + 1000);
  assert.equal(b.duplicado, true);
  assert.equal(b.id, a.id);
  assert.equal(F.lerPayload(dir, b.id).texto, 'v1'); // payload original preservado
  const c = F.enfileirar(dir, { direcao: 'saida', canal: 'whatsapp', chave: 'wa-ana-2', payload: { texto: 'x' }, resumo: 'C' }, AGORA + 2000);
  assert.notEqual(c.id, a.id);
  assert.equal(c.duplicado, undefined);
});

test('próximo: marca como enviando ANTES de devolver; queda no meio deixa item recuperável', () => {
  const dir = dirBase();
  F.enfileirar(dir, { direcao: 'saida', canal: 'telegram', chave: 'tg-1', payload: { t: 1 }, resumo: 'T1' }, AGORA);
  // simula queda: chama proximo mas não confirma
  const p1 = F.proximo(dir, { agora: AGORA });
  assert.equal(p1.itens.length, 1);
  assert.equal(p1.itens[0].situacao, 'enviando');
  // "queda": nova instância lê o índice e vê o item como enviando
  const indice = F.carregarIndice(dir);
  assert.equal(indice['tg-1'].situacao, 'enviando');
  // D1030: SAÍDA em envio nunca é reentregue sozinha (sairia duas vezes); passado o prazo vira "incerto", à vista.
  assert.equal(F.proximo(dir, { agora: AGORA + 1000 }).itens.length, 0);
  assert.equal(F.proximo(dir, { agora: AGORA + F.PRAZO_ENVIANDO_MS }).itens.length, 0);
  assert.equal(F.carregarIndice(dir)['tg-1'].situacao, 'incerto');
  assert.equal(F.estado(dir).contagem.incerto, 1);
  // só o dono reenvia (uma vez); a falha confirmada depois aplica backoff
  assert.equal(F.reenviar(dir, { chave: 'tg-1' }, AGORA + F.PRAZO_ENVIANDO_MS).situacao, 'pendente');
  const p2 = F.proximo(dir, { agora: AGORA + F.PRAZO_ENVIANDO_MS });
  assert.equal(p2.itens[0].chave, 'tg-1');
  // Após confirmação de falha, backoff entra: antes do backoff, nada; depois, devolve.
  const T = AGORA + F.PRAZO_ENVIANDO_MS;
  F.confirmar(dir, { id: p2.itens[0].id, chave: 'tg-1', ok: false, erro: 'timeout' }, T + 2000);
  const vazio = F.proximo(dir, { agora: T + 3000 });
  assert.equal(vazio.itens.length, 0);
  const p3 = F.proximo(dir, { agora: T + 10_000 });
  assert.equal(p3.itens.length, 1);
  assert.equal(p3.itens[0].chave, 'tg-1');
});

test('confirmar: sucesso marca enviado; falha aplica backoff e vira falha após teto de tentativas', () => {
  const dir = dirBase();
  F.enfileirar(dir, { direcao: 'entrada', canal: 'slack', chave: 'sl-1', payload: {}, resumo: 'S' }, AGORA);
  const p = F.proximo(dir, { agora: AGORA });
  const ok = F.confirmar(dir, { id: p.itens[0].id, chave: 'sl-1', ok: true }, AGORA + 100);
  assert.equal(ok.situacao, 'enviado');
  // falha até o teto
  F.enfileirar(dir, { direcao: 'saida', canal: 'slack', chave: 'sl-2', payload: {}, resumo: 'F' }, AGORA);
  let t = AGORA;
  for (let i = 0; i < 5; i++) {
    const px = F.proximo(dir, { agora: t + 1_000_000 }); // força tempo > backoff
    const item = px.itens.find((x) => x.chave === 'sl-2');
    assert.ok(item, `tentativa ${i}`);
    t = item.proximo_em || t + 1_000_000;
    const f = F.confirmar(dir, { id: item.id, chave: 'sl-2', ok: false, erro: 'timeout' }, t);
    if (i < 4) assert.equal(f.situacao, 'pendente');
    else assert.equal(f.situacao, 'falha');
  }
});

test('reenviar: só funciona em falha; reset leva para pendente imediato', () => {
  const dir = dirBase();
  F.enfileirar(dir, { direcao: 'saida', canal: 'wa', chave: 'r-1', payload: {}, resumo: 'R' }, AGORA);
  // força falha
  let t = AGORA;
  for (let i = 0; i < 5; i++) {
    const px = F.proximo(dir, { agora: t + 2_000_000 });
    const item = px.itens.find((x) => x.chave === 'r-1');
    t = item?.proximo_em || t + 2_000_000;
    F.confirmar(dir, { id: item.id, chave: 'r-1', ok: false, erro: 'x' }, t);
  }
  const r1 = F.reenviar(dir, { chave: 'r-1' }, t + 1);
  assert.equal(r1.ok, true);
  assert.equal(r1.situacao, 'pendente');
  // pendente volta no próximo
  const px = F.proximo(dir, { agora: t + 2 });
  assert.equal(px.itens.some((x) => x.chave === 'r-1'), true);
  // reenviar em não-falha recusa
  const r2 = F.reenviar(dir, { chave: 'r-1' }, t + 3);
  assert.equal(r2.status, 409);
});

test('estado: contagens e listas de pendentes e falhas visíveis para a tela', () => {
  const dir = dirBase();
  // Cria e-3 PRIMEIRO e força falha antes de criar e-1/e-2, assim proximo nunca os marca como enviando.
  F.enfileirar(dir, { direcao: 'saida', canal: 'wa', chave: 'e-3', payload: {}, resumo: 'F1' }, AGORA);
  let t = AGORA;
  for (let i = 0; i < 5; i++) {
    const px = F.proximo(dir, { agora: t + 2_000_000 });
    const item = px.itens.find((x) => x.chave === 'e-3');
    assert.ok(item, `tentativa ${i} de e-3`);
    t = item.proximo_em || t + 2_000_000;
    F.confirmar(dir, { id: item.id, chave: 'e-3', ok: false, erro: 'e' }, t);
  }
  // Agora cria os pendentes: eles nunca foram tocados pelo laço acima.
  F.enfileirar(dir, { direcao: 'saida', canal: 'wa', chave: 'e-1', payload: {}, resumo: 'P1' }, t + 1);
  F.enfileirar(dir, { direcao: 'entrada', canal: 'wa', chave: 'e-2', payload: {}, resumo: 'P2' }, t + 2);
  const s = F.estado(dir, { agora: t + 3 });
  assert.equal(s.contagem.pendente, 2, `pendente=${s.contagem.pendente}`);
  assert.equal(s.contagem.falha, 1);
  assert.equal(s.pendentes.length, 2);
  assert.equal(s.falhas.length, 1);
  assert.equal(s.falhas[0].ultimo_erro, 'e');
});

test('validação: recusa direcao inválida, canal/chave/resumo vazios e payload nulo', () => {
  const dir = dirBase();
  const base = { direcao: 'saida', canal: 'wa', chave: 'v-1', payload: {}, resumo: 'ok' };
  assert.equal(F.enfileirar(dir, { ...base, direcao: 'lado' }).status, 422);
  assert.equal(F.enfileirar(dir, { ...base, canal: '' }).status, 422);
  assert.equal(F.enfileirar(dir, { ...base, chave: ' ' }).status, 422);
  assert.equal(F.enfileirar(dir, { ...base, payload: null }).status, 422);
  assert.equal(F.enfileirar(dir, { ...base, resumo: '' }).status, 422);
});

test('limpar: remove enviados e falhas antigos; preserva pendentes e recentes', () => {
  const dir = dirBase();
  const velho = AGORA - 40 * 86_400_000;
  F.enfileirar(dir, { direcao: 'saida', canal: 'wa', chave: 'l-velho', payload: {}, resumo: 'V' }, velho);
  // força envio
  const px = F.proximo(dir, { agora: velho });
  F.confirmar(dir, { id: px.itens[0].id, chave: 'l-velho', ok: true }, velho + 1);
  F.enfileirar(dir, { direcao: 'saida', canal: 'wa', chave: 'l-novo', payload: {}, resumo: 'N' }, AGORA);
  const r = F.limpar(dir, { dias: 30, agora: AGORA });
  assert.equal(r.removidos, 1);
  const s = F.estado(dir, { agora: AGORA });
  assert.equal(s.contagem.total, 1);
  assert.equal(s.pendentes[0].chave, 'l-novo');
});

test('montagem criarFilaCanal: funções usam o mesmo diretório e sobrevivem entre chamadas', () => {
  const dir = dirBase();
  const f = F.criarFilaCanal({ dir });
  f.enfileirar({ direcao: 'saida', canal: 'wa', chave: 'm-1', payload: { x: 1 }, resumo: 'M' }, AGORA);
  const s = f.estado({}, AGORA);
  assert.equal(s.contagem.pendente, 1);
  // outra instância com o mesmo dir vê o item
  const g = F.criarFilaCanal({ dir });
  assert.equal(g.estado({}, AGORA).contagem.pendente, 1);
});
test('D1030: entrada parada no meio volta após o prazo; chave repetida nunca vira item novo; confirmação repetida é recusada', () => {
  const dir = dirBase();
  F.enfileirar(dir, { direcao: 'entrada', canal: 'whatsapp', chave: 'in-1', payload: {}, resumo: 'E' }, AGORA);
  const a = F.proximo(dir, { agora: AGORA });
  assert.equal(F.proximo(dir, { agora: AGORA + 1000 }).itens.length, 0); // ainda no prazo: ninguém mais pega
  const b = F.proximo(dir, { agora: AGORA + F.PRAZO_ENVIANDO_MS });
  assert.equal(b.itens[0].chave, 'in-1'); // entrada: pelo menos uma vez
  assert.equal(F.confirmar(dir, { id: a.itens[0].id, chave: 'in-1', ok: true }, AGORA + F.PRAZO_ENVIANDO_MS + 1).situacao, 'enviado');
  assert.equal(F.confirmar(dir, { id: a.itens[0].id, chave: 'in-1', ok: true }, AGORA + F.PRAZO_ENVIANDO_MS + 2).status, 409);
  const de_novo = F.enfileirar(dir, { direcao: 'entrada', canal: 'whatsapp', chave: 'in-1', payload: {}, resumo: 'E' }, AGORA + 5);
  assert.equal(de_novo.duplicado, true);
  assert.equal(F.estado(dir).contagem.total, 1);
});
