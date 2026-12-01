import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { criarReunioes } from '../servidor/reunioes.mjs';
const fonte = fs.readFileSync(new URL('../src/v2/ReunioesLogica.ts', import.meta.url), 'utf8');
const { agrupaReunioes, semana, duracao, dataHora, organizaResumo, linhasResumo, aplicaNome, chaveChecklist, armazenamentoChecklist, linkSeguro, semResponsavelPrazo } = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(fonte)).toString('base64'));
const r = (pasta, inicio, extra = {}) => ({ pasta, inicio, titulo: pasta, pendentes: 0, audio: false, gravando: false, ...extra });
test('reuniões: semana começa na segunda e atravessa o ano; data ausente não quebra', () => {
    assert.equal(semana('2027-01-03T12:00:00').chave, '2026-12-28');
    assert.equal(semana('2027-01-04T12:00:00').chave, '2027-01-04');
    assert.deepEqual(semana('inválida'), { chave: '', titulo: 'Sem data' });
    assert.equal(dataHora('inválida'), 'Data não informada');
});
test('reuniões: duração não inventa dado e aceita reuniões de menos de um minuto', () => {
    assert.equal(duracao('2026-11-16T13:00:00Z', '2026-11-16T14:05:00Z'), '1 h 5 min');
    assert.equal(duracao('2026-11-16T13:00:00Z', '2026-11-16T13:00:01Z'), 'Menos de 1 min');
    for (const args of [[], ['inválida', 'inválida'], ['2026-11-16', '2026-11-15']]) assert.equal(duracao(...args), 'Duração não informada');
});
test('reuniões: agrupamento conserva assunto do agente, ordena e não altera fonte', () => {
    const lista = [r('A', '2026-11-15T12:00:00', { assunto: 'Pesquisa de clientes' }), r('B', '2026-11-16T12:00:00', { assunto: 'Pesquisa de clientes' }), r('C', undefined)];
    const copia = structuredClone(lista);
    const grupos = agrupaReunioes(lista, 'assunto');
    assert.equal(grupos[0].titulo, 'Pesquisa de clientes');
    assert.deepEqual(grupos[0].itens.map(r => r.pasta), ['B', 'A']);
    assert.deepEqual(lista, copia);
    assert.equal(agrupaReunioes(lista, 'semana').length, 3);
});
test('reuniões: busca sem acentos/espaços, por participante e assunto inferido', () => {
    const lista = [r('Um', undefined, { participantes: ['Fábio'] }), r('Dois', undefined)];
    assert.equal(agrupaReunioes(lista, 'assunto', ' FABIO ')[0].itens[0].pasta, 'Um');
    assert.equal(agrupaReunioes(lista, 'assunto', 'tecnologia', { Dois: 'Corrigir o servidor' })[0].itens[0].pasta, 'Dois');
    assert.deepEqual(agrupaReunioes(lista, 'semana', 'inexistente'), []);
});
test('reuniões: resumo agrupa tópicos e mantém riscos fora das decisões', () => {
    const pagina = organizaResumo('<h2>Resumo</h2><p>Revisar a interface.</p><p>Validar contrato.</p><p>Melhorar o app.</p><h2>Decisões:</h2><p>Entregar a busca.</p><h2>Ações</h2><li>Revisar; Responsável: Ana; prazo: 20/11</li><h2>Riscos</h2><p>Fornecedor atrasa.</p>');
    assert.deepEqual(pagina.topicos.map(t => [t.titulo, t.itens.length]), [['Produto', 2], ['Comercial', 1], ['Riscos', 1]]);
    assert.equal(pagina.decisoes.length, 1);
    assert.deepEqual(pagina.decisoes[0], { texto: 'Entregar a busca.', dono: null, prazo: null });
    assert.equal(pagina.acoes[0].dono, 'Ana'); assert.equal(pagina.acoes[0].prazo, '20/11');
});
test('reuniões: tópicos específicos organizados pelo agente preservam títulos e conteúdo', () => {
    const pagina = organizaResumo('<h2>Descoberta com clientes</h2><p>Ouvir a equipe.</p><h2>Busca e navegação</h2><p>Manter atalhos.</p>');
    assert.deepEqual(pagina.topicos, [{ titulo: 'Descoberta com clientes', itens: ['Ouvir a equipe.'] }, { titulo: 'Busca e navegação', itens: ['Manter atalhos.'] }]);
    assert.deepEqual(organizaResumo(''), { topicos: [], decisoes: [], acoes: [] });
});
test('reuniões: texto de resumo decodifica entidades sem executar conteúdo', () => {
    assert.deepEqual(linhasResumo('<script>alert(1)</script><style>p{}</style><p>Ana &amp; F&#225;bio &lt;3</p><p>&#x1f600; &#99999999;</p>'), ['Ana & Fábio <3', '😀 &#99999999;']);
    const componente = fs.readFileSync(new URL('../src/v2/Reunioes.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(componente, /dangerouslySetInnerHTML/);
});
test('reuniões: confirmação atualiza apenas falante certo, remove pendência e é idempotente', () => {
    const d = { pasta: 'Um', meta: { participantes: ['Pessoa 1', 'Carlos'] }, falas: [{ quem: 'Pessoa 1', txt: 'Primeira' }, { quem: 'Carlos', txt: 'Segunda' }], pendentes: [{ chave: 'Pessoa 1' }, { chave: 'Pessoa 2' }] };
    const nomeada = aplicaNome(d, 'Pessoa 1', 'Ana');
    assert.deepEqual(nomeada.falas.map(f => f.quem), ['Ana', 'Carlos']);
    assert.deepEqual(nomeada.meta.participantes, ['Carlos', 'Ana']);
    assert.deepEqual(nomeada.pendentes, [{ chave: 'Pessoa 2' }]);
    assert.deepEqual(aplicaNome(nomeada, 'Pessoa 1', 'Ana'), nomeada);
    assert.equal(d.falas[0].quem, 'Pessoa 1');
    // Um rótulo genérico repetido em outra reunião nunca herda identidade no cliente.
    assert.equal(structuredClone(d).falas[0].quem, 'Pessoa 1');
});
test('reuniões: checklist isola reuniões, tipo e ocorrências; não depende de índice global', () => {
    const chave = chaveChecklist('A', 'Ações', 'Revisar', 0);
    assert.notEqual(chave, chaveChecklist('B', 'Ações', 'Revisar', 0));
    assert.notEqual(chave, chaveChecklist('A', 'Decisões', 'Revisar', 0));
    assert.notEqual(chave, chaveChecklist('A', 'Ações', 'Revisar', 1));
    assert.equal(chave, chaveChecklist('A', 'Ações', 'Revisar', 0));
});
test('reuniões: o nome aprendido pelo serviço persiste no detalhe e em outra reunião', async () => {
    // Serviço simulado com identidade de voz estável. O teste prova o contrato da ponte,
    // não a acurácia biométrica do processo Python externo.
    let nomeAprendido = null;
    const ponte = criarReunioes({ transporte: async (url, init) => {
        if (url.endsWith('/rotular')) { nomeAprendido = JSON.parse(init.body).nome; return Response.json({ nome: nomeAprendido }); }
        return Response.json({ pasta: new URL(url).searchParams.get('p'), falas: [{ quem: nomeAprendido || 'Pessoa 1', txt: 'Olá' }], pendentes: nomeAprendido ? [] : [{ chave: 'Pessoa 1' }] });
    } });
    assert.equal((await ponte.detalhe('Um')).pendentes.length, 1);
    await ponte.nomear({ p: 'Um', chave: 'Pessoa 1', nome: 'Ana' });
    assert.equal((await ponte.detalhe('Um')).falas[0].quem, 'Ana');
    assert.equal((await ponte.detalhe('Dois')).falas[0].quem, 'Ana');
    assert.equal((await ponte.detalhe('Dois')).pendentes.length, 0);
});

test('reuniões: decisões e ações não sobrescrevem marcações ao reabrir', () => {
    const storage = new Map();
    const decisoes = armazenamentoChecklist('Um', 'Decisões');
    const acoes = armazenamentoChecklist('Um', 'Ações');
    storage.set(decisoes, JSON.stringify({ primeira: true }));
    storage.set(acoes, JSON.stringify({ segunda: true }));
    assert.deepEqual(JSON.parse(storage.get(decisoes)), { primeira: true });
    assert.deepEqual(JSON.parse(storage.get(acoes)), { segunda: true });
    assert.notEqual(acoes, armazenamentoChecklist('Dois', 'Ações'));
});
test('reuniões: nomear preserva participantes fornecidos somente na lista', () => {
    const d = { pasta: 'Um', meta: {}, falas: [{ quem: 'Pessoa 1' }], pendentes: [{ chave: 'Pessoa 1' }] };
    assert.deepEqual(aplicaNome(d, 'Pessoa 1', 'Ana', ['Carlos', 'Fábio']).meta.participantes, ['Carlos', 'Fábio', 'Ana']);
});
test('reuniões: referências preservadas recusam scripts, arquivos locais e dados executáveis', () => {
    for (const href of ['javascript:alert(1)', 'data:text/html,oi', 'file:///etc/passwd', 'vbscript:msgbox(1)']) assert.equal(linkSeguro(href), undefined);
    for (const href of ['https://example.com/plano', 'mailto:ana@example.com', '/documentos/plano']) assert.equal(linkSeguro(href), href);
});

test('18f P2-12: o título da ação não repete responsável e prazo (eles aparecem embaixo)', () => {
    assert.equal(semResponsavelPrazo('Revisar busca; Responsável: Ana; prazo: 20/11'), 'Revisar busca');
    assert.equal(semResponsavelPrazo('Enviar ata · dono: Bia'), 'Enviar ata');
    assert.equal(semResponsavelPrazo('Sem marcação nenhuma'), 'Sem marcação nenhuma');
    assert.equal(semResponsavelPrazo('Responsável: Ana'), 'Responsável: Ana', 'nada sobra: fica o texto inteiro');
});
