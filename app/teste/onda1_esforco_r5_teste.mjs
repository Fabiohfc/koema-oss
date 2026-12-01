import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { once } from 'node:events';
import { motorLlama } from '../servidor/harness/motor.mjs';
import { criarFontes } from '../servidor/fontes/fontes.mjs';
import { cofreDeMemoria } from '../servidor/fontes/cofre.mjs';
import { criarConversaPorFonte } from '../servidor/fontes/conversa.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';

const A = 'local-a-fixture', B = 'local-b-fixture', X = 'local-sem-contrato', L = 'local-so-baixo';
const S = 's_0123456789abcdef', OUTRA = 's_fedcba9876543210';
const capacidade = (baixo, alto, observado = true) => ({ reasoning_effort: { baixo, ...(alto ? { alto } : {}), observado } });
const modelos = [{ id: A, capabilities: capacidade('low', 'high') }, { id: B, capabilities: capacidade('minimal', 'medium') }, { id: X }, { id: L, capabilities: capacidade('low') }];
const mensagens = [{ role: 'user', content: 'Pergunta sintética.' }];
const junta = async (fluxo) => { const partes = []; for await (const p of fluxo) partes.push(p); return partes; };

async function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-esforco-r5-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const f = { selecionado: A, posts: [], observado: 'low', recusa: false };
    const servidor = http.createServer(async (req, res) => {
        const json = (v) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(v)); };
        if (req.method === 'GET' && req.url === '/v1/models') return json({ data: modelos });
        if (req.method === 'GET' && req.url === '/running') return json({ running: [{ model: f.selecionado, state: 'ready' }] });
        if (req.method === 'POST' && req.url === '/v1/chat/completions') {
            let bruto = ''; for await (const p of req) bruto += p;
            const corpo = JSON.parse(bruto); f.posts.push(corpo);
            if (f.recusa) { res.statusCode = 400; return json({ error: { message: 'reasoning_effort recusado na fixture' } }); }
            res.setHeader('content-type', 'text/event-stream');
            for (const x of [
                { model: corpo.model, choices: [{ delta: { content: 'Resposta sintética.' }, finish_reason: 'stop' }] },
                { model: corpo.model, choices: [], usage: { prompt_tokens: 2, completion_tokens: 3, reasoning_effort: f.observado } },
            ]) res.write('data: ' + JSON.stringify(x) + '\n\n');
            return res.end('data: [DONE]\n\n');
        }
        res.statusCode = 404; res.end();
    });
    servidor.listen(0, '127.0.0.1'); await once(servidor, 'listening');
    t.after(() => { servidor.closeAllConnections(); servidor.close(); });
    return { f, url: 'http://127.0.0.1:' + servidor.address().port, dir };
}

test('R5 integrado só transmite esforço explícito do modelo opt-in e não devolve o observado no POST seguinte', async (t) => {
    const { f, url } = await fixture(t);
    const cria = () => motorLlama({ url });
    let motor = cria();
    for (const preferenciaEsforco of [undefined, 'baixo', 'alto']) await junta(motor({ mensagens, preferenciaEsforco }));
    f.selecionado = B; f.observado = 'minimal';
    for (const preferenciaEsforco of ['alto', 'baixo']) await junta(motor({ mensagens, preferenciaEsforco }));
    motor = cria(); await junta(motor({ mensagens, preferenciaEsforco: 'alto' }));
    f.selecionado = X; await junta(motor({ mensagens, preferenciaEsforco: 'alto' }));
    f.selecionado = L; await junta(motor({ mensagens, preferenciaEsforco: 'alto' }));
    assert.deepEqual(f.posts.map(p => [p.model, p.reasoning_effort]), [[A, undefined], [A, 'low'], [A, 'high'], [B, 'medium'], [B, 'minimal'], [B, 'medium'], [X, undefined], [L, undefined]]);
    assert.ok(f.posts.every(p => !Object.hasOwn(p, 'observado') && !Object.hasOwn(p, 'usage')));
});

test('R5 guarda observado da resposta opt-in no turno, após reabertura, não como escolha do próximo POST', async (t) => {
    const { f, dir, url } = await fixture(t), motor = motorLlama({ url });
    const cria = () => criarHarness({ dir, raiz: dir, home: dir, motor: (req) => motor({ ...req, preferenciaEsforco: 'alto' }) });
    const h = cria(), { sessao } = h.novaSessao();
    h.enviar(sessao, 'Primeiro');
    for (let i = 0; i < 80 && h.desde(sessao).projecoes.status !== 'idle'; i++) await new Promise(r => setTimeout(r, 10));
    const p = cria().desde(sessao).projecoes;
    assert.equal(p.turnos[0].estado, 'completed');
    assert.deepEqual(p.turnos[0].esforco, { adaptador: 'local', modelo: A, preferencia: 'alto', solicitado: { nivel: 'alto', valor: 'high' }, observado: { nivel: 'baixo', valor: 'low' } });
    f.observado = 42;
    h.enviar(sessao, 'Segundo');
    for (let i = 0; i < 80 && h.desde(sessao).projecoes.status !== 'idle'; i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(cria().desde(sessao).projecoes.turnos[1].esforco.observado, null);
    assert.deepEqual(f.posts.map(p => p.reasoning_effort), ['high', 'high']);
});

test('R5 fonte extra usa declaração por modelo, outro chat não herda e recusa não repete POST', async (t) => {
    const { f, dir, url } = await fixture(t), cofre = cofreDeMemoria();
    const fontes = criarFontes({ arquivo: path.join(dir, 'fontes.json'), cofre });
    const { fonte } = await fontes.adicionar({ nome: 'Fixture extra', tipo: 'local', base: url + '/v1' });
    await fontes.buscarModelos({ id: fonte.id }); await fontes.ligar({ id: fonte.id, ligada: true });
    const c = criarConversaPorFonte({ fontes, cofre, arquivo: path.join(dir, 'escolhas.json') });
    for (const [sessao, modelo, esforco] of [[S, A, 'baixo'], [S, A, 'alto'], [OUTRA, A, undefined], [S, X, 'alto'], [S, L, 'alto']]) {
        c.escolher({ sessao, fonte: fonte.id, modelo, esforco }); await junta(c.motor({ sessao, mensagens }));
    }
    assert.deepEqual(f.posts.map(p => [p.model, p.reasoning_effort]), [[A, 'low'], [A, 'high'], [A, undefined], [X, undefined], [L, undefined]]);
    c.escolher({ sessao: S, fonte: fonte.id, modelo: A, esforco: 'alto' });
    f.recusa = true;
    await assert.rejects(() => junta(c.motor({ sessao: S, mensagens })), /400/);
    assert.equal(f.posts.length, 6);
    assert.equal(c.ver({ sessao: S }).esforco, 'alto');
});

test('R5 troca pendente e recusa não autorizam o gesto Enter e não atravessam sessões', async () => {
    const m = await import('../src/v2/trocaModelo.mjs').catch(() => null);
    assert.ok(m, 'barreira partilhada entre seleção e envio não existe');
    const c = m.criarBarreiraModelo(), rascunho = 'não perder o rascunho';
    const envios = [];
    let libera;
    const p = c.trocar(S, () => new Promise(r => { libera = r; }));
    const enter = (sessao) => { if (!c.pendente(sessao)) envios.push([sessao, rascunho]); };
    enter(S); enter(OUTRA);
    assert.deepEqual(envios, [[OUTRA, rascunho]]);
    await Promise.resolve(); libera(false);
    assert.equal(await p, false);
    assert.deepEqual(envios, [[OUTRA, rascunho]]);
    enter(S);
    assert.deepEqual(envios.at(-1), [S, rascunho]);
});
