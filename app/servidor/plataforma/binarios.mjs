// Onda 19e · onde está cada programa de que o app depende. Só procura (PATH e lugares conhecidos); nada é executado. Programa que não
// existe volta com `caminho: null` e o motivo em português, para a tela dizer "não encontrado" em vez de quebrar numa chamada.
import fs from 'node:fs';
import path from 'node:path';

const existeReal = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

// nome → { nomes: executáveis aceitos, lugares(env, casa): caminhos fixos por plataforma, para programa que não costuma estar no PATH }
const W = (env, ...partes) => ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].map((v) => env[v]).filter(Boolean).map((b) => path.win32.join(b, ...partes));
export const PROGRAMAS = Object.freeze({
  git: { nomes: ['git'], lugares: { win32: (env) => W(env, 'Git', 'cmd', 'git.exe') } },
  python: { nomes: ['python3', 'python'], lugares: {} },
  tmux: { nomes: ['tmux'], lugares: {} },
  chrome: { nomes: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome'],
    lugares: { win32: (env) => W(env, 'Google', 'Chrome', 'Application', 'chrome.exe'), darwin: () => ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] } },
  edge: { nomes: ['microsoft-edge', 'microsoft-edge-stable', 'msedge'], lugares: { win32: (env) => W(env, 'Microsoft', 'Edge', 'Application', 'msedge.exe') } },
  // Onda 29b (mapeamento do computador): navegador e suíte de escritório a mais, para o primeiro acesso.
  firefox: { nomes: ['firefox'], lugares: { win32: (env) => W(env, 'Mozilla Firefox', 'firefox.exe'), darwin: () => ['/Applications/Firefox.app/Contents/MacOS/firefox'] } },
  libreoffice: { nomes: ['libreoffice', 'soffice'], lugares: { win32: (env) => W(env, 'LibreOffice', 'program', 'soffice.exe'), darwin: () => ['/Applications/LibreOffice.app/Contents/MacOS/soffice'] } },
  ollama: { nomes: ['ollama'], lugares: { win32: (env) => W(env, 'Programs', 'Ollama', 'ollama.exe'), linux: () => ['/usr/local/bin/ollama'] } },
  claude: { nomes: ['claude'], lugares: { linux: (_e, casa) => [path.posix.join(casa, '.local', 'bin', 'claude')], win32: (env, casa) => [...(env.APPDATA ? [path.win32.join(env.APPDATA, 'npm', 'claude.cmd')] : []), ...((casa || env.USERPROFILE) ? [path.win32.join(casa || env.USERPROFILE, '.local', 'bin', 'claude.exe')] : [])] } },
  codex: { nomes: ['codex'], lugares: { linux: (_e, casa) => [path.posix.join(casa, '.local', 'bin', 'codex')], win32: (env) => (env.APPDATA ? [path.win32.join(env.APPDATA, 'npm', 'codex.cmd')] : []) } },
  gemini: { nomes: ['gemini'], lugares: { linux: (_e, casa) => [path.posix.join(casa, '.local', 'bin', 'gemini')], win32: (env) => (env.APPDATA ? [path.win32.join(env.APPDATA, 'npm', 'gemini.cmd')] : []) } },
  agy: { nomes: ['agy'], lugares: { linux: (_e, casa) => [path.posix.join(casa, '.local', 'bin', 'agy')], win32: (env) => (env.LOCALAPPDATA ? [path.win32.join(env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe')] : []) } },
  'secret-tool': { nomes: ['secret-tool'], lugares: {} },
  powershell: { nomes: ['powershell', 'pwsh'], lugares: { win32: (env) => (env.SystemRoot ? [path.win32.join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')] : []) } },
  'nvidia-smi': { nomes: ['nvidia-smi'], lugares: { win32: (env) => (env.SystemRoot ? [path.win32.join(env.SystemRoot, 'System32', 'nvidia-smi.exe')] : []) } },
});

/** Procura um executável nas pastas ABSOLUTAS do PATH (entrada relativa dependeria da pasta atual). No Windows tenta as extensões de PATHEXT. */
export function noPath(nome, { plataforma = process.platform, env = process.env, existe = existeReal } = {}) {
  const p = plataforma === 'win32' ? path.win32 : path.posix;
  const ext = plataforma === 'win32' ? ['', ...String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase())] : [''];
  for (const d of String(env.PATH ?? env.Path ?? '').split(p.delimiter)) {
    if (!d || !p.isAbsolute(d)) continue;
    for (const e of ext) { const c = p.join(d, nome + e); if (existe(c)) return c; }
  }
  return null;
}

/** → { id, caminho, onde: 'PATH' | 'lugar conhecido' | null, motivo? }. Nunca lança. */
export function achar(id, { plataforma = process.platform, env = process.env, casa = '', existe = existeReal } = {}) {
  const def = Object.hasOwn(PROGRAMAS, id) ? PROGRAMAS[id] : null;
  if (!def) return { id, caminho: null, onde: null, motivo: 'programa fora da lista do app' };
  for (const n of def.nomes) { const c = noPath(n, { plataforma, env, existe }); if (c) return { id, caminho: c, onde: 'PATH' }; }
  for (const c of def.lugares[plataforma]?.(env, casa) || []) if (existe(c)) return { id, caminho: c, onde: 'lugar conhecido' };
  return { id, caminho: null, onde: null, motivo: 'não encontrado neste computador' };
}

export const acharTodos = (ids = Object.keys(PROGRAMAS), opc) => Object.fromEntries(ids.map((id) => [id, achar(id, opc)]));
