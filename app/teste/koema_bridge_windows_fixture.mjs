import http from 'node:http';
import fs from 'node:fs';

const token = 'a'.repeat(64);
http.createServer(async (pedido, resposta) => {
    let corpo = ''; for await (const parte of pedido) corpo += parte;
    const json = dado => { resposta.setHeader('content-type', 'application/json'); resposta.end(JSON.stringify(dado)); };
    if (pedido.url === '/') return resposta.end(`<meta name="koema-token" content="${token}">`);
    if (pedido.headers['x-koema-token'] !== token) { resposta.statusCode = 403; return json({ erro: 'token ausente' }); }
    fs.appendFileSync('/state/bridge-pedidos.jsonl', JSON.stringify({ rota: pedido.url, metodo: pedido.method, corpo: corpo ? JSON.parse(corpo) : null }) + '\n');
    if (pedido.url.endsWith('/modelos')) return json({ modelos: [{ id: 'koema-atual', nome: 'Koema · ensaio sintético Windows' }] });
    if (pedido.url.endsWith('/executar')) return json({ thread: '11111111-2222-4333-8444-555555555555', sessao: 's_1111222233334444' });
    if (pedido.url.includes('/estado?')) return json({ ultimoSeq: 1, status: 'idle', concluida: true, motivo: 'completed',
        eventos: [{ seq: 1, type: 'message.end', payload: { text: 'WIN_BRIDGE_OK · resposta sintética do ensaio.' } }] });
    resposta.statusCode = 404; json({ erro: 'rota não prevista no ensaio' });
}).listen(3030, '127.0.0.1');
