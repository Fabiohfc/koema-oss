// Telegram DENTRO do app: lê e responde pelo serviço que JÁ existe na máquina (koema-telegram-voz ou outro
// bot do dono), sem abrir segunda conexão ao bot. A ponte só faz polling num endpoint HTTP que o serviço
// expõe (ou num arquivo de estado); se o serviço não existir, a tela mostra "desligado" sem erro bruto.
// Mensagens entram na mesma caixa de entrada do WhatsApp, com campo `canal: 'telegram'`.
// Nada aqui guarda token: a credencial mora no serviço externo ou no cofre do sistema (ver conectores.mjs).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const CANAL = 'telegram';
const DIA = 86_400_000;
const VALIDADE_PEDIDO = 15 * 60_000;
const MAX_TEXTO = 4000;
const PREFIXO = 'Koema aqui: ';

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const recusa = (erro, status = 422) => ({ ok: false, status, erro });

// ── Leitor do serviço existente ────────────────────────────────────────────────────────────────────────────
// O serviço do dono pode expor as mensagens de duas formas (a ponte tenta as duas, nesta ordem):
// 1. HTTP GET num endpoint local (KOEMA_TELEGRAM_LEITURA_URL, ex.: http://127.0.0.1:8798/mensagens)
// 2. Arquivo JSON de estado (KOEMA_TELEGRAM_ESTADO_ARQ, ex.: ~/.koema/telegram-voz/inbox.json)
// Sem nenhum dos dois configurado → indisponível (a tela mostra "desligado", não erro).
export function leitorTelegram({ urlLeitura = process.env.KOEMA_TELEGRAM_LEITURA_URL || null,
    arqEstado = process.env.KOEMA_TELEGRAM_ESTADO_ARQ || path.join(os.homedir(), '.koema/telegram-voz/inbox.json'),
    timeoutMs = 8000 } = {}) {
    return {
        nome: 'telegram',
        async listar({ janelaDias = 7, max = 30, agora = Date.now() } = {}) {
            const corte = agora - janelaDias * DIA;
            let itens = [], parcial = false, motivo = null;
            // Tenta HTTP primeiro
            if (urlLeitura) {
                try {
                    const r = await fetch(urlLeitura, { signal: AbortSignal.timeout(timeoutMs) });
                    if (!r.ok) throw new Error(`HTTP ${r.status}`);
                    const d = await r.json();
                    itens = Array.isArray(d?.mensagens) ? d.mensagens : Array.isArray(d) ? d : [];
                    parcial = d?.parcial === true;
                } catch (e) {
                    motivo = `endpoint de leitura não respondeu (${String(e?.message || e).slice(0, 80)})`;
                }
            }
            // Fallback: arquivo de estado
            if (!itens.length && !motivo) {
                try {
                    const bruto = fs.readFileSync(arqEstado, 'utf8');
                    const d = JSON.parse(bruto);
                    itens = Array.isArray(d?.mensagens) ? d.mensagens : Array.isArray(d) ? d : [];
                    parcial = d?.parcial === true;
                } catch (e) {
                    if (e.code !== 'ENOENT') motivo = `arquivo de estado ilegível (${e.code || 'erro'})`;
                    else motivo = urlLeitura ? null : 'serviço do Telegram não encontrado na máquina';
                }
            }
            if (motivo && !itens.length) return { ok: false, status: 503, motivo, itens: [], parcial: false, contagem: vazio() };
            // Normaliza: cada item precisa de id, texto, quando (ISO ou epoch ms), nome (opcional)
            const normalizados = [], respondidos = new Set();
            const tempo = (x) => (typeof x.quando === 'number' ? x.quando : typeof x.ts === 'number' ? x.ts : Date.parse(x.quando ?? x.ts) || 0);
            for (const raw of [...itens].sort((a, b) => tempo(b) - tempo(a)).slice(0, max)) {
                const quando = typeof raw.quando === 'number' ? raw.quando : typeof raw.ts === 'number' ? raw.ts
                    : typeof raw.quando === 'string' ? Date.parse(raw.quando) : typeof raw.ts === 'string' ? Date.parse(raw.ts) : 0;
                if (quando < corte) continue;
                const id = String(raw.id || raw.msg_id || raw.message_id || `${CANAL}_${quando}_${sha(String(raw.texto || '')).slice(0, 8)}`);
                const texto = String(raw.texto || raw.text || raw.body || '').slice(0, 300);
                const nome = String(raw.nome || raw.from || raw.sender || raw.chat_title || 'Contato do Telegram');
                const minha = raw.minha === true || raw.from_me === true || String(raw.de || '').toLowerCase() === 'eu';
                const chatDe = String(raw.chat || raw.chat_id || id);
                if (minha) { respondidos.add(chatDe); continue; } // última da conversa é minha: nada a responder nela
                if (respondidos.has(chatDe)) continue;
                normalizados.push({ id, nome, texto, quando, canal: CANAL, chat: String(raw.chat || raw.chat_id || id), tipo: raw.tipo || 'texto' });
            }
            return { ok: true, status: 200, itens: normalizados, parcial, contagem: { total: normalizados.length, sem_resposta: normalizados.length, estacionadas: 0, falhas: 0 } };
        },
    };
}

const vazio = () => ({ total: 0, sem_resposta: 0, estacionadas: 0, falhas: 0 });

// ── Responder: reutiliza o MESMO serviço (sem segunda conexão). Se o serviço não tiver endpoint de envio,
// a resposta fica pendente e a tela diz "resposta guardada; será enviada quando o serviço estiver disponível".
// O envio real é injetado pela ponte (enviarTelegram), que conhece o serviço do dono.
export function prepararResposta({ texto, nome }) {
    const corpo = String(texto ?? '').trim().replace(/^(?:koema aqui\s*:\s*)+/i, '');
    if (!corpo) return recusa('texto vazio');
    const final = PREFIXO + corpo;
    if (final.length > MAX_TEXTO) return recusa(`texto acima de ${MAX_TEXTO} caracteres`);
    return { ok: true, status: 200, texto_final: final, sha256: sha(final), nome: nome || 'contato do Telegram' };
}

// Estado próprio (pedidos de resposta), mesmo formato do inbox do WhatsApp para unificar a tela.
export const estadoVazio = () => ({ pedidos: {} });
export function carregar(arquivo) {
    try { const d = JSON.parse(fs.readFileSync(arquivo, 'utf8')); return { ...estadoVazio(), ...d }; }
    catch (e) { if (e.code === 'ENOENT') return estadoVazio(); throw e; }
}
export function salvar(arquivo, estado, agora = Date.now()) {
    for (const [id, p] of Object.entries(estado.pedidos)) if (p.expira_em < agora - DIA) delete estado.pedidos[id];
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(estado), { mode: 0o600 });
    fs.renameSync(`${arquivo}.tmp`, arquivo);
}

export async function pedirResposta(estado, item, { agora = Date.now() } = {}) {
    if (!item || !item.id || !item.canal || item.canal !== CANAL) return recusa('item inválido');
    const id = `tg_${crypto.randomBytes(8).toString('hex')}`;
    estado.pedidos[id] = { id, chat: item.chat, nome: item.nome || '', msg: item.id, criado_em: agora, expira_em: agora + VALIDADE_PEDIDO, situacao: 'aberto' };
    return { ok: true, status: 200, pedido: { id, chat: item.chat, nome: item.nome || 'Contato do Telegram', pergunta: `Quer que eu responda ${item.nome || 'este contato'} pelo Telegram?`, rascunho: '', expira_em: agora + VALIDADE_PEDIDO } };
}

function vivo(estado, id, agora) {
    const p = typeof id === 'string' && Object.hasOwn(estado.pedidos, id) ? estado.pedidos[id] : null;
    if (!p) return recusa('pedido não existe', 404);
    if (p.situacao !== 'aberto') return recusa(`pedido já ${p.situacao}: uso único`, 409);
    if (agora >= p.expira_em) return recusa('pedido expirou: peça de novo', 410);
    return p;
}

export function preparar(estado, { pedido, texto } = {}, agora = Date.now()) {
    const p = vivo(estado, pedido, agora);
    if (p.ok === false) return p;
    const r = prepararResposta({ texto, nome: p.nome });
    if (r.ok === false) return r;
    p.texto_final = r.texto_final;
    return { ok: true, status: 200, pedido: p.id, chat: p.chat, nome: p.nome, texto_final: r.texto_final, sha256: r.sha256, expira_em: p.expira_em };
}

export async function enviar(estado, { pedido, chat, texto, confirmar } = {}, { enviarServico = null, agora = Date.now(), gravar = () => {}, registrar = () => {} } = {}) {
    if (confirmar !== true) return recusa('sem confirmação explícita: nada foi enviado');
    const p = vivo(estado, pedido, agora);
    if (p.ok === false) return p;
    if (typeof p.texto_final !== 'string') return recusa('nenhum texto foi preparado para este pedido');
    if (chat !== p.chat) return recusa('destinatário diferente do confirmado');
    if (texto !== p.texto_final) return recusa('texto diferente do confirmado');
    if (!p.texto_final.startsWith(PREFIXO)) return recusa('texto sem o prefixo "Koema aqui:"');
    p.situacao = 'enviando';
    gravar();
    let erro = null;
    if (typeof enviarServico !== 'function') {
        erro = 'serviço de envio do Telegram não está configurado nesta instância';
    } else {
        try {
            const r = await enviarServico({ chat: p.chat, texto: p.texto_final });
            if (r?.enviado !== true) erro = r?.motivo || 'o serviço não confirmou o envio';
        } catch (e) { erro = String(e?.message || e).slice(0, 200); }
    }
    const ok = !erro, em = new Date(agora).toISOString();
    p.situacao = ok ? 'enviado' : 'falhou';
    p.enviado_em = agora;
    const linha = { em, tipo: 'resposta', canal: CANAL, pedido: p.id, chat: p.chat, sha256: sha(p.texto_final), ok };
    if (erro) linha.erro = erro;
    if (ok && !/\d/.test(p.texto_final)) linha.texto = p.texto_final;
    registrar(linha);
    gravar();
    return ok ? { ok: true, status: 200, enviado: true, chat: p.chat, nome: p.nome, texto_final: p.texto_final, em }
        : recusa(`envio não confirmado (${erro}); o pedido foi encerrado, confira a conversa antes de tentar de novo`, 502);
}

// Montagem para a ponte: devolve funções (corpo) → { status, ...dado }. A ponte embrulha com json().
export function criarCanalTelegram({ dir = path.join(os.homedir(), '.local/share/koema-inbox/canais/telegram'),
    leitor = leitorTelegram(), enviarServico = null, agora = Date.now, cacheMs = 60_000 } = {}) {
    const arq = path.join(dir, 'estado.json');
    const registrar = (linha) => {
        const arqReg = path.join(dir, 'envios.jsonl');
        fs.mkdirSync(path.dirname(arqReg), { recursive: true, mode: 0o700 });
        fs.appendFileSync(arqReg, `${JSON.stringify(linha)}\n`, { mode: 0o600 });
    };
    let cache = null;
    const lista = async (fresca = false) => {
        if (!fresca && cache && agora() - cache.em < cacheMs) return cache.dado;
        const dado = await leitor.listar({ agora: agora() });
        cache = dado?.ok ? { em: agora(), dado } : null; // falha não fica guardada: a próxima leitura tenta de novo
        return dado;
    };
    const comEstado = async (fn) => {
        const estado = carregar(arq);
        const r = await fn(estado, () => salvar(arq, estado, agora()));
        if (r.ok) { salvar(arq, estado, agora()); cache = null; }
        return r;
    };
    return {
        canal: CANAL,
        listar: async (fresca) => { try { return { ok: true, status: 200, ...(await lista(fresca)) }; } catch (e) { return { ok: false, status: 503, motivo: String(e.message).slice(0, 160), itens: [], parcial: false, contagem: vazio() }; } },
        pedir: async (c) => {
            let item;
            try { const r = await lista(); item = (r.itens || []).find((i) => i.chat === c?.chat || i.id === c?.chat); } catch (e) { return { ok: false, status: 503, motivo: String(e.message).slice(0, 160) }; }
            if (!item) return recusa('este contato não está no inbox do Telegram', 404);
            return comEstado((e) => pedirResposta(e, item, { agora: agora() }));
        },
        preparar: (c) => comEstado((e) => preparar(e, c, agora())),
        enviar: (c) => comEstado((e, gravar) => enviar(e, c, { enviarServico, agora: agora(), gravar, registrar })),
    };
}
// D1041 · envio pelo MESMO serviço do dono (koema-telegram-voz em modo app): POST local; o token fica no serviço.
export const enviarTelegramServico = (url = process.env.KOEMA_TELEGRAM_ENVIO_URL || 'http://127.0.0.1:8798/enviar') => async ({ chat, texto }) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat, texto }), signal: AbortSignal.timeout(20_000) });
    const d = await r.json().catch(() => ({}));
    return { enviado: r.ok && d.enviado === true, motivo: d.motivo || (r.ok ? null : `serviço do Telegram respondeu ${r.status}`) };
};
