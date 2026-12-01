// Onda 1 · cauda de log por serviço (F56). Só `journalctl --user`, só unidade da lista fechada, texto de busca nunca vira argumento.
import { roda, limpa as limpaPadrao, inteiro, tenta, Recusa } from './comum.mjs';
import { UNIDADE } from './servicos.mjs';

export const NIVEIS = { erro: 3, aviso: 4, info: 6, tudo: 7 };
export const MAX_LINHAS = 500;
const NOME_NIVEL = ['emergência', 'alerta', 'crítico', 'erro', 'aviso', 'nota', 'info', 'depuração'];

export async function cauda({ servico, nivel = 'tudo', busca = '', linhas } = {}, { permitidos, exec, limpa = limpaPadrao } = {}) {
  if (typeof servico !== 'string' || !UNIDADE.test(servico) || !permitidos?.has(servico)) throw new Recusa(400, 'serviço fora da lista');
  if (!Object.hasOwn(NIVEIS, nivel)) throw new Recusa(400, 'nível inválido');
  if (typeof busca !== 'string' || busca.length > 100) throw new Recusa(400, 'busca acima de 100 caracteres');
  const n = inteiro(linhas, 100, 1, MAX_LINHAS), termo = busca.trim().toLowerCase();
  // Com busca, lê uma janela maior e filtra aqui: o termo não chega ao journalctl (sem --grep: nem injeção, nem regex caro).
  const janela = termo ? 4000 : n;
  const bruto = await roda('journalctl', ['--user', `--unit=${servico}`, `--lines=${janela}`, `--priority=${NIVEIS[nivel]}`, '--output=json', '--no-pager'], { exec, max: 32 << 20, timeout: 8000 });
  if (bruto === null) return { servico, linhas: null, erro: 'journalctl não respondeu', fonte: 'journalctl --user' };
  let registros = bruto.split('\n').map((l) => tenta(() => JSON.parse(l), null)).filter(Boolean).map((r) => {
    const m = Array.isArray(r.MESSAGE) ? Buffer.from(r.MESSAGE).toString('utf8') : String(r.MESSAGE ?? ''); // mensagem não UTF-8 chega como lista de bytes
    const p = inteiro(r.PRIORITY, 6, 0, 7);
    return { ts: Math.round(Number(r.__REALTIME_TIMESTAMP) / 1000) || null, prioridade: p, nivel: NOME_NIVEL[p], pid: Number(r._PID) || null, texto: limpa(m).slice(0, 2000) };
  });
  const lidas = registros.length;
  if (termo) registros = registros.filter((r) => r.texto.toLowerCase().includes(termo));
  return { servico, nivel, busca: termo || null, lidas, achadas: registros.length, linhas: registros.slice(-n), limite: n, fonte: 'journalctl --user' };
}
