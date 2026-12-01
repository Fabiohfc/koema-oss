import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { randomBytes, randomUUID } from 'node:crypto';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { registrarTarefas } from '../servidor/tarefas/tarefa.mjs';
import { criarRoteador, registrarConfirmacao, novaChaveApp } from '../servidor/onda2/comum.mjs';

const A = 's_0000000000000001', B = 's_0000000000000002';
const T = 1700000000000, rota = '/api/k/h/tarefa/agendar', conf = '/api/k/o2/confirmar';
const datas = { inicio: '2028-02-29', fim: '2028-03-02', depende_de: [], rev: 0 };
const logDe = (dir, id) => join(dir, 'sessoes', id + '.jsonl');
const banco = dir => join(dir, '.koema-agenda-v1', 'coordenacao.db');
const linha = e => JSON.stringify(e) + '\n';

function criarPerfil(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'agenda-r7-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const nome of ['sessoes', 'trabalho']) fs.mkdirSync(join(dir, nome), { mode: 0o700 });
  for (const id of [A, B]) {
    const eventos = ['session.meta', 'message.user', 'task.marked'].map((type, i) => ({
      session_id: id, seq: i + 1, ts: T + i, type, turn: null,
      origin: i === 0 ? 'servidor' : 'tela', parent_id: null,
      payload: [{ mode: 'leitura' }, { text: 'Tarefa de bancada' }, {}][i],
    }));
    fs.writeFileSync(logDe(dir, id), eventos.map(linha).join(''), { flag: 'wx', mode: 0o600 });
  }
  return dir;
}

import { criarCicloAgendaPonte } from '../servidor/plataforma/ciclo-agenda.mjs';

function bancadaNativa(t) {
  const dir = criarPerfil(t), ciclo = criarCicloAgendaPonte();
  const docA = randomUUID(), docB = randomUUID();
  assert.equal(ciclo.registrar(docA), true);
  assert.equal(ciclo.registrar(docB), true);
  const chave = novaChaveApp(), token = randomBytes(32).toString('hex'), host = '127.0.0.1';
  const r = criarRoteador({ token, hosts: new Set([host]) });
  const vedado = () => { throw new Error('efeito externo na bancada'); };
  const h = criarHarness({ dir, home: dir, raiz: join(dir, 'trabalho'), motor: vedado,
    efeitos: { kernel: vedado, lerQuadro: vedado }, sincronizadas: { pastas: [], falhas: [] } });
  registrarTarefas(r, h, { arquivoAgenda: banco(dir) });
  registrarConfirmacao(r, conf, { chaveApp: chave, agendaCiclo: ciclo });
  async function nativo(url, corpo, documento) {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(corpo))]), {
      url, method: 'POST', headers: { host, origin: 'http://' + host, 'content-type': 'application/json',
        'x-koema-token': token, 'x-koema-app': chave, 'x-koema-origem': documento, 'x-koema-agenda-documento': documento },
    });
    const res = { writeHead(status) { this.status = status; }, end(raw) { this.dado = JSON.parse(raw); } };
    assert.equal(await r.atende(req, res), true);
    return res;
  }
  const entrada = { sessao: A, ...datas };
  const ler = () => fs.readFileSync(logDe(dir, A));
  async function abrir() {
    const previa = await nativo(rota, entrada, docA);
    assert.equal(previa.status, 428);
    assert.ok(previa.dado.pedido);
    const card = { pedido: previa.dado.pedido };
    assert.equal((await nativo(conf + '/abrir', card, docA)).status, 200);
    return card;
  }
  return { docA, docB, ciclo, ler, entrada, abrir, nativo };
}

test('Agenda com ponte nativa · decisão pertence ao contexto do próprio cartão', async t => {
  const { docA, docB, ler, entrada, abrir, nativo } = bancadaNativa(t);
  const prefixo = ler(), card = await abrir();
  const alheia = await nativo(conf + '/liberar', card, docB);
  assert.equal(alheia.status, 403);
  assert.equal(Object.hasOwn(alheia.dado, 'token'), false);
  assert.deepEqual(ler(), prefixo);
  const liberada = await nativo(conf + '/liberar', card, docA);
  assert.equal(liberada.status, 200);
  assert.ok(liberada.dado.token);
  const resultado = await nativo(rota, { ...entrada, confirmacao: liberada.dado.token }, docA);
  assert.equal(resultado.status, 200);
  const escrito = ler();
  assert.deepEqual(escrito.subarray(0, prefixo.length), prefixo);
  const novo = escrito.subarray(prefixo.length).toString().trim().split('\n').map(JSON.parse);
  assert.deepEqual(novo.map(r => [r.type, r.seq]), [['task.schedule', 4]]);
});

test('Agenda com ponte nativa · revogação invalida cartão em trânsito sem gravar', async t => {
  const { docA, ciclo, ler, entrada, abrir, nativo } = bancadaNativa(t);
  const prefixo = ler(), card = await abrir();
  const liberada = await nativo(conf + '/liberar', card, docA);
  assert.equal(liberada.status, 200);
  ciclo.revogar(docA);
  const r = await nativo(rota, { ...entrada, confirmacao: liberada.dado.token }, docA);
  assert.equal(r.status, 403);
  assert.deepEqual(ler(), prefixo);
});
