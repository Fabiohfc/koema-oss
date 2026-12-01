// TIME-PORTATIL 1.1.4 · apoio dos testes de aceite: casa sintética, motor falso local e ponte real em processo filho.
// Nenhum dado real; credenciais aqui são falsas e existem só para provar que nunca são copiadas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { portaLivre } from '../servidor/plataforma/portas.mjs';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
export const SEGREDOS = ['sk-ant-FICTICIO-NAO-COPIAR-0001', 'FICTICIO-TOKEN-CODEX-0002'];
export const escreve = (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
export const casaNova = () => { const h = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'time114-'))), 'casa'); fs.mkdirSync(h); return h; };

export function povoar(home) {
  escreve(path.join(home, '.claude/CLAUDE.md'), '# Preferências\nResponda curto. MARCADOR-CLAUDEMD-114\n');
  escreve(path.join(home, '.claude/projects/proj-a/memory/fato.md'), '# Fato do frete\nO centro de custo do frete é FICT-900.\n');
  escreve(path.join(home, '.claude/agents/revisor-ficticio.md'), '---\nname: revisor-ficticio\ndescription: Revisa planilhas fictícias e aponta diferenças.\n---\nVocê revisa planilhas e aponta diferenças de total.\n');
  escreve(path.join(home, '.claude/skills/conferir-ficticio/SKILL.md'), '---\nname: conferir-ficticio\ndescription: Confere um número antes de reportar.\n---\nConfira fonte, período e unidade.\n');
  escreve(path.join(home, '.claude/.credentials.json'), JSON.stringify({ token: SEGREDOS[0] }));
  escreve(path.join(home, '.codex/AGENTS.md'), '# Codex\nUse português. MARCADOR-CODEX-114\n');
  escreve(path.join(home, '.codex/memories/MEMORY.md'), '# Memória Codex\nO fechamento do mês usa a aba Resumo. MARCADOR-CODEXMEM-114\n');
  escreve(path.join(home, '.codex/auth.json'), JSON.stringify({ api_key: SEGREDOS[1] }));
}

/** Motor falso OpenAI-compatível. `roteiro(corpo)` devolve o delta da resposta (texto ou tool_calls), com `demora` opcional em ms.
 *  `estado.fora = true` faz o motor devolver 503 (sem resposta). Todas as chamadas de chat ficam em `recebidos`. */
export async function motorFalso(t, roteiro = () => ({ content: 'pronto' })) {
  const recebidos = [], estado = { fora: false };
  const s = http.createServer(async (req, res) => {
    if (estado.fora) { res.writeHead(503); return res.end(); }
    if (req.url.endsWith('/models')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'motor-teste' }] })); }
    if (!req.url.endsWith('/chat/completions')) { res.writeHead(404); return res.end(); }
    let b = ''; for await (const p of req) b += p;
    const c = JSON.parse(b); recebidos.push(c);
    const { demora = 0, pedacos = null, ...delta } = (await roteiro(c)) || { content: 'pronto' }; // `reasoning_content` simula modelo que pensa antes
    if (pedacos) { // stream em pedaços com espera entre eles: [{ demora, delta }]
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const x of pedacos) { if (x.demora) await pausa(x.demora); res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: x.delta, finish_reason: null }] })}\n\n`); }
      return res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    }
    if (demora) await pausa(demora);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`);
  });
  s.listen(0, '127.0.0.1'); await once(s, 'listening');
  t.after(async () => { s.closeAllConnections(); await new Promise((r) => s.close(r)); });
  return { base: `http://127.0.0.1:${s.address().port}/v1`, recebidos, estado };
}

/** Sobe a ponte real em modo portátil. Devolve pede/post/confirmado/aguardar/fechar. */
export async function subir(home, base, t, extraEnv = {}) {
  const porta = (await portaLivre(0)).porta, chave = crypto.randomBytes(32).toString('hex');
  const env = { HOME: home, USERPROFILE: home, PATH: process.env.PATH, TMPDIR: os.tmpdir(), KOEMA_UI_PORTATIL: '1', KOEMA_UI_PORT: String(porta), KOEMA_UI_CHAVE_FD: '3',
    KOEMA_PRIMEIRA_MOTORES: JSON.stringify([{ id: 'falso', nome: 'Motor do teste', base }]), KOEMA_LLM_URL: base.replace(/\/v1$/, ''), KOEMA_GATEWAY_PORT: '9', KOEMA_UI_SEM_DECISAO: '1', ...extraEnv };
  const filho = spawn(process.execPath, [path.join(RAIZ, 'servidor/koema-ui.mjs')], { env, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
  filho.stdio[3].on('error', () => {}).end(chave + '\n');
  let log = ''; filho.stdout.on('data', (x) => { log += x; }); filho.stderr.on('data', (x) => { log += x; });
  const fechar = async (sinal = 'SIGTERM') => { if (filho.exitCode !== null || filho.signalCode) return; const fim = once(filho, 'exit'); filho.kill(sinal); await fim; };
  t.after(() => fechar());
  const origem = `http://127.0.0.1:${porta}`; let html = '';
  for (let i = 0; i < 200; i++) {
    if (filho.exitCode !== null) assert.fail('ponte não subiu: ' + log.slice(-1800));
    try { html = await (await fetch(origem)).text(); if (html.includes('koema-token')) break; } catch { /* partida */ }
    await pausa(50);
  }
  const token = /name="koema-token" content="([a-f0-9]+)"/.exec(html)?.[1]; assert.ok(token, 'token do HTML');
  const pede = async (metodo, rota, corpo, extra = {}) => {
    const r = await fetch(origem + rota, { method: metodo, headers: { 'x-koema-token': token, origin: origem, 'content-type': 'application/json', ...extra }, ...(metodo === 'POST' ? { body: JSON.stringify(corpo || {}) } : {}) });
    const texto = await r.text(); let dado; try { dado = JSON.parse(texto); } catch { dado = texto; }
    return { status: r.status, dado, texto };
  };
  const post = async (rota, corpo) => { const r = await pede('POST', rota, corpo); assert.equal(r.status, 200, `${rota}: ${r.texto.slice(0, 400)}`); return r.dado; };
  // Confirmação como a tela faz: 428 traz o pedido; abrir + liberar com a chave do app; reenviar com o token no campo indicado.
  const confirmado = async (rota, corpo, campo = 'confirmacao') => {
    const primeira = await pede('POST', rota, corpo);
    if (primeira.status !== 428) return primeira;
    const pedido = primeira.dado.pedido;
    assert.equal((await pede('POST', '/api/k/o2/confirmar/abrir', { pedido })).status, 200);
    const lib = await pede('POST', '/api/k/o2/confirmar/liberar', { pedido }, { 'x-koema-app': chave });
    assert.equal(lib.status, 200, JSON.stringify(lib.dado));
    return pede('POST', rota, { ...corpo, [campo]: lib.dado.token });
  };
  const aguardar = async (sessao, condicao, voltas = 200) => {
    let ultimo; for (let i = 0; i < voltas; i++) { ultimo = (await pede('GET', `/api/k/h/sessao?id=${sessao}&desde=0`)).dado; if (condicao(ultimo)) return ultimo; await pausa(50); }
    assert.fail('conversa não chegou ao estado esperado: ' + JSON.stringify(ultimo?.projecoes?.status));
  };
  // F4: estrito — a rota TEM de exigir o gesto (428) antes de qualquer efeito; sem isso o teste falha.
  const confirmadoEstrito = async (rota, corpo, campo = 'confirmacao', antesDeLiberar = null) => {
    const primeira = await pede('POST', rota, corpo);
    assert.equal(primeira.status, 428, `${rota} deveria exigir confirmação: ${primeira.texto.slice(0, 200)}`);
    if (antesDeLiberar) await antesDeLiberar(); // destino intacto enquanto o gesto não veio
    const pedido = primeira.dado.pedido; // libera EXATAMENTE o pedido do primeiro 428
    assert.equal((await pede('POST', '/api/k/o2/confirmar/abrir', { pedido })).status, 200);
    const lib = await pede('POST', '/api/k/o2/confirmar/liberar', { pedido }, { 'x-koema-app': chave });
    assert.equal(lib.status, 200, JSON.stringify(lib.dado));
    return pede('POST', rota, { ...corpo, [campo]: lib.dado.token });
  };
  return { pede, post, confirmado, confirmadoEstrito, aguardar, fechar, html, chave, log: () => log };
}

/** Primeira conversa completa com o motor falso; devolve a sessão criada ao concluir. */
export async function embarcar(p) {
  await p.post('/api/k/o2/primeira/passo', { passo: 'computador' });
  await p.post('/api/k/o2/primeira/motor/local', { id: 'falso' });
  await p.post('/api/k/o2/primeira/testar');
  await p.post('/api/k/o2/primeira/padroes/aplicar');
  return (await p.post('/api/k/o2/primeira/concluir', { papel: 'financas' })).sessao;
}

export const varrerTexto = (dir) => { let s = ''; const anda = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) anda(p); else if (e.isFile()) s += fs.readFileSync(p, 'latin1'); } }; if (fs.existsSync(dir)) anda(dir); return s; };
