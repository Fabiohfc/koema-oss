// Item 7.2 · executor de capacidades (ESPEC r3-D, r4-5, r5-1, r7-3, r7-5): um filho por chamada, um por vez, tetos por fora.
// Filho = execPath com ELECTRON_RUN_AS_NODE e --permission (lê só o pacote QuickJS e o próprio script; sem escrita,
// processo filho ou worker). A ponte mata em 15 s do spawn até converter a saída e, no Linux (VmRSS) e no macOS (ps), acima de 320 MB de RSS.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { tenta } from '../onda2/comum.mjs';

const FILHO = fileURLToPath(new URL('./executor_filho.cjs', import.meta.url));
// No pacote do time não há node_modules: a cópia ao lado (scripts/proteger.mjs) vence; sem nenhuma das duas, o autoteste falha fechado.
const LOCAL_QUICKJS = fileURLToPath(new URL('./quickjs/dist/index.js', import.meta.url));
const QUICKJS = fs.existsSync(LOCAL_QUICKJS) ? LOCAL_QUICKJS : tenta(() => createRequire(import.meta.url).resolve('@tootallnate/quickjs-emscripten'), LOCAL_QUICKJS);
// Quadro de transporte (envelope { ok, saida }): a saída em si tem teto de 64 KB, conferido no filho; o quadro, 96 KB.
const TETO_QUADRO = 96 * 1024, MAX_ESPERA = 2;

export const OCUPADO = 'executor ocupado';
export const SEM_MEMORIA = 'memória livre insuficiente para rodar capacidade agora';
// Contadores para os testes: threads vivas, pico e executores iniciados (filhos + threads).
let vivas = 0, pico = 0, iniciados = 0;
export const threadsVivas = () => ({ vivas, pico });
export const executoresIniciados = () => iniciados;
export const SEM_MEDIDA = 'não foi possível medir a memória livre; não rodo capacidade agora';

// Causa tipada de uma falha do executor, a partir dos motivos fixos deste módulo e do filho. O texto do usuário só aparece
// depois de "erro no código: " e cai em 'codigo' (exceto o OOM do próprio interpretador).
export const causaDe = (motivo = '') =>
  motivo === OCUPADO ? 'fila'
    : motivo === SEM_MEMORIA || motivo === SEM_MEDIDA || /^memória acima do teto|^erro no código: (InternalError: )?out of memory$/.test(motivo) ? 'memoria'
      : /^tempo esgotado/.test(motivo) ? 'tempo'
        : /^(saída acima|resposta acima)/.test(motivo) ? 'saida'
          : /^executor/.test(motivo) ? 'inicio' : 'codigo';

// Folga (R7-3): Linux = menor entre MemAvailable e memory.max − memory.current do cgroup v2 da ponte e de cada ancestral.
// Sem linha `0::` (sem cgroup v2) é legítimo. Com ela, exige montagem v2 confirmada (`cgroup.controllers`) e a pasta do
// processo existente; aí `memory.max` ausente = sem limite naquele nível. Qualquer outro erro lança → não inicia.
function livreLinux(raizCgroup, raizProc) {
  const kb = /^MemAvailable:\s+(\d+) kB$/m.exec(fs.readFileSync(path.join(raizProc, 'meminfo'), 'utf8'))?.[1];
  if (!kb) throw new Error('MemAvailable ausente');
  let menor = Number(kb) * 1024;
  const rel = /^0::(\/.*)$/m.exec(fs.readFileSync(path.join(raizProc, 'self', 'cgroup'), 'utf8'))?.[1];
  if (rel && !(fs.statSync(path.join(raizCgroup, 'cgroup.controllers')).isFile() && fs.statSync(path.join(raizCgroup, rel)).isDirectory())) throw new Error('cgroup v2 não confirmado');
  for (let p = rel; p; p = p === '/' ? null : path.posix.dirname(p)) {
    const d = path.join(raizCgroup, p);
    let max; try { max = fs.readFileSync(path.join(d, 'memory.max'), 'utf8').trim(); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    if (max === 'max') continue;
    const atual = fs.readFileSync(path.join(d, 'memory.current'), 'utf8').trim();
    if (!/^\d+$/.test(max) || !/^\d+$/.test(atual)) throw new Error('cgroup ilegível');
    menor = Math.min(menor, Number(max) - Number(atual));
  }
  return menor;
}

// macOS: os.freemem() conta só páginas livres (o kernel guarda o resto em cache); a folga real soma inativas, especulativas e
// purgáveis do vm_stat. Saída ilegível lança → não inicia (mesma régua do Linux).
function livreDarwin() {
  const t = execFileSync('/usr/bin/vm_stat', { encoding: 'utf8', timeout: 5000 });
  const pagina = Number(/page size of (\d+) bytes/.exec(t)?.[1]);
  const pg = (n) => Number(new RegExp(`^Pages ${n}:\\s+(\\d+)\\.?$`, 'm').exec(t)?.[1] ?? NaN);
  const soma = pg('free') + pg('inactive') + pg('speculative') + (Number.isNaN(pg('purgeable')) ? 0 : pg('purgeable'));
  if (!pagina || Number.isNaN(soma)) throw new Error('vm_stat ilegível');
  return soma * pagina;
}

// R13 · transporte: `filho` (processo com --permission) onde há Node executável; `thread` no app empacotado (ponte em utilityProcess,
// fuse runAsNode desligado). A fronteira é a mesma nos dois: QuickJS-WASM sem API de host; tempo e memória cortados por fora.
// Em produção o transporte segue só process.type (R13); `transporte` e `quickjs` explícitos servem aos testes.
export function criarExecutor({ execPath, env: envPai, plataforma, limiarLivre, memoriaLivre, raizCgroup, raizProc = '/proc', prazos,
  transporte = process.type === 'utility' ? 'thread' : 'filho', quickjs = QUICKJS }) {
  const pacoteQuickjs = path.dirname(path.dirname(quickjs)); // .../quickjs-emscripten (dist/index.js → raiz do pacote)
  const { paredeMs = 10000, mataMs = 15000, esperaMs = 20000, rssMb = 320 } = prazos;
  const livre = memoriaLivre || (() => plataforma === 'linux' ? livreLinux(raizCgroup, raizProc) : plataforma === 'darwin' ? livreDarwin() : os.freemem());
  const env = { ELECTRON_RUN_AS_NODE: '1' };
  if (plataforma === 'win32') Object.assign(env, { SystemRoot: envPai.SystemRoot, PATH: `${envPai.SystemRoot}\\System32` });

  // Fila em memória (R7-5): 1 rodando, até 2 esperando, até esperaMs de espera; fora disso "executor ocupado" sem filho.
  let ocupado = false; const fila = [];
  const vez = () => {
    if (!ocupado) return Promise.resolve(ocupado = true);
    if (fila.length >= MAX_ESPERA) return Promise.resolve(false);
    return new Promise((ok) => { const item = { ok, t: setTimeout(() => { fila.splice(fila.indexOf(item), 1); ok(false); }, esperaMs) }; fila.push(item); });
  };
  const libera = () => { const p = fila.shift(); if (p) { clearTimeout(p.t); p.ok(true); } else ocupado = false; };

  const filho = (pedido) => new Promise((fim) => {
    iniciados++;
    const ps = spawn(execPath, ['--permission', `--allow-fs-read=${pacoteQuickjs}`, `--allow-fs-read=${FILHO}`, FILHO],
      { env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const partes = []; let bytes = 0, motivo = null, feito = false, lendo = false;
    const mata = (m) => { motivo ||= m; ps.kill('SIGKILL'); };
    const relogio = setTimeout(() => mata(`tempo esgotado (${mataMs / 1000} s)`), mataMs);
    const vigia = plataforma === 'linux' && setInterval(() => {
      const kb = Number(/VmRSS:\s+(\d+)/.exec(tenta(() => fs.readFileSync(`/proc/${ps.pid}/status`, 'utf8'), ''))?.[1] || 0);
      if (kb > rssMb * 1024) mata(`memória acima do teto (${rssMb} MB)`);
    }, 100) || plataforma === 'darwin' && setInterval(() => { // macOS: sem /proc; o RSS do filho vem do ps (uma consulta por vez)
      if (lendo || feito) return; lendo = true;
      execFile('/bin/ps', ['-o', 'rss=', '-p', String(ps.pid)], { timeout: 2000 }, (e, out) => {
        lendo = false; if (!feito && !e && Number(String(out).trim()) > rssMb * 1024) mata(`memória acima do teto (${rssMb} MB)`);
      });
    }, 150);
    const termina = (r) => { if (feito) return; feito = true; clearTimeout(relogio); clearInterval(vigia); fim(r); };
    // Teto em BYTES: passou do teto, para de acumular e mata; nunca se converte mais que o teto.
    ps.stdout.on('data', (d) => { if (motivo) return; bytes += d.length; if (bytes > TETO_QUADRO) return mata('resposta acima do quadro de 96 KB'); partes.push(d); });
    ps.stdin.on('error', () => {});
    ps.on('error', (e) => termina({ ok: false, motivo: `executor não iniciou: ${e.message}` }));
    ps.on('close', () => {
      if (motivo) return termina({ ok: false, motivo, corte: 'externo' }); // morte imposta pela ponte
      termina(tenta(() => JSON.parse(Buffer.concat(partes).toString('utf8')), null) || { ok: false, motivo: 'executor terminou sem resposta' });
    });
    ps.stdin.end(JSON.stringify({ ...pedido, quickjs }));
  });

  // Thread: a vez só é liberada no 'exit' do worker; motivo de corte (tempo/memória) vence mensagem posterior; só a 1ª mensagem vale.
  const thread = (pedido) => new Promise((fim) => {
    const base = process.memoryUsage.rss();
    const w = new Worker(FILHO, { workerData: { ...pedido, quickjs, rssBase: base }, env: {}, stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 64 } });
    pico = Math.max(pico, ++vivas); iniciados++;
    let motivo = null, resultado = null, falhou = null;
    const mata = (m) => { if (resultado) return; motivo ||= m; void w.terminate(); };
    const relogio = setTimeout(() => mata(`tempo esgotado (${mataMs / 1000} s)`), mataMs);
    const vigia = setInterval(() => { if (process.memoryUsage.rss() - base > rssMb * 1024 * 1024) mata(`memória acima do teto (${rssMb} MB)`); }, 100);
    w.on('message', (r) => {
      if (motivo || resultado) return;
      resultado = Buffer.byteLength(JSON.stringify(r) ?? '') > TETO_QUADRO ? { ok: false, motivo: 'resposta acima do quadro de 96 KB' } : r;
      void w.terminate();
    });
    w.on('error', (e) => { falhou ||= `executor falhou: ${e.message}`; });
    w.on('exit', () => {
      vivas--; clearTimeout(relogio); clearInterval(vigia);
      fim(resultado || (motivo ? { ok: false, motivo, corte: 'externo' } : { ok: false, motivo: falhou || 'executor terminou sem resposta' }));
    });
  });

  // isento = autoteste de partida (R6-3): não passa pela régua de memória livre.
  const executar = async ({ codigo, entrada, parede = paredeMs, isento = false }) => {
    if (!(await vez())) return { ok: false, motivo: OCUPADO };
    try {
      if (!isento) {
        const folga = tenta(livre, null);
        if (typeof folga !== 'number' || Number.isNaN(folga)) return { ok: false, motivo: SEM_MEDIDA };
        if (folga < limiarLivre) return { ok: false, motivo: SEM_MEMORIA };
      }
      return await (transporte === 'thread' ? thread : filho)({ codigo, entrada, paredeMs: parede });
    } finally { libera(); }
  };
  return async (pedido) => { const r = await executar(pedido); return r.ok ? r : { ...r, causa: causaDe(r.motivo) }; };
}
