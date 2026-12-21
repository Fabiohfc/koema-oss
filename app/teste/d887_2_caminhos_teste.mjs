// D887 · fatia 2 · hub/quadro/política/índice moram em ~/.koema (com o lugar antigo só como compatibilidade) e a migração só copia.
// Dados fictícios. Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/d887_2_caminhos_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { caminhosKoema, migrarParaKoema } from '../servidor/caminhos_koema.mjs';
import { padroes } from '../servidor/onda1/rotas.mjs';
import { decidir } from '../servidor/plataforma/partida.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url)), TMP = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'd887-2-'));
const casa = () => fs.mkdtempSync(path.join(TMP, 'casa-'));
const grava = (c, ...rel) => { const a = path.join(c, ...rel.slice(0, -1)); fs.mkdirSync(a, { recursive: true }); fs.writeFileSync(path.join(c, ...rel), rel.at(-1) === 'KOEMA_INDEX.tsv' ? 'a\tb\n' : '{"x":1}'); };
const LEG = { quadro: ['.claude', 'koema-memory', '_estado', 'quadro.json'], politica: ['.claude', 'koema-memory', 'whatsapp_politica_contatos.json'], indice: ['.claude', 'koema-index', 'KOEMA_INDEX.tsv'] };

test('sem nada em lugar nenhum: o padrão é o lugar NOVO em ~/.koema', () => {
  const c = casa(), r = caminhosKoema({ casa: c, env: {} });
  assert.deepEqual([r.hub, r.quadro, r.politica, r.indice], [path.join(c, '.koema/memoria'), path.join(c, '.koema/estado/quadro.json'), path.join(c, '.koema/estado/whatsapp_politica_contatos.json'), path.join(c, '.koema/indice/KOEMA_INDEX.tsv')]);
  assert.deepEqual(Object.values(r.origem), ['novo', 'novo', 'novo', 'novo']);
});
test('só o lugar antigo existe: usa o antigo (compatibilidade, nada quebra); os dois existem: o NOVO vence', () => {
  const c = casa(); for (const rel of Object.values(LEG)) grava(c, ...rel); fs.mkdirSync(path.join(c, '.claude/koema-memory'), { recursive: true });
  const a = caminhosKoema({ casa: c, env: {} }); assert.equal(a.quadro, path.join(c, ...LEG.quadro)); assert.equal(a.hub, path.join(c, '.claude/koema-memory')); assert.equal(a.origem.indice, 'legado');
  grava(c, '.koema', 'estado', 'quadro.json'); fs.mkdirSync(path.join(c, '.koema/memoria'), { recursive: true });
  const b = caminhosKoema({ casa: c, env: {} }); assert.equal(b.quadro, path.join(c, '.koema/estado/quadro.json')); assert.equal(b.hub, path.join(c, '.koema/memoria')); assert.equal(b.origem.quadro, 'koema'); assert.equal(b.politica, path.join(c, ...LEG.politica));
});
test('variável de ambiente vence, mas só caminho ABSOLUTO (relativo e vazio são ignorados)', () => {
  const c = casa(), q = path.resolve('/tmp/q.json'); // absoluto no sistema (no Windows ganha a unidade)
  assert.equal(caminhosKoema({ casa: c, env: { KOEMA_QUADRO: q } }).quadro, q); assert.equal(caminhosKoema({ casa: c, env: { KOEMA_QUADRO: q } }).origem.quadro, 'ambiente');
  for (const ruim of ['rel/q.json', '', '../q.json']) assert.equal(caminhosKoema({ casa: c, env: { KOEMA_QUADRO: ruim } }).quadro, path.join(c, '.koema/estado/quadro.json'));
});
test('migração: COPIA o que falta (0600), não sobrescreve o que já existe no novo, não apaga o antigo, e diz o que fez', () => {
  const c = casa(); for (const rel of Object.values(LEG)) grava(c, ...rel); fs.mkdirSync(path.join(c, '.koema/estado'), { recursive: true }); fs.writeFileSync(path.join(c, '.koema/estado/quadro.json'), '{"novo":true}');
  const r = migrarParaKoema({ casa: c }); assert.deepEqual(r, { copiados: ['politica', 'indice'], ja_existia: ['quadro'], sem_origem: [] });
  assert.equal(fs.readFileSync(path.join(c, '.koema/estado/quadro.json'), 'utf8'), '{"novo":true}'); assert.equal(fs.readFileSync(path.join(c, '.koema/estado/whatsapp_politica_contatos.json'), 'utf8'), '{"x":1}'); process.platform !== 'win32' && assert.equal(fs.statSync(path.join(c, '.koema/estado/whatsapp_politica_contatos.json')).mode & 0o777, 0o600);
  for (const rel of Object.values(LEG)) assert.ok(fs.existsSync(path.join(c, ...rel)), 'o antigo foi apagado'); assert.deepEqual(migrarParaKoema({ casa: c }), { copiados: [], ja_existia: ['quadro', 'politica', 'indice'], sem_origem: [] });
  assert.deepEqual(migrarParaKoema({ casa: casa() }), { copiados: [], ja_existia: [], sem_origem: ['quadro', 'politica', 'indice'] });
});
test('migração do hub (hub:true): copia as notas SEM o .git e sem sobrescrever; padrão não mexe no hub', () => {
  const c = casa(); grava(c, '.claude', 'koema-memory', 'n1.md'); fs.mkdirSync(path.join(c, '.claude/koema-memory/.git')); fs.writeFileSync(path.join(c, '.claude/koema-memory/.git/HEAD'), 'x');
  assert.ok(!migrarParaKoema({ casa: c }).copiados.includes('hub')); assert.ok(!fs.existsSync(path.join(c, '.koema/memoria')));
  assert.ok(migrarParaKoema({ casa: c, hub: true }).copiados.includes('hub')); assert.ok(fs.existsSync(path.join(c, '.koema/memoria/n1.md'))); assert.ok(!fs.existsSync(path.join(c, '.koema/memoria/.git')), '.git copiado'); assert.ok(fs.existsSync(path.join(c, '.claude/koema-memory/.git/HEAD')));
});
test('LIGAÇÃO · padroes() (onda 1) e decidir() (partida) usam o hub e o índice resolvidos; sem nada no novo continuam apontando o antigo', () => {
  const c = casa(); for (const rel of Object.values(LEG)) grava(c, ...rel); fs.mkdirSync(path.join(c, '.claude/koema-memory'), { recursive: true });
  assert.equal(padroes(c).hub, path.join(c, '.claude/koema-memory')); assert.equal(padroes(c).indice, path.join(c, ...LEG.indice)); assert.equal(padroes(c).codep, path.join(c, '.claude/koema-memory/skills_codep.json'));
  fs.mkdirSync(path.join(c, '.koema/memoria'), { recursive: true }); grava(c, '.koema', 'indice', 'KOEMA_INDEX.tsv');
  assert.equal(padroes(c).hub, path.join(c, '.koema/memoria')); assert.equal(padroes(c).indice, path.join(c, '.koema/indice/KOEMA_INDEX.tsv')); assert.equal(padroes(c).codep, path.join(c, '.koema/memoria/skills_codep.json'));
  const d = decidir({ env: { KOEMA_UI_CASA_REAL: '1' }, casa: c, plataforma: process.platform, existe: fs.existsSync }); assert.equal(d.hub, path.join(c, '.koema/memoria'));
});
test('LIGAÇÃO · quadro, política e lerQuadroReal leem do lugar resolvido (processo com HOME fictício)', () => {
  const c = casa(); grava(c, '.koema', 'estado', 'quadro.json'); fs.writeFileSync(path.join(c, '.koema/estado/quadro.json'), '{"origem":"koema"}');
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const q = await import(${JSON.stringify(pathToFileURL(path.join(RAIZ, 'servidor/harness/ferramentas.mjs')).href)}); const i = await import(${JSON.stringify(pathToFileURL(path.join(RAIZ, 'servidor/inbox.mjs')).href)}); const o = await import(${JSON.stringify(pathToFileURL(path.join(RAIZ, 'servidor/onda2/quadro.mjs')).href)});
    console.log(JSON.stringify({ q: q.lerQuadroReal(), p: i.POLITICA_PADRAO, o: o.QUADRO_ARQ }));`], { env: { PATH: process.env.PATH, HOME: c, USERPROFILE: c }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); const j = JSON.parse(r.stdout.trim().split('\n').at(-1));
  assert.deepEqual(j.q, { origem: 'koema' }); assert.equal(j.p, path.join(c, '.koema/estado/whatsapp_politica_contatos.json')); assert.equal(j.o, path.join(c, '.koema/estado/quadro.json'));
});

// ---- R1 do Codex: 2 ALTOS (permissão do hub com ~/.koema já aberto; cópia incompleta não pode virar fonte) ----
test('R1 ALTO 1 · ~/.koema já existe 0755: o hub migrado nasce 0700 e os avulsos 0600 (nunca legíveis por outros)', () => {
  const c = casa(); grava(c, '.claude', 'koema-memory', 'n1.md'); for (const rel of Object.values(LEG)) grava(c, ...rel); fs.chmodSync(path.join(c, '.claude/koema-memory/n1.md'), 0o644); fs.mkdirSync(path.join(c, '.koema'), { mode: 0o755 }); fs.chmodSync(path.join(c, '.koema'), 0o755);
  migrarParaKoema({ casa: c, hub: true }); process.platform !== 'win32' && assert.equal(fs.statSync(path.join(c, '.koema/memoria')).mode & 0o077, 0, 'hub aberto a outros'); for (const f of ['estado/quadro.json', 'estado/whatsapp_politica_contatos.json', 'indice/KOEMA_INDEX.tsv']) process.platform !== 'win32' && assert.equal(fs.statSync(path.join(c, '.koema', f)).mode & 0o077, 0, f);
  assert.deepEqual(fs.readdirSync(path.join(c, '.koema')).filter((n) => /migrando|\.tmp/.test(n)), []);
});
test('R1 ALTO 2 · cópia do hub que FALHA no meio não deixa hub incompleto: o novo não existe, o resolvedor segue no antigo e a próxima migração recupera', { skip: !(process.getuid?.() > 0) && 'root ou Windows: chmod 0o000 não nega leitura' }, () => {
  const c = casa(); grava(c, '.claude', 'koema-memory', 'a.md'); grava(c, '.claude', 'koema-memory', 'b.md'); const ruim = path.join(c, '.claude/koema-memory/b.md'); fs.chmodSync(ruim, 0o000);
  try { assert.throws(() => migrarParaKoema({ casa: c, hub: true })); } finally { fs.chmodSync(ruim, 0o644); }
  assert.ok(!fs.existsSync(path.join(c, '.koema/memoria')), 'sobrou hub incompleto'); assert.equal(caminhosKoema({ casa: c, env: {} }).hub, path.join(c, '.claude/koema-memory')); assert.deepEqual(fs.readdirSync(path.join(c, '.koema')).filter((n) => /migrando/.test(n)), []);
  assert.ok(migrarParaKoema({ casa: c, hub: true }).copiados.includes('hub')); assert.ok(fs.existsSync(path.join(c, '.koema/memoria/b.md')));
});

// ---- R2 do Codex: ALTO (corrida: alguém cria o destino entre a checagem e a publicação — nada é substituído) + médio (temporário com nome único) ----
test('R2 ALTO · destino criado por outro processo ENTRE a checagem e a publicação nunca é substituído: relata ja_existia (hub, mesmo vazio, e avulso)', () => {
  const c = casa(); grava(c, '.claude', 'koema-memory', 'n1.md'); for (const rel of Object.values(LEG)) grava(c, ...rel);
  const r = migrarParaKoema({ casa: c, hub: true, _antesDePublicar: (k, novo) => { if (k === 'hub') fs.mkdirSync(novo, { recursive: true }); else { fs.mkdirSync(path.dirname(novo), { recursive: true }); fs.writeFileSync(novo, '{"outro":1}'); } } });
  assert.ok(r.ja_existia.includes('hub'), JSON.stringify(r)); assert.deepEqual(fs.readdirSync(path.join(c, '.koema/memoria')), [], 'o hub criado por outro foi substituído'); for (const f of ['estado/quadro.json', 'estado/whatsapp_politica_contatos.json', 'indice/KOEMA_INDEX.tsv']) assert.equal(fs.readFileSync(path.join(c, '.koema', f), 'utf8'), '{"outro":1}', f);
  assert.deepEqual(r.copiados, []); assert.deepEqual(fs.readdirSync(path.join(c, '.koema')).filter((n) => /migrando/.test(n)), []);
});
test('R2 MÉDIO · temporário com nome ÚNICO: um órfão de processo morto (mesmo PID) não derruba a recuperação nem é apagado por ela', () => {
  const c = casa(); grava(c, '.claude', 'koema-memory', 'n1.md'); fs.mkdirSync(path.join(c, '.koema'), { recursive: true }); const orfao = path.join(c, `.koema/memoria.migrando-${process.pid}`); fs.mkdirSync(orfao); fs.writeFileSync(path.join(orfao, 'lixo'), 'x');
  assert.ok(migrarParaKoema({ casa: c, hub: true }).copiados.includes('hub')); assert.ok(fs.existsSync(path.join(orfao, 'lixo')), 'apagou temporário de outro'); assert.ok(fs.existsSync(path.join(c, '.koema/memoria/n1.md')));
});
