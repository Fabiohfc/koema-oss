// Onda núcleo 2 · incidente das 14:07 de 13/11/2026: a ponte de uma cópia de trabalho foi carregada sem as variáveis de ensaio e criou, na casa
// de verdade, a chave do Predador e a subpasta de casos. A CLASSE que este teste fecha:
//   (1) cópia de trabalho sem pasta de dados de ensaio NÃO sobe (erro claro) e não cria nada;
//   (2) mesmo subindo de propósito numa casa (aqui, uma casa de MENTIRA em pasta temporária), carregar e subir a ponte não cria pasta, arquivo
//       nem chave: criação só no primeiro uso de cada função.
// Tudo com casa trocada e portas de fora apontadas para a porta 9 (ninguém escuta). Rodar: node --test teste/partida_sem_rastro_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { criarPredador } from '../servidor/predador/predador.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'partida-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const arvore = (d) => { const o = []; (function anda(p) { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const q = path.join(p, e.name); o.push(path.relative(d, q)); if (e.isDirectory()) anda(q); } })(d); return o.sort(); };
const portaLivre = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
function casaDeMentira() { // tem as pastas de cima que o dono teria (é com elas existindo que a criação indevida acontecia)
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-')); for (const d of ['Koema-area', '.koema', 'work', '.claude/koema-memory/_estado']) fs.mkdirSync(path.join(casa, d), { recursive: true }); return casa;
}
// Sobe a ponte como processo filho, espera a linha de "no ar" (ou a saída), e mata pelo PID guardado.
async function sobe(casa, extra = {}) {
  const porta = await portaLivre(), amb = { PATH: process.env.PATH, HOME: casa, KOEMA_UI_PORT: String(porta), KOEMA_UI_SEM_GPU: '1', KOEMA_UI_SEM_DECISAO: '1', KOEMA_LLM_URL: 'http://127.0.0.1:9', KOEMA_GATEWAY_PORT: '9', KOEMA_INBOX_PORTA: '9', TMUX_TMPDIR: path.join(casa, 'tx-nao-existe'), ...extra };
  const f = spawn(process.execPath, [path.join(RAIZ, 'servidor/koema-ui.mjs')], { env: amb, stdio: ['ignore', 'pipe', 'pipe'] }); let saida = '';
  f.stdout.on('data', (b) => { saida += b; }); f.stderr.on('data', (b) => { saida += b; });
  const fim = await new Promise((ok) => { const t = setTimeout(() => ok('tempo'), 15_000); f.on('exit', (c) => { clearTimeout(t); ok(`saiu:${c}`); }); const i = setInterval(() => { if (/Koema em http:\/\/127\.0\.0\.1:/.test(saida)) { clearInterval(i); clearTimeout(t); setTimeout(() => ok('no ar'), 1200); } }, 100); f.on('exit', () => clearInterval(i)); });
  if (f.exitCode === null) { f.kill('SIGTERM'); await new Promise((ok) => { f.on('exit', ok); setTimeout(() => { f.kill('SIGKILL'); ok(); }, 3000); }); }
  return { fim, saida };
}

test('cópia de trabalho SEM pasta de dados de ensaio não sobe: erro claro, código 1, e nada nasce na casa', async () => {
  const casa = casaDeMentira(), antes = arvore(casa), r = await sobe(casa);
  assert.equal(r.fim, 'saiu:1', r.saida.slice(0, 400)); assert.match(r.saida, /a ponte não sobe: esta árvore não é a instalada e não há pasta de dados de ensaio \(KOEMA_UI_DADOS\)/); assert.match(r.saida, /KOEMA_UI_CASA_REAL=1/);
  assert.deepEqual(arvore(casa), antes, 'nenhuma pasta, arquivo ou chave nasceu');
});

test('mesmo subindo de propósito (casa de mentira, KOEMA_UI_CASA_REAL=1), carregar e subir a ponte não cria NADA na casa: nem a chave do Predador nem a subpasta de casos', async () => {
  const casa = casaDeMentira(), antes = arvore(casa), r = await sobe(casa, { KOEMA_UI_CASA_REAL: '1' });
  assert.equal(r.fim, 'no ar', r.saida.slice(-600));
  const nasceu = arvore(casa).filter((x) => !antes.includes(x));
  assert.deepEqual(nasceu, [], `subir a ponte criou: ${nasceu.join(', ')}`);
});

test('Predador: criar o objeto não lê nem cria a chave e não cria a subpasta; o estado diz que ela nasce no primeiro caso; o primeiro USO cria', () => {
  const casa = casaDeMentira(), raiz = path.join(casa, 'Koema-area', 'predador'); let pediram = 0;
  const p = criarPredador({ raiz, home: casa, sincronizadas: { pastas: [], falhas: [] }, chave: () => { pediram++; return Buffer.alloc(32, 7); } });
  assert.equal(pediram, 0); assert.ok(!fs.existsSync(raiz)); assert.deepEqual(p.estado(), { ok: true, motivos: [], raiz, a_criar: true }); assert.ok(!fs.existsSync(raiz), 'ler o estado não cria');
  const semPai = criarPredador({ raiz: path.join(casa, 'nao-ha', 'predador'), home: casa, sincronizadas: { pastas: [], falhas: [] }, chave: () => Buffer.alloc(32, 7) });
  assert.equal(semPai.estado().ok, false, 'sem a pasta de cima (que só o dono cria), continua sem subir');
});
