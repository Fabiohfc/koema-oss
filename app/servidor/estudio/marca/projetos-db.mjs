// Tradução da infraestrutura: as funções de projeto/conversa/mensagem/abas de apps/daemon/src/db.ts que a extração
// de marca usa, gravadas no MESMO estado do Estúdio (`<raiz>/estado.json`, chave `projetos`, pasta `<raiz>/projetos/<id>`).
// O registro guarda os campos do Estúdio (nome, kind, sistema, criado, fase, sessao) e os do OD (pendingPrompt,
// metadata, conversas, abas). `listarProjetos` do Estúdio enxerga o projeto da marca sem store paralelo.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { emittedRenderableQuestionForm } from './question-form.mjs';

const FECHADO = 'database connection is not open';

// Abre o "banco" do Estúdio: só caminho e estado aberto/fechado; nada é criado até a primeira escrita.
export function openEstudioProjectDb(raiz) {
  if (!raiz || !path.isAbsolute(raiz)) throw new Error('raiz absoluta do Estúdio é obrigatória');
  return { raiz: path.resolve(raiz), arquivo: path.join(path.resolve(raiz), 'estado.json'), aberto: true };
}

// Equivale a closeDatabase(): qualquer acesso depois lança o mesmo erro do better-sqlite3.
export function closeEstudioProjectDb(db) {
  db.aberto = false;
}

function ler(db) {
  if (!db?.aberto) throw new TypeError(FECHADO);
  try {
    const estado = JSON.parse(fs.readFileSync(db.arquivo, 'utf8'));
    if (!estado.projetos || typeof estado.projetos !== 'object') estado.projetos = {};
    return estado;
  } catch (error) {
    if (error.code === 'ENOENT') return { projetos: {} };
    throw error;
  }
}

// Mesma escrita atômica de estudio.mjs (tmp exclusivo + rename, 0600).
function gravar(db, estado) {
  if (!db?.aberto) throw new TypeError(FECHADO);
  fs.mkdirSync(db.raiz, { recursive: true, mode: 0o700 });
  const tmp = `${db.arquivo}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(estado, null, 2), { flag: 'wx', mode: 0o600 });
  fs.renameSync(tmp, db.arquivo);
}

function semIndefinidos(objeto) {
  return Object.fromEntries(Object.entries(objeto).filter(([, valor]) => valor !== undefined && valor !== null));
}

// porta de apps/daemon/src/db.ts:2125 (normalizeProject)
function normalizarProjeto(reg) {
  return {
    id: reg.id,
    name: reg.nome,
    skillId: reg.skillId ?? null,
    designSystemId: reg.sistema ?? null,
    pendingPrompt: reg.pendingPrompt ?? undefined,
    metadata: reg.metadata ?? undefined,
    customInstructions: reg.customInstructions ?? undefined,
    // projeto nativo do Estúdio só tem `criado` (ISO); o da marca grava os dois carimbos em ms
    createdAt: Number(reg.createdAt ?? Date.parse(reg.criado)),
    updatedAt: Number(reg.updatedAt ?? Date.parse(reg.criado)),
  };
}

// porta de apps/daemon/src/db.ts:2064
export function getProject(db, id) {
  const reg = ler(db).projetos[id];
  return reg ? normalizarProjeto(reg) : null;
}

// porta de apps/daemon/src/db.ts:1136
export function listProjects(db) {
  return Object.values(ler(db).projetos)
    .sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt))
    .map(normalizarProjeto);
}

// porta de apps/daemon/src/db.ts:2071
export function insertProject(db, p) {
  const estado = ler(db);
  if (estado.projetos[p.id]) throw new Error('UNIQUE constraint failed: projects.id');
  estado.projetos[p.id] = {
    id: p.id,
    nome: p.name,
    kind: p.metadata?.kind ?? null,
    sistema: p.designSystemId ?? null,
    criado: new Date(p.createdAt).toISOString(),
    fase: 'plano',
    sessao: null,
    turno: null,
    pedido: null,
    skillId: p.skillId ?? null,
    pendingPrompt: p.pendingPrompt ?? null,
    metadata: p.metadata ?? null,
    customInstructions: p.customInstructions ?? null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    conversas: {},
    abas: null,
  };
  gravar(db, estado);
  return getProject(db, p.id);
}

// porta de apps/daemon/src/db.ts:2091
export function updateProject(db, id, patch) {
  const estado = ler(db);
  const reg = estado.projetos[id];
  if (!reg) return null;
  const campos = { name: 'nome', designSystemId: 'sistema' };
  for (const [chave, valor] of Object.entries(patch)) {
    if (chave === 'id' || chave === 'updatedAt') continue;
    reg[campos[chave] || chave] = valor ?? null;
  }
  const pedido = typeof patch.updatedAt === 'number' ? patch.updatedAt : Date.now();
  reg.updatedAt = Math.max(pedido, Number(reg.updatedAt) || 0);
  gravar(db, estado);
  return getProject(db, id);
}

// porta de apps/web/src/components/ProjectView.tsx:13122-13208
// Consumo ao abrir projeto de marca: reserva a mensagem e
// a sessão na mesma gravação para que duas aberturas não a enviem em duplicata.
export function claimPendingPrompt(db, id, sessao) {
  const estado = ler(db);
  const reg = estado.projetos[id];
  if (!reg || typeof reg.pendingPrompt !== 'string' || !reg.pendingPrompt.trim()) return null;
  const prompt = reg.pendingPrompt;
  reg.sessao = reg.sessao || sessao;
  reg.pendingPrompt = null;
  gravar(db, estado);
  return { prompt, sessao: reg.sessao };
}

// Se o envio falhar, deixa a mensagem disponível para a próxima abertura.
export function restorePendingPrompt(db, id, prompt) {
  const estado = ler(db);
  const reg = estado.projetos[id];
  if (!reg || reg.pendingPrompt) return false;
  reg.pendingPrompt = prompt;
  gravar(db, estado);
  return true;
}

// porta de apps/daemon/src/db.ts:2122 (conversas, mensagens e abas caem junto, como o ON DELETE CASCADE)
export function deleteProject(db, id) {
  const estado = ler(db);
  if (!estado.projetos[id]) return;
  delete estado.projetos[id];
  gravar(db, estado);
}

function projetoDaConversa(estado, conversationId) {
  return Object.values(estado.projetos).find(reg => reg.conversas?.[conversationId]) || null;
}

// porta de apps/daemon/src/db.ts:2534
export function insertConversation(db, c) {
  const estado = ler(db);
  const reg = estado.projetos[c.projectId];
  if (!reg) throw new Error('FOREIGN KEY constraint failed');
  if (projetoDaConversa(estado, c.id)) throw new Error('UNIQUE constraint failed: conversations.id');
  reg.conversas = reg.conversas || {};
  reg.conversas[c.id] = {
    id: c.id,
    projectId: c.projectId,
    title: c.title ?? null,
    sessionMode: ['chat', 'design', 'plan'].includes(c.sessionMode) ? c.sessionMode : 'design',
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    mensagens: [],
  };
  gravar(db, estado);
  const { mensagens, ...conversa } = reg.conversas[c.id];
  return conversa;
}

// porta de apps/daemon/src/db.ts:2254
export function listConversations(db, projectId) {
  const reg = ler(db).projetos[projectId];
  return Object.values(reg?.conversas || {})
    .sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt))
    .map(({ mensagens, ...conversa }) => conversa);
}

// porta de apps/daemon/src/db.ts:2254 — equivalente ao DELETE da conversa (mensagens em cascata).
export function deleteConversation(db, conversationId) {
  const estado = ler(db);
  for (const projeto of Object.values(estado.projetos)) {
    if (!projeto.conversas?.[conversationId]) continue;
    delete projeto.conversas[conversationId];
    gravar(db, estado);
    return;
  }
}

// porta de apps/daemon/src/db.ts:3000
export function listMessages(db, conversationId) {
  const reg = projetoDaConversa(ler(db), conversationId);
  const mensagens = reg?.conversas[conversationId].mensagens || [];
  return [...mensagens].sort((a, b) => a.position - b.position).map(({ position, ...m }) => ({ ...m, position }));
}

// porta de apps/daemon/src/db.ts:3210 (sem os lotes de evento de corrida do daemon: a extração não abre runId)
export function upsertMessage(db, conversationId, m) {
  const estado = ler(db);
  const reg = projetoDaConversa(estado, conversationId);
  if (!reg) throw new Error('FOREIGN KEY constraint failed');
  const mensagens = reg.conversas[conversationId].mensagens;
  const atual = mensagens.findIndex(item => item.id === m.id);
  const campos = semIndefinidos(m);
  if (atual >= 0) {
    const antigo = mensagens[atual];
    mensagens[atual] = { ...campos, createdAt: antigo.createdAt, position: antigo.position };
  } else {
    const position = mensagens.reduce((maior, item) => Math.max(maior, item.position), -1) + 1;
    mensagens.push({ ...campos, createdAt: m.createdAt ?? Date.now(), position });
  }
  reg.conversas[conversationId].updatedAt = Date.now();
  gravar(db, estado);
  return listMessages(db, conversationId).find(item => item.id === m.id);
}

// porta de apps/daemon/src/db.ts:5869
export function setTabs(db, projectId, stateOrNames, activeName = null) {
  const estado = ler(db);
  const reg = estado.projetos[projectId];
  if (!reg) throw new Error('FOREIGN KEY constraint failed');
  const bruto = Array.isArray(stateOrNames) ? { tabs: stateOrNames, active: activeName } : stateOrNames;
  const tabs = Array.isArray(bruto?.tabs) ? bruto.tabs.filter(nome => typeof nome === 'string') : [];
  reg.abas = { ...bruto, tabs, active: tabs.includes(bruto?.active) ? bruto.active : null, updatedAt: Date.now() };
  gravar(db, estado);
  return listTabs(db, projectId);
}

// porta de apps/daemon/src/db.ts:5842
export function listTabs(db, projectId) {
  const abas = ler(db).projetos[projectId]?.abas;
  if (abas) {
    const { updatedAt, ...salvo } = abas;
    return { ...salvo, hasSavedState: true, updatedAt };
  }
  return { tabs: [], active: null, hasSavedState: false, updatedAt: undefined };
}

// Status de corrida por projeto/conversa/corrida (db.ts:1755-1940), lidos das mensagens gravadas pela transcrição.
// porta de apps/daemon/src/db.ts:2149
function normalizeProjectRunStatus(status) {
  if (status === 'starting') return 'running';
  if (status === 'cancelled') return 'canceled';
  if (['queued', 'running', 'succeeded', 'failed', 'canceled'].includes(status)) return status;
  return 'not_started';
}

// As linhas da tabela `messages` com o `project_id` da conversa (o JOIN das consultas do OD).
function linhasDeMensagem(db) {
  const linhas = [];
  for (const projeto of Object.values(ler(db).projetos)) {
    for (const conversa of Object.values(projeto.conversas || {})) {
      for (const m of conversa.mensagens || []) linhas.push({ ...m, projectId: projeto.id, conversationId: conversa.id });
    }
  }
  return linhas;
}

const momentoDaCorrida = m => Number(m.endedAt ?? m.startedAt ?? m.createdAt);
const daMaisRecente = (a, b) => momentoDaCorrida(b) - momentoDaCorrida(a) || b.position - a.position;

// Primeira linha por chave, na ordem dada (o `ROW_NUMBER() ... rn = 1` / o "primeiro que aparece" do OD).
function primeiraPorChave(linhas, chave) {
  const out = new Map();
  for (const m of linhas) {
    if (out.has(m[chave])) continue;
    out.set(m[chave], {
      value: normalizeProjectRunStatus(m.runStatus),
      updatedAt: momentoDaCorrida(m),
      runId: m.runId ?? undefined,
    });
  }
  return out;
}

// porta de apps/daemon/src/db.ts:1755
// shortcut: sem a projeção `succeeded` → `incomplete` por TodoWrite pendente (run-completeness.ts); a marca só reage a
// failed/canceled, então o status dela não muda. Portar com run-completeness quando a lista de projetos usar isto.
export function listLatestProjectRunStatuses(db) {
  const linhas = linhasDeMensagem(db).filter(m => m.runStatus != null).sort(daMaisRecente);
  return primeiraPorChave(linhas, 'projectId');
}

// porta de apps/daemon/src/db.ts:1864
export function listLatestConversationRunStatuses(db) {
  const linhas = linhasDeMensagem(db).filter(m => m.runStatus != null).sort(daMaisRecente);
  return primeiraPorChave(linhas, 'conversationId');
}

// porta de apps/daemon/src/db.ts:1890
export function listFirstConversationRunStatuses(db) {
  const linhas = linhasDeMensagem(db)
    .filter(m => m.runStatus != null && m.runId != null)
    .sort((a, b) => a.position - b.position);
  return primeiraPorChave(linhas, 'conversationId');
}

// porta de apps/daemon/src/db.ts:1917
export function listLatestRunStatuses(db) {
  const linhas = linhasDeMensagem(db).filter(m => m.runStatus != null && m.runId != null).sort(daMaisRecente);
  return primeiraPorChave(linhas, 'runId');
}

// porta de apps/daemon/src/db.ts:1985 — o form mais novo de cada partição conta só se ninguém respondeu depois.
function listPartitionsAwaitingInput(linhas, candidatos, chave) {
  const winners = new Map();
  for (const c of candidatos) {
    if (winners.has(c[chave])) continue;
    if (!emittedRenderableQuestionForm(c.content)) continue;
    winners.set(c[chave], c);
  }
  const awaiting = new Set();
  for (const [partitionKey, winner] of winners) {
    const answered = linhas.some(reply => reply.conversationId === winner.conversationId
      && reply.role === 'user'
      && (reply.createdAt > winner.createdAt
        || (reply.createdAt === winner.createdAt && reply.position > winner.position)));
    if (!answered) awaiting.add(partitionKey);
  }
  return awaiting;
}

function candidatosAwaitingInput(linhas) {
  return linhas
    .filter(m => m.role === 'assistant' && /<question-form|<ask-question/.test(String(m.content ?? '').toLowerCase()))
    .sort((a, b) => b.createdAt - a.createdAt || b.position - a.position);
}

// porta de apps/daemon/src/db.ts:2029
export function listProjectsAwaitingInput(db) {
  const linhas = linhasDeMensagem(db);
  return listPartitionsAwaitingInput(linhas, candidatosAwaitingInput(linhas), 'projectId');
}

// porta de apps/daemon/src/db.ts:2047
export function listConversationsAwaitingInput(db) {
  const linhas = linhasDeMensagem(db);
  return listPartitionsAwaitingInput(linhas, candidatosAwaitingInput(linhas), 'conversationId');
}
