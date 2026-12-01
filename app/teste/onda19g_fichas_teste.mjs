import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const fonte = readFileSync(new URL('../src/v2/agentes/fichas.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(fonte, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { fichas, fichaDe } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const ids = ['koema', 'predador', 'memoria', 'reunioes', 'criar', 'automacoes', 'agentes', 'revisor', 'pesquisa', 'financas', 'canais', 'terminal'];

test('as 12 identidades têm quatro seções completas e crédito único', () => {
    assert.deepEqual(fichas.map(f => f.id), ids);
    for (const f of fichas) {
        for (const texto of [f.nome, f.papel, f.quem, f.chamar, ...f.comoFoiFeito]) assert.ok(texto.trim());
        assert.ok(f.inspiracao || f.origem?.trim(), f.id);
        const texto = JSON.stringify(f);
        assert.doesNotMatch(texto, /EmpresaX|Koema Canvas|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\/home/i);
        assert.equal(texto.match(/Criado por Fábio Chagas/g)?.length, 1, f.id);
        assert.equal(f.comoFoiFeito.at(-1), 'Criado por Fábio Chagas');
        assert.deepEqual(f.comoFoiFeito, fichas[0].comoFoiFeito);
    }
    assert.equal(fichaDe('sessao-desconhecida'), undefined);
});

test('11 fichas separam animal, folclore e profissão, com razões; Koema não tem pares', () => {
    assert.equal(fichaDe('koema').inspiracao, null);
    assert.match(fichaDe('koema').origem, /não tem par de animal nem figura do folclore/i);
    const animais = ['Onça-pintada', 'Coruja murucututu', 'Uirapuru', 'Arara', 'Beija-flor', 'Capivara', 'Tamanduá-bandeira', 'Boto-cor-de-rosa', 'Tatu-bola', 'Tucano', 'João-de-barro'];
    fichas.slice(1).forEach((f, i) => {
        assert.equal(f.inspiracao.animal.nome, animais[i]);
        assert.deepEqual(Object.keys(f.inspiracao), ['animal', 'folclore', 'profissao']);
        for (const p of Object.values(f.inspiracao)) { assert.ok(p.nome.trim()); assert.ok(p.motivo.trim()); }
        assert.match(f.chamar, new RegExp(`@${f.id} na conversa`));
    });
});

test('papéis sem motor dedicado dizem como são executados', () => {
    for (const id of ['agentes', 'revisor', 'pesquisa', 'financas', 'canais', 'terminal']) {
        assert.match(fichaDe(id).quem, /é um papel que você pode dar a um colega; quem executa é o motor que você escolher/i);
    }
});

test('tela: abre pelo teclado, lê título, prende foco e fecha com Esc', { skip: !process.env.ONDA19G_TELA }, () => {
    const resultado = spawnSync('python3', [fileURLToPath(new URL('./onda19g_fichas_tela.py', import.meta.url))], { encoding: 'utf8', timeout: 120000 });
    assert.equal(resultado.status, 0, resultado.stdout + resultado.stderr);
});
