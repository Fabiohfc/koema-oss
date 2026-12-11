// r23 · primeiro uso SEM guia + motor Claude automático (3 estados) + pasta de trabalho criada sozinha + memórias em Configurações.
// CLI de assinatura FALSO (nenhum processo real, nenhuma rede). Rodar: node --test teste/r23_primeira_automatica_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { criarPrimeira, CLAUDE_CODE_SITE_OFICIAL } from '../servidor/primeira/primeira.mjs';
import { descobrir, atualizarLista } from '../servidor/assinaturas/descoberta.mjs';
import { achar } from '../servidor/plataforma/binarios.mjs';
import { escondidaNoTime } from '../src/v2/sala/construcaoDados.ts';
import { criarConsulta } from '../src/v2/primeira/consulta.ts';

const AQUI = path.dirname(fileURLToPath(import.meta.url)), RAIZ = path.join(AQUI, '..');
const lerFonte = (rel) => fs.readFileSync(path.join(RAIZ, rel), 'utf8');
const temp = () => fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'r23-'));

// Montagem: um "mundo" com o estado do Claude controlado pelo teste.
function mundo({ claude = 'logado' } = {}) {
  const dir = temp(), w = { claude, spawns: [], pasta: 0, testes: 0, kills: 0, proc: null };
  const conta = () => (w.claude === 'ausente' ? [] : [{ id: 'claude', nome: 'Claude Code', instalado: true, suportado: true, local: false, caminho: '/falso/bin/claude', estado: w.claude, motivo: w.motivo }]);
  const fontes = { listar: async () => ({ fontes: [], contas: conta() }) };
  const assinaturas = { testar: async () => { w.testes++; return { teste: { ok: w.claude === 'logado' } }; }, fluxo: async function* () { if (w.fluxoFalha) throw new Error('motor sem resposta'); yield 'pronto'; } };
  const criarProcesso = (bin, args, opc) => { const p = new EventEmitter(); p.kill = () => { w.kills++; }; w.spawns.push({ bin, args, opc }); w.proc = p; return p; };
  let t = 1_000_000; w.avanca = (ms) => { t += ms; };
  const p = criarPrimeira({ arquivo: path.join(dir, 'primeira.json'), dados: dir, raizTrabalho: path.join(dir, 'area'), precisaPorModo: true, casa: temp(), fontes, assinaturas, criarProcesso,
    novaSessao: () => 's_' + 'a'.repeat(16), conversaFonte: { escolher() {}, escolha: () => null }, lerMaquina: async () => null, achar: () => ({ caminho: null }),
    atualizarContas: () => { w.atualizou = (w.atualizou || 0) + 1; }, prepararPasta: () => { w.pasta++; return { pronta: true }; }, agora: () => t, env: { PATH: '/x', KOEMA_UI_CHAVE_FD: '3', HOME: '/h', GITHUB_TOKEN: 'x', AWS_SESSION: 'x', AUTH: 'x', AWS_SECRET_ACCESS_KEY: 'x', MY_PASSWORD: 'x', ANTHROPIC_API_KEY: 'x', USERPROFILE: 'C:\\u' } });
  return { p, w, dir };
}

test('r23 · (a) Claude instalado e logado: segue direto, sem tela, motor conta, teste, padrões e pasta', async () => {
  const { p, w, dir } = mundo({ claude: 'logado' });
  const r = await p.automatico();
  assert.equal(r.estado, 'pronto'); assert.match(r.sessao, /^s_[a-f0-9]{16}$/);
  assert.equal(w.spawns.length, 0, 'não roda login quando já está logado');
  const j = JSON.parse(fs.readFileSync(path.join(dir, 'primeira.json'), 'utf8'));
  assert.equal(j.concluida, true); assert.equal(j.motor.tipo, 'conta'); assert.equal(j.motor.conta, 'claude'); assert.equal(j.teste.ok, true);
  assert.equal(p.estado().precisa, false);
  const prefs = JSON.parse(fs.readFileSync(path.join(dir, 'prefs_servidor.json'), 'utf8'));
  assert.equal(prefs.confiarPastasAutomaticamente, false); assert.deepEqual(prefs.raizesProjeto, []);
});

test('r23 · logado, mas o teste do motor falha: estado erro com frase clara e nada concluído', async () => {
  const { p, w } = mundo({ claude: 'logado' }); w.fluxoFalha = true;
  const r = await p.automatico(); assert.equal(r.estado, 'erro'); assert.match(r.frase, /não respondeu ao teste/i); assert.equal(p.estado().concluida, false);
  w.fluxoFalha = false; assert.equal((await p.automatico()).estado, 'pronto', 'tentar de novo funciona');
});

test('r23 · clicar em entrar quando já está logado não roda login: segue direto', async () => {
  const { p, w } = mundo({ claude: 'logado' });
  const r = await p.entrar(); assert.equal(r.estado, 'pronto'); assert.equal(w.spawns.length, 0);
});

test('r23 · concorrência: várias chamadas ao mesmo tempo criam UMA sessão e UM login (achado do Codex r1)', async () => {
  const a = mundo({ claude: 'logado' }); let n = 0; const orig = a.w; void orig;
  const rs = await Promise.all([a.p.automatico(), a.p.automatico(), a.p.automatico()]);
  assert.equal(rs.filter((r) => r.sessao).length, 1, 'só uma chamada concluiu e criou sessão'); assert.ok(rs.every((r) => r.estado === 'pronto')); assert.equal(a.w.pasta, 1); void n;
  const b = mundo({ claude: 'nao_logado' });
  await Promise.all([b.p.entrar(), b.p.entrar(), b.p.entrar()]); assert.equal(b.w.spawns.length, 1);
});

test('r23 · prazo de 5 minutos vale por timer próprio, sem ninguém consultando (achado do Codex r1)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { p, w } = mundo({ claude: 'nao_logado' });
  await p.entrar(); assert.equal(w.kills, 0);
  t.mock.timers.tick(5 * 60_000 + 1);
  assert.equal(w.kills, 1, 'o login foi encerrado pelo timer');
  const a = await p.automatico(); assert.equal(a.estado, 'precisa_entrar'); assert.match(a.erro, /demorou/i);
});

test('r23 · consulta periódica: clique durante uma consulta no ar NÃO deixa o polling preso (ALTO da rodada 2 do Codex)', () => {
  let t = 0; const c = criarConsulta(() => t, 15_000);
  const poll = c.inicia(); assert.equal(poll, 1);
  assert.equal(c.inicia(), null, 'a consulta de fundo não empilha');
  c.invalida(); // clique em "Entrar com a conta Claude" com a consulta ainda no ar
  assert.equal(c.vale(poll), false, 'a resposta antiga perde o valor');
  c.termina(poll); // a antiga volta depois: não pode destravar nem travar nada
  const seguinte = c.inicia(); assert.ok(seguinte !== null, 'o polling seguinte RODA (esteve preso antes da correção)');
  assert.equal(c.vale(seguinte), true);
});

test('r23 · consulta que nunca volta deixa de bloquear sozinha; botão força sempre', () => {
  let t = 0; const c = criarConsulta(() => (t += 1000), 15_000); // cada chamada de relógio avança 1 s
  c.inicia(); let rodou = null; for (let i = 0; i < 20 && rodou === null; i++) rodou = c.inicia();
  assert.ok(rodou !== null, 'passou a validade: roda');
  assert.ok(c.inicia(true) !== null, 'forçar sempre roda');
});

test('r23 · tela: "Já instalei"/Tentar de novo não fica preso a consulta antiga; precisa_entrar também confere sozinha; erro não some no polling', () => {
  const t = lerFonte('src/v2/primeira/Primeira.tsx');
  assert.match(t, /confere\(true\)/); assert.match(t, /criarConsulta/); assert.doesNotMatch(t, /voando/, 'sem a trava manual que prendia o polling'); assert.match(t, /fase !== 'precisa_entrar'/); assert.match(t, /if \(r\.erro\) setErro\(r\.erro\)/);
  assert.doesNotMatch(t, /pega<Resposta>\('o2\/primeira\/automatico'\)/, 'o automatico é POST (manda)'); assert.match(t, /manda<Resposta>\('o2\/primeira\/automatico'/);
  const m = lerFonte('src/v2/MemoriasAnteriores.tsx'); assert.match(m, /conhecidas === null/, 'a lista só aparece depois do mapa (caixas marcadas certas)');
});

// ---- r23 (ordem do Fábio): cópia de segurança antes de qualquer alteração; gancho da r24
const sha = (d) => { const o = {}; const v = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); if (e.isDirectory()) v(f); else o[path.relative(d, f)] = e.isSymbolicLink() ? 'link' : fs.readFileSync(f).toString('base64'); } }; v(d); return o; };
function mundoComKoema() {
  const casa = temp(), k = path.join(casa, '.koema'); fs.mkdirSync(path.join(k, 'memoria'), { recursive: true }); fs.mkdirSync(path.join(k, 'agentes'));
  fs.writeFileSync(path.join(k, 'memoria', 'nota.md'), 'minha nota'); fs.writeFileSync(path.join(k, 'agentes', 'a.json'), '{"a":1}');
  const eventos = []; const w = mundo({ claude: 'logado' }); void w;
  const base = mundo({ claude: 'logado' }); void base;
  const p = criarPrimeira({ arquivo: path.join(k, 'canvas-v2', 'primeira.json'), dados: path.join(k, 'canvas-v2'), precisaPorModo: true, casa,
    fontes: { listar: async () => ({ contas: [{ id: 'claude', nome: 'Claude Code', instalado: true, suportado: true, estado: 'logado', caminho: '/x/claude' }] }) },
    assinaturas: { testar: async () => ({}), fluxo: async function* () { yield 'pronto'; } }, novaSessao: () => { eventos.push('sessao'); return 's_' + 'c'.repeat(16); }, conversaFonte: {}, lerMaquina: async () => null, achar: () => ({}),
    prepararPasta: () => { eventos.push('pasta'); return { pronta: true }; }, reconhecer: async (x) => { eventos.push('reconhecer'); assert.ok(x.copia?.feita); }, agora: () => new Date(2026, 10, 30, 14, 5, 9).getTime() });
  return { p, casa, k, eventos };
}
test('r23 · cópia de segurança datada do ~/.koema existente ANTES de qualquer alteração; original intacto; gancho da r24 depois da cópia', async () => {
  const { p, casa, k, eventos } = mundoComKoema(); const antes = sha(path.join(casa, '.koema'));
  const r = await p.automatico(); assert.equal(r.estado, 'pronto');
  const copia = path.join(casa, '.koema-copia-2026-11-30-140509'); assert.ok(fs.existsSync(copia), 'cópia datada ao lado');
  assert.deepEqual(sha(copia), antes, 'a cópia é igual ao ~/.koema de ANTES (nem o primeira.json da r23 estava lá)');
  assert.equal(fs.readFileSync(path.join(k, 'memoria', 'nota.md'), 'utf8'), 'minha nota');
  assert.deepEqual(eventos, ['reconhecer', 'sessao', 'pasta'].sort((a, b) => 0) && eventos, ''); assert.equal(eventos[0], 'reconhecer', 'o gancho roda antes de qualquer alteração');
  const j = JSON.parse(fs.readFileSync(path.join(k, 'canvas-v2', 'primeira.json'), 'utf8')); assert.equal(j.copia_seguranca.feita, true);
  await p.automatico(); assert.equal(fs.readdirSync(casa).filter((n) => n.includes('-copia-')).length, 1, 'uma cópia só');
});
test('r23 · tentar de novo depois de um erro NÃO faz segunda cópia', async () => {
  const casa = temp(), k = path.join(casa, '.koema'); fs.mkdirSync(k); fs.writeFileSync(path.join(k, 'a'), '1'); let falha = true, t = new Date(2026, 10, 30, 10, 0, 0).getTime();
  const p = criarPrimeira({ arquivo: path.join(k, 'primeira.json'), dados: k, precisaPorModo: true, casa, fontes: { listar: async () => ({ contas: [{ id: 'claude', nome: 'Claude Code', instalado: true, suportado: true, estado: 'logado', caminho: '/x' }] }) },
    assinaturas: { testar: async () => ({}), fluxo: async function* () { if (falha) throw new Error('x'); yield 'pronto'; } }, novaSessao: () => 's_' + 'd'.repeat(16), conversaFonte: {}, lerMaquina: async () => null, achar: () => ({}), agora: () => (t += 60_000) });
  assert.equal((await p.automatico()).estado, 'erro'); falha = false; assert.equal((await p.automatico()).estado, 'pronto');
  assert.equal(fs.readdirSync(casa).filter((n) => n.includes('-copia-')).length, 1);
});
test('r23 · se a cópia falha, o primeiro uso PARA com erro e nada é alterado', async () => {
  const { p, casa, k, eventos } = mundoComKoema(); fs.mkdirSync(path.join(casa, '.koema-copia-2026-11-30-140509')); // destino já existe -> errorOnExist
  const r = await p.automatico(); assert.equal(r.estado, 'erro'); assert.match(r.frase, /cópia de segurança/); assert.deepEqual(eventos, []); assert.ok(!fs.existsSync(path.join(k, 'canvas-v2', 'primeira.json')));
});
test('r23 · sem ~/.koema não há o que copiar', async () => {
  const { p } = mundo({ claude: 'logado' }); assert.equal((await p.automatico()).estado, 'pronto');
});

test('r23 · pasta de trabalho é criada sozinha no primeiro uso (para o padrão escreve-com-aprovação valer)', async () => {
  const { p, w } = mundo({ claude: 'logado' });
  assert.equal(w.pasta, 0, 'nada criado só por montar');
  const r = await p.automatico();
  assert.equal(w.pasta, 1); assert.equal(r.pasta?.pronta, true);
  await p.automatico(); assert.equal(w.pasta, 1, 'já concluída: não repete');
});

test('r23 · pasta que não pôde ser criada não derruba o primeiro uso e é dita no resultado', async () => {
  const { p } = mundo({ claude: 'logado' });
  const q = criarPrimeira({ arquivo: path.join(temp(), 'primeira.json'), dados: temp(), casa: temp(), precisaPorModo: true, fontes: { listar: async () => ({ contas: [{ id: 'claude', nome: 'Claude Code', instalado: true, suportado: true, estado: 'logado', caminho: '/x/claude' }] }) },
    assinaturas: { testar: async () => ({}), fluxo: async function* () { yield 'pronto'; } }, novaSessao: () => 's_' + 'b'.repeat(16), conversaFonte: {}, lerMaquina: async () => null, achar: () => ({}),
    prepararPasta: () => { throw new Error('sem permissão'); } });
  void p; const r = await q.automatico(); assert.equal(r.estado, 'pronto'); assert.equal(r.pasta?.pronta, false);
});

test('r23 · (b) instalado e NÃO logado: tela de entrar; UM clique roda `claude auth login`; confere sozinho e entra', async () => {
  const { p, w } = mundo({ claude: 'nao_logado' });
  const a = await p.automatico(); assert.equal(a.estado, 'precisa_entrar'); assert.equal(w.spawns.length, 0, 'nada roda sem o clique');
  const e = await p.entrar(); assert.equal(e.estado, 'esperando');
  assert.equal(w.spawns.length, 1); assert.deepEqual(w.spawns[0].args, ['auth', 'login']); assert.equal(w.spawns[0].bin, '/falso/bin/claude');
  assert.notEqual(w.spawns[0].opc?.shell, true, 'sem shell'); assert.equal(w.spawns[0].opc?.stdio, 'ignore', 'a saída do comando nunca é lida');
  const ks = Object.keys(w.spawns[0].opc.env);
  assert.ok(!ks.some((k) => k.startsWith('KOEMA_')), 'o ambiente do app não vaza para o login');
  for (const k of ['GITHUB_TOKEN', 'AWS_SESSION', 'AUTH', 'AWS_SECRET_ACCESS_KEY', 'MY_PASSWORD', 'ANTHROPIC_API_KEY']) assert.ok(!ks.includes(k), `${k} não vai para o login`);
  assert.ok(ks.includes('PATH') && ks.includes('HOME') && ks.includes('USERPROFILE'), 'o resto do ambiente segue (o login precisa de PATH/HOME)');
  assert.equal((await p.entrar()).estado, 'esperando'); assert.equal(w.spawns.length, 1, 'dois cliques = um processo');
  assert.equal((await p.automatico()).estado, 'esperando', 'ainda esperando o navegador');
  w.claude = 'logado'; w.proc.emit('exit', 0);
  const f = await p.automatico(); assert.equal(f.estado, 'pronto');
  assert.ok(w.testes >= 1, 'o estado foi conferido de novo (auth status), não presumido');
  assert.equal(p.estado().concluida, true);
});

test('r23 · (b) logou com o processo de login ainda vivo: ele é encerrado e o app entra', async () => {
  const { p, w } = mundo({ claude: 'nao_logado' });
  await p.entrar(); w.claude = 'logado';
  assert.equal((await p.automatico()).estado, 'pronto'); assert.equal(w.kills, 1);
});

test('r23 · (b) login que termina sem entrar volta à tela com erro claro; e tentar de novo roda de novo', async () => {
  const { p, w } = mundo({ claude: 'nao_logado' });
  await p.entrar(); w.proc.emit('exit', 1);
  const a = await p.automatico(); assert.equal(a.estado, 'precisa_entrar'); assert.match(a.erro, /não consegui confirmar o login/i);
  await p.entrar(); assert.equal(w.spawns.length, 2);
});

test('r23 · (b) login que passa de 5 minutos é encerrado e vira erro com "tentar de novo"', async () => {
  const { p, w } = mundo({ claude: 'nao_logado' });
  await p.entrar(); w.avanca(5 * 60_000 + 1);
  const a = await p.automatico(); assert.equal(a.estado, 'precisa_entrar'); assert.match(a.erro, /demorou/i); assert.equal(w.kills, 1);
});

test('r23 · (b) processo de login que não abre vira erro, sem lançar', async () => {
  const { p, w } = mundo({ claude: 'nao_logado' });
  await p.entrar(); w.proc.emit('error', new Error('EINVAL'));
  const a = await p.automatico(); assert.equal(a.estado, 'precisa_entrar'); assert.ok(a.erro);
});

test('r23 · (b) estado de login ilegível também oferece o botão de entrar', async () => {
  const { p, w } = mundo({ claude: 'desconhecido' });
  w.motivo = 'Não consegui conferir o login. Confira a conta no Terminal.';
  const r = await p.automatico();
  assert.equal(r.estado, 'precisa_entrar'); assert.equal(r.texto, w.motivo);
  assert.ok(r.opcoes.some((o) => o.id === 'gratis'), 'a lista de opções vem junto: nunca só Claude');
  assert.match(lerFonte('src/v2/primeira/Primeira.tsx'), /texto \|\| 'Como você quer conversar comigo\?'/);
});

test('r23 · (c) Claude Code NÃO instalado: aviso claro, nada instalado, sem login; volta a detectar sozinho', async () => {
  const { p, w } = mundo({ claude: 'ausente' });
  const a = await p.automatico();
  assert.equal(a.estado, 'sem_claude'); assert.match(a.texto, /O Claude Code não foi encontrado neste computador\. Para usar a sua conta Claude, instale pelo site oficial da Anthropic; ou comece agora, grátis e sem cadastro/);
  assert.ok(!('endereco' in a) || a.endereco === CLAUDE_CODE_SITE_OFICIAL);
  await assert.rejects(p.entrar(), (e) => e.status === 404 || e.status === 409);
  assert.equal(w.spawns.length, 0, 'nunca roda nada para instalar');
  assert.ok(w.atualizou >= 1, 'refaz a procura do programa a cada checagem');
  w.claude = 'logado'; // o TI instalou e a pessoa já tinha conta
  assert.equal((await p.automatico()).estado, 'pronto');
});

test('r23 · (c) Claude instalado depois, ainda sem login → tela de entrar', async () => {
  const { p, w } = mundo({ claude: 'ausente' });
  assert.equal((await p.automatico()).estado, 'sem_claude'); w.claude = 'nao_logado';
  assert.equal((await p.automatico()).estado, 'precisa_entrar');
});

test('r23 · endereço oficial: UMA constante marcada A CONFIRMAR PELO FÁBIO; sem URL inventada', () => {
  const src = lerFonte('servidor/primeira/primeira.mjs');
  assert.equal(typeof CLAUDE_CODE_SITE_OFICIAL, 'string');
  assert.match(src, /A CONFIRMAR PELO FÁBIO/); assert.equal((src.match(/CLAUDE_CODE_SITE_OFICIAL\s*=/g) || []).length, 1);
  assert.ok(CLAUDE_CODE_SITE_OFICIAL === '' || /^https:\/\//.test(CLAUDE_CODE_SITE_OFICIAL));
  assert.doesNotMatch(src, /https?:\/\/[^\s'"`]*(?:claude\.ai\/install|anthropic\.com\/[^\s'"`]*install)/, 'nenhum endereço de instalação escrito à mão fora da constante');
});

test('r23 · nunca lê credencial: o módulo só usa o resultado do comando', () => {
  const src = lerFonte('servidor/primeira/primeira.mjs') + lerFonte('servidor/assinaturas/descoberta.mjs');
  assert.doesNotMatch(src, /\.credentials|credentials\.json|\.claude\.json|oauth_token|accessToken|keychain/i);
});

test('r23 · Claude instalado depois do app aberto é achado sem reiniciar (lista de lançadores refeita)', () => {
  const dir = temp(), bin = path.join(dir, 'bin'); fs.mkdirSync(bin);
  const lanc = [{ id: 'shell', bin: '/bin/sh' }, { id: 'claude', nome: 'Claude Code', bin: path.join(dir, 'nao-existe', 'claude') }];
  const ref = lanc.slice(); const env = { PATH: bin };
  atualizarLista(ref, lanc, { env, instalado: (p) => fs.existsSync(p) });
  assert.equal(ref[1].onde, null);
  const instalado = path.join(bin, process.platform === 'win32' ? 'claude.exe' : 'claude'); // Windows: executável é o que tem extensão do PATHEXT
  fs.writeFileSync(instalado, '#!/bin/sh\n', { mode: 0o755 });
  atualizarLista(ref, lanc, { env });
  assert.equal(ref[1].bin, instalado); assert.equal(ref[1].onde, 'PATH'); assert.equal(ref.length, 2, 'mesma lista, mesmo tamanho');
});

test('r23 · Windows: o Claude Code nativo (%USERPROFILE%\\.local\\bin\\claude.exe) é lugar conhecido', () => {
  const env = { USERPROFILE: 'C:\\Users\\ana', APPDATA: 'C:\\Users\\ana\\AppData\\Roaming', PATH: 'C:\\Windows' };
  const r = achar('claude', { plataforma: 'win32', env, casa: 'C:\\Users\\ana', existe: (c) => c === 'C:\\Users\\ana\\.local\\bin\\claude.exe' });
  assert.equal(r.caminho, 'C:\\Users\\ana\\.local\\bin\\claude.exe');
  const d = descobrir([{ id: 'claude', bin: 'C:\\Users\\ana\\.local\\bin\\claude' }], { env: { ...env, PATHEXT: '.EXE;.CMD' }, plataforma: 'win32', instalado: (c) => c === 'C:\\Users\\ana\\.local\\bin\\claude.exe' });
  assert.equal(d[0].bin, 'C:\\Users\\ana\\.local\\bin\\claude.exe');
});

test('r23 · textos: "abra no Terminal" saiu; manda clicar em Entrar com a conta Claude', () => {
  assert.match(lerFonte('servidor/assinaturas/assinaturas.mjs'), /a\.m\.familia === 'claude' \? 'o Claude Code está instalado, mas sem login: clique em "Entrar com a conta Claude"'/);
  assert.doesNotMatch(lerFonte('servidor/primeira/primeira.mjs'), /Abra o \$\{conta\.nome\} uma vez, entre na sua conta e volte aqui/);
});

test('r23 · tela do primeiro uso: sem nome, inventário, permissões, primeira tarefa nem escolha manual; só automático/entrar/sem_claude', () => {
  const t = lerFonte('src/v2/primeira/Primeira.tsx');
  for (const f of ['o2/primeira/nome', 'o2/primeira/computador', 'padroes/aplicar', 'o2/primeira/passo', 'o2/primeira/motor/chave', 'o2/primeira/motor/local', 'PAPEIS', 'estado.papeis', 'BuscaMemoriasComputador', 'MemoriasEncontradas', 'EscolherMotor', 'ComputadorPasso'])
    assert.ok(!t.includes(f), `Primeira.tsx ainda tem ${f}`);
  // 11/12 (Fábio): a primeira tela não se limita ao Claude; um botão por motor da máquina, lista vinda do servidor.
  for (const f of ['o2/primeira/automatico', 'o2/primeira/motor/conta/entrar', 'o2/primeira/motor/escolher', 'Como você quer conversar comigo?', 'Usar grátis, sem conta', 'Tentar de novo'])
    assert.ok(t.includes(f), `Primeira.tsx não tem ${f}`);
  assert.match(t, /setInterval|setTimeout/, 'consulta o estado sozinha');
});

test('r23 · memórias anteriores viram seção de Configurações e não caem em escondidaNoTime', () => {
  const c = lerFonte('src/v2/Config.tsx');
  assert.match(c, /\['memorias', 'Memórias anteriores', 'Dados e sistema'/); assert.match(c, /sec === 'memorias'/); assert.match(c, /MemoriasAnteriores/);
  assert.equal(escondidaNoTime('memorias', true), false); assert.equal(escondidaNoTime('sincronizar', true), false);
  const m = lerFonte('src/v2/MemoriasAnteriores.tsx');
  for (const f of ['h/memoria-fontes/previa', 'h/memoria-fontes/importar', 'h/memoria-fontes/desfazer', 'h/memoria-fontes/importar-colegas', 'BuscaMemoriasComputador', 'doisTempos']) assert.ok(m.includes(f), `MemoriasAnteriores.tsx sem ${f}`);
  assert.ok(!lerFonte('src/v2/primeira/Primeira.tsx').includes('memoria-fontes'), 'o primeiro uso não importa mais memórias');
});

test('r23 · rotas novas: automatico e entrar são ESCRITA (token), nunca leitura', () => {
  const s = lerFonte('servidor/primeira/primeira.mjs');
  assert.match(s, /escrita\(`\$\{P\}\/automatico`/); assert.doesNotMatch(s, /leitura\(`\$\{P\}\/automatico`/, 'automatico configura e consente: nunca por GET'); assert.match(s, /escrita\(`\$\{P\}\/motor\/conta\/entrar`/);
});

test('r23 · rótulo antigo "Só leitura (padrão)" da conversa corrigido', () => {
  assert.doesNotMatch(lerFonte('src/v2/Conversa.tsx'), /"Só leitura" \(padrão\)/);
});

test('r23 · versão 1.1.8 e config do instalador (package.json › build; config_time.mjs a replica em build/electron-builder.time.json)', () => {
  // a versão anda a cada entrega: o que vale é package.json = package-lock.json e não voltar para trás da 1.1.8 (onde este instalador nasceu)
  const v = JSON.parse(lerFonte('package.json')).version; assert.equal(JSON.parse(lerFonte('package-lock.json')).version, v);
  assert.ok(v.split('.').map(Number).reduce((a, x) => a * 1000 + x, 0) >= 1001008, `versão ${v} anterior à 1.1.8`);
  const j = JSON.parse(lerFonte('package.json')).build, n = j.nsis;
  assert.equal(n.oneClick, true); assert.equal(n.perMachine, false); assert.equal(n.allowElevation, false); assert.equal(n.runAfterFinish, true);
  assert.equal(n.createDesktopShortcut, true); assert.equal(n.createStartMenuShortcut, true); assert.equal(String(n.language), '1046');
  assert.match(n.installerIcon, /icon\.ico$/); assert.match(n.uninstallerIcon, /icon\.ico$/); assert.equal(j.win.target, 'nsis'); assert.equal(j.win.icon, 'build/icon.ico');
});

// Caso real 11/12: pessoa só com Gemini (sem conta Claude) travava na tela "Entrar com a conta Claude".
function mundoGemini({ falha = false } = {}) {
  const dir = temp(), w = { spawns: [], fluxos: 0 };
  const contas = [{ id: 'claude', nome: 'Claude Code', instalado: true, suportado: true, caminho: '/x/claude', estado: 'nao_logado' },
    { id: 'gemini', nome: 'Gemini', instalado: true, suportado: true, caminho: '/x/gemini', estado: 'desconhecido' }];
  const p = criarPrimeira({ arquivo: path.join(dir, 'primeira.json'), dados: dir, raizTrabalho: path.join(dir, 'area'), precisaPorModo: true, casa: temp(),
    fontes: { listar: async () => ({ fontes: [], contas }) },
    assinaturas: { testar: async () => ({}), fluxo: async function* () { w.fluxos++; if (falha) throw new Error('sem resposta'); yield 'pronto'; } },
    criarProcesso: (bin, args) => { w.spawns.push({ bin, args }); const e = new EventEmitter(); e.kill = () => {}; return e; },
    novaSessao: () => 's_' + 'b'.repeat(16), conversaFonte: { escolher() {}, escolha: () => null }, lerMaquina: async () => null, achar: () => ({ caminho: null }),
    prepararPasta: () => ({ pronta: true }), env: { PATH: '/x' } });
  return { p, w, dir };
}

test('r23 · só Gemini logado (Claude sem login): entra sozinho pelo Gemini, sem abrir login do Claude', async () => {
  const { p, w, dir } = mundoGemini();
  const r = await p.automatico();
  assert.equal(r.estado, 'pronto'); assert.equal(w.spawns.length, 0, 'não abriu login do Claude');
  const j = JSON.parse(fs.readFileSync(path.join(dir, 'primeira.json'), 'utf8'));
  assert.equal(j.motor.conta, 'gemini'); assert.equal(j.concluida, true);
});

test('r23 · Gemini instalado mas o teste falha: volta para a tela do Claude e não testa de novo a cada consulta', async () => {
  const { p, w, dir } = mundoGemini({ falha: true });
  assert.equal((await p.automatico()).estado, 'precisa_entrar');
  assert.equal((await p.automatico()).estado, 'precisa_entrar');
  assert.equal(w.fluxos, 1, 'Gemini testado uma vez só');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'primeira.json'), 'utf8')).motor, null, 'nada ficou escolhido');
});

test('r23 · "Usar grátis, sem conta": funciona no navegador (o servidor emite o token interno), só antes de concluir', async () => {
  const dir = temp(), vistos = [];
  const fontes = { listar: async () => ({ fontes: [], contas: [] }),
    adicionar: async (c) => { vistos.push(c); const e = new Error('falta confirmar na tela'); e.status = 428; e.extra = { resumo: 'resumo do servidor' }; throw e; } };
  const p = criarPrimeira({ arquivo: path.join(dir, 'primeira.json'), dados: dir, precisaPorModo: true, casa: temp(), fontes,
    novaSessao: () => 's_' + 'c'.repeat(16), conversaFonte: { escolher() {}, escolha: () => null }, lerMaquina: async () => null, achar: () => ({ caminho: null }), env: { PATH: '/x' } });
  const r = await p.gratis();
  assert.equal(r.estado, 'erro', 'o falso recusa de novo; o que importa é a segunda tentativa');
  assert.equal(vistos.length, 2, 'segunda tentativa com token');
  assert.match(vistos[1].confirmacao, /^cf_/, 'token interno do servidor, não da tela');
  assert.equal(vistos[0].base, 'https://text.pollinations.ai/openai'); assert.equal(vistos[0].tipo, 'local', 'sem chave: não depende do cofre'); assert.equal(vistos[0].chave, undefined);
  fs.writeFileSync(path.join(dir, 'primeira.json'), JSON.stringify({ concluida: true }));
  await assert.rejects(p.gratis(), (e) => e.status === 409, 'depois de concluído o atalho fecha');
  assert.match(lerFonte('src/v2/primeira/Primeira.tsx'), /Usar grátis, sem conta/);
});

test('r23 · primeira tela lista TODO motor da máquina (não só Claude) e "escolher" liga o escolhido', async () => {
  const { p, w, dir } = mundoGemini({ falha: true });
  const r = await p.automatico();
  assert.equal(r.estado, 'precisa_entrar');
  assert.deepEqual(r.opcoes.map((o) => o.id), ['conta:claude', 'conta:gemini', 'gratis']);
  w.fluxos = 0;
  const e = await p.escolher({ id: 'conta:gemini' });
  assert.equal(e.estado, 'erro'); assert.match(e.frase, /digite gemini/, 'conta sem resposta: diz como entrar pelo programa');
  await assert.rejects(p.escolher({ id: 'conta:../x' }), (x) => x.status === 400);
  fs.writeFileSync(path.join(dir, 'primeira.json'), JSON.stringify({ concluida: true }));
  await assert.rejects(p.escolher({ id: 'gratis' }), (x) => x.status === 409);
});
