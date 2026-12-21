// Portas de memory.ts, memory-rules.ts, memory-extractions.ts,
// memory-llm.ts, memory-verify.ts, memory-cleanup.ts e memory-connectors.ts.
// O escopo de armazenamento é sempre um diretório de projeto recebido pelo Estúdio.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { extractMemoryFromConnectors, suggestMemoryFromConnectors } from './memoria-conectores.mjs';

const MAX = 500;
const LIMITE_ITEM = 4000;
const TIPOS_MEMORIA = ['profile', 'user', 'feedback', 'project', 'reference', 'rule'];
const INDEX_PADRAO = '# Memory\n\n';
const INDEX_LINK_RE = /^\s*-\s+\[([^\]]+)\]\(([^)]+)\)(?:\s+—\s+(.*))?$/;
const CLEANUP_MARKER = '.cleanup_auto_extracted_v1.json';
const MEMORY_CONFIG = '.estudio-memory-config.json';
const CANONICAL_PROFILE_FIELDS = [
  'Role', 'Organization size', 'Use cases', 'Discovery source',
  'Company / Team', 'Domain', 'Primary audience', 'Aesthetic / taste',
  'Default deliverables', 'Locale / Language', 'Current goals',
];
const HEURISTIC_ARTIFACTS = [
  ['Remembered note', '- Remembered: $1\n\nWhen to apply: keep this in mind for future replies.'],
  ['Note to self', '- Note: $1'],
  ['User role', '- Role / identity: $1\n\nWhen to apply: any chat — frame examples and recommendations around this background.'],
  ['User preference', '- Preference: $1\n\nWhen to apply: factor this in whenever a relevant choice comes up.'],
  ['User location', '- Location: $1\n\nWhen to apply: localise time-of-day phrasing, currency, and cultural references.'],
  ['User goal', '- Goal: $1\n\nWhen to apply: surface relevance to this goal whenever the conversation drifts close to it.'],
  ['重要备忘', '- 备忘：$1\n\n何时适用：在后续对话里始终保持这一前提。'],
  ['速记备忘', '- $1'],
  ['用户所在地', '- 所在地：$1\n\n何时适用：在时区、货币、文化语境相关的回答里把这一点纳入考虑。'],
  ['用户目标', '- 目标：$1\n\n何时适用：当对话靠近这一目标时主动呼应它，并把建议与目标对齐。'],
  ['用户身份', '- 身份 / 角色：$1\n\n何时适用：在所有对话里把用户的背景纳入考虑（举例、措辞、深度）。'],
  ['用户偏好', '- 偏好：$1\n\n何时适用：在涉及该选择时优先采用这一倾向。'],
];
const HASH = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const validarRaiz = dir => {
  const alvo = path.resolve(dir), st = fs.lstatSync(alvo);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('perfil de memória inválido');
  const real = fs.realpathSync(alvo);
  if (real !== alvo) throw new Error('perfil de memória fora da raiz do projeto');
  return real;
};
const textoSeguro = s => typeof s === 'string' && s.trim() && s.length <= LIMITE_ITEM && !/\0/.test(s);
const MAX_PROPOSTAS = 8;

const PROVEDORES_EXTRACAO = new Set(['anthropic', 'openai', 'azure', 'google', 'ollama']);

// porta de apps/daemon/src/memory.ts:179 — normalizeExtractionPatch.
function normalizarExtracao(input) {
  if (!input || typeof input !== 'object') return null;
  if (!PROVEDORES_EXTRACAO.has(input.provider)) return null;
  const out = { provider: input.provider };
  for (const campo of ['model', 'baseUrl', 'apiKey', 'apiVersion']) {
    if (typeof input[campo] === 'string' && input[campo].trim()) out[campo] = input[campo].trim();
  }
  return out;
}

// porta de apps/daemon/src/memory.ts:301 — maskMemoryExtractionConfig (o segredo nunca volta à tela).
function mascararExtracao(extraction) {
  if (!extraction) return null;
  const apiKey = typeof extraction.apiKey === 'string' ? extraction.apiKey : '';
  return {
    provider: extraction.provider,
    model: typeof extraction.model === 'string' ? extraction.model : '',
    baseUrl: typeof extraction.baseUrl === 'string' ? extraction.baseUrl : '',
    apiVersion: typeof extraction.apiVersion === 'string' ? extraction.apiVersion : '',
    apiKeyTail: apiKey ? apiKey.slice(-4) : '',
    apiKeyConfigured: Boolean(apiKey),
  };
}

function limparTexto(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
}

// porta de apps/daemon/src/memory-extractions.ts:56 — trimError (só quebra de linha vira espaço).
function limparErro(value) {
  const text = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  return text.length <= 240 ? text : `${text.slice(0, 239).trim()}…`;
}

function propostaHeuristica(annotation) {
  const note = limparTexto(annotation.note, 240);
  if (note.length < 3) return null;
  const target = limparTexto(annotation.targetLabel, 80);
  const name = limparTexto(target ? `${target}: ${note}` : note, 60) || 'Design rule';
  const rationale = [];
  if (target) rationale.push(`annotation on "${target}"`);
  const current = limparTexto(annotation.currentText, 80);
  if (current) rationale.push(`current: "${current}"`);
  return {
    name,
    description: note,
    assertion: note,
    check: `Verify future artifacts satisfy: ${note}`,
    rationale: rationale.length
      ? `Distilled from ${rationale.join(', ')}.`
      : 'Distilled from a delivered-artifact annotation.',
  };
}

function mesclarPropostas(llm, heuristicas) {
  const out = [];
  const vistos = new Set();
  for (const draft of [...llm, ...heuristicas]) {
    const key = draft.assertion.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key || vistos.has(key)) continue;
    vistos.add(key);
    out.push(draft);
    if (out.length >= MAX_PROPOSTAS) break;
  }
  return out;
}

function ehArtefatoHeuristico(entry) {
  if (typeof entry?.name !== 'string' || typeof entry?.body !== 'string') return false;
  const body = entry.body.trim();
  if (!body) return false;
  return HEURISTIC_ARTIFACTS.some(([name, template]) => {
    if (entry.name !== name) return false;
    const escaped = template.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\\\$1/g, '[\\s\\S]*');
    return new RegExp(`^${escaped}$`).test(body);
  });
}

// porta de apps/daemon/src/memory-extractions.ts:38 — captureExtractionOrigin.
function capturarOrigem(value) {
  if (!value || typeof value !== 'object'
    || typeof value.projectId !== 'string' || !value.projectId.trim()
    || typeof value.conversationId !== 'string' || !value.conversationId.trim()) return undefined;
  return {
    projectId: value.projectId,
    conversationId: value.conversationId,
    ...(typeof value.runId === 'string' && value.runId.trim() ? { runId: value.runId } : {}),
    ...(typeof value.assistantMessageId === 'string' && value.assistantMessageId.trim()
      ? { assistantMessageId: value.assistantMessageId }
      : {}),
  };
}

function podarPerfilCanonico(body) {
  const kept = new Map();
  for (const line of String(body || '').split(/\r?\n/)) {
    const match = /^\s*-\s+([^:]+):\s*(.*)$/.exec(line);
    if (!match) continue;
    const rawLabel = match[1].trim();
    const label = CANONICAL_PROFILE_FIELDS.find(field =>
      field.toLowerCase() === rawLabel.toLowerCase());
    const value = match[2].trim();
    if (!label || !value) continue;
    kept.set(label, value);
  }
  if (!kept.size) return null;
  return [...kept].map(([label, value]) => `- ${label}: ${value}`).join('\n');
}

// porta de apps/daemon/src/memory-rules.ts:177 — sugestão injetável por perfil.
export async function distillRulesFromAnnotations(input, { suggest = async () => [] } = {}) {
  const annotations = Array.isArray(input?.annotations)
    ? input.annotations.filter(a => a && typeof a.note === 'string' && a.note.trim().length >= 3).slice(0, 24)
    : [];
  if (!annotations.length) return { proposals: [], attemptedLLM: false, source: 'heuristic' };
  const heuristics = annotations.map(propostaHeuristica).filter(Boolean);
  let drafts = [];
  let attemptedLLM = false;
  try {
    const results = await suggest({ annotations });
    if (Array.isArray(results)) {
      attemptedLLM = true;
      drafts = results.map(item => {
        if (item?.type !== 'rule') return null;
        const name = limparTexto(item.name, 60);
        const parsed = parseRuleBody(item.body || '');
        if (!name || !parsed.assertion) return null;
        return {
          name,
          description: limparTexto(item.description, 140),
          assertion: parsed.assertion,
          check: parsed.check,
          ...(parsed.rationale ? { rationale: parsed.rationale } : {}),
        };
      }).filter(Boolean);
    }
  } catch {
    // Falha do provedor preserva as propostas heurísticas.
  }
  const proposals = mesclarPropostas(drafts, heuristics);
  const source = drafts.length && heuristics.length
    ? 'mixed'
    : drafts.length ? 'llm' : 'heuristic';
  return { proposals, attemptedLLM, source };
}

const VERIFY_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'must', 'should', 'have',
  'from', 'into', 'when', 'then', 'than', 'your', 'over', 'every', 'check',
  'verify', 'rule', 'future', 'artifacts', 'satisfy', 'ensure',
]);

function significantWords(value) {
  return new Set(String(value || '').toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff\s]/g, ' ').split(/\s+/)
    .filter(word => word.length >= 4 && !VERIFY_STOPWORDS.has(word)));
}

function rowCoversRule(rowText, rule) {
  const row = String(rowText || '').toLowerCase().trim();
  if (!row) return false;
  const name = String(rule.name || '').toLowerCase().trim();
  const check = String(rule.check || '').toLowerCase().trim();
  if (name.length >= 5 && (row.includes(name) || name.includes(row))) return true;
  if (check.length >= 8 && (row.includes(check) || check.includes(row))) return true;
  const words = significantWords(rowText);
  const ruleWords = significantWords(`${rule.name} ${rule.check || ''}`);
  let shared = 0;
  for (const word of words) if (ruleWords.has(word) && ++shared >= 2) return true;
  return false;
}

function normalizarStatusLinhaVerify(value) {
  const status = String(value || '').trim().toLowerCase();
  if (status === 'fail' || status === 'failed') return 'fail';
  if (['fixed', 'auto-fixed', 'autofixed'].includes(status)) return 'fixed';
  return 'pass';
}

function extrairScorecardVerify(output) {
  const texto = String(output || '');
  const abertura = /<od-card\b([^>]*)>/i;
  let cursor = 0;
  while (cursor < texto.length) {
    const restante = texto.slice(cursor);
    const match = abertura.exec(restante);
    if (!match) return null;
    const inicioCorpo = cursor + match.index + match[0].length;
    const fimCorpo = texto.toLowerCase().indexOf('</od-card>', inicioCorpo);
    if (fimCorpo < 0) return null;
    const corpo = texto.slice(inicioCorpo, fimCorpo).trim()
      .replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const attrs = {};
    const regexAtributo = /(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    for (const atributo of match[1].matchAll(regexAtributo)) {
      attrs[atributo[1]] = atributo[2] ?? atributo[3] ?? '';
    }
    let payload;
    try {
      payload = JSON.parse(corpo);
    } catch {
      payload = null;
    }
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      const tiposConhecidos = [
        'task-brief', 'memory-applied', 'verify-scorecard',
        'rule-proposal', 'brand-browser-assist',
      ];
      const tipoAtributo = String(attrs.type || '').trim().toLowerCase();
      const tipoPayload = String(payload.kind || '').trim().toLowerCase();
      const tipo = tiposConhecidos.includes(tipoAtributo) ? tipoAtributo : tipoPayload;
      if (tipo === 'verify-scorecard') {
        const rows = Array.isArray(payload.rows)
          ? payload.rows.filter(row => row && typeof row === 'object')
            .map(row => ({
              rule: typeof row.rule === 'string' ? row.rule.trim() : '',
              status: normalizarStatusLinhaVerify(row.status),
            }))
            .filter(row => row.rule)
          : [];
        if (rows.length) {
          const statusInformado = String(payload.status || '').trim().toLowerCase();
          const scorecardStatus = ['pass', 'partial', 'fail'].includes(statusInformado)
            ? statusInformado
            : rows.some(row => row.status === 'fail')
              ? 'fail'
              : rows.some(row => row.status === 'fixed') ? 'partial' : 'pass';
          return { rows, status: scorecardStatus };
        }
      }
    }
    cursor = fimCorpo + '</od-card>'.length;
  }
  return null;
}

// porta de apps/daemon/src/memory-verify.ts:82 — scorecard sem dependência de provider.
export function enforceVerify({
  assistantOutput = '', activeRules = [], hadArtifact = false, verifyEnabled = false,
} = {}) {
  const rules = Array.isArray(activeRules) ? activeRules : [];
  const base = {
    status: 'skipped', rulesActive: rules.length, rulesCovered: 0,
    uncoveredRules: [], rowsTotal: 0, rowsFailed: 0, hadArtifact: Boolean(hadArtifact),
  };
  if (!verifyEnabled) return { ...base, skipReason: 'verify-disabled' };
  if (!rules.length) return { ...base, skipReason: 'no-rules' };
  if (!hadArtifact) return { ...base, skipReason: 'no-artifact' };
  const scorecard = extrairScorecardVerify(assistantOutput);
  if (!scorecard) {
    return { ...base, status: 'missing', uncoveredRules: rules.map(rule => rule.name) };
  }
  const rows = scorecard.rows;
  const rowsFailed = rows.filter(row => row.status === 'fail').length;
  const uncoveredRules = rules.filter(rule => !rows.some(row => rowCoversRule(row.rule, rule)))
    .map(rule => rule.name);
  return {
    ...base,
    status: rowsFailed || uncoveredRules.length ? 'fail' : 'pass',
    rulesCovered: rules.length - uncoveredRules.length,
    uncoveredRules,
    scorecardStatus: scorecard.status,
    rowsTotal: rows.length,
    rowsFailed,
    hadArtifact: true,
  };
}

// porta de apps/daemon/src/memory-rules.ts:73
export function parseRuleBody(body) {
  const linhas = String(body || '').split(/\r?\n/);
  let assertion = '';
  let check = '';
  let rationale = '';
  for (const raw of linhas) {
    const line = raw.trim();
    const match = /^([A-Za-z][A-Za-z ]*?):\s*(.*)$/.exec(line);
    if (!match) continue;
    const label = (match[1] || '').toLowerCase();
    const value = (match[2] || '').trim();
    if (!value) continue;
    if (label === 'assertion' && !assertion) assertion = value;
    else if (label === 'check' && !check) check = value;
    else if (
      (label === 'verified by' || label === 'rationale') && !rationale
    ) {
      rationale = value;
    }
  }
  if (!assertion) {
    assertion = String(body || '').trim().split(/\r?\n/)[0]?.trim() || '';
  }
  return { assertion, check: check || assertion, rationale };
}

// porta de apps/daemon/src/memory.ts:111,347,508 — store local por projeto.
// O perfil recebido do Estúdio substitui o dataDir global do OD.
export function criarMemoriaEstudio({
  extrair = null,
  llm = null,
  verificar = null,
} = {}) {
  const turnosLLM = new Set();
  const verificacoes = [];
  const extracoesPorPerfil = new Map();
  // Porta de memory-extractions.ts:92; o buffer global do OD vira arquivo privado por perfil.
  const arquivoExtracoes = projetoDir => path.join(
    validarRaiz(projetoDir), '.estudio-memory-extractions.json',
  );
  const extracoesDoPerfil = projetoDir => {
    const perfil = validarRaiz(projetoDir);
    if (!extracoesPorPerfil.has(perfil)) {
      const file = arquivoExtracoes(perfil);
      let historico = [];
      try {
        if (fs.lstatSync(file).isSymbolicLink()) throw new Error('link de extrações recusado');
        const salvo = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (Array.isArray(salvo)) historico = salvo;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      extracoesPorPerfil.set(perfil, historico);
    }
    return extracoesPorPerfil.get(perfil);
  };
  const gravarExtracoes = projetoDir => {
    const file = arquivoExtracoes(projetoDir);
    const tmp = `${file}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(extracoesDoPerfil(projetoDir), null, 2) + '\n', {
      flag: 'wx', mode: 0o600,
    });
    fs.renameSync(tmp, file);
    fs.chmodSync(file, 0o600);
  };
  const listeners = new Set();
  const emitirAlteracao = evento => {
    const payload = { ...evento, at: Date.now() };
    for (const listener of listeners) listener({ ...payload });
  };
  const arquivo = projetoDir => path.join(validarRaiz(projetoDir), '.estudio-memory.json');
  const arquivoIndice = projetoDir => path.join(validarRaiz(projetoDir), '.estudio-memory-index.md');
  const ler = projetoDir => {
    const file = arquivo(projetoDir);
    try {
      if (fs.lstatSync(file).isSymbolicLink()) throw new Error('link de memória recusado');
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(data.items) ? data : { version: 1, items: [] };
    } catch (e) { if (e.code === 'ENOENT') return { version: 1, items: [] }; throw e; }
  };
  const gravar = (projetoDir, data) => {
    const file = arquivo(projetoDir), tmp = `${file}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), {
      flag: 'wx',
      mode: 0o600,
    });
    fs.renameSync(tmp, file);
    fs.chmodSync(file, 0o600);
  };
  const lerEntradas = projetoDir => ler(projetoDir).entries || [];
  const gravarEntradas = (projetoDir, entries) => {
    const data = ler(projetoDir);
    data.entries = entries;
    gravar(projetoDir, data);
  };
  const validarTipo = type => TIPOS_MEMORIA.includes(type);
  const deriveId = (type, name) => {
    const slug = String(name || '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
    return `${validarTipo(type) ? type : 'user'}_${slug || HASH(name).slice(0, 10)}`;
  };
  const lerEntrada = (projetoDir, id) => {
    if (typeof id !== 'string' || !/^[a-z0-9_]+$/.test(id) || id.length > 96) {
      throw new Error('invalid memory id');
    }
    return lerEntradas(projetoDir).find(entry => entry.id === id) || null;
  };
  const salvarEntrada = (projetoDir, input, options = {}) => {
    const { name, description, type, body } = input || {};
    if (!name || !validarTipo(type)) {
      throw new Error('memory entry requires `name` and a valid `type`');
    }
    const id = input.id && /^[a-z0-9_]+$/.test(input.id)
      ? input.id : deriveId(type, name);
    const entries = lerEntradas(projetoDir).filter(entry => entry.id !== id);
    const entry = {
      id,
      name: String(name).replace(/\r?\n/g, ' ').trim(),
      description: String(description || '').replace(/\r?\n/g, ' ').trim(),
      type,
      body: String(body || '').replace(/^\s+/, ''),
      source: options.source || input.source || 'manual',
      updatedAt: Date.now(),
    };
    entries.push(entry);
    gravarEntradas(projetoDir, entries);
    atualizarIndice(projetoDir, entry);
    if (!options.silent) {
      emitirAlteracao({
        kind: 'upsert',
        id: entry.id,
        name: entry.name,
        description: entry.description,
        type: entry.type,
        source: options.source || 'manual',
      });
    }
    return { ...entry };
  };
  const atualizarIndice = (projetoDir, entry) => {
    const file = arquivoIndice(projetoDir);
    let index;
    try { index = fs.readFileSync(file, 'utf8'); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      index = INDEX_PADRAO;
    }
    const escaped = entry.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const line = new RegExp(`^- \\[.*?\\]\\(${escaped}\\.md\\).*$`, 'm');
    const next = `- [${entry.name}](${entry.id}.md)${entry.description ? ` — ${entry.description}` : ''}`;
    const output = line.test(index)
      ? index.replace(line, next)
      : `${index.trimEnd()}\n${next}\n`;
    fs.writeFileSync(file, output, { mode: 0o600 });
  };
  const memoryTree = projetoDir => {
    const entries = lerEntradas(projetoDir);
    const nodes = [];
    for (const type of TIPOS_MEMORIA) {
      const children = entries.filter(entry => entry.type === type);
      const updated = children.reduce((latest, entry) => Math.max(latest, entry.updatedAt || 0), 0);
      const folderId = `folder:${type}`;
      const title = type[0].toUpperCase() + type.slice(1);
      const timestamp = new Date(updated).toISOString();
      nodes.push({
        id: folderId, parentId: null, path: `/${type}`, name: title,
        description: `${title} memory`, kind: 'folder', type,
        scope: type === 'project' ? 'project' : 'global',
        sourcePacketIds: [], proposalIds: [], createdAt: timestamp,
        updatedAt: timestamp, childrenCount: children.length,
      });
      for (const entry of children) {
        const refs = label => [...String(entry.body || '').matchAll(
          new RegExp(`^${label}:\\s*([A-Za-z0-9_-]+)\\s*$`, 'gim'),
        )].map(match => match[1]);
        const time = new Date(entry.updatedAt || 0).toISOString();
        nodes.push({
          id: entry.id, parentId: folderId, path: `/${type}/${entry.id}`,
          name: entry.name, description: entry.description, kind: 'entry',
          type: entry.type, scope: type === 'project' ? 'project' : 'global',
          sourcePacketIds: [...new Set(refs('Source packet'))],
          proposalIds: [...new Set(refs('Proposal'))], createdAt: time,
          updatedAt: time, childrenCount: 0,
        });
      }
    }
    return nodes;
  };
  return {
    // porta de apps/daemon/src/memory.ts:36-90 — barramento de mudanças local.
    aoAlterar(listener) {
      if (typeof listener !== 'function') throw new TypeError('listener inválido');
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    // porta de apps/daemon/src/memory.ts:347 — listMemoryEntries filtrado.
    ler(projetoDir, consulta = '') {
      const needle = String(consulta || '').toLocaleLowerCase();
      const items = ler(projetoDir).items.filter(i => !needle || `${i.texto} ${i.tags?.join(' ')}`.toLocaleLowerCase().includes(needle));
      return { items: items.slice(-50), perfil: path.basename(validarRaiz(projetoDir)) };
    },
    // porta de apps/daemon/src/memory.ts:508 — upsertMemoryEntry.
    adicionar(projetoDir, item) {
      if (!item || !textoSeguro(item.texto)) throw new TypeError('memória exige texto curto e não vazio');
      const data = ler(projetoDir), digest = HASH(item.texto.trim());
      if (data.items.some(i => i.hash === digest)) return { added: false, motivo: 'duplicada' };
      data.items.push({
        id: crypto.randomUUID(),
        texto: item.texto.trim(),
        tags: (Array.isArray(item.tags) ? item.tags : [])
          .slice(0, 12)
          .map(x => String(x).slice(0, 60)),
        origem: String(item.origem || 'projeto').slice(0, 80),
        hash: digest,
        criada: new Date().toISOString(),
      });
      data.items = data.items.slice(-MAX); gravar(projetoDir, data); return { added: true, count: data.items.length };
    },
    // porta de apps/daemon/src/memory.ts:347 — listMemoryEntries.
    listarEntradas(projetoDir) {
      return lerEntradas(projetoDir).map(({ body, ...entry }) => ({ ...entry }));
    },
    // porta de apps/daemon/src/memory.ts:461 — readMemoryEntry.
    lerEntrada(projetoDir, id) {
      const entry = lerEntrada(projetoDir, id);
      return entry ? { ...entry } : null;
    },
    // porta de apps/daemon/src/memory.ts:508 — upsertMemoryEntry.
    salvarEntrada(projetoDir, input, options) {
      return salvarEntrada(projetoDir, input, options);
    },
    // porta de apps/daemon/src/memory.ts:537 — deleteMemoryEntry.
    removerEntrada(projetoDir, id) {
      const before = lerEntradas(projetoDir);
      const entries = before.filter(entry => entry.id !== id);
      if (entries.length === before.length) return false;
      gravarEntradas(projetoDir, entries);
      const index = this.lerIndice(projetoDir);
      const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const line = new RegExp(`^\\s*-\\s+\\[[^\\]]+\\]\\(${escaped}\\.md\\)(?:\\s+—.*)?\\s*$\\n?`, 'gm');
      fs.writeFileSync(arquivoIndice(projetoDir), index.replace(line, ''), { mode: 0o600 });
      emitirAlteracao({ kind: 'delete', id });
      return true;
    },
    // porta de apps/daemon/src/memory-cleanup.ts:61 — migração única por projeto.
    async limparAutoExtracao(projetoDir) {
      const raiz = validarRaiz(projetoDir);
      const marker = path.join(raiz, CLEANUP_MARKER);
      try {
        fs.accessSync(marker);
        return { ran: false, deletedIds: [], profilePruned: false };
      } catch {
        // Sem marcador: esta é a primeira execução da migração.
      }

      const deletedIds = [];
      let profilePruned = false;
      for (const entry of lerEntradas(raiz)) {
        try {
          if (entry.id === 'user_profile') {
            const pruned = podarPerfilCanonico(entry.body);
            if (pruned === null) {
              this.removerEntrada(raiz, entry.id);
              profilePruned = true;
            } else if (pruned !== String(entry.body || '').trim()) {
              this.salvarEntrada(raiz, { ...entry, body: pruned }, { silent: true });
              profilePruned = true;
            }
          } else if (ehArtefatoHeuristico(entry)) {
            this.removerEntrada(raiz, entry.id);
            deletedIds.push(entry.id);
          }
        } catch (error) {
          console.warn('[memory] cleanup skipped entry', entry.id, error.message);
        }
      }

      const configFile = path.join(raiz, MEMORY_CONFIG);
      let config = {};
      try { config = JSON.parse(fs.readFileSync(configFile, 'utf8')); } catch {}
      try {
        fs.writeFileSync(configFile, JSON.stringify({
          ...config,
          chatExtractionEnabled: false,
        }, null, 2) + '\n', { mode: 0o600 });
      } catch (error) {
        console.warn('[memory] cleanup could not update config:', error.message);
      }

      const result = { ran: true, deletedIds, profilePruned };
      fs.writeFileSync(marker, JSON.stringify({ ranAt: Date.now(), ...result }, null, 2) + '\n', {
        mode: 0o600,
      });
      return result;
    },
    // porta de apps/daemon/src/memory.ts:199 — readMemoryConfig (enabled + override de extração).
    lerConfiguracao(projetoDir) {
      const file = path.join(validarRaiz(projetoDir), MEMORY_CONFIG);
      try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return {
          enabled: parsed.enabled !== false,
          profileEnabled: parsed.profileEnabled !== false,
          chatExtractionEnabled: parsed.chatExtractionEnabled === true,
          extraction: normalizarExtracao(parsed.extraction),
        };
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return {
          enabled: true,
          profileEnabled: true,
          chatExtractionEnabled: false,
          extraction: null,
        };
      }
    },
    salvarConfiguracao(projetoDir, patch) {
      const root = validarRaiz(projetoDir);
      const file = path.join(root, MEMORY_CONFIG);
      const current = this.lerConfiguracao(root);
      // porta de apps/daemon/src/memory.ts:242 — writeMemoryConfig.
      const next = {
        ...current,
        enabled: typeof patch?.enabled === 'boolean' ? patch.enabled : current.enabled,
        profileEnabled: typeof patch?.profileEnabled === 'boolean'
          ? patch.profileEnabled
          : current.profileEnabled,
        chatExtractionEnabled: typeof patch?.chatExtractionEnabled === 'boolean'
          ? patch.chatExtractionEnabled
          : current.chatExtractionEnabled,
      };
      if (Object.prototype.hasOwnProperty.call(patch || {}, 'extraction')) {
        next.extraction = patch.extraction === null ? null : normalizarExtracao(patch.extraction);
      }
      fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
      return next;
    },
    // porta de apps/daemon/src/routes/memory.ts:118 — GET /api/memory (config mascarada + índice + entradas).
    // O `rootDir` do OD fica de fora: a rota da Koema não expõe caminho de disco à tela.
    lerConfiguracaoPublica(projetoDir) {
      const config = this.lerConfiguracao(projetoDir);
      return {
        enabled: config.enabled,
        profileEnabled: config.profileEnabled,
        chatExtractionEnabled: config.chatExtractionEnabled,
        index: this.lerIndice(projetoDir),
        entries: this.listarEntradas(projetoDir),
        extraction: mascararExtracao(config.extraction),
      };
    },
    // porta de apps/daemon/src/routes/memory.ts:187 — PATCH /api/memory/config (apiKey em três estados).
    configurar(projetoDir, corpo) {
      const body = corpo && typeof corpo === 'object' && !Array.isArray(corpo) ? corpo : {};
      const patch = {};
      if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
      if (typeof body.profileEnabled === 'boolean') patch.profileEnabled = body.profileEnabled;
      if (typeof body.chatExtractionEnabled === 'boolean') patch.chatExtractionEnabled = body.chatExtractionEnabled;
      if (Object.prototype.hasOwnProperty.call(body, 'extraction')) {
        if (body.extraction === null) {
          patch.extraction = null;
        } else if (body.extraction && typeof body.extraction === 'object') {
          const incoming = body.extraction;
          const currentExtraction = this.lerConfiguracao(projetoDir).extraction;
          const apiKeyOmitted = !Object.prototype.hasOwnProperty.call(incoming, 'apiKey');
          const sameProvider = !!currentExtraction && currentExtraction.provider === incoming.provider;
          let nextApiKey = '';
          if (typeof incoming.apiKey === 'string' && incoming.apiKey) nextApiKey = incoming.apiKey;
          else if (apiKeyOmitted && sameProvider) nextApiKey = currentExtraction?.apiKey ?? '';
          if (!PROVEDORES_EXTRACAO.has(incoming.provider)) throw new TypeError('invalid extraction provider');
          const nextExtraction = { provider: incoming.provider, apiKey: nextApiKey };
          if (typeof incoming.model === 'string') nextExtraction.model = incoming.model;
          if (typeof incoming.baseUrl === 'string') nextExtraction.baseUrl = incoming.baseUrl;
          const apiVersion = typeof incoming.apiVersion === 'string' ? incoming.apiVersion : currentExtraction?.apiVersion;
          if (typeof apiVersion === 'string') nextExtraction.apiVersion = apiVersion;
          patch.extraction = nextExtraction;
        }
      }
      const next = this.salvarConfiguracao(projetoDir, patch);
      return {
        enabled: next.enabled,
        profileEnabled: next.profileEnabled,
        chatExtractionEnabled: next.chatExtractionEnabled,
        extraction: mascararExtracao(next.extraction),
      };
    },
    // porta de apps/daemon/src/memory.ts:384 — buildMemoryTree.
    construirArvore(projetoDir) {
      return memoryTree(projetoDir);
    },
    // porta de apps/daemon/src/memory-rules.ts:177 — retorna propostas, sem ativá-las no store.
    async distilarAnotacoes(projetoDir, annotations) {
      validarRaiz(projetoDir);
      return distillRulesFromAnnotations({ annotations });
    },
    // porta de apps/daemon/src/memory.ts:482 — updateMemoryTreeNode.
    atualizarNoArvore(projetoDir, id, patch) {
      if (typeof id !== 'string' || id.startsWith('folder:')) {
        throw new Error('memory tree folders are derived and cannot be edited');
      }
      const current = lerEntrada(projetoDir, id);
      if (!current) throw new Error('memory not found');
      return salvarEntrada(projetoDir, {
        id,
        name: typeof patch?.name === 'string' && patch.name.trim()
          ? patch.name : current.name,
        description: typeof patch?.description === 'string'
          ? patch.description : current.description,
        type: validarTipo(patch?.type) ? patch.type : current.type,
        body: typeof patch?.body === 'string' ? patch.body : current.body,
      });
    },
    // porta de apps/daemon/src/memory.ts:232,245 — read/writeMemoryIndex.
    lerIndice(projetoDir) {
      try { return fs.readFileSync(arquivoIndice(projetoDir), 'utf8'); }
      catch { return INDEX_PADRAO; }
    },
    gravarIndice(projetoDir, body) {
      fs.writeFileSync(arquivoIndice(projetoDir), String(body ?? ''), { mode: 0o600 });
      emitirAlteracao({ kind: 'index' });
    },
    // porta de apps/daemon/src/memory.ts:621 — corpo ativo do system prompt.
    comporCorpo(projetoDir) {
      const config = this.lerConfiguracao(projetoDir);
      if (!config.enabled) return '';
      const entries = lerEntradas(projetoDir);
      if (!entries.length) return '';
      const index = this.lerIndice(projetoDir);
      const ativos = new Set();
      for (const line of index.split(/\r?\n/)) {
        const match = INDEX_LINK_RE.exec(line);
        if (!match) continue;
        const target = match[2] || '';
        if (!target.endsWith('.md')) continue;
        const id = target.slice(0, -3);
        if (/^[a-z0-9_]+$/.test(id)) ativos.add(id);
      }
      const agrupadas = new Map();
      for (const entry of entries) {
        if (!ativos.has(entry.id)) continue;
        const grupo = agrupadas.get(entry.type) || [];
        grupo.push(entry);
        agrupadas.set(entry.type, grupo);
      }
      const partes = [];
      for (const type of TIPOS_MEMORIA) {
        if (type === 'profile' && config.profileEnabled === false) continue;
        const grupo = agrupadas.get(type);
        if (!grupo?.length) continue;
        if (type === 'profile') {
          partes.push('### Profile');
          for (const entry of grupo) {
            for (const line of entry.body.trim().split(/\r?\n/)) {
              if (line.trim()) partes.push(line.trimEnd());
            }
          }
          partes.push('');
          continue;
        }
        if (type === 'rule') partes.push('### Verified rules');
        else partes.push(`### ${type[0].toUpperCase()}${type.slice(1)}`);
        for (const entry of grupo) {
          partes.push(`- **${entry.name}** — ${entry.description || '(no description)'}`);
          const body = entry.body.trim().split(/\r?\n/).map(line => `  ${line}`).join('\n');
          if (body) partes.push(body);
        }
        partes.push('');
      }
      return partes.join('\n').trim();
    },
    // porta de apps/daemon/src/memory-extractions.ts:92,134,158.
    // porta de memory-extractions.ts:92,158 — tentativa assíncrona por corrida e atualização de fase.
    async extrairPosCorrida(projetoDir, corrida) {
      const origem = capturarOrigem(corrida.extractionOrigin);
      const id = crypto.randomUUID();
      const registro = {
        id,
        kind: 'post-run',
        startedAt: Date.now(),
        phase: 'running',
        userMessagePreview: limparTexto(corrida.briefing, 120),
        ...(origem ? { extractionOrigin: origem } : {}),
      };
      const historico = extracoesDoPerfil(projetoDir);
      historico.unshift(registro);
      if (historico.length > 20) historico.length = 20;
      gravarExtracoes(projetoDir);
      const concluir = atualizacao => {
        Object.assign(registro, atualizacao, { finishedAt: Date.now() });
        gravarExtracoes(projetoDir);
      };
      const contexto = {
        projetoId: corrida.projetoId,
        corridaId: corrida.id,
        sessao: corrida.sessao,
        briefing: corrida.briefing || '',
        rodadas: corrida.rodadas || [],
        somentePerfil: true,
        naoEnviarAOutrosPerfis: true,
        ...(origem ? { extractionOrigin: origem } : {}),
      };
      try {
        let candidatos = null;
        if (typeof extrair === 'function') {
          registro.provider = extrair.provider || 'harness';
          gravarExtracoes(projetoDir);
          candidatos = await extrair(contexto);
        }
        if (candidatos == null && typeof llm === 'function') {
          registro.provider = llm.provider || 'llm-injetável';
          candidatos = await llm({ tarefa: 'extract_project_memory', ...contexto });
        }
        gravarExtracoes(projetoDir);
        if (!Array.isArray(candidatos)) {
          concluir({ phase: 'skipped', reason: 'no_extractor' });
          return { added: 0, skipped: 'no_extractor' };
        }
        let added = 0;
        const writtenIds = [];
        for (const candidate of candidatos.slice(0, 20)) {
          const item = typeof verificar === 'function'
            ? await verificar({ ...candidate, ...contexto })
            : candidate;
          if (item?.aprovado === false || !textoSeguro(item?.texto)) continue;
          const result = this.adicionar(projetoDir, item);
          if (result.added) {
            added++;
            writtenIds.push(this.ler(projetoDir).items.at(-1).id);
          }
        }
        concluir({ phase: 'success', writtenCount: added, writtenIds });
        return { added };
      } catch (error) {
        concluir({
          phase: 'failed',
          error: limparTexto(error?.message ?? error, 240),
        });
        return { added: 0, failed: true };
      }
    },
    // porta de memory-extractions.ts:209 — cópia mais recente primeiro.
    listarExtracoes(projetoDir) {
      return extracoesDoPerfil(projetoDir)
        .map(item => JSON.parse(JSON.stringify(item)));
    },
    // porta de memory-extractions.ts:160 — registro síncrono do extrator heurístico.
    registrarExtracaoHeuristica(projetoDir, { userMessage, writtenCount, writtenIds } = {}) {
      const written = Number.isFinite(writtenCount)
        ? Math.max(0, Math.floor(writtenCount))
        : 0;
      const ids = Array.isArray(writtenIds) ? writtenIds.slice(0, 12) : [];
      const now = Date.now();
      const registro = {
        id: crypto.randomUUID(),
        kind: 'heuristic',
        startedAt: now,
        finishedAt: now,
        phase: written > 0 ? 'success' : 'skipped',
        userMessagePreview: limparTexto(userMessage, 120),
        writtenCount: written,
        writtenIds: ids,
        ...(written === 0 ? { reason: 'no-match' } : {}),
      };
      const historico = extracoesDoPerfil(projetoDir);
      historico.unshift(registro);
      if (historico.length > 20) historico.length = 20;
      gravarExtracoes(projetoDir);
      return registro.id;
    },
    // porta de memory-extractions.ts:218 — remoção individual idempotente.
    removerExtracao(projetoDir, id) {
      const historico = extracoesDoPerfil(projetoDir);
      const index = historico.findIndex(item => item.id === id);
      if (index < 0) return 0;
      historico.splice(index, 1);
      gravarExtracoes(projetoDir);
      return 1;
    },
    // porta de memory-extractions.ts:235 — limpeza total do histórico.
    limparExtracoes(projetoDir) {
      const historico = extracoesDoPerfil(projetoDir);
      const count = historico.length;
      historico.length = 0;
      gravarExtracoes(projetoDir);
      return count;
    },
    // Validação local de item do Estúdio; não é a enforceVerify do OD.
    async verificar(projetoDir, item) {
      if (!textoSeguro(item?.texto)) return { aprovado: false, motivo: 'formato' };
      if (typeof verificar === 'function') {
        return verificar({
          item,
          projetoId: path.basename(validarRaiz(projetoDir)),
          somentePerfil: true,
        });
      }
      return { aprovado: true, texto: item.texto.trim(), tags: item.tags || [] };
    },
    // porta de apps/daemon/src/memory-verify.ts:161 — histórico isolado no perfil.
    registrarVerificacao(resultado, meta = {}) {
      if (resultado.status === 'skipped') return null;
      const registro = {
        ...resultado,
        id: crypto.randomUUID(),
        at: Date.now(),
        ...(meta.runId ? { runId: meta.runId } : {}),
        ...(meta.projectId !== undefined ? { projectId: meta.projectId } : {}),
      };
      verificacoes.unshift(registro);
      if (verificacoes.length > 20) verificacoes.length = 20;
      return registro;
    },
    listarVerificacoes() {
      return verificacoes.map(item => ({ ...item }));
    },
    removerVerificacao(id) {
      const index = verificacoes.findIndex(item => item.id === id);
      if (index < 0) return 0;
      verificacoes.splice(index, 1);
      return 1;
    },
    limparVerificacoes() {
      const count = verificacoes.length;
      verificacoes.length = 0;
      return count;
    },
    // porta de apps/daemon/src/memory-llm.ts:1213,1453 — gates de config, dedupe só após sucesso.
    async extrairComLLM(projetoDir, turno, { conversationId, extractionOrigin } = {}) {
      const origem = capturarOrigem(extractionOrigin);
      const userMessage = String(turno?.userMessage || '');
      const assistantMessage = String(turno?.assistantMessage || '');
      const cfg = this.lerConfiguracao(projetoDir);
      const pulo = reason => {
        this.registrarPuloExtracao(projetoDir, { userMessage, reason, extractionOrigin: origem });
        return [];
      };
      if (!cfg.enabled) return pulo('memory-disabled');
      // porta de memory-llm.ts:1236 — extração de chat é opt-in (memory-extraction-default-off).
      if (!cfg.chatExtractionEnabled) return [];
      if (userMessage.trim().length === 0) return pulo('empty-message');
      const key = conversationId
        ? `${validarRaiz(projetoDir)}\0${conversationId}\0${HASH(userMessage + '\0' + assistantMessage)}`
        : null;
      if (key && turnosLLM.has(key)) return [];
      // O "provider" da Koema é o llm injetado; sem ele, o mesmo skip 'no-provider' do OD.
      if (typeof llm !== 'function') return pulo('no-provider');
      // porta de memory-llm.ts:1272-1296 — pickProvider antes de abrir a tentativa; null vira skip 'no-provider'.
      const provedor = typeof llm.provedor === 'function' ? await llm.provedor(cfg) : undefined;
      if (provedor === null) return pulo('no-provider');
      const tentativa = this.iniciarExtracao(projetoDir, { userMessage, extractionOrigin: origem });
      if (provedor) {
        this.atualizarExtracao(projetoDir, tentativa, {
          provider: { kind: provedor.kind, model: provedor.model, credentialSource: provedor.credentialSource },
        });
      }
      let memoriaAtual = '';
      try {
        memoriaAtual = this.comporCorpo(projetoDir);
      } catch {
        // Store novo — segue com contexto vazio (memory-llm.ts:1305).
      }
      try {
        const result = await llm({
          configuracao: cfg,
          ...(provedor ? { provedor } : {}),
          memoriaAtual,
          tarefa: 'extract_memory',
          userMessage,
          assistantMessage,
          secaoResposta: `## Assistant reply\n${assistantMessage}`,
          projetoId: path.basename(validarRaiz(projetoDir)),
          somentePerfil: true,
          ...(origem ? { extractionOrigin: origem } : {}),
        });
        if (key) turnosLLM.add(key);
        const items = Array.isArray(result) ? result : result?.entries;
        const propostos = Array.isArray(items) ? items : [];
        // porta de memory-llm.ts:1360 — markProposed antes da gravação.
        this.atualizarExtracao(projetoDir, tentativa, { proposedCount: propostos.length });
        const escritos = [];
        const writtenIds = [];
        for (const item of propostos) {
          const name = typeof item?.name === 'string' ? item.name.trim().slice(0, 80) : '';
          const description = typeof item?.description === 'string'
            ? item.description.trim().slice(0, 200)
            : '';
          const body = typeof item?.body === 'string' ? item.body.trim() : '';
          if (item?.aprovado === false || !validarTipo(item?.type)) continue;
          if (!textoSeguro(name) || !textoSeguro(body)) continue;
          const conhecida = lerEntradas(projetoDir).some(entry =>
            entry.type === item.type
            && entry.name.toLocaleLowerCase().trim() === name.toLocaleLowerCase());
          if (conhecida) continue;
          const entrada = this.salvarEntrada(projetoDir, {
            type: item.type,
            name,
            description,
            body,
          }, { source: 'llm', silent: true });
          escritos.push(entrada);
          writtenIds.push(entrada.id);
        }
        this.atualizarExtracao(projetoDir, tentativa, {
          phase: 'success',
          writtenCount: escritos.length,
          writtenIds,
        });
        return escritos;
      } catch (error) {
        this.atualizarExtracao(projetoDir, tentativa, { phase: 'failed', error: error?.message ?? error });
        return [];
      }
    },
    // porta de apps/daemon/src/memory-cleanup.ts:61 — limpeza escopada ao projeto.
    limpar(projetoDir, { antesDe = null, ids = null } = {}) {
      const data = ler(projetoDir), apagar = new Set(ids || []), cutoff = antesDe ? Date.parse(antesDe) : null;
      const prev = data.items.length;
      // Só sai o que foi pedido: ids listados e, se houver data, o que é anterior a ela. Sem data, nada mais é apagado
      // (antes, cutoff = Infinity apagava a memória inteira ao pedir só alguns ids — auditor hostil, 10/12/2026).
      // Sem ids e sem data = limpar tudo (pedido explícito de "limpar"); com filtro, só o filtrado sai.
      const semFiltro = !ids && cutoff === null;
      data.items = semFiltro ? [] : data.items.filter(i => !apagar.has(i.id) && !(cutoff !== null && Date.parse(i.criada) < cutoff));
      gravar(projetoDir, data); return { removidos: prev - data.items.length, restantes: data.items.length };
    },
    // porta de apps/daemon/src/memory-extractions.ts:64,92,100,149,158 — ciclo de vida
    // de uma extração (start/markProvider/markProposed/markSuccess/markFailed) no perfil.
    iniciarExtracao(projetoDir, { userMessage, kind = 'llm', extractionOrigin } = {}) {
      const origem = capturarOrigem(extractionOrigin);
      const registro = {
        id: crypto.randomUUID(),
        kind,
        startedAt: Date.now(),
        phase: 'running',
        userMessagePreview: limparTexto(userMessage, 120),
        ...(origem ? { extractionOrigin: origem } : {}),
      };
      const historico = extracoesDoPerfil(projetoDir);
      historico.unshift(registro);
      if (historico.length > 20) historico.length = 20;
      // Cada ponto em que o OD emite 'extraction' grava o arquivo do perfil.
      gravarExtracoes(projetoDir);
      return registro.id;
    },
    // porta de memory-extractions.ts:110,181,188,198 — markProvider/markProposed/markSuccess/markFailed.
    atualizarExtracao(projetoDir, id, patch = {}) {
      const registro = extracoesDoPerfil(projetoDir).find(item => item.id === id);
      if (!registro) return;
      Object.assign(registro, patch);
      if (patch.phase === 'success') {
        registro.writtenIds = Array.isArray(patch.writtenIds) ? patch.writtenIds.slice(0, 12) : [];
      }
      if (patch.phase === 'failed') registro.error = limparErro(patch.error ?? 'unknown error');
      if (patch.phase && patch.phase !== 'running') registro.finishedAt = Date.now();
      gravarExtracoes(projetoDir);
    },
    // porta de apps/daemon/src/memory-extractions.ts:92 — recordSkip.
    registrarPuloExtracao(projetoDir, { userMessage, reason, kind = 'llm', extractionOrigin } = {}) {
      const origem = capturarOrigem(extractionOrigin);
      const now = Date.now();
      const registro = {
        id: crypto.randomUUID(),
        kind,
        startedAt: now,
        finishedAt: now,
        phase: 'skipped',
        reason,
        userMessagePreview: limparTexto(userMessage, 120),
        ...(origem ? { extractionOrigin: origem } : {}),
      };
      const historico = extracoesDoPerfil(projetoDir);
      historico.unshift(registro);
      if (historico.length > 20) historico.length = 20;
      gravarExtracoes(projetoDir);
      return registro.id;
    },
    // porta de apps/daemon/src/memory-llm.ts:1489 — evento 'extract' em lote.
    notificarExtracao(evento) {
      emitirAlteracao({ kind: 'extract', ...evento });
    },
    // porta de apps/daemon/src/memory-connectors.ts:1268 — sugestões revisáveis.
    sugerirDeConectores(projetoDir, opcoes = {}) {
      return suggestMemoryFromConnectors(validarRaiz(projetoDir), { ...opcoes, memoria: this });
    },
    // porta de apps/daemon/src/memory-connectors.ts:1317 — grava memória vinda de conector.
    extrairDeConectores(projetoDir, opcoes = {}) {
      return extractMemoryFromConnectors(validarRaiz(projetoDir), { ...opcoes, memoria: this });
    },
    // Adaptador do store local para quem só precisa ler/gravar o perfil.
    conectorLocal(projetoDir) {
      return Object.freeze({
        tipo: 'perfil-local',
        listar: consulta => this.ler(projetoDir, consulta),
        adicionar: item => this.adicionar(projetoDir, item),
        limpar: opcoes => this.limpar(projetoDir, opcoes),
      });
    },
  };
}

