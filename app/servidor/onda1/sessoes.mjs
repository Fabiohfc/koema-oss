// Onda 1 · Conversa: sessões salvas em disco (F03), histórico antigo do brain (F29) e fontes de cada resposta (F28).
// Leitura por rota; `salvar` existe e é testada, mas só entra em rota quando a líder ligar (é escrita em pasta própria).
import fs from 'node:fs';
import path from 'node:path';
import { limpa as limpaPadrao, tenta, cauda, Recusa } from './comum.mjs';

const ID = /^[A-Za-z0-9][\w.-]{0,79}$/; // sem barra; não começa com ponto
const lerJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const titulo = (msgs, limpa) => limpa(String(msgs.find((m) => m?.role === 'user')?.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)) || '(sem pergunta)';

// fontes = { pasta: sessões da v2 (um JSON por sessão), legado: api_sessions.json do brain ({id: [{role, content}]}) }
export function listar({ pasta, legado }, { limpa = limpaPadrao } = {}) {
  const disco = tenta(() => fs.readdirSync(pasta), []).filter((f) => f.endsWith('.json') && ID.test(f.slice(0, -5))).map((f) => {
    const s = tenta(() => lerJson(path.join(pasta, f)), null), msgs = Array.isArray(s?.mensagens) ? s.mensagens : null;
    return msgs && { id: f.slice(0, -5), origem: 'disco', titulo: limpa(String(s.titulo || '').slice(0, 80)) || titulo(msgs, limpa), mensagens: msgs.length, atualizado: Number(s.atualizado) || tenta(() => fs.statSync(path.join(pasta, f)).mtimeMs, null) };
  }).filter(Boolean).sort((a, b) => (b.atualizado || 0) - (a.atualizado || 0));
  const bruto = legado ? tenta(() => lerJson(legado), null) : null;
  const antigas = bruto && typeof bruto === 'object' ? Object.entries(bruto).filter(([id, v]) => ID.test(id) && Array.isArray(v))
    .map(([id, v]) => ({ id, origem: 'brain-antigo', titulo: titulo(v, limpa), mensagens: v.length, atualizado: null })) : [];
  return { sessoes: disco, antigas, antigas_de: legado && bruto ? tenta(() => fs.statSync(legado).mtimeMs, null) : null, fontes: { disco: pasta, antigas: bruto ? legado : null } };
}

export function ler({ pasta, legado }, origem, id, { limpa = limpaPadrao } = {}) {
  if (typeof id !== 'string' || !ID.test(id)) throw new Recusa(400, 'id inválido');
  let msgs;
  if (origem === 'disco') msgs = tenta(() => lerJson(path.join(pasta, `${id}.json`)).mensagens, null);
  else if (origem === 'brain-antigo') { const b = tenta(() => lerJson(legado), null); msgs = b && Object.hasOwn(b, id) ? b[id] : null; }
  else throw new Recusa(400, 'origem inválida');
  if (!Array.isArray(msgs)) throw new Recusa(404, 'sessão não encontrada');
  return { id, origem, total: msgs.length, mensagens: msgs.slice(-200).filter((m) => m && typeof m.content === 'string')
    .map((m) => ({ role: m.role === 'user' ? 'user' : m.role === 'assistant' ? 'assistant' : 'outro', content: limpa(m.content.slice(0, 8000)) })) };
}

// D1015: busca de texto nas conversas de antes do harness (pasta da v2 e histórico do brain), só leitura; mesmo corte da busca do harness.
const semAcento = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function buscar({ pasta, legado }, q, { limpa = limpaPadrao } = {}) {
  const termo = semAcento(String(q ?? '').trim());
  if (termo.length < 2 || termo.length > 100) throw new Recusa(400, 'busca: de 2 a 100 letras');
  const { sessoes, antigas } = listar({ pasta, legado }, { limpa }), resultados = [];
  for (const s of [...sessoes, ...antigas]) {
    if (resultados.length >= 30) break;
    const msgs = tenta(() => ler({ pasta, legado }, s.origem, s.id, { limpa }).mensagens, []);
    let n = 0;
    for (const m of msgs) {
      const i = semAcento(m.content).indexOf(termo);
      if (i < 0 || n >= 3 || resultados.length >= 30) continue;
      const de = Math.max(0, i - 20), ate = Math.min(m.content.length, i + termo.length + 100);
      resultados.push({ id: s.id, origem: s.origem, titulo: s.titulo, papel: m.role === 'user' ? 'voce' : 'koema',
        trecho: `${de ? '…' : ''}${m.content.slice(de, ate).replace(/\s+/g, ' ')}${ate < m.content.length ? '…' : ''}` });
      n++;
    }
  }
  return { q: String(q).trim(), resultados, cortado: resultados.length >= 30 };
}

// Escrita em pasta própria (0700/0600), gravação atômica. Sem rota na onda 1.
export function salvar(pasta, sessao) {
  const { id, titulo: t = '', mensagens } = sessao || {};
  if (typeof id !== 'string' || !ID.test(id)) throw new Recusa(400, 'id inválido');
  const ok = Array.isArray(mensagens) && mensagens.length > 0 && mensagens.length <= 400 &&
    mensagens.every((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.length <= 8000);
  if (!ok || typeof t !== 'string') throw new Recusa(400, 'sessão inválida');
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const dado = JSON.stringify({ id, titulo: t.slice(0, 80), atualizado: Date.now(), mensagens: mensagens.map((m) => ({ role: m.role, content: m.content })) });
  const destino = path.join(pasta, `${id}.json`), tmp = `${destino}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, dado, { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, destino);
  return { ok: true, id, bytes: Buffer.byteLength(dado) };
}

// F28 · passos de uma transcrição do Claude Code: que ferramenta, em que alvo, em cada resposta.
const ALVO = ['file_path', 'path', 'pattern', 'url', 'query', 'skill', 'description', 'command', 'prompt'];
export function passos(raizProjetos, id, { limpa = limpaPadrao, bytes = 2 << 20 } = {}) {
  if (typeof id !== 'string' || !/^[0-9a-f][0-9a-f-]{7,63}$/.test(id)) throw new Recusa(400, 'id inválido');
  const arq = tenta(() => fs.readdirSync(raizProjetos), []).map((proj) => path.join(raizProjetos, proj, `${id}.jsonl`)).find((p) => fs.existsSync(p));
  if (!arq) throw new Recusa(404, 'transcrição não encontrada');
  const respostas = [];
  for (const l of cauda(arq, bytes).split('\n').slice(1)) { // 1ª linha da cauda pode vir cortada
    const o = tenta(() => JSON.parse(l), null), c = o?.message?.content;
    if (o?.type !== 'assistant' || !Array.isArray(c)) continue;
    const usos = c.filter((x) => x.type === 'tool_use').map((u) => {
      const chave = ALVO.find((k) => typeof u.input?.[k] === 'string');
      return { ferramenta: String(u.name).slice(0, 80), alvo: chave ? limpa(u.input[chave].replace(/\s+/g, ' ').slice(0, 160)) : null };
    });
    if (usos.length) respostas.push({ ts: Date.parse(o.timestamp) || null, passos: usos });
  }
  const todas = respostas.flatMap((r) => r.passos), porFerramenta = {};
  for (const p of todas) porFerramenta[p.ferramenta] = (porFerramenta[p.ferramenta] || 0) + 1;
  return { id, respostas: respostas.slice(-100), total_passos: todas.length, por_ferramenta: porFerramenta, lido_bytes: Math.min(bytes, fs.statSync(arq).size), fonte: raizProjetos };
}

// F29 · rastros antigos do brain (session_traces.json: lista de {ts, question, tools, sources, success, task_type}).
export function rastros(arquivo, { limpa = limpaPadrao, limite = 200 } = {}) {
  const lista = tenta(() => lerJson(arquivo), null);
  if (!Array.isArray(lista)) return { rastros: null, fonte: null };
  return { total: lista.length, de: tenta(() => fs.statSync(arquivo).mtimeMs, null), fonte: arquivo,
    rastros: lista.slice(-limite).reverse().map((r) => ({ ts: typeof r.ts === 'number' ? (r.ts < 1e11 ? r.ts * 1000 : r.ts) : Date.parse(r.ts) || null, pergunta: limpa(String(r.question ?? '').replace(/\s+/g, ' ').slice(0, 200)),
      tipo: r.task_type ? String(r.task_type).slice(0, 40) : null, ok: Boolean(r.success), ferramentas: Array.isArray(r.tools) ? r.tools.slice(0, 20).map((t) => String(typeof t === 'string' ? t : t?.name ?? '').slice(0, 60)) : [],
      fontes: Array.isArray(r.sources) ? r.sources.length : 0 })) };
}
