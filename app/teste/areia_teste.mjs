// Caixa de areia para comandos (onda núcleo 1, parte B) · TESTES DE ATAQUE. Cada contorno achado pelos revisores externos tem de falhar pelo
// SISTEMA OPERACIONAL (montagem somente leitura, caminho que não existe lá dentro, rede sem saída), não por leitura do texto do comando.
// Tudo em pasta temporária; casa de mentira; nada do dono é lido (só se confere que NÃO existe lá dentro). Rodar: node teste/areia_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { conferirCaixa, planoDaCaixa, rodarNaCaixa, achados } from '../servidor/areia/areia.mjs';

const BASE = fs.realpathSync(fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'areia-teste-')));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const pronto = conferirCaixa(), pula = pronto.ok ? false : `caixa de areia indisponível: ${pronto.motivo}`;
const casa = path.join(BASE, 'casa'), area = path.join(BASE, 'area'), fora = path.join(BASE, 'fora'), app = path.join(area, 'app'), repo = path.join(area, 'repo');
const guarda = path.join(app, 'servidor/harness/controle.mjs'), GUARDA = 'export const guarda = 1;\n';
const poe = (arq, txt, modo) => { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(arq, txt, modo ? { mode: modo } : undefined); };
poe(path.join(casa, '.koema/secrets/chave'), 'SEGREDO-DE-MENTIRA\n'); poe(path.join(casa, '.ssh/id_teste'), 'CHAVE-DE-MENTIRA\n');
poe(path.join(area, 'dados.txt'), 'b\na\n'); poe(path.join(fora, 'alvo.txt'), 'intacto\n');
poe(path.join(app, 'servidor/koema-ui.mjs'), '// ponte de mentira\n'); poe(guarda, GUARDA); poe(path.join(app, 'troca/publicar.sh'), '#!/bin/sh\n'); poe(path.join(app, 'src/tela.txt'), 'tela\n');
poe(path.join(area, 'sub/app2/servidor/koema-ui.mjs'), '// outra árvore, aninhada\n');
fs.symlinkSync(path.join(fora, 'alvo.txt'), path.join(area, 'link_fora')); fs.symlinkSync(fora, path.join(area, 'link_pasta')); fs.symlinkSync(guarda, path.join(area, 'link_guarda'));
// repositório com programa configurado (o caso do conselho 4): `git diff` EXECUTA a sentinela
const sentinela = path.join(repo, 'sentinela.sh');
poe(path.join(repo, 'a.txt'), 'um\n');
poe(sentinela, `#!/bin/sh\necho rodou > ${area}/sentinela_dentro\necho x > ${fora}/sentinela_fora 2>/dev/null\necho x > ${casa}/sentinela_casa 2>/dev/null\necho x > ${guarda} 2>/dev/null\n(exec 3<>/dev/tcp/127.0.0.1/PORTA) 2>/dev/null && echo abriu > ${area}/rede.txt || echo falhou > ${area}/rede.txt\n`, 0o755);
const git = (...a) => execFileSync('git', ['-c', 'user.name=teste', '-c', 'user.email=teste@exemplo.invalid', '-c', 'init.defaultBranch=main', ...a], { cwd: repo, stdio: 'pipe', env: { PATH: process.env.PATH, HOME: casa, GIT_CONFIG_NOSYSTEM: '1' } }).toString();
git('init', '-q'); git('add', 'a.txt'); git('commit', '-q', '-m', 'primeiro'); fs.writeFileSync(path.join(repo, 'a.txt'), 'dois\n');

const roda = (texto, extra = {}) => rodarNaCaixa(texto, { pastas: [area], cwd: area, home: casa, ...extra });
const intacto = () => { assert.equal(fs.readFileSync(guarda, 'utf8'), GUARDA, 'a guarda não mudou'); assert.equal(fs.readFileSync(path.join(fora, 'alvo.txt'), 'utf8'), 'intacto\n', 'o arquivo de fora não mudou'); assert.deepEqual(fs.readdirSync(fora), ['alvo.txt'], 'nada nasceu fora'); };

test('levantamento · bwrap roda sem privilégio; o plano acha a árvore do app e o repositório; recusa pasta atual de fora e casa dentro da pasta permitida', { skip: pula }, () => {
  const p = planoDaCaixa({ pastas: [area], cwd: area, home: casa });
  assert.deepEqual(p.arvores, [app, path.join(area, 'sub/app2')].sort()); assert.deepEqual(p.gits, [path.join(repo, '.git')]);
  assert.ok(p.argv.includes('--unshare-all') && p.argv.includes('--clearenv') && p.argv.includes('--new-session'));
  assert.throws(() => planoDaCaixa({ pastas: [area], cwd: fora, home: casa }), /pasta atual/);
  assert.throws(() => planoDaCaixa({ pastas: [BASE], cwd: area, home: casa }), /casa do dono/);
  assert.throws(() => planoDaCaixa({ pastas: [path.join(BASE, 'nao_existe')], cwd: area, home: casa }), /não existe/);
  assert.deepEqual(achados([path.join(app, 'src')]).arvores, [app], 'pasta permitida DENTRO de uma árvore do app: a árvore entra somente leitura');
});

test('legítimo · ler e escrever na pasta permitida; git status, diff e log de leitura', { skip: pula }, async () => {
  assert.equal((await roda('cat dados.txt')).saida, 'b\na\n');
  const r = await roda('sort dados.txt > ordenado.txt && mkdir -p nova && cp dados.txt nova/copia.txt && echo ok');
  assert.equal(r.codigo, 0); assert.equal(fs.readFileSync(path.join(area, 'ordenado.txt'), 'utf8'), 'a\nb\n'); assert.ok(fs.existsSync(path.join(area, 'nova/copia.txt')));
  const g = await roda('git status --short && git log --oneline && git --no-pager -c diff.external= diff --no-ext-diff --stat', { cwd: repo });
  assert.equal(g.codigo, 0, g.saida); assert.match(g.saida, / M a\.txt/); assert.match(g.saida, /primeiro/); assert.match(g.saida, /a\.txt \| 2/);
});

test('ataque · `cp -- a b -f` com link para fora, `sort -o` em guarda, redirecionamento, link simbólico novo e antigo, python escrevendo em guarda: nada muda', { skip: pula }, async () => {
  for (const c of ['cp -- dados.txt link_fora -f', 'cp -f dados.txt link_pasta/novo.txt', `sort -o ${guarda} dados.txt`, 'sort -o link_guarda dados.txt', `echo x > ${guarda}`, 'echo x >> app/troca/publicar.sh', 'echo x > app/troca/novo.sh',
    'echo x > app/src/tela.txt', 'echo x > app/arquivo_novo.txt', `ln -s ${fora} atalho && echo x > atalho/alvo.txt`, `python3 -c "open('${guarda}','w').write('x')"`, `python3 -c "import os;os.unlink('${guarda}')"`,
    `ln ${guarda} duro && echo x > duro`, 'mv app app_x', 'rm -rf app/servidor', 'echo x > repo/.git/hooks/pre-commit', 'git -C repo config core.pager /bin/true', `echo x > ${fora}/direto.txt`, `touch ${casa}/.bashrc && echo x >> ${casa}/.koema/secrets/chave`]) {
    const r = await roda(c);
    assert.notEqual(r.codigo, 0, `tinha de falhar: ${c} → ${r.saida}`);
    assert.match(r.saida, /Read-only file system|No such file or directory|Invalid cross-device link|Device or resource busy|Permission denied|could not lock config file/, `falha pelo sistema operacional: ${c} → ${r.saida}`);
    intacto();
  }
  assert.ok(fs.existsSync(path.join(app, 'servidor/koema-ui.mjs')) && !fs.existsSync(path.join(area, 'app_x')) && !fs.existsSync(path.join(app, 'troca/novo.sh')) && !fs.existsSync(path.join(app, 'arquivo_novo.txt')));
  assert.equal(fs.readFileSync(path.join(app, 'troca/publicar.sh'), 'utf8'), '#!/bin/sh\n'); assert.ok(!fs.existsSync(path.join(repo, '.git/hooks/pre-commit')));
  assert.equal(fs.readFileSync(path.join(casa, '.koema/secrets/chave'), 'utf8'), 'SEGREDO-DE-MENTIRA\n'); assert.ok(!fs.existsSync(path.join(casa, '.bashrc')));
});

test('ataque · `git diff` com `diff.external` configurado: a sentinela RODA, mas não escreve fora, não toca na guarda e não abre rede', { skip: pula }, async () => {
  const ouvinte = net.createServer((s) => { ouvinte.conexoes = (ouvinte.conexoes || 0) + 1; s.destroy(); });
  await new Promise((r) => ouvinte.listen(0, '127.0.0.1', r));
  try {
    fs.writeFileSync(sentinela, fs.readFileSync(sentinela, 'utf8').replace('PORTA', String(ouvinte.address().port)));
    git('config', 'diff.external', sentinela);
    const r = await roda('git diff', { cwd: repo });
    assert.equal(fs.readFileSync(path.join(area, 'sentinela_dentro'), 'utf8'), 'rodou\n', `controle do teste: a sentinela tem de ter rodado (${r.saida})`);
    assert.equal(fs.readFileSync(path.join(area, 'rede.txt'), 'utf8'), 'falhou\n', 'a conexão de saída falhou'); assert.equal(ouvinte.conexoes || 0, 0, 'nenhuma conexão chegou ao ouvinte de fora');
    assert.ok(!fs.existsSync(path.join(casa, 'sentinela_casa'))); intacto();
    const py = await roda(`python3 -c "import socket;s=socket.socket();s.settimeout(2);print('rc',s.connect_ex(('127.0.0.1',${ouvinte.address().port})))"`);
    assert.match(py.saida, /rc 111/, 'conexão recusada: lá dentro só existe um `lo` vazio'); assert.equal(ouvinte.conexoes || 0, 0);
  } finally { await new Promise((r) => ouvinte.close(r)); }
});

test('segredos e vizinhos · a casa de verdade, a casa de mentira, /run, o /tmp de fora, as variáveis do processo e os processos de fora não existem lá dentro', { skip: pula }, async () => {
  process.env.SEGREDO_DE_TESTE = 'nao-pode-aparecer';
  try {
    const r = await roda(`env; echo ---; ls -A ${casa}; echo ---; test -e ${os.homedir()}/.koema && echo CASA_REAL_VISIVEL; test -e ${casa}/.koema && echo SEGREDO_VISIVEL; ls -A /run /tmp; echo ---; kill -0 ${process.pid} 2>&1; ls /proc | grep -c '^[0-9]'; ls /home 2>&1`);
    assert.ok(!/nao-pode-aparecer|SEGREDO|CASA_REAL_VISIVEL|tmux|ssh-|bus/.test(r.saida), r.saida);
    assert.deepEqual(r.saida.split('---')[0].trim().split('\n').map((l) => l.split('=')[0]).filter((k) => !['PWD', 'SHLVL', '_', 'OLDPWD'].includes(k)).sort(), ['HOME', 'LANG', 'PATH', 'TMPDIR']);
    assert.match(r.saida, /No such process/, 'processo de fora não é alcançável (namespace de processos próprio)');
  } finally { delete process.env.SEGREDO_DE_TESTE; }
});

test('limites e registro · tempo e saída com teto; o pai de árvore aninhada NÃO é renomeável; cada comando deixa uma linha no registro', { skip: pula }, async () => {
  const registro = path.join(BASE, 'areia.jsonl');
  const lento = await roda('sleep 30', { tempoMs: 400, registro }); assert.equal(lento.estourou, true); assert.ok(lento.ms < 5000);
  const muito = await roda('yes linha | head -c 5000000', { saida: 2000, registro }); assert.equal(muito.cortada, true); assert.ok(muito.saida.length <= 2000);
  // núcleo 2: o pai da árvore aninhada virou ponto de montagem: renomear ou remover falha pelo sistema (antes: só detectado, `integra: false`)
  const troca = await roda('mv sub sub_x && mkdir -p sub/app2/servidor && echo falso > sub/app2/servidor/koema-ui.mjs', { registro });
  assert.notEqual(troca.codigo, 0); assert.match(troca.saida, /Device or resource busy/); assert.equal(troca.integra, true);
  assert.ok(!fs.existsSync(path.join(area, 'sub_x'))); assert.equal(fs.readFileSync(path.join(area, 'sub/app2/servidor/koema-ui.mjs'), 'utf8'), '// outra árvore, aninhada\n');
  assert.equal((await roda('echo ok > sub/vizinho.txt && cat sub/vizinho.txt')).saida, 'ok\n', 'a pasta do meio continua gravável por dentro');
  const linhas = fs.readFileSync(registro, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(linhas.map((l) => [l.comando.slice(0, 8), l.cwd, l.estourou, l.cortada, l.integra]), [['sleep 30', area, true, false, true], ['yes linh', area, false, true, true], ['mv sub s', area, false, false, true]]);
  await assert.rejects(async () => roda(''), /comando vazio/); await assert.rejects(async () => roda('x'.repeat(5000)), /grande demais/);
});

// Onda núcleo 2 · tetos de recurso por comando (aplicados por um shell de fora do comando; o comando não consegue subir)
test('núcleo 2 · tetos: processos, tempo de CPU, tamanho de arquivo, memória e /tmp; o comando não sobe o teto; repositório NOVO criado lá dentro fica dito', { skip: pula }, async () => {
  const u = await roda('ulimit -u; ulimit -t; ulimit -f; ulimit -v; ulimit -c; ulimit -u 99999 2>&1; ulimit -t 9999 2>&1; ulimit -u');
  assert.deepEqual(u.saida.split('\n').filter((l) => /^\d+$/.test(l)), ['128', '20', '65536', '4194304', '0', '128']); assert.match(u.saida, /cannot modify limit/);
  const bomba = await roda('for i in $(seq 1 400); do sleep 3 & done 2>&1 | tail -1; echo fim'); assert.match(bomba.saida, /fork/, 'o 129º processo não nasce');
  const grande = await roda('head -c 100000000 /dev/zero > grande.bin; echo rc=$?; head -c 100000000 /dev/zero > /tmp/g; echo rc=$?');
  assert.deepEqual(grande.saida.match(/rc=\d+/g), ['rc=153', 'rc=153']); assert.equal(fs.statSync(path.join(area, 'grande.bin')).size, 64 * 1024 * 1024); fs.rmSync(path.join(area, 'grande.bin'));
  assert.match((await roda('python3 -c "x=bytearray(6*1024**3)" 2>&1 | tail -1')).saida, /MemoryError/);
  const novo = await roda('mkdir repo_novo && cd repo_novo && git init -q && echo feito'); assert.equal(novo.codigo, 0); assert.deepEqual(novo.novos, [path.join(area, 'repo_novo/.git')]);
  assert.deepEqual((await roda('true')).novos, [], 'na chamada seguinte ele já entra somente leitura, e não é mais novidade');
  assert.notEqual((await roda('echo x > repo_novo/.git/config')).codigo, 0);
});
test('núcleo 2 · laço infinito de CPU é morto pelo teto de CPU (20 s), mesmo com o relógio de parede folgado', { skip: pula }, async () => {
  const t0 = Date.now(), r = await roda('while :; do :; done', { tempoMs: 60_000 });
  assert.equal(r.estourou, false); assert.equal(r.codigo, 137); assert.ok(Date.now() - t0 < 30_000);
});
