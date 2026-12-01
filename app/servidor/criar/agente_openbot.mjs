// Ponta da Koema para o OpenBot (nightly-labs). O OpenBot roda o adaptador ACP servidor/koema-openbot-acp.mjs como agente próprio; o
// adaptador traduz cada `session/prompt` num POST aqui (corpo no formato RunAgentInput, resposta em SSE com eventos TEXT_MESSAGE_*/RUN_*).
// Só 127.0.0.1; o adaptador se identifica com `x-openbot-agent-token`. O token nasce aqui, fica em ~/.koema/openbot-nl/agente.token (0600)
// e nunca vai a log nem a argumento de processo (o adaptador recebe só o caminho do arquivo).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

export const PORTA_AGENTE_OPENBOT = 3036;

export function tokenAgenteOpenBot(pasta) {
    const arquivo = path.join(pasta, 'agente.token');
    try { const atual = fs.readFileSync(arquivo, 'utf8').trim(); if (/^[a-f0-9]{64}$/.test(atual)) return atual; } catch { /* cria abaixo */ }
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    const novo = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(arquivo + '.tmp', novo, { mode: 0o600 });
    fs.renameSync(arquivo + '.tmp', arquivo);
    return novo;
}

const textoDe = conteudo => typeof conteudo === 'string' ? conteudo
    : Array.isArray(conteudo) ? conteudo.filter(parte => parte?.type === 'text' && typeof parte.text === 'string').map(parte => parte.text).join('\n') : '';
const UUID_ACP = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const confere = (oferecido, esperado) => typeof oferecido === 'string' && Buffer.byteLength(oferecido) === Buffer.byteLength(esperado)
    && crypto.timingSafeEqual(Buffer.from(oferecido), Buffer.from(esperado));

// modelos/selecionarModelo/enviar: os do harness (MODELOS_DO_HARNESS em koema-ui.mjs). Sem eles, só o modelo padrão do harness.
export function criarAgenteOpenBot({ arquivo, harness, token, modelos = async () => [{ id: 'koema-atual', nome: 'Koema · modelo padrão do harness' }],
    selecionarModelo = async () => {}, enviar = (sessao, pedido, origem) => harness().enviar(sessao, pedido, origem), espera = 300, teto = 10 * 60e3 }) {
    const ativos = new Set();
    const ler = () => { try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return { threads: {} }; } };
    const salvar = estado => {
        fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
        fs.writeFileSync(arquivo + '.tmp', JSON.stringify(estado), { mode: 0o600 });
        fs.renameSync(arquivo + '.tmp', arquivo);
    };
    const sessaoDe = thread => {
        const estado = ler();
        if (!Object.hasOwn(estado.threads, thread)) {
            Object.defineProperty(estado.threads, thread, { enumerable: true, value: { sessao: harness().novaSessao().sessao, criado: new Date().toISOString() } });
            salvar(estado);
        }
        return estado.threads[thread].sessao;
    };
    function vinculoJaExistente(thread) {
        let fd;
        try {
            fd = fs.openSync(arquivo, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
            const st = fs.fstatSync(fd);
            if (!st.isFile() || st.size > 4 * 1024 * 1024) throw new Error('Mapa indisponível.');
            const mapa = JSON.parse(fs.readFileSync(fd, 'utf8'));
            const threads = mapa?.threads;
            if (!threads || typeof threads !== 'object' || Array.isArray(threads)) throw new Error('Mapa indisponível.');
            if (!Object.hasOwn(threads, thread)) return null;
            const sessao = threads[thread]?.sessao;
            if (typeof sessao !== 'string' || !/^s_[0-9a-f]{16}$/.test(sessao)) throw new Error('Vínculo indisponível.');
            return sessao;
        } catch (erro) {
            if (fd === undefined && erro.code === 'ENOENT') return null;
            throw erro;
        } finally { if (fd !== undefined) fs.closeSync(fd); }
    }
    async function retomar(req, res, url) {
        const json = (status, dados) => {
            res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
            res.end(JSON.stringify(dados));
        };
        if (req.method !== 'POST') return json(405, { erro: 'metodo' });
        if (url.search || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return json(400, { erro: 'entrada' });
        const partes = [];
        let bytes = 0;
        for await (const parte of req) {
            bytes += parte.byteLength;
            if (bytes > 4 * 1024) return json(413, { erro: 'limite' });
            partes.push(parte);
        }
        let dados;
        try { dados = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(partes, bytes))); }
        catch { return json(400, { erro: 'entrada' }); }
        if (!dados || typeof dados !== 'object' || Array.isArray(dados) || Object.keys(dados).length !== 1 ||
            typeof dados.sessionId !== 'string' || !UUID_ACP.test(dados.sessionId)) return json(400, { erro: 'entrada' });
        const thread = dados.sessionId;
        try {
            const sessao = vinculoJaExistente(thread);
            if (!sessao) return json(404, { erro: 'vinculo' });
            if (ativos.has(thread)) return json(409, { erro: 'turno_ativo' });
            const recibo = harness().reciboOpenBot(sessao);
            if (!recibo) return json(503, { erro: 'historico_indisponivel' });
            if (recibo.estado === 'em_curso') return json(409, { erro: 'turno_ativo' });
            return json(200, { sessionId: thread, estado: recibo.estado, turnos: recibo.turnos });
        } catch { return json(503, { erro: 'historico_indisponivel' }); }
    }
    async function rodar(entrada, emitir, abortado) {
        const thread = String(entrada?.threadId || ''), run = String(entrada?.runId || crypto.randomUUID());
        if (!/^[A-Za-z0-9_:.-]{1,200}$/.test(thread)) throw Object.assign(new Error('threadId inválido.'), { status: 400 });
        const ultima = [...(Array.isArray(entrada.messages) ? entrada.messages : [])].reverse().find(m => m?.role === 'user');
        const pedido = textoDe(ultima?.content).trim();
        if (!pedido || pedido.length > 120000) throw Object.assign(new Error('Mensagem do usuário vazia ou acima de 120 mil caracteres.'), { status: 400 });
        if (ativos.has(thread)) throw Object.assign(new Error('Já há um turno em curso neste thread.'), { status: 409 });
        ativos.add(thread);
        let sair;
        try {
            if (abortado()) return;
            const lista = await modelos();
            if (abortado()) return;
            const modelo = lista.find(item => item.id === (entrada.modelo || 'koema-atual'));
            if (!modelo) throw Object.assign(new Error('Modelo não disponível no harness da Koema.'), { status: 422 });
            emitir({ type: 'RUN_STARTED', threadId: thread, runId: run });
            const sessao = sessaoDe(thread), alvo = harness();
            await selecionarModelo(sessao, modelo);
            if (abortado()) return;
            let desde = alvo.desde(sessao).ultimo_seq || 0;
            let turno, textoEnviado = '', atualId = null, ordem = 0, ultimoFecho = 0, descompasso = false;
            const publicarTrecho = delta => {
                if (!delta) return;
                if (!atualId) {
                    atualId = `koema-${sessao}-${turno}-r2-${++ordem}`;
                    emitir({ type: 'TEXT_MESSAGE_START', messageId: atualId, role: 'assistant' });
                }
                textoEnviado += delta;
                emitir({ type: 'TEXT_MESSAGE_CONTENT', messageId: atualId, delta });
            };
            const confirmaMensagem = evento => {
                if (!evento || !Number.isSafeInteger(turno) || evento.turn !== turno ||
                    evento.type !== 'message.end' || evento.seq <= ultimoFecho || descompasso) return;
                ultimoFecho = evento.seq;
                const duravel = typeof evento.payload?.text === 'string' ? evento.payload.text : '';
                if (!duravel.startsWith(textoEnviado)) { descompasso = true; return; }
                publicarTrecho(duravel.slice(textoEnviado.length));
                if (atualId) emitir({ type: 'TEXT_MESSAGE_END', messageId: atualId });
                atualId = null;
                textoEnviado = '';
            };
            sair = alvo.assinar?.(sessao, m => {
                if (!Number.isSafeInteger(turno) || abortado() || descompasso) return;
                if (m?.evento) confirmaMensagem(m.evento);
                else if (m?.parcial?.turno === turno && typeof m.parcial.texto === 'string') publicarTrecho(m.parcial.texto);
            });
            ({ turno } = enviar(sessao, `Pedido vindo do OpenBot (agente Koema). Não publique nem envie dados a terceiros sem autorização.\n\n${pedido}`, { id: 'openbot-acp', tipo: 'automação' }, modelo));
            if (!Number.isSafeInteger(turno) || turno < 1) throw new Error('A Koema não confirmou o número do turno.');
            const inicio = Date.now();
            let avisouAprovacao = false;
            while (!abortado()) {
                const leitura = alvo.desde(sessao, desde);
                desde = leitura.ultimo_seq || desde;
                for (const evento of leitura.eventos || []) confirmaMensagem(evento);
                if (descompasso) {
                    emitir({ type: 'RUN_ERROR', message: 'O texto confirmado mudou após a prévia. Confira a conversa na Koema.' });
                    return;
                }
                const atual = leitura.projecoes.turnos.find(item => item.turno === turno);
                if (atual?.fim) {
                    if (atual.erro) emitir({ type: 'RUN_ERROR', message: String(atual.erro).slice(0, 500) });
                    else emitir({ type: 'RUN_FINISHED', threadId: thread, runId: run });
                    return;
                }
                if (leitura.projecoes.turnos.at(-1)?.turno === turno && leitura.projecoes.status === 'waiting_approval' && !avisouAprovacao) {
                    avisouAprovacao = true;
                    const messageId = `koema-${sessao}-aprovacao-${turno}`;
                    emitir({ type: 'TEXT_MESSAGE_START', messageId, role: 'assistant' });
                    emitir({ type: 'TEXT_MESSAGE_CONTENT', messageId, delta: 'A Koema precisa da sua aprovação no aplicativo Koema (Conversa) para continuar.' });
                    emitir({ type: 'TEXT_MESSAGE_END', messageId });
                }
                if (Date.now() - inicio > teto) { emitir({ type: 'RUN_ERROR', message: 'A Koema não terminou o turno a tempo; ele continua no aplicativo Koema.' }); return; }
                await new Promise(resolve => setTimeout(resolve, espera));
            }
            try { alvo.parar(sessao, turno); } catch { /* sessão removida ou encerrada */ }
        } finally {
            try { sair?.(); } finally { ativos.delete(thread); }
        }
    }
    async function atender(req, res) {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (req.method === 'GET' && url.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true,"harness":"koema"}'); return; }
        // Provedor compatível com OpenAI para o próprio OpenBot (openbot-custom-providers-v1.json): /k/<token>/v1/{models,chat/completions}.
        // O token vai no caminho porque o cadastro sem chave do OpenBot não leva cabeçalho; só 127.0.0.1.
        const oa = /^\/k\/([a-f0-9]{64})\/v1\/(models|chat\/completions)$/.exec(url.pathname);
        if (oa) {
            if (!confere(oa[1], token)) { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"error":{"message":"unauthorised"}}'); return; }
            if (req.method === 'GET' && oa[2] === 'models') {
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ object: 'list', data: (await modelos()).map(({ id }) => ({ id, object: 'model', owned_by: 'koema' })) })); return;
            }
            if (req.method !== 'POST' || oa[2] !== 'chat/completions') { res.writeHead(404); res.end(); return; }
            let corpo = '';
            for await (const parte of req) { corpo += parte; if (corpo.length > 8e6) { res.writeHead(413); res.end(); return; } }
            let pedido;
            try { pedido = JSON.parse(corpo); } catch { res.writeHead(400); res.end(); return; }
            const mensagens = Array.isArray(pedido.messages) ? pedido.messages : [];
            const primeira = mensagens.find(m => m?.role === 'user');
            // uma conversa do OpenBot = uma sessão da Koema: a chave é a primeira mensagem (o OpenBot reenvia o histórico a cada chamada)
            const threadId = 'oa-' + crypto.createHash('sha256').update(textoDe(primeira?.content)).digest('hex').slice(0, 32);
            const id = `chatcmpl-${crypto.randomUUID()}`, criado = Math.floor(Date.now() / 1000), modelo = String(pedido.model || 'koema-atual');
            let fechado = false, texto = '', erro = null;
            res.on('close', () => { fechado = true; });
            const fluxo = pedido.stream === true;
            const pedaco = (delta, fim = null) => res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: criado, model: modelo, choices: [{ index: 0, delta, finish_reason: fim }] })}\n\n`);
            if (fluxo) { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' }); pedaco({ role: 'assistant' }); }
            try {
                await rodar({ threadId, modelo, messages: [{ role: 'user', content: textoDe(mensagens.filter(m => m?.role === 'user').at(-1)?.content) }] }, evento => {
                    if (evento.type === 'TEXT_MESSAGE_CONTENT') { texto += evento.delta; if (fluxo && !fechado) pedaco({ content: evento.delta }); }
                    if (evento.type === 'RUN_ERROR') erro = evento.message;
                }, () => fechado);
            } catch (falha) { erro = String(falha.message || falha); }
            if (erro && !texto) texto = `A Koema não conseguiu responder: ${erro}`;
            if (fluxo) { if (!fechado) { pedaco({}, 'stop'); res.end('data: [DONE]\n\n'); } return; }
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ id, object: 'chat.completion', created: criado, model: modelo,
                choices: [{ index: 0, message: { role: 'assistant', content: texto }, finish_reason: 'stop' }], usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } }));
            return;
        }
        if (!confere(req.headers['x-openbot-agent-token'], token)) { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"error":"unauthorised"}'); return; }
        if (url.pathname === '/retomar') return retomar(req, res, url);
        if (req.method === 'GET' && url.pathname === '/modelos') {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ padrao: 'koema-atual', modelos: (await modelos()).map(({ id, nome }) => ({ id, nome })) })); return;
        }
        if (req.method !== 'POST' || url.pathname !== '/') { res.writeHead(404); res.end(); return; }
        let corpo = '';
        for await (const parte of req) { corpo += parte; if (corpo.length > 2e6) { res.writeHead(413); res.end(); return; } }
        let entrada;
        try { entrada = JSON.parse(corpo); } catch { res.writeHead(400); res.end(); return; }
        let fechado = false;
        res.on('close', () => { fechado = true; });
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        const emitir = evento => { if (!fechado) res.write(`data: ${JSON.stringify(evento)}\n\n`); };
        try { await rodar(entrada, emitir, () => fechado); }
        catch (erro) { emitir({ type: 'RUN_ERROR', message: String(erro.message || erro).slice(0, 500) }); }
        res.end();
    }
    return { atender, rodar };
}

/** Escuta só em 127.0.0.1. Sem pasta de integração (o dono nunca ligou o OpenBot) não abre porta nenhuma. */
// Porta: KOEMA_OPENBOT_PORTA_AGENTE (ensaio), senão 3036; ocupada por outro programa, o sistema dá uma livre. A porta real vai para
// <pasta>/agente.porta (0600), que o Electron lê para cadastrar o adaptador e o provedor no OpenBot.
const portaPreferida = () => { const n = Number(process.env.KOEMA_OPENBOT_PORTA_AGENTE); return Number.isInteger(n) && n > 1023 && n < 65536 ? n : PORTA_AGENTE_OPENBOT; };
export function ligarAgenteOpenBot({ pasta, dados, harness, modelos, selecionarModelo, enviar, porta = portaPreferida(), log = () => {} }) {
    const token = tokenAgenteOpenBot(pasta);
    const agente = criarAgenteOpenBot({ arquivo: path.join(dados, 'openbot-agente.json'), harness, token, modelos, selecionarModelo, enviar });
    const servidor = http.createServer((req, res) => { agente.atender(req, res).catch(() => { try { res.destroy(); } catch { /* já fechou */ } }); });
    const anotar = () => {
        const real = servidor.address()?.port;
        if (!real) return;
        fs.writeFileSync(path.join(pasta, 'agente.porta.tmp'), String(real), { mode: 0o600 });
        fs.renameSync(path.join(pasta, 'agente.porta.tmp'), path.join(pasta, 'agente.porta'));
    };
    servidor.on('listening', anotar);
    servidor.on('error', erro => {
        if (erro.code === 'EADDRINUSE' && porta !== 0) { log(`agente OpenBot: a porta ${porta} está com outro programa; usando outra livre`); servidor.listen(0, '127.0.0.1'); return; }
        log(`agente OpenBot não abriu a porta ${porta}: ${erro.code || erro.message}`);
    });
    servidor.listen(porta, '127.0.0.1');
    return { porta, servidor, portaReal: () => servidor.address()?.port ?? null };
}
