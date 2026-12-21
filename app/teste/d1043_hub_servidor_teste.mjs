// D1043 · computador como destino: réplica em disco sobrevive ao reinício; mensagem do celular ganha resposta com histórico, que volta ao
// celular na próxima sincronização; entrada pareia sozinha pelo login da Tailscale do dono e recusa outro login; rede configura o serve
// só quando a raiz está livre. Rodar: node --test teste/d1043_hub_servidor_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { criarReplica, sincronizar } from '../servidor/hub/nucleo.mjs';
import { criarHub, configurarRede } from '../servidor/hub/hub_servidor.mjs';
import { criarEntrada, criarEstado } from '../servidor/hub/entrada.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'd1043-'));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const espera = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 5); });

test('conversa do celular é respondida no computador e volta; réplica sobrevive ao reinício', async () => {
  const historicos = [];
  const arq = path.join(TMP, 'hub', 'registros.jsonl');
  const hub = criarHub({ arquivo: arq, aparelho: 'z13', responder: async ({ historico }) => { historicos.push(historico); return { ok: true, texto: `eco: ${historico.at(-1).texto}`, por: 'modelo local' }; } });
  const cel = criarReplica({ aparelho: 's25' });
  let d = { id: 'pc', url: 'x', categorias: ['memorias', 'conversas'] };
  const postar = async (_u, c) => JSON.parse(JSON.stringify(hub.sync(JSON.parse(JSON.stringify(c)))));
  const c = cel.escrever('conversa', { titulo: 'oi' });
  cel.escrever('mensagem', { conversa: c.id, papel: 'user', texto: 'primeira' });
  d = await sincronizar(cel, d, postar);
  await espera(() => hub.mensagens(c.id).length === 2);
  cel.escrever('mensagem', { conversa: c.id, papel: 'user', texto: 'segunda' });
  d = await sincronizar(cel, d, postar);
  await espera(() => hub.mensagens(c.id).length === 4);
  assert.deepEqual(historicos[1].map((m) => m.texto), ['primeira', 'eco: primeira', 'segunda'], 'responde com o histórico da conversa');
  d = await sincronizar(cel, d, postar);
  assert.deepEqual(cel.lista('mensagem').map((m) => m.dados.texto), ['primeira', 'eco: primeira', 'segunda', 'eco: segunda']);
  // continuar do computador: a mensagem escrita aqui vai ao celular
  hub.escrever(c.id, 'do computador'); await espera(() => hub.mensagens(c.id).length === 6);
  d = await sincronizar(cel, d, postar);
  assert.equal(cel.lista('mensagem').length, 6);
  const de_novo = criarHub({ arquivo: arq, aparelho: 'z13' });
  assert.equal(de_novo.mensagens(c.id).length, 6, 'recarregou do disco');
});

test('entrada: login da Tailscale do dono entra sem código; outro login e sem cabeçalho são recusados; sync passa', async () => {
  const hub = criarHub({ arquivo: path.join(TMP, 'h2.jsonl'), aparelho: 'z13' });
  const estado = criarEstado(path.join(TMP, 'estado.json'));
  const srv = criarEntrada({ origem: 'http://127.0.0.1:3999', estado, dono: () => 'dono@exemplo.com', hub });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const porta = srv.address().port;
  const hdr = (login) => ({ host: '127.0.0.1:3999', origin: 'http://127.0.0.1:3999', 'content-type': 'application/json', ...(login ? { 'tailscale-user-login': login } : {}) });
  const pede = (metodo, rota, login, corpo) => new Promise((ok, falha) => { const q = http.request({ host: '127.0.0.1', port: porta, method: metodo, path: rota, headers: hdr(login) }, (r) => { let b = ''; r.on('data', (x) => { b += x; }); r.on('end', () => ok({ status: r.statusCode, text: async () => b })); }); q.on('error', falha); q.end(corpo); });
  const sync = (login) => pede('POST', '/hub/sync', login, JSON.stringify({ desde: 0, mudancas: [] }));
  try {
    assert.equal((await sync('Dono@exemplo.com')).status, 200, 'dono entra (sem diferença de maiúscula)');
    assert.equal((await sync('outra@exemplo.com')).status, 401);
    assert.equal((await sync(null)).status, 401);
  } finally { srv.close(); }
});

test('rede: configura o serve só com a raiz livre; não mexe em raiz ocupada; sem Tailscale diz por quê', async () => {
  const status = JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'pc.tailabc.ts.net.', UserID: 7 }, User: { 7: { LoginName: 'dono@exemplo.com' } } });
  const chamadas = [];
  const exec = (serve) => async (cmd, args) => { chamadas.push(args.join(' ')); return args[0] === 'status' ? { code: 0, out: status } : args[1] === 'status' ? { code: 0, out: JSON.stringify(serve) } : { code: 0, out: '' }; };
  let r = await configurarRede({ executar: exec({}) });
  assert.deepEqual([r.dono, r.origem, r.serve], ['dono@exemplo.com', 'https://pc.tailabc.ts.net', 'configurado agora']);
  assert.ok(chamadas.includes('serve --bg --https=443 http://127.0.0.1:3040'));
  chamadas.length = 0;
  r = await configurarRede({ executar: exec({ Web: { 'pc.tailabc.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:8080' } } } } }) });
  assert.equal(r.serve, null); assert.match(r.motivo, /não mexi/); assert.ok(!chamadas.some((c) => c.startsWith('serve --bg')));
  r = await configurarRede({ executar: async () => ({ code: -1, out: '', err: 'ENOENT' }) });
  assert.equal(r.rede, false);
});

test('servidor próprio: chave gerada sozinha, sem chave recusa, com chave sincroniza; CORS para o app do celular', async () => {
  const { criarServidorHub } = await import('../scripts/koema_hub_servidor.mjs');
  const dados = path.join(TMP, 'srv');
  const { servidor, chave, nova } = criarServidorHub({ dados });
  assert.equal(nova, true); process.platform === 'win32' || assert.equal((fs.statSync(path.join(dados, 'chave')).mode & 0o777), 0o600);
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${servidor.address().port}/hub/sync`;
  try {
    const cel = criarReplica({ aparelho: 's25' }); cel.escrever('memoria', { texto: 'só memória' });
    assert.equal((await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
    const postar = async (u, c) => (await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', 'x-koema-hub-chave': chave }, body: JSON.stringify(c) })).json();
    const d = await sincronizar(cel, { id: 's', url, categorias: ['memorias'] }, postar);
    assert.equal(d.ultima.enviados, 1);
    const pre = await fetch(url, { method: 'OPTIONS' });
    assert.equal(pre.headers.get('access-control-allow-headers'), 'content-type, x-koema-hub-chave');
    assert.equal(criarServidorHub({ dados }).nova, false, 'segunda vez reaproveita a chave');
  } finally { servidor.close(); }
});

test('nome do computador: hostname normal fica; hostname que é IP vira computador-xxxxxx estável', async () => {
  const { nomeDoAparelho } = await import('../servidor/hub/hub_servidor.mjs');
  assert.equal(nomeDoAparelho('fc-z13'), 'fc-z13');
  assert.match(nomeDoAparelho('192.168.0.40'), /^computador-[0-9a-f]{6}$/); assert.equal(nomeDoAparelho('192.168.0.40'), nomeDoAparelho('192.168.0.40'));
});
