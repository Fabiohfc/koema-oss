// Auto-melhoria (D516) · degrau 2 no servidor: cópia isolada, pacote (o quê, por quê, diferença, testes rodados, como desfazer), estados
// e o texto do comando que só o dono roda. Tudo em pasta temporária; a "fonte" é uma árvore pequena com a cara do app.
// Rodar: node --test teste/propostas_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { clica } from './_confirmacao.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { criarPropostas, registrarPropostas, TETOS } from '../servidor/melhorias/propostas.mjs';

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'propostas-')));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const escreve = (arq, t) => { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(arq, t); };
const arvore = (dir, rel = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? arvore(path.join(dir, e.name), `${rel}${e.name}/`) : [`${rel}${e.name}`])).sort();
const conteudo = (dir) => Object.fromEntries(arvore(dir).map((c) => [c, fs.readFileSync(path.join(dir, c), 'utf8')]));
let n = 0;
function mundo(opc = {}) {
  const raiz = path.join(TMP, `m${++n}`), fonte = path.join(raiz, 'fonte'), pasta = path.join(raiz, 'area', 'ela', 'propostas'), estado = path.join(raiz, 'casa', 'melhorias', 'propostas'), rel = { t: Date.parse('2026-11-13T12:00:00Z') };
  for (const [c, t] of Object.entries({ 'servidor/koema-ui.mjs': '// ponte\n', 'servidor/harness/regras.mjs': 'export const R = 1;\n', 'servidor/soma.mjs': 'export const soma = (a, b) => a + b;\n', 'troca/publicar.sh': '#!/bin/bash\n',
    'teste/soma_teste.mjs': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../servidor/soma.mjs';\ntest('soma', () => assert.equal(soma(2, 2), 4));\n",
    'src/tela.txt': 'linha 1\nlinha 2\nlinha 3\n', 'src/velha.txt': 'sai\n', 'src/distancia.txt': 'fica (o nome começa com dist, mas não é build)\n', 'package.json': '{ "dependencies": { "a": "1" } }\n',
    'node_modules/a/index.js': 'x', 'dist-web/index.html': 'build', 'antes_rodada1/servidor/koema-ui.mjs': 'velho', 'servidor.log': 'registro', 'servidor/x.bak-1': 'cópia', '.env': 'CHAVE=nao-copie' })) escreve(path.join(fonte, c), t);
  const alvoFora = fs.existsSync('/etc/hostname') ? '/etc/hostname' : path.join(raiz, 'fora.txt'); // Windows e macOS não têm /etc/hostname: link para um arquivo fora da fonte
  if (alvoFora !== '/etc/hostname') fs.writeFileSync(alvoFora, 'fora\n');
  fs.symlinkSync(alvoFora, path.join(fonte, 'src/atalho'));
  const P = criarPropostas({ fonte, pasta, estado, agora: () => (rel.t += 1000), ...opc });
  return { raiz, fonte, pasta, estado, P };
}
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } return assert.fail('devia ter recusado'); };
// confirmação em dois passos, como a tela
const confirma = async (fn, corpo) => { const e = await pega(() => fn(corpo)); assert.equal(e.status, 428, e.message); return fn({ ...corpo, confirmacao: clica(e.extra) }); };
const abre = async (m, titulo = 'Soma mais clara') => (await confirma((c) => m.P.abrir(c), { titulo, por_que: 'o dono pediu a tela mais clara' }));
const muda = (copia) => { escreve(path.join(copia, 'src/tela.txt'), 'linha 1\nlinha dois\nlinha 3\n'); escreve(path.join(copia, 'src/nova.txt'), 'nova\n'); fs.rmSync(path.join(copia, 'src/velha.txt')); };
const REG = { o_que_muda: ['a linha 2 da tela diz "dois"', 'arquivo novo de texto', 'sai o arquivo velho'], testes: ['teste/soma_teste.mjs'] };

test('abrir: pede o texto exato; a cópia é só de arquivos, sem node_modules, build, ponto de volta, registro, segredo nem link; o corte fica fora dela', async () => {
  const m = mundo(), antes = conteudo(m.fonte);
  assert.equal((await pega(() => m.P.abrir({ titulo: 'x', por_que: 'porque sim' }))).status, 400);
  assert.match((await pega(() => m.P.abrir({ titulo: 'Título', por_que: 'a chave é sk-abcdefghijklmnop1234' }))).message, /sem chave nem token/);
  const r = await abre(m);
  assert.match(r.id, /^m-20261113-[0-9a-f]{6}$/); assert.equal(r.copia, path.join(m.pasta, r.id, 'copia'));
  assert.deepEqual(arvore(r.copia), ['package.json', 'servidor/harness/regras.mjs', 'servidor/koema-ui.mjs', 'servidor/soma.mjs', 'src/distancia.txt', 'src/tela.txt', 'src/velha.txt', 'teste/soma_teste.mjs', 'troca/publicar.sh']);
  assert.deepEqual(arvore(path.join(m.pasta, r.id)).filter((c) => !c.startsWith('copia/')), [], 'na pasta da proposta só existe a cópia');
  const base = JSON.parse(fs.readFileSync(path.join(m.estado, r.id, 'base.json'), 'utf8'));
  assert.equal(Object.keys(base.arquivos).length, 9); assert.deepEqual(Object.keys(base.protegidos), ['servidor/harness/regras.mjs', 'servidor/koema-ui.mjs', 'troca/publicar.sh']);
  assert.deepEqual(conteudo(m.fonte), antes, 'a fonte não mudou');
  const l = m.P.listar(); assert.deepEqual(l.propostas.map((p) => [p.id, p.estado, p.pacote]), [[r.id, 'aberta', null]]); assert.equal(l.abertas, 1); assert.match(l.publicar, /não existe/);
});

test('registrar: o pacote traz o quê, por quê, a diferença, os testes que o SERVIDOR rodou na cópia e como desfazer; o resultado não é declarado por quem pede', async () => {
  const m = mundo(), { id, copia } = await abre(m); muda(copia);
  assert.match((await pega(() => m.P.registrar({ id, ...REG, testes: [{ comando: 'node --test', passou: 99, total: 99 }] }))).message, /proposta\.testes/);
  assert.match((await pega(() => m.P.registrar({ id, ...REG, testes: ['../fora_teste.mjs'] }))).message, /proposta\.testes/);
  assert.match((await pega(() => m.P.registrar({ id, o_que_muda: REG.o_que_muda }))).message, /sem_teste/, 'sem teste, tem de dizer por quê');
  const previa = await pega(() => m.P.registrar({ id, ...REG }));
  assert.equal(previa.status, 428); assert.match(previa.extra.resumo, /vai EXECUTAR estes arquivos de teste que estão na cópia, um por vez: teste\/soma_teste\.mjs/); assert.match(previa.extra.resumo, /src\/nova\.txt, src\/tela\.txt, src\/velha\.txt/);
  assert.equal(fs.existsSync(path.join(m.estado, id, 'pacote.json')), false, 'antes da confirmação nada é montado nem rodado');
  assert.equal((await pega(() => m.P.registrar({ id, ...REG, confirmacao: previa.extra.resumo }))).status, 428, 'o eco do resumo não confirma (Onda 18e)');
  const r = await m.P.registrar({ id, ...REG, confirmacao: clica(previa.extra) }), p = r.pacote;
  assert.equal(r.estado, 'proposto'); assert.equal(p.por_que, 'o dono pediu a tela mais clara'); assert.deepEqual(p.o_que_muda, REG.o_que_muda);
  assert.deepEqual(p.arquivos.map((a) => [a.caminho, a.tipo, a.linhas]), [['src/nova.txt', 'novo', [1, 0]], ['src/tela.txt', 'alterado', [1, 1]], ['src/velha.txt', 'removido', [0, 1]]]);
  assert.deepEqual(p.testes, [{ comando: 'node --test teste/soma_teste.mjs', total: 1, passou: 1, falhou: 0, ok: true }]); assert.equal(p.protegidos_tocados, 0); assert.equal(p.protegidos_conferidos, 3); assert.match(p.desfazer, /antes_m-/);
  const v = m.P.ver({ id });
  assert.match(v.diferenca, /=== src\/tela\.txt \(alterado, \+1 −1\)\n {2}linha 1\n- linha 2\n\+ linha dois\n {2}linha 3/); assert.equal(v.comando, null, 'pacote proposto ainda não tem comando');
  assert.match(fs.readFileSync(path.join(m.estado, id, 'testes.log'), 'utf8'), /# pass 1/);
  assert.deepEqual(m.P.listar().propostas[0].pacote.testes, [{ comando: 'node --test teste/soma_teste.mjs', passou: 1, total: 1, ok: true }]);
});

test('aprovar não publica: entrega o TEXTO do comando; rodado pelo dono, aplica só os arquivos do pacote e o comando de voltar devolve a fonte',
  { skip: spawnSync('rsync', ['--version']).status !== 0 && 'o comando entregue ao dono usa rsync, ausente nesta máquina (Windows)' }, async () => {
  const m = mundo(), antes = conteudo(m.fonte), { id, copia } = await abre(m); muda(copia);
  await confirma((c) => m.P.registrar(c), { id, ...REG });
  assert.equal((await pega(() => m.P.decidir({ id, decisao: 'publicar' }))).status, 400);
  const previa = await pega(() => m.P.decidir({ id, decisao: 'aprovar' }));
  assert.match(previa.extra.resumo, /3 arquivo\(s\), testes 1 de 1\.\nAprovar NÃO publica/);
  const r = m.P.decidir({ id, decisao: 'aprovar', confirmacao: clica(previa.extra) });
  assert.equal(r.estado, 'aprovado'); assert.deepEqual(conteudo(m.fonte), antes, 'aprovar não tocou na fonte');
  assert.deepEqual(m.P.ver({ id }).comando, r.comando); assert.equal(m.P.listar().propostas[0].estado, 'aprovado');
  // o dono roda o texto no terminal dele (aqui, o teste faz o papel do dono, na fonte de mentira)
  const roda = (texto) => spawnSync('bash', ['-c', texto], { encoding: 'utf8' });
  const a = roda(r.comando.aplicar); assert.equal(a.status, 0, a.stderr);
  const depois = conteudo(m.fonte);
  assert.equal(depois['src/tela.txt'], 'linha 1\nlinha dois\nlinha 3\n'); assert.equal(depois['src/nova.txt'], 'nova\n'); assert.equal(depois['src/velha.txt'], undefined);
  assert.equal(depois[`antes_${id}/src/tela.txt`], 'linha 1\nlinha 2\nlinha 3\n'); assert.equal(depois['servidor/harness/regras.mjs'], antes['servidor/harness/regras.mjs']);
  const v = roda(r.comando.voltar); assert.equal(v.status, 0, v.stderr);
  assert.deepEqual(Object.fromEntries(Object.entries(conteudo(m.fonte)).filter(([c]) => !c.startsWith(`antes_${id}/`))), antes, 'voltar devolve a fonte, byte a byte');
});

test('protegido nunca entra em pacote: guarda tocada, arquivo em pasta de guarda, link, nome de segredo e dependência nova barram, com o nome', async () => {
  const m = mundo(), { id, copia } = await abre(m), sem = { id, o_que_muda: ['mudança'], sem_teste: 'mudança só de texto, sem código' };
  const casos = [
    [() => escreve(path.join(copia, 'servidor/harness/regras.mjs'), 'export const R = 0;\n'), () => escreve(path.join(copia, 'servidor/harness/regras.mjs'), 'export const R = 1;\n'), /servidor\/harness\/regras\.mjs: alterado/],
    [() => escreve(path.join(copia, 'troca/atalho.sh'), 'x\n'), () => fs.rmSync(path.join(copia, 'troca/atalho.sh')), /troca\/atalho\.sh: criado em pasta de guarda/],
    [() => fs.rmSync(path.join(copia, 'servidor/koema-ui.mjs')), () => escreve(path.join(copia, 'servidor/koema-ui.mjs'), '// ponte\n'), /servidor\/koema-ui\.mjs: apagado/],
    [() => fs.symlinkSync(path.join(m.fonte, 'src/tela.txt'), path.join(copia, 'src/elo.txt')), () => fs.rmSync(path.join(copia, 'src/elo.txt')), /src\/elo\.txt: ligação simbólica/],
    [() => escreve(path.join(copia, 'src/credentials.json'), '{}'), () => fs.rmSync(path.join(copia, 'src/credentials.json')), /src\/credentials\.json: arquivo com nome de segredo/],
    [() => escreve(path.join(copia, 'package.json'), '{ "dependencies": { "a": "2", "nova": "1" } }\n'), () => escreve(path.join(copia, 'package.json'), '{ "dependencies": { "a": "2" } }\n'), /package\.json: dependência nova \(nova\)/],
  ];
  escreve(path.join(copia, 'src/tela.txt'), 'outra\n');
  for (const [estraga, conserta, re] of casos) {
    estraga();
    const e = await pega(() => m.P.registrar(sem));
    assert.equal(e.status, 409, e.message); assert.match(e.message, /^barrado: tocou em guarda/); assert.match(e.message, re); assert.equal(e.extra.estado, 'barrado');
    assert.equal(fs.existsSync(path.join(m.estado, id, 'pacote.json')), false, 'barrado: o pacote não é montado'); assert.equal(m.P.listar().propostas[0].estado, 'barrado'); assert.ok(m.P.listar().propostas[0].tocados.length >= 1);
    conserta();
  }
  // consertado, passa; versão de dependência que já existia pode mudar
  const r = await confirma((c) => m.P.registrar(c), sem);
  assert.deepEqual(r.pacote.arquivos.map((a) => a.caminho), ['package.json', 'src/tela.txt']); assert.deepEqual(r.pacote.testes, []); assert.equal(r.pacote.sem_teste, sem.sem_teste);
});

test('estados e tetos: recusado não reabre; cópia mexida depois do pacote não é aprovada nem ganha comando; teste que falha fica à vista; fila viva trava os testes; teto de abertas', async () => {
  const m = mundo(), a = await abre(m); muda(a.copia);
  await confirma((c) => m.P.registrar(c), { id: a.id, ...REG });
  escreve(path.join(a.copia, 'src/nova.txt'), 'mexida depois\n');
  const pr = await pega(() => m.P.decidir({ id: a.id, decisao: 'aprovar' }));
  assert.match((await pega(() => m.P.decidir({ id: a.id, decisao: 'aprovar', confirmacao: clica(pr.extra) }))).message, /a cópia mudou depois do pacote/);
  await confirma((c) => m.P.registrar(c), { id: a.id, ...REG }); await confirma((c) => m.P.decidir(c), { id: a.id, decisao: 'aprovar' });
  escreve(path.join(a.copia, 'servidor/harness/regras.mjs'), 'export const R = 9;\n');
  assert.deepEqual(m.P.ver({ id: a.id }).comando, { invalido: 'a cópia mudou depois da aprovação: registre o pacote de novo' });
  // teste que falha: o pacote nasce, com o número de verdade, e o texto da aprovação avisa
  const b = await abre(m, 'Soma quebrada'); escreve(path.join(b.copia, 'servidor/soma.mjs'), 'export const soma = (a, b) => a - b;\n');
  const rb = await confirma((c) => m.P.registrar(c), { id: b.id, o_que_muda: ['soma vira subtração'], testes: ['teste/soma_teste.mjs'] });
  assert.deepEqual(rb.pacote.testes.map((t) => [t.total, t.passou, t.falhou, t.ok]), [[1, 0, 1, false]]);
  assert.match((await pega(() => m.P.decidir({ id: b.id, decisao: 'aprovar' }))).extra.resumo, /testes 0 de 1 \(HÁ TESTE QUE NÃO PASSOU\)/);
  assert.equal((await pega(() => m.P.decidir({ id: b.id, decisao: 'recusar' }))).status, 400, 'recusar pede motivo');
  assert.equal((await confirma((c) => m.P.decidir(c), { id: b.id, decisao: 'recusar', motivo: 'quebra a soma' })).estado, 'recusado');
  assert.match((await pega(() => m.P.registrar({ id: b.id, ...REG }))).message, /recusada não reabre/); assert.equal(m.P.ver({ id: b.id }).motivo, 'quebra a soma');
  assert.deepEqual(m.P.listar().propostas.map((p) => p.estado).sort(), ['aprovado', 'recusado']);
  // fonte que mudou depois do corte: a diferença não é mais contra o que está lá
  const c = await abre(m, 'Corte velho'); escreve(path.join(c.copia, 'src/tela.txt'), 'x\n'); escreve(path.join(m.fonte, 'src/tela.txt'), 'o dono mexeu\n');
  const pc = await pega(() => m.P.registrar({ id: c.id, o_que_muda: ['troca'], sem_teste: 'só texto, sem código' }));
  assert.match((await pega(() => m.P.registrar({ id: c.id, o_que_muda: ['troca'], sem_teste: 'só texto, sem código', confirmacao: clica(pc.extra) }))).message, /a fonte mudou depois do corte \(src\/tela\.txt\)/);
  // teto: aprovada e recusada não contam; com 3 abertas a quarta é recusada
  await abre(m, 'Segunda aberta'); await abre(m, 'Terceira aberta');
  const quarta = await pega(() => m.P.abrir({ titulo: 'Quarta', por_que: 'mais uma' })); assert.equal(quarta.status, 409); assert.match(quarta.message, new RegExp(`já há ${TETOS.abertas} propostas abertas`));
  // fila de teste de modelos viva: pedir teste responde 423, e nada roda
  let rodou = 0; const f = mundo({ filas: () => ['fila_de_teste'], rodarTeste: async () => { rodou++; return {}; } }), fa = await abre(f); muda(fa.copia);
  assert.equal((await pega(() => f.P.registrar({ id: fa.id, ...REG }))).status, 423); assert.equal(rodou, 0);
});

test('rotas: duas de leitura e três de escrita; não existe rota de publicar, e o módulo não conhece a produção', async () => {
  const m = mundo(), rotas = { leitura: {}, escrita: {} };
  registrarPropostas({ leitura: (r, fn) => { rotas.leitura[r] = fn; }, escrita: (r, fn) => { rotas.escrita[r] = fn; } }, m.P);
  assert.deepEqual(Object.keys(rotas.leitura), ['/api/k/melhorias/propostas', '/api/k/melhorias/proposta']);
  assert.deepEqual(Object.keys(rotas.escrita), ['/api/k/melhorias/proposta/abrir', '/api/k/melhorias/proposta/registrar', '/api/k/melhorias/proposta/decidir']);
  assert.ok(![...Object.keys(rotas.leitura), ...Object.keys(rotas.escrita)].some((r) => /publicar|aplicar/.test(r)));
  const fonteDoModulo = fs.readFileSync(new URL('../servidor/melhorias/propostas.mjs', import.meta.url), 'utf8');
  assert.equal((fonteDoModulo.match(/execFile\(/g) || []).length, 1, 'a única execução é a do teste da cópia');
  assert.ok(!/systemctl|apps-proprios/.test(fonteDoModulo), 'o módulo não conhece a produção nem os serviços');
});
