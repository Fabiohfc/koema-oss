// D887 · fatia 1 · ponta a ponta pelo SERVIDOR real (ensaio, porta efêmera, dados fictícios): guardar → ligar grava na config da Koema; o cliente MCP próprio liga a conexão e lista as ferramentas; o arquivo do Claude não é criado.
// Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/d887_1_integracao_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { clicaHttp } from './_confirmacao.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url)), SIM = fileURLToPath(new URL('./mcp_simulado19d.mjs', import.meta.url)), DIST = [path.join(fileURLToPath(new URL('..', import.meta.url)), 'dist-web'), path.join(os.homedir(), 'work', 'koema_canvas_v2_onda20_junta', 'dist-web')].find((d) => fs.existsSync(path.join(d, 'index.html'))) ?? 'dist-web-ausente';
const DADOS = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'd887-1-srv-'));
const porta = await new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); }), ORIGEM = `http://127.0.0.1:${porta}`;
const srv = spawn(process.execPath, [path.join(RAIZ, 'servidor', 'koema-ui.mjs')], { env: { ...process.env, KOEMA_UI_DADOS: DADOS, KOEMA_UI_DIST: DIST, KOEMA_UI_PORT: String(porta), KOEMA_UI_SEM_GPU: '1', KOEMA_UI_SO_LEITURA: '0' }, stdio: 'ignore' });
after(() => { srv.kill('SIGKILL'); });
srv.unref(); process.on('exit', () => srv.kill('SIGKILL')); // CI: se o servidor não abrir, o assert falha e o processo sai, em vez de o filho prender o teste para sempre
let token = null; for (let i = 0; i < 200 && !token; i++) { try { const h = await (await fetch(ORIGEM)).text(); token = /koema-token" content="([^"]+)/.exec(h)?.[1] ?? null; } catch { await new Promise((r) => setTimeout(r, 50)); } }
assert.ok(token, 'o servidor não abriu');
const chama = async (metodo, rota, corpo) => { const r = await fetch(`${ORIGEM}${rota}`, { method: metodo, headers: { 'x-koema-token': token, origin: ORIGEM, ...(corpo ? { 'content-type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined }); return { status: r.status, dado: await r.json().catch(() => ({})) }; };
const posta = (rota, corpo) => chama('POST', rota, corpo);
const confirmado = async (rota, corpo) => { const a = await posta(rota, corpo); assert.equal(a.status, 428, JSON.stringify(a.dado)); return posta(rota, { ...corpo, confirmacao: await clicaHttp(posta, a.dado) }); };

test('servidor: o estado aponta para a config da Koema; guardar→ligar grava lá; o arquivo do Claude NÃO nasce; o cliente próprio liga e lista as ferramentas', async () => {
  const est = await chama('GET', '/api/k/o2/mcp/estado'); assert.equal(est.status, 200); assert.equal(est.dado.destino, 'koema'); assert.equal(est.dado.arquivo, path.join(DADOS, 'koema_home', 'mcp.json'));
  const pedido = { nome: 'sim', tipo: 'local', comando: process.execPath, args: [SIM], variaveis: [] };
  const g = await confirmado('/api/k/o2/mcp/guardar', pedido); assert.equal(g.status, 200, JSON.stringify(g.dado)); assert.ok(!fs.existsSync(path.join(DADOS, 'koema_home', 'mcp.json')), 'guardar não escreve na config');
  const l = await confirmado('/api/k/o2/mcp/ligar', { nome: 'sim' }); assert.equal(l.status, 200, JSON.stringify(l.dado)); assert.ok(Object.hasOwn(JSON.parse(fs.readFileSync(path.join(DADOS, 'koema_home', 'mcp.json'), 'utf8')).mcpServers, 'sim'));
  assert.ok(!fs.existsSync(path.join(DADOS, 'claude_ensaio.json')), 'o arquivo do Claude foi criado');
  const e0 = await chama('GET', '/api/k/mcpc/estado'); assert.ok(e0.dado.disponiveis.some((d) => d.nome === 'sim'), 'o cliente próprio não enxerga a conexão da config da Koema');
  const c = await confirmado('/api/k/mcpc/ligar', { nome: 'sim' }); assert.equal(c.status, 200, JSON.stringify(c.dado)); assert.equal(c.dado.conexao.estado, 'conectado'); assert.ok(c.dado.conexao.ferramentas.some((f) => f.nome === 'eco'));
});
