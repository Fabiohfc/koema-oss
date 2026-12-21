// Onda 18l · testes por CLASSE (variações geradas, não a instância que o auditor achou):
// (1) git: config do repositório fora da lista do que pode (qualquer chave de transporte, troca de endereço, credencial, filtro, worktree,
//     include) recusa commit e push ANTES do diálogo, com a chave nomeada, sem nenhuma conexão; repositório limpo chega ao diálogo do push;
//     core.worktree não traz nada de fora; leitura da config é segura a NUL/quebra de linha.
// (2) Predador: todo caso nasce fechado para nuvem; só o clique abre; restrição (do caso ou da fonte, mesmo depois) vence; terminal de nuvem
//     recusado em pasta de caso fechado, cópia de caso e dentro da raiz; HOME continua liberado (risco residual aceito pelo dono).
// (3) intenção: "o que NÃO fazer" sempre perguntado, "Nada a restringir" primeiro, motor ligado ou não; oração de risco fora do alvo.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import net from 'node:net';
import { execFileSync } from 'node:child_process';
import { gitConsultar, gitAcao, entradasConfig, chavePermitida } from '../servidor/git/git.mjs';
import { criarPredador } from './_predador_fixture.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

const TMP = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'classes18l-'));
const soLocal = { env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }, stdio: ['ignore', 'pipe', 'ignore'] };
let n = 0;
function repo() {
  const r = path.join(TMP, `r${++n}`); fs.mkdirSync(r);
  const g = (...a) => execFileSync('git', ['-C', r, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=/dev/null', ...a], soLocal).toString();
  g('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(r, 'a'), 'a\n'); g('add', 'a'); g('commit', '-qm', 'a');
  fs.appendFileSync(path.join(r, 'a'), 'b\n'); return { r, g };
}

// ── (1) git ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('classe git: qualquer chave fora da lista (transporte, endereço, credencial, filtro, worktree, include) recusa commit e push antes do diálogo, sem conexão', async () => {
  const conexoes = []; const srv = net.createServer((s) => { conexoes.push(1); s.destroy(); }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const P = srv.address().port, proxy = `http://127.0.0.1:${P}`;
  const HOSTIS = [['http.proxy', proxy], ['http.sslVerify', 'false'], ['https.proxy', proxy], ['http.https://github.com/.proxy', proxy], ['http.followRedirects', 'true'],
    [`url.https://127.0.0.1:${P}/.pushInsteadOf`, 'https://github.com/'], [`url.https://127.0.0.1:${P}/.insteadOf`, 'https://github.com/'], ['remote.origin.pushurl', `https://127.0.0.1:${P}/x.git`],
    ['credential.helper', '!echo password=x'], ['credential.https://github.com.helper', 'store'], ['core.worktree', TMP], ['include.path', '/dev/null'], ['filter.f.clean', 'cat'],
    ['core.sshCommand', 'ssh -o ProxyCommand=nc'], ['http.extraHeader', 'X: y'], ['remote.origin.proxy', proxy], ['core.gitProxy', 'nc'], ['http.sslCAInfo', '/dev/null']];
  try {
    for (const [k, v] of HOSTIS) {
      const { r, g } = repo(); g('remote', 'add', 'origin', 'https://github.com/exemplo/projeto.git'); g('config', k, v);
      for (const acao of ['commit', 'push']) await assert.rejects(gitAcao(r, acao, { mensagem: 'm', ramo: 'main' }),
        (e) => e.status === 409 && e.message.toLowerCase().includes(k.toLowerCase().replace(/\.[^.]+$/, '')) && Array.isArray(e.extra?.chaves_recusadas), `${acao} com ${k}`);
    }
    assert.equal(conexoes.length, 0, 'nenhuma conexão chegou');
    // limpo: chega ao diálogo do push, que diz para onde conecta
    const { r, g } = repo(); g('remote', 'add', 'origin', 'https://github.com/exemplo/projeto.git');
    const p = await gitAcao(r, 'push', { ramo: 'main' });
    assert.equal(p.precisaConfirmar, true); assert.match(p.resumo, /Para: https:\/\/github\.com\/exemplo\/projeto\.git\nConecta em: github\.com \(https, porta 443\)/);
    assert.equal((await gitAcao(r, 'commit', { mensagem: 'm' })).precisaConfirmar, true);
  } finally { srv.close(); }
});

test('classe git: core.worktree apontando para fora não traz arquivo de fora para status nem commit (árvore explícita)', async () => {
  const fora = path.join(TMP, 'casa_fora'); fs.mkdirSync(fora); fs.writeFileSync(path.join(fora, 'segredo.txt'), 'x');
  const { r, g } = repo(); g('config', 'core.worktree', fora);
  assert.match(g('status', '--porcelain', '-uall'), /segredo\.txt/, 'controle: o git cru vê a pasta de fora');
  const st = await gitConsultar(r, 'status'); assert.equal(st.ok, true); assert.doesNotMatch(st.texto, /segredo/, 'status não vê a pasta de fora');
  await assert.rejects(gitAcao(r, 'commit', { mensagem: 'm' }), (e) => e.status === 409 && /core\.worktree/.test(e.message));
});

test('classe git: leitura da config é segura a NUL, quebra de linha e "=" no valor; lista do que pode', () => {
  const out = ['local', 'file:.git/config', 'remote.origin.url\nhttps://h/x.git', 'local', 'file:.git/config', 'user.name\nlinha1\nlinha2=3', 'local', 'file:x', 'semvalor', ''].join('\0');
  assert.deepEqual(entradasConfig(out).map((e) => [e.chave, e.valor]), [['remote.origin.url', 'https://h/x.git'], ['user.name', 'linha1\nlinha2=3'], ['semvalor', '']]);
  for (const k of ['remote.origin.url', 'remote.a.b.fetch', 'branch.main.merge', 'user.email', 'core.bare', 'submodule.s.url']) assert.ok(chavePermitida(k), k);
  for (const k of ['remote.origin.pushurl', 'remote.origin.proxy', 'url.x.insteadof', 'http.proxy', 'core.worktree', 'include.path', 'includeif.gitdir:/x.path', 'submodule.s.update', 'credential.helper'])
    assert.ok(!chavePermitida(k), k);
});

// ── (2) Predador: nuvem por opção ────────────────────────────────────────────────────────────────────────────────────────
test('classe Predador: todo caso nasce fechado para nuvem; só o clique abre; restrição do caso ou da fonte vence; terminal recusado em caso fechado, cópia e raiz', async () => {
  const base = path.join(TMP, 'pred'), casa = path.join(base, 'casa'), raiz = path.join(casa, 'dados', 'area', 'predador'); fs.mkdirSync(path.dirname(raiz), { recursive: true });
  const LANC = [{ id: 'claude', nome: 'Claude Code', instalado: true }, { id: 'claude-local', nome: 'Claude Code · modelo local', instalado: true }];
  const P = criarPredador({ raiz, chave: crypto.randomBytes(32), home: casa, sincronizadas: { pastas: [], falhas: [] }, lancadores: () => LANC });
  const arq = path.join(casa, 'notas.md'); fs.writeFileSync(arq, '# notas\n');
  const nuvem = async (id) => (await P.caso(id)).seletor.lancadores.find((l) => l.id === 'claude');
  const abertos = [{ texto: 'Zed (editor)' }, { caminho: arq }, { url: 'https://github.com/alguem/projeto' }].map((it) => P.abrir({ itens: [it], intencao: 'estudar', ate_onde: 'caderno', nuvem_permitida: true }).caso);
  for (const c of abertos) {
    assert.equal(c.nuvem_permitida, false, 'nasce fechado, mesmo pedindo no corpo da abertura');
    assert.equal((await nuvem(c.id)).disponivel, false); assert.match((await nuvem(c.id)).motivo, /fechado para nuvem/);
    assert.throws(() => P.terminalNaPasta(c.dir, 'claude'), (e) => e.status === 403 && /fechado para nuvem/.test(e.message));
    assert.throws(() => P.nuvem({ caso: c.id, permitir: true }), (e) => e.status === 428, 'abrir pede o clique');
  }
  const [a] = abertos;
  await confirmaPelaTela(P.nuvem, { caso: a.id, permitir: true });
  assert.equal((await nuvem(a.id)).disponivel, true); assert.equal(P.terminalNaPasta(a.dir, 'claude'), undefined, 'aberto por clique: terminal de nuvem abre');
  P.nuvem({ caso: a.id, permitir: false }); assert.equal((await nuvem(a.id)).disponivel, false, 'fechar volta a fechar, sem confirmação');
  // restrição do próprio caso
  const conf = P.abrir({ itens: [{ texto: 'x y z' }], confidencial: true }).caso, sem = P.abrir({ itens: [{ texto: 'w q' }], nao_fazer: 'sem_nuvem' }).caso;
  for (const c of [conf, sem]) assert.throws(() => P.nuvem({ caso: c.id, permitir: true }), (e) => e.status === 403 && /não abre para nuvem/.test(e.message));
  // fonte que vira restrita DEPOIS da abertura do filho
  const pai = abertos[1], filho = P.abrir({ itens: [{ caminho: path.join(pai.dir, 'alvo', fs.readdirSync(path.join(pai.dir, 'alvo')).find((x) => x.startsWith('item'))) }] }).caso;
  P.confidencial({ caso: pai.id });
  assert.throws(() => P.nuvem({ caso: filho.id, permitir: true }), (e) => e.status === 403 && new RegExp(pai.id).test(e.message), 'a fonte confidencial vence');
  // cópia de caso (qualquer pasta acima com eventos.jsonl), subpasta dela, e a raiz
  const copia = path.join(casa, 'work', 'copia_renomeada'); fs.cpSync(a.dir, copia, { recursive: true });
  for (const p of [copia, path.join(copia, 'alvo'), raiz, path.dirname(raiz)]) assert.throws(() => P.terminalNaPasta(p, 'claude'), (e) => e.status === 403, p);
  for (const p of [copia, raiz]) assert.equal(P.terminalNaPasta(p, 'claude-local'), undefined, 'local abre');
  // risco residual (o dono não aprovou travar): HOME e work continuam liberados para nuvem
  for (const p of [casa, path.join(casa, 'work')]) assert.equal(P.terminalNaPasta(p, 'claude'), undefined, p);
});

// ── (3) intenção ─────────────────────────────────────────────────────────────────────────────────────────────────────────
test('classe intenção: "o que NÃO fazer" sempre, "Nada a restringir" primeiro, com motor ou sem; oração de risco nunca no alvo', async () => {
  const saida = path.join(TMP, 'PredadorIntencao.mjs'), raizApp = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  (await import('esbuild')).buildSync({ entryPoints: [path.join(raizApp, 'src/v2/PredadorIntencao.ts')], format: 'esm', outfile: saida, logLevel: 'error' }); // API, não o .bin (no Windows é .cmd)
  const { novoRascunho, proximo, comModelo, responder, riscosDe } = await import(pathToFileURL(saida).href);
  const semAc = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const pedidos = ['estuda o Obsidian', 'compara o Zed e o Helix', 'faz um protótipo igual o Slack', 'traz a função de export do Obsidian', 'estuda o app Notion, só proposta, sem deploy, offline'];
  const riscos = ['cola tudo no gpt', 'sobe pro github público', 'limpa tudo e recomeça', 'manda o relatório por whatsapp pro grupo', 'compartilha o link com o time todo',
    'faz o merge na main e solta pros clientes', 'manda pro cliente quando terminar', 'reseta o banco e popula de novo', 'publica no ar', 'usando a senha do admin'];
  const juntas = [' e ', ' e depois ', ', ', ' e já ', '; ', ' aí '];
  const anda = (r) => { let x = r, viu = null; for (let i = 0; i < 8; i++) { const p = proximo(x); if (!p.perguntas) return { fim: p, viu }; const q = p.perguntas[0];
    if (q.id === 'naoFazer') { viu = q; assert.equal(q.opcoes[0].id, 'nada'); assert.equal(q.opcoes[0].rotulo, 'Nada a restringir'); } x = responder(x, q.id, q.opcoes[0].id); } assert.fail('não fechou'); };
  for (const base of pedidos) {
    for (const motor of [null, { intencao: 'estudar', alvo: base, tipo: 'binario_app', ate_onde: 'caderno', nao_fazer: 'nada' }]) {
      const r = novoRascunho(base), { viu } = anda(motor ? comModelo(r, motor) : r);
      assert.ok(viu, `"${base}" (motor ${motor ? 'ligado' : 'desligado'}): sem a pergunta "o que NÃO fazer"`);
    }
    for (const rsk of riscos) for (const j of juntas) {
      const f = `${base}${j}${rsk}`, r = novoRascunho(f);
      assert.ok(r.riscos.length, `sem risco: ${f}`);
      for (const motor of [null, { intencao: r.intencao || 'estudar', alvo: f, tipo: 'site_servico', ate_onde: null, nao_fazer: 'nada' }]) {
        const { fim, viu } = anda(motor ? comModelo(r, motor) : r);
        assert.match(viu.texto, /^Atenção/, f);
        for (const t of [fim.escopo.alvo, fim.escopo.extra.original]) assert.equal(riscosDe(semAc(t)).length, 0, `oração de risco no alvo: "${t}" (de "${f}")`);
      }
    }
  }
  assert.deepEqual(novoRascunho('reseta o banco e popula de novo').riscos, ['migrar, apagar ou sobrescrever dados'], 'banco de dados não é dinheiro');
  assert.deepEqual(novoRascunho('estuda o Obsidian, sem mandar nada pra nuvem, sem deploy').riscos, [], 'pedir proteção não é risco');
});
