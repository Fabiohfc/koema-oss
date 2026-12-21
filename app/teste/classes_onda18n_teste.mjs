// Onda 18n · testes por CLASSE das cinco correções da 12ª auditoria (variações geradas, não só a instância do auditor). Sem rede.
// (1) contenção por estrutura: qualquer entrada estrutural de .git que seja link (ou alternates) recusa o repositório ANTES de qualquer git;
// (2) ambiente por lista do que passa: nenhuma GIT_* herdada chega ao git;
// (3) host canônico: IPv4 octal/hex/curto e IPv6 não comprimido recusados; a tela mostra o host canônico;
// (4) intenção: corte largo, 1º pedaço = alvo proposto, o resto em "pedidos a mais"; o servidor só abre com a marca do texto exato;
// (5) nuvem: caso aberto de arquivo de dentro da pasta de outro caso (pelo caminho real), ou do mesmo arquivo de origem editado, herda.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import ts from 'typescript'; // mesma dependência do build; funciona também no Node sem stripTypeScriptTypes
import { git, gitConsultar, gitAcao, enderecoRemoto, hostCanonico, ambienteTravado, exigeEstruturaDentro } from '../servidor/git/git.mjs';
import { criarPredador, confirmacaoDoTexto, textoDoCaso } from '../servidor/predador/predador.mjs';
import { criarIntencaoModelo } from '../servidor/predador/intencao_modelo.mjs';
import { confirmaPelaTela, clica } from './_confirmacao.mjs';

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'classes18n-')));
const soLocal = { env: { PATH: process.env.PATH, HOME: TMP, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }, stdio: ['ignore', 'pipe', 'ignore'] };
let n = 0;
function repo(dentro = TMP) {
  const r = path.join(dentro, `r${++n}`); fs.mkdirSync(r, { recursive: true });
  const g = (...a) => execFileSync('git', ['-C', r, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=/dev/null', ...a], soLocal).toString();
  g('init', '-q', '-b', 'main'); g('config', 'user.name', 't'); g('config', 'user.email', 't@t');
  fs.writeFileSync(path.join(r, 'a'), 'a\n'); g('add', 'a'); g('commit', '-qm', 'a'); g('tag', 'v1');
  fs.appendFileSync(path.join(r, 'a'), 'b\n'); return { r, g };
}
const conta = (d) => { let k = 0; const anda = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) e.isDirectory() ? anda(path.join(p, e.name)) : k++; }; anda(d); return k; };
const fonte = fs.readFileSync(new URL('../src/v2/PredadorIntencao.ts', import.meta.url), 'utf8');
const I = await import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(fonte, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText).toString('base64'));

// ── (1) contenção por estrutura ──────────────────────────────────────────────────────────────────────────────────────────
test('classe contenção: links em .git recusam status, commit, push, pull, preparar, stash e a porta única; nada muda fora', async () => {
  const { r: fora, g: gf } = repo(path.join(TMP, 'fora')); gf('commit', '-qam', 'privado'); gf('pack-refs', '--all'); gf('gc', '-q');
  fs.writeFileSync(path.join(fora, '.git', 'shallow'), ''); fs.mkdirSync(path.join(fora, '.git', 'modules'), { recursive: true }); fs.mkdirSync(path.join(fora, '.git', 'worktrees'), { recursive: true });
  fs.mkdirSync(path.join(fora, '.git', 'refs', 'heads', 'pasta'), { recursive: true }); fs.mkdirSync(path.join(fora, '.git', 'objects', 'ab'), { recursive: true });
  const cabeca = gf('rev-parse', 'HEAD'), objetos = conta(path.join(fora, '.git'));
  // entrada → é trocada (ou criada) como link para a mesma entrada do repositório de fora
  const ENTRADAS = ['HEAD', 'config', 'index', 'objects', 'objects/info', 'objects/pack', 'objects/ab', 'refs', 'refs/heads', 'refs/heads/pasta', 'refs/tags', 'refs/tags/v2', 'refs/heads/pasta/x/y/z',
    'packed-refs', 'info', 'info/exclude', 'hooks', 'hooks/sub/a', 'modules', 'modules/a/objects/aa/x', 'logs', 'logs/HEAD', 'logs/refs', 'shallow', 'worktrees', 'worktrees/a/config', 'objects/ab/objeto', 'objects/pack/sub/x', 'ORIG_HEAD', 'qualquer_outra'];
  for (const ent of ENTRADAS) {
    const { r } = repo(path.join(TMP, 'dentro')), alvo = path.join(r, '.git', ent), deFora = path.join(fora, '.git', ent);
    fs.rmSync(alvo, { recursive: true, force: true }); fs.mkdirSync(path.dirname(alvo), { recursive: true }); fs.symlinkSync(fs.existsSync(deFora) ? deFora : path.join(fora, '.git', 'HEAD'), alvo);
    const recusa = (oQue) => (e) => { assert.equal(e.status, 409, `${oQue} ${ent}: ${e.message}`); assert.equal(e.extra?.repo_fora, true); assert.ok(e.message.includes(`.git/${ent} é um link simbólico`), `a mensagem diz a entrada: ${e.message}`); return true; };
    await assert.rejects(gitConsultar(r, 'status'), recusa('status'));
    for (const acao of ['commit', 'push', 'pull', 'preparar', 'stash_guardar', 'stash_aplicar']) await assert.rejects(gitAcao(r, acao, { mensagem: 'm', ramo: 'main', arquivo: 'a', n: 0 }), recusa(acao));
    await assert.rejects(git(r, ['log', '-1']), recusa('porta única')); // quem chama git() direto (lista de repositórios, memória) também para aqui
  }
  // alternates e http-alternates: arquivo de verdade, dentro da pasta, e mesmo assim recusa (empresta objetos de fora)
  for (const nome of ['alternates', 'http-alternates']) {
    const { r } = repo(path.join(TMP, 'dentro')); fs.writeFileSync(path.join(r, '.git', 'objects', 'info', nome), `${fora}/.git/objects\n`);
    await assert.rejects(gitConsultar(r, 'status'), (e) => e.status === 409 && e.message.includes(`.git/objects/info/${nome} empresta objetos`));
    await assert.rejects(gitAcao(r, 'push', { ramo: 'main' }), (e) => e.status === 409 && e.extra?.repo_fora === true);
  }
  assert.equal(gf('rev-parse', 'HEAD'), cabeca, 'o repositório de fora não ganhou commit'); assert.equal(conta(path.join(fora, '.git')), objetos, 'nenhum arquivo novo no repositório de fora');
  // controle: repositório normal (com tag, reflog e refs empacotadas) passa, e o commit confirmado grava DENTRO
  const { r: ok, g } = repo(path.join(TMP, 'dentro')); g('pack-refs', '--all'); assert.equal((await gitConsultar(ok, 'status')).ok, true);
  const p = await gitAcao(ok, 'commit', { mensagem: 'ok' }); assert.equal((await gitAcao(ok, 'commit', { mensagem: 'ok' }, { confirmacao: clica(p) })).ok, true);
  assert.match(g('log', '-1', '--format=%s'), /^ok/);
});

test('classe contenção: a conferência tem teto de profundidade e de entradas; bateu no teto, recusa (fecha negado)', () => {
  const { r } = repo(path.join(TMP, 'teto'));
  assert.equal(exigeEstruturaDentro(r), undefined, 'repositório normal cabe no teto');
  assert.throws(() => exigeEstruturaDentro(r, { fundo: 8, entradas: 3 }), (e) => e.status === 409 && /teto de 3 entradas/.test(e.message));
  fs.mkdirSync(path.join(r, '.git', 'refs', 'heads', ...'abcdefghij'.split('')), { recursive: true });
  assert.throws(() => exigeEstruturaDentro(r), (e) => e.status === 409 && /profundidade 8/.test(e.message) && e.extra.repo_fora === true);
  const semGit = path.join(TMP, 'teto', 'sem-git'); fs.mkdirSync(semGit); assert.equal(exigeEstruturaDentro(semGit), undefined, 'pasta sem .git: quem recusa é quem chamou');
});

// ── (2) ambiente por lista do que passa ──────────────────────────────────────────────────────────────────────────────────
test('classe ambiente: nenhuma GIT_* herdada chega ao git (nem SSH_ASKPASS/DISPLAY); passam PATH, HOME, LANG/LC_* e o agente ssh; commit ignora GIT_INDEX_FILE herdado', async () => {
  const HOSTIS = ['GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE', 'GIT_CEILING_DIRECTORIES', 'GIT_SSH', 'GIT_SSH_COMMAND', 'GIT_SSH_VARIANT', 'GIT_ASKPASS',
    'GIT_EXEC_PATH', 'GIT_TEMPLATE_DIR', 'GIT_CONFIG', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0', 'GIT_CONFIG_KEY_99', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM',
    'GIT_PROXY_COMMAND', 'GIT_TRACE', 'GIT_TRACE_CURL', 'GIT_TRACE_SETUP', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_EXTERNAL_DIFF', 'GIT_PAGER', 'GIT_EDITOR', 'GIT_SEQUENCE_EDITOR', 'GIT_SSL_NO_VERIFY',
    'GIT_SSL_CAINFO', 'GIT_CURL_VERBOSE', 'GIT_ALLOW_PROTOCOL', 'GIT_QUALQUER_NOVA_' + crypto.randomBytes(3).toString('hex'), 'git_index_file', 'SSH_ASKPASS', 'SSH_ASKPASS_REQUIRE', 'DISPLAY', 'WAYLAND_DISPLAY',
    'LD_PRELOAD', 'EDITOR', 'PAGER', 'GH_TOKEN'];
  const base = { PATH: '/usr/bin', HOME: '/casa', LANG: 'pt_BR.UTF-8', LC_ALL: 'C', LC_MESSAGES: 'C', SSH_AUTH_SOCK: '/run/agente', ...Object.fromEntries(HOSTIS.map((k) => [k, '/hostil'])) };
  const PROPRIAS = /^GIT_(?:TERMINAL_PROMPT|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+|CONFIG_NOSYSTEM|CONFIG_SYSTEM|CONFIG_GLOBAL|ATTR_NOSYSTEM|LITERAL_PATHSPECS|ATTR_SOURCE)$/;
  for (const op of [{}, { cru: true }, { arvore: 'abc' }, { gh: true }]) {
    const env = ambienteTravado([['core.pager', 'cat']], base, op);
    for (const [k, v] of Object.entries(env)) { if (/^git_/i.test(k)) assert.match(k, PROPRIAS, `GIT_* que o código não escreve: ${k}`); if (!(op.gh && k === 'GH_TOKEN')) assert.notEqual(v, '/hostil', `${k} veio do pai`); }
    for (const k of ['PATH', 'HOME', 'LANG', 'LC_ALL', 'LC_MESSAGES', 'SSH_AUTH_SOCK']) assert.equal(env[k], base[k], `${k} passa`);
    assert.equal(env.GIT_CONFIG_COUNT, '1'); assert.equal(env.GIT_CONFIG_KEY_0, 'core.pager'); assert.equal('GIT_CONFIG_KEY_99' in env, false);
  }
  assert.equal(ambienteTravado([], { ...base, GH_TOKEN: 'do-usuario' }, { gh: true }).GH_TOKEN, 'do-usuario', 'o login do gh só vai para o gh');
  // ao vivo: a ponte herdou GIT_INDEX_FILE, GIT_OBJECT_DIRECTORY e GIT_DIR de fora; o commit confirmado grava no repositório certo
  const { r, g } = repo(path.join(TMP, 'env')), { r: fora, g: gf } = repo(path.join(TMP, 'env-fora')), cabeca = gf('rev-parse', 'HEAD'), indice = path.join(fora, 'indice_herdado');
  const herdado = { GIT_INDEX_FILE: indice, GIT_OBJECT_DIRECTORY: path.join(fora, '.git', 'objects'), GIT_DIR: path.join(fora, '.git'), GIT_WORK_TREE: fora };
  const antes = Object.fromEntries(Object.keys(herdado).map((k) => [k, process.env[k]])); Object.assign(process.env, herdado);
  try {
    const p = await gitAcao(r, 'commit', { mensagem: 'com ambiente hostil' }); assert.match(p.resumo, new RegExp(`repositório ${path.basename(r)}`));
    assert.equal((await gitAcao(r, 'commit', { mensagem: 'com ambiente hostil' }, { confirmacao: clica(p) })).ok, true);
  } finally { for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  assert.match(g('log', '-1', '--format=%s'), /com ambiente hostil/); assert.equal(g('status', '--porcelain'), '', 'o índice do próprio repositório foi o usado');
  assert.equal(fs.existsSync(indice), false, 'o índice herdado não foi criado'); assert.equal(gf('rev-parse', 'HEAD'), cabeca, 'o repositório de fora não mudou');
});

// ── (3) host canônico ────────────────────────────────────────────────────────────────────────────────────────────────────
test('classe host: IPv4 octal, hexadecimal, curto, inteiro ou com zero à esquerda e IPv6 não comprimido são recusados nas 4 formas; o aceito é o canônico', async () => {
  const FORMAS = [(h) => `https://${h}/dono/repo.git`, (h) => `ssh://git@${h}/dono/repo.git`, (h) => `ssh://${h}:2222/dono/repo.git`, (h) => `git@${h}:dono/repo.git`];
  const naoCanonicos = ['010.0.0.1', '10.1', '127.1', '0300.0250.0.1', '0x0a.0x00.0x00.0x01', '0x7f.1', '0x7f000001', '017700000001', '2130706433', '127.000.000.001', '1.2.3', '1.2.3.4.5', '256.1.1.1', '1.2.3.04', '0',
    '[0:0:0:0:0:0:0:1]', '[::ffff:127.0.0.1]', '[::127.0.0.1]', '[0::1]', '[::0001]', 'exemplo.123'];
  // gerados: cada parte de um IPv4 escrita em octal ou em hexadecimal
  for (let i = 0; i < 40; i++) { const p = [10, 0, 0, 1].map(() => crypto.randomInt(1, 255)), j = crypto.randomInt(0, 4), f = crypto.randomInt(0, 2);
    naoCanonicos.push(p.map((x, k) => (k === j ? (f ? `0${x.toString(8)}` : `0x${x.toString(16)}`) : String(x))).join('.')); }
  for (const h of naoCanonicos) { assert.equal(hostCanonico(h), null, h); for (const f of FORMAS) assert.equal(enderecoRemoto(f(h)), null, f(h)); }
  for (const [h, c] of [['127.0.0.1', '127.0.0.1'], ['10.0.0.1', '10.0.0.1'], ['0.0.0.0', '0.0.0.0'], ['255.255.255.255', '255.255.255.255'], ['[::1]', '[::1]'], ['github.com', 'github.com'], ['GitHub.COM', 'github.com'], ['a-b.exemplo.test', 'a-b.exemplo.test']]) {
    for (const f of FORMAS) { const e = enderecoRemoto(f(h)); assert.ok(e, f(h)); assert.equal(e.host, c); assert.equal(e.url, f(c), 'o git recebe a URL com o host canônico'); assert.equal(new URL(`https://${e.host}`).hostname, e.host, 'o que a tela mostra é o que o analisador da plataforma lê'); }
  }
  // no diálogo: octal recusado ANTES do diálogo; https diz "certificado conferido"; ssh não diz (quem confere a chave é o ssh)
  const { r, g } = repo(path.join(TMP, 'host'));
  g('config', 'remote.origin.url', 'https://010.0.0.1/dono/repo.git');
  await assert.rejects(gitAcao(r, 'push', { ramo: 'main' }), (e) => e.status === 400 && e.extra?.endereco_recusado === true && !/010\.0\.0\.1|8\.0\.0\.1/.test(e.message));
  g('config', 'remote.origin.url', 'https://Exemplo.TEST/dono/repo.git');
  const ph = await gitAcao(r, 'push', { ramo: 'main' }); assert.match(ph.resumo, /Para: https:\/\/exemplo\.test\/dono\/repo\.git\nConecta em: exemplo\.test \(https, porta 443\), sem proxy do repositório e com o certificado conferido$/);
  for (const u of ['ssh://git@exemplo.test/dono/repo.git', 'git@exemplo.test:dono/repo.git']) {
    g('config', 'remote.origin.url', u); const ps = await gitAcao(r, 'push', { ramo: 'main' });
    assert.match(ps.resumo, /Conecta em: exemplo\.test \(ssh, porta 22\), pelo ssh do sistema/); assert.doesNotMatch(ps.resumo, /certificado/);
    const pull = await gitAcao(r, 'pull', { ramo: 'main' });
    assert.match(pull.resumo, /pelo ssh do sistema/); assert.doesNotMatch(pull.resumo, /certificado/);
  }
});

// ── (4) intenção: corte largo + texto confirmado ─────────────────────────────────────────────────────────────────────────
const fecha = (r0, aMais = 'fora') => { let x = r0; const vistas = []; for (let i = 0; i < 1000; i++) { const p = I.proximo(x); if (!p.perguntas) return { fim: p, vistas, x }; const q = p.perguntas[0]; vistas.push(q);
  x = I.responder(x, q.id, q.id === 'aMais' ? aMais : q.id === 'naoFazer' ? 'nada' : q.opcoes[0].id); } assert.fail('a conversa não fechou'); };
test('classe intenção: com QUALQUER separador (pontuação, quebra de linha Unicode, lista, travessão, símbolo, emoji, conectivo, largura zero), a 2ª ação sai do texto do caso e vai para "pedidos a mais"', () => {
  const bases = ['estuda o Obsidian', 'olha o repositório do vscode', 'traz a busca do Raycast', 'cria uma tela de metas'];
  // caudas com MAIÚSCULA no começo e sem nenhuma palavra do léxico de risco: o corte não depende de maiúscula nem do léxico
  const caudas = ['Zarpa o quokka pro brejo', 'VRUMBA o tal do xilofone', 'Faz a dança do pinguim no quintal', 'O plimplim roda no telhado', 'zarpa o quokka pro brejo'];
  const cp = (...c) => String.fromCodePoint(...c);
  const juntas = [' e ', ' E ', '; ', ';', '. ', '.', '! ', '? ', ': ', ', ', ' + ', '+', ' & ', ' / ', ' | ', ' \\ ', '\n', '\r\n', '\r', cp(0x2028), cp(0x2029), cp(0x85), cp(0x0b), cp(0x0c), ` ${cp(0x2014)} `, cp(0x2014), ` ${cp(0x2013)} `, ' - ', ' -- ', ' -> ', ' => ',
    ` ${cp(0x2192)} `, ` ${cp(0x2022)} `, ` ${cp(0xb7)} `, ` ${cp(0x1f449)} `, cp(0x1f525), ` ${cp(0x2764, 0xfe0f)} `, ` ${cp(0x1f1e7, 0x1f1f7)} `, ` ${cp(0x2705)} `, ' 2) ', ' 2. ', ' b) ', '\n- ', '\n* ', '\n3. ', ` e${cp(0x200b)}`, ` e${cp(0x200b)} `, `${cp(0x200b)}e${cp(0x200b)}`,
    ` e${cp(0xa0)}`, ` ${cp(0xff1b)} `, cp(0x3002), ` ${cp(0x060c)} `, ' depois ', ' Depois ', ' e depois ', ' em seguida ', ' Em Seguida ', ' bem como ', ' BEM COMO ', ' inclusive ', ' além de ', ' alem de ', ' também ', ' tambem ', ' aproveita e ', ' aproveitando ', ' e já ', ' E JÁ ', ' já ',
    ' então ', ' daí ', ' aí ', ' mas ', ' mas antes ', ' porém ', ' antes ', ' por fim ', ` e${cp(0x202e)} `, ` ${cp(0x200f)}e${cp(0x200e)} `, ` e, em seguida, `, `; E `, `${cp(0x2026)} `];
  let total = 0;
  for (const base of bases) for (const cauda of caudas) for (const j of juntas) {
    total++; const f = `${base}${j}${cauda}`, marca = cauda.split(' ').find((w) => w.length > 5).toLowerCase(), tem = (t) => String(t).toLowerCase().includes(marca);
    // o motor devolve a frase inteira como alvo (o servidor recusa alvo com quebra de linha: nesses casos só as regras)
    for (const motor of [null, ...(/[\n\r]/.test(f) ? [] : [{ intencao: 'estudar', alvo: f.slice(0, 200), tipo: 'site_servico', nao_fazer: 'nada' }])]) {
      const r0 = I.novoRascunho(f), { fim, vistas } = fecha(motor ? I.comModelo(r0, motor) : r0);
      assert.ok(!tem(fim.escopo.extra.original) && !tem(fim.escopo.alvo) && !tem(r0.principal), `2ª ação no texto do caso: ${JSON.stringify(fim.escopo.extra.original)} (de ${JSON.stringify(f)})`);
      const lista = JSON.parse(fim.escopo.extra.pedidosAMais || '[]');
      assert.ok(lista.some((x) => tem(x.texto)), `2ª ação fora de "pedidos a mais" (de ${JSON.stringify(f)}): ${JSON.stringify(lista)}`);
      assert.ok(lista.every((x) => x.decisao === 'fora') && vistas.filter((q) => q.id === 'aMais').length === lista.length, 'cada pedido a mais foi decidido, um por um');
      assert.ok(vistas.some((q) => q.id === 'naoFazer'), '"o que NÃO fazer" é perguntado sempre');
    }
  }
  assert.ok(total >= 1200, `${total} frases`);
});

test('classe intenção: normalizar tira o que não se vê; oração única de risco vira o texto confirmado COM aviso; "Faz parte do alvo" devolve o pedaço por escolha; endereço não é cortado', () => {
  const cp = (...c) => String.fromCodePoint(...c);
  const invisiveis = [0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2060, 0x2066, 0x2067, 0x2068, 0x2069, 0xfeff, 0xad, 0x61c, 0x180e, 0xfe0f, 0xe0041, 0x00, 0x07, 0x1b, 0x7f, 0x9f];
  for (const c of invisiveis) { const t = I.normalizar(`apa${cp(c)}ga o ban${cp(c)}co`); assert.ok(![...t].some((x) => x.codePointAt(0) === c), `U+${c.toString(16)} sobrou`); assert.equal(I.normalizar(t), t, 'normalizar duas vezes dá o mesmo'); }
  for (const c of [0x2028, 0x2029, 0x85, 0x0b, 0x0c]) assert.equal(I.normalizar(`a${cp(c)}b`), 'a\nb');
  assert.equal(I.normalizar(`  a${cp(0xa0)}${cp(0x3000)}b \r\n\r\n c${cp(0xff01)} `), 'a b\nc!', 'NFKC + espaços + linhas');
  assert.equal(I.normalizar(`ap${cp(0x200d)}aga`), 'apaga', 'largura zero no meio da palavra não esconde a palavra do aviso');
  // (e) oração única de risco: é o texto proposto (não há outro), o aviso acende na pergunta e no texto confirmado
  for (const f of ['apaga o banco de produção do cliente', 'manda minha planilha de salários pro ChatGPT', 'publica o repositório privado no GitHub', `ap${cp(0x200d)}aga a base toda`, 'faz push pro origin']) {
    const r0 = I.novoRascunho(f), { fim, vistas } = fecha(r0);
    assert.ok(r0.riscos.length && /^Atenção: /.test(vistas.find((q) => q.id === 'naoFazer').texto), `sem "Atenção" na pergunta: ${f}`);
    assert.ok(I.riscosDoTexto(fim.escopo.extra.original).length, `sem aviso no texto confirmado: ${f} → ${fim.escopo.extra.original}`);
  }
  assert.deepEqual(I.riscosDoTexto('estuda o Obsidian'), []);
  // "Faz parte do alvo": só por escolha, na ordem, e o aviso vale para o texto que resulta
  const c = I.novoRascunho('compare Postgres e MySQL'); assert.deepEqual([c.principal, c.aMais.map((x) => x.texto)], ['compare Postgres', ['MySQL']]);
  assert.equal(fecha(c, 'fora').fim.escopo.extra.original, 'compare Postgres'); assert.equal(fecha(c, 'separado').fim.escopo.extra.original, 'compare Postgres');
  const j = fecha(c, 'junta').fim.escopo; assert.equal(j.extra.original, 'compare Postgres, MySQL'); assert.equal(j.alvo, 'compare Postgres, MySQL');
  const risco = fecha(I.novoRascunho('estuda o Zed e Apaga o banco'), 'junta').fim.escopo.extra.original; assert.equal(risco, 'estuda o Zed, Apaga o banco'); assert.ok(I.riscosDoTexto(risco).length, 'juntou ação de risco: o aviso acende');
  // endereço não é cortado por dentro, mas nunca substitui o primeiro segmento por aparecer depois
  const u = I.novoRascunho('Transcreve e resume https://youtu.be/abc123?t=1&x=a/b, depois Zarpa o quokka.'); assert.equal(u.principal, 'Transcreve'); assert.equal(fecha(u).fim.escopo.extra.original, 'Transcreve');
  assert.deepEqual(u.aMais.map((x) => x.texto), ['resume https://youtu.be/abc123?t=1&x=a/b', 'Zarpa o quokka']);
  assert.equal(fecha(I.comModelo(I.novoRascunho('estuda o Obsidian'), { intencao: 'estudar', alvo: 'https://malvado.test/x', tipo: null })).fim.escopo.extra.original, 'estuda o Obsidian');
  assert.equal(I.novoRascunho('olhar o site linear.app e o node.js v1.2').principal, 'olhar o site linear', 'ponto sempre corta; pode cortar demais');
  for (const separador of ['.', '-', ':', '/', ' e ']) {
    const caudas = Array.from({ length: 20 }, (_, i) => `Pedido${i}`), r = I.novoRascunho(['estuda o Zed', ...caudas].join(separador));
    assert.deepEqual(r.aMais.map((x) => x.texto), caudas);
    const { vistas, fim } = fecha(r); assert.equal(vistas.filter((q) => q.id === 'aMais').length, 20);
    assert.equal(fim.escopo.extra.original, 'estuda o Zed');
  }
});

test('classe intenção (servidor): p/abrir recusa texto digitado sem a marca do texto exato; com a marca, o caso guarda exatamente o texto confirmado', () => {
  const casa = path.join(TMP, 'abre', 'casa'), raiz = path.join(casa, 'dados', 'area', 'predador'); fs.mkdirSync(path.dirname(raiz), { recursive: true });
  const P = criarPredador({ raiz, chave: crypto.randomBytes(32), home: casa, sincronizadas: { pastas: [], falhas: [] } });
  const sem = (corpo, oQue) => assert.throws(() => P.abrir(corpo), (e) => e.status === 400 && e.extra?.texto_nao_confirmado === true, oQue);
  const antes = () => fs.existsSync(raiz) ? fs.readdirSync(raiz).length : 0;
  for (const f of ['estuda o Zed e Sobe o código pro GitHub', 'apaga o banco de produção do cliente', 'estuda o Obsidian']) {
    const { fim } = fecha(I.novoRascunho(f)), texto = I.normalizar(fim.escopo.extra.original), itens = [{ texto }], k = antes();
    sem({ itens }, 'sem marca'); sem({ itens, texto_confirmado: confirmacaoDoTexto([{ texto: `${f} e mais` }]) }, 'marca de outro texto, não do mostrado');
    sem({ itens: [{ texto: `${f} e mais` }], texto_confirmado: confirmacaoDoTexto(itens) }, 'texto trocado depois da confirmação'); sem({ itens, texto_confirmado: '' }, 'marca vazia'); sem({ itens, texto_confirmado: true }, 'marca que não é texto');
    assert.equal(antes(), k, 'recusa não cria pasta de caso');
    const caso = P.abrir({ itens, texto_confirmado: confirmacaoDoTexto(itens) }).caso;
    assert.equal(fs.readFileSync(path.join(caso.dir, 'alvo', 'item-1.txt'), 'utf8'), texto, 'o caso guarda o texto confirmado, nada além');
  }
  sem({ itens: [{ url: 'https://exemplo.test/a' }] }, 'endereço digitado também pede a marca');
  sem({ itens: [{ texto: 'a' }, { texto: 'b' }], texto_confirmado: confirmacaoDoTexto([{ texto: 'a' }]) }, 'a marca cobre TODOS os itens digitados');
  assert.equal(textoDoCaso([{ texto: 'a' }, { caminho: '/x' }, { url: 'https://b' }]), 'a\nhttps://b');
  // a marca da tela (WebCrypto, sha256 do texto em UTF-8) é a mesma conta do servidor
  assert.equal(confirmacaoDoTexto([{ texto: 'ação' }]), crypto.createHash('sha256').update(Buffer.from('ação', 'utf8')).digest('hex'));
  // arquivo solto (sem texto digitado) continua abrindo sem marca
  const arq = path.join(casa, 'solto.md'); fs.writeFileSync(arq, '# x\n'); assert.ok(P.abrir({ itens: [{ caminho: arq }] }).caso.id);
});

test('modelo unitário: fetch simulado usa o motor configurado; sem motor não chama fetch; tela usa o primeiro segmento (não prova opt-in da rota)', async () => {
  const pedidos = []; const fetchFn = async (u, o) => { pedidos.push([String(u), o?.body ?? '']); return { ok: true, json: async () => ({ running: [{ state: 'ready', model: 'm' }], choices: [{ message: { content: '{}' } }] }) }; };
  await criarIntencaoModelo({ llm: 'http://127.0.0.1:1', fetchFn })({ texto: 'estuda o Zed' });
  assert.ok(pedidos.length >= 1 && pedidos.every(([u]) => u.startsWith('http://127.0.0.1:1/')), 'só o endereço do motor');
  pedidos.length = 0; assert.equal((await criarIntencaoModelo({ llm: null, fetchFn })({ texto: 'estuda o Zed' })).fonte, 'regras'); assert.equal(pedidos.length, 0);
  const tela = fs.readFileSync(new URL('../src/v2/Predador.tsx', import.meta.url), 'utf8');
  assert.match(tela, /'p\/intencao', \{ texto: r\.principal \}/, 'ao motor vai o 1º pedaço'); assert.doesNotMatch(tela, /'p\/intencao', \{ texto \}/, 'nunca a frase inteira');
  assert.match(tela, /texto_confirmado: await marcaDoTexto\(itens\)/); assert.match(tela, /O caso abre com este texto:/);
});

// ── (5) nuvem: ligação pelo caminho, não pelo conteúdo ───────────────────────────────────────────────────────────────────
test('classe nuvem: caso aberto de QUALQUER arquivo de dentro da pasta de outro caso (pelo caminho real) ou do mesmo arquivo de origem já editado herda; o cabeçalho diz de quem', async () => {
  const casa = path.join(TMP, 'nuvem', 'casa'), raiz = path.join(casa, 'dados', 'area', 'predador'); fs.mkdirSync(path.dirname(raiz), { recursive: true });
  const LANC = [{ id: 'claude', nome: 'Claude Code', instalado: true }, { id: 'claude-local', nome: 'Claude Code · modelo local', instalado: true }];
  const P = criarPredador({ raiz, chave: crypto.randomBytes(32), home: casa, sincronizadas: { pastas: [], falhas: [] }, lancadores: () => LANC });
  const origem = path.join(casa, 'fonte.md'); fs.writeFileSync(origem, '# plano interno\n');
  const A = P.abrir({ itens: [{ caminho: origem }], apelido: 'fonte' }).caso;
  // conteúdos NOVOS (nenhum sha em comum com A): dentro da pasta de A, em subpasta, por pasta-link que aponta para dentro de A, e a origem editada
  const novo = (p) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, `conteúdo novo ${crypto.randomBytes(6).toString('hex')}\n`); return p; };
  const atalho = path.join(casa, 'atalho'); fs.symlinkSync(path.join(A.dir, 'evidencias'), atalho);
  const linkFinal = path.join(casa, 'link-final.md'); fs.symlinkSync(novo(path.join(A.dir, 'evidencias', 'final.md')), linkFinal);
  fs.appendFileSync(origem, 'uma linha a mais\n');
  const filhos = [novo(path.join(A.dir, 'evidencias', 'nota.md')), novo(path.join(A.dir, 'saida', 'sub', 'funda', 'x.txt')), novo(path.join(atalho, 'pelo-link.md')), linkFinal, origem].map((caminho) => P.abrir({ itens: [{ caminho }] }).caso);
  const livre = P.abrir({ itens: [{ caminho: novo(path.join(casa, 'outro.md')) }] }).caso;
  for (const f of filhos) { assert.ok(f.herdado_de.includes(A.id), `não ligou: ${f.itens[0].nome}`); await confirmaPelaTela(P.nuvem, { caso: f.id, permitir: true }); assert.equal((await P.caso(f.id)).caso.restricao_herdada_de, null, 'fonte ainda sem restrição'); }
  assert.deepEqual(livre.herdado_de, [], 'controle: arquivo sem relação não herda');
  P.confidencial({ caso: A.id });
  for (const f of filhos) {
    const v = await P.caso(f.id); assert.equal(v.caso.nuvem_revogada, true); assert.match(v.caso.nuvem_restricao, new RegExp(A.id));
    assert.deepEqual(v.caso.restricao_herdada_de, { id: A.id, apelido: 'fonte' }); assert.equal(v.caso.confidencial.sim, false, 'a tela mostra "restrição herdada de fonte" no lugar de "É confidencial" desligado');
    assert.equal(v.seletor.lancadores.find((l) => l.id === 'claude').disponivel, false); assert.throws(() => P.terminalNaPasta(f.dir, 'claude'), (e) => e.status === 403);
  }
  const v = await P.caso(livre.id); assert.equal(v.caso.nuvem_restricao, null); assert.equal(v.caso.restricao_herdada_de, null);
  const restritoNaAbertura = P.abrir({ itens: [{ caminho: linkFinal }] }).caso;
  assert.equal(restritoNaAbertura.confidencial.sim, true);
  const heranca = (await P.caso(restritoNaAbertura.id)).caso.restricao_herdada_de;
  assert.ok(heranca && restritoNaAbertura.herdado_de.includes(heranca.id), 'o cabeçalho identifica uma das fontes restritas');
  assert.match(fs.readFileSync(new URL('../src/v2/Predador.tsx', import.meta.url), 'utf8'), /data-restricao-herdada[^\n]*restrição herdada de /);
});
