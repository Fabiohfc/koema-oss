// Onda 1 · serviços do usuário (F47, F43, F60, S01), agendamentos em leitura (F17, F37, S14) e sondas (F35, F52).
// Só leitura: list-units, list-unit-files, show, list-timers. Nenhum start/stop/restart existe neste arquivo.
import fs from 'node:fs';
import path from 'node:path';
import { roda, tenta } from './comum.mjs';

// Nome de unidade aceito: começa com "koema", sem espaço, sem barra, nunca começa com "-".
export const UNIDADE = /^koema[A-Za-z0-9@_.-]{0,80}\.(service|timer|path|socket)$/;
const PROPS = 'Id,Description,LoadState,ActiveState,SubState,UnitFileState,ActiveEnterTimestamp,NRestarts,MemoryCurrent,CPUUsageNSec,MainPID,Result';
const num = (v) => (/^\d+$/.test(v || '') ? Number(v) : null); // "[not set]" e 2^64-1 viram null abaixo

export async function servicos({ exec } = {}) {
  const o = { exec };
  const [carregadas, arquivos] = await Promise.all([
    roda('systemctl', ['--user', 'list-units', 'koema*', '--all', '--output=json', '--no-pager'], o),
    roda('systemctl', ['--user', 'list-unit-files', 'koema*', '--output=json', '--no-pager'], o),
  ]);
  if (carregadas === null && arquivos === null) return null; // systemd do usuário não respondeu
  const nomes = [...new Set([...tenta(() => JSON.parse(carregadas), []).map((u) => u.unit), ...tenta(() => JSON.parse(arquivos), []).map((u) => u.unit_file)])]
    .filter((n) => UNIDADE.test(n || '')).sort();
  if (!nomes.length) return { unidades: [], resumo: { total: 0, ativas: 0, falhas: 0, paradas: 0 }, fonte: 'systemctl --user' };
  const bruto = await roda('systemctl', ['--user', 'show', '--timestamp=unix', '-p', PROPS, '--', ...nomes], o);
  const unidades = (bruto || '').split(/\n\n+/).map((bloco) => Object.fromEntries(bloco.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])))
    .filter((p) => UNIDADE.test(p.Id || '')).map((p) => {
      const mem = num(p.MemoryCurrent), cpu = num(p.CPUUsageNSec), desde = Number(/^@(\d+)/.exec(p.ActiveEnterTimestamp || '')?.[1]) * 1000;
      return { nome: p.Id, tipo: p.Id.split('.').pop(), descricao: p.Description || '', carregada: p.LoadState === 'loaded', estado: p.ActiveState || 'desconhecido', detalhe: p.SubState || '',
        ligada_no_boot: p.UnitFileState || null, desde: desde > 0 ? desde : null, reinicios: num(p.NRestarts),
        memoria_bytes: mem !== null && mem < 2 ** 60 ? mem : null, cpu_seg: cpu !== null && cpu < 2 ** 60 ? cpu / 1e9 : null, pid: num(p.MainPID) || null, resultado: p.Result || null };
    });
  const conta = (f) => unidades.filter(f).length;
  return { unidades, fonte: 'systemctl --user (list-units, list-unit-files, show)',
    resumo: { total: unidades.length, ativas: conta((u) => u.estado === 'active'), falhas: conta((u) => u.estado === 'failed' || (u.resultado && u.resultado !== 'success' && u.estado !== 'active')), paradas: conta((u) => u.estado === 'inactive') } };
}

// Lista fechada para os logs: só unidade que o systemd acabou de listar.
export async function permitidos(o) { return new Set(((await servicos(o))?.unidades || []).map((u) => u.nome)); }

export async function timers({ exec } = {}) {
  const bruto = await roda('systemctl', ['--user', 'list-timers', '--all', '--output=json', '--no-pager'], { exec });
  const lista = tenta(() => JSON.parse(bruto), null);
  if (!Array.isArray(lista)) return null;
  const ms = (us) => (typeof us === 'number' && us > 0 ? Math.round(us / 1000) : null);
  return { timers: lista.filter((t) => /^[\w@.-]{1,120}$/.test(t.unit || '')).map((t) => ({ nome: t.unit, dispara: t.activates || null, proximo: ms(t.next), ultimo: ms(t.last), da_koema: UNIDADE.test(t.unit) })),
    fonte: 'systemctl --user list-timers' };
}

// Sondas de dependência: existe o binário no PATH? existe o caminho? Não executa nada.
export function sondas(lista, { pathEnv = process.env.PATH || '' } = {}) {
  const dirs = pathEnv.split(path.delimiter).filter(Boolean); // Windows: ';' (C:\... tem ':')
  return lista.map(({ nome, tipo, alvo, para }) => {
    const existe = tipo === 'bin'
      ? /^[\w.+-]{1,60}$/.test(alvo) && dirs.some((d) => tenta(() => (fs.accessSync(path.join(d, alvo), fs.constants.X_OK), true), false))
      : tenta(() => fs.existsSync(alvo), false);
    return { nome, tipo, para: para || null, existe };
  });
}
