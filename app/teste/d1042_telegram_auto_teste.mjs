// D1042 · resposta automática do Telegram: nasce desligada, liga só com cartão, não responde o que já estava na caixa,
// responde cada mensagem nova uma vez só (mesmo com dois tiques), com "Koema aqui:"; velha (>15 min) não ganha resposta.
// Rodar: node --test teste/d1042_telegram_auto_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarAutoTelegram } from '../servidor/canais/telegram_auto.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'd1042-'));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('liga pelo cartão, responde só o novo, uma vez', async () => {
  let agora = 1_000_000_000_000;
  const caixa = [{ id: 'velha', chat: '1', texto: 'antes de ligar', quando: agora - 60_000 }];
  const enviados = [], perguntas = [];
  const exige = (c, resumo) => { if (c.confirmacao !== 'ok') { const e = new Error('falta confirmar'); e.status = 428; e.resumo = resumo; throw e; } };
  const A = criarAutoTelegram({ arquivo: path.join(TMP, 'auto.json'), exigeConfirmacao: exige, agora: () => agora,
    leitor: { listar: async () => ({ ok: true, itens: caixa.slice() }) },
    responder: async ({ texto }) => { perguntas.push(texto); return { ok: true, texto: `Koema aqui: eco ${texto}`, por: 'modelo local' }; },
    enviar: async (m) => { enviados.push(m); return { enviado: true }; } });
  assert.equal(A.estado().ligado, false);
  await A.tique(); assert.equal(enviados.length, 0, 'desligada não responde');
  await assert.rejects(A.ligar({}), (e) => e.status === 428 && /sozinha/.test(e.resumo));
  await A.ligar({ confirmacao: 'ok' });
  await A.tique(); assert.equal(enviados.length, 0, 'o que já estava na caixa não ganha resposta');
  caixa.unshift({ id: 'n1', chat: '1', texto: 'oi koema', quando: agora });
  caixa.unshift({ id: 'n0', chat: '1', texto: 'mensagem antiga', quando: agora - 16 * 60_000 });
  await Promise.all([A.tique(), A.tique()]);
  await A.tique();
  assert.deepEqual(perguntas, ['oi koema']);
  assert.deepEqual(enviados, [{ chat: '1', texto: 'Koema aqui: eco oi koema' }], 'prefixo uma vez só');
  assert.equal(A.estado().ultima.ok, true);
  A.desligar({ confirmacao: 'ok' });
  caixa.unshift({ id: 'n2', chat: '1', texto: 'depois de desligar', quando: agora });
  await A.tique(); assert.equal(enviados.length, 1);
});

test('motor falhou: avisa no Telegram em vez de silêncio, e não repete', async () => {
  const enviados = [];
  const A = criarAutoTelegram({ arquivo: path.join(TMP, 'auto2.json'), exigeConfirmacao: () => {}, agora: () => 5e12,
    leitor: { listar: async () => ({ ok: true, itens: enviados.length ? [{ id: 'x', chat: '1', texto: 'oi', quando: 5e12 }] : [] }) },
    responder: async () => ({ ok: false, erro: 'sem modelo' }), enviar: async (m) => { enviados.push(m); return { enviado: true }; } });
  await A.ligar({}); enviados.push('marca');
  await A.tique(); await A.tique();
  assert.equal(enviados.length, 2);
  assert.match(enviados[1].texto, /^Koema aqui: não consegui responder agora \(sem modelo\)$/);
});
