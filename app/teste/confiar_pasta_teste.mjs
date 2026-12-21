// Onda 18b/18d · "Confiar nas pastas". HOME isolada (pasta temporária): o ~/.claude.json real nunca é lido nem escrito.
// 18d (P1-2): a preferência é lida pelo servidor (nunca do corpo); só pasta que o app abriu no Terminal; casa, raiz e pastas sensíveis
// recusadas; backup com carimbo, os 5 últimos guardados. Uma recusa por teste nomeado.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarConfiarPasta, criarPrefConfiar, SENSIVEIS, tmuxQueConfia } from '../servidor/onda2/confiar_pasta.mjs';
import { criarTerminal } from '../servidor/onda2/terminal.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
// realpath: no macOS o tmpdir é /var → /private/var, e o Claude Code grava a pasta pelo caminho real (getcwd).
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'confiar-pasta-')));
// onda 18e (P1-5): `raizes` = as raízes liberadas do Terminal (lista do servidor); `ab` é essa lista no teste
const mundo = (nome, { pref = true, abertas } = {}) => {
  const casa = path.join(TMP, nome), proj = path.join(casa, 'work', 'proj');
  fs.mkdirSync(proj, { recursive: true });
  for (const s of SENSIVEIS) fs.mkdirSync(path.join(casa, s, 'dentro'), { recursive: true });
  const original = { numStartups: 42, userID: 'abc', oauthAccount: { email: 'x@y' }, projects: { [path.join(casa, 'outro')]: { allowedTools: ['Bash'], hasTrustDialogAccepted: false }, [proj]: { allowedTools: [], history: [{ display: 'oi' }], hasTrustDialogAccepted: false } }, tipsHistory: { a: 1 } };
  fs.writeFileSync(path.join(casa, '.claude.json'), JSON.stringify(original, null, 2), { mode: 0o600 });
  const ab = new Set(abertas ?? [path.join(casa, 'work')]);
  return { casa, proj, original, ab, arq: path.join(casa, '.claude.json'), confiar: criarConfiarPasta({ home: casa, preferencia: () => pref, raizes: () => ab }) };
};
const rec = (fn, status, re) => assert.throws(fn, (e) => { assert.equal(e.status, status, e.message); if (re) assert.match(e.message, re); return true; });
const intacto = (m, antes) => { assert.equal(fs.readFileSync(m.arq, 'utf8'), antes); assert.deepEqual(fs.readdirSync(m.casa).filter((n) => n.includes('.bak')), []); };

test('só projects[<pasta>].hasTrustDialogAccepted muda; backup com carimbo igual ao original; modo 0600; nenhum temporário sobra', () => {
  const m = mundo('a'), antes = fs.readFileSync(m.arq, 'utf8');
  const r = m.confiar({ pasta: m.proj });
  assert.equal(r.mudou, true); assert.match(r.backup, /^\.claude\.json\.bak-\d{8}-\d{6}-\d{3}$/);
  const depois = JSON.parse(fs.readFileSync(m.arq, 'utf8')), esperado = structuredClone(m.original);
  esperado.projects[m.proj].hasTrustDialogAccepted = true;
  assert.deepEqual(depois, esperado);
  assert.equal(fs.readFileSync(path.join(m.casa, r.backup), 'utf8'), antes);
  process.platform !== 'win32' && assert.equal(fs.statSync(m.arq).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(m.casa).filter((n) => n.includes('.tmp')), []);
  assert.equal(m.confiar({ pasta: m.proj }).mudou, false); // segunda vez: nada a gravar
});

test('recusa: preferência desligada no SERVIDOR, mesmo que o corpo diga automatico: true', () => {
  const m = mundo('pref', { pref: false }), antes = fs.readFileSync(m.arq, 'utf8');
  rec(() => m.confiar({ pasta: m.proj, automatico: true }), 409, /desligada/);
  intacto(m, antes);
});

test('recusa: pasta fora das raízes liberadas do Terminal (qualquer caminho da casa não basta)', () => {
  const m = mundo('naoaberta', { abertas: [] }), antes = fs.readFileSync(m.arq, 'utf8');
  rec(() => m.confiar({ pasta: m.proj }), 403, /raízes de projeto/);
  const m2 = mundo('outraraiz', { abertas: [path.join(TMP, 'outraraiz', 'docs')] }); fs.mkdirSync(path.join(m2.casa, 'docs'), { recursive: true });
  rec(() => m2.confiar({ pasta: m2.proj }), 403, /raízes de projeto/);
  intacto(m, antes);
});

// onda 18e (P1-5): antes a pasta pedida entrava no conjunto e logo era conferida nele (a checagem não protegia nada). Pedir a mesma
// pasta muitas vezes não a põe na lista: a lista é só a do servidor.
test('pedir de novo não libera: a lista de raízes não muda com o pedido', () => {
  const m = mundo('insiste', { abertas: [] }), antes = fs.readFileSync(m.arq, 'utf8');
  for (let i = 0; i < 3; i++) rec(() => m.confiar({ pasta: m.proj }), 403, /raízes de projeto/);
  assert.equal(m.ab.size, 0); intacto(m, antes);
  const ponte = fs.readFileSync(path.join(AQUI, '..', 'servidor', 'koema-ui.mjs'), 'utf8');
  assert.match(ponte, /raizes: \(\) => PREF_CONFIAR\.raizes\(\)/, 'na ponte, as raízes são as de PROJETO (onda 18f)');
  assert.doesNotMatch(ponte, /PASTAS_ABERTAS/);
});

test('as novas pastas sensíveis estão na lista', () => {
  for (const s of ['.aws', '.kube', '.koema', '.local', '.docker', '.npmrc', '.netrc']) assert.ok(SENSIVEIS.includes(s), s);
});

test('recusa: a casa inteira, mesmo se o app a abriu', () => {
  const m = mundo('casa'); m.ab.add(m.casa); const antes = fs.readFileSync(m.arq, 'utf8');
  rec(() => m.confiar({ pasta: m.casa }), 403, /casa inteira/);
  intacto(m, antes);
});

test('recusa: a raiz "/"', () => {
  const m = mundo('raiz'); m.ab.add('/'); const antes = fs.readFileSync(m.arq, 'utf8');
  rec(() => m.confiar({ pasta: '/' }), 403, /raiz/);
  intacto(m, antes);
});

for (const s of SENSIVEIS) {
  test(`recusa: pasta sensível ~/${s} e o que está dentro dela`, () => {
    const m = mundo(`sens${s}`), antes = fs.readFileSync(m.arq, 'utf8');
    for (const p of [path.join(m.casa, s), path.join(m.casa, s, 'dentro')]) { m.ab.add(p); rec(() => m.confiar({ pasta: p }), 403, /sensível/); }
    intacto(m, antes);
  });
}

test('recusa: relativo, inexistente, fora da casa, link para fora, JSON inválido — e o arquivo fica intacto', () => {
  const m = mundo('b'), antes = fs.readFileSync(m.arq, 'utf8');
  rec(() => m.confiar({ pasta: 'work/proj' }), 400, /absoluto/);
  rec(() => m.confiar({ pasta: path.join(m.casa, 'nao-existe') }), 404);
  m.ab.add(TMP); rec(() => m.confiar({ pasta: TMP }), 403, /dentro da sua casa/);
  fs.symlinkSync(TMP, path.join(m.casa, 'fuga')); m.ab.add(path.join(m.casa, 'fuga'));
  rec(() => m.confiar({ pasta: path.join(m.casa, 'fuga') }), 403);
  intacto(m, antes);
  fs.writeFileSync(m.arq, '{ quebrado');
  rec(() => m.confiar({ pasta: m.proj }), 409, /JSON válido/);
  assert.equal(fs.readFileSync(m.arq, 'utf8'), '{ quebrado');
});

test('backup nunca sobrescreve: cada escrita gera um novo, e só os 5 últimos ficam', () => {
  const m = mundo('bak'), feitos = [];
  for (let i = 0; i < 7; i++) {
    const p = path.join(m.casa, `p${i}`); fs.mkdirSync(p); m.ab.add(p);
    feitos.push(m.confiar({ pasta: p }).backup);
  }
  assert.equal(new Set(feitos).size, 7, 'nome de backup repetido');
  const ficaram = fs.readdirSync(m.casa).filter((n) => n.startsWith('.claude.json.bak-')).sort();
  assert.deepEqual(ficaram, feitos.slice(-5).sort());
  // o mais novo é o estado logo antes da última escrita: tem p5 confiável e não tem p6
  const ult = JSON.parse(fs.readFileSync(path.join(m.casa, feitos.at(-1)), 'utf8'));
  assert.equal(ult.projects[path.join(m.casa, 'p5')].hasTrustDialogAccepted, true); assert.equal(ult.projects[path.join(m.casa, 'p6')], undefined);
});

test('preferência do servidor: padrão ligada, grava e relê; valor torto recusado', async () => {
  const arq = path.join(TMP, 'prefs', 'prefs_servidor.json'), p = criarPrefConfiar({ arquivo: arq });
  assert.equal(p.ligada(), true);
  p.gravar({ ligada: false }); assert.equal(p.ligada(), false); assert.equal(p.ler().ligada, false);
  rec(() => p.gravar({ ligada: 'sim' }), 400);
  // onda 18g (P2-4): ligar pede confirmação na tela (428); desligar é livre
  rec(() => p.gravar({ ligada: true }), 428); assert.equal(p.ligada(), false, 'sem confirmar, continua desligada');
  await confirmaPelaTela((c) => p.gravar({ ligada: true, ...c }), {}); assert.equal(criarPrefConfiar({ arquivo: arq }).ligada(), true);
});

test('18g: .cargo, .azure, .m2 e .gradle são sensíveis', () => {
  for (const s of ['.cargo', '.azure', '.m2', '.gradle']) assert.ok(SENSIVEIS.includes(s), s);
});

test('Terminal: a marcação roda dentro de "abrir", depois da confirmação e antes do programa subir (terminal.mjs intocado)', async () => {
  const raiz = fs.mkdtempSync(path.join(TMP, 'raiz-')), bin = path.join(raiz, 'claude'); fs.writeFileSync(bin, '#!/bin/sh\n', { mode: 0o755 });
  const ordem = [], notas = [], tmux = async (a) => { ordem.push(`tmux ${a[0]}`); return ''; };
  const T = criarTerminal({ token: 't', hosts: [], raizes: [raiz], lancadores: [{ id: 'claude', nome: 'Claude Code', bin }], estrangeiras: async () => [],
    tmux: tmuxQueConfia((pasta, programa) => { ordem.push(`confia ${programa} ${pasta}`); return 'terminal: pasta marcada'; }, tmux, (x) => notas.push(x)) });
  await assert.rejects(() => T.abrir({ lancador: 'claude', pasta: raiz }), (e) => e.status === 428);
  assert.ok(!ordem.some((x) => x.startsWith('confia')), 'sem confirmação, nada é marcado');
  await confirmaPelaTela((c) => T.abrir(c), { lancador: 'claude', pasta: raiz });
  assert.ok(ordem.indexOf(`confia claude ${raiz}`) >= 0 && ordem.indexOf(`confia claude ${raiz}`) < ordem.indexOf('tmux new-session'), ordem.join(' | '));
  assert.deepEqual(notas, [{ feito: 'terminal: pasta marcada', pasta: raiz }]);
  // marcar falhou: o terminal abre igual e o motivo fica no registro
  const T2 = criarTerminal({ token: 't', hosts: [], raizes: [raiz], lancadores: [{ id: 'claude', nome: 'Claude Code', bin }], estrangeiras: async () => [],
    tmux: tmuxQueConfia(() => { throw new Error('pasta sensível'); }, tmux, (x) => notas.push(x)) });
  assert.ok((await confirmaPelaTela((c) => T2.abrir(c), { lancador: 'claude', pasta: raiz })).sessao);
  assert.match(notas.at(-1).erro, /pasta sensível/);
  const ponte = fs.readFileSync(path.join(AQUI, '..', 'servidor', 'koema-ui.mjs'), 'utf8');
  assert.match(ponte, /tmux: tmuxQueConfia\(confiaAoAbrir/);
  assert.doesNotMatch(ponte, /confiar-pasta', criarConfiarPasta/, 'a rota antiga que aceitava `automatico` do corpo saiu');
  assert.doesNotMatch(fs.readFileSync(path.join(AQUI, '..', 'src', 'v2', 'Terminal.tsx'), 'utf8'), /automatico: true/);
});

// ── Onda 18f (P1-2): raízes de PROJETO explícitas; padrão ~/work e ~/Documents/Antigravity; nunca a casa nem pasta sensível.
import { raizesProjetoPadrao } from '../servidor/onda2/confiar_pasta.mjs';
test('18f P1-2: novas pastas sensíveis (.mozilla, .password-store, .pki, .var, .cache, .thunderbird, Downloads)', () => {
  for (const s of ['.mozilla', '.password-store', '.pki', '.var', '.cache', '.thunderbird', 'Downloads']) assert.ok(SENSIVEIS.includes(s), s);
});
test('18f P1-2: padrão = ~/work e ~/Documents/Antigravity; pasta da casa fora delas não é confiada sozinha', () => {
  const casa = path.join(TMP, 'r18f'); fs.mkdirSync(path.join(casa, 'work', 'p'), { recursive: true }); fs.mkdirSync(path.join(casa, 'Documents', 'Antigravity', 'k'), { recursive: true }); fs.mkdirSync(path.join(casa, 'fotos'), { recursive: true });
  fs.writeFileSync(path.join(casa, '.claude.json'), '{}');
  const pref = criarPrefConfiar({ arquivo: path.join(casa, 'prefs.json'), home: casa });
  assert.deepEqual(pref.raizes(), raizesProjetoPadrao(casa));
  const confiar = criarConfiarPasta({ home: casa, preferencia: () => true, raizes: () => pref.raizes() });
  assert.equal(confiar({ pasta: path.join(casa, 'work', 'p') }).mudou, true);
  assert.equal(confiar({ pasta: path.join(casa, 'Documents', 'Antigravity', 'k') }).mudou, true);
  rec(() => confiar({ pasta: path.join(casa, 'fotos') }), 403, /raízes de projeto/);
});
test('18f P1-2: o dono troca as raízes (com confirmação); casa inteira e pasta sensível recusadas como raiz', () => {
  const casa = path.join(TMP, 'r18f2'); fs.mkdirSync(path.join(casa, 'fotos'), { recursive: true }); fs.writeFileSync(path.join(casa, '.claude.json'), '{}');
  const pref = criarPrefConfiar({ arquivo: path.join(casa, 'prefs.json'), home: casa });
  rec(() => pref.gravar({ raizes: [casa] }), 400, /casa inteira/);
  rec(() => pref.gravar({ raizes: ['~/.ssh'] }), 400, /sensível/);
  rec(() => pref.gravar({ raizes: ['~/Downloads'] }), 400, /sensível/);
  rec(() => pref.gravar({ raizes: ['/etc'] }), 400, /dentro da sua casa/);
  rec(() => pref.gravar({ raizes: ['~/fotos'] }), 428);
  confirmaPelaTela((c) => pref.gravar(c), { raizes: ['~/fotos'] });
  assert.deepEqual(pref.raizes(), [path.join(casa, 'fotos')]);
  assert.equal(pref.ler().padrao, false);
  const confiar = criarConfiarPasta({ home: casa, preferencia: () => true, raizes: () => pref.raizes() });
  assert.equal(confiar({ pasta: path.join(casa, 'fotos') }).mudou, true);
  // raiz gravada à mão no arquivo apontando para a casa: ignorada na hora de confiar
  fs.writeFileSync(path.join(casa, 'prefs.json'), JSON.stringify({ raizesProjeto: [casa] }));
  fs.mkdirSync(path.join(casa, 'outra'), { recursive: true });
  rec(() => confiar({ pasta: path.join(casa, 'outra') }), 403, /raízes de projeto/);
});
