// Apenas o main do Electron cifra/decifra. A ponte guarda somente o blob
// opaco. A função injetável serve também para testes sem Electron.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const falha = (motivo) => ({ ok: false, motivo });
let cifraDoApp;
export function entregarSafeStorage(cifra) { cifraDoApp = cifra; }
export const operarSafeStorage = (acao, valor) => cifraDoApp?.(acao, valor);

export function criarCofreSafeStorage({ dir, cifra = operarSafeStorage }) {
  const arquivo = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) ? path.join(dir, id + '.bin') : null;
  const indisponivel = () => falha('proteção de chaves do Electron indisponível');
  return {
    nome: 'proteção de chaves do Electron',
    async guardar(id, segredo) {
      const a = arquivo(id);
      if (!a) return falha('identificador inválido');
      let tmp;
      try {
        const cifrado = await cifra('cifrar', segredo);
        if (typeof cifrado !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(cifrado)) return indisponivel();
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        tmp = a + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
        fs.writeFileSync(tmp, Buffer.from(cifrado, 'base64'), { flag: 'wx', mode: 0o600 });
        fs.renameSync(tmp, a);
        return { ok: true };
      } catch { return indisponivel(); }
      finally { if (tmp) try { fs.unlinkSync(tmp); } catch { /* movido ou não criado */ } }
    },
    async ler(id) {
      const a = arquivo(id);
      if (!a) return falha('identificador inválido');
      try {
        const segredo = await cifra('decifrar', fs.readFileSync(a).toString('base64'));
        return typeof segredo === 'string' && segredo ? { ok: true, segredo } : indisponivel();
      } catch (e) { return e?.code === 'ENOENT' ? falha('a chave não está no cofre') : indisponivel(); }
    },
    async apagar(id) {
      const a = arquivo(id);
      if (!a) return falha('identificador inválido');
      try { fs.rmSync(a, { force: true }); return { ok: true }; }
      catch { return falha('não consegui apagar a chave'); }
    },
  };
}
