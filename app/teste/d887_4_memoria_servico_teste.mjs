// D887 · fatia 4 · a memória como serviço da Koema: fiar o hub (paridade com o obsidian_wire.py), achar/rodar o gerador do grafo, e as rotas pelo servidor real (ensaio, porta efêmera).
// Rodar: TMPDIR=$HOME/work/nav1_tmp node --test teste/d887_4_memoria_servico_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fiarHub, planejarNota, acharGrafo, refrescarGrafo, criarServicoMemoria } from '../servidor/memoria_servico.mjs';
import { clicaHttp } from './_confirmacao.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url)), DIST = [path.join(fileURLToPath(new URL('..', import.meta.url)), 'dist-web'), path.join(os.homedir(), 'work', 'koema_canvas_v2_onda20_junta', 'dist-web')].find((d) => fs.existsSync(path.join(d, 'index.html'))) ?? 'dist-web-ausente';
const T = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'd887-4-'));
process.on('exit', () => fs.rmSync(T, { recursive: true, force: true })); // não em `after`: o gancho raiz roda antes dos testes do servidor
const ESC = path.join(os.homedir(), '.claude', 'koema-index', 'obsidian_wire.py');
const NOTAS = {
  'episode_2026-11-01_a.md': '---\ntitle: a\n---\n\ncorpo a\n',
  'feedback_x.md': '---\ntype: Feedback\n---\ncorpo x\n',
  'sem_front.md': 'texto solto\nsem frontmatter\n',
  'ja_fiada.md': '---\ndate: 2026-10-10\ntags: [user]\n---\ncorpo\n',
  'HANDOFF_z.md': '---\nmodified: 2026-09-09\n---\nh\n',
  'hardware_1.md': '---\ntags: [meu]\n---\nhw\n',
  'aberto_sem_fecho.md': '---\nsem fecho nunca\n',
  'type_aspas.md': '---\ntype: "Meu Tipo!"\n---\nq\n',
};
const hubDe = (nome) => { const h = path.join(T, nome); fs.mkdirSync(h, { recursive: true }); for (const [n, c] of Object.entries(NOTAS)) { fs.writeFileSync(path.join(h, n), c); fs.utimesSync(path.join(h, n), new Date('2026-08-08T12:00:00'), new Date('2026-08-08T12:00:00')); } return h; };
const le = (h) => Object.fromEntries(fs.readdirSync(h).filter((f) => f.endsWith('.md')).map((f) => [f, fs.readFileSync(path.join(h, f), 'utf8')]));

test('fiarHub: prévia não escreve; aplicar acrescenta date/tags só no topo, preserva o corpo, e a 2ª passada não muda nada', () => {
  const h = hubDe('a'), antes = le(h);
  const p = fiarHub({ hub: h }); assert.equal(p.aplicado, false); assert.deepEqual(le(h), antes, 'a prévia escreveu');
  assert.equal(p.total, 7); assert.ok(!p.notas.some((n) => n.nome === 'ja_fiada.md'));
  const f = fiarHub({ hub: h, aplicar: true }); assert.equal(f.total, 7);
  const dep = le(h); assert.match(dep['episode_2026-11-01_a.md'], /^---\ndate: 2026-11-01\ntags: \[episode\]\ntitle: a\n---\n\ncorpo a\n$/);
  assert.equal(dep['ja_fiada.md'], antes['ja_fiada.md']);
  assert.equal(fiarHub({ hub: h, aplicar: true }).total, 0); assert.deepEqual(le(h), dep);
  assert.deepEqual(fs.readdirSync(h).filter((f2) => f2.startsWith('.koema-fiar-')), [], 'sobrou temporário');
});

test('paridade: o resultado byte a byte é o do obsidian_wire.py de verdade (mesmo hub, HOME fictício)', { skip: fs.existsSync(ESC) ? false : 'obsidian_wire.py ausente neste computador' }, () => {
  const h = hubDe('js'), casa = path.join(T, 'casa-py'), hubPy = path.join(casa, '.claude', 'koema-memory'); fs.mkdirSync(path.dirname(hubPy), { recursive: true }); fs.cpSync(h, hubPy, { recursive: true, preserveTimestamps: true });
  const r = spawnSync('python3', [ESC, '--apply'], { env: { ...process.env, HOME: casa }, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr);
  fiarHub({ hub: h, aplicar: true }); assert.deepEqual(le(h), le(hubPy));
});

test('fiarHub: link simbólico, pasta .md, nota gigante e não-.md ficam de fora; modo do arquivo é mantido; hub ausente não quebra', () => {
  const h = hubDe('b'); const fora = path.join(T, 'fora.md'); fs.writeFileSync(fora, 'alheio\n');
  fs.symlinkSync(fora, path.join(h, 'link.md')); fs.mkdirSync(path.join(h, 'pasta.md')); fs.writeFileSync(path.join(h, 'grande.md'), 'x'.repeat(2 * 1024 * 1024 + 1)); fs.writeFileSync(path.join(h, 'nota.txt'), 'sem');
  fs.chmodSync(path.join(h, 'feedback_x.md'), 0o640);
  const f = fiarHub({ hub: h, aplicar: true }); assert.equal(f.ignoradas.simbolico, 1); assert.equal(f.ignoradas.grande, 1);
  assert.equal(fs.readFileSync(fora, 'utf8'), 'alheio\n', 'escreveu através do link'); assert.equal(fs.readFileSync(path.join(h, 'nota.txt'), 'utf8'), 'sem');
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(h, 'feedback_x.md')).mode & 0o777, 0o640); // Windows: sem bits de modo POSIX
  assert.equal(fiarHub({ hub: path.join(T, 'nao-existe') }).existe, false);
});

test('fiarHub: nota trocada entre a leitura e a gravação NÃO é sobrescrita (conta como "mudou")', () => {
  const h = hubDe('d'), alvo = path.join(h, 'sem_front.md'); let feito = false;
  const f = fiarHub({ hub: h, aplicar: true, _antesDeGravar: (arq) => { if (arq === alvo && !feito) { feito = true; fs.writeFileSync(alvo, 'outra pessoa escreveu isto\n'); } } });
  assert.equal(f.ignoradas.mudou, 1); assert.equal(fs.readFileSync(alvo, 'utf8'), 'outra pessoa escreveu isto\n'); assert.equal(f.total, 6);
});

test('planejarNota: data pelo nome > modified: > mtime; etiqueta type: > prefixo > note', () => {
  assert.deepEqual(planejarNota('episode_2026-01-02_q.md', '---\nmodified: 2025-01-01\n---\n', 0).data, '2026-01-02');
  assert.equal(planejarNota('x.md', '---\nmodified: 2025-01-01\n---\n', 0).data, '2025-01-01');
  assert.equal(planejarNota('x.md', 'oi', new Date('2026-03-04T12:00:00').getTime()).data, '2026-03-04');
  assert.equal(planejarNota('x.md', '---\ntype: User\n---\n', 0).tag, 'user'); assert.equal(planejarNota('session_a.md', 'oi', 0).tag, 'timeline'); assert.equal(planejarNota('x.md', 'oi', 0).tag, 'note');
  assert.equal(planejarNota('x.md', '---\ndate: 2026-01-01\n---\n', 0), null);
});

test('acharGrafo: ambiente absoluto > ~/.koema/bin > ~/.claude/koema-index > nada; ambiente inexistente não cai para outro', () => {
  const casa = '/c', ex = (...ok) => (p) => ok.includes(p), novo = path.join('/c', '.koema/bin/skills_graph_refresh.py'), velho = path.join('/c', '.claude/koema-index/skills_graph_refresh.py');
  assert.deepEqual(acharGrafo({ casa, env: { KOEMA_GRAFO_SCRIPT: '/x/g.py' }, existe: ex('/x/g.py', novo) }), { script: path.normalize('/x/g.py'), origem: 'ambiente' });
  assert.equal(acharGrafo({ casa, env: { KOEMA_GRAFO_SCRIPT: '/x/g.py' }, existe: ex(novo) }), null);
  assert.equal(acharGrafo({ casa, env: { KOEMA_GRAFO_SCRIPT: 'relativo.py' }, existe: ex(novo) }).origem, 'koema');
  assert.equal(acharGrafo({ casa, env: {}, existe: ex(novo, velho) }).origem, 'koema'); assert.equal(acharGrafo({ casa, env: {}, existe: ex(velho) }).origem, 'legado'); assert.equal(acharGrafo({ casa, env: {}, existe: ex() }), null);
});

test('refrescarGrafo: roda o script sem shell, devolve saída cortada e sem segredo; sem script não roda; falha é falha', async () => {
  const chamadas = [], roda = async (c, a, o) => { chamadas.push([c, a, o]); return { ok: true, saida: `ok sk-${'a'.repeat(30)} ${'z'.repeat(5000)}`, erro: '' }; };
  const limpa = (s) => s.replace(/sk-\w+/g, 'sk-•••');
  const r = await refrescarGrafo({ casa: '/c', env: {}, existe: (p) => p.endsWith(path.join('/.koema/bin/skills_graph_refresh.py')), roda, limpa });
  assert.equal(r.feito, true); assert.equal(chamadas.length, 1); assert.deepEqual(chamadas[0].slice(0, 2), ['python3', [path.join('/c', '.koema/bin/skills_graph_refresh.py')]]); assert.ok(r.saida.length <= 2000 && !/sk-a/.test(r.saida));
  const s = await refrescarGrafo({ casa: '/c', env: {}, existe: () => false, roda }); assert.equal(s.motivo, 'sem_script'); assert.equal(chamadas.length, 1);
  const f = await refrescarGrafo({ casa: '/c', env: { KOEMA_PYTHON: '/u/py' }, existe: () => true, roda: async () => ({ ok: false, saida: '', erro: 'quebrou' }) }); assert.equal(f.feito, false); assert.equal(f.erro, 'quebrou');
});

test('serviço: fiar exige confirmação (nada escrito antes); com a confirmação do mesmo texto escreve; grafo sem script não pede confirmação nem roda', async () => {
  const h = hubDe('c'), antes = le(h), rodou = []; let pedido = null;
  const exige = (c, resumo) => { if (c?.confirmacao !== `ok:${resumo}`) { pedido = resumo; throw Object.assign(new Error('428'), { status: 428 }); } };
  const sv = criarServicoMemoria({ hub: h, casa: '/c', env: {}, existe: () => false, roda: async (...a) => { rodou.push(a); return { ok: true }; }, exige });
  assert.throws(() => sv.fiar({}), { status: 428 }); assert.deepEqual(le(h), antes); assert.match(pedido, /7 nota\(s\)/);
  assert.throws(() => sv.fiar({ confirmacao: 'ok:outro texto' }), { status: 428 }); assert.deepEqual(le(h), antes);
  assert.equal(sv.fiar({ confirmacao: `ok:${pedido}` }).total, 7);
  assert.equal(sv.fiar({}).total, 0, 'sem nada a fiar não pede confirmação');
  assert.equal((await sv.grafo({})).motivo, 'sem_script'); assert.equal(rodou.length, 0);
  const comScript = criarServicoMemoria({ hub: h, casa: '/c', env: { KOEMA_GRAFO_SCRIPT: '/x/g.py' }, existe: () => true, roda: async (...a) => { rodou.push(a); return { ok: true, saida: 'feito' }; }, exige });
  await assert.rejects(() => comScript.grafo({}), { status: 428 }); assert.equal(rodou.length, 0, 'rodou o gerador antes de confirmar');
  assert.equal((await comScript.grafo({ confirmacao: `ok:${pedido}` })).feito, true); assert.equal(rodou.length, 1);
  assert.equal(sv.estado().a_fiar, 0);
});

// ── R1 do Codex (altos/médios), cada um reproduzido antes de corrigir ──────────────────────────────────────────
test('R1·alto1: nota trocada DEPOIS da última checagem e ANTES do rename não é sobrescrita', () => {
  const h = hubDe('r1a'), alvo = path.join(h, 'sem_front.md'); let feito = false;
  const f = fiarHub({ hub: h, aplicar: true, _antesDeRenomear: (arq) => { if (arq === alvo && !feito) { feito = true; fs.writeFileSync(alvo, 'editada no último instante\n'); } } });
  assert.equal(fs.readFileSync(alvo, 'utf8'), 'editada no último instante\n'); assert.equal(f.ignoradas.mudou, 1);
  assert.deepEqual(fs.readdirSync(h).filter((x) => x.startsWith('.koema-fiar-')), [], 'sobrou temporário');
});

test('R1·alto2: nota regular trocada por link simbólico entre a checagem e a leitura NÃO é lida através do link', () => {
  const h = hubDe('r1b'), alvo = path.join(h, 'sem_front.md'), fora = path.join(T, 'segredo_fora.md'); fs.writeFileSync(fora, 'conteudo-de-fora modified: 1999-09-09\n'); let feito = false;
  const f = fiarHub({ hub: h, _antesDeLer: (arq) => { if (arq === alvo && !feito) { feito = true; fs.rmSync(alvo); fs.symlinkSync(fora, alvo); } } });
  assert.ok(!f.notas.some((n) => n.nome === 'sem_front.md'), 'a prévia derivou dados do arquivo de fora'); assert.equal(f.ignoradas.simbolico, 1);
});

test('R1·alto2b: o teto vale para o que foi LIDO (nota que cresce depois da checagem não é lida inteira)', () => {
  const h = hubDe('r1c'), alvo = path.join(h, 'sem_front.md'); let feito = false;
  const f = fiarHub({ hub: h, _antesDeLer: (arq) => { if (arq === alvo && !feito) { feito = true; fs.writeFileSync(alvo, 'x'.repeat(2 * 1024 * 1024 + 10)); } } });
  assert.ok(!f.notas.some((n) => n.nome === 'sem_front.md')); assert.equal(f.ignoradas.grande, 1);
});

test('R1·médio4: "---" dentro de um valor não encerra o frontmatter; "---" colado ao texto não é frontmatter', () => {
  const a = planejarNota('n.md', '---\ntitle: a---b\ndate: 2026-01-01\ntags: [x]\n---\ncorpo\n', 0); assert.equal(a, null, 'duplicaria date/tags');
  const b = planejarNota('n.md', '---\ntitle: a---b\n---\ncorpo\n', 0); assert.match(b.novo, /^---\ndate: \d{4}-\d{2}-\d{2}\ntags: \[note\]\ntitle: a---b\n---\ncorpo\n$/);
  const c = planejarNota('n.md', '---solto na primeira linha\ncorpo\n', 0); assert.match(c.novo, /^---\ndate: \d{4}-\d{2}-\d{2}\ntags: \[note\]\n---\n\n---solto na primeira linha\ncorpo\n$/);
  const d = planejarNota('n.md', '---\r\ntitle: x\r\n---\r\ncorpo\r\n', 0); assert.match(d.novo, /^---\ndate: \d{4}-\d{2}-\d{2}\ntags: \[note\]\r\ntitle: x\r\n---\r\ncorpo\r\n$/);
});

test('R1·baixo5: o gerador roda com teto de 120 s', async () => {
  const chamadas = []; await refrescarGrafo({ casa: '/c', env: {}, existe: () => true, roda: async (c, a, o) => { chamadas.push(o); return { ok: true, saida: '' }; } }); assert.equal(chamadas[0].timeout, 120000);
});

// ── R2 do Codex (3 altos, 2 médios), cada um reproduzido antes de corrigir ─────────────────────────────────────
test('R2·alto1: o gerador confirmado é o MESMO que roda (não busca de novo entre a confirmação e a execução)', async () => {
  const rodou = []; let consultas = 0; const exige = () => {};
  const existe = (p) => { if (p.endsWith(path.join('/.koema/bin/skills_graph_refresh.py'))) return ++consultas === 1; return p.endsWith(path.join('/.claude/koema-index/skills_graph_refresh.py')); }; // o da Koema some depois da 1ª busca
  const sv = criarServicoMemoria({ hub: hubDe('r2a'), casa: '/c', env: {}, existe, roda: async (c, a) => { rodou.push(a[0]); return { ok: true, saida: '' }; }, exige });
  await sv.grafo({}); assert.deepEqual(rodou, [path.join('/c', '.koema/bin/skills_graph_refresh.py')], 'rodou outro gerador que não o confirmado');
  const rodou2 = []; let n2 = 0; const sv2 = criarServicoMemoria({ hub: hubDe('r2a2'), casa: '/c', env: {}, existe: (p) => p.endsWith(path.join('/.koema/bin/skills_graph_refresh.py')) && ++n2 > 1, roda: async (c, a) => { rodou2.push(a[0]); return { ok: true }; }, exige: () => { throw Object.assign(new Error('428'), { status: 428 }); } });
  assert.equal((await sv2.grafo({})).motivo, 'sem_script'); assert.equal(rodou2.length, 0, 'gerador que apareceu depois rodou sem confirmação');
});

test('R2·alto2: edição de MESMO tamanho com mtime restaurado antes da última checagem também é detectada (compara o conteúdo)', () => {
  const h = hubDe('r2b'), alvo = path.join(h, 'sem_front.md'), orig = fs.readFileSync(alvo), t0 = fs.statSync(alvo).mtime; let feito = false;
  const f = fiarHub({ hub: h, aplicar: true, _antesDeRenomear: (arq) => { if (arq === alvo && !feito) { feito = true; const m = Buffer.from(orig); m[0] = m[0] === 0x58 ? 0x59 : 0x58; fs.writeFileSync(alvo, m); fs.utimesSync(alvo, t0, t0); } } });
  assert.equal(f.ignoradas.mudou, 1); assert.ok(!fs.readFileSync(alvo, 'utf8').startsWith('---\n'), 'sobrescreveu a edição');
});

test('R2·alto3: nota trocada por FIFO entre a checagem e a abertura NÃO trava o servidor (abre sem bloquear)', () => {
  const h = hubDe('r2c'), alvo = path.join(h, 'sem_front.md'); const mod = new URL('../servidor/memoria_servico.mjs', import.meta.url).href;
  const cod = `import fs from 'node:fs'; import { spawnSync } from 'node:child_process'; import { fiarHub } from ${JSON.stringify(mod)};
    const a = ${JSON.stringify(alvo)}; const r = fiarHub({ hub: ${JSON.stringify(h)}, _antesDeLer: (x) => { if (x === a) { fs.rmSync(a); spawnSync('mkfifo', [a]); } } }); console.log(JSON.stringify(r.ignoradas));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', cod], { encoding: 'utf8', timeout: 8000 });
  assert.equal(r.error?.code, undefined, 'travou na abertura do FIFO (ETIMEDOUT)'); assert.equal(r.status, 0, r.stderr); assert.ok(JSON.parse(r.stdout).ilegivel >= 1);
});

test('R2·médio4: nota que não é UTF-8 mantém os bytes originais (só acrescenta linhas)', () => {
  const h = hubDe('r2d'), alvo = path.join(h, 'latin.md'), corpo = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]); fs.writeFileSync(alvo, Buffer.concat([Buffer.from('---\ntitle: t\n---\n'), corpo]));
  fiarHub({ hub: h, aplicar: true }); const dep = fs.readFileSync(alvo); assert.ok(dep.subarray(dep.length - corpo.length).equals(corpo), 'o byte 0xE9 foi trocado por U+FFFD'); assert.match(dep.toString('latin1'), /^---\ndate: \d{4}-\d{2}-\d{2}\ntags: \[note\]\ntitle: t\n---\n/);
  const sem = path.join(h, 'latin_sem.md'); fs.writeFileSync(sem, corpo); fiarHub({ hub: h, aplicar: true }); assert.ok(fs.readFileSync(sem).subarray(-corpo.length).equals(corpo));
});

test('R2·médio5: hub que some depois da confirmação NÃO vira "Fiadas 0 nota(s)" com feito:true', () => {
  const h = hubDe('r2e'); const sv = criarServicoMemoria({ hub: h, casa: '/c', env: {}, existe: () => false, roda: async () => ({ ok: true }), exige: () => fs.rmSync(h, { recursive: true, force: true }) });
  const r = sv.fiar({}); assert.equal(r.feito, false); assert.equal(r.motivo, 'sem_hub');
});

// ── pelo servidor real (candidato, porta efêmera, dados e hub fictícios) ─────────────────────────────────────────
const DADOS = path.join(T, 'dados'), HUBSRV = hubDe('srv'), MARCA = path.join(T, 'grafo_rodou'), GERA = path.join(T, 'gerador.py');
fs.writeFileSync(GERA, `import sys\nopen(${JSON.stringify(MARCA)}, "w").write("rodou")\nprint("grafo falso ok")\n`);
const porta = await new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); }), ORIGEM = `http://127.0.0.1:${porta}`;
const srv = spawn(process.execPath, [path.join(RAIZ, 'servidor', 'koema-ui.mjs')], { env: { ...process.env, KOEMA_UI_DADOS: DADOS, KOEMA_UI_HUB: HUBSRV, KOEMA_UI_GRAFO_ENSAIO: GERA, KOEMA_UI_DIST: DIST, KOEMA_UI_PORT: String(porta), KOEMA_UI_SEM_GPU: '1', KOEMA_UI_SO_LEITURA: '0' }, stdio: 'ignore' });
after(() => { srv.kill('SIGKILL'); });
srv.unref(); process.on('exit', () => srv.kill('SIGKILL')); // CI: se o servidor não abrir, o assert falha e o processo sai, em vez de o filho prender o teste para sempre
let token = null; for (let i = 0; i < 200 && !token; i++) { try { const h = await (await fetch(ORIGEM)).text(); token = /koema-token" content="([^"]+)/.exec(h)?.[1] ?? null; } catch { await new Promise((r) => setTimeout(r, 50)); } }
assert.ok(token, 'o servidor não abriu');
const chama = async (metodo, rota, corpo) => { const r = await fetch(`${ORIGEM}${rota}`, { method: metodo, headers: { 'x-koema-token': token, origin: ORIGEM, ...(corpo ? { 'content-type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined }); return { status: r.status, dado: await r.json().catch(() => ({})) }; };
const posta = (rota, corpo) => chama('POST', rota, corpo);

test('servidor: estado é leitura; fiar → 428 → confirmação → escreve só no hub do candidato; grafo roda o gerador só depois de confirmar', async () => {
  const antes = le(HUBSRV);
  const est = await chama('GET', '/api/k/o2/memoria/servico'); assert.equal(est.status, 200); assert.equal(est.dado.hub, HUBSRV); assert.equal(est.dado.a_fiar, 7); assert.equal(est.dado.grafo.origem, 'ambiente'); assert.deepEqual(le(HUBSRV), antes);
  const a = await posta('/api/k/o2/memoria/fiar', {}); assert.equal(a.status, 428, JSON.stringify(a.dado)); assert.deepEqual(le(HUBSRV), antes, 'escreveu antes de confirmar');
  const f = await posta('/api/k/o2/memoria/fiar', { confirmacao: await clicaHttp(posta, a.dado) }); assert.equal(f.status, 200, JSON.stringify(f.dado)); assert.equal(f.dado.total, 7);
  assert.match(le(HUBSRV)['sem_front.md'], /^---\ndate: \d{4}-\d{2}-\d{2}\ntags: \[note\]\n---\n\ntexto solto/);
  assert.ok(!fs.existsSync(MARCA)); const g0 = await posta('/api/k/o2/memoria/grafo', {}); assert.equal(g0.status, 428); assert.ok(!fs.existsSync(MARCA), 'rodou antes de confirmar');
  const g = await posta('/api/k/o2/memoria/grafo', { confirmacao: await clicaHttp(posta, g0.dado) }); assert.equal(g.status, 200, JSON.stringify(g.dado)); assert.equal(g.dado.feito, true); assert.match(g.dado.saida, /grafo falso ok/); assert.ok(fs.existsSync(MARCA));
  assert.equal((await chama('GET', '/api/k/o2/memoria/servico')).dado.a_fiar, 0);
});

test('servidor em ensaio sem KOEMA_GRAFO_SCRIPT: o gerador da casa REAL não é visto (casa fictícia)', async () => {
  const porta2 = await new Promise((ok) => { const x = net.createServer(); x.listen(0, '127.0.0.1', () => { const q = x.address().port; x.close(() => ok(q)); }); }), O2 = `http://127.0.0.1:${porta2}`;
  const env = { ...process.env, KOEMA_GRAFO_SCRIPT: path.join(os.homedir(), '.claude', 'koema-index', 'skills_graph_refresh.py') }; // herdada, apontando para o gerador REAL: o ensaio não pode usá-la
  const s2 = spawn(process.execPath, [path.join(RAIZ, 'servidor', 'koema-ui.mjs')], { env: { ...env, KOEMA_UI_DADOS: path.join(T, 'dados2'), KOEMA_UI_HUB: hubDe('srv2'), KOEMA_UI_DIST: DIST, KOEMA_UI_PORT: String(porta2), KOEMA_UI_SEM_GPU: '1', KOEMA_UI_SO_LEITURA: '0' }, stdio: 'ignore' });
  try {
    let tk = null; for (let i = 0; i < 200 && !tk; i++) { try { tk = /koema-token" content="([^"]+)/.exec(await (await fetch(O2)).text())?.[1] ?? null; } catch { await new Promise((r) => setTimeout(r, 50)); } }
    assert.ok(tk, 'o 2º servidor não abriu');
    const r = await fetch(`${O2}/api/k/o2/memoria/servico`, { headers: { 'x-koema-token': tk, origin: O2 } }); assert.equal(r.status, 200); assert.equal((await r.json()).grafo, null);
  } finally { s2.kill('SIGKILL'); }
});
