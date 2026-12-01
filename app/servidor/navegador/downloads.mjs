// Guarda somente o corpo já aprovado e interceptado pelo CDP. O Chrome mantém downloads nativos negados o tempo todo.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export async function guardarDownload({ pasta, nome, ler, fechar, limite = 50e6 }) {
  const seguro = path.basename(String(nome || 'arquivo').replaceAll('\\', '/')).replace(/[^\p{L}\p{N}._-]/gu, '_').slice(-120) || 'arquivo';
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const arquivo = path.join(pasta, `${randomUUID()}-${seguro}`), parcial = `${arquivo}.part`;
  let fd, bytes = 0;
  try {
    fd = fs.openSync(parcial, 'wx', 0o600);
    for (;;) {
      const r = await ler();
      const b = Buffer.from(r.data || '', r.base64Encoded ? 'base64' : 'utf8');
      bytes += b.length;
      if (bytes > limite) throw new Error('download excedeu o limite local de tamanho');
      if (b.length) fs.writeFileSync(fd, b);
      if (r.eof) break;
      if (!b.length) throw new Error('download sem progresso');
    }
    fs.closeSync(fd); fd = undefined;
    fs.renameSync(parcial, arquivo);
    return { arquivo, bytes };
  } catch (e) {
    if (fd !== undefined) fs.closeSync(fd);
    fs.rmSync(parcial, { force: true });
    throw e;
  } finally { await fechar().catch(() => {}); }
}
