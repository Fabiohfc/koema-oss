// Onda 18g (P1-3) · painel git do Repositório de ponta a ponta pela HTTP REAL da ponte (antes: GET 404 e POST 405, a rota nem era
// encaminhada). Repositório de ensaio: status, ramos, log, diff e commit; push para remoto local é recusado (onda 18i).
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { sobe } from './_servidor_vivo.mjs';

test('18g P1-3: git/consultar e git/acao respondem pela ponte; commit com confirmação; push para remoto local recusado', { timeout: 60e3 }, async () => {
  const p = await sobe({ ensaio: true });
  try {
    const repo = path.join(p.casa, 'work', 'repo_ensaio'), remoto = path.join(p.base, 'remoto.git');
    const g = (...a) => execFileSync('git', a, { cwd: repo, env: { ...process.env, HOME: p.casa, GIT_CONFIG_NOSYSTEM: '1' } }).toString();
    fs.mkdirSync(repo, { recursive: true }); execFileSync('git', ['init', '-q', '--bare', remoto]);
    g('init', '-q', '-b', 'principal'); g('config', 'user.email', 'ensaio@local'); g('config', 'user.name', 'Ensaio');
    fs.writeFileSync(path.join(repo, 'a.txt'), 'um\n'); g('add', '-A'); g('commit', '-qm', 'primeiro'); g('remote', 'add', 'origin', `file://${remoto}`);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'um\ndois\n');
    const q = (opcao, mais = '') => p.pede('GET', `/api/k/git/consultar?raiz=${encodeURIComponent(repo)}&opcao=${opcao}${mais}`);
    const st = await q('status'); assert.equal(st.status, 200); assert.match(st.dado.texto, /branch\.head principal/); assert.match(st.dado.texto, /a\.txt/);
    const br = await q('branches'); assert.equal(br.dado.atual, 'principal'); assert.ok(br.dado.itens.length >= 1);
    const lg = await q('log', '&n=5'); assert.equal(lg.dado.itens.length, 1); assert.match(JSON.stringify(lg.dado.itens[0]), /primeiro/);
    const df = await q('diff'); assert.match(df.dado.texto, /\+dois/);
    // commit: 1º pedido devolve precisaConfirmar + pedido; o diálogo abre e libera (no ensaio, por HTTP); o 2º grava
    const acao = async (acao, corpo) => {
      const a = await p.pede('POST', '/api/k/git/acao', { raiz: repo, acao, corpo }); assert.equal(a.status, 200); assert.equal(a.dado.precisaConfirmar, true, JSON.stringify(a.dado));
      assert.equal((await p.pede('POST', '/api/k/o2/confirmar/abrir', { pedido: a.dado.pedido })).status, 200);
      const l = await p.pede('POST', '/api/k/o2/confirmar/liberar', { pedido: a.dado.pedido }); assert.equal(l.status, 200);
      return p.pede('POST', '/api/k/git/acao', { raiz: repo, acao, corpo, confirmacao: l.dado.token });
    };
    const c = await acao('commit', { mensagem: 'segundo pelo painel' }); assert.equal(c.dado.ok, true, JSON.stringify(c.dado));
    assert.match(g('log', '-1', '--pretty=%s'), /segundo pelo painel/);
    fs.writeFileSync(path.join(repo, 'b.txt'), 'novo\n'); // onda 18i: sem mudança o commit é recusado antes (400 "nada para commitar")
    const sem = await p.pede('POST', '/api/k/git/acao', { raiz: repo, acao: 'commit', corpo: { mensagem: 'x' }, confirmacao: 'cf_' + 'b'.repeat(48) });
    assert.equal(sem.status, 428, 'token inventado não grava');
    // onda 18i (P1-1b): remoto local (file://, caminho) é recusado antes do diálogo: o git rodaria os ganchos do repositório de destino
    const ps = await p.pede('POST', '/api/k/git/acao', { raiz: repo, acao: 'push', corpo: { remoto: 'origin', ramo: 'principal' } });
    assert.equal(ps.status, 400); assert.match(ps.dado.erro, /só para remoto de rede/);
    assert.throws(() => execFileSync('git', ['--git-dir', remoto, 'log', '-1', 'principal'], { stdio: 'ignore' }), 'nada chegou ao remoto local');
    g('remote', 'add', 'rede', 'https://usuario:segredo@exemplo.invalid/x.git');
    const pr = await p.pede('POST', '/api/k/git/acao', { raiz: repo, acao: 'push', corpo: { remoto: 'rede', ramo: 'principal' } });
    // onda 18m (P1): usuário/senha no endereço não é forma canônica: recusado antes do diálogo, sem repetir a senha na mensagem
    assert.equal(pr.status, 400); assert.match(pr.dado.erro, /sem usuário ou senha/); assert.doesNotMatch(JSON.stringify(pr.dado), /segredo/);
  } finally { await p.fecha(); }
});
