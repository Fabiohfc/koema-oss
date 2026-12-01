import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarNavegadorVivo } from '../servidor/navegador/vivo.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { clica } from './_confirmacao.mjs';

const ID = '1795675540881', NOVA = '1795675540882';
const URL = 'http://127.0.0.1:24693/trilha-sintetica?marca=fruta#parte';
const TEXTO = 'Texto de bancada que não vai para o recibo.';
const estado = (contexto, abas) => ({ contexto, abas });
const rel = (sessao, aba, endereco) => ({ sessao, aba, endereco });
const recibo = (antes, depois, observado, retorno = 'ok') => ({ versao: 1, antes, depois, observado, retorno });
const f = (t) => {
    const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'navegador-recibo-'));
    t.after(() => fs.rmSync(dados, { recursive: true, force: true }));
    let s = null, idAba = '', endereco = '', erro = false, depoisDeObservar = null;
    const contagem = { lancadas: 0, observacoes: 0 };
    const nav = {
        sessaoAtual: () => s ? { id: s, porta: 24694 } : null,
        urlAtual: () => endereco,
        urlSegura: () => true,
        mascararUrl: () => '(campo anterior do painel)',
        observarContexto: () => {
            contagem.observacoes++;
            const d = { id: s, aba: idAba, endereco, abas: s ? 1 : 0 };
            if (depoisDeObservar) depoisDeObservar(contagem.observacoes);
            return d;
        },
        capturar: async () => null,
        abrir: async (u) => { contagem.lancadas++; s ||= ID; idAba ||= 'aba-interna-sintetica'; endereco = u; return { ok: true }; },
        inserirTexto: async () => { contagem.lancadas++; return { ok: true }; },
        cliqueEm: async () => { contagem.lancadas++; return erro ? { ok: false, erro: 'Falha sintética de clique' } : { ok: true }; },
    };
    const v = criarNavegadorVivo({ dados, nav, agora: () => Number(ID) });
    return { dados, nav, v, contagem, falha: () => erro = true, depoisDeObservar: fn => depoisDeObservar = fn, rodaSessao: () => { s = NOVA; idAba = 'outra-aba'; endereco = URL; } };
};
const ultimo = (v, id = ID) => v.sessao(id).passos.at(-1);

test('recibo registra antes/depois do dono e não segue dados privados para a gravação', async t => {
    const { v, contagem } = f(t);
    v.controlar({ modo: 'dono' });
    await v.gesto({ tipo: 'ir', url: URL });
    assert.deepEqual(ultimo(v).recibo, recibo(estado('fechado', 0), estado('web', 1), rel('abriu', 'nao_observado', 'nao_observado')));
    await v.gesto({ tipo: 'ir', url: 'http://127.0.0.1:24693/trilha-seguinte' });
    assert.deepEqual(ultimo(v).recibo, recibo(estado('web', 1), estado('web', 1), rel('mesma', 'igual', 'mudou')));
    await v.gesto({ tipo: 'ir', url: 'http://127.0.0.1:24693/trilha-seguinte?outra=banana#outra' });
    assert.deepEqual(ultimo(v).recibo, recibo(estado('web', 1), estado('web', 1), rel('mesma', 'igual', 'igual')));
    await v.gesto({ tipo: 'texto', texto: TEXTO });
    assert.deepEqual(ultimo(v).recibo, recibo(estado('web', 1), estado('web', 1), rel('mesma', 'igual', 'igual')));
    const novas = JSON.stringify(v.sessao(ID).passos.map(p => p.recibo));
    for (const valor of [ID, 'aba-interna', 'trilha-', 'fruta', 'banana', '127.0.0.1', TEXTO]) assert.ok(!novas.includes(valor), valor);
    assert.deepEqual(contagem, { lancadas: 4, observacoes: 8 });
});

test('retorno negativo tem recibo de falha, portão negado não observa nem lança gesto', async t => {
    const { v, contagem, falha } = f(t);
    await assert.rejects(() => v.gesto({ tipo: 'ir', url: URL }), { status: 409 });
    assert.deepEqual(contagem, { lancadas: 0, observacoes: 0 });
    assert.deepEqual(v.sessoes(), { sessoes: [] });
    v.controlar({ modo: 'dono' });
    await v.gesto({ tipo: 'ir', url: URL });
    falha();
    await assert.rejects(() => v.gesto({ tipo: 'clique', x: 2, y: 4 }), { status: 409 });
    assert.equal(ultimo(v).ok, false);
    assert.equal(ultimo(v).recibo.retorno, 'falha');
    assert.ok(!JSON.stringify(ultimo(v).recibo).includes('Falha sintética'));
});

test('observação indisponível não barra gesto; estado desconhecido não vira igualdade', async t => {
    const { nav, v, contagem } = f(t);
    v.controlar({ modo: 'dono' });
    await v.gesto({ tipo: 'ir', url: URL });
    nav.observarContexto = () => { throw Error('fixture sem metadados'); };
    assert.equal((await v.gesto({ tipo: 'texto', texto: TEXTO })).feito, 'digitou');
    assert.deepEqual(ultimo(v).recibo, recibo(estado('indisponivel', null), estado('indisponivel', null), rel('nao_observado', 'nao_observado', 'nao_observado')));
    assert.equal(contagem.lancadas, 2);
});

test('troca de sessão na fila não anexa amostra anterior à nova sessão', async t => {
    const { v, depoisDeObservar, rodaSessao, contagem } = f(t);
    v.controlar({ modo: 'dono' });
    await v.gesto({ tipo: 'ir', url: URL });
    depoisDeObservar(n => { if (n === 4) queueMicrotask(rodaSessao); });
    await v.gesto({ tipo: 'texto', texto: TEXTO });
    assert.equal(contagem.observacoes, 4);
    assert.equal(ultimo(v, NOVA)?.recibo, undefined);
    assert.equal(ultimo(v, ID).acao, 'abriu');
});

test('releitura filtra extras da forma pública e antigo passo sem recibo continua legível', t => {
    const { v, dados } = f(t);
    const dir = path.join(dados, 'navegador-sessoes', ID);
    fs.mkdirSync(dir, { recursive: true });
    const prova = recibo(estado('fechado', 0), estado('web', 1), rel('abriu', 'nao_observado', 'nao_observado'));
    fs.writeFileSync(path.join(dir, 'passos.jsonl'), [
        { n: 1, acao: 'antigo', alvo: '(anterior)', print: null },
        { n: 2, acao: 'abriu', print: null, recibo: { ...prova, antes: { ...prova.antes, extra: 'fruta' }, extra: 'banana' } },
        { n: 3, acao: 'legível', print: null, recibo: { ...prova, retorno: 'sentinela' } },
    ].map(l => JSON.stringify(l)).join('\n') + '\n');
    const [a, b, c] = v.sessao(ID).passos;
    assert.deepEqual(a, { n: 1, acao: 'antigo', alvo: '(anterior)', print: null });
    assert.deepEqual(b.recibo, prova);
    assert.equal(c.recibo, undefined);
});

test('harness real pede cartão antes de observar agente; leitura aprovada não ganha recibo', async t => {
    const { v, nav, dados, contagem } = f(t), leituras = [];
    const raiz = path.join(dados, 'Koema-area');
    fs.mkdirSync(raiz);
    const chamadas = [
        [{ tipo: 'chamada', nome: 'navegador_abrir', args: JSON.stringify({ url: URL }) }],
        [{ tipo: 'chamada', nome: 'navegador_ler', args: '{}' }],
        [{ tipo: 'texto', delta: 'Fim da bancada.' }],
    ];
    const h = criarHarness({
        dir: path.join(dados, 'harness'), raiz, home: dados,
        sincronizadas: { pastas: [], falhas: [] },
        motor: async function* () { yield* (chamadas.shift() ?? []); },
        efeitos: {
            lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true }),
            navegador: v.embrulha({
                confere: (_nome, args) => ({ args, resumo: 'Efeito sintético.' }),
                rodar: (nome, args) => nome === 'navegador_abrir' ? nav.abrir(args.url) : (leituras.push(nome), { texto: 'Página sintética.' }),
            }),
        },
    });
    const { sessao } = h.novaSessao(), proj = () => h.desde(sessao).projecoes;
    const aprovar = async id => {
        try { h.responderAprovacao(id, { escolha: 'uma_vez' }); }
        catch (e) {
            assert.equal(e?.status, 428);
            assert.ok(e.extra?.pedido);
            h.responderAprovacao(id, { escolha: 'uma_vez', texto: clica(e.extra) });
        }
        await h.espera(sessao);
    };
    h.definirModo(sessao, 'escrita_aprovada');
    h.enviar(sessao, 'Abra a página sintética e leia.');
    await h.espera(sessao);
    const abrir = proj().aprovacoes.at(-1);
    assert.equal(proj().status, 'waiting_approval');
    assert.equal(abrir.ferramenta, 'navegador_abrir');
    assert.deepEqual(abrir.escolhas, ['negar', 'uma_vez']);
    assert.deepEqual(contagem, { lancadas: 0, observacoes: 0 });
    await aprovar(abrir.id);
    assert.equal(ultimo(v).quem, 'agente');
    assert.deepEqual(ultimo(v).recibo, recibo(estado('fechado', 0), estado('web', 1), rel('abriu', 'nao_observado', 'nao_observado')));
    const ler = proj().aprovacoes.at(-1);
    assert.equal(ler.ferramenta, 'navegador_ler');
    assert.deepEqual(leituras, []);
    await aprovar(ler.id);
    assert.deepEqual(leituras, ['navegador_ler']);
    assert.equal(ultimo(v).recibo, undefined);
    assert.deepEqual(contagem, { lancadas: 1, observacoes: 2 });
});
