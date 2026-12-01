#!/usr/bin/env node
import crypto from 'node:crypto';

const args = process.argv.slice(2).filter(valor => valor !== '--koema-adapter');
const base = new URL(process.env.KOEMA_AGENT_BASE || 'http://127.0.0.1:3030');
if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || base.username || base.password || base.pathname !== '/') throw new Error('A ponte da Koema deve ser loopback.');
const rota = '/api/k/d/opendesign/agente/';
let token;
async function api(caminho, corpo) {
    if (!token) {
        const pagina = await fetch(base, { redirect: 'error', signal: AbortSignal.timeout(10000) });
        token = (await pagina.text()).match(/<meta name="koema-token" content="([a-f0-9]{64})"/)?.[1];
        if (!token) throw new Error('O aplicativo Koema não forneceu uma sessão válida.');
    }
    const resposta = await fetch(new URL(rota + caminho, base), {
        method: corpo === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { 'x-koema-token': token, 'content-type': 'application/json', origin: base.origin, 'x-koema-origem': 'opendesign-agente' },
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
    const dado = await resposta.json();
    if (!resposta.ok) throw new Error(dado.erro || `A ponte recusou o pedido (${resposta.status}).`);
    return dado;
}
const emitir = dado => process.stdout.write(JSON.stringify(dado) + '\n');
async function executar() {
    if (args.includes('--version')) { console.log('Koema OpenDesign Adapter 1.0.0'); return; }
    if (args.includes('--help')) { console.log('Koema OpenDesign Adapter: exec [resume UUID] --model ID; pedido via stdin. As permissões pertencem ao harness Koema.'); return; }
    if (args.includes('debug') && args.includes('models')) {
        const { modelos } = await api('modelos');
        console.log(JSON.stringify({ models: modelos.map(modelo => ({ id: modelo.id, display_name: modelo.nome })) }));
        return;
    }
    if (!args.includes('exec')) throw new Error('Comando não suportado pelo adaptador Koema.');
    let prompt = '';
    process.stdin.setEncoding('utf8');
    for await (const parte of process.stdin) {
        prompt += parte.toString('utf8');
        if (prompt.length > 120000) throw new Error('Pedido acima de 120 mil caracteres.');
    }
    const modelo = args.includes('--model') ? args[args.indexOf('--model') + 1] : 'koema-atual';
    const thread = args.includes('resume') ? args.find(valor => /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(valor)) : null;
    if (args.includes('resume') && !thread) throw new Error('Retomada sem identificador de conversa.');
    const chave = crypto.randomUUID();
    let parando = false;
    const parar = () => {
        if (parando) return;
        parando = true;
        void api('parar', { chave }).catch(() => {}).finally(() => process.exit(130));
    };
    process.once('SIGINT', parar); process.once('SIGTERM', parar);
    const execucao = await api('executar', { chave, cwd: process.cwd(), prompt, modelo, thread });
    emitir({ type: 'thread.started', thread_id: execucao.thread });
    emitir({ type: 'turn.started' });
    let desde = 0, esperaAnterior = '';
    while (!parando) {
        const estado = await api(`estado?chave=${chave}&desde=${desde}`);
        desde = estado.ultimoSeq || desde;
        for (const evento of estado.eventos || []) {
            if (evento.type === 'message.end' && evento.payload.text) emitir({ type: 'item.completed', item: { id: `koema-${evento.seq}`, type: 'agent_message', text: evento.payload.text } });
            if (evento.type === 'tool.end') emitir({ type: 'item.completed', item: { id: `koema-tool-${evento.seq}`, type: 'agent_message', text: `${evento.payload.ok ? '✓' : 'Falha:'} ${evento.payload.resumo}` } });
        }
        if (estado.status === 'waiting_approval' && esperaAnterior !== estado.status) {
            emitir({ type: 'item.completed', item: { id: `koema-espera-${desde}`, type: 'agent_message', text: `A Koema aguarda sua aprovação ou resposta. Abra “Conversa e aprovações” no cabeçalho desta integração. Sessão: ${execucao.sessao}.` } });
        }
        esperaAnterior = estado.status;
        if (estado.concluida) {
            if (estado.motivo !== 'completed') throw new Error(estado.erro || `O harness encerrou o turno: ${estado.motivo || estado.estado}.`);
            emitir({ type: 'turn.completed', usage: {} });
            return;
        }
        await new Promise(resolve => setTimeout(resolve, 600));
    }
}
executar().catch(erro => {
    emitir({ type: 'turn.failed', error: { message: erro.message } });
    process.exitCode = 1;
});
