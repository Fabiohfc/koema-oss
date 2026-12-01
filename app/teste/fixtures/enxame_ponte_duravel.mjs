import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { criarEnxame, registrarEnxame } from '../../servidor/assinaturas/enxame.mjs';
import { trava } from '../../servidor/assinaturas/assinaturas.mjs';
import { criarRoteador, recusa } from '../../servidor/onda2/comum.mjs';

const dados = process.env.LAB_DADOS, rastro = join(dados, 'rastro.jsonl');
const arq = nome => join(dados, nome), token = 'token-enxame-bancada';
const leer = nome => existsSync(arq(nome)) ? readFileSync(arq(nome), 'utf8') : '';
const contas = Array.from({ length: Number(process.env.LAB_CONTAS || 1) }, (_, i) => ({
  id: 'lab-' + (i + 1), nome: 'Conta sintética ' + (i + 1), modelo: 'modelo-sintetico',
}));
const log = valor => appendFileSync(rastro, JSON.stringify(valor) + '\n');
const rel = clone => JSON.stringify({
  clone_id: clone, mode: 'map-reduce', assigned_lens_or_shard: 'fatia de teste',
  status: 'succeeded', summary: 'SAIDA_DO_PROVEDOR_NAO_GRAVADA',
  key_findings: [], verification: { method: 'unverified', passed: false, details: 'fixture' },
  traps_encountered: [], recommended_next_action: 'Conferir',
});
function executar(conta, { texto, sinal }) {
  const id = texto.match(/"clone_id":"([^"]+)"/)?.[1];
  const briefing = texto.split('Missão desta fatia:\n')[1];
  if (process.env.LAB_QUEDA_PRE_SPAWN==='1') {
    log({ e:'intencao-sem-spawn', id, conta });
    process.kill(process.pid, 'SIGKILL');
  }
  if (briefing === 'corrida' && !existsSync(arq('corrida-ja'))) {
    writeFileSync(arq('corrida-ja'), '');
    log({ e: 'ocupada', id, conta });
    recusa(409, 'ocupada', { ocupacao_assinatura: true });
  }
  log({ e: 'iniciou', id, conta, briefing });
  if (briefing === 'quota') return Promise.resolve({ estado: 'erro', bloqueio: 'limite', texto: 'ERRO_BRUTO_NAO_GRAVADO' });
  if (!briefing.startsWith('lento-')) return Promise.resolve({ estado: 'fim', texto: rel(id) });
  const processo = String.raw`
    const {appendFileSync}=require('node:fs');
    const [a,id]=process.argv.slice(1);
    const e=(estado)=>appendFileSync(a,JSON.stringify({e:estado,id,pid:process.pid})+'\n');
    process.once('SIGTERM',()=>{e('filho-abortado');process.exit(0)});
    e('filho-iniciou');
    setTimeout(()=>e('filho-concluiu'),1300);
  `;
  const p = spawn(process.execPath, ['-e', processo, rastro, id], { detached: true, stdio: 'ignore' });
  const abortar = () => p.kill('SIGTERM');
  sinal.addEventListener('abort', abortar, { once: true });
  if (sinal.aborted) abortar();
  return new Promise((ok, falhou) => {
    p.once('error', falhou);
    p.once('close', () => {
      sinal.removeEventListener('abort', abortar);
      ok(sinal.aborted ? { estado: 'cancelada' } : { estado: 'fim', texto: rel(id) });
    });
  });
}

const somente = process.env.LAB_SO_LEITURA === '1', hosts = new Set();
const r = criarRoteador({ token, hosts, soLeitura: somente });
const fila = criarEnxame({
  ...(somente || process.env.LAB_MODELO_RAM ? {} : { arquivoFila: arq('enxame/fila.sqlite') }),
  listar: () => contas,
  ativas: () => (leer('ocupa') === '*' ? contas : contas.filter(a => leer('ocupa').split(',').includes(a.id)))
    .map(a => ({ assinatura: a.id })),
  executar, trava: c => trava(c, c.conversa && leer('marcada') === c.conversa ? ['marca_servidor'] : []),
  agora: () => Number(leer('agora')) || Date.now(),
  capacidade: Number(process.env.LAB_CAPACIDADE || 3), esperaMs: 10,
  maxLotes: Number(process.env.LAB_MAX_LOTES || 24), maxRecibos: Number(process.env.LAB_MAX_RECIBOS || 4096),
});
if (!somente) registrarEnxame(r, fila);
const srv = createServer(async (req, res) => {
  if (!(await r.atende(req, res))) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{}'); }
});
srv.listen(0, '127.0.0.1', () => {
  const host = '127.0.0.1:' + srv.address().port;
  hosts.add(host);
  console.log(JSON.stringify({ host, pid: process.pid }));
});
process.once('SIGTERM', () => {
  fila.encerrar();
  srv.close();
  setTimeout(() => process.exit(0), 85);
});
