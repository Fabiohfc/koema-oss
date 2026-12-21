// Guarda de vazamento do /tmp: roda `node --test` com TMPDIR numa pasta nova e vazia e falha listando o que sobrou nela.
// 10/12: testes rodados fora do testar.sh esgotaram os inodes do /tmp (od143-*, od207-limit-*, classes18m-*, knc-*).
// Uso: node scripts/vazamento_tmp.mjs [arquivo_ou_padrão ...]   (padrão: teste/*_teste.mjs). Sai != 0 se falhar teste ou sobrar entrada.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process';

const alvos = process.argv.slice(2);
const concorrencia = Number(process.env.KOEMA_TEST_CONCURRENCY || 4);
if (!Number.isInteger(concorrencia) || concorrencia < 1) throw new Error('KOEMA_TEST_CONCURRENCY deve ser um inteiro positivo');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v.'));
let codigo = 1;
try {
  const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${concorrencia}`, '--test-timeout=180000', ...(alvos.length ? alvos : ['teste/*_teste.mjs'])],
    { stdio: 'inherit', env: { ...process.env, TMPDIR: dir } });
  codigo = r.status ?? 1;
  const sobra = fs.readdirSync(dir).sort();
  console.log(`\n# vazamento_tmp: ${sobra.length} entrada(s) sobrando no TMPDIR do teste`);
  if (sobra.length) { for (const e of sobra) console.log(`#   ${e}`); codigo ||= 1; }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(codigo);
