// D773 (aprovada 26/11) · Sala "Enviar a todos" também nos terminais do koema-aba, com cartão a cada envio.
// Mundo sintético (tmux de mentira), mesmo padrão do D680. Espec: evidencias/retomada-maquina-a/d773-sala/F3.md.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarTerminal } from '../servidor/onda2/terminal.mjs';
import { criarBots } from '../servidor/sala/bots.mjs';
import { falarTerminais } from '../servidor/sala/rotas.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

function mundo({ lista = 'sala-teste-d773\t1795004660\t1\t/casa\noutra-teste\t1795002698\t0\t/casa\n', falhaEm = null } = {}) {
  const enviados = [];
  const frentes = { socket: '/tmp/nao-usado.sock', tmux: async (args) => {
    if (args[0] === 'list-sessions') return typeof lista === 'function' ? lista() : lista;
    if (falhaEm && args.includes(`=${falhaEm}:`)) return null;
    enviados.push(args); return '';
  } };
  const T = criarTerminal({ token: 't', hosts: [], raizes: ['/tmp'], estrangeiras: async () => ['de-fora'], tmux: async (args) => (args[0] === 'list-sessions' ? 'de-fora\t1\t0\t\t\n' : ''), frentes });
  return { T, enviados };
}

test('D773 escreverTodas: sem confirmação, 428 com a lista de todos os terminais no resumo, e nada sai', async () => {
  const { T, enviados } = mundo();
  await assert.rejects(() => T.escreverTodas({ texto: 'oi' }), (e) => e.status === 428 && /sala-teste-d773/.test(e.extra.resumo) && /outra-teste/.test(e.extra.resumo));
  assert.equal(enviados.length, 0);
});

test('D773 escreverTodas: confirmado, texto literal com -- e Enter em cada terminal, só frentes', async () => {
  const { T, enviados } = mundo();
  const r = await confirmaPelaTela(T.escreverTodas, { texto: '-n oi a todos' });
  assert.deepEqual(enviados, [
    ['send-keys', '-t', '=sala-teste-d773:', '-l', '--', '-n oi a todos'], ['send-keys', '-t', '=sala-teste-d773:', 'Enter'],
    ['send-keys', '-t', '=outra-teste:', '-l', '--', '-n oi a todos'], ['send-keys', '-t', '=outra-teste:', 'Enter']]);
  assert.deepEqual(r.enviados, ['sala-teste-d773', 'outra-teste']);
  assert.deepEqual(r.falhas, []);
  assert.ok(!enviados.some((a) => a.includes('=de-fora:')));
});

test('D773 escreverTodas: texto inválido dá 400 antes da confirmação e nada sai', async () => {
  const { T, enviados } = mundo();
  for (const texto of ['', '  ', 'a\nb', 'x'.repeat(2001), 'a\x1bb', undefined]) await assert.rejects(() => T.escreverTodas({ texto }), (e) => e.status === 400);
  assert.equal(enviados.length, 0);
});

test('D773 escreverTodas: sem servidor de frentes 503; zero terminais 409', async () => {
  const sem = criarTerminal({ token: 't', hosts: [], raizes: ['/tmp'], estrangeiras: async () => [], tmux: async () => '' });
  await assert.rejects(() => sem.escreverTodas({ texto: 'oi' }), (e) => e.status === 503);
  const { T } = mundo({ lista: '' });
  await assert.rejects(() => T.escreverTodas({ texto: 'oi' }), (e) => e.status === 409);
});

test('D773 escreverTodas: lista mudou entre o cartão e o envio, 409 e nada sai', async () => {
  let n = 0;
  const { T, enviados } = mundo({ lista: () => (n++ === 0 ? 'sala-teste-d773\t1\t0\t/c\n' : 'sala-teste-d773\t1\t0\t/c\nnova\t1\t0\t/c\n') });
  await assert.rejects(() => confirmaPelaTela(T.escreverTodas, { texto: 'oi' }), (e) => e.status === 409);
  assert.equal(enviados.length, 0);
});

test('D773 escreverTodas: falha num terminal não impede os outros e é relatada', async () => {
  const { T, enviados } = mundo({ falhaEm: 'sala-teste-d773' });
  const r = await confirmaPelaTela(T.escreverTodas, { texto: 'oi' });
  assert.deepEqual(r.enviados, ['outra-teste']);
  assert.deepEqual(r.falhas.map((f) => f.sessao), ['sala-teste-d773']);
  assert.ok(enviados.every((a) => a.includes('=outra-teste:')));
});

test('D773 escreverTodas: todos falharam, 502 sem envio relatado como feito', async () => {
  const { T } = mundo({ lista: 'sala-teste-d773\t1\t0\t/c\n', falhaEm: 'sala-teste-d773' });
  await assert.rejects(() => confirmaPelaTela(T.escreverTodas, { texto: 'oi' }), (e) => e.status === 502);
});

const botsTemp = () => criarBots({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'd773-falas-')), colegas: { listar: () => [] }, falar: async () => ({}) });

test('D773 rota falar-terminais: só grava na Conversa depois de envio aceito, com só os enviados no para', async () => {
  const B = botsTemp();
  const { T } = mundo({ falhaEm: 'outra-teste' });
  const h = falarTerminais({ terminal: T, bots: B });
  const r = await confirmaPelaTela(h, { texto: 'oi a todos' });
  assert.deepEqual(r.enviados, ['sala-teste-d773']);
  const fs1 = B.falas({ limite: 5 }).falas;
  assert.equal(fs1.length, 1);
  assert.equal(fs1[0].para, 'terminais: sala-teste-d773'); assert.equal(fs1[0].de, 'dono'); assert.equal(fs1[0].texto, 'oi a todos');
});

test('D773 rota falar-terminais: 428, 400, 409, 502 e 503 não gravam nada', async () => {
  const B = botsTemp();
  const { T } = mundo();
  const h = falarTerminais({ terminal: T, bots: B });
  await assert.rejects(() => h({ texto: 'oi' }), (e) => e.status === 428);
  await assert.rejects(() => h({ texto: 'a\nb' }), (e) => e.status === 400);
  await assert.rejects(() => falarTerminais({ terminal: mundo({ lista: '' }).T, bots: B })({ texto: 'oi' }), (e) => e.status === 409);
  await assert.rejects(() => confirmaPelaTela(falarTerminais({ terminal: mundo({ lista: 'x\t1\t0\t/c\n', falhaEm: 'x' }).T, bots: B }), { texto: 'oi' }), (e) => e.status === 502);
  const sem = criarTerminal({ token: 't', hosts: [], raizes: ['/tmp'], estrangeiras: async () => [], tmux: async () => '' });
  await assert.rejects(() => falarTerminais({ terminal: sem, bots: B })({ texto: 'oi' }), (e) => e.status === 503);
  assert.equal(B.falas({ limite: 5 }).falas.length, 0);
});

test('D773 bots.anotarDono: a fala do dono aos terminais entra na Conversa (falas)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd773-falas-'));
  const B = criarBots({ dir, colegas: { listar: () => [] }, falar: async () => ({}) });
  B.anotarDono({ para: 'terminais: sala-teste-d773', texto: 'oi a todos' });
  const f = B.falas({ limite: 5 }).falas[0];
  assert.equal(f.tipo, 'fala'); assert.equal(f.de, 'dono'); assert.equal(f.para, 'terminais: sala-teste-d773'); assert.equal(f.texto, 'oi a todos');
});

test('D773 rota e front: falar-terminais registrada e aviso de 0 colegas no fonte', () => {
  const ui = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(ui, /falarTerminais\(/);
  const sala = fs.readFileSync(new URL('../src/v2/Sala.tsx', import.meta.url), 'utf8');
  assert.match(sala, /data-aviso-sem-colega/);
  assert.match(sala, /cadastre um colega primeiro/);
  assert.match(sala, /'sala\/falar-terminais'/);
});
