// Fila durável de entrada e saída no canal (onda 18, linha "Filas duráveis de entrada e saída no canal").
// Append-only em disco com índice JSON; reentrega após queda; idempotência por chave do dono; estado visível na tela.
// Canal = qualquer superfície que troca mensagem (WhatsApp, Telegram, Slack, gateway); a fila não sabe do protocolo,
// só guarda { direcao, canal, chave, payload, tentativa }. O consumidor (inbox, sala, futuro telegram) decide o que fazer.
// Nada aqui envia: só registra, marca e devolve o próximo item a tentar. O envio real continua no módulo do canal.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DIA = 86_400_000;
const MAX_TENTATIVAS = 5;
const BACKOFF_MS = [0, 5_000, 30_000, 300_000, 900_000]; // 0, 5s, 30s, 5min, 15min
const VALIDADE_MS = 7 * DIA; // item sem sucesso em 7 dias vira falha definitiva

export const DIRECOES = new Set(['entrada', 'saida']);

// ── Formato em disco ────────────────────────────────────────────────────────────────────────────────────────────────
// <dir>/fila.jsonl         append-only, uma linha JSON por evento (criado, marcado, reenviado).
// <dir>/indice.json        estado atual por chave: { chave, id, direcao, canal, criado_em, tentativas, ultimo_erro,
//                           proximo_em, situacao, payload_sha, resumo }. Escrito atomicamente (tmp + rename).
// <dir>/payloads/<id>.json corpo da mensagem (texto, anexos, metadados do canal). Separado para manter o índice leve.
// Permissões: dir 700, arquivos 600. Segredo nunca entra no payload (o dono passa referência ou cofre).

const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const idNovo = () => crypto.randomBytes(8).toString('hex');
const agoraMs = () => Date.now();
const recusa = (erro, status = 422) => ({ ok: false, status, erro });

export function validarItem({ direcao, canal, chave, payload, resumo }) {
  if (!DIRECOES.has(direcao)) return recusa('direcao precisa ser "entrada" ou "saida"');
  if (typeof canal !== 'string' || !canal.trim()) return recusa('canal obrigatório');
  if (typeof chave !== 'string' || !chave.trim()) return recusa('chave obrigatória (idempotência)');
  if (payload == null) return recusa('payload obrigatório');
  if (typeof resumo !== 'string' || !resumo.trim()) return recusa('resumo obrigatório (o que aparece na tela)');
  return { ok: true };
}

// ── Persistência ────────────────────────────────────────────────────────────────────────────────────────────────────
export function carregarIndice(dir) {
  const arq = path.join(dir, 'indice.json');
  try {
    const d = JSON.parse(fs.readFileSync(arq, 'utf8'));
    return d && typeof d === 'object' ? d : {};
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e; // índice corrompido não vira "vazio": há itens pendentes dentro dele
  }
}

export function salvarIndice(dir, indice) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const arq = path.join(dir, 'indice.json');
  fs.writeFileSync(`${arq}.tmp`, JSON.stringify(indice), { mode: 0o600 });
  fs.renameSync(`${arq}.tmp`, arq);
}

export function appendEvento(dir, evento) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.appendFileSync(path.join(dir, 'fila.jsonl'), `${JSON.stringify(evento)}\n`, { mode: 0o600 });
}

export function salvarPayload(dir, id, payload) {
  const p = path.join(dir, 'payloads');
  fs.mkdirSync(p, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(p, `${id}.json`), JSON.stringify(payload), { mode: 0o600 });
}

export function lerPayload(dir, id) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'payloads', `${id}.json`), 'utf8')); }
  catch (e) { return e.code === 'ENOENT' ? null : (() => { throw e; })(); }
}

// ── Operações ───────────────────────────────────────────────────────────────────────────────────────────────────────
// Enfileirar: idempotente por (canal, chave). Se já existe item com a mesma chave (em qualquer situação), devolve o existente
// sem duplicar. Chave diferente = novo item. Payload igual não é requisito: a chave é que manda.
export function enfileirar(dir, { direcao, canal, chave, payload, resumo }, agora = agoraMs()) {
  const v = validarItem({ direcao, canal, chave, payload, resumo });
  if (!v.ok) return v;
  const indice = carregarIndice(dir);
  const existente = indice[chave];
  if (existente) { // D1030: a chave manda em qualquer situação: enviado/incerto/falha não viram item novo (falha volta por "reenviar")
    return { ok: true, status: 200, id: existente.id, chave, situacao: existente.situacao, duplicado: true,
      criado_em: existente.criado_em, tentativas: existente.tentativas };
  }
  const id = idNovo();
  const item = { chave, id, direcao, canal: canal.trim(), criado_em: agora, tentativas: 0, ultimo_erro: null,
    proximo_em: agora, situacao: 'pendente', payload_sha: sha(JSON.stringify(payload)), resumo: resumo.trim().slice(0, 200) };
  indice[chave] = item;
  salvarPayload(dir, id, payload);
  appendEvento(dir, { ts: agora, tipo: 'criado', id, chave, direcao, canal: item.canal, payload_sha: item.payload_sha });
  salvarIndice(dir, indice);
  return { ok: true, status: 201, id, chave, situacao: 'pendente', criado_em: agora, tentativas: 0 };
}

// Próximo a tentar: menor `proximo_em` entre pendentes, dentro da validade e abaixo do teto de tentativas.
// Marca como "enviando" (com `enviando_desde`) ANTES de devolver. D1030 · se o consumidor cair no meio:
// - ENTRADA (processar o que chegou): passado o prazo, volta a ser entregue (pelo menos uma vez; o consumidor desduplica pela chave);
// - SAÍDA (mandar para fora): nunca volta sozinha. Passado o prazo vira "incerto": pode ter saído ou não, e só o dono decide
//   reenviar (no máximo uma vez). Assim nenhuma mensagem sai duas vezes e nenhuma some: a incerta fica à vista.
export const PRAZO_ENVIANDO_MS = 60_000;
export function proximo(dir, { canal, direcao, limite = 10, agora = agoraMs() } = {}) {
  const indice = carregarIndice(dir);
  let mudou = false;
  for (const i of Object.values(indice)) if (i.situacao === 'enviando' && i.direcao === 'saida' && agora - (i.enviando_desde ?? 0) >= PRAZO_ENVIANDO_MS) {
    i.situacao = 'incerto'; i.ultimo_erro = 'envio incerto: o processo parou durante o envio; confira no destino antes de reenviar'; mudou = true;
    appendEvento(dir, { ts: agora, tipo: 'incerto', id: i.id, chave: i.chave });
  }
  const livre = (i) => i.situacao === 'pendente' || (i.situacao === 'enviando' && i.direcao === 'entrada' && agora - (i.enviando_desde ?? 0) >= PRAZO_ENVIANDO_MS);
  const candidatos = Object.values(indice)
    .filter(livre)
    .filter((i) => (!canal || i.canal === canal) && (!direcao || i.direcao === direcao))
    .filter((i) => i.tentativas < MAX_TENTATIVAS && agora - i.criado_em < VALIDADE_MS)
    .filter((i) => i.proximo_em <= agora)
    .sort((a, b) => a.proximo_em - b.proximo_em)
    .slice(0, limite);
  if (mudou && !candidatos.length) salvarIndice(dir, indice);
  const itens = [];
  for (const c of candidatos) {
    c.situacao = 'enviando'; c.enviando_desde = agora;
    appendEvento(dir, { ts: agora, tipo: 'marcado', id: c.id, chave: c.chave, tentativa: c.tentativas });
    itens.push({ ...c, payload: lerPayload(dir, c.id) });
  }
  if (itens.length) salvarIndice(dir, indice);
  return { ok: true, status: 200, itens };
}

// Confirmar sucesso: marca "enviado" e tira da fila ativa. Falha: incrementa tentativa, grava erro, calcula backoff.
// Após MAX_TENTATIVAS ou VALIDADE_MS: vira "falha" (visível na tela, botão Reenviar reset).
export function confirmar(dir, { id, chave, ok, erro }, agora = agoraMs()) {
  if (typeof id !== 'string' || typeof chave !== 'string') return recusa('id e chave obrigatórios');
  const indice = carregarIndice(dir);
  const item = indice[chave];
  if (!item || item.id !== id) return recusa('item não encontrado', 404);
  if (item.situacao !== 'enviando' && item.situacao !== 'incerto') return recusa(`só se confirma item em envio; este está "${item.situacao}"`, 409); // D1030: confirmação repetida não reabre
  if (ok === true) {
    item.situacao = 'enviado';
    appendEvento(dir, { ts: agora, tipo: 'enviado', id, chave, tentativas: item.tentativas });
    salvarIndice(dir, indice);
    return { ok: true, status: 200, id, chave, situacao: 'enviado' };
  }
  item.tentativas += 1;
  item.ultimo_erro = String(erro || 'sem detalhe').slice(0, 300);
  const expirou = agora - item.criado_em >= VALIDADE_MS || item.tentativas >= MAX_TENTATIVAS;
  if (expirou) {
    item.situacao = 'falha';
    item.proximo_em = null;
    appendEvento(dir, { ts: agora, tipo: 'falha', id, chave, tentativas: item.tentativas, erro: item.ultimo_erro });
  } else {
    item.situacao = 'pendente';
    const backoff = BACKOFF_MS[Math.min(item.tentativas, BACKOFF_MS.length - 1)];
    item.proximo_em = agora + backoff;
    appendEvento(dir, { ts: agora, tipo: 'reattempt', id, chave, tentativa: item.tentativas, proximo_em: item.proximo_em, erro: item.ultimo_erro });
  }
  salvarIndice(dir, indice);
  return { ok: true, status: 200, id, chave, situacao: item.situacao, tentativas: item.tentativas, proximo_em: item.proximo_em };
}

// Reenviar manual: reset de tentativas e situação para "pendente", novo `proximo_em` imediato. Só em "falha" ou "incerto" (decisão do dono).
export function reenviar(dir, { chave }, agora = agoraMs()) {
  if (typeof chave !== 'string') return recusa('chave obrigatória');
  const indice = carregarIndice(dir);
  const item = indice[chave];
  if (!item) return recusa('item não encontrado', 404);
  if (item.situacao !== 'falha' && item.situacao !== 'incerto') return recusa(`só dá para reenviar item em "falha" ou "incerto"; este está "${item.situacao}"`, 409);
  item.tentativas = 0;
  item.ultimo_erro = null;
  item.situacao = 'pendente';
  item.proximo_em = agora;
  appendEvento(dir, { ts: agora, tipo: 'reenviado', id: item.id, chave });
  salvarIndice(dir, indice);
  return { ok: true, status: 200, id: item.id, chave, situacao: 'pendente' };
}

// Estado para a tela: contagens por situação + lista de pendentes e falhas (com resumo, canal, tempo).
export function estado(dir, { limite = 50, agora = agoraMs() } = {}) {
  const indice = carregarIndice(dir);
  const todos = Object.values(indice);
  const contagem = { pendente: 0, enviando: 0, enviado: 0, falha: 0, incerto: 0, total: todos.length };
  for (const i of todos) if (Object.hasOwn(contagem, i.situacao)) contagem[i.situacao]++;
  const ordena = (a, b) => (b.criado_em || 0) - (a.criado_em || 0);
  const pendentes = todos.filter((i) => i.situacao === 'pendente' || i.situacao === 'enviando').sort(ordena).slice(0, limite)
    .map(({ id, chave, direcao, canal, criado_em, tentativas, proximo_em, resumo }) => ({ id, chave, direcao, canal, criado_em, tentativas, proximo_em, resumo }));
  const falhas = todos.filter((i) => i.situacao === 'falha' || i.situacao === 'incerto').sort(ordena).slice(0, limite)
    .map(({ id, chave, direcao, canal, criado_em, tentativas, ultimo_erro, resumo, situacao }) => ({ id, chave, direcao, canal, criado_em, tentativas, ultimo_erro, resumo, situacao }));
  return { ok: true, status: 200, contagem, pendentes, falhas, agora };
}

// Limpeza: remove enviados e falhas mais antigos que `dias`. Retorna quantos foram removidos.
export function limpar(dir, { dias = 30, agora = agoraMs() } = {}) {
  const corte = agora - dias * DIA;
  const indice = carregarIndice(dir);
  let n = 0;
  for (const [chave, item] of Object.entries(indice)) {
    if ((item.situacao === 'enviado' || item.situacao === 'falha' || item.situacao === 'incerto') && item.criado_em < corte) {
      delete indice[chave];
      try { fs.unlinkSync(path.join(dir, 'payloads', `${item.id}.json`)); } catch {}
      n++;
    }
  }
  if (n) salvarIndice(dir, indice);
  return { ok: true, status: 200, removidos: n };
}

// ── Montagem para a ponte ───────────────────────────────────────────────────────────────────────────────────────────
export function criarFilaCanal({ dir = path.join(process.env.HOME || '/tmp', '.local/share/koema-fila-canal') } = {}) {
  return {
    enfileirar: (c, agora) => enfileirar(dir, c, agora),
    proximo: (c, agora) => proximo(dir, c, agora),
    confirmar: (c, agora) => confirmar(dir, c, agora),
    reenviar: (c, agora) => reenviar(dir, c, agora),
    estado: (c, agora) => estado(dir, c, agora),
    limpar: (c, agora) => limpar(dir, c, agora),
  };
}