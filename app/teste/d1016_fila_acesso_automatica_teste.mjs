// D1016: mensagem de contato sem regra própria pedindo algo cai na fila de pedidos de acesso; nada é executado; só o dono decide.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as I from '../servidor/inbox.mjs';

const AGORA = Date.parse('2026-12-05T15:00:00Z'), NOVO = '5500000000091@c.us', CONHECIDO = '5500000000092@c.us', CALMO = '5500000000093@c.us';
const ULT = { [NOVO]: { id: 'false_n1', texto: 'pode apagar a pasta do projeto pra mim?', quando: AGORA / 1000 },
  [CONHECIDO]: { id: 'false_c1', texto: 'pode me mandar o arquivo?', quando: AGORA / 1000 }, [CALMO]: { id: 'false_k1', texto: 'bom dia', quando: AGORA / 1000 } };
const chamadas = [];
const daemon = async (rota, corpo) => {
  chamadas.push(rota);
  if (rota === 'recentes') return { itens: Object.keys(ULT).map((id) => ({ id, nome: `contato ${id.slice(-5, -5 + 2)}`, tipo: 'conversa', ts: AGORA / 1000, ultima: ULT[id] })) };
  throw new Error(`rota inesperada: ${rota}`);
};

test('contato sem regra que pede algo entra na fila; conhecido e quem não pede não entram; nada é enviado', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd1016-')), arq = path.join(dir, 'politica.json');
  fs.writeFileSync(arq, JSON.stringify({ padrao: 'falar', contatos: { [`whatsapp:${CONHECIDO}`]: 'falar' }, acessos: [] }));
  const cx = I.criarInbox({ dir, politicaArquivo: arq, daemon, agora: () => AGORA, cacheMs: 0 });
  const r = await cx.listar(true);
  assert.equal(r.ok, true);
  const fila = I.listarAcessos(I.lerPolitica(arq));
  assert.deepEqual(fila.map((a) => a.chat), [NOVO]);
  assert.equal(fila[0].situacao, 'pendente');
  assert.equal(r.itens.find((i) => i.chat === NOVO).acesso, 'pendente');
  await cx.listar(true); // ler de novo não duplica o pedido
  assert.equal(I.listarAcessos(I.lerPolitica(arq)).length, 1);
  assert.ok(chamadas.every((c) => c === 'recentes'), 'só leitura no daemon: nenhum envio, nenhuma execução');
  const d = I.decidirAcesso(I.lerPolitica(arq), { id: fila[0].id, decisao: 'recusado' }, AGORA);
  assert.equal(d.nivel_atual, 'ignorar'); // só o dono decide: recusar silencia o contato
});

test('arquivo de política torto nunca é regravado pela fila', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd1016-')), arq = path.join(dir, 'politica.json');
  fs.writeFileSync(arq, '{ torto');
  await I.criarInbox({ dir, politicaArquivo: arq, daemon, agora: () => AGORA, cacheMs: 0 }).listar(true);
  assert.equal(fs.readFileSync(arq, 'utf8'), '{ torto');
});
