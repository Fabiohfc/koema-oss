// MCP · saúde da conexão com falha e OK no MESMO milissegundo (causa da intermitência do teste "registro PERSISTENTE de chamadas", ~13–33% na suíte inteira).
// Relógio fixo = todo evento empata. O evento mais NOVO tem de mandar: falha→OK = saudável; OK→falha = instável.
// Rodar: node --test teste/mcp_saude_empate_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarClienteMcp } from '../servidor/mcp/cliente.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url)), SIM = path.join(AQUI, 'mcp_simulado19d.mjs');

test('saúde: com falha e OK empatando no relógio, vale o evento mais novo (e a sequência se mantém)', async (t) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'mcpsaude-')));
  const g = { sim: { pedido: { tipo: 'local', comando: process.execPath, args: [SIM], variaveis: [] } } };
  const C = criarClienteMcp({ guardadas: () => g, arquivo: path.join(d, 'marcas.json'), chamadas: path.join(d, 'mcp_chamadas.jsonl'), limites: { inicioMs: 3000, chamadaMs: 3000 }, ambiente: { PATH: process.env.PATH, HOME: d }, agora: () => 5_000_000 });
  t.after(() => C.encerrar());
  await confirmaPelaTela((c) => C.ligar(c), { nome: 'sim' });
  const est = () => C.estado().conexoes[0].saude.estado;
  assert.equal(est(), 'saudável', 'recém-ligada');
  assert.equal((await C.chamar({ servidor: 'sim', ferramenta: 'eco', argumentos: { texto: 'a' } })).ok, true); assert.equal(est(), 'saudável', 'OK');
  assert.equal((await C.chamar({ servidor: 'sim', ferramenta: 'falhar', argumentos: { motivo: 'x' } })).ok, false); assert.equal(est(), 'instável', 'OK→falha');
  assert.equal((await C.sondar({ nome: 'sim' })).ok, true); assert.equal(est(), 'saudável', 'falha→OK (sonda) no mesmo ms: o OK é o mais novo');
  assert.equal((await C.chamar({ servidor: 'sim', ferramenta: 'falhar', argumentos: { motivo: 'x' } })).ok, false); assert.equal(est(), 'instável', 'OK→falha de novo');
  assert.equal((await C.chamar({ servidor: 'sim', ferramenta: 'eco', argumentos: { texto: 'b' } })).ok, true); assert.equal(est(), 'saudável', 'falha→OK (chamada) no mesmo ms');
});

const SIM_MUDO = path.join(AQUI, '_mcp_simulado_ping_mudo.mjs');
const monta = (agora) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'mcpsaude-')));
  const g = { sim: { pedido: { tipo: 'local', comando: process.execPath, args: [SIM_MUDO], variaveis: [] } } };
  const C = criarClienteMcp({ guardadas: () => g, arquivo: path.join(d, 'marcas.json'), chamadas: path.join(d, 'mcp_chamadas.jsonl'), limites: { inicioMs: 600, chamadaMs: 3000 }, ambiente: { PATH: process.env.PATH, HOME: d }, agora });
  return { C, d, est: () => C.estado().conexoes[0].saude };
};

test('saúde: o horário gravado é o do relógio (sem deriva por empate) e a ordem vale mesmo com o relógio recuando', async (t) => {
  let agora = 5_000_000; const { C, est } = monta(() => agora); t.after(() => C.encerrar());
  await confirmaPelaTela((c) => C.ligar(c), { nome: 'sim' });
  for (const [f, esperado] of [['eco', 'saudável'], ['falhar', 'instável'], ['eco', 'saudável'], ['falhar', 'instável'], ['eco', 'saudável']]) {
    await C.chamar({ servidor: 'sim', ferramenta: f, argumentos: { texto: 'a', motivo: 'x' } }); assert.equal(C.estado().conexoes[0].saude.estado, esperado, f);
  }
  assert.deepEqual([est().ultima_ok, est().ultima_falha], [5_000_000, 5_000_000], 'cinco eventos no mesmo ms: o horário gravado continua 5 000 000, não anda para frente');
  agora = 1_000_000; // o relógio recuou (NTP)
  await C.chamar({ servidor: 'sim', ferramenta: 'falhar', argumentos: { motivo: 'x' } }); assert.equal(C.estado().conexoes[0].saude.estado, 'instável', 'falha depois do recuo');
  await C.chamar({ servidor: 'sim', ferramenta: 'eco', argumentos: { texto: 'b' } }); assert.equal(C.estado().conexoes[0].saude.estado, 'saudável', 'OK depois do recuo');
  assert.equal(est().ultima_ok, 1_000_000, 'o horário é o do relógio, mesmo recuado');
});

test('saúde: sonda que FALHA depois de um OK deixa a conexão instável; a chamada seguinte que responde a deixa saudável', async (t) => {
  const { C, est } = monta(() => 7_000_000); t.after(() => C.encerrar());
  await confirmaPelaTela((c) => C.ligar(c), { nome: 'sim' });
  assert.equal((await C.sondar({ nome: 'sim' })).ok, true); assert.equal(est().estado, 'saudável', 'sonda ok');
  assert.equal((await C.chamar({ servidor: 'sim', ferramenta: 'mudo', argumentos: {} })).ok, true);
  const f = await C.sondar({ nome: 'sim' }); assert.equal(f.ok, false, 'ping sem resposta'); assert.equal(f.saude.estado, 'instável', 'falha da sonda no mesmo ms do OK anterior');
  assert.equal((await C.chamar({ servidor: 'sim', ferramenta: 'fala', argumentos: {} })).ok, true); assert.equal(est().estado, 'saudável', 'OK depois da falha da sonda');
  assert.equal((await C.sondar({ nome: 'sim' })).saude.estado, 'saudável');
});
