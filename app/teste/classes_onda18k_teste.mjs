// Onda 18k · testes por CLASSE (não por instância). Cada um gera variações em vez de listar as que o auditor achou:
// (1) git: submódulo hostil com nome qualquer + filtro do repo, de info/attributes e da config global → nenhuma rota roda programa
//     (controle: o git cru, no mesmo repositório, roda); (2) Sincronizar: segredo em qualquer forma que não seja booleano ou enum fixo
//     não sai sozinho; (3) intenção: frase de risco sempre pergunta, com motor ou sem; (4) Predador: restrição segue o dado.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { gitConsultar, gitAcao } from '../servidor/git/git.mjs';
import { tokenInterno } from '../servidor/onda2/comum.mjs';
import { criarSincronizar } from '../servidor/sincronizar.mjs';
import { criarPredador } from './_predador_fixture.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';
import { carregarTs } from './_carregar_ts.mjs';

const TMP = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'classes18k-'));

// ── (1) git ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const NOMES_SUB = ['a b', 'q"x', 'd.o.t', 'x/y', 'SuB', 't\tb', 'a=b', "o'k", 'z;echo', 'ç-ã'];
function repoComSubmodulo(nomeSub, i) {
  const d = path.join(TMP, `git-${i}`), marcas = path.join(d, 'M'), r = path.join(d, 'r'), s = path.join(r, 'sub');
  fs.mkdirSync(marcas, { recursive: true }); fs.mkdirSync(s, { recursive: true });
  const fw = (p) => p.replaceAll('\\', '/'); // barra normal: sh do git e arquivo de config do git tratam \ como escape (Windows)
  const sh = (n) => { const f = path.join(d, `${n}.sh`); fs.writeFileSync(f, `#!/bin/sh\ntouch "${fw(marcas)}/${n}"\ncat\n`); fs.chmodSync(f, 0o755); return fw(f); };
  const g = (cwd, ...a) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'protocol.file.allow=always', ...a], { cwd, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).toString();
  // submódulo: filtro e fsmonitor próprios, arquivo sujo com mtime velho
  g(s, 'init', '-q', '-b', 'main'); fs.writeFileSync(path.join(s, 'f.txt'), 'um\n'); fs.writeFileSync(path.join(s, '.gitattributes'), '* filter=subf\n');
  g(s, '-c', 'filter.subf.clean=cat', 'add', '-A'); g(s, '-c', 'filter.subf.clean=cat', 'commit', '-qm', 's');
  g(s, 'config', 'filter.subf.clean', sh('sub_clean')); g(s, 'config', 'filter.subf.required', 'true'); g(s, 'config', 'core.fsmonitor', sh('sub_fsmonitor'));
  fs.appendFileSync(path.join(s, 'f.txt'), 'dois\n'); fs.utimesSync(path.join(s, 'f.txt'), new Date('2020-01-01'), new Date('2020-01-01'));
  // superprojeto: submódulo com nome hostil (≠ caminho), ignore=none; filtro da árvore, de info/attributes (nome com "=") e um nome com espaço
  g(r, 'init', '-q', '-b', 'main'); fs.writeFileSync(path.join(r, 'a.txt'), 'a\n');
  // 18n não herda GIT_CONFIG_GLOBAL. Autor explícito na fixture, sem reabrir
  // essa variável hostil na allowlist de ambiente dos comandos do app.
  g(r, 'config', 'user.name', 't'); g(r, 'config', 'user.email', 't@t');
  g(r, 'config', '-f', '.gitmodules', `submodule.${nomeSub}.path`, 'sub'); g(r, 'config', '-f', '.gitmodules', `submodule.${nomeSub}.url`, './sub'); g(r, 'config', '-f', '.gitmodules', `submodule.${nomeSub}.ignore`, 'none');
  g(r, 'add', 'a.txt', '.gitmodules', 'sub'); g(r, 'commit', '-qm', 'r');
  g(r, 'config', `submodule.${nomeSub}.ignore`, 'none'); g(r, 'config', `submodule.${nomeSub}.active`, 'true'); g(r, 'config', `submodule.${nomeSub}.url`, './sub');
  fs.writeFileSync(path.join(r, '.gitattributes'), 'a.txt filter=arvore\n'); g(r, 'config', 'filter.arvore.clean', sh('arvore_clean'));
  fs.mkdirSync(path.join(r, '.git', 'info'), { recursive: true }); fs.writeFileSync(path.join(r, '.git', 'info', 'attributes'), '* filter=x=y\nb.txt filter=com\\ espaco\n');
  g(r, 'config', 'filter.x=y.clean', sh('info_clean')); g(r, 'config', 'filter.x=y.required', 'true'); g(r, 'config', 'filter.com espaco.clean', sh('espaco_clean'));
  fs.writeFileSync(path.join(r, 'b.txt'), 'novo\n'); fs.appendFileSync(path.join(r, 'a.txt'), 'mudou\n');
  // global hostil: filtro e attributesFile próprios (o app não lê a config global nos comandos)
  const glob = path.join(d, 'global'); fs.writeFileSync(path.join(d, 'attrs'), '* filter=gf\n');
  fs.writeFileSync(glob, `[core]\n\tattributesFile = ${fw(path.join(d, 'attrs'))}\n\tfsmonitor = ${sh('global_fsmonitor')}\n[filter "gf"]\n\tclean = ${sh('global_clean')}\n\trequired = true\n[user]\n\tname = t\n\temail = t@t\n`);
  return { r, glob, marcas: () => fs.readdirSync(marcas).sort() };
}

test('classe git: submódulo hostil com qualquer nome + filtros da árvore, de info/attributes e global → nenhuma rota roda nada, sem 500', async () => {
  const antes = process.env.GIT_CONFIG_GLOBAL;
  try {
    for (const [i, nome] of NOMES_SUB.entries()) {
      const h = repoComSubmodulo(nome, i);
      // controle: o git cru, com o mesmo global, roda os programas do repositório e do submódulo
      spawnSync('git', ['-C', h.r, 'status'], { env: { ...process.env, GIT_CONFIG_GLOBAL: h.glob, GIT_CONFIG_NOSYSTEM: '1' }, stdio: 'ignore' });
      assert.ok(h.marcas().some((m) => m.startsWith('sub_')), `controle (${JSON.stringify(nome)}): o git cru devia descer no submódulo; vieram ${h.marcas()}`);
      for (const n of fs.readdirSync(path.join(path.dirname(h.r), 'M'))) fs.rmSync(path.join(path.dirname(h.r), 'M', n));
      process.env.GIT_CONFIG_GLOBAL = h.glob; // o ambiente do usuário aponta para o global hostil
      for (const op of ['status', 'diff', 'log', 'branches']) { const r = await gitConsultar(h.r, op); assert.equal(r.ok, true, `${op} ${JSON.stringify(nome)}: ${r.erro}`); }
      // onda 18l: filtro na config do repositório está fora da lista do que pode: o commit é recusado antes do diálogo, com a chave nomeada
      await assert.rejects(gitAcao(h.r, 'commit', { mensagem: 'm' }), (e) => e.status === 409 && /filter\.arvore\.clean/.test(e.message), `commit ${JSON.stringify(nome)} devia ser recusado`);
      assert.deepEqual(h.marcas(), [], `nome ${JSON.stringify(nome)}: rodou ${h.marcas()}`);
      // sem os filtros na config (o submódulo continua lá), o commit passa e não desce no submódulo
      const soLocal = { env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } };
      for (const k of execFileSync('git', ['-C', h.r, 'config', '--local', '--name-only', '-z', '--get-regexp', '^filter\\.'], soLocal).toString().split('\0').filter(Boolean))
        execFileSync('git', ['-C', h.r, 'config', '--local', '--unset-all', k], soLocal);
      const pre = await gitAcao(h.r, 'commit', { mensagem: 'm' });
      assert.doesNotMatch(pre.resumo, /• sub\b/, 'o submódulo não entra na lista do commit');
      const c = await gitAcao(h.r, 'commit', { mensagem: 'm' }, { confirmacao: tokenInterno(pre.resumo) });
      assert.equal(c.ok, true, `commit ${JSON.stringify(nome)}: ${c.erro}`);
      assert.deepEqual(h.marcas(), [], `nome ${JSON.stringify(nome)}: rodou ${h.marcas()}`);
      const arv = execFileSync('git', ['-C', h.r, 'ls-tree', '-r', '--name-only', 'HEAD'], { env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } }).toString().split('\n');
      assert.ok(arv.includes('b.txt') && arv.includes('a.txt'), 'os arquivos entraram no commit');
      process.env.GIT_CONFIG_GLOBAL = antes ?? '';
      if (antes === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    }
  } finally { if (antes === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = antes; }
});

test('classe git: push só aceita ramo local que existe; força, refspec, HEAD/@, tag e opção são recusados', async () => {
  const r = path.join(TMP, 'push'); fs.mkdirSync(r);
  const g = (...a) => execFileSync('git', ['-C', r, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  g('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(r, 'a'), 'a'); g('add', 'a'); g('commit', '-qm', 'a'); g('tag', 'v1'); g('remote', 'add', 'origin', 'ssh://nada.invalid/x.git');
  for (const ramo of ['+main', 'main:main', 'HEAD', 'head', '@', 'v1', 'refs/heads/main', '--force', 'main^', 'nao-existe', 'main\0x', 'a b'])
    await assert.rejects(gitAcao(r, 'push', { ramo }), (e) => e.status === 400, `ramo ${JSON.stringify(ramo)} devia ser recusado`);
  const ok = await gitAcao(r, 'push', { ramo: 'main' }); assert.match(ok.resumo, /Push em origin\/main/);
});

// ── (2) Sincronizar ──────────────────────────────────────────────────────────────────────────────────────────────────────
test('classe export: só booleano e enum fixo saem sozinhos; segredo como número, texto, chave, lista ou nome de pasta/arquivo nunca', () => {
  const r = path.join(TMP, 'sync'), dados = path.join(r, 'dados'), fluxos = path.join(r, 'fluxos'), w = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(o)); };
  const s = criarSincronizar({ copias: path.join(r, 'c'), fontes: { configuracoes: { base: dados, arquivos: ['voz.json'] }, mods: { base: path.join(dados, 'mods'), recursivo: true },
    automacoes: { base: fluxos, recursivo: true, so: /^(definicoes|desenho)\// }, habilidades: { base: path.join(dados, 'habilidades'), recursivo: true } } });
  const segredos = [];
  const novo = () => { const v = `S${crypto.randomBytes(5).toString('hex')}`; segredos.push(v); return v; };
  const num = () => { const v = String(1e9 + crypto.randomInt(1e9)); segredos.push(v); return Number(v); };
  const campos = ['tema', 'modo', 'ligado', 'largura', 'cor', 'versao', 'id', 'nome', 'lado', 'idioma', 'escala'];
  const valor = (k) => [() => num(), () => novo(), () => `#${novo().slice(1, 9)}`, () => `${num()}px`, () => [num(), novo()], () => ({ [novo()]: 'escuro' })][crypto.randomInt(6)]();
  const doc = {}; for (const k of campos) doc[k] = valor(k); doc.ligado = true; doc.tema = 'escuro'; doc[novo()] = { tema: 'claro' };
  w(path.join(dados, 'voz.json'), doc);
  for (let i = 0; i < 4; i++) { const d = {}; for (const k of campos) d[k] = valor(k); d.ligado = false; w(path.join(dados, 'mods', novo(), 'mod.json'), d); w(path.join(fluxos, 'definicoes', `${novo()}.json`), { modo: 'auto', [novo()]: true }); }
  const e = s.exportar({ conteudo: ['configuracoes', 'mods', 'automacoes', 'habilidades'] });
  assert.deepEqual(segredos.filter((x) => e.pacote.includes(x)), [], 'nenhum valor que não seja booleano ou enum fixo sai sozinho');
  const folhas = (o) => (o && typeof o === 'object' ? Object.values(o).flatMap(folhas) : [o]);
  for (const it of JSON.parse(e.pacote).itens) {
    assert.match(it.caminho, /^(voz\.json|mod-\d+\/mod\.json|definicoes\/automacao-\d+\.json)$/, `caminho neutro ou fixo: ${it.caminho}`);
    for (const f of folhas(JSON.parse(it.texto))) assert.ok(typeof f === 'boolean' || /^(escuro|claro|auto)$/.test(f), `folha fora do enum: ${f}`);
  }
  const pv = s.exportar({ conteudo: ['configuracoes'], previa: true });
  assert.equal(pv.textos[0].texto, fs.readFileSync(path.join(dados, 'voz.json'), 'utf8'), 'o resto aparece inteiro na prévia, para marcar com li_sem_senha');
});

// ── (3) intenção ─────────────────────────────────────────────────────────────────────────────────────────────────────────
test('classe intenção: frase de risco sempre pergunta "o que não fazer", com ou sem motor; o motor só acrescenta restrição', async () => {
  const { novoRascunho, proximo, comModelo, responder, LISTAS_MODELO } = await carregarTs(new URL('../src/v2/PredadorIntencao.ts', import.meta.url));
  const verbos = ['faz um protótipo igual o Slack', 'estuda o Notion', 'compara Supabase e Firebase numa tabela', 'traz a função de export do Obsidian, só a proposta'];
  const riscos = ['e sobe em produção', 'e faz o deploy', 'e manda os prints pro ChatGPT', 'e joga a pasta no Gemini', 'e já migra a base', 'e apaga o módulo velho',
    'e sobrescreve os dados', 'usando a senha do admin', 'com o token do GitHub', 'e paga o fornecedor', 'e faz um pix', 'usando a planilha de salários'];
  for (const v of verbos) for (const rsk of riscos) {
    const f = `${v} ${rsk}`, r = novoRascunho(f);
    assert.ok(r.riscos.length, `não viu risco em: ${f}`);
    const ate = (LISTAS_MODELO.ateOnde[r.intencao || 'estudar'] || [])[0]?.id;
    for (const motor of [null, { intencao: r.intencao || 'criar', alvo: 'x', tipo: 'site_servico', ate_onde: ate, nao_fazer: 'nada' }, { intencao: r.intencao || 'criar', alvo: 'x', tipo: 'site_servico', ate_onde: ate, nao_fazer: 'sem_nuvem' }]) {
      let x = motor ? comModelo(r, motor) : r;
      if (motor?.nao_fazer === 'sem_nuvem') assert.ok(x.naoFazerTodos.includes('sem_nuvem'), 'o motor acrescenta restrição');
      for (let passo = 0; passo < 6; passo++) {
        const p = proximo(x); assert.ok(p.perguntas, `${f} (motor ${motor?.nao_fazer ?? 'desligado'}): chegou ao escopo sem perguntar o que não fazer`);
        const q = p.perguntas[0]; if (q.id === 'naoFazer') { assert.match(q.texto, /Atenção/); break; }
        x = responder(x, q.id, q.opcoes[0].id);
      }
    }
  }
  // sem risco, o motor não tira pergunta: o que a regra não leu continua perguntado
  const r = novoRascunho('estuda o Obsidian'), m = comModelo(r, { intencao: 'estudar', alvo: 'Obsidian', tipo: 'binario_app', ate_onde: 'caderno', nao_fazer: 'nada' });
  assert.ok(proximo(m).perguntas, 'motor com nao_fazer="nada" e ate_onde não fecha o escopo');
  // proteção pedida não é risco
  assert.deepEqual(novoRascunho('estuda o Obsidian, sem mandar nada pra nuvem, sem deploy').riscos, []);
});

// ── (4) Predador ─────────────────────────────────────────────────────────────────────────────────────────────────────────
test('classe Predador: caso aberto com dado de caso restrito herda a restrição (caminho, cópia, texto, pasta); pasta-mãe recusa nuvem', async () => {
  const base = path.join(TMP, 'pred'), casa = path.join(base, 'casa'), raiz = path.join(casa, 'dados', 'area', 'predador'); fs.mkdirSync(path.dirname(raiz), { recursive: true });
  const LANC = [{ id: 'shell', nome: 'Shell', instalado: true }, { id: 'claude', nome: 'Claude Code', instalado: true }, { id: 'claude-local', nome: 'Claude Code · modelo local', instalado: true }];
  const P = criarPredador({ raiz, chave: crypto.randomBytes(32), home: casa, sincronizadas: { pastas: [], falhas: [] }, lancadores: () => LANC });
  const fonte = path.join(casa, 'planilha.csv'); fs.writeFileSync(fonte, 'a,b\n1,2\n');
  const pai = P.abrir({ itens: [{ caminho: fonte }], intencao: 'estudar', ate_onde: 'caderno', nao_fazer: 'sem_nuvem' }).caso;
  const copia = path.join(casa, 'copia.csv'); fs.copyFileSync(fonte, copia);
  const filhos = {
    arquivo: { itens: [{ caminho: path.join(pai.dir, 'alvo', fs.readdirSync(path.join(pai.dir, 'alvo')).find((n) => n.startsWith('item'))) }] },
    copia: { itens: [{ caminho: copia }] }, texto: { itens: [{ texto: `estuda o que está em ${pai.dir}/alvo` }] }, pasta: { itens: [{ caminho: raiz }] },
  };
  for (const [como, corpo] of Object.entries(filhos)) {
    const f = P.abrir({ ...corpo, intencao: 'estudar', ate_onde: 'caderno' }).caso;
    assert.ok(f.herdado_de.includes(pai.id), `${como}: herdou do pai`);
    assert.ok([].concat(f.nao_fazer).includes('sem_nuvem'), `${como}: sem_nuvem herdado`);
    P.nivel({ caso: f.id, nivel: 0, porque: 'Licença MIT lida no arquivo LICENSE do repositório; nada aceito.', fonte: 'arquivo' });
    await confirmaPelaTela(P.planoAprovar, { caso: f.id });
    assert.throws(() => P.despachar({ caso: f.id, lancador: 'claude' }), (e) => e.status === 403, `${como}: nuvem recusada`);
  }
  for (const pasta of [raiz, path.dirname(raiz)]) assert.throws(() => P.terminalNaPasta(pasta, 'claude'), (e) => e.status === 403, `terminal de nuvem em ${pasta}`);
  assert.equal(P.terminalNaPasta(raiz, 'claude-local'), undefined, 'local abre');
  const livre = P.abrir({ itens: [{ texto: 'Zed (editor)' }], intencao: 'estudar', ate_onde: 'caderno' }).caso;
  assert.deepEqual(livre.herdado_de, [], 'caso sem ligação não herda');
});
