import fs from 'node:fs';
import path from 'node:path';
import { ehCredencial, mascarar } from './seguranca_memoria.mjs';

export const TETO_REGISTRO = 16 * 1024 * 1024;
const textoDe = conteudo => typeof conteudo === 'string' ? conteudo : Array.isArray(conteudo)
  ? conteudo.filter(bloco => ['text', 'input_text', 'output_text'].includes(bloco?.type) && typeof bloco.text === 'string').map(bloco => bloco.text).join('\n') : '';

export function lerRegistroAgente(caminho) {
  if (ehCredencial(caminho)) return { mensagens: [], ignoradas: 0, motivo: 'credencial' };
  let info, bruto;
  try {
    info = fs.lstatSync(caminho);
    if (!info.isFile() || info.isSymbolicLink()) return { mensagens: [], ignoradas: 0, motivo: 'não é arquivo regular' };
    if (info.size > TETO_REGISTRO) return { mensagens: [], ignoradas: 0, motivo: 'registro acima do limite; não foi truncado nem importado' };
    bruto = fs.readFileSync(caminho, 'utf8');
  } catch { return { mensagens: [], ignoradas: 0, motivo: 'sem acesso' }; }
  let eventos, ignoradas = 0;
  if (/\.jsonl$/i.test(caminho)) eventos = bruto.split(/\r?\n/).filter(Boolean).flatMap(linha => {
    try { return [JSON.parse(linha)]; } catch { ignoradas++; return []; }
  });
  else {
    try { const dado = JSON.parse(bruto); eventos = Array.isArray(dado) ? dado : Array.isArray(dado.messages) ? dado.messages : [dado]; }
    catch { return { mensagens: [], ignoradas: 1, motivo: 'JSON inválido' }; }
  }
  const temResponseItems = eventos.some(evento => evento.type === 'response_item' && evento.payload?.type === 'message');
  const mensagens = [];
  for (const evento of eventos) {
    let role, content;
    if (evento.type === 'response_item' && evento.payload?.type === 'message') {
      role = evento.payload.role; content = textoDe(evento.payload.content);
    } else if (!temResponseItems && evento.type === 'event_msg' && ['user_message', 'agent_message'].includes(evento.payload?.type)) {
      role = evento.payload.type === 'user_message' ? 'user' : 'assistant'; content = evento.payload.message;
    } else if (['user', 'assistant'].includes(evento.message?.role || evento.role || evento.type)) {
      role = evento.message?.role || evento.role || evento.type; content = textoDe(evento.message?.content ?? evento.content);
    } else if (['user', 'gemini'].includes(evento.type) && evento.content != null) {
      role = evento.type === 'gemini' ? 'assistant' : 'user'; content = textoDe(evento.content);
    } else continue;
    if (!['user', 'assistant'].includes(role) || typeof content !== 'string' || !content.trim()) continue;
    mensagens.push({ role, content: mascarar(content), em: evento.timestamp || null });
  }
  const meta = eventos.find(evento => evento.type === 'session_meta')?.payload;
  return { mensagens, ignoradas, motivo: mensagens.length ? null : 'nenhuma mensagem textual reconhecida',
    id: meta?.id || eventos.find(evento => evento.sessionId)?.sessionId || path.basename(caminho).replace(/\.jsonl?$/i, ''),
    em: meta?.timestamp || eventos.find(evento => evento.timestamp)?.timestamp || info.mtime.toISOString() };
}
