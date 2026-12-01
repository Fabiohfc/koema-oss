import http from 'node:http';
import crypto from 'node:crypto';

const projetos = new Map(), runs = new Map();
const html = titulo => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${titulo}</title><body><h1>${titulo}</h1><button id="calcular" onclick="document.querySelector('output').textContent='40'">Calcular</button><output>0</output></body></html>`;
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let texto = '';
  for await (const parte of req) texto += parte;
  const corpo = texto ? JSON.parse(texto) : null;
  const json = (dado, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(dado)); };
  if (url.pathname === '/api/projects' && req.method === 'GET') return json({ projects: [...projetos.keys()].map(id => ({ id })) });
  if (url.pathname === '/api/agents') return json({ agents: [{ id: 'codex', name: 'Codex de ensaio', available: true, models: [{ id: 'modelo-fixture', label: 'Modelo de ensaio' }] }, { id: 'koema', name: 'Koema de ensaio', available: true, models: [{ id: 'koema-atual', label: 'Koema atual' }] }] });
  if (url.pathname === '/api/projects' && req.method === 'POST') {
    projetos.set(corpo.id, { arquivos: new Map(), conversa: crypto.randomUUID(), revisoes: 0, mensagens: [] });
    return json({ project: { id: corpo.id }, conversationId: projetos.get(corpo.id).conversa });
  }
  if (url.pathname === '/api/runs' && req.method === 'POST') {
    const projeto = projetos.get(corpo.projectId);
    if (!projeto || projeto.conversa !== corpo.conversationId) return json({ error: { message: 'conversa errada' } }, 400);
    if (corpo.model !== (corpo.agentId === 'koema' ? 'koema-atual' : 'modelo-fixture')) return json({ error: { message: 'modelo errado' } }, 400);
    const run = { id: crypto.randomUUID(), status: 'running', projectId: corpo.projectId, conversationId: corpo.conversationId };
    runs.set(run.id, run);
    projeto.mensagens.push({ id: crypto.randomUUID(), role: 'user', content: corpo.message });
    setTimeout(() => {
      projeto.arquivos.set('index.html', html(++projeto.revisoes === 1 ? 'Ferramenta de ensaio' : 'Título revisado'));
      projeto.mensagens.push({ id: crypto.randomUUID(), role: 'assistant', content: 'Arquivo index.html atualizado.', runStatus: 'succeeded' });
      run.status = 'succeeded';
    }, 200);
    return json({ runId: run.id, conversationId: run.conversationId }, 202);
  }
  const execucao = /^\/api\/runs\/([^/]+)(\/cancel)?$/.exec(url.pathname);
  if (execucao) {
    const run = runs.get(execucao[1]);
    if (!run) return json({ error: { message: 'run ausente' } }, 404);
    if (execucao[2]) run.status = 'canceled';
    return json(run);
  }
  const conversa = /^\/api\/projects\/([^/]+)\/conversations\/([^/]+)\/messages$/.exec(url.pathname);
  if (conversa) return json({ messages: projetos.get(conversa[1])?.mensagens || [] });
  const arquivo = /^\/api\/projects\/([^/]+)\/files(?:\/(.+))?$/.exec(url.pathname);
  if (arquivo) {
    const projeto = projetos.get(arquivo[1]);
    if (!projeto) return json({ error: { message: 'projeto ausente' } }, 404);
    if (req.method === 'POST') { projeto.arquivos.set(corpo.name, corpo.content); return json({ file: { name: corpo.name } }); }
    if (arquivo[2]) {
      const conteudo = projeto.arquivos.get(decodeURIComponent(arquivo[2]));
      if (conteudo === undefined) return json({ error: { message: 'arquivo ausente' } }, 404);
      res.writeHead(200, { 'content-type': 'text/html' }); res.end(conteudo); return;
    }
    return json({ files: [...projeto.arquivos].map(([nome, conteudo]) => ({ name: nome, path: nome, type: 'file', size: Buffer.byteLength(conteudo) })) });
  }
  json({ error: { message: 'rota ausente' } }, 404);
}).listen(Number(process.env.PORT || 3564), '127.0.0.1');
