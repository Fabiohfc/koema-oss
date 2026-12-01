import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
// Compila os componentes reais; só as fronteiras de dados e widgets externos são dubladas.
// Nenhuma porta, serviço, GPU ou instalação real participa.
function carrega(arquivo, mocks = {}) {
    const texto = fs.readFileSync(arquivo, 'utf8');
    const js = ts.transpileModule(texto, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
    const mod = { exports: {} };
    new Function('require', 'module', 'exports', 'document', js)((id) => id in mocks ? mocks[id] : require(id), mod, mod.exports, { querySelector: () => null });
    return mod.exports;
}
const estado = carrega('src/v2/koema/estado.ts');
const nomes = carrega('src/v2/koema/pendencias.ts');
const conectado = { carregou: true, semConexao: null, hoje: { decisoes: [], pendencias: [] }, motor: { ativos: [] }, caixa: { total: 0, sessoes: [] } };

test('atividade e conectividade são eixos independentes; ausência de observação nunca anuncia silêncio', () => {
    assert.equal(estado.estadoAgora(conectado), 'silencio');
    assert.equal(estado.conectividadeAgora(conectado), 'conectada');
    const ativo = { ...conectado, caixa: { total: 0, sessoes: [{ estado: 'running' }] } };
    assert.equal(estado.estadoAgora(ativo), 'trabalhando');
    assert.equal(estado.estadoAgora({ ...ativo, semConexao: 123 }), null);
    assert.equal(estado.estadoAgora({ ...ativo, caixa: null }), null);
    assert.equal(estado.conectividadeAgora({ ...ativo, semConexao: 123 }), 'sem_servico_central');
    assert.equal(estado.conectividadeAgora({ ...ativo, hoje: null }), 'sem_servico_central');
    assert.equal(estado.conectividadeAgora({ ...ativo, motor: null }), 'sem_motor');
    assert.equal(estado.conectividadeAgora({ ...ativo, motor: { ativos: null } }), 'sem_motor');
    assert.equal(estado.conectividadeAgora({ ...ativo, carregou: false }), 'verificando');
    // Motor indisponível não apaga um pedido real; motor sem modelo não significa motor fora do ar.
    const espera = { ...ativo, motor: null, caixa: { total: 1, sessoes: [] } };
    assert.equal(estado.estadoAgora(espera), 'esperando');
    assert.equal(estado.conectividadeAgora(espera), 'sem_motor');
});

test('avatar anuncia conectividade, desconhecimento e atividade sem inventar execução', () => {
    const { default: Presenca } = carrega('src/v2/koema/Presenca.tsx', {
        '../agentes/Avatar': { default: ({ id, estado }) => React.createElement('i', { 'data-avatar': id, 'data-atividade': estado }) },
        './estado': estado, './presenca.css': {}, '../api': { useVivo: () => conectado },
        './portatil': { portatilConhecido: () => false, garantePortatil: () => {} },
    });
    const html = renderToStaticMarkup(React.createElement(Presenca, { estado: null, conectividade: 'sem_servico_central', legenda: true }));
    assert.match(html, /atividade não confirmada/);
    assert.match(html, /sem o serviço principal/); // onda 18e (P2-14): linguagem simples
    assert.doesNotMatch(html, /em silêncio|data-atividade="trabalhando"/);
    const css = fs.readFileSync('src/v2/koema/presenca.css', 'utf8');
    assert.doesNotMatch(css, /kv-silencio svg.*animation:/);
    assert.match(css, /\.kv-esperando \.av-anel \{ animation: none;/);
    assert.match(css, /prefers-reduced-motion: reduce/);
    assert.match(css, /\.kv-presenca \*[^}]*animation: none !important/s);
});

test('nomes sintéticos cedem ao título guardado ou a um nome legível', () => {
    assert.equal(nomes.nomeDaConversa('s_0123456789abcdef', 'Revisar contrato'), 'Revisar contrato');
    assert.equal(nomes.nomeDaConversa('s_0123456789abcdef'), 'Conversa com a Koema');
    assert.equal(nomes.nomeDaConversa('Meu projeto', 'Outro título'), 'Meu projeto');
    assert.equal(nomes.nomeDaConversa('Conversa s_0123456789abcdef', 'Entrega de novembro'), 'Entrega de novembro');
    assert.equal(nomes.nomeDaConversa('   '), 'Conversa com a Koema');
});

function hoje(v) {
    const wrap = (tag) => ({ children }) => React.createElement(tag, null, children);
    const apiReal = carrega('src/v2/api.ts', { './confirmacaoEscolha': carrega('src/v2/confirmacaoEscolha.ts') }); // 18f: api.ts importa a escolha do pedido do diálogo
    const { default: Hoje } = carrega('src/v2/Hoje.tsx', {
        './koema/Presenca': { default: () => null }, './koema/estado': estado, './koema/pendencias': nomes,
        './koema/caixa': carrega('src/v2/koema/caixa.ts'), // projetor real, como os nomes da conversa acima
        './conversas': { useLoja: () => ({ lista: [{ id: 's_0123456789abcdef', titulo: 'Revisar contrato' }] }) },
        './api': { ...apiReal, useVivo: () => v, useRota: () => ({ dado: { tarefas: [] } }) },
        './kit': { Vazio: ({ titulo }) => React.createElement('p', null, titulo), Esqueleto: () => null, Fonte: () => null,
            Md: wrap('span'), Detalhe: wrap('details'), Dobra: ({ children, titulo, aberta }) => React.createElement('details', { open: aberta }, React.createElement('summary', null, titulo), aberta && children),
            Seta: () => null, useAbertos: () => ({ aberto: () => false, alterna: () => {} }) },
    });
    return renderToStaticMarkup(React.createElement(Hoje));
}
const caixa = { total: 1, adiados: 0, itens: [{ sessao: 's_0123456789abcdef', id: 'pedido1', tipo: 'pergunta', titulo: 'responder: Qual é o prazo?', desde: Date.now() }], sessoes: [{ sessao: 's_0123456789abcdef', titulo: 's_0123456789abcdef', estado: 'idle' }] };
test('Hoje renderiza pedido real e título legível mesmo sem a fonte do dia, antes do aviso discreto', () => {
    const html = hoje({ ...conectado, hoje: null, agentes: null, caixa });
    assert.match(html, /Qual é o prazo/);
    assert.match(html, /Revisar contrato/);
    assert.match(html, /Adiar 1 h/);
    assert.ok(html.indexOf('Qual é o prazo') < html.indexOf('Sem dados de'));
    assert.doesNotMatch(html, /Nenhuma decisão pendente|Nada espera você agora/);
    assert.doesNotMatch(html, /<details[^>]*>[^]*?Nas conversas com a Koema/);
});
test('Hoje exibe o quadro aberto e conserva texto completo, copiar comando e acesso às frentes', () => {
    const html = hoje({ ...conectado, agentes: { tmux: [] }, caixa: { ...caixa, total: 0, itens: [] }, hoje: { decisoes: [], pendencias: [{ texto: 'Fábio · Executar `teste comando` para conferir', em: Date.now() }], frentes: [] } });
    assert.match(html, /Executar/);
    assert.match(html, /teste comando/);
    assert.match(html, /Copiar o comando/);
    assert.match(html, /Frentes abertas/);
    assert.doesNotMatch(html, /<summary>Pendências com você/);
});

test('compositor expõe modo e motor sem duplicar seletores; Opções preserva tarefa e demais controles', () => {
    const s = fs.readFileSync('src/v2/Conversa.tsx', 'utf8');
    assert.equal((s.match(/<Modelos atual=/g) || []).length, 1);
    assert.equal((s.match(/<Modo /g) || []).length, 1);
    assert.doesNotMatch(s, /<SeletorModelo/);
    for (const recurso of ['<ListaModelos', '<GrupoFontes', 'largaFonte', 'escolheAssinatura', 'modo.escolhe']) assert.ok(s.includes(recurso), recurso);
    const antes = s.slice(s.indexOf('<textarea ref={area}'), s.indexOf('id="opcoes-conversa"'));
    for (const recurso of ['Anexar arquivo', '<Ditado', '<Modo', '<Modelos', 'aria-label="Enviar"', 'aria-label="Parar a resposta"']) assert.ok(antes.includes(recurso), recurso);
    for (const recurso of ['<MemoriaVista', '<Uso', 'Planejar antes']) assert.ok(!antes.includes(recurso), recurso);
    const menu = s.slice(s.indexOf('id="opcoes-conversa"'), s.indexOf('// Vazia: pergunta curta'));
    for (const recurso of ['<TarefaDaConversa', 'Tarefa', 'Planejar antes', '<MemoriaVista', '<Entrega', '<Uso', '<PaineisDeMods', 'cancelaNestaSessao', 'encerraPlano', 'data-local', 'data-fora']) assert.ok(menu.includes(recurso), recurso);
    assert.match(s, /aria-expanded=\{opcoes\}/);
    assert.match(s, /hidden=\{!opcoes\}/);
    assert.match(s, /botaoOpcoes.current\?\.focus\(\)/);
});
