import { ID_SESSAO } from '../harness/log.mjs';
import { recusa, sha } from '../onda2/comum.mjs';

export { comTravaAgenda } from '../harness/log.mjs';

const CAMPOS = ['inicio', 'fim', 'depende_de', 'rev'];
const ENVELOPE = ['sessao', ...CAMPOS, 'confirmacao'];
const falta = () => ({ inicio: null, fim: null, depende_de: [], rev: 0 });
const idValido = id => typeof id === 'string' && ID_SESSAO.test(id);
const objeto = p => p !== null && typeof p === 'object' && !Array.isArray(p);

function dataCivil(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [a, m, d] = v.split('-').map(Number);
  if (a < 1900 || a > 9999 || m < 1 || m > 12 || d < 1) return false;
  const bissexto = a % 4 === 0 && (a % 100 !== 0 || a % 400 === 0);
  return d <= (m === 2 ? (bissexto ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31);
}

function falha(p, id) {
  if (!CAMPOS.every(c => Object.hasOwn(p, c)) || !Number.isSafeInteger(p.rev) || p.rev < 0) {
    return { status: 400, codigo: 'agenda_entrada_invalida', mensagem: 'Revisão ou campos da agenda inválidos.' };
  }
  const datas = (p.inicio === null && p.fim === null)
    || (dataCivil(p.inicio) && dataCivil(p.fim) && p.inicio <= p.fim);
  if (!datas) return { status: 400, codigo: 'agenda_data_invalida', mensagem: 'Informe duas datas civis válidas na ordem ou deixe as duas vazias.' };
  if (!Array.isArray(p.depende_de) || p.depende_de.length > 5 || p.depende_de.some(d => !idValido(d) || d === id)
    || new Set(p.depende_de).size !== p.depende_de.length) {
    return { status: 422, codigo: 'agenda_dependencia_invalida', mensagem: 'Use até cinco dependências únicas de outras tarefas.' };
  }
  return null;
}

export function normalizarAgenda(corpo) {
  if (!objeto(corpo) || Object.keys(corpo).some(k => !ENVELOPE.includes(k)) || !Object.hasOwn(corpo, 'sessao')
    || !idValido(corpo.sessao) || (Object.hasOwn(corpo, 'confirmacao') && typeof corpo.confirmacao !== 'string')) {
    recusa(400, 'Pedido de agenda inválido.', { codigo: 'agenda_entrada_invalida' });
  }
  const e = falha(corpo, corpo.sessao);
  if (e) recusa(e.status, e.mensagem, { codigo: e.codigo });
  return { sessao: corpo.sessao, inicio: corpo.inicio, fim: corpo.fim, depende_de: [...corpo.depende_de],
    rev: corpo.rev, confirmacao: corpo.confirmacao || '' };
}

export function agendaCrua(eventos) {
  for (let i = eventos.length - 1; i >= 0; i--) {
    const e = eventos[i], p = e.payload;
    if (e.type !== 'task.schedule' || e.origin !== 'tela' || !Number.isSafeInteger(e.seq) || e.seq < 1
      || !objeto(p) || Object.keys(p).some(k => !CAMPOS.includes(k)) || falha(p, e.session_id) || p.rev >= e.seq) continue;
    return { inicio: p.inicio, fim: p.fim, depende_de: [...p.depende_de], rev: e.seq };
  }
  return falta();
}

export function avaliarGrafo({ sessao, depende_de, lerAgenda }) {
  const vistos = new Map(), pilha = new Set([sessao]);
  let ciclo = false, limite = false;
  function visita(id) {
    if (pilha.has(id)) { ciclo = true; return; }
    if (vistos.has(id)) return;
    if (vistos.size >= 200) { limite = true; return; }
    const p = lerAgenda(id);
    vistos.set(id, p ? [p.rev, p.depende_de] : null);
    if (!p) return;
    pilha.add(id);
    for (const de of p.depende_de) { if (limite) break; visita(de); }
    pilha.delete(id);
  }
  for (const de of depende_de) visita(de);
  // As agendas são lidas diretamente dos logs sob a trava. A assinatura é
  // só para a confirmação, não uma coleção persistida ou um índice de agenda.
  const assinatura = sha(JSON.stringify([ciclo, limite, [...vistos].sort((a, b) => a[0] < b[0] ? -1 : 1)]));
  return { assinatura, ciclo, limite };
}
