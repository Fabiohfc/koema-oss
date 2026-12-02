import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { criarGrafoCodigo, registrarGrafoCodigo } from '../servidor/git/grafo_codigo.mjs';
import { git as gitTravado } from '../servidor/git/git.mjs';

function fixture(t) {
    const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-grafo-arquivo-'));
    t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
    const raiz = path.join(casa, 'repo');
    fs.mkdirSync(raiz);
    const git = (...args) => execFileSync('git', ['-C', raiz, ...args],
        { env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const escreve = (nome, texto) => fs.writeFileSync(path.join(raiz, nome), texto);
    const grava = () => { git('add', '--', '.'); git('commit', '-m', 'Versão sintética'); return git('rev-parse', 'HEAD'); };
    git('init', '-q', '--initial-branch=main');
    git('config', 'user.name', 'Bancada'); git('config', 'user.email', 'fixture@example.test');
    git('config', 'core.autocrlf', 'false'); // o blob guarda o CRLF da fixture, seja qual for o autocrlf da máquina (Windows liga por padrão)
    const primeira = '// SINTETICO_ACIMA';
    const declaracao = 'import { a } from "./destino.ts";';
    const corpo = 'export const painel = a; // SINTETICO_DEPOIS';
    const linhas = [primeira, ...Array(60).fill('// contexto sintético'), declaracao, 'import "./atalho.ts";', corpo, ''];
    const linha = linhas.indexOf(declaracao) + 1, texto = '\uFEFF' + linhas.join('\r\n');
    escreve('entrada.ts', texto);
    escreve('destino.ts', 'export const a = 17;\n');
    escreve('sem-relacao.ts', 'export const sombra = 31;\n');
    const fora = path.join(casa, 'vizinho.ts');
    fs.writeFileSync(fora, 'SINTETICO_VIZINHO');
    fs.symlinkSync(fora, path.join(raiz, 'atalho.ts'));
    return { raiz, fora, git, escreve, grava, linhas, linha, texto, declaracao, commit: grava() };
}

const captura = '/api/k/git/grafo';
async function http(t, dados) {
    const nome = 'Fixture cadastrada';
    let repos = [{ nome, caminho: dados.raiz }];
    const hosts = new Set(), token = 'token-sintetico-leitor-grafo', roteador = criarRoteador({ hosts, token });
    registrarGrafoCodigo(roteador, criarGrafoCodigo({ repos: () => repos, ...dados.opcoes }));
    const s = createServer(async(req, res) => {
        if (!await roteador.atende(req, res)) { res.writeHead(404); res.end(); }
    });
    s.listen(0, '127.0.0.1');
    await once(s, 'listening');
    t.after(() => { s.closeAllConnections(); s.close(); });
    const host = '127.0.0.1:' + s.address().port; hosts.add(host);
    const pede = (sufixo, parametros = {}, autenticado = true) => fetch(
        'http://' + host + captura + sufixo + '?' + new URLSearchParams({ repositorio: nome, ...parametros }),
        { headers: autenticado ? { 'x-koema-token': token } : {} });
    const ler = async () => { const r = await pede(''); assert.equal(r.status, 200); return r.json(); };
    return { pede, ler, retirar: () => { repos = []; } };
}
const veNos = g => {
    assert.ok(Array.isArray(g.nos), 'a captura emite nós com pontos do arquivo');
    return g.nos;
};
const args = (g, no, p = no.pontos[0]) => ({ indice: g.indice, no: no.id, ponto: p.id });

test('nó abre o blob completo da revisão, na linha da relação, sem olhar o checkout', async t => {
    const f = fixture(t), h = await http(t, f), g = await h.ler();
    assert.equal(g.commit, f.commit);
    assert.ok(!JSON.stringify(g).includes('SINTETICO_DEPOIS'));
    const nos = veNos(g);
    assert.deepEqual(nos.map(n => n.arquivo).sort(), ['destino.ts', 'entrada.ts']);
    const origem = nos.find(n => n.arquivo === 'entrada.ts'), destino = nos.find(n => n.arquivo === 'destino.ts');
    assert.deepEqual(origem.pontos.map(({ linha, tipo }) => ({ linha, tipo })), [{ linha: f.linha, tipo: 'declaracao' }]);
    assert.deepEqual(destino.pontos.map(({ linha, tipo }) => ({ linha, tipo })), [{ linha: 1, tipo: 'inicio' }]);
    const previa = await h.pede('/origem', { indice: g.indice, aresta: g.arestas[0].id });
    assert.equal(previa.status, 200);
    assert.equal((await previa.json()).texto, f.declaracao);

    // O checkout já não tem o blob de origem como arquivo regular. O leitor continua no objeto Git indexado.
    fs.unlinkSync(path.join(f.raiz, 'entrada.ts'));
    fs.symlinkSync(f.fora, path.join(f.raiz, 'entrada.ts'));
    const r = await h.pede('/arquivo', args(g, origem));
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { arquivo: 'entrada.ts', linha: f.linha, commit: f.commit, texto: f.texto });
    const d = await h.pede('/arquivo', args(g, destino));
    assert.equal(d.status, 200);
    assert.deepEqual(await d.json(), { arquivo: 'destino.ts', linha: 1, commit: f.commit, texto: 'export const a = 17;\n' });
    assert.equal(f.git('rev-parse', 'HEAD'), f.commit);
});

test('leitura por nó recusa chave ausente, ponto de outro nó, captura antiga e cadastro retirado', async t => {
    const f = fixture(t), h = await http(t, f), g = await h.ler();
    const nos = veNos(g), no = nos.find(n => n.arquivo === 'entrada.ts'), outro = nos.find(n => n.id !== no.id);
    const p = args(g, no);
    const soErro = async (dados, status, autenticado = true) => {
        const r = await h.pede('/arquivo', dados, autenticado);
        assert.equal(r.status, status);
        assert.deepEqual(Object.keys(await r.json()), ['erro']);
    };
    await soErro(p, 403, false);
    await soErro({ ...p, linha: '1' }, 400);
    await soErro({ ...p, no: '0'.repeat(32) }, 404);
    await soErro({ ...p, ponto: outro.pontos[0].id }, 404);

    f.escreve('entrada.ts', '// vai para terceira linha\n\n' + f.declaracao + '\n');
    const commit = f.grava();
    await soErro(p, 409);
    const novo = await h.ler(), n = veNos(novo).find(n => n.arquivo === no.arquivo);
    await soErro(p, 409);
    const res = await h.pede('/arquivo', args(novo, n));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { arquivo: no.arquivo, linha: 3, commit, texto: '// vai para terceira linha\n\n' + f.declaracao + '\n' });
    h.retirar();
    await soErro(args(novo, n), 404);
});

test('troca de captura enquanto a leitura aguarda o HEAD não entrega o blob anterior', { timeout: 5000 }, async t => {
    const f = fixture(t), entrou = Promise.withResolvers(), libera = Promise.withResolvers();
    t.after(() => libera.resolve());
    let pendurar = false;
    const h = await http(t, { ...f, opcoes: { git: async (raiz, a, o) => {
        if (pendurar && a[0] === 'rev-parse') { pendurar = false; entrou.resolve(); await libera.promise; }
        return gitTravado(raiz, a, o);
    } } });
    const g = await h.ler(), no = veNos(g).find(n => n.arquivo === 'entrada.ts');
    pendurar = true;
    const pedido = h.pede('/arquivo', args(g, no));
    await entrou.promise;
    const outro = await h.ler();
    assert.notEqual(outro.indice, g.indice);
    libera.resolve();
    const r = await pedido;
    assert.equal(r.status, 409);
    assert.deepEqual(Object.keys(await r.json()), ['erro']);
});

test('HTTP 200 de captura projeta só chaves públicas; arquivo vem do blob do HEAD e ignora checkout já divergente', async t => {
    const f = fixture(t);
    const blob = f.git('rev-parse', f.commit + ':entrada.ts');
    const doGit = execFileSync('git', ['-C', f.raiz, 'cat-file', 'blob', blob]);
    const sentinelaHead = 'SINTETICO_DEPOIS', sentinelaCheckout = 'SINTETICO_SO_CHECKOUT';
    assert.ok(doGit.includes(sentinelaHead));
    assert.deepEqual(doGit, Buffer.from(f.texto, 'utf8'));
    f.escreve('entrada.ts', '// ' + sentinelaCheckout + '\n');
    assert.ok(fs.readFileSync(path.join(f.raiz, 'entrada.ts')).includes(sentinelaCheckout));
    assert.equal(f.git('status', '--porcelain=v1'), 'M entrada.ts');

    const execucoes = [], envDoFilho = [];
    const h = await http(t, { ...f, opcoes: { git: async (raiz, a, o) => {
        assert.equal(raiz, f.raiz);
        assert.equal(o.somenteLocal, true);
        execucoes.push({ argumentos: a, oidDaOrigem: a[0] === 'cat-file' ? o.entrada.split('\n').includes(blob) : undefined });
        return gitTravado(raiz, a, { ...o, exec: (cmd, args, opts, callback) => {
            if (args.length === a.length + 3 && a.every((parte, i) => args[i + 3] === parte)) {
                envDoFilho.push({
                    comando: a[0],
                    protocolosBloqueados: opts.env.GIT_ALLOW_PROTOCOL === '',
                    semBuscaSobDemanda: opts.env.GIT_NO_LAZY_FETCH === '1',
                    semObjetosSubstitutos: opts.env.GIT_NO_REPLACE_OBJECTS === '1',
                });
            }
            return execFile(cmd, args, opts, callback);
        } });
    } } });
    const cap = await h.pede('');
    assert.equal(cap.status, 200);
    const wire = await cap.text(), g = JSON.parse(wire), nos = veNos(g);
    const chaves = obj => Object.keys(obj).sort();
    assert.deepEqual(chaves(g), ['arestas', 'arquivos', 'atualizacao', 'commit', 'indice', 'nos', 'parcial']);
    assert.deepEqual(chaves(g.atualizacao), ['persistido','reaproveitados','reextraidos']);
    assert.equal(g.commit, f.commit);
    for (const a of g.arestas) assert.deepEqual(chaves(a), ['destino', 'id', 'linha', 'origem', 'tipo']);
    for (const n of nos) {
        assert.deepEqual(chaves(n), ['arquivo', 'id', 'pontos']);
        for (const p of n.pontos) assert.deepEqual(chaves(p), ['id', 'linha', 'tipo']);
    }
    for (const sentinela of [sentinelaHead, sentinelaCheckout, f.declaracao, f.raiz]) assert.ok(!wire.includes(sentinela));
    const comandosCaptura = execucoes.map(x => x.argumentos[0]);
    assert.deepEqual(comandosCaptura, ['rev-parse', 'ls-tree', 'cat-file', 'rev-parse']);
    assert.deepEqual(execucoes[1].argumentos, ['ls-tree', '-rlz', '--full-tree', f.commit]);
    assert.deepEqual(execucoes[2], { argumentos: ['cat-file', '--batch', '--buffer'], oidDaOrigem: true });

    const n = nos.find(x => x.arquivo === 'entrada.ts'), pos = execucoes.length;
    const resposta = await h.pede('/arquivo', args(g, n));
    assert.equal(resposta.status, 200);
    const arq = await resposta.json();
    assert.deepEqual(chaves(arq), ['arquivo', 'commit', 'linha', 'texto']);
    assert.equal(arq.linha, f.linha);
    assert.equal(arq.commit, f.commit);
    assert.equal(arq.arquivo, n.arquivo);
    assert.deepEqual(Buffer.from(arq.texto), doGit);
    assert.ok(arq.texto.includes(sentinelaHead) && !arq.texto.includes(sentinelaCheckout));
    const comandosAbertura = execucoes.slice(pos).map(x => x.argumentos[0]);
    assert.deepEqual(comandosAbertura, ['rev-parse', 'cat-file', 'rev-parse']);
    assert.equal(execucoes[pos + 1].oidDaOrigem,true);
    assert.deepEqual(envDoFilho, [...comandosCaptura, ...comandosAbertura].map(comando => ({
        comando, protocolosBloqueados: true, semBuscaSobDemanda: true, semObjetosSubstitutos: true,
    })));
    const envCapturaEAbertura = [...envDoFilho];
    assert.equal(f.git('status', '--porcelain=v1'), 'M entrada.ts');
    const gitDir = path.join(f.raiz, '.git'), foraDeServico = gitDir + '-fixture-indisponivel';
    fs.renameSync(gitDir, foraDeServico);
    try {
        const indisponivel = await h.pede('/arquivo', args(g, n));
        assert.equal(indisponivel.status, 422);
        assert.deepEqual(chaves(await indisponivel.json()), ['erro']);
    } finally { fs.renameSync(foraDeServico, gitDir); }

    t.diagnostic('R4B_HTTP ' + JSON.stringify({
        perfil: 'fixture Git descartável em loopback',
        captura: { status: cap.status, chaves: chaves(g), chavesNo: chaves(n), chavesPonto: chaves(n.pontos[0]),
            incluiSentinelaHead: false, incluiSentinelaCheckout: false, comandosGit: comandosCaptura, catFileRecebeuOidDoBlob: true },
        abertura: { status: resposta.status, chaves: chaves(arq), linha: arq.linha, commit: arq.commit,
            sha256Blob: createHash('sha256').update(doGit).digest('hex'),
            sha256Resposta: createHash('sha256').update(arq.texto).digest('hex'),
            incluiSentinelaHead: true, incluiSentinelaCheckout: false, comandosGit: comandosAbertura },
        checkout: { divergiuAntesDaCaptura: true, permaneceuAlterado: true },
        gitIndisponivel: { status: 422, devolveuSomenteErro: true },
        envDoFilho: envCapturaEAbertura,
    }));
});

test('falha em cada leitura Git essencial devolve recusa HTTP 422, sem TypeError nem consulta seguinte', async t => {
    for (const caso of [
        { falha: 'rev-parse', chamados: ['rev-parse'], resultado: () => ({ code: 0, out: 'sem-commit' }) },
        { falha: 'ls-tree', chamados: ['rev-parse', 'ls-tree'], resultado: () => { throw Object.assign(new Error('tempo de bancada'), { tempo: true }); } },
        { falha: 'cat-file', chamados: ['rev-parse', 'ls-tree', 'cat-file'], resultado: () => ({ code: 1, out: '' }) },
    ]) {
        await t.test(caso.falha, async sub => {
            const f = fixture(sub), chamados = [];
            const h = await http(sub, { ...f, opcoes: { git: async (raiz, a, o) => {
                chamados.push(a[0]);
                return a[0] === caso.falha ? caso.resultado() : gitTravado(raiz, a, o);
            } } });
            const r = await h.pede('');
            assert.equal(r.status, 422);
            assert.deepEqual(await r.json(), { erro: 'Não foi possível ler o commit local dentro dos limites do grafo.' });
            assert.deepEqual(chamados, caso.chamados);
            sub.diagnostic('R4B_FALHA ' + JSON.stringify({ falha: caso.falha, status: r.status, somenteErro: true, comandosGit: chamados }));
        });
    }
});

test('projeção pública explícita descarta campos alheios mesmo em metadados internos do nó e do ponto', async () => {
    const { projetarNosPublicos } = await import('../servidor/git/grafo_codigo.mjs');
    assert.equal(typeof projetarNosPublicos, 'function', 'falta o projetor testável de metadados');
    const p = { id: 'ponto-fixture', linha: 3, tipo: 'declaracao', texto: 'SENTINELA_INTERNA_PONTO' };
    const n = { id: 'no-fixture', arquivo: 'origem.ts', pontos: new Map([[p.id, p]]), texto: 'SENTINELA_INTERNA_NO' };
    assert.deepEqual(projetarNosPublicos([n]), [
        { id: n.id, arquivo: n.arquivo, pontos: [{ id: p.id, linha: p.linha, tipo: p.tipo }] },
    ]);
});
