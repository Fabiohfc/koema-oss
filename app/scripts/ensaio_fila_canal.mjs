// D1030 · daemon de ENSAIO da fila de canal: nada sai desta máquina. "Enviar" = acrescentar a chave em <saida>/enviadas.jsonl
// (o "mundo externo"); "processar entrada" = acrescentar em <saida>/processadas.jsonl, desduplicando pela chave.
// Uso: node scripts/ensaio_fila_canal.mjs encher|consumir|relatorio [--lote a] [--dir <fila>] [--saida <pasta>] [--passo-ms 400]
import fs from 'node:fs';
import path from 'node:path';
import * as F from '../servidor/fila_canal.mjs';

const arg = (n, padrao) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : padrao; };
const modo = process.argv[2], dir = arg('dir', path.join(process.env.HOME, '.local/share/koema-fila-canal')), saida = arg('saida', path.join(dir, 'ensaio')), passo = Number(arg('passo-ms', 400)), lote = arg('lote', 'a'), canal = `ensaio-${lote}`, doLote = (i) => i.canal === canal;
fs.mkdirSync(saida, { recursive: true });
const linhas = (f) => { try { return fs.readFileSync(path.join(saida, f), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const anota = (f, chave) => fs.appendFileSync(path.join(saida, f), `${chave}\n`);
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));

if (modo === 'encher') {
  for (let n = 1; n <= 10; n++) F.enfileirar(dir, { direcao: 'entrada', canal, chave: `ensaio-${lote}-in-${n}`, payload: { n }, resumo: `[ensaio ${lote}] entrada ${n} de 10` });
  for (let n = 1; n <= 5; n++) F.enfileirar(dir, { direcao: 'saida', canal, chave: `ensaio-${lote}-out-${n}`, payload: { n }, resumo: `[ensaio ${lote}] saída ${n} de 5` });
  console.log(JSON.stringify(F.estado(dir).contagem));
} else if (modo === 'consumir') {
  console.log(`consumidor ${process.pid} no ar`);
  for (;;) {
    const e = F.proximo(dir, { canal, direcao: 'entrada', limite: 1 }).itens[0];
    if (e) { if (!linhas('processadas.jsonl').includes(e.chave)) anota('processadas.jsonl', e.chave); await dorme(passo); F.confirmar(dir, { id: e.id, chave: e.chave, ok: true }); }
    const s = F.proximo(dir, { canal, direcao: 'saida', limite: 1 }).itens[0];
    if (s) { anota('enviadas.jsonl', s.chave); await dorme(passo); F.confirmar(dir, { id: s.id, chave: s.chave, ok: true }); }
    if (!e && !s) {
      const ativos = Object.values(F.carregarIndice(dir)).filter((i) => doLote(i) && (i.situacao === 'pendente' || i.situacao === 'enviando'));
      if (!ativos.length) break;
      await dorme(1000);
    }
  }
  console.log('consumidor terminou: nada do ensaio pendente nem em envio');
} else if (modo === 'relatorio') {
  const env = linhas('enviadas.jsonl'), proc = linhas('processadas.jsonl'), idx = F.carregarIndice(dir);
  const dup = (l) => l.filter((x, i) => l.indexOf(x) !== i);
  const sit = Object.fromEntries(Object.values(idx).filter(doLote).map((i) => [i.chave, i.situacao]));
  console.log(JSON.stringify({ enviadas: env.length, enviadas_repetidas: dup(env), processadas: proc.length, processadas_repetidas: dup(proc), situacao: sit }, null, 1));
} else { console.error('modo: encher | consumir | relatorio'); process.exit(2); }
