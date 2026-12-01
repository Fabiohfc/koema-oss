import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const leitura = { listar: 'listar', motores: 'motores', estado: 'estado', arquivo: 'arquivo', mensagens: 'mensagens' };
const escrita = { ligar: 'ligar', novo: 'criar', fonte: 'fonte', executar: 'executar', cancelar: 'cancelar', reconciliar: 'reconciliar', previa: 'previa' };

export async function executarCli(args, { fetchImpl = fetch, saida = console.log } = {}) {
  if (!args.length || args.includes('--help')) {
    saida('Uso: node scripts/criar-projeto.mjs listar|motores|estado|mensagens|arquivo|ligar|novo|fonte|executar|cancelar|reconciliar|previa [--id ID] [--nome ARQUIVO] [--input JSON] [--base http://127.0.0.1:3030]');
    saida('Saída JSON. Mutações usam o mesmo contrato da interface. Executar exige confirmação; este CLI não libera aprovações.');
    return 0;
  }
  const [comando, ...resto] = args;
  if (!(comando in leitura) && !(comando in escrita)) throw new Error('Comando desconhecido.');
  const opcoes = {};
  for (let indice = 0; indice < resto.length; indice += 2) {
    if (!['--base', '--id', '--nome', '--input'].includes(resto[indice]) || !resto[indice + 1] || opcoes[resto[indice]]) throw new Error('Opção inválida ou repetida.');
    opcoes[resto[indice]] = resto[indice + 1];
  }
  const base = new URL(opcoes['--base'] || 'http://127.0.0.1:3030');
  if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw new Error('Use somente a ponte local em 127.0.0.1.');
  const pagina = await fetchImpl(base, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!pagina.ok) throw new Error('A ponte local não respondeu.');
  const token = /<meta name="koema-token" content="([0-9a-f]{64})"/.exec(await pagina.text())?.[1];
  if (!token) throw new Error('Token da ponte não encontrado; nenhuma ação enviada.');
  const rota = new URL('/api/k/d/projetos/' + (leitura[comando] || escrita[comando]), base);
  const init = { headers: { 'x-koema-token': token }, redirect: 'error', signal: AbortSignal.timeout(40000) };
  if (comando in escrita) {
    if (!opcoes['--input']) throw new Error('Informe --input com o JSON do pedido; nenhuma mutação é inferida.');
    const corpo = JSON.parse(fs.readFileSync(opcoes['--input'], 'utf8'));
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) throw new Error('O pedido precisa ser um objeto JSON.');
    init.method = 'POST';
    init.headers.origin = base.origin;
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(corpo);
  } else {
    if (opcoes['--id']) rota.searchParams.set('id', opcoes['--id']);
    if (opcoes['--nome']) rota.searchParams.set('nome', opcoes['--nome']);
  }
  const resposta = await fetchImpl(rota, init);
  const dado = await resposta.json();
  saida(JSON.stringify({ status: resposta.status, ...dado }));
  return resposta.ok ? 0 : resposta.status === 428 ? 2 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  executarCli(process.argv.slice(2)).then(codigo => { process.exitCode = codigo; }).catch(erro => {
    console.error(JSON.stringify({ erro: erro.message }));
    process.exitCode = 1;
  });
}
