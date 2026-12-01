// Onda 19b · seção 11 "Terminal, arquivos e código". Um bloco por item da rodada:
//   1 Repositório abre com a lista · 2 terminal acoplado, busca, links, copiar/colar, assumir · 3 diferença lado a lado, aceitar/rejeitar por
//   arquivo, diff da sessão · 4 editor, abrir rápido, prévias, arrastar · 5 git: preparar por arquivo, stash, pull · 6 barra de estado.
// O que precisa de tela (digitar com teclado de verdade, abas, Ctrl+P, painel arrastável) está em teste/onda19b_sec11_tela.py.
// Rodar: node --test teste/onda19b_sec11_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import { gitConsultar, gitAcao, git, argsPull } from '../servidor/git/git.mjs';
import { repositorios } from '../servidor/onda1/repos.mjs';
import { lerBruto, MAX_BRUTO } from '../servidor/onda1/arquivos.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { clica } from './_confirmacao.mjs';

// Node da caixa foi compilado sem suporte a TypeScript. Executa a mesma lógica da tela
// com o compilador já instalado no projeto; não mantém uma cópia dela no teste.
const fonteLogica = fs.readFileSync(new URL('../src/v2/sec11/logica.ts', import.meta.url), 'utf8');
const jsLogica = ts.transpileModule(fonteLogica, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { ladoALado, estadoGit, csv, tipoPrevia, sessaoDaKoema, prende } = await import(
    'data:text/javascript;base64,' + Buffer.from(jsLogica).toString('base64'));

// O caminho apresentado pela caixa pode ter um alias simbólico no prefixo. Os fixtures usam
// o caminho físico, sem afrouxar a recusa de links na raiz do harness.
const BASE = fs.realpathSync(fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'onda19b-')));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const le = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
// como assert.match, sem despejar o arquivo inteiro na falha
const acha = (t, re, msg) => assert.ok(re.test(String(t)), msg ?? `faltou ${re} em: ${String(t).slice(0, 300)}`);
const naoAcha = (t, re, msg) => assert.ok(!re.test(String(t)), msg ?? `não devia ter ${re}`);
// git de preparo do teste (fora do servidor): sem config global nem do sistema, para não depender de quem roda
const AMB = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
const g = (cwd, ...a) => execFileSync('git', a, { cwd, env: AMB, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
function repoNovo(nome) {
    const r = path.join(BASE, nome); fs.mkdirSync(r, { recursive: true });
    g(r, 'init', '-q', '-b', 'principal'); g(r, 'config', 'user.email', 'ensaio@local'); g(r, 'config', 'user.name', 'Ensaio');
    fs.writeFileSync(path.join(r, 'a.txt'), 'um\n'); fs.writeFileSync(path.join(r, 'b.txt'), 'b\n'); g(r, 'add', '-A'); g(r, 'commit', '-qm', 'primeiro');
    return r;
}
/** Ação com cartão: o 1º pedido devolve o resumo e o `pedido`; o "clique" libera o token; o 2º executa. */
async function comCartao(raiz, acao, corpo) {
    const p = await gitAcao(raiz, acao, corpo); assert.equal(p.precisaConfirmar, true, JSON.stringify(p));
    return { resumo: p.resumo, destino: p.destino, r: await gitAcao(raiz, acao, corpo, { confirmacao: clica(p) }) };
}
const recusa = (status, re) => (e) => e.status === status && (!re || re.test(e.message));

// ───────────────────────── item 1 · Repositório abre com a lista
test('item 1 · a lista de repositórios traz o caminho de cada um (é o que o botão "Abrir" usa)', async () => {
    const r = repoNovo('lista');
    const d = await repositorios([{ nome: 'lista', caminho: r }, { nome: 'sumiu', caminho: path.join(BASE, 'nao-existe') }]);
    assert.equal(d.repos[0].existe, true); assert.equal(d.repos[0].caminho, r); assert.equal(d.repos[0].ramo, 'principal');
    assert.equal(d.repos[1].existe, false);
});
test('item 1 · a tela lê a lista (rota `repos`), tem "Abrir" por repositório e deixa colar caminho como opção secundária', () => {
    const t = le('src/v2/Repositorio.tsx');
    acha(t, /useRota<\{ repos: Repo\[\] \}>\('repos'\)/);
    acha(t, /aria-label=\{`Abrir o repositório \$\{x\.nome\}`\}/);
    acha(t, /Abrir por caminho/); acha(t, /Qual repositório vamos abrir\?/);
    naoAcha(t, /className="[^"]*glass-input/, 'o bloco cinza antigo saiu da tela');
    acha(t, /border-dashed/, 'estado vazio tracejado');
});

// ───────────────────────── item 2 · terminal acoplado
test('item 2 · "Assumir o terminal da Koema": a sessão é a da chamada de terminal mais recente da conversa', () => {
    assert.equal(sessaoDaKoema([]), null);
    assert.equal(sessaoDaKoema([{ nome: 'ler_arquivo', args: { caminho: 'kapp-nao' } }]), null, 'só chamada de terminal conta');
    const chamadas = [{ nome: 'terminal_abrir', args: { pasta: '/x' }, resumo: 'aberto kapp-a1b2 em /x' }, { nome: 'gravar_arquivo', args: {} }, { nome: 'terminal_enviar', args: { terminal: 'kapp-teste-99ff', texto: 'ls' } }];
    assert.equal(sessaoDaKoema(chamadas), 'kapp-teste-99ff');
    assert.equal(sessaoDaKoema(chamadas.slice(0, 2)), 'kapp-a1b2');
});
test('item 2 · o tamanho do painel fica preso entre o mínimo e o que sobra para a conversa', () => {
    assert.equal(prende(100, 1200), 240); assert.equal(prende(500, 1200), 500); assert.equal(prende(5000, 1200), 880);
    assert.equal(prende(5000, 400), 240, 'janela pequena: vale o mínimo'); assert.equal(prende(50, 700, 180, 220), 180);
});
test('item 2 · o terminal carrega busca e links, tem atalhos explícitos e a Conversa reusa o mesmo componente', () => {
    const t = le('src/v2/Terminal.tsx'), c = le('src/v2/Conversa.tsx'), a = le('src/v2/sec11/acoplado.tsx'), p = le('src/v2/sec11/PainelTerminal.tsx');
    acha(t, /from '@xterm\/addon-search'/); acha(t, /from '@xterm\/addon-web-links'/);
    acha(t, /new WebLinksAddon\(\(_ev: MouseEvent, uri: string\) => \{ window\.open\(uri, '_blank', 'noopener,noreferrer'\)/, 'link abre fora, sem acesso à janela do app');
    acha(t, /!ev\.shiftKey && k === 'f'/); acha(t, /ev\.shiftKey && k === 'c'/); acha(t, /ev\.shiftKey && k === 'v'/);
    acha(t, /export function Paineis/); acha(t, /data-dividir/);
    acha(p, /import \{ Paineis, comConfirmacao, type Catalogo, type Sessao \} from '\.\.\/Terminal'/, 'o painel acoplado reusa o componente da tela cheia');
    acha(p, /Assumir o terminal da Koema/);
    acha(a, /role="separator"/); acha(a, /lazy\(\(\) => import\('\.\/PainelTerminal'\)\)/, 'o xterm só baixa quando o painel abre');
    acha(c, /<ComTerminal chamadas=/); acha(c, /<BotaoTerminal \/>/); acha(c, /abreTerminal\(sessaoTerminal\)/, 'o link da ação do agente abre o painel ao lado');
    const pk = JSON.parse(le('package.json')).dependencies;
    assert.ok(pk['@xterm/addon-search'] && pk['@xterm/addon-web-links']);
});

// ───────────────────────── item 3 · arquivos alterados por turno
test('item 3 · lado a lado: troca fica na mesma linha, sobra fica sozinha, igual vai nos dois lados', () => {
    const p = ladoALado([{ t: ' ', s: 'a' }, { t: '-', s: 'velho 1' }, { t: '-', s: 'velho 2' }, { t: '+', s: 'novo 1' }, { t: '…', s: '' }, { t: '+', s: 'só entrou' }, { t: ' ', s: 'z' }]);
    assert.deepEqual(p, [{ e: 'a', d: 'a' }, { e: 'velho 1', d: 'novo 1' }, { e: 'velho 2', d: null }, { e: null, d: null, pulo: true }, { e: null, d: 'só entrou' }, { e: 'z', d: 'z' }]);
    assert.deepEqual(ladoALado([]), []);
});
function mundoHarness(passos) {
    const casa = fs.mkdtempSync(path.join(BASE, 'casa-')), raiz = path.join(casa, 'Koema-area');
    for (const d of ['.koema', '.claude', 'Koema-area']) fs.mkdirSync(path.join(casa, d), { recursive: true });
    fs.writeFileSync(path.join(casa, '.koema/trust.json'), '{"confiado":["kernel"]}\n'); fs.writeFileSync(path.join(casa, '.claude/settings.json'), '{"hooks":{}}\n');
    const fila = [...passos], motor = async function* () { for (const parte of fila.shift() ?? [{ tipo: 'texto', delta: 'fim' }]) yield parte; };
    const h = criarHarness({ dir: path.join(casa, 'estado-harness'), raiz, home: casa, motor, leitura: {}, efeitos: { lerQuadro: () => ({ pendencias: [], frentes: [] }), kernel: async () => ({ ok: true, dado: {} }) }, agora: () => 1_800_000_000_000, sincronizadas: { pastas: [], falhas: [] } });
    const { sessao } = h.novaSessao(); h.definirModo(sessao, 'escrita_aprovada');
    const aprova = async () => { const a = h.desde(sessao).projecoes.aprovacoes.find((x) => x.estado === 'pendente'); assert.ok(a, 'esperava cartão de aprovação');
        try { h.responderAprovacao(a.id, { escolha: 'uma_vez' }); } catch (e) { if (e?.status !== 428) throw e; h.responderAprovacao(a.id, { escolha: 'uma_vez', texto: clica(e.extra) }); } await h.espera(sessao); };
    const turno = async (n) => { h.enviar(sessao, 'pedido de teste'); await h.espera(sessao); for (let i = 0; i < n; i++) await aprova(); };
    return { h, sessao, raiz, turno };
}
const grava = (caminho, conteudo) => ({ tipo: 'chamada', nome: 'gravar_arquivo', args: JSON.stringify({ caminho, conteudo }) });
test('item 3 · aceitar e rejeitar POR ARQUIVO: rejeitar devolve só aquele, com confirmação; o turno segue podendo ser desfeito', async () => {
    const m = mundoHarness([[grava('fica.md', 'versão 2\n'), grava('volta.md', 'mudado\n'), grava('novo.md', 'criado\n')], [{ tipo: 'texto', delta: 'feito' }]]);
    const fica = path.join(m.raiz, 'fica.md'), volta = path.join(m.raiz, 'volta.md'), novo = path.join(m.raiz, 'novo.md');
    fs.writeFileSync(fica, 'versão 1\n'); fs.writeFileSync(volta, 'original\n');
    await m.turno(3);
    assert.equal(fs.readFileSync(volta, 'utf8'), 'mudado\n'); assert.ok(fs.existsSync(novo));
    const dec = (caminho, decisao, mais = {}) => m.h.decidirArquivo(m.sessao, { turno: 1, caminho, decisao, ...mais });
    // aceitar: só registra
    assert.equal(dec(fica, 'aceitar').decisao, 'aceito'); assert.equal(fs.readFileSync(fica, 'utf8'), 'versão 2\n');
    assert.throws(() => dec(fica, 'rejeitar'), recusa(409, /já foi aceito/));
    // rejeitar: 1º tempo mostra o que volta e não mexe em nada; eco do resumo não serve de confirmação
    let previa, token;
    assert.throws(() => dec(volta, 'rejeitar'), (e) => { previa = e.extra?.resumo; token = e.extra?.pedido && clica(e.extra); return e.status === 428; });
    acha(previa, /volta\.md: volta à versão anterior/); acha(previa, /Os outros arquivos do turno ficam como estão/);
    assert.equal(fs.readFileSync(volta, 'utf8'), 'mudado\n', 'a prévia não mexe no arquivo');
    assert.throws(() => dec(volta, 'rejeitar', { confirmacao: previa }), (e) => e.status === 428, 'o texto do resumo não vale como clique');
    assert.equal(dec(volta, 'rejeitar', { confirmacao: token }).decisao, 'rejeitado');
    assert.equal(fs.readFileSync(volta, 'utf8'), 'original\n'); assert.equal(fs.readFileSync(fica, 'utf8'), 'versão 2\n', 'os outros ficam');
    // arquivo criado no turno: rejeitar remove
    let t2; assert.throws(() => dec(novo, 'rejeitar'), (e) => { t2 = e.extra?.pedido && clica(e.extra); return e.status === 428 && /é removido/.test(e.extra.resumo); });
    dec(novo, 'rejeitar', { confirmacao: t2 }); assert.equal(fs.existsSync(novo), false);
    const arqs = m.h.desde(m.sessao).projecoes.turnos[0].arquivos;
    assert.deepEqual(arqs.map((a) => [path.basename(a.caminho), a.decisao]), [['fica.md', 'aceito'], ['volta.md', 'rejeitado'], ['novo.md', 'rejeitado']]);
    assert.equal(m.h.desde(m.sessao).projecoes.turnos[0].desfeito, false, 'decidir um arquivo não marca o turno como desfeito');
    // recusas
    assert.throws(() => dec(path.join(m.raiz, 'outro.md'), 'aceitar'), recusa(404));
    assert.throws(() => m.h.decidirArquivo(m.sessao, { turno: 1, caminho: fica, decisao: 'apagar' }), recusa(400));
    // o "Desfazer turno" continua valendo: o que foi rejeitado já está como antes
    let t3, resumo; assert.throws(() => m.h.desfazer(m.sessao, { turno: 1 }), (e) => { resumo = e.extra?.resumo; t3 = clica(e.extra); return e.status === 428; });
    acha(resumo, /volta\.md: já está como antes/);
    m.h.desfazer(m.sessao, { turno: 1, confirmacao: t3 }); assert.equal(fs.readFileSync(fica, 'utf8'), 'versão 1\n');
    assert.throws(() => dec(fica, 'aceitar'), recusa(409));
});
test('item 3 · rejeitar não passa por cima de arquivo mexido por fora', async () => {
    const m = mundoHarness([[grava('a.md', 'do turno\n')], [{ tipo: 'texto', delta: 'feito' }]]), a = path.join(m.raiz, 'a.md');
    fs.writeFileSync(a, 'antes\n'); await m.turno(1); fs.writeFileSync(a, 'mexido por fora\n');
    assert.throws(() => m.h.decidirArquivo(m.sessao, { turno: 1, caminho: a, decisao: 'rejeitar' }), recusa(409, /mudou por fora/));
    assert.equal(fs.readFileSync(a, 'utf8'), 'mexido por fora\n');
});
test('item 3 · diff da SESSÃO inteira: da versão de antes da primeira escrita ao disco de agora, somando os turnos', async () => {
    const m = mundoHarness([[grava('a.md', 'um\ndois\n')], [{ tipo: 'texto', delta: 'ok' }], [grava('a.md', 'um\ndois\ntrês\n'), grava('b.md', 'novo\n')], [{ tipo: 'texto', delta: 'ok' }]]);
    fs.writeFileSync(path.join(m.raiz, 'a.md'), 'um\n');
    await m.turno(1); await m.turno(2);
    const d = m.h.diferencaSessao(m.sessao);
    assert.equal(d.total, 2); assert.equal(d.cortado, false);
    const a = d.arquivos.find((x) => x.caminho.endsWith('a.md')), b = d.arquivos.find((x) => x.caminho.endsWith('b.md'));
    assert.equal(a.desde_turno, 1); assert.equal(a.existia, true); assert.deepEqual([a.mais, a.menos], [2, 0], 'as duas escritas somadas contra o original');
    assert.deepEqual(a.linhas.filter((l) => l.t === '+').map((l) => l.s), ['dois', 'três']);
    assert.equal(b.desde_turno, 2); assert.equal(b.existia, false); assert.equal(b.mais, 1);
    assert.deepEqual([d.mais, d.menos], [3, 0]);
});
test('item 3 · a tela tem as duas vistas, os botões por arquivo e o diff da sessão; por trecho ficou de fora, e a tela do código diz', () => {
    const d = le('src/v2/sec11/Diferenca.tsx'), c = le('src/v2/Conversa.tsx'), r = le('servidor/harness/rotas.mjs');
    acha(d, /data-dif="lado"/); acha(d, /data-dif="unificada"/); acha(d, /Rejeitar a mudança em/); acha(d, /h\/diferenca_sessao/);
    acha(d, /Por trecho \(hunk\) NÃO existe/);
    acha(c, /<DecideArquivo /); acha(c, /<DiferencaDaSessao /); acha(c, /<VistaDiferenca /);
    acha(r, /roteador\.escrita\(`\$\{P\}\/arquivo\/decidir`/); acha(r, /roteador\.leitura\(`\$\{P\}\/diferenca_sessao`/);
});

// ───────────────────────── item 4 · Arquivos
test('item 4 · prévia: bytes só de imagem e PDF, dentro da jaula, nunca de segredo, até 8 MB', () => {
    const raiz = fs.mkdtempSync(path.join(BASE, 'arq-')), raizes = { work: raiz };
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync(path.join(raiz, 'ponto.PNG'), png); fs.writeFileSync(path.join(raiz, 'doc.pdf'), '%PDF-1.4\n'); fs.writeFileSync(path.join(raiz, 'nota.txt'), 'texto');
    fs.writeFileSync(path.join(raiz, 'token.png'), png); fs.writeFileSync(path.join(BASE, 'fora.png'), png); fs.symlinkSync(path.join(BASE, 'fora.png'), path.join(raiz, 'link.png'));
    const r = lerBruto(raizes, 'work', 'ponto.PNG');
    assert.equal(r.tipo, 'image/png'); assert.equal(r.tamanho, png.length); assert.ok(Buffer.from(r.base64, 'base64').equals(png));
    assert.equal(lerBruto(raizes, 'work', 'doc.pdf').tipo, 'application/pdf');
    assert.throws(() => lerBruto(raizes, 'work', 'nota.txt'), recusa(415));
    assert.throws(() => lerBruto(raizes, 'work', 'token.png'), recusa(403, /segredo/));
    assert.throws(() => lerBruto(raizes, 'work', '../fora.png'), recusa(403));
    assert.throws(() => lerBruto(raizes, 'work', 'link.png'), recusa(403, /fora da raiz/));
    assert.throws(() => lerBruto(raizes, 'outra', 'ponto.PNG'), recusa(400));
    fs.writeFileSync(path.join(raiz, 'grande.png'), Buffer.alloc(MAX_BRUTO + 1));
    assert.throws(() => lerBruto(raizes, 'work', 'grande.png'), recusa(413));
    acha(le('servidor/onda1/rotas.mjs'), /roteador\.get\('\/api\/k\/arquivo\/bruto',.*\{ token: true \}\)/);
});
test('item 4 · CSV vira tabela (aspas, separador, corte) e o tipo de prévia sai da extensão', () => {
    assert.deepEqual(csv('nome,valor\n"Silva, Ana",10\n"diz ""oi""",20\n').linhas, [['nome', 'valor'], ['Silva, Ana', '10'], ['diz "oi"', '20']]);
    assert.deepEqual(csv('a;b\r\n1;2').linhas, [['a', 'b'], ['1', '2']]);
    assert.deepEqual(csv('a\tb\n1\t2\n').linhas, [['a', 'b'], ['1', '2']]);
    const grande = csv(Array.from({ length: 500 }, (_, i) => `${i},x`).join('\n'), 200); assert.equal(grande.linhas.length, 200); assert.equal(grande.cortado, true);
    assert.deepEqual(csv('').linhas, []);
    assert.deepEqual(['a.PNG', 'b.jpeg', 'c.pdf', 'd.csv', 'e.tsv', 'f.svg', 'g.ts'].map(tipoPrevia), ['imagem', 'imagem', 'pdf', 'csv', 'csv', null, null]);
});
test('item 4 · editor CodeMirror com busca, desfazer e Ctrl+S; abas com marca de não salvo; Ctrl+P; arrastar para a conversa', () => {
    const e = le('src/v2/sec11/Editor.tsx'), a = le('src/v2/Arquivos.tsx'), c = le('src/v2/Conversa.tsx'), pk = JSON.parse(le('package.json')).dependencies;
    for (const dep of ['@codemirror/state', '@codemirror/view', '@codemirror/commands', '@codemirror/search', '@codemirror/language']) assert.ok(pk[dep], dep);
    acha(e, /search\(\{ top: true \}\)/); acha(e, /\.\.\.searchKeymap, \.\.\.historyKeymap/); acha(e, /key: 'Mod-s'/); acha(e, /syntaxHighlighting\(cores\)/);
    naoAcha(e, /#[0-9a-fA-F]{3,6}\b/, 'cores só dos tokens da casa');
    acha(a, /lazy\(\(\) => import\('\.\/sec11\/Editor'\)\)/, 'o editor só baixa quando um arquivo abre');
    acha(a, /role="tablist" aria-label="Arquivos abertos"/); acha(a, /data-suja=/); acha(a, /e\.key\.toLowerCase\(\) === 'p'/);
    acha(a, /draggable=\{e\.tipo !== 'pasta'\}/); acha(a, /data-soltar-conversa/);
    acha(c, /application\/x-koema-arquivo/, 'o campo de mensagem aceita o arquivo arrastado'); acha(c, /ev\.dataTransfer\.files\]\.slice\(0, 5\)\.forEach\(anexa\)/);
    // PDF: sem afrouxar a política de conteúdo (o leitor do navegador abre em outra aba)
    naoAcha(le('src/v2/sec11/Previa.tsx'), /<iframe|<embed|<object/);
});

// ───────────────────────── item 5 · git: preparar por arquivo, stash, pull
test('item 5 · o estado do git separa preparado de pendente, com caminho que tem espaço e arquivo novo', () => {
    const s = estadoGit('# branch.oid abc\n# branch.head principal\n# branch.ab +2 -1\n1 M. N... 100644 100644 100644 aaa bbb a.txt\n1 .M N... 100644 100644 100644 aaa bbb com espaço.txt\n1 MM N... 100644 100644 100644 aaa bbb dois.txt\n2 R. N... 100644 100644 100644 aaa bbb R100 novo nome.txt\tvelho.txt\n? solto.md\n');
    assert.deepEqual([s.ramo, s.ahead, s.behind], ['principal', 2, 1]);
    assert.deepEqual(s.itens.map((i) => [i.caminho, i.preparado, i.pendente, i.novo]), [['a.txt', true, false, false], ['com espaço.txt', false, true, false], ['dois.txt', true, true, false], ['novo nome.txt', true, false, false], ['solto.md', false, true, true]]);
    assert.deepEqual(estadoGit(undefined).itens, []);
});
test('item 5 · preparar POR ARQUIVO e commit só do preparado; tirar do preparado não mexe no arquivo', async () => {
    const r = repoNovo('preparar');
    fs.writeFileSync(path.join(r, 'a.txt'), 'um\ndois\n'); fs.writeFileSync(path.join(r, 'b.txt'), 'b mudou\n'); fs.writeFileSync(path.join(r, 'com espaço.txt'), 'novo\n');
    assert.equal((await gitAcao(r, 'preparar', { arquivo: 'a.txt' })).ok, true);
    assert.equal((await gitAcao(r, 'preparar', { arquivo: 'com espaço.txt' })).ok, true);
    let st = estadoGit((await gitConsultar(r, 'status')).texto);
    assert.deepEqual(st.itens.filter((i) => i.preparado).map((i) => i.caminho).sort(), ['a.txt', 'com espaço.txt']);
    assert.equal((await gitAcao(r, 'preparar', { arquivo: 'com espaço.txt', tirar: true })).ok, true);
    assert.equal(fs.readFileSync(path.join(r, 'com espaço.txt'), 'utf8'), 'novo\n', 'tirar do preparado não apaga nem muda o arquivo');
    st = estadoGit((await gitConsultar(r, 'status')).texto); assert.deepEqual(st.itens.filter((i) => i.preparado).map((i) => i.caminho), ['a.txt']);
    // recusas: fora da raiz, caminho absoluto, arquivo sem mudança
    await assert.rejects(() => gitAcao(r, 'preparar', { arquivo: '../fora.txt' }), recusa(400));
    await assert.rejects(() => gitAcao(r, 'preparar', { arquivo: path.join(r, 'a.txt') }), recusa(400));
    await assert.rejects(() => gitAcao(r, 'preparar', { arquivo: 'nao-mudou.txt' }), recusa(400, /não tem mudança/));
    const c = await comCartao(r, 'commit', { mensagem: 'só o a', so_preparado: true });
    acha(c.resumo, /Entra SÓ o que está preparado \(1 arquivo\)/); acha(c.resumo, /• a\.txt/); naoAcha(c.resumo, /b\.txt/);
    assert.equal(c.r.ok, true, JSON.stringify(c.r));
    assert.equal(g(r, 'show', '--name-only', '--pretty=', 'HEAD').trim(), 'a.txt');
    acha(g(r, 'status', '--porcelain'), / M b\.txt/, 'o que não foi preparado continua pendente');
    await assert.rejects(() => gitAcao(r, 'commit', { mensagem: 'x', so_preparado: true }), recusa(400, /nada preparado/));
});
test('item 5 · stash: guardar (com confirmação), listar e aplicar; chave de config fora da lista recusa antes', async () => {
    const r = repoNovo('guardar');
    await assert.rejects(() => gitAcao(r, 'stash_guardar', {}), recusa(400, /nada para guardar/));
    fs.writeFileSync(path.join(r, 'solto.md'), 'não rastreado\n');
    await assert.rejects(() => gitAcao(r, 'stash_guardar', {}), recusa(400, /só há arquivo novo/));
    fs.writeFileSync(path.join(r, 'a.txt'), 'um\nrascunho\n');
    const s = await comCartao(r, 'stash_guardar', { mensagem: 'ideia pela metade' });
    acha(s.resumo, /1 arquivo sai da pasta de trabalho/); acha(s.resumo, /• a\.txt/); acha(s.resumo, /Arquivo novo que o git ainda não acompanha fica na pasta como está \(1\)/); assert.equal(s.r.ok, true, JSON.stringify(s.r));
    assert.equal(fs.readFileSync(path.join(r, 'a.txt'), 'utf8'), 'um\n'); assert.equal(fs.readFileSync(path.join(r, 'solto.md'), 'utf8'), 'não rastreado\n', 'o não rastreado fica onde está');
    const lista = await gitConsultar(r, 'stash');
    assert.equal(lista.itens.length, 1); assert.equal(lista.itens[0].n, 0); acha(lista.itens[0].assunto, /ideia pela metade/); assert.ok(lista.itens[0].em > 0);
    await assert.rejects(() => gitAcao(r, 'stash_aplicar', { n: 7 }), recusa(404));
    await assert.rejects(() => gitAcao(r, 'stash_aplicar', { n: '0; rm -rf' }), recusa(404));
    const a = await comCartao(r, 'stash_aplicar', { n: 0 }); assert.equal(a.r.ok, true, JSON.stringify(a.r));
    assert.equal(fs.readFileSync(path.join(r, 'a.txt'), 'utf8'), 'um\nrascunho\n'); assert.equal(fs.readFileSync(path.join(r, 'solto.md'), 'utf8'), 'não rastreado\n');
    assert.equal((await gitConsultar(r, 'stash')).itens.length, 1, 'aplicar não tira da pilha');
    g(r, 'config', 'core.fsmonitor', 'echo x');
    await assert.rejects(() => gitAcao(r, 'stash_guardar', {}), (e) => e.status === 409 && /core\.fsmonitor/.test(e.message));
    await assert.rejects(() => gitAcao(r, 'preparar', { arquivo: 'a.txt' }), recusa(409));
});
test('item 5 · pull: mesmas travas do push (remoto de rede, lista de config, ramo atual) e só avanço rápido', async () => {
    const r = repoNovo('puxar'), origem = path.join(BASE, 'origem.git');
    g(BASE, 'clone', '-q', '--bare', r, origem);
    await assert.rejects(() => gitAcao(r, 'pull', {}), recusa(400, /remoto "origin" não existe/));
    g(r, 'remote', 'add', 'origin', `file://${origem}`);
    await assert.rejects(() => gitAcao(r, 'pull', {}), (e) => e.status === 400 && /pull só para remoto de rede/.test(e.message) && e.extra.remoto_local === true);
    g(r, 'remote', 'set-url', 'origin', 'https://usuario:senha@exemplo.invalid/x.git');
    await assert.rejects(() => gitAcao(r, 'pull', {}), (e) => e.status === 400 && /tem @/.test(e.message) && !/usuario:senha|exemplo\.invalid/.test(e.message), 'credencial no endereço: recusa sem ecoar');
    await assert.rejects(() => gitAcao(r, 'pull', { remoto: '--upload-pack=x' }), recusa(400, /nome de remoto/));
    g(r, 'branch', 'outro');
    g(r, 'remote', 'set-url', 'origin', 'https://127.0.0.1:9/dono/repo.git');
    await assert.rejects(() => gitAcao(r, 'pull', { ramo: 'outro' }), recusa(400, /só atualiza o ramo em que você está/));
    await assert.rejects(() => gitAcao(r, 'pull', { ramo: 'nao-existe' }), recusa(400, /nome de ramo/));
    // o cartão diz de onde vem e onde conecta; a porta 9 desta máquina recusa a conexão: o pull falha e o ramo não anda
    const antes = g(r, 'rev-parse', 'HEAD').trim(), p = await comCartao(r, 'pull', {});
    acha(p.resumo, /só por avanço rápido/); acha(p.resumo, /De: https:\/\/127\.0\.0\.1:9\/dono\/repo\.git/); acha(p.resumo, /o app não faz merge nem rebase/);
    assert.deepEqual(p.destino, { host: '127.0.0.1', porta: 9, esquema: 'https', url: 'https://127.0.0.1:9/dono/repo.git' });
    assert.equal(p.r.ok, false); assert.ok(p.r.erro); assert.equal(g(r, 'rev-parse', 'HEAD').trim(), antes);
    g(r, 'config', 'url.https://x/.insteadOf', 'https://127.0.0.1:9/');
    await assert.rejects(() => gitAcao(r, 'pull', {}), (e) => e.status === 409 && /insteadof/i.test(e.message), 'chave fora da lista recusa antes do cartão');
});
test('item 5 · a linha de comando do pull faz avanço rápido de verdade e recusa ramo divergente (pela porta única, protocolo de arquivo só no teste)', async () => {
    const r = repoNovo('ff'), origem = path.join(BASE, 'ff-origem.git'), outro = path.join(BASE, 'ff-outro');
    g(BASE, 'clone', '-q', '--bare', r, origem); g(BASE, 'clone', '-q', origem, outro); g(outro, 'config', 'user.email', 'o@local'); g(outro, 'config', 'user.name', 'Outro');
    fs.writeFileSync(path.join(outro, 'novo.txt'), 'do remoto\n'); g(outro, 'add', '-A'); g(outro, 'commit', '-qm', 'do remoto'); g(outro, 'push', '-q', 'origin', 'principal');
    const args = argsPull(`file://${origem}`, 'origin', 'principal');
    assert.ok(args.includes('--ff-only') && args.includes('--no-rebase') && args.includes('--no-recurse-submodules') && args.includes('--upload-pack=git-upload-pack'));
    assert.equal(args.at(-1), '+refs/heads/principal:refs/remotes/origin/principal'); assert.equal(args.at(-3), '--');
    const puxa = () => git(r, args, { ajuste: [['protocol.file.allow', 'user']] });
    const ok = await puxa(); assert.equal(ok.code, 0, ok.err);
    assert.equal(fs.readFileSync(path.join(r, 'novo.txt'), 'utf8'), 'do remoto\n'); assert.equal(g(r, 'rev-parse', 'HEAD').trim(), g(outro, 'rev-parse', 'HEAD').trim());
    assert.equal(g(r, 'rev-parse', 'refs/remotes/origin/principal').trim(), g(r, 'rev-parse', 'HEAD').trim(), 'o ramo de acompanhamento anda junto');
    // divergiu: um commit local e outro no remoto → o pull recusa e o ramo local fica onde estava
    fs.writeFileSync(path.join(r, 'local.txt'), 'local\n'); g(r, 'add', '-A'); g(r, 'commit', '-qm', 'local');
    fs.writeFileSync(path.join(outro, 'mais.txt'), 'mais\n'); g(outro, 'add', '-A'); g(outro, 'commit', '-qm', 'mais'); g(outro, 'push', '-q', 'origin', 'principal');
    const antes = g(r, 'rev-parse', 'HEAD').trim(), div = await puxa();
    assert.notEqual(div.code, 0); assert.equal(g(r, 'rev-parse', 'HEAD').trim(), antes); assert.equal(fs.existsSync(path.join(r, 'mais.txt')), false);
});
test('item 5 · tudo novo do git passa pela porta única e a tela chama as ações novas', () => {
    const s = le('servidor/git/git.mjs'), t = le('src/v2/Repositorio.tsx');
    assert.equal((s.match(/\bexecFile\(|\bspawn\(/g) || []).length, 2, 'nenhum processo novo fora de git(): só o `which` e o editor que já existiam');
    for (const acao of ['pull', 'preparar', 'stash_guardar', 'stash_aplicar']) { acha(s, new RegExp(`case '${acao}':`)); acha(t, new RegExp(`'${acao}'`)); }
    acha(s, /async function remotoERamo\(raiz, corpo, acao\)/); acha(s, /await remotoERamo\(raiz, corpo, 'Push'\)/); acha(s, /await remotoERamo\(raiz, corpo, 'Pull'\)/);
    naoAcha(s, /worktree add/);
});

// ───────────────────────── item 6 · barra de estado
test('item 6 · "sem conexão desde…" não é mais cortado com reticências: frase curta, sem truncate, primeiro da fila da barra', () => {
    // Onda 22: a barra virou src/v2/BarraEstado.tsx (só itens inteiros; o que não cabe vai para o botão "…"). O corte e o popover são provados na tela (teste/onda22_sec10_16_tela.py).
    const a = le('src/App.tsx'), b = le('src/v2/BarraEstado.tsx');
    const sem = /\{ id: 'conexao', texto: `sem conexão desde \$\{desde\}`, conteudo: <span role="status" data-sem-conexao[^>]*>sem conexão desde \{desde\}<\/span> \}/.exec(a);
    assert.ok(sem, 'o aviso de sem conexão é um item da barra'); naoAcha(sem[0], /truncate/);
    assert.ok(a.indexOf("id: 'conexao'") < a.indexOf("id: 'motor'") || !a.includes("id: 'motor'"), 'conexão perdida vem antes dos outros itens');
    acha(b, /data-barra-estado/); naoAcha(b.slice(b.indexOf('data-barra-estado'), b.indexOf('>', b.indexOf('data-barra-estado'))), /truncate|[" ]h-7[" ]/);
});
