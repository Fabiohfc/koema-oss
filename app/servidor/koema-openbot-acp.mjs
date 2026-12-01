#!/usr/bin/env node
// Agente ACP (Agent Client Protocol, JSON-RPC 2.0 por linha no stdio) que o OpenBot (nightly-labs) roda como agente próprio
// ("custom ACP agent": src/main/custom-agent-store.ts, docs/architecture/providers.md "Custom agents" do OpenBot).
// Cada `session/prompt` vira um turno no harness da Koema pela ponte local (servidor/criar/agente_openbot.mjs): só 127.0.0.1,
// com o token de ~/.koema/openbot-nl/agente.token. Nada aqui chama a internet.
import fs from 'node:fs';
import crypto from 'node:crypto';
import readline from 'node:readline';

const opcao = nome => { const i = process.argv.indexOf(nome); return i > 0 ? process.argv[i + 1] : undefined; };
if (process.argv.includes('--version')) { process.stdout.write('koema-openbot-acp 1\n'); process.exit(0); }
const ponte = new URL(opcao('--ponte') || 'http://127.0.0.1:3036/');
if (ponte.protocol !== 'http:' || ponte.hostname !== '127.0.0.1' || ponte.username || ponte.password) {
    process.stderr.write('A ponte da Koema precisa estar em http://127.0.0.1.\n'); process.exit(2);
}
const arquivoToken = opcao('--token-arquivo');
const MODELO = 'koema-atual';
const UUID_ACP = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const cargas = new Set();

const escrever = mensagem => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...mensagem })}\n`);
const responder = (id, result) => escrever({ id, result });
const falhar = (id, code, message) => escrever({ id, error: { code, message } });
const sessoes = new Map(); // sessionId -> AbortController do turno em curso
const escolhido = new Map(); // sessionId -> id do modelo do harness
const lerToken = () => fs.readFileSync(arquivoToken, 'utf8').trim();
// Os modelos são os do harness da Koema (locais, assinaturas, chaves); o padrão é o que a Koema já usa na conversa.
async function modelosDoHarness() {
    try {
        const r = await fetch(new URL('modelos', ponte), { headers: { 'x-openbot-agent-token': lerToken() }, signal: AbortSignal.timeout(10000) });
        if (r.ok) { const { modelos, padrao } = await r.json(); return { availableModels: modelos.map(m => ({ modelId: m.id, name: m.nome })), currentModelId: padrao }; }
    } catch { /* ponte fora do ar: só o padrão */ }
    return { availableModels: [{ modelId: MODELO, name: 'Koema · modelo padrão do harness' }], currentModelId: MODELO };
}

// As instruções de ferramentas do próprio OpenBot (~18 KB, <openbot-developer-instructions>) não servem à Koema, que usa o próprio harness:
// ficam de fora. Memórias, colegas e a mensagem seguem.
const doOpenBot = bloco => bloco?.type === 'text' && /^\s*<openbot-developer-instructions>/.test(bloco.text || '');
const textoDo = prompt => (Array.isArray(prompt) ? prompt : []).filter(bloco => !doOpenBot(bloco)).map(bloco =>
    bloco?.type === 'text' ? bloco.text : bloco?.type === 'resource' && typeof bloco.resource?.text === 'string' ? bloco.resource.text : '')
    .filter(Boolean).join('\n\n').trim();

const refACP = id => typeof id === 'string' && UUID_ACP.test(id);
const semTurno = (id) => falhar(id, -32009, 'Já existe um turno ou uma carga em curso nesta sessão.');
async function reciboLimitado(r, sessionId) {
    if (!r.body || !/^application\/json(?:\s*;|$)/i.test(r.headers.get('content-type') || '')) throw new Error('tipo');
    const leitor = r.body.getReader(), dec = new TextDecoder('utf-8', { fatal: true });
    let texto = '', bytes = 0;
    try {
        for (;;) {
            const { value, done } = await leitor.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > 16 * 1024) throw new Error('limite');
            texto += dec.decode(value, { stream: true });
        }
        texto += dec.decode();
    } catch (erro) {
        try { await leitor.cancel(); } catch { /* resposta já encerrada */ }
        throw erro;
    } finally { leitor.releaseLock(); }
    const j = JSON.parse(texto);
    if (!j || j.sessionId !== sessionId || !Object.hasOwn(j, 'estado') || Object.keys(j).length !== 3 ||
        !Array.isArray(j.turnos) || j.turnos.length > 32 ||
        j.estado !== (j.turnos.length ? 'recuperado' : 'vazio')) throw new Error('envelope');
    const turnos = [];
    let ultima = 0, fimAnterior = 0;
    for (const t of j.turnos) {
        if (!t || Object.keys(t).length !== 4 || !Number.isSafeInteger(t.turno) || t.turno <= ultima ||
            !Number.isSafeInteger(t.inicioSeq) || t.inicioSeq <= fimAnterior ||
            !Number.isSafeInteger(t.fimSeq) || t.fimSeq <= t.inicioSeq ||
            !['concluido', 'interrompido', 'falha'].includes(t.encerramento)) throw new Error('recibo');
        turnos.push({ turno: t.turno, inicioSeq: t.inicioSeq, fimSeq: t.fimSeq, encerramento: t.encerramento });
        ultima = t.turno; fimAnterior = t.fimSeq;
    }
    return { sessionId, estado: j.estado, turnos };
}
async function carregar(id, params) {
    const sessionId = params?.sessionId;
    if (!refACP(sessionId)) return falhar(id, -32602, 'Sessão desconhecida.');
    if (sessoes.get(sessionId) || cargas.has(sessionId)) return semTurno(id);
    cargas.add(sessionId);
    try {
        const r = await fetch(new URL('retomar', ponte), {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
            headers: { 'x-openbot-agent-token': lerToken(), 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId }),
        });
        if (r.status !== 200) {
            await r.body?.cancel();
            if (r.status === 404) return falhar(id, -32602, 'Sessão desconhecida.');
            if (r.status === 409) return semTurno(id);
            return falhar(id, -32000, 'Não foi possível recuperar a sessão local.');
        }
        const recibo = await reciboLimitado(r, sessionId);
        sessoes.set(sessionId, null);
        responder(id, { _meta: { 'koema/recibo-historico': recibo } });
    } catch {
        falhar(id, -32000, 'Não foi possível recuperar a sessão local.');
    } finally { cargas.delete(sessionId); }
}

async function turno(id, { sessionId, prompt }) {
    if (cargas.has(sessionId)) return semTurno(id);
    if (!sessoes.has(sessionId)) return falhar(id, -32602, 'Sessão desconhecida.');
    if (sessoes.get(sessionId)) return falhar(id, -32000, 'Já há um turno em curso nesta sessão.');
    const texto = textoDo(prompt);
    if (!texto) return falhar(id, -32602, 'Mensagem vazia.');
    let token;
    try { token = lerToken(); } catch { return falhar(id, -32000, 'Token da Koema ausente: abra a aba OpenBot no aplicativo Koema.'); }
    const controle = new AbortController();
    sessoes.set(sessionId, controle);
    try {
        const resposta = await fetch(ponte, { method: 'POST', signal: controle.signal,
            headers: { 'content-type': 'application/json', 'x-openbot-agent-token': token },
            body: JSON.stringify({ threadId: sessionId, runId: crypto.randomUUID(), modelo: escolhido.get(sessionId) || MODELO, messages: [{ id: crypto.randomUUID(), role: 'user', content: texto }] }) });
        if (!resposta.ok || !resposta.body) return falhar(id, -32000, `A ponte da Koema recusou (${resposta.status}).`);
        let resto = '', erro = null;
        for await (const parte of resposta.body.pipeThrough(new TextDecoderStream())) {
            resto += parte;
            let fim;
            while ((fim = resto.indexOf('\n\n')) >= 0) {
                const linha = resto.slice(0, fim); resto = resto.slice(fim + 2);
                if (!linha.startsWith('data: ')) continue;
                const evento = JSON.parse(linha.slice(6));
                if (evento.type === 'TEXT_MESSAGE_CONTENT' && evento.delta) escrever({ method: 'session/update', params: { sessionId,
                    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: evento.delta } } } });
                if (evento.type === 'RUN_ERROR') erro = evento.message || 'Falha no turno da Koema.';
            }
        }
        if (erro) return falhar(id, -32000, erro);
        responder(id, { stopReason: 'end_turn' });
    } catch (falha) {
        if (controle.signal.aborted) responder(id, { stopReason: 'cancelled' });
        else falhar(id, -32000, `Não foi possível falar com a Koema: ${falha.message}`);
    } finally { if (sessoes.get(sessionId) === controle) sessoes.set(sessionId, null); }
}

readline.createInterface({ input: process.stdin }).on('line', linha => {
    let mensagem;
    try { mensagem = JSON.parse(linha); } catch { return; }
    const { id, method, params = {} } = mensagem;
    if (id === undefined && method === 'session/cancel') { sessoes.get(params.sessionId)?.abort(); return; }
    if (id === undefined || !method) return; // respostas e notificações que não tratamos
    switch (method) {
        case 'initialize': return responder(id, { protocolVersion: 1, authMethods: [],
            agentInfo: { name: 'koema', title: 'Koema', version: '1' },
            agentCapabilities: { loadSession: true, promptCapabilities: { image: false, audio: false, embeddedContext: true } } });
        case 'session/new': { const sessionId = crypto.randomUUID(); sessoes.set(sessionId, null);
            return void modelosDoHarness().then(models => { escolhido.set(sessionId, models.currentModelId); responder(id, { sessionId, models }); }); }
        case 'session/load': return void carregar(id, params);
        case 'session/close': {
            const s = params?.sessionId;
            if (!refACP(s)) return falhar(id, -32602, 'Sessão desconhecida.');
            if (sessoes.get(s) || cargas.has(s)) return semTurno(id);
            sessoes.delete(s); escolhido.delete(s);
            return responder(id, {});
        }
        case 'session/set_model': if (typeof params.modelId === 'string') escolhido.set(params.sessionId, params.modelId); return responder(id, {});
        case 'session/set_mode': case 'session/set_config_option': return responder(id, {});
        case 'session/prompt': return void turno(id, params);
        default: return falhar(id, -32601, `Método não suportado: ${method}`);
    }
});
