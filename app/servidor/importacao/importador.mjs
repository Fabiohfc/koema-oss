// Importador de sessões externas: Claude Code (~/.claude/projects/*.jsonl) e Codex (~/.codex/sessions/*.json)
// Modo só leitura: não modifica os arquivos originais.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { lerRegistroAgente } from './registros_agentes.mjs';

const HOME = os.homedir();

/** Lê os .jsonl de ~/.claude/projects/ (na raiz e um nível abaixo, que é onde o Claude Code guarda: projects/<projeto>/<id>.jsonl) e devolve
 *  [{origem, id, em, mensagens: [{role, content}]}]. Aceita o formato do Claude Code ({type:'user'|'assistant', message:{content}}) e o simples
 *  ({role, content}). Onda 18f (C9): só texto; blocos de ferramenta e de raciocínio ficam de fora. */
const textoDe = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n') : '');
export function lerClaudeCode(baseDir = null) {
  const dir = baseDir || path.join(HOME, '.claude', 'projects');
  if (!fs.existsSync(dir)) return [];
  const arquivos = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isFile() && e.name.endsWith('.jsonl')) arquivos.push(path.join(dir, e.name));
    else if (e.isDirectory()) for (const f of (() => { try { return fs.readdirSync(path.join(dir, e.name)); } catch { return []; } })()) if (f.endsWith('.jsonl')) arquivos.push(path.join(dir, e.name, f));
  }
  const sessoes = [];
  for (const arq of arquivos) {
    let linhas; try { linhas = fs.readFileSync(arq, 'utf-8').split('\n').filter(l => l.trim()); } catch { continue; }
    for (const linha of linhas) {
      let evento;
      try { evento = JSON.parse(linha); } catch { continue; }
      const papel = evento.message?.role || evento.role || evento.type;
      if (papel !== 'user' && papel !== 'assistant') continue;
      const sid = evento.sessionId || evento.session_id || evento.sessao || path.basename(arq, '.jsonl');
      const ts = evento.timestamp || evento.em || Date.now();
      const content = textoDe(evento.message ? evento.message.content : evento.content).trim();
      if (!content) continue;
      let s = sessoes.find(x => x.id === sid);
      if (!s) { s = { origem: 'claude-code', id: sid, em: ts, mensagens: [] }; sessoes.push(s); }
      s.mensagens.push({ role: papel, content });
    }
  }
  return sessoes;
}

export function lerCodex(baseDir = null) {
  const dir = baseDir || path.join(HOME, '.codex', 'sessions');
  if (!fs.existsSync(dir)) return [];
  const arquivos = [];
  const procurar = pasta => {
    let entradas; try { entradas = fs.readdirSync(pasta, { withFileTypes: true }); } catch { return; }
    for (const entrada of entradas) {
      if (arquivos.length >= 2000) return;
      const caminho = path.join(pasta, entrada.name);
      if (entrada.isDirectory()) procurar(caminho);
      else if (entrada.isFile() && /\.jsonl?$/.test(entrada.name)) arquivos.push(caminho);
    }
  };
  procurar(dir);
  const sessoes = [];
  for (const arq of arquivos) {
    if (arq.endsWith('.jsonl')) {
      const registro = lerRegistroAgente(arq);
      if (!registro.motivo && !registro.ignoradas) sessoes.push({ origem: 'codex', id: registro.id, em: registro.em, mensagens: registro.mensagens });
      continue;
    }
    let dados;
    try { dados = JSON.parse(fs.readFileSync(arq, 'utf-8')); } catch { continue; }
    const arr = Array.isArray(dados) ? dados : [dados];
    for (const item of arr) {
      const sid = item.id || item.session_id || path.basename(arq, '.json');
      const ts = item.created_at || item.timestamp || Date.now();
      const msgs = Array.isArray(item.messages) ? item.messages : [];
      sessoes.push({ origem: 'codex', id: sid, em: ts, mensagens: msgs.filter(m => ['user', 'assistant'].includes(m.role)).map(m => ({ role: m.role, content: textoDe(m.content) })).filter(m => m.content) });
    }
  }
  return sessoes;
}

/** Normaliza uma sessão externa para eventos do harness e injeta no harness. */
export function importarParaHarness(harness, sessaoExterna) {
  const { origem, id, em, mensagens } = sessaoExterna;
  if (!mensagens.length) return null;
  // Idempotência: procura sessão que já tem o metadado ui.importada com mesma origem+id_original
  for (const s of harness.sessoes()) {
    const eventos = harness.logDe(s.sessao).eventos();
    const meta = eventos.find(e => e.type === 'ui.importada');
    if (meta && meta.payload?.origem === origem && meta.payload?.id_original === id) {
      return { sessao: s.sessao, ja_estava: true };
    }
  }
  const nova = harness.novaSessao();
  const sessaoId = nova.sessao;
  const log = harness.logDe(sessaoId);
  // Grava metadado de importação
  log.acrescenta('ui.importada', { origem, id_original: id, em }, { origem: 'importador' });
  // Converte mensagens para eventos do harness
  let turno = 0;
  let aberto = false, respondeu = false;
  const fechar = () => { if (aberto) log.acrescenta('turn.end', { reason: respondeu ? 'completed' : 'interrupted', importado: true }, { turno, origem: 'importador' }); aberto = false; respondeu = false; };
  for (const mensagem of mensagens) {
    if (!['user', 'assistant'].includes(mensagem.role)) continue;
    if (mensagem.role === 'user') {
      fechar(); turno++; aberto = true;
      log.acrescenta('turn.start', { modo: 'leitura', importado: true }, { turno, origem: 'importador' });
      log.acrescenta('message.user', { text: mensagem.content }, { turno, origem: 'importador' });
    } else {
      if (!aberto) { turno++; aberto = true; log.acrescenta('turn.start', { modo: 'leitura', importado: true }, { turno, origem: 'importador' }); }
      log.acrescenta('message.end', { text: mensagem.content, tool_calls: [] }, { turno, origem: 'importador' });
      respondeu = true;
    }
  }
  fechar();
  return { sessao: sessaoId, ja_estava: false };
}
