// Permissão estática da frente, não uma extensão do Terminal. Nenhum parâmetro do
// navegador vira argumento ou configuração. As CLIs recebem o briefing por stdin.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { descobrir } from './descoberta.mjs';
import { FAMILIAS } from './tabela.mjs';

const CONTEXTO = 'Faça a missão de texto enviada em contexto e devolva somente o JSON pedido no briefing.';
const bruto = { entrada: 'stdin', le: texto => ({ texto }) };
const CODEX_MODELO = 'gpt-6.2-astra';
const GEMINI_MODELO = 'gemini-4-hydrogen-high';
const GEMINI_WRAPPER = fileURLToPath(new URL('./koema-gemini', import.meta.url));
const codex = { ...FAMILIAS.codex, args: () => [
  '-a', 'never', 'exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-s', 'read-only',
  '--disable', 'shell_tool', '--disable', 'unified_exec', '--disable', 'plugins',
  '--disable', 'codex_apps_mcp_2026_07_28', '--disable', 'remote_plugin', '-c', 'web_search="disabled"',
  '-c', 'model_reasoning_effort=ultra', '-m', CODEX_MODELO, '--color', 'never', '-',
] };
const claude = { ...FAMILIAS.claude, args: () => [
  ...FAMILIAS.claude.args(undefined, 'Missão isolada de análise textual; devolva somente o JSON do contrato da missão.'),
  '--bare', '--model', 'claude-opus-5-5', '--effort', 'max',
] };

const esperados = [
  { id: 'claude-8', comando: 'claude-8', nome: 'Claude · conta secundária', familia: 'claude', modelo: 'claude-opus-5-5', f: claude },
  { id: 'codex-conta2', comando: 'codex', nome: 'Codex · conta2', familia: 'codex', modelo: CODEX_MODELO, f: codex, perfil: '.codex-conta2' },
  { id: 'codex-kotas', comando: 'koema-kotas', nome: 'Codex · Kotas', familia: 'codex', modelo: 'gpt-6.2-astra',
    f: { ...bruto, stdinRegular: true, args: () => ['pesado', CONTEXTO] } },
];

export function lancadoresDoEnxame({ home = os.homedir(), binFalso, ambiente = process.env, plataforma = process.platform } = {}) {
  const bin = binFalso ?? path.join(home, '.local', 'bin');
  const ids = [...new Set(esperados.map(a => a.comando))].map(id => ({ id, bin: path.join(bin, id) }));
  // pasta de ensaio: só o lugar fixo (sem PATH), mas pela mesma descoberta (no Windows, o .exe)
  const localizados = new Map(descobrir(ids, { env: binFalso ? {} : ambiente, plataforma }).map(a => [a.id, a.bin]));
  const originais = esperados.map(a => ({ ...a, ...(a.perfil ? { home: path.join(home, a.perfil) } : {}),
    bin: localizados.get(a.comando), nuvem: true }));
  if (plataforma !== 'linux') return originais;
  const gemini = ['ga', 'fc'].map((sigla) => {
    const perfil = sigla === 'fc' ? path.join(home, '.agy-perfis', 'fabio.chagas') : home;
    const prepara = () => {
      if (binFalso) return path.join(bin, 'koema-gemini');
      try {
        for (const x of ['/usr/bin/python3', '/usr/bin/bwrap', path.join(bin, 'agy'), GEMINI_WRAPPER]) fs.accessSync(x, fs.constants.X_OK);
        const login = fs.lstatSync(path.join(perfil, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'));
        if (login.isFile() && login.uid === process.getuid() && (login.mode & 0o077) === 0) return GEMINI_WRAPPER;
      } catch {}
      return undefined;
    };
    return { id: 'gemini-' + sigla, nome: 'Gemini · @' + sigla, familia: 'gemini', modelo: GEMINI_MODELO, nuvem: true,
      bin: prepara(), f: { ...bruto, args: () => ['@' + sigla, 'pro', '--stdin'] } };
  });
  return [...originais, ...gemini.filter(a => a.bin)];
}
