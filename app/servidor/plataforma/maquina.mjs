// Onda 19e · leitura da máquina (memória, processador, placa de vídeo) em Linux e Windows. Cada leitura que falha vira `null`; nada lança.
// As funções `ler*` recebem os leitores (arquivo e comando) para o teste entregar saídas de mentira; os interpretadores são puros.
import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { semPsModulePath } from './ambiente.mjs';

const GIB = 1024 ** 3;
const tenta = (fn, alt = null) => { try { return fn(); } catch { return alt; } };
const lerArquivo = (p) => fs.readFileSync(p, 'utf8');
const rodaReal = (cmd, args) => new Promise((ok) => { try { execFile(cmd, args, { timeout: 6000, maxBuffer: 1 << 20, windowsHide: true, env: semPsModulePath() }, (e, out) => ok(e ? null : String(out))); } catch { ok(null); } });

/** /proc/meminfo → { total_gib, livre_gib } (livre = MemAvailable, o que dá para usar sem trocar para disco). */
export function memDoMeminfo(texto) {
  const kb = (k) => { const m = String(texto || '').match(new RegExp(`^${k}:\\s+(\\d+)`, 'm')); return m ? Number(m[1]) : null; };
  const t = kb('MemTotal'), l = kb('MemAvailable');
  return { total_gib: t ? t / 1048576 : null, livre_gib: l ? l / 1048576 : null };
}

/** Saída de `nvidia-smi --query-gpu=name,memory.total,utilization.gpu --format=csv,noheader,nounits` → [{ nome, vram_gib, uso_pct }]. */
export function gpusDoNvidiaSmi(texto) {
  return String(texto || '').split('\n').map((l) => l.split(',').map((x) => x.trim())).filter((c) => c.length >= 2 && c[0])
    .map(([nome, mib, uso]) => ({ nome, vram_gib: Number.isFinite(Number(mib)) && mib !== '' ? Number(mib) / 1024 : null, uso_pct: Number.isFinite(Number(uso)) && uso !== '' && uso != null ? Number(uso) : null }));
}

/** JSON de `Get-CimInstance Win32_VideoController | Select Name,AdapterRAM | ConvertTo-Json` → [{ nome, vram_gib }].
 *  AdapterRAM é um inteiro de 32 bits: placa com mais de 4 GiB aparece como 4 GiB ou menos (limite do Windows, dito em `vram_incerta`). */
export function gpusDoWindows(texto) {
  const j = tenta(() => JSON.parse(String(texto || '').trim()), null), lista = Array.isArray(j) ? j : j ? [j] : [];
  return lista.filter((g) => g && typeof g.Name === 'string').map((g) => {
    const b = Number(g.AdapterRAM);
    return { nome: g.Name, vram_gib: Number.isFinite(b) && b > 0 ? b / GIB : null, uso_pct: null, ...(Number.isFinite(b) && b >= 4 * GIB - 1 ? { vram_incerta: true } : {}) };
  });
}

// Onda 26b (defeito 7): /sys/class/drm também lista dispositivos que não são placa de vídeo nenhuma — uma dock DisplayLink (driver
// `evdi`/`udl`) aparece como card0, card2 etc. e "ganhava" por ser o primeiro. `driver` é o alvo do link simbólico .../device/driver
// (o nome do módulo do kernel); sem o link (não deveria acontecer num card de verdade), trata como virtual, por segurança.
const DRIVERS_VIRTUAIS = new Set(['evdi', 'udl']);
/** Placas do Linux por /sys/class/drm (AMD e Intel informam uso; AMD informa a memória de vídeo). Ignora evdi/udl (dock, não GPU) e
 *  põe primeiro quem tem mais memória medida; sem nenhuma placa real sobrando, mantém as encontradas (nunca GPU nenhuma por engano). */
export function gpusDoSys({ listar = (d) => fs.readdirSync(d), ler = lerArquivo, lerLink = (p) => fs.readlinkSync(p) } = {}) {
  const cartoes = tenta(() => listar('/sys/class/drm'), []).filter((c) => /^card\d+$/.test(c)).map((c) => {
    const n = (arq) => tenta(() => { const v = Number(String(ler(`/sys/class/drm/${c}/device/${arq}`)).trim()); return Number.isFinite(v) ? v : null; });
    const driver = tenta(() => lerLink(`/sys/class/drm/${c}/device/driver`).split(/[/\\]/).pop());
    const vram = n('mem_info_vram_total'), uso = n('gpu_busy_percent');
    const modelo = tenta(() => String(ler(`/sys/class/drm/${c}/device/product_name`)).trim()) || null; // sem arquivo = sem modelo (nunca o nome cru do card)
    return { nome: modelo || 'placa de vídeo integrada', vram_gib: vram ? vram / GIB : null, uso_pct: uso, virtual: driver == null || DRIVERS_VIRTUAIS.has(driver) };
  });
  const reais = cartoes.filter((g) => !g.virtual);
  return (reais.length ? reais : cartoes).sort((a, b) => (b.vram_gib ?? -1) - (a.vram_gib ?? -1)).map(({ virtual, ...g }) => g);
}

/** Retrato da máquina. → { plataforma, ram: { total_gib, livre_gib }, cpu: { modelo, nucleos, carga }, gpus: [...], gpu_pct, vram_gib }. */
export async function lerMaquina({ plataforma = process.platform, ler = lerArquivo, listar, roda = rodaReal, nvidiaSmi = null, powershell = null, sistema = os } = {}) {
  const meminfo = plataforma === 'linux' ? memDoMeminfo(tenta(() => ler('/proc/meminfo'), '')) : { total_gib: null, livre_gib: null };
  const ram = { total_gib: meminfo.total_gib ?? tenta(() => sistema.totalmem() / GIB), livre_gib: meminfo.livre_gib ?? tenta(() => sistema.freemem() / GIB) };
  const cpus = tenta(() => sistema.cpus(), []) || [];
  let gpus = [];
  if (nvidiaSmi) gpus = gpusDoNvidiaSmi(await roda(nvidiaSmi, ['--query-gpu=name,memory.total,utilization.gpu', '--format=csv,noheader,nounits']).catch(() => null));
  if (!gpus.length && plataforma === 'linux') gpus = gpusDoSys({ ...(listar ? { listar } : {}), ler });
  if (!gpus.length && plataforma === 'win32' && powershell) gpus = gpusDoWindows(await roda(powershell, ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress']).catch(() => null));
  const maior = gpus.reduce((m, g) => (g.vram_gib != null && (m == null || g.vram_gib > m) ? g.vram_gib : m), null);
  return { plataforma, ram, cpu: { modelo: cpus[0]?.model?.trim() || null, nucleos: cpus.length || null, carga: plataforma === 'win32' ? null : tenta(() => sistema.loadavg()[0]) },
    gpus, gpu_pct: gpus.find((g) => g.uso_pct != null)?.uso_pct ?? null, vram_gib: maior };
}

/** Só o que o painel do motor da ponte mostrava (mesmos campos de antes), sem abrir processo: usado a cada 6 s. */
export function maquinaRapida({ plataforma = process.platform, ler = lerArquivo, listar, sistema = os } = {}) {
  const m = plataforma === 'linux' ? memDoMeminfo(tenta(() => ler('/proc/meminfo'), '')) : { total_gib: tenta(() => sistema.totalmem() / GIB), livre_gib: tenta(() => sistema.freemem() / GIB) };
  const gpu = plataforma === 'linux' ? gpusDoSys({ ...(listar ? { listar } : {}), ler }).find((g) => g.uso_pct != null)?.uso_pct ?? null : null;
  // 2 casas: float longo (RAM em GiB; carga do macOS, 2.83544921875) casa com o padrão de documento do redator e o resultado gravado diverge do enviado.
  const r2 = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
  return { gpu_pct: gpu, ram_livre_gib: r2(m.livre_gib), ram_total_gib: r2(m.total_gib), carga: r2(tenta(() => sistema.loadavg()[0], 0)), nucleos: tenta(() => sistema.cpus().length, null) };
}
