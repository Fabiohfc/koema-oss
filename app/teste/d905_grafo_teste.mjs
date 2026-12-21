// D905 · porte do grafo de skills para Node. Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/d905_grafo_teste.mjs
// PARIDADE byte a byte com o gerador Python (teste/fixtures/skills_codep_graph.py = cópia do original) sobre um HOME de mentira com casos de borda (acentos, emoji,
// CRLF, BOM, bloco YAML, duplicata por caixa, pasta oculta, categoria pela pasta, utilitária, trilhas, MCP). Sem python3, a parte de paridade é pulada (as demais rodam).
// O Python de referência recebe UMA mudança mecânica: desempate determinístico (menor nome) no fallback (no original esse desempate muda a cada execução: PYTHONHASHSEED).
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { gerarGrafo, escreverGrafo, fmt0, melhorVizinho, planejarRefresh, aplicarRefresh, ehEscritor, assinatura, pyJson, pyStrip, pySplitlines, cpLen, cpSlice, cmp, readFm, globSkillMd, ID_ESCRITOR } from '../servidor/memoria/grafo_skills.mjs';
import { criarServicoMemoria } from '../servidor/memoria_servico.mjs';
import { FAMILIAS, RAMOS } from '../servidor/memoria/grafo_skills_tabelas.mjs';

process.env.PYTHONDONTWRITEBYTECODE = '1'; // o Python não grava __pycache__ nas fixtures
const AQUI = path.dirname(fileURLToPath(import.meta.url)), FIX = path.join(AQUI, 'fixtures');
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'd905-')));
const PY = spawnSync('python3', ['--version']).status === 0;
const lerFix = (n) => fs.readFileSync(path.join(FIX, n), 'utf8');
const refPy = () => { const o = lerFix('skills_codep_graph.py').replace(/\r\n/g, '\n'), a = '        for b, c in inter[a].items():\n            jac = c / (len(toks[a]) + len(toks[b]) - c)\n            if jac > best[0]:'; assert.equal(o.split(a).length, 2, 'a âncora do desempate mudou no .py de referência'); return o.replace(a, '        for b, c in sorted(inter[a].items()):\n            jac = c / (len(toks[a]) + len(toks[b]) - c)\n            if jac > best[0]:'); };

// ── um HOME de mentira ──────────────────────────────────────────────────────────────────────────────────────────────────────────
let serie = 0;
function casaDeMentira() {
  const casa = path.join(TMP, `c${++serie}`), idx = path.join(casa, '.claude', 'koema-index'), hub = path.join(casa, '.claude', 'koema-memory'); fs.mkdirSync(idx, { recursive: true }); fs.mkdirSync(hub, { recursive: true });
  const w = (rel, txt) => { const f = path.join(casa, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, txt); return f; };
  const A = 'Documents/Antigravity/KOEMA/.agent/skills';
  w(`${A}/agent-reach/SKILL.md`, '---\nname: agent-reach\ndescription: Busca na web e leitura de páginas; encadeia com market-research e graphify.\ncategory: Research\n---\n\n# Agent Reach\nUse com market-research e skills/graphify. 🚀 emoji no corpo.\n');
  w(`${A}/market-research/SKILL.md`, '---\nname: market-research\ndescription: >\n  Pesquisa de mercado com\n  fontes públicas e análise de concorrência.\n---\nCorpo que cita agent-reach e verification-before-completion.\n');
  w(`${A}/graphify/SKILL.md`, '---\r\nname: graphify\r\ndescription: "Transforma qualquer entrada em grafo de conhecimento"\r\ncategory: knowledge\r\n---\r\nCRLF no arquivo todo. Veja obsidian-vault e evidence-driven-problem-solving.\r\n');
  w(`${A}/evidence-driven-problem-solving/SKILL.md`, '---\ndescription: |\n  Resolver problema com evidência;\n  nada de palpite.\n---\nMétodo.\n');
  w(`${A}/verification-before-completion/SKILL.md`, '﻿---\ndescription: Verificar antes de concluir\n---\nBOM no começo (o Python mantém o BOM, então não é frontmatter).\n');
  w(`${A}/polars/SKILL.md`, '---\ndescription: DataFrames rápidos (utilitária)\ncategory: data\n---\nPolars.\n');
  w(`${A}/duckdb-pipeline-patterns/SKILL.md`, '---\ndescription: Pipelines com DuckDB\n---\nDuckDB e polars juntos.\n');
  w(`${A}/koema-matrix/SKILL.md`, '---\ndescription: Matriz de finanças\n---\nUsa financial-modeling.\n');
  w(`${A}/financial-modeling/SKILL.md`, '---\ndescription: Modelagem financeira com DCF, LBO e comparáveis para empresas fechadas e abertas, com premissas e cenários\n---\nModelo.\n');
  w(`${A}/.oculta/escondida/SKILL.md`, '---\ndescription: Esta skill está em pasta oculta: o glob do Python não entra\n---\nx\n');
  w(`${A}/Duplicada/SKILL.md`, '---\ndescription: Versão curta\n---\ncurto\n'); w(`${A}/duplicada/SKILL.md`, `---\ndescription: Versão longa com mais corpo\n---\n${'corpo longo '.repeat(40)}`);
  w(`${A}/acentuação-é/SKILL.md`, '---\ndescription: Skill com acento no nome da pasta e ççã no texto\n---\nNome com é.\n');
  w(`${A}/emoji-😀-skill/SKILL.md`, `---\ndescription: ${'😀'.repeat(130)}\n---\nDescrição com 130 emojis (conta por ponto de código, não por UTF-16).\n`);
  w(`${A}/aninhada/categoria-pai/outra-skill/SKILL.md`, '---\ndescription: Skill aninhada: a categoria vem da pasta de cima\n---\nx\n');
  w(`${A}/sem-descricao/SKILL.md`, '---\nname: sem-descricao\n---\n');
  w(`${A}/mesma-chave/SKILL.md`, 'sem frontmatter nenhum, só corpo com market-research.\n');
  w('.claude/skills/instalada-local/SKILL.md', '---\ndescription: Skill instalada local\ncategory: LOCAL\n---\nCorpo local.\n');
  // duplicata por caixa em que o CRLF muda quem tem o corpo maior (o Python lê em modo texto: CRLF vira \n antes de medir)
  const tA = '---\ndescription: Versão CRLF\n---\n' + 'x\n'.repeat(10); w(`${A}/CrlfDup/SKILL.md`, tA.replace(/\n/g, '\r\n'));
  w(`${A}/crlfdup/SKILL.md`, '---\ndescription: Versão LF\n---\n' + 'x'.repeat(cpLen(tA) - cpLen('---\ndescription: Versão LF\n---\n') + 3));
  // \b do Python é Unicode: "éfoo-bar" NÃO menciona foo-bar; o \b ASCII do JS mencionaria
  w(`${A}/foo-bar/SKILL.md`, '---\ndescription: Alvo da menção\n---\nx\n'); w(`${A}/usa-acento/SKILL.md`, '---\ndescription: Menciona com acento colado\n---\nVeja éfoo-bar e também foo-bar-baz.\n');
  // ordem por ponto de código: U+FF5E (BMP alto) vem ANTES de U+1F600 (astral); o sort padrão do JS inverte
  w(`${A}/ordem-～-a/SKILL.md`, '---\ndescription: Ordem BMP alto\n---\nx\n'); w(`${A}/ordem-😀-a/SKILL.md`, '---\ndescription: Ordem astral\n---\nx\n');
  // candidatos temáticos empatados (top-k e ordem do desempate) e par de mesmo prefixo com jaccard baixo (bônus de prefixo)
  for (const l of 'abcdefgh') w(`${A}/tema-${l}/SKILL.md`, '---\ndescription: Tema comum de prova para ordenação de candidatos temáticos alfa beta gama delta épsilon\n---\nx\n');
  const palavras = (pre, n) => Array.from({ length: n }, (_, i) => `${pre}${i}`).join(' ');
  w(`${A}/pfx-um/SKILL.md`, `---\ndescription: ${palavras('uma', 18)} compartilha1 compartilha2\n---\nx\n`); w(`${A}/pfx-dois/SKILL.md`, `---\ndescription: ${palavras('duas', 18)} compartilha1 compartilha2\n---\nx\n`);
  // nó isolado: muitos tokens, vizinhos com pouca sobreposição e SEM prefixo comum (cai no fallback)
  w(`${A}/cen-ter/SKILL.md`, `---\ndescription: ${palavras('cen', 28)} unico1 unico2\n---\nx\n`); w(`${A}/zed-n/SKILL.md`, `---\ndescription: unico1 ${palavras('zed', 28)}\n---\nx\n`); w(`${A}/abe-n/SKILL.md`, `---\ndescription: ${palavras('abe', 28)} unico2\n---\nx\n`);
  fs.writeFileSync(path.join(idx, 'koema_roots.json'), JSON.stringify({ roots: [{ path: 'Documents\\Antigravity\\KOEMA\\.agent\\skills', src: 'repo' }, { path: '.claude\\skills', src: 'local' }, { path: 'nao\\existe', src: 'x' }], exclude_substrings: ['node_modules', 'fixtures'] }));
  const trails = { 'I-NUMERO': ['financial-modeling', 'polars', 'passo-que-nao-existe'], 'II-CONSTRUIR': ['graphify', 'verification-before-completion'], 'III-COMUNICAR': ['market-research'], 'IV-INVESTIGAR': ['agent-reach', 'evidence-driven-problem-solving'], 'V-EVOLUIR': ['koema-matrix'] };
  const ents = Object.fromEntries(Object.keys(trails).map((b, i) => [b, { nome: `ENT${i}`, glosa: i % 2 ? 'glosa à vista' : '', funcao: i % 3 ? 'faz coisa' : '', recusa: i % 2 === 0 ? 'não faço isso' : '' }]));
  fs.writeFileSync(path.join(idx, 'koema_routing.json'), JSON.stringify({ trails, entities: ents, keystone: Object.fromEntries(Object.keys(trails).map((b) => [b, `keystone-${b}`])) }));
  fs.writeFileSync(path.join(idx, 'KOEMA_INDEX.tsv'), '#TYPE\tNAME\tSCOPE\tCATEGORY\tDESC\tPATH\nskill\tso-no-indice\tx\tcat\tSó existe no índice, sem corpo no disco\t/x\nskill\tgraphify\tx\tc\tduplicada do disco\t/y\nagent\tnao-skill\tx\tc\td\t/z\nskill\tcurta\tx\n');
  return { casa, idx, hub };
}
function rodaPython(casa, seed = '1') {
  const dir = path.join(casa, '.claude', 'koema-index'); fs.writeFileSync(path.join(dir, 'skills_codep_graph.py'), refPy());
  const r = spawnSync('python3', [path.join(dir, 'skills_codep_graph.py'), '--apply'], { env: { ...process.env, HOME: casa, USERPROFILE: casa, PYTHONHASHSEED: seed, PYTHONIOENCODING: 'utf-8' }, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout;
}
// Windows: o Python em modo texto grava CRLF; a comparação é do conteúdo, com fim de linha normalizado dos dois lados.
const semCR = (t) => (process.platform === 'win32' && typeof t === 'string' ? t.replace(/\r\n/g, '\n') : t);
const arvore = (raiz) => { const m = new Map(); const anda = (d, r0 = '') => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) anda(path.join(d, e.name), `${r0}${e.name}/`); else m.set(r0 + e.name, semCR(fs.readFileSync(path.join(d, e.name), 'utf8'))); } }; anda(raiz); return m; };

test('primitivas do Python: strip/isspace, splitlines, pontos de código, ordem por ponto de código, JSON com ", " e ": "', () => {
  assert.equal(pyStrip('\x1c\u00a0 x\u3000'), 'x', 'strip do Python tira \\x1c, NBSP e U+3000'); assert.equal(pyStrip('\ufeffx\ufeff'), '\ufeffx\ufeff', 'mas não o BOM (o trim do JS tiraria)'); assert.deepEqual(pySplitlines('a\r\nb\rc\x0bd e\n'), ['a', 'b', 'c', 'd', 'e']); assert.deepEqual(pySplitlines('a\n\nb'), ['a', '', 'b']);
  assert.equal(cpLen('a😀b'), 3); assert.equal(cpSlice('a😀b😀c', 3), 'a😀b'); assert.equal(cmp('￿', '😀'), -1, 'U+FFFF vem antes de U+1F600 (o sort padrão do JS erraria)'); assert.equal(['😀', '￿'].sort(cmp)[0], '￿');
  assert.equal(pyJson(new Map([['a', { x: 1, y: [true, null, 'é"\n'], z: [] }]])), '{"a": {"x": 1, "y": [true, null, "é\\"\\n"], "z": []}}'); assert.throws(() => pyJson(1.5));
});

test('readFm: bloco YAML (| e >), aspas, descrição de uma linha, \\s Unicode e $ só em "\\n"', () => {
  const m = readFm('---\ndescription: >\n  linha um\n  linha dois\ncategory: "Aspas"\n---\ncorpo');
  assert.equal(m.get('description'), 'linha um linha dois'); assert.equal(m.get('category'), 'Aspas');
  assert.equal(readFm('---\ndescription: simples \n---\nx').get('description'), 'simples'); assert.equal(readFm('sem frontmatter').size, 0); assert.equal(readFm('---\nx').size, 0, 'sem fecho não é frontmatter');
  assert.equal(readFm('---\ndescription: a b\n---\nx').get('description'), 'a b', 'U+2028 não quebra linha no regex do Python');
});

test('glob do Python: pré-ordem, pasta oculta nem entra nem desce, symlink de pasta é seguido, SKILL.md que é link quebrado conta (lexists)', () => {
  const r = path.join(TMP, 'g'); fs.mkdirSync(path.join(r, 'a', 'b'), { recursive: true }); fs.mkdirSync(path.join(r, '.h', 'c'), { recursive: true }); fs.mkdirSync(path.join(TMP, 'alvo-link', 'dentro'), { recursive: true });
  for (const f of ['SKILL.md', 'a/SKILL.md', 'a/b/SKILL.md', '.h/SKILL.md', '.h/c/SKILL.md']) fs.writeFileSync(path.join(r, f), 'x'); fs.writeFileSync(path.join(TMP, 'alvo-link', 'dentro', 'SKILL.md'), 'x'); fs.symlinkSync(path.join(TMP, 'alvo-link'), path.join(r, 'link'));
  fs.mkdirSync(path.join(r, 'quebrado')); fs.symlinkSync('/nao/existe', path.join(r, 'quebrado', 'SKILL.md'));
  const achou = [...globSkillMd(r)].map((p) => path.relative(r, p).split(path.sep).join('/')); assert.ok(achou.includes('SKILL.md') && achou.includes('a/SKILL.md') && achou.includes('a/b/SKILL.md') && achou.includes('link/dentro/SKILL.md') && achou.includes('quebrado/SKILL.md'), achou.join(','));
  assert.ok(!achou.some((p) => p.startsWith('.h')), 'pasta oculta ficou de fora'); assert.ok(achou.indexOf('a/SKILL.md') < achou.indexOf('a/b/SKILL.md'));
});

test('PARIDADE byte a byte com o Python (fixture com casos de borda), com duas sementes de hash', { skip: PY ? false : 'sem python3' }, () => {
  const { casa, hub } = casaDeMentira(); rodaPython(casa, '1'); const py1 = arvore(hub);
  const js = gerarGrafo({ casa }); assert.ok(js.resumo.skills >= 14, JSON.stringify(js.resumo)); assert.ok(js.avisos.some((a) => /existe/.test(a)), 'a raiz que não existe vira aviso');
  const jsMap = new Map([...js.arquivos]); assert.deepEqual([...jsMap.keys()].sort(), [...py1.keys()].sort(), 'mesmo conjunto de arquivos');
  for (const [rel, txt] of jsMap) assert.equal(semCR(txt), py1.get(rel), `diferença em ${rel}`);
  const outro = casaDeMentira(); rodaPython(outro.casa, '77'); for (const [rel, txt] of arvore(outro.hub)) assert.equal(semCR(jsMap.get(rel)), txt, `semente 77: ${rel}`);
  assert.ok([...jsMap.keys()].some((k) => k.includes('emoji')), 'a skill com emoji no nome da pasta existe (o safe() troca por ponto de código)');
});

test('PARIDADE em casos específicos: duplicata por caixa mantém a de corpo maior; BOM; CRLF; descrição com emoji cortada em 300 pontos de código', { skip: PY ? false : 'sem python3' }, () => {
  const { casa, hub } = casaDeMentira(); rodaPython(casa); const j = JSON.parse(fs.readFileSync(path.join(hub, 'skills_codep.json'), 'utf8')), g = gerarGrafo({ casa }), js = JSON.parse(g.arquivos.get('skills_codep.json'));
  assert.deepEqual(js, j); const nomes = Object.keys(j); assert.ok(nomes.includes('duplicada') !== nomes.includes('Duplicada'), 'só uma das duas por caixa'); assert.ok(nomes.includes('so-no-indice'), 'sobra do índice entra sem corpo');
  const nota = [...g.arquivos].find(([k]) => k.includes('emoji'))?.[1]; assert.ok(nota.includes('😀'.repeat(100)), 'a descrição de 130 emojis vai (até 300 pontos de código)'); assert.ok(!nota.includes('😀'.repeat(131)));
});

test('tabelas curadas = as do .py de referência (regeneradas agora): nada digitado à mão e nada fora de sincronia', { skip: PY ? false : 'sem python3' }, () => {
  const saida = path.join(TMP, 'tabelas.mjs'), { casa, idx } = casaDeMentira(); fs.copyFileSync(path.join(FIX, 'skills_codep_graph.py'), path.join(idx, 'skills_codep_graph.py')); const r = spawnSync('python3', [path.join(FIX, 'gera_tabelas.py'), path.join(idx, 'skills_codep_graph.py'), saida], { env: { ...process.env, HOME: casa }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout); assert.equal(semCR(fs.readFileSync(saida, 'utf8')), fs.readFileSync(path.join(AQUI, '..', 'servidor', 'memoria', 'grafo_skills_tabelas.mjs'), 'utf8'), 'rode gera_tabelas.py de novo: o .py mudou');
  assert.ok(FAMILIAS.length > 70 && RAMOS.length === 5);
});

test('trava de escritor (só o maquina-a) e assinatura igual à do Python (inclui meio indo para o par)', { skip: PY ? false : 'sem python3' }, () => {
  assert.equal(ehEscritor({ env: { KOEMA_HUB_WRITER: '1' } }), true); assert.equal(ehEscritor({ env: { KOEMA_HUB_WRITER: '0' } }), false);
  assert.equal(ehEscritor({ env: {}, lerMachineId: () => Buffer.from('abc-machine-id\n') }), false); assert.equal(ehEscritor({ env: {}, lerMachineId: () => { throw new Error('sem /etc/machine-id'); } }), false); assert.equal(ID_ESCRITOR.length, 16);
  const { casa } = casaDeMentira(); const A = path.join(casa, 'Documents', 'Antigravity', 'KOEMA', '.agent', 'skills');
  for (const [i, f] of [...globSkillMd(A)].entries()) { const t = 1_700_000_000 + i + (i % 2 ? 0.5 : 0.25); fs.utimesSync(f, t, t); }
  fs.copyFileSync(path.join(FIX, 'skills_graph_refresh.py'), path.join(casa, '.claude', 'koema-index', 'skills_graph_refresh.py'));
  const r2 = spawnSync('python3', ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); import skills_graph_refresh as r; print(r.signature())', path.join(casa, '.claude', 'koema-index')], { env: { ...process.env, HOME: casa, USERPROFILE: casa }, encoding: 'utf8' }); // Windows: Path.home() lê USERPROFILE
  assert.equal(r2.status, 0, r2.stderr); assert.equal(assinatura({ casa }), r2.stdout.trim(), 'a assinatura tem de bater com a do Python');
});

test('planejarRefresh nunca grava; não-escritor não gera; fresco não regera; aplicar troca as notas velhas e preserva o resto do hub', { skip: PY ? false : 'sem python3' }, () => {
  const { casa, hub, idx } = casaDeMentira(); fs.mkdirSync(path.join(hub, 'skills'), { recursive: true }); fs.writeFileSync(path.join(hub, 'skills', 'skill_velha.md'), 'velha'); fs.writeFileSync(path.join(hub, 'minha-nota.md'), 'nota da pessoa'); fs.writeFileSync(path.join(hub, 'skills', 'outra.txt'), 'não é skill_*.md');
  const antes = arvore(hub); const n = planejarRefresh({ casa, env: { KOEMA_HUB_WRITER: '0' } }); assert.equal(n.feito, false); assert.equal(n.motivo, 'nao_escritor'); assert.match(n.frase, /so no maquina-a/);
  const p = planejarRefresh({ casa, env: { KOEMA_HUB_WRITER: '1' } }); assert.equal(p.feito, true); assert.deepEqual([...arvore(hub)], [...antes], 'planejar não gravou nada'); assert.ok(!fs.existsSync(path.join(idx, '.skills_sig')));
  const r = aplicarRefresh({ plano: p }); assert.ok(r.arquivos > 10); assert.equal(fs.existsSync(path.join(hub, 'skills', 'skill_velha.md')), false); assert.equal(fs.readFileSync(path.join(hub, 'minha-nota.md'), 'utf8'), 'nota da pessoa'); assert.equal(fs.readFileSync(path.join(hub, 'skills', 'outra.txt'), 'utf8'), 'não é skill_*.md'); assert.equal(fs.readFileSync(path.join(idx, '.skills_sig'), 'utf8'), p.sig);
  const f = planejarRefresh({ casa, env: { KOEMA_HUB_WRITER: '1' } }); assert.equal(f.feito, false); assert.equal(f.motivo, 'fresco'); assert.match(f.frase, /fresh/); assert.equal(planejarRefresh({ casa, env: { KOEMA_HUB_WRITER: '1' }, forcar: true }).feito, true);
});

test('serviço da memória: motor js pede o cartão com o que vai gravar; sem escritor não pergunta nada; o .py continua o padrão', async () => {
  const { casa, hub } = casaDeMentira(), cartoes = []; const exige = (corpo, resumo) => { cartoes.push(resumo); if (!corpo.confirmado) { const e = new Error('confirme'); e.status = 428; throw e; } };
  const s = (env) => criarServicoMemoria({ hub, casa, env, roda: async () => ({ ok: true, saida: 'py', erro: '' }), exige });
  const nao = await s({ KOEMA_HUB_WRITER: '0' }).grafo({ motor: 'js' }); assert.equal(nao.feito, false); assert.equal(nao.motivo, 'nao_escritor'); assert.equal(cartoes.length, 0, 'sem escritor, nem cartão');
  await assert.rejects(() => s({ KOEMA_HUB_WRITER: '1' }).grafo({ motor: 'js' }), (e) => e.status === 428); assert.match(cartoes.at(-1), /gerador em Node \(D905\)/); assert.match(cartoes.at(-1), /sha [0-9a-f]{16}/); assert.equal(fs.existsSync(path.join(hub, 'skills_codep.json')), false, 'sem confirmar, nada gravado');
  const ok = await s({ KOEMA_HUB_WRITER: '1' }).grafo({ motor: 'js', confirmado: true }); assert.equal(ok.feito, true); assert.equal(ok.motor, 'js'); assert.ok(fs.existsSync(path.join(hub, 'skills_codep.json')));
  const py = await s({ KOEMA_HUB_WRITER: '1', KOEMA_GRAFO_SCRIPT: path.join(casa, '.claude', 'koema-index', 'skills_graph_refresh.py') }).grafo({}).catch((e) => e); assert.ok(py.status === 428 || py.script || py.feito === false, 'sem motor js o caminho antigo (.py) segue');
});

test('fmt0 = f"{x:.0f}" do Python (meio vai para o par) e o desempate do fallback é pelo menor nome, qualquer que seja a ordem de chegada', () => {
  assert.deepEqual([0.5, 1.5, 2.5, 3.5, 2.4, 2.6, 1700000000.5, 1700000001.5].map(fmt0), ['0', '2', '2', '4', '2', '3', '1700000000', '1700000002']);
  const tam = { 'a-z': 10, 'b-m': 10, 'c-a': 10 };
  for (const ordem of [['c-a', 'b-m', 'a-z'], ['a-z', 'b-m', 'c-a'], ['b-m', 'c-a', 'a-z']]) assert.equal(melhorVizinho(new Map(ordem.map((n) => [n, 2])), 10, (b) => tam[b])[1], 'a-z', `empate: o menor nome vence (chegada ${ordem})`);
  assert.equal(melhorVizinho(new Map([['a-z', 1], ['c-a', 3]]), 10, (b) => tam[b])[1], 'c-a', 'sem empate, o de maior jaccard vence'); assert.deepEqual(melhorVizinho(new Map(), 5, () => 1), [0.0, null]);
});

test('R1·alto1: escrita confinada ao hub: skills/ ou arquivo-alvo que é link recusa e NADA do destino do link é tocado; planejar já avisa (antes do cartão)', () => {
  const { casa, hub } = casaDeMentira(), fora = path.join(TMP, `fora${serie}`); fs.mkdirSync(fora); fs.writeFileSync(path.join(fora, 'skill_x.md'), 'VITIMA'); fs.symlinkSync(fora, path.join(hub, 'skills'));
  assert.throws(() => escreverGrafo({ hub, arquivos: new Map([['skills/skill_a.md', 'a']]) }), /link/); assert.equal(fs.readFileSync(path.join(fora, 'skill_x.md'), 'utf8'), 'VITIMA'); assert.deepEqual(fs.readdirSync(fora), ['skill_x.md']);
  const p = planejarRefresh({ casa, env: { KOEMA_HUB_WRITER: '1' } }); assert.equal(p.feito, false); assert.equal(p.motivo, 'destino_inseguro'); fs.unlinkSync(path.join(hub, 'skills'));
  const vit = path.join(TMP, `vit${serie}.json`); fs.writeFileSync(vit, 'NAO_MEXER'); fs.symlinkSync(vit, path.join(hub, 'skills_codep.json')); assert.throws(() => escreverGrafo({ hub, arquivos: new Map([['skills_codep.json', '{}']]) }), /link/); assert.equal(fs.readFileSync(vit, 'utf8'), 'NAO_MEXER');
  assert.equal(planejarRefresh({ casa, env: { KOEMA_HUB_WRITER: '1' } }).motivo, 'destino_inseguro');
});

test('R1·alto3: tudo ou nada: falha no meio da escrita deixa o hub como estava (notas velhas, sem temporário); escrita concorrente recusa; trava velha é refeita', () => {
  const { hub } = casaDeMentira(); fs.mkdirSync(path.join(hub, 'skills')); fs.writeFileSync(path.join(hub, 'skills', 'skill_velha.md'), 'velha'); fs.writeFileSync(path.join(hub, 'skills_codep.json'), '{"velho": 1}');
  let n = 0; const F = new Proxy(fs, { get: (t, k) => (k === 'writeFileSync' ? (p, ...r) => { if (String(p).endsWith('.tmp') && ++n === 3) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); return t.writeFileSync(p, ...r); } : t[k]) });
  const arq = new Map([['skills/skill_a.md', 'a'], ['skills/skill_b.md', 'b'], ['skills/skill_c.md', 'c'], ['skills_codep.json', '{}']]);
  assert.throws(() => escreverGrafo({ hub, arquivos: arq, fsx: F }), /ENOSPC/);
  assert.equal(fs.readFileSync(path.join(hub, 'skills', 'skill_velha.md'), 'utf8'), 'velha'); assert.equal(fs.readFileSync(path.join(hub, 'skills_codep.json'), 'utf8'), '{"velho": 1}'); assert.deepEqual(fs.readdirSync(path.join(hub, 'skills')), ['skill_velha.md']); assert.ok(!fs.existsSync(path.join(hub, '.grafo.lock')), 'a trava foi solta');
  fs.writeFileSync(path.join(hub, '.grafo.lock'), JSON.stringify({ t: Date.now() })); assert.throws(() => escreverGrafo({ hub, arquivos: arq }), /em andamento/); assert.equal(fs.readFileSync(path.join(hub, 'skills', 'skill_velha.md'), 'utf8'), 'velha');
  fs.writeFileSync(path.join(hub, 'skills', 'skill_a.md'), 'A ANTIGA'); fs.writeFileSync(path.join(hub, '.grafo.lock'), JSON.stringify({ t: Date.now() - 3_600_000 })); assert.equal(escreverGrafo({ hub, arquivos: arq }), 4); assert.equal(fs.readFileSync(path.join(hub, 'skills', 'skill_a.md'), 'utf8'), 'a', 'a nota nova substitui a antiga de mesmo nome (e não é apagada na limpeza)'); assert.deepEqual(fs.readdirSync(path.join(hub, 'skills')).sort(), ['skill_a.md', 'skill_b.md', 'skill_c.md']); assert.ok(!fs.existsSync(path.join(hub, '.grafo.lock')));
});

test('R1·médio4/5: o serviço repassa `forcar` e erro de escrita vira resposta (não 500); o caminho Python chama mesmo o `roda`', async () => {
  const { casa, hub, idx } = casaDeMentira(); fs.copyFileSync(path.join(FIX, 'skills_graph_refresh.py'), path.join(idx, 'skills_graph_refresh.py')); const exige = () => {}; let rodou = 0; const mk = (env, extra = {}) => criarServicoMemoria({ hub, casa, env, roda: async () => { rodou++; return { ok: true, saida: 'py', erro: '' }; }, exige, ...extra });
  const E = { KOEMA_HUB_WRITER: '1' }; const a = await mk(E).grafo({ motor: 'js' }); assert.equal(a.feito, true); const f = await mk(E).grafo({ motor: 'js' }); assert.equal(f.feito, false); assert.equal(f.motivo, 'fresco');
  const g = await mk(E).grafo({ motor: 'js', forcar: true }); assert.equal(g.feito, true, 'forcar regera mesmo com a assinatura igual');
  fs.rmSync(path.join(hub, 'skills'), { recursive: true }); const fora = path.join(TMP, `fora-s${serie}`); fs.mkdirSync(fora); fs.symlinkSync(fora, path.join(hub, 'skills')); const r = await mk(E).grafo({ motor: 'js', forcar: true }); assert.equal(r.feito, false); assert.equal(r.motivo, 'destino_inseguro'); assert.deepEqual(fs.readdirSync(fora), []);
  const py = await mk({ ...E, KOEMA_GRAFO_SCRIPT: path.join(casa, '.claude', 'koema-index', 'skills_graph_refresh.py') }).grafo({}); assert.equal(rodou, 1, 'sem motor js o gerador Python é chamado'); assert.equal(py.feito, true);
});

test('R1·alto1b: skills/ vira link DEPOIS dos temporários e antes dos renames: recusa, nada atravessa o link, temporários limpos', () => {
  const { hub } = casaDeMentira(), fora = path.join(TMP, `fora-b${serie}`); fs.mkdirSync(fora); fs.mkdirSync(path.join(hub, 'skills')); let k = 0;
  const F = new Proxy(fs, { get: (t, c) => (c === 'writeFileSync' ? (p, ...r) => { const x = t.writeFileSync(p, ...r); if (String(p).endsWith('.tmp') && ++k === 2) { t.renameSync(path.join(hub, 'skills'), path.join(hub, 'skills.real')); t.symlinkSync(fora, path.join(hub, 'skills')); } return x; } : t[c]) });
  assert.throws(() => escreverGrafo({ hub, arquivos: new Map([['skills/skill_a.md', 'a'], ['skills/skill_b.md', 'b'], ['skills_codep.json', '{}']]), fsx: F }), /link/); assert.deepEqual(fs.readdirSync(fora), [], 'nada foi escrito através do link');
});

test('R1·médio4: erro de escrita no serviço vira resposta dita (trava em andamento), com o hub como estava', async () => {
  const { casa, hub } = casaDeMentira(); fs.writeFileSync(path.join(hub, '.grafo.lock'), JSON.stringify({ t: Date.now() }));
  const r = await criarServicoMemoria({ hub, casa, env: { KOEMA_HUB_WRITER: '1' }, roda: async () => ({ ok: true }), exige: () => {} }).grafo({ motor: 'js' }); assert.equal(r.feito, false); assert.equal(r.motivo, 'em_andamento'); assert.match(r.frase, /NÃO foi regravado/); assert.ok(!fs.existsSync(path.join(hub, 'skills_codep.json')));
});

test('R2·alto1: falha no 2º rename restaura o que o 1º já tinha trocado (hub como estava) e a mensagem do serviço é verdadeira; falha ao gravar a assinatura é dita (grafo novo, assinatura velha)', { skip: process.platform === 'win32' && 'chmod 0o500 não nega escrita no Windows' }, async () => {
  const { casa, hub, idx } = casaDeMentira(); fs.mkdirSync(path.join(hub, 'skills')); fs.writeFileSync(path.join(hub, 'skills', 'skill_a.md'), 'A ANTIGA'); fs.writeFileSync(path.join(hub, 'skills_codep.json'), '{"velho": 1}');
  let n = 0; const F = new Proxy(fs, { get: (t, k) => (k === 'renameSync' ? (de, para) => { if (String(de).endsWith('.tmp') && ++n === 2) throw Object.assign(new Error('EIO: erro de E/S'), { code: 'EIO' }); return t.renameSync(de, para); } : t[k]) });
  const arq = new Map([['skills/skill_a.md', 'a nova'], ['skills/skill_b.md', 'b nova'], ['skills_codep.json', '{}']]);
  assert.throws(() => escreverGrafo({ hub, arquivos: arq, fsx: F }), /EIO/);
  assert.equal(fs.readFileSync(path.join(hub, 'skills', 'skill_a.md'), 'utf8'), 'A ANTIGA', 'o 1º arquivo trocado voltou'); assert.equal(fs.readFileSync(path.join(hub, 'skills_codep.json'), 'utf8'), '{"velho": 1}'); assert.equal(fs.existsSync(path.join(hub, 'skills', 'skill_b.md')), false);
  assert.deepEqual(fs.readdirSync(path.join(hub, 'skills')), ['skill_a.md'], 'sem temporário nem backup'); assert.ok(!fs.existsSync(path.join(hub, '.grafo.lock')));
  // assinatura: se não grava, o serviço diz que o grafo FOI regravado e a assinatura não
  fs.writeFileSync(path.join(idx, '.skills_sig'), 'velha'); fs.chmodSync(idx, 0o500);
  const r = await criarServicoMemoria({ hub, casa, env: { KOEMA_HUB_WRITER: '1' }, roda: async () => ({ ok: true }), exige: () => {} }).grafo({ motor: 'js', forcar: true }); fs.chmodSync(idx, 0o700);
  assert.equal(r.feito, true); assert.match(r.frase, /assinatura não foi gravada/); assert.ok(fs.existsSync(path.join(hub, 'skills_codep.json')));
});

test('R2·alto2: .skills_sig do ÍNDICE que é link: planejar recusa antes do cartão e nada atravessa o link; a assinatura é gravada por temporário+rename', () => {
  const { casa, idx, hub } = casaDeMentira(), vit = path.join(TMP, `vit-sig${serie}`); fs.writeFileSync(vit, 'NAO_MEXER'); fs.symlinkSync(vit, path.join(idx, '.skills_sig'));
  const p = planejarRefresh({ casa, env: { KOEMA_HUB_WRITER: '1' } }); assert.equal(p.feito, false); assert.equal(p.motivo, 'destino_inseguro'); assert.equal(fs.readFileSync(vit, 'utf8'), 'NAO_MEXER'); assert.ok(!fs.existsSync(path.join(hub, 'skills_codep.json')));
  fs.unlinkSync(path.join(idx, '.skills_sig')); const ok = planejarRefresh({ casa, env: { KOEMA_HUB_WRITER: '1' } }); aplicarRefresh({ plano: ok }); assert.equal(fs.readFileSync(path.join(idx, '.skills_sig'), 'utf8'), ok.sig); assert.deepEqual(fs.readdirSync(idx).filter((f) => f.endsWith('.tmp')), []);
});

test('R2·alto3: retomar trava vencida é exclusivo (só um vence); a trava que não é minha não é apagada no fim', () => {
  const { hub } = casaDeMentira(); fs.mkdirSync(path.join(hub, 'skills')); const arq = new Map([['skills/skill_a.md', 'a']]);
  fs.writeFileSync(path.join(hub, '.grafo.lock'), JSON.stringify({ token: 'velha', t: Date.now() - 3_600_000 }));
  const perde = new Proxy(fs, { get: (t, k) => (k === 'renameSync' ? (de, para) => { if (String(de).endsWith('.grafo.lock')) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return t.renameSync(de, para); } : t[k]) });
  assert.throws(() => escreverGrafo({ hub, arquivos: arq, fsx: perde }), /em andamento/); assert.equal(fs.existsSync(path.join(hub, 'skills', 'skill_a.md')), false, 'quem perdeu a retomada não escreveu');
  fs.unlinkSync(path.join(hub, '.grafo.lock'));
  const roubada = new Proxy(fs, { get: (t, k) => (k === 'renameSync' ? (de, para) => { if (String(de).endsWith('.tmp') && String(para).endsWith('skill_a.md')) t.writeFileSync(path.join(hub, '.grafo.lock'), JSON.stringify({ token: 'de-outro', t: Date.now() })); return t.renameSync(de, para); } : t[k]) });
  escreverGrafo({ hub, arquivos: arq, fsx: roubada }); assert.equal(JSON.parse(fs.readFileSync(path.join(hub, '.grafo.lock'), 'utf8')).token, 'de-outro', 'a trava de outro processo não foi apagada');
});

test('R2·médio5: descrição é cortada em exatamente 300 pontos de código (nem 299 nem 301)', () => {
  const { casa } = casaDeMentira(); const f = path.join(casa, 'Documents/Antigravity/KOEMA/.agent/skills/descricao-longa/SKILL.md'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `---\ndescription: ${'a'.repeat(250)}${'😀'.repeat(10)}${'b'.repeat(100)}\n---\nx\n`);
  const nota = [...gerarGrafo({ casa }).arquivos].find(([k]) => k === 'skills/skill_descricao-longa.md')[1]; const desc = nota.split('# skill: descricao-longa\n\n')[1].split('\n')[0]; assert.equal(cpLen(desc), 300); assert.ok(desc.endsWith('b'.repeat(40)) && !desc.endsWith('b'.repeat(41)));
});
