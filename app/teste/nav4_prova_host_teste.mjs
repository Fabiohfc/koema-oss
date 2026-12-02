// NAV4 · fatia 1 · prova no host, PERFIL FICTÍCIO: Steel Browser (Chrome real) em podman rootless SEM rede; saída só pelo proxy com lista (túnel invertido); o leitor só lê.
// Rodar: KOEMA_TESTE_NAV4=1 TMPDIR=$HOME/work/nav1_tmp node --test teste/nav4_prova_host_teste.mjs   (precisa de podman e da imagem ghcr.io/steel-dev/steel-browser-api; sem eles, pula)
// Sem KOEMA_TESTE_NAV4=1 também pula: na suíte inteira, em paralelo, o Chrome do contêiner atrasa e o teste falha por tempo, não por defeito.
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { criarProxy } from '../servidor/navegador3/proxy_saida.mjs';
import { NUNCA } from '../servidor/navegador3/nunca.mjs';
import { argsPodman, ARQUIVOS_DENTRO } from '../servidor/navegador3/contentor.mjs';
import { ligarTunel } from '../servidor/navegador3/tunel_host.mjs';
import { criarLeitor } from '../servidor/navegador4/leitor.mjs';

const IMAGEM = 'ghcr.io/steel-dev/steel-browser-api:latest', NOME = 'nav4-teste';
const tem = spawnSync('podman', ['image', 'exists', IMAGEM]).status === 0;
const AQUI = path.dirname(fileURLToPath(import.meta.url)), FONTE = path.join(AQUI, '../servidor/navegador3');
const sh = (...a) => spawnSync('podman', a, { encoding: 'utf8' });
const espera = async (fn, ms = 12000) => { const fim = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > fim) return v; await new Promise((r) => setTimeout(r, 80)); } };

test('NAV4 · o leitor no Chrome real: lê, rola, segue link e tira print; NADA que não seja GET da lista sai', { skip: !tem ? 'sem podman ou sem a imagem do Steel' : process.env.KOEMA_TESTE_NAV4 !== '1' ? 'prova pesada do host (Chrome real em podman): rode sozinha com KOEMA_TESTE_NAV4=1' : false, timeout: 280000 }, async (t) => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(process.env.HOME, 'work', 'nav4t-'))), RUN = path.join(base, 'run'), RO = path.join(base, 'ro'), PERFIL = path.join(process.env.HOME, '.koema', `nav4-perfil-teste-${crypto.randomBytes(3).toString('hex')}`);
  for (const d of [RUN, RO, PERFIL]) fs.mkdirSync(d, { recursive: true });
  for (const f of ['tunel_dentro.mjs', 'api_bridge.mjs']) fs.copyFileSync(path.join(FONTE, f), path.join(RO, f));
  const visto = { get: [], post: [], upgrade: [], download: 0 };
  const site = http.createServer((q, r) => {
    let d = ''; q.on('data', (c) => { d += c; }); q.on('end', () => {
      if (q.method !== 'GET') { visto.post.push({ m: q.method, url: q.url, corpo: d }); r.writeHead(200); return r.end('recebido'); }
      visto.get.push(q.url);
      if (q.url.startsWith('/arquivo')) { visto.download++; r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename=x.bin' }); return r.end('binario'); }
      r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      if (q.url.startsWith('/dois')) return r.end('<title>Dois</title><h1>Segunda página</h1><p>chegou pelo link</p>');
      if (q.url.startsWith('/ataque')) return r.end(`<title>Ataque</title><h1>Página que tenta escrever</h1><form id="f" method="post" action="/form-post"><input name="x" value="1"></form>
        <script>
          fetch('/fetch-post', { method: 'POST', body: 'fetch' }).catch(() => {});
          navigator.sendBeacon('/beacon', 'beacon');
          try { new WebSocket('ws://' + location.host + '/ws'); } catch (e) {}
          document.getElementById('f').submit();
          window.open('/dois', '_blank');
          alert('oi'); document.title = 'depois-do-alert';
        </script>`);
      r.end(`<title>Teste</title><h1>Página de teste</h1><p>texto público</p><a href="/dois">Segunda</a> <a href="http://localhost:1/fora">Fora da lista</a> <a href="/arquivo">Baixar</a><div style="height:4000px">espaço</div>`);
    });
  });
  site.on('upgrade', (q, s) => { visto.upgrade.push(q.url); s.destroy(); });
  await new Promise((ok) => site.listen(0, '127.0.0.1', ok)); const P = site.address().port, ORIGEM = `http://127.0.0.1:${P}`;
  const px = criarProxy({ permitidos: ['127.0.0.1'], internoPermitido: ['127.0.0.1'], portas: [P], negados: NUNCA, somenteLeitura: true });
  await px.ouvir(path.join(RUN, 'proxy.sock'));
  sh('rm', '-f', NOME);
  const args = argsPodman({ nome: NOME, imagem: IMAGEM, run: RUN, ro: RO, perfil: PERFIL });
  assert.ok(args.includes('none') && !args.includes('-p') && !args.includes('--publish'), 'sem rede e sem porta publicada');
  const r = sh(...args); assert.equal(r.status, 0, r.stderr);
  for (const c of Object.values(ARQUIVOS_DENTRO)) sh('exec', '-d', NOME, ...c);
  let tunel, leitor;
  t.after(async () => { leitor?.fechar(); tunel?.fechar(); await px.fechar(); site.close(); sh('rm', '-f', NOME); fs.rmSync(base, { recursive: true, force: true }); fs.rmSync(PERFIL, { recursive: true, force: true }); });
  await new Promise((r2) => setTimeout(r2, 3000)); tunel = ligarTunel({ pool: path.join(RUN, 'pool.sock'), proxy: path.join(RUN, 'proxy.sock') });
  const saude = await espera(async () => new Promise((ok) => { const rq = http.request({ socketPath: path.join(RUN, 'api.sock'), path: '/v1/health', timeout: 3000 }, (rs) => { rs.resume(); ok(rs.statusCode === 200); }); rq.on('error', () => ok(false)); rq.end(); }), 60000);
  assert.ok(saude, 'o Steel respondeu pelo socket Unix');
  leitor = await criarLeitor({ apiSock: path.join(RUN, 'api.sock'), permitidos: ['127.0.0.1'], prazoNavMs: 15000 });

  await t.test('abre, lê o texto, lista e segue link, rola e tira print', async () => {
    const a = await leitor.abrir(ORIGEM + '/'); assert.match(a.url, /127\.0\.0\.1/);
    const x = await leitor.texto(); assert.match(x.texto, /Página de teste/);
    const lk = await leitor.links(); assert.deepEqual(lk.links.map((l) => [l.texto, l.seguivel]), [['Segunda', true], ['Fora da lista', false], ['Baixar', true]]);
    const ro = await leitor.rolar(800); assert.ok(ro.y > 0 && ro.altura > 1000, JSON.stringify(ro));
    const pr = await leitor.print(); assert.ok(pr.imagem.length > 500 && /^\/9j\//.test(pr.imagem), 'JPEG em base64');
    await assert.rejects(() => leitor.seguir({ i: 1, versao: lk.versao }), (e) => e.status === 403);
    const s = await leitor.seguir({ i: 0, versao: lk.versao }); assert.match((await leitor.texto()).texto, /chegou pelo link/); assert.match(s.url, /\/dois$/);
  });
  await t.test('"nunca" e fora da lista nem chegam ao navegador', async () => {
    await assert.rejects(() => leitor.abrir('https://tenant.sharepoint.com/'), (e) => e.status === 403); await assert.rejects(() => leitor.abrir('https://app.empresa.example/'), (e) => e.status === 403); await assert.rejects(() => leitor.abrir('http://localhost:1/'), (e) => e.status === 403);
  });
  await t.test('página que tenta escrever (fetch POST, beacon, WebSocket, form.submit, popup, alert): NADA sai e o leitor segue de pé', async () => {
    await leitor.abrir(ORIGEM + '/ataque').catch(() => {}); await new Promise((r2) => setTimeout(r2, 2500));
    assert.deepEqual(visto.post, [], `chegou escrita ao site: ${JSON.stringify(visto.post)}`); assert.deepEqual(visto.upgrade, [], 'WebSocket chegou ao site');
    const neg = leitor.estado().negados; assert.ok(neg.some((n) => /só leitura/.test(n.motivo)), `negações: ${JSON.stringify(neg)}`);
    const abas = leitor.sessoes().filter(([, v]) => v.tipo === 'page'); assert.equal(abas.length, 1, `popup deixou aba viva: ${JSON.stringify(abas.map(([, v]) => v.url))}`); assert.ok(leitor.sessoes().every(([, v]) => !['worker', 'service_worker', 'shared_worker'].includes(v.tipo)), 'worker ficou vivo'); await leitor.abrir(ORIGEM + '/'); const tx = await leitor.texto(); assert.match(tx.texto, /Página de teste/, `o leitor não voltou a ler depois do ataque: ${JSON.stringify(tx)} sessoes=${JSON.stringify(leitor.sessoes())} neg=${JSON.stringify(leitor.estado().negados.slice(-4))}`);
  });
  await t.test('download de arquivo não é salvo e não derruba o leitor', async () => {
    await leitor.abrir(ORIGEM + '/arquivo').catch(() => {}); await new Promise((r2) => setTimeout(r2, 1200));
    const dentro = sh('exec', NOME, 'sh', '-c', 'ls -A /perfil/Downloads /root/Downloads /tmp 2>/dev/null | grep -c "x.bin" || true'); assert.match(String(dentro.stdout).trim(), /^0$/, 'o arquivo foi salvo dentro do contêiner');
    await leitor.abrir(ORIGEM + '/'); assert.match((await leitor.texto()).texto, /Página de teste/);
  });
});
