import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { criarAgenteOpenDesign } from '../servidor/criar/agente_opendesign.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { abrirConfirmacao, liberarConfirmacao } from '../servidor/onda2/comum.mjs';

function mundo(contexto, passos = []) {
    const casa = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od-agente-')));
    contexto.after(() => fs.rmSync(casa, { recursive: true, force: true }));
    const raiz = path.join(casa, 'area'), projetos = path.join(casa, 'projetos'), cwd = path.join(projetos, 'prova');
    fs.mkdirSync(raiz); fs.mkdirSync(cwd, { recursive: true });
    let harness;
    const agente = criarAgenteOpenDesign({ arquivo: path.join(casa, 'estado', 'integracao.json'), raizProjetos: projetos,
        harness: () => harness, modelos: async () => [{ id: 'koema-atual', nome: 'Koema atual' }], selecionarModelo: async () => {} });
    harness = criarHarness({ dir: path.join(casa, 'harness'), raiz, home: casa, sincronizadas: { pastas: [], falhas: [] },
        motor: async function* () { for (const evento of passos.shift() || [{ tipo: 'texto', delta: 'Respondido pelo harness' }]) yield evento; },
        leitura: agente.leituras(), efeitos: { mcp: { confere: agente.confere, chamar: agente.chamar } },
        limiteMensagemPorSessao: id => agente.daSessao(id) ? 128000 : null,
    });
    const entrada = mais => ({ chave: crypto.randomUUID(), cwd, prompt: 'Crie uma página de teste.', modelo: 'koema-atual', ...mais });
    return { casa, raiz, cwd, agente, harness, entrada };
}
const chamada = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) });

test('o agente usa o harness real e só grava após aprovação real do cartão', async contexto => {
    const mundoTeste = mundo(contexto, [
        [chamada('opendesign_listar', {})],
        [chamada('mcp_chamar', { servidor: 'opendesign', ferramenta: 'escrever_arquivo', argumentos: { caminho: 'index.html', conteudo: '<h1>Teste</h1>', shaAnterior: null } })],
        [{ tipo: 'texto', delta: 'Arquivo criado e confirmado pelo executor.' }],
    ]);
    const { agente, harness, cwd, entrada } = mundoTeste;
    const pedido = entrada({ prompt: 'x'.repeat(9000) });
    const execucao = await agente.executar(pedido);
    await harness.espera(execucao.sessao);
    assert.equal(agente.estado(pedido.chave).status, 'waiting_approval');
    assert.equal(fs.existsSync(path.join(cwd, 'index.html')), false);
    const novamente = await agente.executar(pedido);
    assert.equal(novamente.thread, execucao.thread);
    const cartao = harness.desde(execucao.sessao).projecoes.aprovacoes.find(item => item.estado === 'pendente');
    let confirmacao;
    try { harness.responderAprovacao(cartao.id, { escolha: 'uma_vez' }); }
    catch (erro) { assert.equal(erro.status, 428); abrirConfirmacao(erro.extra.pedido); confirmacao = liberarConfirmacao(erro.extra.pedido).token; }
    harness.responderAprovacao(cartao.id, { escolha: 'uma_vez', texto: confirmacao });
    await harness.espera(execucao.sessao);
    assert.equal(fs.readFileSync(path.join(cwd, 'index.html'), 'utf8'), '<h1>Teste</h1>');
    assert.equal(agente.estado(pedido.chave).concluida, true);
    assert.equal(agente.estado(pedido.chave).motivo, 'completed');
    const retomada = await agente.executar(entrada({ thread: execucao.thread, prompt: 'Continue.' }));
    assert.equal(retomada.sessao, execucao.sessao);
    assert.equal(retomada.turno, 2);
    await harness.espera(execucao.sessao);
    const avulsa = harness.novaSessao().sessao;
    assert.throws(() => harness.enviar(avulsa, 'x'.repeat(9000)), erro => erro.status === 400);
});

test('limita arquivos ao projeto, recusa links, travessia e edição concorrente', async contexto => {
    const { agente, harness, cwd, casa, entrada } = mundo(contexto);
    const execucao = await agente.executar(entrada());
    await harness.espera(execucao.sessao);
    const chamar = (caminho, conteudo = 'conteúdo', shaAnterior = null) => agente.confere({
        ferramenta: 'escrever_arquivo', argumentos: { caminho, conteudo, shaAnterior },
    }, { sessao: execucao.sessao });
    for (const nome of ['../fora.html', '/tmp/fora.html', '.env', '.git/config', 'pasta/../fora.html']) assert.throws(() => chamar(nome));
    fs.symlinkSync(casa, path.join(cwd, 'atalho'));
    assert.throws(() => chamar('atalho/fora.html'));
    assert.throws(() => agente.confere({ ferramenta: 'escrever_arquivo', argumentos: {} }, { sessao: 's_0000000000000000' }));
    const preparado = chamar('index.html');
    fs.writeFileSync(path.join(cwd, 'index.html'), 'edição de outra pessoa');
    await assert.rejects(() => agente.chamar(preparado), erro => erro.status === 409);
    assert.equal(fs.readFileSync(path.join(cwd, 'index.html'), 'utf8'), 'edição de outra pessoa');
    await assert.rejects(() => agente.executar(entrada({ cwd: casa })), erro => erro.status === 403);
    const outro = path.join(path.dirname(cwd), 'outro'); fs.mkdirSync(outro);
    await assert.rejects(() => agente.executar(entrada({ cwd: outro, thread: execucao.thread })), erro => erro.status === 403);
    const cancelado = entrada();
    agente.parar(cancelado.chave);
    await assert.rejects(() => agente.executar(cancelado), erro => erro.status === 409 && /cancelada/.test(erro.message));
});

test('ferramentas de leitura OpenDesign só são oferecidas à sessão vinculada', async contexto => {
    let ferramentasAvulsas = [];
    const mundoTeste = mundo(contexto);
    const agenteAvulso = criarHarness({ dir: path.join(mundoTeste.casa, 'harness-avulso'),
        raiz: mundoTeste.raiz, home: mundoTeste.casa,
        motor: async function* ({ ferramentas }) {
            ferramentasAvulsas = ferramentas.map(item => item.function.name);
            yield { tipo: 'texto', delta: 'Leitura concluída.' };
        }, leitura: mundoTeste.agente.leituras(),
        efeitos: { mcp: { confere: mundoTeste.agente.confere, chamar: mundoTeste.agente.chamar } },
    });
    const avulsa = agenteAvulso.novaSessao().sessao;
    agenteAvulso.enviar(avulsa, 'Consulte o projeto.');
    await agenteAvulso.espera(avulsa);
    assert.equal(ferramentasAvulsas.includes('opendesign_listar'), false);
    assert.equal(ferramentasAvulsas.includes('opendesign_ler'), false);
});

test('CLI transporta modelo, prompt UTF-8 e eventos sem executar outro agente', async contexto => {
    const { cwd } = mundo(contexto), pedidos = [];
    const token = 'a'.repeat(64), thread = crypto.randomUUID();
    const servidor = http.createServer(async (req, res) => {
        res.setHeader('content-type', 'application/json');
        if (req.url === '/') return res.end(`<meta name="koema-token" content="${token}">`);
        assert.equal(req.headers['x-koema-token'], token);
        if (req.url.endsWith('/executar')) {
            let bruto = ''; for await (const parte of req) bruto += parte;
            pedidos.push(JSON.parse(bruto));
            return res.end(JSON.stringify({ thread, sessao: 's_1234567890123456', turno: 1 }));
        }
        if (req.url.includes('/estado?')) return res.end(JSON.stringify({ concluida: true, motivo: 'completed', ultimoSeq: 3,
            eventos: [{ type: 'message.end', seq: 2, payload: { text: 'Resposta do harness de teste' } }] }));
        res.statusCode = 404; res.end('{}');
    });
    await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve));
    contexto.after(() => new Promise(resolve => servidor.close(resolve)));
    const processo = spawn(process.execPath, [path.resolve('scripts/koema-opendesign-agent.mjs'), '--koema-adapter', 'exec', '--json', '--model', 'koema-atual', '-'], {
        cwd, env: { ...process.env, KOEMA_AGENT_BASE: `http://127.0.0.1:${servidor.address().port}` }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let saida = '', erro = ''; processo.stdout.on('data', parte => { saida += parte; }); processo.stderr.on('data', parte => { erro += parte; });
    processo.stdin.end('Criação em português: ação, revisão.');
    const codigo = await new Promise(resolve => processo.on('exit', resolve));
    assert.equal(codigo, 0, erro || saida);
    assert.equal(pedidos[0].prompt, 'Criação em português: ação, revisão.');
    assert.equal(pedidos[0].cwd, cwd);
    assert.equal(pedidos[0].modelo, 'koema-atual');
    const eventos = saida.trim().split('\n').map(linha => JSON.parse(linha));
    assert.equal(eventos[0].thread_id, thread);
    assert.ok(eventos.some(evento => evento.item?.text === 'Resposta do harness de teste'));
    assert.equal(eventos.at(-1).type, 'turn.completed');
});
