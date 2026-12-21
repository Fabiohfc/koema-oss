// Onda 18b · "Criar pasta e liberar" do Predador (rota p/criar-raiz). Tudo em pasta temporária; ~/Koema-area nunca é tocada.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarPredador } from '../servidor/predador/predador.mjs';
import { registrar } from '../servidor/predador/rotas.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'predador-raiz-'));
const novo = (raiz, mais = {}) => criarPredador({ raiz, chave: crypto.randomBytes(32), home: path.join(TMP, 'casa'), sincronizadas: { pastas: [], falhas: [] }, ...mais });
fs.mkdirSync(path.join(TMP, 'casa'));

test('só falta a pasta (nem a de cima existe): cria as duas em 0700 e libera; segunda vez diz que já estava', () => {
  const raiz = path.join(TMP, 'area', 'predador'), P = novo(raiz);
  assert.equal(P.estado().ok, false);
  assert.match(P.estado().motivos.join(' '), /não existe/);
  assert.match(P.criarRaiz().feito, /criada e liberada/);
  assert.equal(P.estado().ok, true);
  process.platform !== 'win32' && assert.equal(fs.statSync(raiz).mode & 0o777, 0o700);
  assert.match(P.criarRaiz().feito, /já estava/);
});

test('outro motivo além da falta (pasta sincronizada) continua recusando e nada nasce em disco; só leitura não cria', () => {
  const raiz = path.join(TMP, 'sinc', 'predador');
  const P = novo(raiz, { sincronizadas: { pastas: [{ caminho: path.join(TMP, 'sinc'), por: 'Syncthing' }], falhas: [] } });
  assert.throws(() => P.criarRaiz(), (e) => e.status === 409 && /sincronizada/.test(e.message));
  assert.equal(fs.existsSync(path.join(TMP, 'sinc')), false);
  const L = novo(path.join(TMP, 'leitura', 'predador'), { criaSubpasta: false });
  assert.throws(() => L.criarRaiz(), (e) => e.status === 409);
  assert.equal(fs.existsSync(path.join(TMP, 'leitura')), false);
});

test('a rota é de escrita (token, origem, fora do só leitura)', () => {
  const rotas = { leitura: [], escrita: [] };
  registrar({ leitura: (c) => rotas.leitura.push(c), escrita: (c) => rotas.escrita.push(c) }, novo(path.join(TMP, 'r', 'predador')));
  assert.ok(rotas.escrita.includes('/api/k/p/criar-raiz'));
  assert.ok(!rotas.leitura.includes('/api/k/p/criar-raiz'));
});
