// Inbox do WhatsApp sobre o daemon vivo (:8797), sem o brain (D485, função 1; D265 segue valendo).
// O que faz: lista conversa 1:1 cuja última mensagem não é do Fábio, estaciona, monta o pedido "quer que eu responda?"
// e envia SÓ com confirmação explícita da tela, com o texto exato que foi mostrado, prefixo "Koema aqui:" e registro.
// Nada aqui chama modelo: o rascunho é uma função injetada e nasce desligada.
// Prefixo, limite por hora/dia e trava de grupo continuam valendo também no daemon (servidor.js): aqui é a segunda trava.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { caminhosKoema } from './caminhos_koema.mjs';

export const PREFIXO = 'Koema aqui: ';
const ID_CHAT = /^[\w.-]+@(c\.us|g\.us|lid)$/;
const DIA = 86_400_000;
const VALIDADE_PEDIDO = 15 * 60_000;
const MAX_TEXTO = 4000;
const TOPO_BUSCA = 20; // o `buscar` do daemon devolve no máximo 20 por consulta
// Caminho antigo, só para daemon anterior à D487 (sem a rota `recentes`, responde 404): a lista sai da união de buscas por
// uma letra ou dígito; quando uma busca bate no teto de 20 dentro da janela, a lista sai marcada `parcial`.
const SEMENTES = [...'aeiou0123456789'];

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const recusa = (erro, status = 422) => ({ ok: false, status, erro });
// Onda modelos e entradas (item 2): o daemon fora do ar não vira erro bruto na tela. Vai a frase de recuperação com um código curto; o texto do
// sistema fica em `detalhe`, sem caminho absoluto (o caminho do soquete ou do arquivo de token diz a casa e o nome de quem usa).
export const indisponivel = (e) => { const codigo = `WA-${String(e?.code || e?.status || 'ERRO').replace(/[^A-Za-z0-9_]/g, '').slice(0, 16)}`;
  return { ...recusa(`O WhatsApp não respondeu (${codigo}). Confira se o serviço do WhatsApp está no ar e o celular pareado, e tente de novo.`, 503), codigo,
    detalhe: String(e?.message || 'sem detalhe').replace(/(?:~|\/)[^\s'"`,;:()]+/g, '[caminho]').slice(0, 160) }; };

// Igual ao comPrefixo do daemon: já vindo com o prefixo (qualquer caixa), não duplica.
export function comPrefixo(texto) {
  const corpo = String(texto ?? '').trim().replace(/^(?:koema aqui\s*:\s*)+/i, '');
  return corpo === '' ? '' : PREFIXO + corpo;
}

// Heurística barata herdada do brain (gateway_bridge.py:788): só ordena a lista, não decide nada.
export const parecePedirResposta = (texto) => /\?|\b(pode|consegue|voc[êe]|vc|preciso|quando|como|onde|quanto|por\s*que|porque|d[úu]vida|confirma|me\s+(manda|avisa|responde|fala|diz|ajuda))\b/i.test(texto || '');

// ── Política por contato/canal (C11 · onda 18): três níveis + fila de pedidos de acesso ────────────────────────────
// Níveis: "ignorar" (silencia), "falar" (resposta só com prévia/OK = leitura), "acao" (pedido vira cartão de aprovação).
// Compatibilidade: os valores antigos "perguntar"/"nunca" são normalizados para "falar"/"ignorar" na leitura.
// Estrutura: { padrao: Nivel, contatos: { "<canal:endereco>": Nivel }, acessos: [PedidoAcesso], canais: { telegram?: Nivel, ... } }
const NIVEIS = new Set(['ignorar', 'falar', 'acao']);
const CANAIS_SUPORTADOS = new Set(['whatsapp', 'telegram', 'email']);
const normalizaNivel = (v) => {
  if (v === 'perguntar') return 'falar';
  if (v === 'nunca') return 'ignorar';
  return NIVEIS.has(v) ? v : null;
};
const chaveContato = (canal, endereco) => {
  if (!endereco || typeof endereco !== 'string') return null;
  const c = String(canal || 'whatsapp').toLowerCase();
  if (!CANAIS_SUPORTADOS.has(c)) return null;
  return `${c}:${endereco}`;
};
export const POLITICA_PADRAO = caminhosKoema().politica; // D887-2
export function lerPolitica(arquivo = POLITICA_PADRAO) {
  let bruto;
  try { bruto = fs.readFileSync(arquivo, 'utf8'); } catch (e) {
    return e.code === 'ENOENT'
      ? { padrao: 'falar', contatos: {}, acessos: [], canais: {}, origem: 'padrão (sem arquivo)' }
      : { padrao: 'ignorar', contatos: {}, acessos: [], canais: {}, origem: 'arquivo ilegível' };
  }
  try {
    const p = JSON.parse(bruto);
    const padrao = normalizaNivel(p.padrao) || 'ignorar';
    const contatos = {};
    if (p.contatos && typeof p.contatos === 'object') {
      for (const [k, v] of Object.entries(p.contatos)) {
        const n = normalizaNivel(v);
        if (n) contatos[k.startsWith('whatsapp:') || k.includes(':') ? k : `whatsapp:${k}`] = n;
      }
    }
    const canais = {};
    if (p.canais && typeof p.canais === 'object') {
      for (const [c, v] of Object.entries(p.canais)) if (CANAIS_SUPORTADOS.has(c) && normalizaNivel(v)) canais[c] = normalizaNivel(v);
    }
    const acessos = Array.isArray(p.acessos) ? p.acessos.filter((a) => a && typeof a.id === 'string' && ['pendente', 'aprovado', 'recusado'].includes(a.situacao)).slice(0, 500) : [];
    return { padrao, contatos, acessos, canais, origem: arquivo };
  } catch { return { padrao: 'ignorar', contatos: {}, acessos: [], canais: {}, origem: 'arquivo torto' }; }
}
export function salvarPolitica(arquivo, politica) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify({ padrao: politica.padrao, contatos: politica.contatos, acessos: politica.acessos, canais: politica.canais }), { mode: 0o600 });
  fs.renameSync(`${arquivo}.tmp`, arquivo);
}
export function nivelDe(politica, { chat, canal } = {}) {
  const end = chat || '';
  if (typeof end !== 'string') return 'ignorar';
  const c = String(canal || 'whatsapp').toLowerCase();
  if (c === 'whatsapp' && (!ID_CHAT.test(end) || end.endsWith('@g.us'))) return 'ignorar';
  // Política montada à mão (sem lerPolitica) ainda pode vir no vocabulário antigo (perguntar/nunca) e com chave sem prefixo de canal.
  const contatos = politica?.contatos || {}, chave = chaveContato(c, end) || end;
  const v = Object.hasOwn(contatos, chave) ? contatos[chave] : c === 'whatsapp' && Object.hasOwn(contatos, end) ? contatos[end]
    : Object.hasOwn(politica?.canais || {}, c) ? politica.canais[c] : politica?.padrao;
  return normalizaNivel(v) || 'ignorar';
}
// Retrocompat: código antigo chama politicaDe; delega para nivelDe e mapeia falar→perguntar / demais→nunca.
export function politicaDe(politica, chat) {
  const n = nivelDe(politica, { chat, canal: 'whatsapp' });
  return n === 'falar' ? 'perguntar' : 'nunca';
}
// ── Fila de pedidos de acesso (C11): contato novo ou nível "acao" sem dono aprovado entra aqui ─────────────────────
export function listarAcessos(politica, { situacao = 'pendente' } = {}) {
  return (politica?.acessos || []).filter((a) => !situacao || a.situacao === situacao);
}
export function pedirAcesso(politica, { chat, nome, canal = 'whatsapp', motivo = '' } = {}, agora = Date.now()) {
  const chave = chaveContato(canal, chat);
  if (!chave) return recusa('contato ou canal inválido');
  const existente = (politica.acessos || []).find((a) => a.chave === chave && a.situacao === 'pendente');
  if (existente) return { ok: true, status: 200, pedido: existente, repetido: true };
  const id = `ac_${crypto.randomBytes(6).toString('hex')}`;
  const pedido = { id, chave, chat, canal, nome: String(nome || '').slice(0, 80), motivo: String(motivo || '').slice(0, 200), situacao: 'pendente', criado_em: agora };
  politica.acessos = [pedido, ...(politica.acessos || [])].slice(0, 500);
  return { ok: true, status: 200, pedido };
}
export function decidirAcesso(politica, { id, decisao } = {}, agora = Date.now()) {
  if (!['aprovado', 'recusado'].includes(decisao)) return recusa('decisão inválida: use aprovado ou recusado');
  const idx = (politica.acessos || []).findIndex((a) => a.id === id);
  if (idx < 0) return recusa('pedido não encontrado', 404);
  const p = politica.acessos[idx];
  if (p.situacao !== 'pendente') return recusa(`pedido já ${p.situacao}`, 409);
  p.situacao = decisao;
  p.deciso_em = agora;
  if (decisao === 'aprovado') politica.contatos[p.chave] = politica.contatos[p.chave] || 'falar';
  else politica.contatos[p.chave] = 'ignorar';
  return { ok: true, status: 200, pedido: p, nivel_atual: politica.contatos[p.chave] };
}
export function definirNivel(politica, { chat, canal = 'whatsapp', nivel } = {}) {
  const n = normalizaNivel(nivel);
  if (!n) return recusa('nível inválido: use ignorar, falar ou acao');
  const chave = chaveContato(canal, chat);
  if (!chave) return recusa('contato ou canal inválido');
  politica.contatos[chave] = n;
  return { ok: true, status: 200, chave, nivel: n };
}
export function definirCanal(politica, { canal, nivel } = {}) {
  const c = String(canal || '').toLowerCase();
  if (!CANAIS_SUPORTADOS.has(c)) return recusa(`canal não suportado: ${canal}`);
  const n = normalizaNivel(nivel);
  if (!n) return recusa('nível inválido: use ignorar, falar ou acao');
  politica.canais[c] = n;
  return { ok: true, status: 200, canal: c, nivel: n };
}

// ── Estado próprio (estacionados e pedidos), um JSON 600 numa pasta 700 ─────────────────────────────────────────────
export const estadoVazio = () => ({ estacionados: {}, pedidos: {}, avisos: { ligado: false, ligado_em: 0, por_contato: {}, enviados: [] } });
export function carregar(arquivo) {
  try { const d = JSON.parse(fs.readFileSync(arquivo, 'utf8')); return { ...estadoVazio(), ...d, avisos: { ...estadoVazio().avisos, ...d.avisos } }; } catch (e) {
    if (e.code === 'ENOENT') return estadoVazio();
    throw e; // estado corrompido não vira "vazio" em silêncio: há pedido de envio dentro dele
  }
}
export function salvar(arquivo, estado, agora = Date.now()) {
  for (const [id, p] of Object.entries(estado.pedidos)) if (p.expira_em < agora - DIA) delete estado.pedidos[id];
  estado.avisos.enviados = estado.avisos.enviados.filter((t) => t > agora - 2 * DIA);
  for (const [c, a] of Object.entries(estado.avisos.por_contato)) if (a.em < agora - 30 * DIA) delete estado.avisos.por_contato[c];
  fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(estado), { mode: 0o600 });
  fs.renameSync(`${arquivo}.tmp`, arquivo);
}
// Uma linha por tentativa de envio. Como no daemon: o texto só entra se não tiver número (BP não vai para registro).
export const registrarEm = (arquivo) => (linha) => {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  fs.appendFileSync(arquivo, `${JSON.stringify(linha)}\n`, { mode: 0o600 });
};

// ── Daemon ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// Cliente do daemon. Por padrão só as rotas de leitura; `enviar` só entra se quem monta pedir (a ponte, não o teste nem a prova).
export function clienteDaemon({ porta = 8797, tokenArquivo = path.join(os.homedir(), '.local/share/koema-whatsapp/token'), rotas = ['status', 'recentes', 'buscar', 'ler'] } = {}) {
  return async (rota, corpo = {}) => {
    if (!rotas.includes(rota)) throw new Error(`rota "${rota}" não liberada neste cliente`);
    const r = await fetch(`http://127.0.0.1:${porta}/${rota}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-koema-token': fs.readFileSync(tokenArquivo, 'utf8').trim() },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(80_000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.erro || `daemon respondeu ${r.status}`), { status: r.status });
    return d;
  };
}

// ── Lista ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// Conversas 1:1 com movimento na janela cuja última mensagem não é do Fábio. Só lê (recentes, ou buscar e ler); não marca como lida.
// Com a rota `recentes` do daemon (D487) é uma chamada só, já com a última mensagem; `ler` fica para a conversa que vier sem ela.
export async function listar({ daemon, estado = estadoVazio(), politica = lerPolitica(), agora = Date.now(), janelaDias = 7, max = 30, sementes = SEMENTES }) {
  const corte = (agora - janelaDias * DIA) / 1000;
  let parcial = false, conversas, rec = null;
  try { rec = await daemon('recentes', { dias: janelaDias, max: 200, texto: 300 }); } catch (e) { if (e?.status !== 404) throw e; }
  if (rec) {
    parcial = rec.parcial === true;
    conversas = (rec.itens || []).filter((i) => i.grupo !== true && /@(c\.us|lid)$/.test(i.id));
    max = conversas.length; // sem leitura por conversa, não há por que cortar em 30
  } else {
    const vistos = new Map();
    for (const q of sementes) {
      const itens = (await daemon('buscar', { q })).itens || [];
      if (itens.length >= TOPO_BUSCA && (itens.at(-1).ts || 0) >= corte) parcial = true;
      for (const i of itens) if (!vistos.has(i.id)) vistos.set(i.id, i);
    }
    conversas = [...vistos.values()].filter((i) => i.tipo === 'conversa' && /@(c\.us|lid)$/.test(i.id) && (i.ts || 0) >= corte).sort((a, b) => b.ts - a.ts);
    if (conversas.length > max) parcial = true;
  }
  const itens = [];
  let falhas = 0;
  for (const c of conversas.slice(0, max)) {
    let u = c.ultima;
    if (!u) try { u = ((await daemon('ler', { chat: c.id, limite: 1 })).mensagens || []).at(-1); } catch { falhas++; continue; }
    if (!u || String(u.id).startsWith('true_')) continue; // sem mensagem carregada, ou a última é do Fábio: nada a responder
    const texto = String(u.texto || '').slice(0, 300);
    itens.push({ chat: c.id, nome: c.nome, msg: u.id, quando: u.quando, tipo: u.tipo, texto, pede_resposta: parecePedirResposta(texto),
      estacionado: estado.estacionados[c.id]?.msg === u.id, politica: politicaDe(politica, c.id) });
  }
  return { itens, parcial, contagem: { conversas: conversas.length, conferidas: Math.min(conversas.length, max), sem_resposta: itens.length,
    estacionadas: itens.filter((i) => i.estacionado).length, falhas } };
}

// ── Estacionar ──────────────────────────────────────────────────────────────────────────────────────────────────────
// "Depois": sai da lista principal até chegar mensagem nova daquele contato (a marca vale para aquela mensagem, não para o contato).
export function estacionar(estado, { chat, msg } = {}, agora = Date.now()) {
  if (typeof chat !== 'string' || !ID_CHAT.test(chat) || typeof msg !== 'string' || !msg) return recusa('item inválido');
  estado.estacionados[chat] = { msg, em: agora };
  return { ok: true, status: 200, chat, estacionado: true };
}
export function retomar(estado, { chat } = {}) {
  delete estado.estacionados[chat];
  return { ok: true, status: 200, chat, estacionado: false };
}

// ── Pedido "quer que eu responda?" ──────────────────────────────────────────────────────────────────────────────────
// `item` vem da lista do servidor (não do que a tela diz). `rascunhar` é opcional e nasce desligado; se falhar, o pedido sai sem rascunho.
export async function pedirResposta(estado, item, { politica = lerPolitica(), agora = Date.now(), rascunhar = null } = {}) {
  if (!item || typeof item.chat !== 'string' || !ID_CHAT.test(item.chat) || typeof item.msg !== 'string') return recusa('item inválido');
  if (politicaDe(politica, item.chat) !== 'perguntar') return recusa('destinatário fora da política', 403);
  let rascunho = '';
  if (rascunhar) try { rascunho = String((await rascunhar(item)) || '').slice(0, 600); } catch { /* sem rascunho */ }
  const id = `p_${crypto.randomBytes(8).toString('hex')}`;
  estado.pedidos[id] = { id, chat: item.chat, nome: item.nome || '', msg: item.msg, criado_em: agora, expira_em: agora + VALIDADE_PEDIDO, situacao: 'aberto', rascunho };
  return { ok: true, status: 200, pedido: { id, chat: item.chat, nome: item.nome || '', pergunta: `Quer que eu responda ${item.nome || 'este contato'}?`, rascunho, expira_em: agora + VALIDADE_PEDIDO } };
}

function vivo(estado, id, agora) {
  const p = typeof id === 'string' && Object.hasOwn(estado.pedidos, id) ? estado.pedidos[id] : null;
  if (!p) return recusa('pedido não existe', 404);
  if (p.situacao !== 'aberto') return recusa(`pedido já ${p.situacao}: uso único`, 409);
  if (agora >= p.expira_em) return recusa('pedido expirou: peça de novo', 410);
  return p;
}

// Passo 1 da confirmação: a tela manda o texto que o Fábio escreveu ou aceitou; o servidor guarda o texto final (com prefixo)
// e devolve exatamente o que vai sair. É esse texto que a tela mostra no botão de enviar.
export function preparar(estado, { pedido, texto } = {}, agora = Date.now()) {
  const p = vivo(estado, pedido, agora);
  if (p.ok === false) return p;
  const final = comPrefixo(texto);
  if (final === '') return recusa('texto vazio');
  if (final.length > MAX_TEXTO) return recusa(`texto acima de ${MAX_TEXTO} caracteres`);
  p.texto_final = final;
  return { ok: true, status: 200, pedido: p.id, chat: p.chat, nome: p.nome, texto_final: final, sha256: sha(final), expira_em: p.expira_em };
}

// Passo 2: envia SÓ se vier confirmar=true, o mesmo destinatário e o texto idêntico ao preparado. O que sai é o texto guardado.
// `enviarDaemon` é injetado (na ponte: o `enviar` do daemon; no teste: um simulado). `gravar` persiste o estado; `registrar` grava a linha.
export async function enviar(estado, { pedido, chat, texto, confirmar } = {}, { enviarDaemon, politica = lerPolitica(), agora = Date.now(), gravar = () => {}, registrar = () => {} } = {}) {
  if (confirmar !== true) return recusa('sem confirmação explícita: nada foi enviado');
  const p = vivo(estado, pedido, agora);
  if (p.ok === false) return p;
  if (typeof p.texto_final !== 'string') return recusa('nenhum texto foi preparado para este pedido');
  if (chat !== p.chat) return recusa('destinatário diferente do confirmado');
  if (texto !== p.texto_final) return recusa('texto diferente do confirmado');
  if (!p.texto_final.startsWith(PREFIXO)) return recusa('texto sem o prefixo "Koema aqui:"');
  if (politicaDe(politica, p.chat) !== 'perguntar') return recusa('destinatário fora da política', 403);
  if (typeof enviarDaemon !== 'function') return recusa('envio desligado nesta instância', 503);
  p.situacao = 'enviando';
  gravar(); // uso único gravado ANTES do envio: queda no meio não permite reenviar o mesmo pedido
  let r, erro;
  try {
    r = await enviarDaemon({ chat: p.chat, texto: p.texto_final, confirmar: true });
    if (r?.enviado !== true) erro = 'o daemon não confirmou o envio';
  } catch (e) { erro = String(e?.message || e).slice(0, 200); }
  const ok = !erro, em = new Date(agora).toISOString();
  p.situacao = ok ? 'enviado' : 'falhou';
  p.enviado_em = agora;
  const linha = { em, tipo: 'resposta', pedido: p.id, chat: p.chat, sha256: sha(p.texto_final), ok };
  if (erro) linha.erro = erro;
  if (ok && r.texto_final !== p.texto_final) linha.divergente = true; // o daemon mandou algo diferente do confirmado
  if (!/\d/.test(p.texto_final)) linha.texto = p.texto_final;
  registrar(linha);
  if (ok) delete estado.estacionados[p.chat];
  gravar();
  return ok ? { ok: true, status: 200, enviado: true, chat: p.chat, nome: r.nome || p.nome, texto_final: p.texto_final, em }
    : recusa(`envio não confirmado (${erro}); o pedido foi encerrado, confira a conversa antes de tentar de novo`, 502);
}

// ── Aviso no WhatsApp do próprio Fábio (D486) ───────────────────────────────────────────────────────────────────────
// Separado da resposta a contato: sai sem OK a cada vez, mas SÓ para o número da conta pareada, com interruptor (nasce
// desligado), 1 por contato a cada 30 min, 6 por dia local, nunca duas vezes pela mesma mensagem, e sem trecho da mensagem.
const AVISO_ESPERA = 30 * 60_000, AVISO_TETO_DIA = 6;
const diaLocal = (t) => new Date(t).toLocaleDateString('sv');
// Só o nome (como o daemon conhece) e a pergunta. Nada da mensagem recebida entra aqui: a função nem recebe o texto.
export const textoAviso = (nome) => `${PREFIXO}${String(nome || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Um contato'} escreveu. Quer que eu responda?`;
// O número próprio vem do daemon (conta pareada), campo `eu` do status. Sem o campo, ou fora do formato: null, e o aviso não sai.
export async function numeroProprio(daemon) {
  try { const eu = (await daemon('status')).eu; return typeof eu === 'string' && /^\d{8,15}@c\.us$/.test(eu) ? eu : null; } catch { return null; }
}
export function interruptor(estado, { ligado } = {}, agora = Date.now()) {
  if (typeof ligado !== 'boolean') return recusa('ligado precisa ser true ou false');
  if (ligado && !estado.avisos.ligado) estado.avisos.ligado_em = agora; // mensagem anterior a ligar não gera aviso (sem enxurrada)
  estado.avisos.ligado = ligado;
  return { ok: true, status: 200, ligado };
}
export const situacaoAvisos = (estado, agora = Date.now()) => ({ ok: true, status: 200, ligado: estado.avisos.ligado === true,
  hoje: estado.avisos.enviados.filter((t) => diaLocal(t) === diaLocal(agora)).length, teto_dia: AVISO_TETO_DIA, espera_min: AVISO_ESPERA / 60_000 });
// Não existe parâmetro de destinatário: o aviso só pode ir para o número que o daemon informar como próprio.
// `item` é o item da lista (de quem é a mensagem); dele só se usam chat, nome e o id da mensagem.
export async function avisar(estado, item, { daemon, enviarDaemon, politica = lerPolitica(), agora = Date.now(), gravar = () => {}, registrar = () => {} } = {}) {
  const a = estado.avisos, nao = (motivo, status = 409) => ({ ok: false, status, enviado: false, motivo });
  if (a.ligado !== true) return nao('desligado'); // antes de qualquer coisa: desligado não toca no daemon
  if (!item || typeof item.chat !== 'string' || !ID_CHAT.test(item.chat) || typeof item.msg !== 'string' || !item.msg) return nao('item inválido', 422);
  if (politicaDe(politica, item.chat) !== 'perguntar') return nao('fora da política');
  const anterior = a.por_contato[item.chat];
  if (anterior?.msg === item.msg) return nao('mensagem já avisada');
  if (anterior && agora - anterior.em < AVISO_ESPERA) return nao('menos de 30 min desde o último aviso deste contato');
  if (a.enviados.filter((t) => diaLocal(t) === diaLocal(agora)).length >= AVISO_TETO_DIA) return nao('teto de 6 avisos no dia');
  if (typeof enviarDaemon !== 'function') return nao('envio desligado nesta instância', 503);
  const em = new Date(agora).toISOString(), eu = await numeroProprio(daemon);
  if (!eu) { registrar({ em, tipo: 'aviso', ok: false, erro: 'número próprio não informado pelo daemon' }); return nao('número próprio não determinado', 503); }
  if (item.chat === eu) return nao('conversa consigo mesmo');
  a.por_contato[item.chat] = { em: agora, msg: item.msg };
  a.enviados.push(agora);
  gravar(); // a tentativa conta no limite antes de sair: queda no meio não vira aviso repetido
  let erro;
  try { if ((await enviarDaemon({ chat: eu, texto: textoAviso(item.nome), confirmar: true }))?.enviado !== true) erro = 'o daemon não confirmou o envio'; } catch (e) { erro = String(e?.message || e).slice(0, 200); }
  registrar({ em, tipo: 'aviso', contato: sha(item.chat), ok: !erro, ...(erro ? { erro } : {}) });
  return erro ? nao('envio não confirmado', 502) : { ok: true, status: 200, enviado: true };
}

// ── Montagem para a ponte (koema-ui.mjs) ────────────────────────────────────────────────────────────────────────────
// Devolve funções (corpo) → { status, ...dado }. A ponte só embrulha com json(res, status, dado) e mantém as travas dela.
export function criarInbox({ dir = path.join(os.homedir(), '.local/share/koema-inbox'), politicaArquivo = POLITICA_PADRAO, daemon = clienteDaemon(),
  enviarDaemon = null, rascunhar = null, agora = Date.now, cacheMs = 60_000 } = {}) {
  const arq = path.join(dir, 'estado.json'), registrar = registrarEm(path.join(dir, 'envios.jsonl'));
  let cache = null, rodando = false;
  const lista = async (fresca = false) => {
    if (!fresca && cache && agora() - cache.em < cacheMs) return cache.dado;
    const politica = lerPolitica(politicaArquivo);
    const dado = await listar({ daemon, estado: carregar(arq), politica, agora: agora() });
    // D1016: contato sem regra própria que pede algo entra na fila de pedidos de acesso (nada é executado; só o dono decide).
    // Arquivo de política ilegível ou torto nunca é regravado: a fila espera o dono consertar.
    const gravavel = politica.origem === politicaArquivo || politica.origem === 'padrão (sem arquivo)';
    let novos = 0;
    for (const i of dado.itens) {
      if (!i.pede_resposta || Object.hasOwn(politica.contatos, `whatsapp:${i.chat}`)) continue;
      const r = pedirAcesso(politica, { chat: i.chat, nome: i.nome, canal: 'whatsapp', motivo: i.texto }, agora());
      if (r.ok) { i.acesso = 'pendente'; if (!r.repetido) novos++; }
    }
    if (novos && gravavel) salvarPolitica(politicaArquivo, politica);
    cache = { em: agora(), dado };
    return dado;
  };
  const comEstado = async (fn) => {
    const estado = carregar(arq);
    const r = await fn(estado, () => salvar(arq, estado, agora()));
    if (r.ok) { salvar(arq, estado, agora()); cache = null; }
    return r;
  };
  return {
    listar: async (fresca) => { try { return { ok: true, status: 200, ...(await lista(fresca)) }; } catch (e) { return indisponivel(e); } },
    estacionar: (c) => comEstado((e) => (c?.voltar === true ? retomar(e, c) : estacionar(e, c, agora()))),
    // Só abre pedido para quem está na lista (tem mensagem sem resposta): a tela não escolhe destinatário livre.
    pedir: async (c) => {
      let item;
      try { item = (await lista()).itens.find((i) => i.chat === c?.chat); } catch (e) { return indisponivel(e); }
      if (!item) return recusa('este contato não está no inbox', 404);
      return comEstado((e) => pedirResposta(e, item, { politica: lerPolitica(politicaArquivo), agora: agora(), rascunhar }));
    },
    preparar: (c) => comEstado((e) => preparar(e, c, agora())),
    enviar: (c) => comEstado((e, gravar) => enviar(e, c, { enviarDaemon, politica: lerPolitica(politicaArquivo), agora: agora(), gravar, registrar })),
    avisos: async () => situacaoAvisos(carregar(arq), agora()),
    interruptor: (c) => comEstado((e) => interruptor(e, c, agora())),
    // A ponte chama em intervalo. Desligado: volta sem tocar no daemon. Só avisa mensagem que parece pedir resposta,
    // não estacionada e chegada depois de ligar; os limites e o destinatário ficam em avisar().
    verificarEAvisar: async () => {
      const antes = carregar(arq);
      if (antes.avisos.ligado !== true) return { ok: true, status: 200, desligado: true, enviados: 0 };
      if (rodando) return { ok: true, status: 200, ocupado: true, enviados: 0 };
      rodando = true;
      try {
        if (typeof enviarDaemon !== 'function') return { ok: false, status: 503, enviados: 0, motivo: 'envio desligado nesta instância' };
        if (!(await numeroProprio(daemon))) { // confere antes de gastar a listagem (dezenas de leituras no daemon)
          registrar({ em: new Date(agora()).toISOString(), tipo: 'aviso', ok: false, erro: 'número próprio não informado pelo daemon' });
          return { ok: false, status: 503, enviados: 0, motivo: 'número próprio não determinado' };
        }
        const { itens } = await lista(true);
        const candidatos = itens.filter((i) => i.pede_resposta && !i.estacionado && Date.parse(i.quando) >= antes.avisos.ligado_em);
        let enviados = 0;
        for (const item of candidatos) {
          const r = await comEstado((e, gravar) => avisar(e, item, { daemon, enviarDaemon, politica: lerPolitica(politicaArquivo), agora: agora(), gravar, registrar }));
          if (r.enviado) enviados++;
          else if (/teto|desligado|número próprio/.test(r.motivo)) break;
        }
        return { ok: true, status: 200, candidatos: candidatos.length, enviados };
      } catch (e) { return { ok: false, status: 503, enviados: 0, motivo: String(e.message).slice(0, 160) }; } finally { rodando = false; }
    },
  };
}

// Prova pelo caminho vivo, só leitura e só contagens: `node inbox.mjs --contagens`. Não imprime nome, número nem texto.
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--contagens') {
  const daemon = clienteDaemon(); // só status, recentes, buscar, ler
  const t0 = Date.now();
  const { estado } = await daemon('status');
  const r = await listar({ daemon });
  console.log(JSON.stringify({ daemon: estado, janela_dias: 7, ...r.contagem, parecem_pedir_resposta: r.itens.filter((i) => i.pede_resposta).length,
    fora_da_politica: r.itens.filter((i) => i.politica !== 'perguntar').length, parcial: r.parcial, segundos: Math.round((Date.now() - t0) / 100) / 10 }));
}
