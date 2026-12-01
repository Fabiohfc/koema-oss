import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const fonte = fs.readFileSync(new URL('../src/v2/koema/estado.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(fonte, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { estadoConversa, estadoAgora, estadoReuniao } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const h = (status, extra = {}) => ({ status, plano: { atual: null }, ...extra });
test('sem dado, estado desconhecido e turno encerrado ficam em silêncio', () => {
    for (const dado of [null, undefined, h('idle'), h('desconhecido')]) assert.equal(estadoConversa(dado), 'silencio');
    assert.equal(estadoAgora({ caixa: null }), null); // R1 (15/11): sem observação a atividade é desconhecida, nunca 'silêncio'
});
test('harness distingue pensamento, ferramenta e espera; espera vence movimento', () => {
    assert.equal(estadoConversa(h('running')), 'pensando');
    assert.equal(estadoConversa(h('running'), '', true), 'trabalhando');
    assert.equal(estadoConversa(h('running'), 'raciocínio', true), 'pensando');
    assert.equal(estadoConversa(h('waiting_approval'), 'raciocínio', true), 'esperando');
    assert.equal(estadoConversa(h('running', { perguntas: [{ estado: 'pendente' }] })), 'esperando');
    assert.equal(estadoConversa(h('idle', { plano: { atual: { estado: 'proposto' } } })), 'esperando');
});
test('lateral usa sessões e caixa; desconexão deixa a atividade desconhecida', () => {
    const caixa = { total: 0, sessoes: [{ estado: 'running' }] };
    assert.equal(estadoAgora({ caixa }), 'trabalhando');
    assert.equal(estadoAgora({ caixa: { ...caixa, total: 1 } }), 'esperando');
    assert.equal(estadoAgora({ caixa, semConexao: 123 }), null); // R1: desconexão não vira silêncio
    assert.equal(estadoAgora({ caixa: { total: 0, sessoes: [{ estado: 'idle' }] } }), 'silencio');
    assert.equal(estadoAgora({ motor: { ativos: [{ ocupado: true }] }, caixa: null }), null);
});
test('reunião não confunde gravação, áudio ou vozes pendentes com transcrição ativa', () => {
    assert.equal(estadoReuniao({ gravando: true, audio: true, pendentes: 3 }), 'silencio');
    assert.equal(estadoReuniao({ transcrevendo: true }), 'trabalhando');
    assert.equal(estadoReuniao({ transcrevendo: true }, true), 'silencio');
});
test('todas as frentes reutilizam a mesma identidade; redução de movimento cobre descendentes', () => {
    const componente = fs.readFileSync('src/v2/koema/Presenca.tsx', 'utf8');
    assert.match(componente, /<Avatar id="koema"/);
    for (const arquivo of ['src/v2/Conversa.tsx', 'src/v2/Hoje.tsx', 'src/v2/Reunioes.tsx', 'src/components/layout/Sidebar.tsx']) {
        assert.match(fs.readFileSync(arquivo, 'utf8'), /<Presenca/);
    }
    const css = fs.readFileSync('src/v2/koema/presenca.css', 'utf8');
    assert.match(css, /prefers-reduced-motion: reduce/);
    assert.match(css, /\.kv-presenca \*[^}]*animation: none !important/s);
});
