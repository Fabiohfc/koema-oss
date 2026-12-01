// NAV3 · o Chrome (Steel Browser) roda dentro de um contêiner podman ROOTLESS, SEM rede e SEM porta publicada. Única saída = proxy local com lista (túnel pelo pool.sock);
// a API/visualização do Steel só por socket Unix. SELinux mantido (rótulo :z nos binds). Perfil em volume próprio, fora de pasta sincronizada.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
const SINCRONIZADAS = (env = process.env) => [path.join(os.homedir(), 'OneDrive'), path.join(os.homedir(), '.claude/koema-memory'), path.join(os.homedir(), 'koema-global-sync'), path.join(os.homedir(), 'Koema-Gravacoes'), ...String(env.KOEMA_NAV_SINCRONIZADAS || '').split(':').filter(Boolean)];
const real = (p) => { let r = path.resolve(p); const resto = []; for (;;) { try { return path.join(fs.realpathSync(r), ...resto.reverse()); } catch { const up = path.dirname(r); if (up === r) return path.resolve(p); resto.push(path.basename(r)); r = up; } } }; // symlink resolvido no trecho que existe
export function perfilFora(perfil, env = process.env) {
  const alvo = real(perfil);
  for (const d of SINCRONIZADAS(env)) { const r = real(d); if (alvo === r || alvo.startsWith(r + path.sep)) throw new Error(`o perfil do navegador está dentro de uma pasta sincronizada (${path.basename(d)})`); }
  return alvo;
}
export const CHROME_ARGS_PADRAO = Object.freeze(['--proxy-server=http://127.0.0.1:3128', '--proxy-bypass-list=<-loopback>', '--disable-quic', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-pings', '--disable-domain-reliability', '--password-store=basic']);
export function argsPodman({ nome, imagem, run, ro, perfil, chromeArgs = [], porta = 3128, memoria = '2g', pids = 512 }) {
  if (!nome || !imagem || !run || !ro || !perfil) throw new TypeError('argsPodman exige nome, imagem, run, ro e perfil');
  const p = perfilFora(perfil), todos = [...CHROME_ARGS_PADRAO.map((x) => x.replace('3128', String(porta))), ...chromeArgs.filter((x) => !CHROME_ARGS_PADRAO.includes(x))];
  return ['run', '-d', '--name', nome, '--network', 'none', '--security-opt', 'no-new-privileges', '--pids-limit', String(pids), '--memory', memoria,
    '-e', `CHROME_ARGS=${todos.join(' ')}`, '-e', 'CHROME_USER_DATA_DIR=/perfil',
    '-v', `${run}:/run/nav3:rw,z`, '-v', `${ro}:/nav3:ro,z`, '-v', `${p}:/perfil:rw,z`, imagem];
}
export const ARQUIVOS_DENTRO = Object.freeze({ tunel: ['node', '/nav3/tunel_dentro.mjs', '3128', '/run/nav3/pool.sock'], api: ['node', '/nav3/api_bridge.mjs', '/run/nav3/api.sock', '3000'] });
export function existePodman() { try { return fs.existsSync('/usr/bin/podman'); } catch { return false; } }
