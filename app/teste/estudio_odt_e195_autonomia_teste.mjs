import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarEstudio } from '../servidor/estudio/estudio.mjs';

async function contextoE195(t, prefixo) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    let sessao;
    const harness = () => ({
        novaSessao: () => ({ sessao: sessao = `sessao-${prefixo}` }),
        assinar: () => {},
        enviar: () => ({ turno: 1 }),
        desde: () => ({ eventos: [] }),
    });
    const api = criarEstudio({ raiz: path.join(dir, 'estudio'), harness });
    const { id } = api.criarProjeto({ nome: 'Projeto sintético E195', kind: 'prototype' });
    return { api, id, sessao };
}

test('E195: chamada MCP de sessão comum não lança e não é autônoma', async t => {
    const { api, id, sessao } = await contextoE195(t, 'koema-e195-comum-');
    await api.enviar({ projeto: id, texto: 'Pedido comum sintético.' });
    let autonomo;
    assert.doesNotThrow(() => { autonomo = api.mcpAutonomo(sessao, 'estudio', 'escrever_arquivo'); });
    assert.equal(autonomo, false);
});

test('E195: projeto OD other de rotina não prepara molduras e kind other segue restrito', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-e195-other-real-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const harness = () => ({ novaSessao: () => ({ sessao: 'sessao-other' }), assinar: () => {},
        enviar: () => ({ turno: 1 }), desde: () => ({ eventos: [] }) });
    const api = criarEstudio({ raiz: path.join(dir, 'estudio'), harness });
    assert.throws(() => api.criarProjeto({ nome: 'Projeto comum sintético', kind: 'other' }), /Tipo de projeto inválido/);
    assert.throws(() => api.criarProjeto({ nome: 'Projeto comum sintético', kind: 'other',
        execucaoAutomacao: true }), /Tipo de projeto inválido/);
    const projeto = api.criarProjetoAutomacao({ nome: 'Rotina OD sintética', kind: 'other' });
    const pasta = path.join(dir, 'estudio', 'projetos', projeto.id);
    assert.equal(fs.existsSync(path.join(pasta, '.od-frames')), false);
    assert.deepEqual(fs.readdirSync(pasta), []);
});

test('E195: rotina concede grant só às ferramentas de escrita do MCP estudio até encerrar', async t => {
    const { api, id, sessao } = await contextoE195(t, 'koema-e195-grant-');
    const enviado = await api.enviar({ projeto: id, texto: 'Crie um artefato sintético.', execucaoAutonoma: true });
    assert.equal(enviado.fase, 'producao');
    assert.equal(api.mcpAutonomo(sessao, 'estudio', 'escrever_arquivo'), true);
    assert.equal(api.mcpAutonomo(sessao, 'estudio', 'editar_trecho'), true);
    assert.equal(api.mcpAutonomo(sessao, 'outro', 'escrever_arquivo'), false);
    assert.equal(api.mcpAutonomo(sessao, 'estudio', 'ler_arquivo'), false);
    api.encerrarExecucaoAutonoma(sessao);
    assert.equal(api.mcpAutonomo(sessao, 'estudio', 'escrever_arquivo'), false);
});

test('E195: instrucoesSistema compõe o sistema enviado à sessão', async t => {
    const { api, id, sessao } = await contextoE195(t, 'koema-e195-instrucoes-');
    await api.enviar({ projeto: id, texto: 'Pedido sintético da rotina.', execucaoAutonoma: true,
        instrucoesSistema: 'Instrução sintética exclusiva da rotina.' });
    assert.match(api.sistemaDaSessao(sessao), /Instrução sintética exclusiva da rotina/);
});
