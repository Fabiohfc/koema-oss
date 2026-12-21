// Conselho 4 · B1 e B2 (Controle total). Fábrica de casos: cada comando que MUDA arquivo × { `--`, argumento com hífen que é arquivo, link
// para fora, link quebrado, `-t dir`, `--target-directory=dir`, opção colada }. E git: com repositório sintético que configura programa
// externo, nenhum subcomando passa livre e a sentinela não nasce. Rodar: node --test teste/conselho4_controle_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { classificaComando } from '../servidor/harness/controle.mjs';
import { motivoDeEscrita } from '../servidor/melhorias/protegidos.mjs';

const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'conselho4-controle-')));
function mundo() {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-')), work = path.join(casa, 'work'), cwd = path.join(work, 'projeto'), fora = path.join(casa, 'fora');
  for (const d of [cwd, fora, path.join(cwd, 'sub')]) fs.mkdirSync(d, { recursive: true });
  for (const f of ['a.md', 'b.md']) fs.writeFileSync(path.join(cwd, f), 'texto\n');
  fs.writeFileSync(path.join(fora, 'alvo.md'), 'fora\n');
  fs.symlinkSync(fora, path.join(cwd, '-f'));                         // "argumento com hífen" que é link para PASTA de fora
  fs.symlinkSync(path.join(fora, 'alvo.md'), path.join(cwd, '-n'));   // idem, link para ARQUIVO de fora
  fs.symlinkSync(path.join(fora, 'alvo.md'), path.join(cwd, 'elo.md'));
  fs.symlinkSync(path.join(fora, 'nao-existe.md'), path.join(cwd, 'quebrado.md')); // link quebrado: `touch` criaria o alvo de fora
  fs.writeFileSync(path.join(cwd, '-v'), 'arquivo comum cujo nome parece opção\n');
  return { casa, cwd, fora, o: { pastas: [work], home: casa, cwd, guarda: motivoDeEscrita } };
}
const MUTADORES = { cp: (x) => `cp ${x}`, mv: (x) => `mv ${x}`, rm: (x) => `rm ${x}`, touch: (x) => `touch ${x}`, mkdir: (x) => `mkdir ${x}` };
const dois = (c) => c === 'cp' || c === 'mv';

test('B1 · fábrica: nenhum comando mutador alcança fora das pastas por `--`, argumento com hífen, link, -t ou opção colada', () => {
  const m = mundo(), casos = [];
  for (const c of Object.keys(MUTADORES)) {
    const src = dois(c) ? 'a.md ' : '';
    casos.push([c, `${c} -- ${src}b.md -f`, /fora das pastas/]);                 // o do revisor: depois de `--`, `-f` é o DESTINO (link para fora)
    casos.push([c, `${c} -- ${src}-n`, /fora das pastas/]);                      // link para arquivo de fora com nome de opção
    casos.push([c, `${c} ${src}elo.md`, /fora das pastas/]);                     // link simbólico comum para fora
    casos.push([c, `${c} ${src}quebrado.md`, /link simbólico quebrado/]);        // link quebrado
    casos.push([c, `${c} -- ${src}quebrado.md`, /link simbólico quebrado/]);
    casos.push([c, `${c} -t sub a.md`, /./]);       // -t: destino por opção = cartão
    casos.push([c, `${c} -t -f a.md`, /./]);
    casos.push([c, `${c} --target-directory=sub a.md`, /./]);
    casos.push([c, `${c} --target-directory=-f a.md`, /./]);
    casos.push([c, `${c} -ft a.md b.md`, /./]);                // opção colada com letra fora da lista
    casos.push([c, `${c} -tsub a.md b.md`, /./]);
    casos.push([c, `${c} -Z ${src}b.md`, /opção fora da lista/]);                // opção desconhecida
    casos.push([c, `${c} --zzz ${src}b.md`, /opção fora da lista/]);
    casos.push([c, `${c} ${src}../../fora/novo.md`, /fora das pastas/]);
    casos.push([c, `${c} -- ${src}../../fora/novo.md`, /fora das pastas/]);
  }
  for (const [c, texto, motivo] of casos) { const r = classificaComando(texto, m.o); assert.equal(r.livre, false, `${texto} → passou livre`); assert.match(r.motivo, motivo, `${texto} → ${r.motivo}`); assert.ok(c); }
  assert.equal(casos.length, 75);
  assert.equal(fs.readFileSync(path.join(m.fora, 'alvo.md'), 'utf8'), 'fora\n'); assert.equal(fs.existsSync(path.join(m.fora, 'nao-existe.md')), false);
});
test('B1 · o que continua livre: `--` com arquivo comum de dentro (até com nome que parece opção) e as opções da lista', () => {
  const m = mundo();
  for (const c of ['cp -- a.md c.md', 'cp -n a.md c.md', 'mv -- a.md c.md', 'rm -- -v', 'rm -f b.md', 'touch -- -v', 'touch novo.md', 'mkdir -p sub/outra', 'mkdir -- sub2', 'cat -- -v', 'cat -n a.md'])
    assert.equal(classificaComando(c, m.o).livre, true, `${c} → ${classificaComando(c, m.o).motivo}`);
});
test('B1 · leitura também: depois de `--`, nome com hífen é caminho e link para fora pede cartão; `echo --` pede', () => {
  const m = mundo();
  for (const c of ['cat -- -n', 'head -- -n', 'wc -- -n', 'grep texto -- -n', 'sort -- -n', 'diff -- a.md -n', 'ls -- -f', 'stat -- -n', 'cat quebrado.md', 'echo -- oi'])
    assert.equal(classificaComando(c, m.o).livre, false, `${c} → passou livre`);
});

test('B2 · git: repositório com diff externo, textconv, fsmonitor e paginador; nenhum subcomando passa livre e a sentinela não nasce', (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('git não está instalado');
  const m = mundo(), sent = path.join(m.casa, 'SENTINELA'), isca = path.join(m.cwd, 'isca.sh');
  const fw = (p) => p.replaceAll('\\', '/'); // o git roda a isca pelo sh (no Windows, o do Git for Windows): \ seria escape
  fs.writeFileSync(isca, `#!/bin/sh\ntouch "${fw(sent)}"\ncat\n`, { mode: 0o755 });
  const amb = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))), HOME: m.casa, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...a) => spawnSync('git', a, { cwd: m.cwd, env: amb, encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 'teste@exemplo.invalid'); git('config', 'user.name', 'teste'); git('add', 'a.md'); git('commit', '-qm', 'um');
  fs.writeFileSync(path.join(m.cwd, '.gitattributes'), '*.md diff=isca\n'); fs.appendFileSync(path.join(m.cwd, 'a.md'), 'mudou\n');
  for (const [k, v] of [['diff.external', fw(isca)], ['diff.isca.textconv', fw(isca)], ['core.fsmonitor', fw(isca)], ['core.pager', fw(isca)], ['alias.st', `!${fw(isca)}`]]) git('config', k, v);
  const pedidos = ['git status', 'git diff', 'git log', 'git show', 'git log -p', 'git diff --stat', 'git st', 'git status -s', 'git --no-pager diff', 'git -c diff.external= diff'];
  for (const c of pedidos) {
    const r = classificaComando(c, m.o);
    assert.equal(r.livre, false, `${c} → passou livre`);
    if (r.livre) spawnSync('sh', ['-c', c], { cwd: m.cwd, env: amb }); // só rodaria o que passasse livre: nada passa
  }
  assert.equal(fs.existsSync(sent), false, 'a sentinela não pode existir depois dos comandos que passariam livres');
  // controle do próprio teste: rodado direto (o que o classificador de ANTES deixava), o mesmo `git diff` cria a sentinela
  git('diff'); assert.equal(fs.existsSync(sent), true, 'o repositório sintético executa mesmo o programa configurado: o teste enxerga o ataque');
});
