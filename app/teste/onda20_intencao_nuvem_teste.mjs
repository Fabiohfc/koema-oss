import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registrarIntencaoModelo, motorDeIntencaoLocal } from '../servidor/predador/intencao_modelo.mjs';
import { criarPredador, confirmacaoDoTexto } from '../servidor/predador/predador.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

const texto = 'estuda uma ideia interna de trabalho';
function rota(opcoes = {}) {
  const chamadas = [];
  let handler;
  registrarIntencaoModelo({ escrita(p, fn) { assert.equal(p, '/api/k/p/intencao'); handler = fn; } }, {
    llm: 'https://motor.exemplo.invalid',
    fetchFn: async (url, init) => {
      chamadas.push({ url, init });
      return { ok: true, json: async () => url.endsWith('/running')
        ? { running: [{ state: 'ready', model: 'modelo-teste' }] }
        : { choices: [{ message: { content: JSON.stringify({ intencao: 'estudar', alvo: 'ideia', tipo: 'ideia', nao_fazer: null }) } }] } };
    }, ...opcoes,
  });
  return { handler, chamadas };
}

test('intenção: sem caso aberto para nuvem não consulta motor remoto nem envia a frase; booleano da tela não autoriza', async () => {
  const r = rota();
  for (const corpo of [{ texto }, { texto, caso: 'inventado', nuvem_permitida: true, permitir: true, local: true }]) {
    assert.equal((await r.handler(corpo)).fonte, 'regras');
    assert.deepEqual(r.chamadas, []);
  }
});

test('intenção: falha ao consultar permissão fecha o acesso', async () => {
  const r = rota({ permiteNuvem() { throw new Error('caso ausente'); } });
  assert.equal((await r.handler({ texto, caso: 'ausente' })).fonte, 'regras');
  assert.equal(r.chamadas.length, 0);
});

test('intenção: só consulta o caso pelo identificador; aberto permite o envio, com redirecionamentos recusados', async () => {
  const ids = [], r = rota({ permiteNuvem: (id) => { ids.push(id); return id === 'aberto'; } });
  assert.equal((await r.handler({ texto, caso: 'aberto' })).fonte, 'modelo');
  assert.deepEqual(ids, ['aberto', 'aberto']);
  assert.equal(r.chamadas.length, 2);
  assert.equal(JSON.parse(r.chamadas[1].init.body).messages.at(-1).content, texto);
  for (const c of r.chamadas) assert.equal(c.init.redirect, 'error');
});

test('intenção: revogação entre a sonda e o envio impede que a frase saia', async () => {
  let vezes = 0;
  const r = rota({ permiteNuvem: () => ++vezes === 1 });
  assert.equal((await r.handler({ texto, caso: 'aberto-antes' })).fonte, 'regras');
  assert.equal(r.chamadas.length, 1);
  assert.equal(r.chamadas[0].init.body, undefined);
});

test('intenção: motor local funciona sem permissão de nuvem; endereço de fora não é declarado local pela tela', async () => {
  for (const llm of ['http://127.0.0.1:8091', 'http://localhost:1234', 'http://[::1]:8080']) {
    assert.equal(motorDeIntencaoLocal(llm), true);
    const r = rota({ llm });
    assert.equal((await r.handler({ texto })).fonte, 'modelo');
  }
  for (const llm of ['https://localhost.exemplo.invalid', 'file:///modelo', 'http://usuario:senha@localhost:8080', 'http://192.168.0.2:8080', 'inválido']) assert.equal(motorDeIntencaoLocal(llm), false);
});

test('intenção: caso real nasce fechado, abre com confirmação, fecha e fica restrito ao ser marcado confidencial', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'intencao20-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const p = criarPredador({ raiz: path.join(dir, 'casos'), chave: Buffer.alloc(32, 20) });
  p.criarRaiz();
  const itens = [{ texto: 'uma ideia de teste sem dados pessoais' }];
  const { caso } = p.abrir({ itens, texto_confirmado: confirmacaoDoTexto(itens) });
  const r = rota({ permiteNuvem: (id) => p.nuvemPermitida(id) });
  assert.equal((await r.handler({ texto, caso: caso.id })).fonte, 'regras');
  await confirmaPelaTela((c) => p.nuvem(c), { caso: caso.id, permitir: true });
  assert.equal((await r.handler({ texto, caso: caso.id })).fonte, 'modelo');
  p.nuvem({ caso: caso.id, permitir: false });
  r.chamadas.length = 0;
  assert.equal((await r.handler({ texto, caso: caso.id })).fonte, 'regras');
  assert.deepEqual(r.chamadas, []);
  await confirmaPelaTela((c) => p.nuvem(c), { caso: caso.id, permitir: true });
  p.confidencial({ caso: caso.id });
  assert.equal((await r.handler({ texto, caso: caso.id })).fonte, 'regras');
  assert.deepEqual(r.chamadas, []);
});

test('intenção: permissão do caso filho cai quando a fonte fica confidencial', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'intencao20-heranca-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const p = criarPredador({ raiz: path.join(dir, 'casos'), chave: Buffer.alloc(32, 21) });
  p.criarRaiz();
  const itens = [{ texto: 'uma ideia de controle para estudar' }];
  const pai = p.abrir({ itens, texto_confirmado: confirmacaoDoTexto(itens) }).caso;
  const filhos = [{ texto: `estudar a referência em ${pai.dir}` }];
  const filho = p.abrir({ itens: filhos, texto_confirmado: confirmacaoDoTexto(filhos) }).caso;
  await confirmaPelaTela((c) => p.nuvem(c), { caso: filho.id, permitir: true });
  const r = rota({ permiteNuvem: (id) => p.nuvemPermitida(id) });
  assert.equal((await r.handler({ texto, caso: filho.id })).fonte, 'modelo');
  p.confidencial({ caso: pai.id });
  r.chamadas.length = 0;
  assert.equal((await r.handler({ texto, caso: filho.id })).fonte, 'regras');
  assert.deepEqual(r.chamadas, []);
});
