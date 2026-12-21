// Onda 26d (D608) · prova a proteção da ponte para a versão do time: o mapa de siblings ainda bate com servidor/**,
// `scripts/proteger.mjs` produz uma árvore que sobe sozinha e responde por HTTP, e a lógica de integridade da
// camada 3 (o MESMO algoritmo do patch em tmp_testes/onda26d_exp/camada3.patch) detecta arquivo trocado ou sumido.
// Rodar: node --test teste/onda26_protecao_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { conferirCobertura, SIBLING_REESCRITA } from '../scripts/protecao/mapa_sibling.mjs';
import { calcularManifesto, conferirManifesto } from '../scripts/protecao/gerar_manifesto_hash.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'onda26-protecao-')));
const SAIDA = path.join(TMP, 'servidor');
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('mapa de siblings ainda bate com servidor/** (24 arquivos, nem mais nem menos; 13 + estudio/estudio.mjs na onda 1a + estudio/estudio/legado.mjs na 1c + kit-render e sistemas-od na onda 2b)', () => {
  assert.equal(SIBLING_REESCRITA.length, 24);  assert.doesNotThrow(() => conferirCobertura(path.join(RAIZ, 'servidor')));
});

test('proteger.mjs empacota sem erro e some com o fonte legível', async () => {
  const r = await new Promise((ok, falha) => {
    const p = spawn(process.execPath, [path.join(RAIZ, 'scripts/proteger.mjs'), SAIDA, '--sem-camada2'], { cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'] });
    let saida = ''; p.stdout.on('data', (d) => saida += d); p.stderr.on('data', (d) => saida += d);
    p.on('exit', (codigo) => (codigo === 0 ? ok(saida) : falha(new Error(`proteger.mjs saiu com ${codigo}:\n${saida}`))));
  });
  assert.match(r, /\[proteger\] pronto em/);
  const ponte = fs.readFileSync(path.join(SAIDA, 'koema-ui.mjs'), 'utf8');
  // nem comentário de desenvolvimento nem arquivo de dev (md/teste/bak) sobrevivem no empacotado
  assert.equal((ponte.match(/\/\/ Onda \d/g) || []).length, 0, 'não devia sobrar comentário de onda (marca de dev) no bundle');
  assert.ok(ponte.length > 500_000, 'bundle muito pequeno: parece que faltou inlinar servidor/**');
  // .md sobrevive em design/regras e identidade/pacote de propósito (é CONTEÚDO lido em tempo de execução, não
  // documentação de dev — a tarefa manda manter). O que não pode sobrar é documentação de dev (INTEGRACAO.md,
  // REVISAO_SEGURANCA_PENDENTE.md, backup) nem teste.
  for (const dir of fs.readdirSync(SAIDA, { recursive: true })) {
    assert.ok(!/\.(bak|antes)|INTEGRACAO\.md|REVISAO_SEGURANCA|_teste\.mjs$/i.test(String(dir)), `não devia sobrar ${dir} na saída protegida`);
  }
  for (const rel of ['koema-ui.mjs', 'plataforma/do_app.mjs', 'plataforma/entrada_app.mjs', 'mcp/stdio.mjs', 'modulos/ponte_preload.cjs',
    'identidade/pacote/IDENTIDADE.md', 'modelos/catalogo.semente.json', 'plataforma/versao.json']) {
    assert.ok(fs.existsSync(path.join(SAIDA, rel)), `faltou ${rel} na saída protegida`);
  }
});

test('a ponte protegida sobe sozinha (node) e responde por HTTP', async () => {
  const porta = await new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const casa = path.join(TMP, 'casa'); fs.mkdirSync(path.join(casa, '.koema'), { recursive: true });
  const filho = spawn(process.execPath, [path.join(SAIDA, 'koema-ui.mjs')], {
    cwd: SAIDA,
    env: { PATH: process.env.PATH, HOME: casa, TMPDIR: TMP, KOEMA_UI_PORT: String(porta), KOEMA_UI_DADOS: path.join(TMP, 'dados'), KOEMA_UI_SEM_GPU: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = ''; filho.stdout.on('data', (d) => log += d); filho.stderr.on('data', (d) => log += d);
  try {
    let resp = null;
    for (let i = 0; i < 60 && !resp; i++) {
      try { resp = await fetch(`http://127.0.0.1:${porta}/`); } catch { await new Promise((ok) => setTimeout(ok, 150)); }
      if (filho.exitCode != null) throw new Error(`a ponte protegida saiu antes de responder:\n${log}`);
    }
    assert.ok(resp, `a ponte protegida não respondeu em http://127.0.0.1:${porta}/:\n${log}`);
    assert.ok(resp.status < 500, `resposta ${resp.status} — ver log:\n${log}`);
  } finally { filho.kill(); }
});

test('camada 3 · manifesto confere arquivo igual, pega arquivo trocado e arquivo sumido', () => {
  const manifesto = calcularManifesto(SAIDA);
  assert.ok(Object.keys(manifesto.arquivos).length >= 4);
  assert.equal(conferirManifesto(SAIDA, manifesto), true, 'árvore intacta tem de bater');

  const alvo = path.join(SAIDA, 'koema-ui.mjs'), original = fs.readFileSync(alvo);
  fs.appendFileSync(alvo, '\n// byte a mais');
  assert.equal(conferirManifesto(SAIDA, manifesto), false, '1 byte trocado tem de ser pego');
  fs.writeFileSync(alvo, original);
  assert.equal(conferirManifesto(SAIDA, manifesto), true, 'devolvido o conteúdo, volta a bater');

  fs.rmSync(path.join(SAIDA, 'mcp', 'stdio.mjs'));
  assert.equal(conferirManifesto(SAIDA, manifesto), false, 'arquivo do manifesto que sumiu tem de ser pego');
});

test('camada 3 · sem manifesto (build sem camada 3) não barra — é o comportamento de hoje (build de desenvolvimento)', () => {
  assert.equal(conferirManifesto(SAIDA, null), true);
  assert.equal(conferirManifesto(SAIDA, { algoritmo: 'outracoisa' }), true);
});
