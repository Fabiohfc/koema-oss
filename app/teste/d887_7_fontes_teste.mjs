// D887 · fatia 7 · Personalizar e Sala lendo as fontes da KOEMA (config de MCP própria; pulso/conversas do app), sem exigir ~/.claude.
// Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/d887_7_fontes_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as config from '../servidor/onda1/mcp.mjs';
import { padroes } from '../servidor/onda1/rotas.mjs';
import { criarCargaMcp } from '../servidor/personalizar/mcp_massa.mjs';
import { criarSala } from '../servidor/sala/sala.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url)), DIST = [path.join(fileURLToPath(new URL('..', import.meta.url)), 'dist-web'), path.join(os.homedir(), 'work', 'koema_canvas_v2_onda20_junta', 'dist-web')].find((d) => fs.existsSync(path.join(d, 'index.html'))) ?? 'dist-web-ausente';
const T = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'd887-7-'));
process.on('exit', () => fs.rmSync(T, { recursive: true, force: true }));
const koema = path.join(T, 'mcp.json');
fs.writeFileSync(koema, JSON.stringify({ versao: 1, mcpServers: { local: { type: 'stdio', command: '/opt/x/bin/servidor', args: ['--porta=1'], env: { CHAVE: '${CHAVE}' } }, remoto: { type: 'http', url: 'https://api.exemplo.com/mcp?k=SEGREDO456' }, 'nome ruim!': { type: 'stdio', command: 'x' } } }));

test('listagem de MCP: a configuração da Koema é a 1ª fonte (nome, tipo, programa, host), sem env/args/URL inteira; arquivo ausente não quebra; o Claude vira fonte opcional', () => {
  const m = config.mcp({ koemaJson: koema });
  assert.deepEqual(m.servidores.map((s) => [s.nome, s.origem, s.tipo, s.programa, s.host]), [['local', 'koema', 'local', 'servidor', null], ['remoto', 'koema', 'remoto', null, 'api.exemplo.com']]);
  const txt = JSON.stringify(m); assert.ok(!/SEGREDO|CHAVE|porta/i.test(txt), 'vazou segredo/env/args'); assert.equal(m.fontes.koema, koema); assert.deepEqual(m.por_origem, { koema: 2 });
  assert.deepEqual(config.mcp({ koemaJson: path.join(T, 'nao.json') }).servidores, []); assert.deepEqual(config.mcp({}).servidores, []);
  const claude = path.join(T, 'claude.json'); fs.writeFileSync(claude, JSON.stringify({ mcpServers: { so_no_claude: { command: 'c' } } }));
  assert.deepEqual(config.mcp({ koemaJson: koema, claudeJson: claude }).servidores.map((s) => s.origem), ['koema', 'koema', 'claude']);
  assert.equal(padroes('/casa').mcp.koemaJson, path.join('/casa', '.koema', 'mcp.json'));
});

test('Personalizar (carga em massa): confere contra a configuração da Koema e fala "da Koema"; nada é escrito na configuração; o padrão antigo (Claude Code) não muda', () => {
  const cargas = path.join(T, 'cargas'), desl = path.join(T, 'desl.json'), antes = fs.readFileSync(koema, 'utf8');
  const igual = criarCargaMcp({ arquivo: koema, desligadas: desl, cargas, deQuem: 'da Koema' });
  const r = igual.previa({ bloco: JSON.stringify({ mcpServers: { local: { type: 'stdio', command: '/opt/x/bin/servidor', args: ['--porta=1'] } } }) });
  assert.equal(r.itens[0].estado, 'ja_existe'); assert.match(r.itens[0].motivo, /configuração da Koema/); assert.ok(!/Claude/.test(r.itens[0].motivo));
  const diff = igual.previa({ bloco: JSON.stringify({ mcpServers: { local: { type: 'stdio', command: '/outro/programa' } } }) }); assert.equal(diff.itens[0].estado, 'conflito'); assert.match(diff.itens[0].motivo, /da Koema/);
  const nova = igual.previa({ bloco: JSON.stringify({ mcpServers: { nova: { type: 'stdio', command: '/bin/x' } } }) }); assert.equal(nova.itens[0].estado, 'nova');
  assert.equal(fs.readFileSync(koema, 'utf8'), antes, 'a prévia escreveu na configuração');
  const padrao = criarCargaMcp({ arquivo: koema, desligadas: desl, cargas }).previa({ bloco: JSON.stringify({ mcpServers: { local: { type: 'stdio', command: '/outro' } } }) }); assert.match(padrao.itens[0].motivo, /Claude Code/, 'o padrão antigo mudou');
});

test('Sala: sem nenhuma fonte do Claude Code (sem ~/.claude), o pulso do agente da Koema basta e a Sala responde', async () => {
  const agora = Date.now(), ag = { tmux: [], sessoes: [{ id: 'p1', origem: 'koema-app', estado: 'busy', pasta: '/x', fazendo: 'montando o relatório', desde: agora - 60e3, atualizado: agora - 1e3 }], antigas: 0, fontes: {} }; // sem `claude`
  const sala = criarSala({ fontes: { agentes: async () => ag }, limpa: (x) => x, agora: () => agora });
  const v = await sala.visao(); const texto = JSON.stringify(v); assert.match(texto, /montando o relatório/); assert.ok(!/undefined/.test(texto));
});

test('fiação (conferência de fonte): TODA carga de MCP do Personalizar/Descobrir confere a configuração da Koema, nunca a do Claude (o catálogo só roda com registro e rede, por isso conferido no código)', () => {
  const fonte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8'), chamadas = [...fonte.matchAll(/criarCargaMcp\(\{([^}]*?)arquivo: (\w+)/g)].map((m) => m[2]);
  assert.ok(chamadas.length >= 2, 'menos de duas cargas de MCP no koema-ui'); assert.deepEqual([...new Set(chamadas)], ['ARQ_MCP_KOEMA'], `cargas olhando ${chamadas}`);
});

// ── pelo servidor real (ensaio): a rota de listagem e a prévia de carga usam a configuração da Koema ──────────────
const DADOS = path.join(T, 'dados'); fs.mkdirSync(path.join(DADOS, 'koema_home'), { recursive: true });
const ATV = path.join(DADOS, 'casa_ensaio', '.koema', 'atividade'); fs.mkdirSync(ATV, { recursive: true }); fs.writeFileSync(path.join(ATV, 'koema-app-1.json'), JSON.stringify({ source: 'koema-app', state: 'busy', cwd: '/x/projeto', doing: 'MARCA_PULSO_KOEMA_7', since: Date.now() - 5e3, updatedAt: Date.now() }));
fs.writeFileSync(path.join(DADOS, 'koema_home', 'mcp.json'), JSON.stringify({ versao: 1, mcpServers: { ja_tem: { type: 'stdio', command: '/bin/echo' } } }));
const porta = await new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); }), ORIGEM = `http://127.0.0.1:${porta}`;
const srv = spawn(process.execPath, [path.join(RAIZ, 'servidor', 'koema-ui.mjs')], { env: { ...process.env, KOEMA_UI_DADOS: DADOS, KOEMA_UI_DIST: DIST, KOEMA_UI_PORT: String(porta), KOEMA_UI_SEM_GPU: '1', KOEMA_UI_SO_LEITURA: '0' }, stdio: 'ignore' });
after(() => { srv.kill('SIGKILL'); });
srv.unref(); process.on('exit', () => srv.kill('SIGKILL')); // CI: se o servidor não abrir, o assert falha e o processo sai, em vez de o filho prender o teste para sempre
let token = null; for (let i = 0; i < 200 && !token; i++) { try { token = /koema-token" content="([^"]+)/.exec(await (await fetch(ORIGEM)).text())?.[1] ?? null; } catch { await new Promise((r) => setTimeout(r, 50)); } }
assert.ok(token, 'o servidor não abriu');
const chama = async (metodo, rota, corpo) => { const r = await fetch(`${ORIGEM}${rota}`, { method: metodo, headers: { 'x-koema-token': token, origin: ORIGEM, ...(corpo ? { 'content-type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined }); return { status: r.status, dado: await r.json().catch(() => ({})) }; };

test('servidor (ensaio): /api/k/mcp lista a configuração da Koema; a prévia de carga em massa diz "da Koema" e não cria o arquivo do Claude', async () => {
  const l = await chama('GET', '/api/k/mcp'); assert.equal(l.status, 200); assert.ok(l.dado.servidores.some((s) => s.nome === 'ja_tem' && s.origem === 'koema'), JSON.stringify(l.dado));
  assert.equal(l.dado.fontes.koema, path.join(DADOS, 'koema_home', 'mcp.json'));
  const p = await chama('POST', '/api/k/pz/mcp/previa', { bloco: JSON.stringify({ mcpServers: { ja_tem: { type: 'stdio', command: '/outro' } } }) });
  assert.equal(p.status, 200, JSON.stringify(p.dado)); assert.equal(p.dado.itens[0].estado, 'conflito'); assert.match(p.dado.itens[0].motivo, /configuração da Koema/);
  assert.ok(!fs.existsSync(path.join(DADOS, 'claude_ensaio.json')), 'o arquivo do Claude nasceu');
});

// ── R1 do Codex ───────────────────────────────────────────────────────────────────────────────────────────────
const claudeComBusca = path.join(T, 'claude_com_busca.json'); fs.writeFileSync(claudeComBusca, JSON.stringify({ mcpServers: { busca: { type: 'stdio', command: '/bin/a' } } }));
const koemaComBusca = path.join(T, 'koema_com_busca.json'); fs.writeFileSync(koemaComBusca, JSON.stringify({ versao: 1, mcpServers: { busca: { type: 'stdio', command: '/bin/b' } } }));

test('R1·alto1: "trazer do agente" (importar do arquivo do Claude) NÃO dispensa a checagem de colisão com a configuração da Koema', () => {
  const cm = criarCargaMcp({ arquivo: koemaComBusca, desligadas: path.join(T, 'd1.json'), cargas: path.join(T, 'c1'), deQuem: 'da Koema' });
  const r = cm.previa({ arquivo: claudeComBusca, trazer_do_agente: true }); assert.equal(r.itens[0].estado, 'conflito', JSON.stringify(r.itens[0])); assert.match(r.itens[0].motivo, /da Koema/);
  const mesmo = criarCargaMcp({ arquivo: claudeComBusca, desligadas: path.join(T, 'd2.json'), cargas: path.join(T, 'c2') }); assert.equal(mesmo.previa({ arquivo: claudeComBusca, trazer_do_agente: true }).itens[0].estado, 'nova', 'o modo antigo (origem = o próprio arquivo) mudou');
});

test('R1·médio2: configuração que EXISTE mas não pôde ser lida (truncada/ilegível) recusa a carga em vez de parecer sem conflito', () => {
  const ruim = path.join(T, 'koema_truncada.json'); fs.writeFileSync(ruim, '{"versao":1,"mcpServers":{"busca":');
  const cm = criarCargaMcp({ arquivo: ruim, desligadas: path.join(T, 'd3.json'), cargas: path.join(T, 'c3'), deQuem: 'da Koema' });
  assert.throws(() => cm.previa({ bloco: JSON.stringify({ mcpServers: { busca: { type: 'stdio', command: '/bin/x' } } }) }), (e) => e.status === 409 && /não pôde ser lida/.test(e.message));
  const pasta = path.join(T, 'config_e_pasta'); fs.mkdirSync(pasta); assert.throws(() => criarCargaMcp({ arquivo: pasta, desligadas: path.join(T, 'd6.json'), cargas: path.join(T, 'c6') }).previa({ bloco: '{"mcpServers":{"x":{"type":"stdio","command":"/bin/x"}}}' }), (e) => e.status === 409 && /não pôde ser lida/.test(e.message), 'erro de leitura que não é "ausente" passou como vazio');
  const arr = path.join(T, 'koema_array.json'); fs.writeFileSync(arr, JSON.stringify({ mcpServers: [{ busca: { command: '/bin/a' } }] })); assert.throws(() => criarCargaMcp({ arquivo: arr, desligadas: path.join(T, 'd7.json'), cargas: path.join(T, 'c7') }).previa({ bloco: '{"mcpServers":{"busca":{"type":"stdio","command":"/bin/x"}}}' }), (e) => e.status === 409 && /fora do formato/.test(e.message));
  const semChave = path.join(T, 'koema_so_versao.json'); fs.writeFileSync(semChave, '{"versao":1}'); assert.equal(criarCargaMcp({ arquivo: semChave, desligadas: path.join(T, 'd8.json'), cargas: path.join(T, 'c8') }).previa({ bloco: '{"mcpServers":{"x":{"type":"stdio","command":"/bin/x"}}}' }).itens[0].estado, 'nova', 'config só com versao deve valer como vazia');
  const ausente = criarCargaMcp({ arquivo: path.join(T, 'nao_existe.json'), desligadas: path.join(T, 'd4.json'), cargas: path.join(T, 'c4') }); assert.equal(ausente.previa({ bloco: JSON.stringify({ mcpServers: { x: { type: 'stdio', command: '/bin/x' } } }) }).itens[0].estado, 'nova');
});

test('R1·médio3a: carregar grava SÓ a lista de desligadas do app; a configuração da Koema não muda', () => {
  const k = path.join(T, 'koema_intacta.json'); fs.writeFileSync(k, JSON.stringify({ versao: 1, mcpServers: { a: { type: 'stdio', command: '/bin/a' } } })); const antes = fs.readFileSync(k, 'utf8'), desl = path.join(T, 'd5.json');
  const cm = criarCargaMcp({ arquivo: k, desligadas: desl, cargas: path.join(T, 'c5'), deQuem: 'da Koema', exigeConfirmacao: () => {} });
  const r = cm.carregar({ bloco: JSON.stringify({ mcpServers: { nova: { type: 'stdio', command: '/bin/n' } } }), escolhidos: ['nova'] });
  assert.ok(r.feito); assert.equal(fs.readFileSync(k, 'utf8'), antes, 'a carga escreveu na configuração'); assert.ok(Object.hasOwn(JSON.parse(fs.readFileSync(desl, 'utf8')), 'nova'));
});

test('R1·médio3b: cada carga (Personalizar E Descobrir) tem arquivo da Koema E o rótulo "da Koema"', () => {
  const fonte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8'), blocos = [...fonte.matchAll(/criarCargaMcp\(\{([^\n]*)/g)].map((m) => m[1]);
  assert.ok(blocos.length >= 2); for (const b of blocos) { assert.match(b, /deQuem: 'da Koema'/, b.slice(0, 80)); assert.match(b, /arquivo: ARQ_MCP_KOEMA/, b.slice(0, 80)); }
});

test('R2·médio3: no ramo de PRODUÇÃO a listagem mantém as fontes externas (padrões da onda 1) e acrescenta a da Koema', () => {
  const fonte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8'); assert.match(fonte, /mcp: \{ \.\.\.\(process\.env\.KOEMA_UI_DADOS \? \{ claudeJson: ARQ_MCP_CLAUDE \} : padroesOnda1\(HOME\)\.mcp\), koemaJson: ARQ_MCP_KOEMA \}/);
  assert.match(fonte, /const PASTA_OPENBOT = process\.env\.KOEMA_UI_DADOS[\s\S]*?path\.join\(DADOS, 'koema_home', 'openbot-nl'\)/);
  const p = padroes('/casa').mcp; assert.ok(p.claudeJson && p.codexToml && p.opencodeJson && p.koemaJson, 'os padrões perderam uma fonte');
});

test('R1·médio3c: a Sala REAL (servidor em ensaio, casa sem ~/.claude) responde sem a fonte de sessões do Claude Code', async () => {
  const v = await chama('GET', '/api/k/sala/visao'); assert.equal(v.status, 200, JSON.stringify(v.dado).slice(0, 200)); const ag = (v.dado.fontes || []).find((f) => f.fonte === 'agentes'); assert.ok(ag?.ok, `fonte agentes: ${JSON.stringify(ag)}`); assert.match(JSON.stringify(v.dado), /MARCA_PULSO_KOEMA_7/, 'a Sala não mostrou o pulso da Koema (fonte vazia com ok)');
});
