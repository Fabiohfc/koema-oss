import { strict as a } from 'node:assert';
import { test } from 'node:test';
import { gerarRelatorioGrafo } from '../src/v2/grafoRelatorio.ts';

const id = n => n.toString(16).padStart(32, '0');
const nome = "notas/<rótulo>&`https:guia.ts";
const f = () => ({
    commit: 'a'.repeat(40), arquivos: 3, parcial: true, indice: 'chave-ficticia',
    nos: [
        { id: id(1), arquivo: nome, texto: 'fonte-ficticia', pontos: [{ id: id(4), linha: 3, tipo: 'declaracao' }] },
        { id: id(2), arquivo: 'central.ts', pontos: [{ id: id(5), linha: 8, tipo: 'declaracao' }] },
        { id: id(3), arquivo: 'destino.ts', pontos: [{ id: id(6), linha: 1, tipo: 'inicio' }] },
    ],
    arestas: [
        { id: id(7).slice(8), origem: nome, destino: 'central.ts', linha: 3, tipo: 'reexporta' },
        { id: id(8).slice(8), origem: 'central.ts', destino: 'destino.ts', linha: 8, tipo: 'importa' },
    ],
});

test('par de relatórios conserva tipos, parcialidade e commit, sem chave, fonte ou nome ativo', async () => {
    const g = f(), md = await gerarRelatorioGrafo(g, 'md').text(), h = await gerarRelatorioGrafo(g, 'html').text();
    for (const s of [md, h]) {
        a.ok(s.includes(g.commit) && s.includes('leitura parcial') && s.includes('linha 3') && s.includes('linha 8'));
        a.doesNotMatch(s, /chave-ficticia|fonte-ficticia/);
    }
    a.ok(md.includes('`` ' + nome + ' ``'));
    a.ok(h.includes('&lt;rótulo&gt;&amp;'));
    a.ok(!h.includes('<rótulo>'));
    a.match(h, /default-src 'none'/);
    a.deepEqual([...h.matchAll(/href="([^"]*)"/g)].map(m => m[1]).sort(),
        [id(1), id(1), id(2), id(2), id(2), id(3), id(3)].map(i => '#n-' + i).sort());
    const central = h.split(`<section id="n-${id(2)}">`)[1].split('</section>')[0];
    a.match(central, /Entradas[\s\S]*reexporta[\s\S]*Saídas[\s\S]*importa/);
});

test('não publica relações ou nós fora da projeção válida', () => {
    const g = f();
    g.arestas[0].destino = 'ausente.ts';
    for (const formato of ['md','html']) a.throws(() => gerarRelatorioGrafo(g, formato), /não reconhecido/);
});

test('captura sem relações ainda é um relatório do commit', async () => {
    const g = { ...f(), arquivos: 0, nos: [], arestas: [], parcial: false };
    a.match(await gerarRelatorioGrafo(g, 'html').text(), /Nenhum nó nesta captura/);
    a.match(await gerarRelatorioGrafo(g, 'md').text(), /0 arquivos lidos · 0 relações/);
});
