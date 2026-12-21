// Importar PRIMEIRO no arquivo de teste: aponta TMPDIR (e logo os.tmpdir(), os helpers e os filhos que herdam o env) para uma pasta
// só deste arquivo e a apaga no fim, passe, falhe ou pule. 10/12: `node --test <arquivo>` fora do testar.sh esgotou os inodes do /tmp.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';

export const TMP_ARQUIVO = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-teste-'));
process.env.TMPDIR = TMP_ARQUIVO;
// 'exit' e não after(): o after daqui seria o PRIMEIRO da raiz e apagaria a pasta com o servidor do arquivo ainda vivo (onda26a travou);
// 'exit' roda depois de todos os after do arquivo, em sucesso, falha, pulo e erro de carga.
process.once('exit', () => fs.rmSync(TMP_ARQUIVO, { recursive: true, force: true }));
