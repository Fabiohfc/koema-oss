// Onda 33r (item 2a) · sinal "microfone em uso por OUTRO programa" — o mesmo sinal que liga o ícone de microfone do
// sistema. Linux: PipeWire/PulseAudio, testado AO VIVO nesta rodada (ver RELATORIO.md e
// teste/reunioes_auto_pipewire_teste.mjs). Windows: a MESMA chave de registro que
// ~/.koema/tools/koema_reuniao.py lê (lida nesta rodada, não copiada — função escrita do zero aqui, outro jeito de
// chegar no mesmo dado: `reg query` em vez do módulo `winreg` do Python, porque este processo é Node). NÃO
// provado numa máquina Windows de verdade (sem uma aqui); só testado contra saída sintética de `reg query`.
import { roda as rodaPadrao } from '../onda2/comum.mjs';

const EXCLUIR_PADRAO = ['python', 'node', 'electron', 'koema'];

/** Linux: `pactl list source-outputs` — cada `application.name` é um programa com o microfone aberto agora.
 *  `excluir`: nomes (minúsculo, substring) que não contam — o próprio app, quando ele mesmo está gravando. */
export async function sinalMicLinux({ roda = rodaPadrao, excluir = EXCLUIR_PADRAO } = {}) {
  const r = await roda('pactl', ['list', 'source-outputs']);
  if (!r.ok) return { disponivel: false, emUso: false, por: [], motivo: r.erro || 'pactl não respondeu (instalado?)' };
  const apps = [...r.saida.matchAll(/application\.name\s*=\s*"([^"]{1,80})"/g)].map((m) => m[1])
    .filter((n) => !excluir.some((e) => n.toLowerCase().includes(e)));
  return { disponivel: true, emUso: apps.length > 0, por: [...new Set(apps)] };
}

// Mesma chave que koema_reuniao.py#mic_em_uso lê (lida, não copiada): CapabilityAccessManager\ConsentStore\microphone.
// `LastUsedTimeStop == 0` (0x0) = ainda em uso agora.
const CHAVE_WIN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone';

/** Faz o parsing da saída de `reg query <CHAVE> /s` (um bloco por subchave: cabeçalho + valores indentados). */
export function parseiaRegQuery(saida) {
  const usuarios = [];
  const blocos = String(saida || '').replace(/\r\n/g, '\n').split(/\n(?=HKEY)/);
  for (const bloco of blocos) {
    const linhas = bloco.split('\n').filter(Boolean);
    const chave = linhas[0]?.trim(); if (!chave) continue;
    const parar = /LastUsedTimeStop\s+REG_QWORD\s+(0x[0-9a-fA-F]+)/.exec(bloco);
    if (!parar || Number(parar[1]) !== 0) continue; // não achou o valor, ou já não está em uso
    const sub = chave.split('\\').pop();
    if (sub && sub.toLowerCase() !== 'nonpackaged') usuarios.push(sub.split('#').pop());
  }
  return usuarios;
}

export async function sinalMicWindows({ roda = rodaPadrao, excluir = EXCLUIR_PADRAO } = {}) {
  const r = await roda('reg', ['query', CHAVE_WIN, '/s']);
  if (!r.ok) return { disponivel: false, emUso: false, por: [], motivo: r.erro || 'reg query não respondeu' };
  const usuarios = parseiaRegQuery(r.saida).filter((n) => n && !excluir.some((e) => n.toLowerCase().includes(e)));
  return { disponivel: true, emUso: usuarios.length > 0, por: [...new Set(usuarios)] };
}

/** Despacha pela plataforma. `plataforma`: injetável só para teste (padrão `process.platform`). */
export function criarSinalMic({ plataforma = process.platform, roda = rodaPadrao, excluir = EXCLUIR_PADRAO } = {}) {
  const fn = plataforma === 'win32' ? sinalMicWindows : plataforma === 'linux' ? sinalMicLinux : null;
  if (!fn) return async () => ({ disponivel: false, emUso: false, por: [], motivo: `plataforma "${plataforma}" sem sinal de microfone em uso implementado (só Linux e Windows)` });
  return () => fn({ roda, excluir });
}
