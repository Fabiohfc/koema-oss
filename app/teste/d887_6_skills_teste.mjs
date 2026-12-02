// D887 · fatia 6 · skills da Koema em ~/.koema/skills (com ~/.claude/skills só como compatibilidade), portão de cópia (cleanroom) e Predador.
// Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/d887_6_skills_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { caminhoSkill, migrarSkillParaKoema, cleanroomCheck, publicaSemReserva } from '../servidor/caminhos_koema.mjs';
import { copiaPorCleanroom } from '../servidor/predador/entrega.mjs';

const T = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'd887-6-'));
process.on('exit', () => fs.rmSync(T, { recursive: true, force: true }));
let n = 0; const casa = () => { const c = path.join(T, `c${++n}`); fs.mkdirSync(c); return c; };
const skill = (c, raiz, nome, arq = 'SKILL.md', txt = 'x') => { const d = path.join(c, raiz, 'skills', nome); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, arq), txt); return d; };

test('caminhoSkill: ambiente absoluto > ~/.koema/skills > ~/.claude/skills > padrão novo; ambiente relativo é ignorado; nome inválido recusa', () => {
  const c = casa(); const env = {};
  assert.deepEqual(caminhoSkill({ nome: 'koema-cleanroom', arquivo: 'cleanroom_check.py', casa: c, env }), { caminho: path.join(c, '.koema/skills/koema-cleanroom/cleanroom_check.py'), origem: 'novo' });
  skill(c, '.claude', 'koema-cleanroom', 'cleanroom_check.py'); assert.equal(caminhoSkill({ nome: 'koema-cleanroom', arquivo: 'cleanroom_check.py', casa: c, env }).origem, 'legado');
  skill(c, '.koema', 'koema-cleanroom', 'cleanroom_check.py'); assert.equal(caminhoSkill({ nome: 'koema-cleanroom', arquivo: 'cleanroom_check.py', casa: c, env }).origem, 'koema');
  assert.deepEqual(caminhoSkill({ nome: 'koema-cleanroom', arquivo: 'cleanroom_check.py', casa: c, env: { KOEMA_SKILLS: path.resolve('/x/skills') } }), { caminho: path.join(path.resolve('/x/skills'), 'koema-cleanroom', 'cleanroom_check.py'), origem: 'ambiente' });
  assert.equal(caminhoSkill({ nome: 'koema-cleanroom', arquivo: 'cleanroom_check.py', casa: c, env: { KOEMA_SKILLS: 'relativo' } }).origem, 'koema');
  for (const nome of ['../x', 'a/b', '', 'A', '-x', null]) assert.throws(() => caminhoSkill({ nome, casa: c, env }), /inválido/, String(nome));
  assert.throws(() => caminhoSkill({ nome: 'ok', arquivo: '../../etc/passwd', casa: c, env }), /inválido/);
});

test('migrarSkillParaKoema: copia a pasta sem .git e sem link; modo 0700; o antigo fica intacto; 2ª vez = ja_existia; sem origem = sem_origem', () => {
  const c = casa(), d = skill(c, '.claude', 'koema-predador', 'SKILL.md', 'regras'); fs.chmodSync(d, 0o777); fs.mkdirSync(path.join(d, 'sub')); fs.writeFileSync(path.join(d, 'sub', 'a.md'), 'a'); fs.mkdirSync(path.join(d, '.git')); fs.writeFileSync(path.join(d, '.git', 'HEAD'), 'ref');
  const fora = path.join(T, 'segredo.txt'); fs.writeFileSync(fora, 'segredo'); fs.symlinkSync(fora, path.join(d, 'link.md'));
  assert.deepEqual(migrarSkillParaKoema({ nome: 'koema-predador', casa: c }), { skill: 'koema-predador', estado: 'copiada' });
  const novo = path.join(c, '.koema/skills/koema-predador');
  assert.equal(fs.readFileSync(path.join(novo, 'SKILL.md'), 'utf8'), 'regras'); assert.equal(fs.readFileSync(path.join(novo, 'sub/a.md'), 'utf8'), 'a');
  assert.ok(!fs.existsSync(path.join(novo, '.git')), 'copiou .git'); assert.ok(!fs.existsSync(path.join(novo, 'link.md')), 'copiou o link simbólico'); process.platform !== 'win32' && assert.equal(fs.statSync(novo).mode & 0o777, 0o700);
  assert.equal(fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8'), 'regras'); assert.ok(fs.existsSync(path.join(d, '.git/HEAD')), 'o antigo foi mexido');
  assert.equal(migrarSkillParaKoema({ nome: 'koema-predador', casa: c }).estado, 'ja_existia');
  assert.equal(migrarSkillParaKoema({ nome: 'nao-existe', casa: c }).estado, 'sem_origem');
  assert.deepEqual(fs.readdirSync(path.join(c, '.koema/skills')).filter((x) => x.includes('migrando')), [], 'sobrou temporário');
});

test('migrarSkillParaKoema: destino que já existe NUNCA é tocado; corrida (nome criado entre a cópia e a publicação) vence quem chegou antes; origem que é link simbólico não é copiada', () => {
  const c = casa(); skill(c, '.claude', 'a-skill', 'SKILL.md', 'antiga'); skill(c, '.koema', 'a-skill', 'SKILL.md', 'nova do dono');
  assert.equal(migrarSkillParaKoema({ nome: 'a-skill', casa: c }).estado, 'ja_existia'); assert.equal(fs.readFileSync(path.join(c, '.koema/skills/a-skill/SKILL.md'), 'utf8'), 'nova do dono');
  const c2 = casa(); skill(c2, '.claude', 'b-skill', 'SKILL.md', 'antiga');
  const r = migrarSkillParaKoema({ nome: 'b-skill', casa: c2, _antesDePublicar: (_n, novo) => { fs.mkdirSync(novo, { mode: 0o700 }); fs.writeFileSync(path.join(novo, 'SKILL.md'), 'quem chegou antes'); } });
  assert.equal(r.estado, 'ja_existia'); assert.equal(fs.readFileSync(path.join(c2, '.koema/skills/b-skill/SKILL.md'), 'utf8'), 'quem chegou antes');
  const c3 = casa(), real = path.join(T, 'skill_fora'); fs.mkdirSync(real); fs.writeFileSync(path.join(real, 'SKILL.md'), 'fora'); fs.mkdirSync(path.join(c3, '.claude/skills'), { recursive: true }); fs.symlinkSync(real, path.join(c3, '.claude/skills/c-skill'));
  assert.equal(migrarSkillParaKoema({ nome: 'c-skill', casa: c3 }).estado, 'sem_origem'); assert.ok(!fs.existsSync(path.join(c3, '.koema/skills/c-skill')));
  assert.throws(() => migrarSkillParaKoema({ nome: '../fuga', casa: c3 }), /inválido/);
});

test('migrarSkillParaKoema: falha no meio remove o temporário e deixa o destino inexistente (o resolvedor segue no antigo)', () => {
  const c = casa(); skill(c, '.claude', 'd-skill', 'SKILL.md', 'antiga');
  assert.throws(() => migrarSkillParaKoema({ nome: 'd-skill', casa: c, _antesDePublicar: () => { throw new Error('falhou no meio'); } }), /falhou no meio/);
  assert.deepEqual(fs.readdirSync(path.join(c, '.koema/skills')), [], 'sobrou temporário ou destino'); assert.equal(caminhoSkill({ nome: 'd-skill', casa: c, env: {} }).origem, 'legado');
});

test('copiaPorCleanroom: sem script explícito usa o caminho resolvido (Koema primeiro, legado depois); com script explícito, o dele; falha do verificador = não passou', async () => {
  const c = casa(), chamadas = []; const rodar = async (cmd, args) => { chamadas.push(args); return { ok: true, saida: '' }; };
  skill(c, '.claude', 'koema-cleanroom', 'cleanroom_check.py'); await copiaPorCleanroom({ casa: c, env: {}, rodar })({ saida: '/s', referencias: ['/r'] }); assert.equal(chamadas[0][1], path.join(c, '.claude/skills/koema-cleanroom/cleanroom_check.py'));
  skill(c, '.koema', 'koema-cleanroom', 'cleanroom_check.py'); await copiaPorCleanroom({ casa: c, env: {}, rodar })({ saida: '/s', referencias: ['/r'] }); assert.equal(chamadas[1][1], path.join(c, '.koema/skills/koema-cleanroom/cleanroom_check.py'));
  await copiaPorCleanroom({ casa: c, env: {}, script: '/outro.py', rodar })({ saida: '/s', referencias: ['/r'] }); assert.equal(chamadas[2][1], '/outro.py');
  const r = await copiaPorCleanroom({ casa: c, env: {}, rodar: async () => ({ ok: false, saida: 'REPROVADO: marca' }) })({ saida: '/s', referencias: ['/r'] }); assert.equal(r.ok, false); assert.match(r.resumo, /REPROVADO/);
});

// ── R1 do Codex, cada um reproduzido antes de corrigir ───────────────────────────────────────────────────────
test('R1·alto1: instalação concorrente entre a reserva e o rename NÃO é apagada pela limpeza', () => {
  const c = casa(); skill(c, '.claude', 'e-skill', 'SKILL.md', 'antiga');
  // Windows não reserva o nome (publica direto do temporário): o outro processo cria a pasta e a publicação desiste (ja_existia).
  const migra = () => migrarSkillParaKoema({ nome: 'e-skill', casa: c, _depoisDeReservar: (_n, novo) => { fs.mkdirSync(novo, { recursive: true }); fs.writeFileSync(path.join(novo, 'SKILL.md'), 'do outro processo'); } });
  if (process.platform === 'win32') assert.equal(migra().estado, 'ja_existia'); else assert.throws(migra);
  assert.equal(fs.readFileSync(path.join(c, '.koema/skills/e-skill/SKILL.md'), 'utf8'), 'do outro processo', 'apagou a instalação concorrente');
  assert.deepEqual(fs.readdirSync(path.join(c, '.koema/skills')).filter((x) => x.includes('migrando')), []);
});

test('R1·médio2: o portão de cópia resolve o caminho NA HORA do uso (skill migrada depois da subida vale)', async () => {
  const c = casa(), chamadas = []; const f = copiaPorCleanroom({ casa: c, env: {}, rodar: async (_c, a) => { chamadas.push(a[1]); return { ok: true, saida: '' }; } });
  skill(c, '.claude', 'koema-cleanroom', 'cleanroom_check.py'); await f({ saida: '/s', referencias: ['/r'] });
  skill(c, '.koema', 'koema-cleanroom', 'cleanroom_check.py'); await f({ saida: '/s', referencias: ['/r'] });
  assert.deepEqual(chamadas, [path.join(c, '.claude/skills/koema-cleanroom/cleanroom_check.py'), path.join(c, '.koema/skills/koema-cleanroom/cleanroom_check.py')]);
});

test('R1·médio3: erro que não é "não existe" (EACCES) na origem é FALHA, não sem_origem', () => {
  if (!(process.getuid?.() > 0)) return; // root ignora permissão; no Windows chmod 0o000 não nega leitura
  const c = casa(); const d = skill(c, '.claude', 'f-skill'); fs.chmodSync(path.join(c, '.claude/skills'), 0o000);
  try { assert.throws(() => migrarSkillParaKoema({ nome: 'f-skill', casa: c }), /EACCES|permission/i); } finally { fs.chmodSync(path.join(c, '.claude/skills'), 0o700); }
  assert.equal(d.length > 0, true);
});

test('R1·médio4: a Forja e o Predador usam o MESMO resolvedor (cleanroomCheck); o verificador ausente reprova a entrega; precedência não herda KOEMA_SKILLS', async () => {
  const fonte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.ok(!/\.claude\/skills\/koema-cleanroom/.test(fonte), 'koema-ui voltou ao caminho fixo do Claude'); assert.match(fonte, /cleanroomCheck\(\{ casa: HOME \}\)/); assert.match(fonte, /portaoCleanroom\(\{ script: cleanroomCheck\(/);
  const c = casa(); const rodar = async (_c, a) => (fs.existsSync(a[1]) ? { ok: true, saida: '' } : { ok: false, saida: 'python: nao achei o script' });
  assert.equal((await copiaPorCleanroom({ casa: c, env: {}, rodar })({ saida: '/s', referencias: ['/r'] })).ok, false, 'verificador ausente passou');
  skill(c, '.koema', 'koema-cleanroom', 'cleanroom_check.py'); assert.equal((await copiaPorCleanroom({ casa: c, env: {}, rodar })({ saida: '/s', referencias: ['/r'] })).ok, true);
  assert.equal(cleanroomCheck({ casa: c, env: {} }).origem, 'koema');
});

// ── R2 do Codex (2 altos, 2 médios, 1 baixo) ──────────────────────────────────────────────────────────────────
test('R2·alto2: reserva trocada por OUTRO diretório (vazio) entre a reserva e o rename não é sobrescrita nem apagada', () => {
  const c = casa(); skill(c, '.claude', 'g-skill', 'SKILL.md', 'antiga'); const sobra = path.join(T, 'reserva_de_outro');
  const r = migrarSkillParaKoema({ nome: 'g-skill', casa: c, _depoisDeReservar: (_n, novo) => { fs.rmSync(novo, { recursive: true, force: true }); fs.mkdirSync(sobra); fs.mkdirSync(novo); } }); // Windows: sem reserva, não há o que remover
  assert.equal(r.estado, 'ja_existia'); assert.ok(fs.existsSync(path.join(c, '.koema/skills/g-skill')), 'apagou/substituiu o diretório do outro');
  assert.deepEqual(fs.readdirSync(path.join(c, '.koema/skills/g-skill')), [], 'escreveu por cima do diretório do outro');
});

test('R2·alto1/médio4: a Forja registra o portão de cópia em TODA subida fora de ensaio (o caminho é resolvido no uso); no ensaio não', () => {
  const fonte = fs.readFileSync(new URL('../servidor/koema-ui.mjs', import.meta.url), 'utf8');
  assert.match(fonte, /\.\.\.\(!ENSAIO \? \{ portaoCopia: \(a\) => portaoCleanroom\(\{ script: cleanroomCheck\(\{ casa: HOME \}\)\.caminho \}\)\(a\) \} : \{\}\)/, 'portão condicionado à existência na subida, ou desligado');
  assert.ok(!/fs\.existsSync\(CLEANROOM\)/.test(fonte), 'a subida ainda decide pela existência do verificador');
});

test('R2·médio3 (decisão): ~/.claude/skills como junction/link do dono é layout legítimo: a skill é copiada (só leitura na origem)', () => {
  const c = casa(), real = path.join(T, 'arvore_skills'); fs.mkdirSync(path.join(real, 'h-skill'), { recursive: true }); fs.writeFileSync(path.join(real, 'h-skill/SKILL.md'), 'ok'); fs.mkdirSync(path.join(c, '.claude'), { recursive: true }); fs.symlinkSync(real, path.join(c, '.claude/skills'));
  assert.equal(migrarSkillParaKoema({ nome: 'h-skill', casa: c }).estado, 'copiada'); assert.equal(fs.readFileSync(path.join(c, '.koema/skills/h-skill/SKILL.md'), 'utf8'), 'ok'); assert.ok(fs.existsSync(path.join(real, 'h-skill/SKILL.md')));
});

test('D952 · publicação sem reserva (caminho do Windows): destino ocupado = perdeu e nada é substituído; livre = publica; outra falha sobe', () => {
  const c = casa(), tmp = path.join(c, 'tmp-x'), novo = path.join(c, 'novo'); fs.mkdirSync(tmp); fs.writeFileSync(path.join(tmp, 'a'), 'nosso');
  fs.mkdirSync(novo); fs.writeFileSync(path.join(novo, 'b'), 'de outro');
  assert.equal(publicaSemReserva(tmp, novo), false); assert.deepEqual(fs.readdirSync(novo), ['b'], 'o destino de outro foi substituído'); assert.ok(fs.existsSync(path.join(tmp, 'a')));
  fs.rmSync(novo, { recursive: true }); assert.equal(publicaSemReserva(tmp, novo), true); assert.equal(fs.readFileSync(path.join(novo, 'a'), 'utf8'), 'nosso');
  assert.throws(() => publicaSemReserva(path.join(c, 'nao-existe'), path.join(c, 'outro')), /ENOENT/);
});
