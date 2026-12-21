// Fábio 19/12: conexão que o dono ligou religa ao abrir o app, só com a mesma definição; desligar tira da lista.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarClienteMcp } from '../servidor/mcp/cliente.mjs';
import { clica } from './_confirmacao.mjs';

const SIM = fileURLToPath(new URL('./mcp_simulado.mjs', import.meta.url)), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-sempre-')), vivos = [];
after(() => { for (const c of vivos) c.encerrar(); fs.rmSync(TMP, { recursive: true, force: true }); });
const novo = (g, sempre) => { const C = criarClienteMcp({ guardadas: () => g, arquivo: path.join(TMP, 'marcas.json'), sempre, limites: { inicioMs: 1500, chamadaMs: 600 }, ambiente: { PATH: process.env.PATH, HOME: TMP } }); vivos.push(C); return C; };
const ligaDono = async (C, nome) => { let e; try { await C.ligar({ nome }); } catch (x) { e = x; } assert.equal(e?.status, 428); return C.ligar({ nome, confirmacao: clica(e.extra) }); };

test('ligada pelo dono religa ao abrir; definição trocada não religa; desligar tira; corpo de rota não pula o texto', async () => {
  const sempre = path.join(TMP, 'sempre.json'), g = { sim: { pedido: { tipo: 'local', comando: process.execPath, args: [SIM], variaveis: [] } } };
  const C1 = novo(g, sempre);
  await assert.rejects(() => C1.ligar({ nome: 'sim', automatico: true, religar: true }), (e) => e.status === 428); // nada no corpo JSON dispensa o texto
  await ligaDono(C1, 'sim'); assert.ok(JSON.parse(fs.readFileSync(sempre, 'utf8')).sim.sha); C1.encerrar();
  const C2 = novo(g, sempre); assert.deepEqual(C2.estado().conexoes, []);
  assert.deepEqual(await C2.religarSempre(), [{ nome: 'sim', religada: true }]); assert.equal(C2.estado().conexoes[0].estado, 'conectado'); C2.encerrar();
  const g2 = { sim: { pedido: { ...g.sim.pedido, args: [SIM, '--outro'] } } }, C3 = novo(g2, sempre);
  const r3 = await C3.religarSempre(); assert.equal(r3[0].religada, false); assert.deepEqual(C3.estado().conexoes, []); C3.encerrar();
  const C4 = novo(g, sempre); await C4.religarSempre(); C4.desligar({ nome: 'sim' }); assert.deepEqual(JSON.parse(fs.readFileSync(sempre, 'utf8')), {});
  assert.deepEqual(await novo(g, sempre).religarSempre(), []);
});
