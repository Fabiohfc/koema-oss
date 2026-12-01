// Onda 19e · o cofre das chaves em cada sistema, com a MESMA interface de `fontes/cofre.mjs` ({ nome, guardar, ler, apagar }).
//  · Linux com `secret-tool`: o cofre do sistema de sempre (fontes/cofre.mjs, sem mudança);
//  · Windows: DPAPI do usuário, pelo PowerShell (o segredo entra pela entrada padrão, nunca em argumento); o resultado cifrado fica em <dir>;
//  · sem nenhum dos dois: arquivo cifrado (AES-256-GCM) com a chave ao lado, ambos só do usuário. A proteção aí é a permissão de arquivo
//    do sistema, e o nome do cofre diz isso na tela.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { cofreDoSistema } from '../fontes/cofre.mjs';

const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const invalido = { ok: false, motivo: 'identificador inválido para o cofre' };
const tenta = (fn, alt = null) => { try { return fn(); } catch { return alt; } };
// A1: `writeFileSync(..., {mode})` só vale na CRIAÇÃO do arquivo — um `.tmp` pré-existente (queda entre write e rename, ou
// corrida) fica com a permissão antiga, frouxa. Nome aleatório + `wx` (cria, nunca reaproveita) + fchmod antes de escrever
// + rename; e corrige a permissão do arquivo FINAL se, por algum motivo anterior, ela estiver aberta.
const gravaSo = (arq, dado) => {
  fs.mkdirSync(path.dirname(arq), { recursive: true, mode: 0o700 });
  const tmp = `${arq}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const fd = fs.openSync(tmp, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY, 0o600);
  try { fs.fchmodSync(fd, 0o600); fs.writeSync(fd, dado); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, arq);
  try { if (!fs.lstatSync(arq).isSymbolicLink() && (fs.statSync(arq).mode & 0o777) !== 0o600) fs.chmodSync(arq, 0o600); } catch { /* sumiu entre o rename e aqui: nada a corrigir */ }
};

export function cofreDeArquivo({ dir }) {
  const arqChave = path.join(dir, 'chave'), arq = (id) => path.join(dir, `${id}.cifrado`);
  const chave = () => { let k = tenta(() => fs.readFileSync(arqChave)); if (!k || k.length !== 32) { k = crypto.randomBytes(32); gravaSo(arqChave, k); } return k; };
  return {
    nome: 'cofre local do app (arquivo cifrado; a proteção é a permissão do seu usuário neste computador)', deArquivo: true,
    async guardar(id, segredo) {
      if (!ID.test(String(id)) || typeof segredo !== 'string' || !segredo) return invalido;
      try {
        const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', chave(), iv), corpo = Buffer.concat([c.update(segredo, 'utf8'), c.final()]);
        gravaSo(arq(id), Buffer.concat([iv, c.getAuthTag(), corpo]));
        return (await this.ler(id)).segredo === segredo ? { ok: true } : { ok: false, motivo: 'o cofre gravou a chave, mas não a devolveu igual' };
      } catch { return { ok: false, motivo: 'não consegui gravar no cofre local do app' }; }
    },
    async ler(id) {
      if (!ID.test(String(id))) return invalido;
      const b = tenta(() => fs.readFileSync(arq(id)));
      if (!b || b.length < 29) return { ok: false, motivo: 'a chave não está no cofre' };
      try { const d = crypto.createDecipheriv('aes-256-gcm', chave(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return { ok: true, segredo: Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8') }; }
      catch { return { ok: false, motivo: 'a chave guardada não pôde ser aberta (o cofre local foi trocado ou corrompido)' }; }
    },
    async apagar(id) { if (!ID.test(String(id))) return invalido; tenta(() => fs.unlinkSync(arq(id))); return fs.existsSync(arq(id)) ? { ok: false, motivo: 'a chave continuou no cofre depois de apagar' } : { ok: true }; },
  };
}

// DPAPI (Windows): só o mesmo usuário, na mesma máquina, abre. O texto vai e volta em base64 pela entrada e saída padrão do PowerShell.
const PS_GUARDA = "Add-Type -AssemblyName System.Security; [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd()), $null, 'CurrentUser'))";
const PS_ABRE = "Add-Type -AssemblyName System.Security; [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()), $null, 'CurrentUser'))";
export function cofreDoWindows({ dir, powershell = 'powershell.exe', timeout = 15000, rodar = null }) {
  const roda = rodar || ((script, entrada) => new Promise((ok) => {
    const f = execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], { timeout, windowsHide: true, maxBuffer: 64 << 10 }, (e, out) => ok(e ? null : String(out).replace(/\r?\n$/, '')));
    f.stdin?.on('error', () => {}); f.stdin?.end(entrada);
  }));
  const arq = (id) => path.join(dir, `${id}.dpapi`);
  return {
    nome: 'cofre do Windows (protegido pela sua conta de usuário)',
    async guardar(id, segredo) {
      if (!ID.test(String(id)) || typeof segredo !== 'string' || !segredo) return invalido;
      const cifrado = await roda(PS_GUARDA, segredo);
      if (!cifrado) return { ok: false, motivo: 'o cofre do Windows não respondeu' };
      try { gravaSo(arq(id), cifrado); } catch { return { ok: false, motivo: 'não consegui gravar no cofre do Windows' }; }
      return (await this.ler(id)).segredo === segredo ? { ok: true } : { ok: false, motivo: 'o cofre aceitou a chave, mas não a devolveu igual' };
    },
    async ler(id) {
      if (!ID.test(String(id))) return invalido;
      const cifrado = tenta(() => fs.readFileSync(arq(id), 'utf8'));
      if (!cifrado) return { ok: false, motivo: 'a chave não está no cofre' };
      const s = await roda(PS_ABRE, cifrado);
      return s ? { ok: true, segredo: s } : { ok: false, motivo: 'o cofre do Windows não abriu a chave guardada' };
    },
    async apagar(id) { if (!ID.test(String(id))) return invalido; tenta(() => fs.unlinkSync(arq(id))); return fs.existsSync(arq(id)) ? { ok: false, motivo: 'a chave continuou no cofre depois de apagar' } : { ok: true }; },
  };
}

/** Cofre principal com reserva: guarda no principal; se ele não aceitar (programa ausente, cofre trancado), guarda na reserva. Ler e apagar olham os dois. */
export function cofreComReserva(principal, reserva) {
  return {
    nome: `${principal.nome}; se ele não responder, ${reserva.nome}`,
    // M1: quando o principal volta a aceitar, a cópia velha da reserva é apagada (nunca fica escrita de novo nela em
    // silêncio). Sem isso, um segredo trocado só no principal deixava a reserva com a versão ANTIGA, e se o principal
    // caísse de novo, `ler` devolvia esse valor velho calado, sem avisar que estava desatualizado.
    async guardar(id, s) { const r = await principal.guardar(id, s); if (r.ok) { await reserva.apagar(id).catch(() => {}); return r; } return reserva.guardar(id, s); },
    async ler(id) { const r = await principal.ler(id); return r.ok ? r : reserva.ler(id); },
    async apagar(id) { const a = await principal.apagar(id), b = await reserva.apagar(id); return b.ok ? { ok: true, ...(a.ok ? {} : { aviso: a.motivo }) } : b; },
  };
}

/** O cofre que vale nesta máquina. `secretTool` e `powershell` = caminhos achados pela descoberta (ou null). */
export function cofreDaPlataforma({ plataforma = process.platform, dir, secretTool = null, powershell = null, ...opc } = {}) {
  const arquivo = cofreDeArquivo({ dir: path.join(dir, 'arquivo') });
  if (plataforma === 'win32' && powershell) return cofreDoWindows({ dir: path.join(dir, 'windows'), powershell });
  if (plataforma !== 'win32' && secretTool) return cofreComReserva(cofreDoSistema({ ...opc, programa: secretTool }), arquivo);
  return arquivo;
}
