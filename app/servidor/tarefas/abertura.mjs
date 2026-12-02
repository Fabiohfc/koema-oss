// TIME-PORTATIL 1.1.4 · itens 6.2 e 6.3 (espec evidencias/time-portatil-114/ESPEC-itens-6-7.md, regras R3-B, R3-E, R4-2, R4-3, R5-3, R5-4).
// Retomada após fechar o app: no máximo 1 por partida, só com o motor respondendo, reserva no log ANTES de enviar (queda depois da
// reserva nunca reenvia). Abertura: fotografia atual do que está pendente, um item por conversa.
import { tarefaDe } from './tarefa.mjs';

export const ORIGEM_RETOMADA = 'retomada_auto';
const doTurno = (ev, turno, tipo) => ev.filter((e) => e.type === tipo && e.turn === turno);
// F4: origem por marca POSITIVA. Automático = turn.start com cliente retomada_auto (gravado antes do message.user). Humano = turn.start sem
// essa marca E message.user presente (a ponte grava `cliente` em todo pedido da tela, então só a marca automática distingue). Turno sem message.user (queda entre os dois eventos) é ambíguo: nunca elegível.
const ehAutomatico = (ev, turno) => doTurno(ev, turno, 'turn.start').some((e) => [ORIGEM_RETOMADA, 'continua_auto'].includes(e.payload?.cliente?.id))
  || doTurno(ev, turno, 'message.user').some((e) => [ORIGEM_RETOMADA, 'continua_auto'].includes(e.payload?.origem));
const ehHumano = (ev, turno) => !ehAutomatico(ev, turno) && doTurno(ev, turno, 'turn.start').some((e) => e.origin === 'tela') && doTurno(ev, turno, 'message.user').some((e) => e.origin === 'tela'); // registro confiável: origem 'tela' gravada pelo servidor
const reservado = (ev, turno) => ev.some((e) => e.type === 'ui.retomada_auto' && e.payload?.turno_origem === turno);
const depoisDe = (ev, turno) => ev.some((e) => e.type === 'turn.start' && e.turn > turno);

/** Conversas elegíveis à retomada (R3-B), da interrupção mais recente para a mais antiga. */
export function elegiveis(harness, ignorar = () => false) {
  const out = [];
  for (const { sessao } of harness.sessoes()) {
    if (ignorar(sessao)) continue;
    const ev = harness.logDe(sessao).eventos(), t = tarefaDe(ev);
    if (!t || t.estado === 'concluida') continue;
    const fim = ev.findLast((e) => e.type === 'turn.end');
    if (fim?.payload?.reason !== 'interrupted' || fim.payload.retomada !== true) continue;
    if (!ehHumano(ev, fim.turn) || reservado(ev, fim.turn) || depoisDe(ev, fim.turn)) continue;
    out.push({ sessao, turno: fim.turn, objetivo: t.objetivo, ts: fim.ts ?? 0 });
  }
  return out.sort((a, b) => b.ts - a.ts);
}

/** Na partida do portátil: retoma no máximo UMA tarefa. `motorResponde(sessao, turno)` = sondagem do transporte DA conversa (R4-2).
 *  F4: `transporte(sessao, turno)` (síncrono) devolve a identidade do transporte que o envio vai usar (ou null = não retoma); ela é lida
 *  antes da sonda e RELIDA junto com a elegibilidade, sem await no meio: mudou, não reserva. Devolve [{ sessao, turno }]. */
export async function retomarNaPartida({ harness, motorResponde, transporte = null, soLeitura = false, ignorar = () => false }) {
  if (soLeitura) return [];
  const [alvo] = elegiveis(harness, ignorar).filter((x) => !transporte || transporte(x.sessao, x.turno)); // F4 r6: incompatível não bloqueia outra elegível
  if (!alvo) return [];
  const id = transporte ? transporte(alvo.sessao, alvo.turno) : true;
  if (!id || !(await motorResponde(alvo.sessao, alvo.turno))) return [];
  // R5-3 + F4: depois do await, relê TUDO (tarefa, objetivo, elegibilidade, reserva) e reserva sem outro await no meio — no laço de
  // eventos do Node isso é exclusivo frente ao início de outro turno.
  const agora = elegiveis(harness, ignorar).find((x) => x.sessao === alvo.sessao && x.turno === alvo.turno);
  if (!agora || (transporte && transporte(alvo.sessao, alvo.turno) !== id)) return [];
  const log = harness.logDe(alvo.sessao);
  log.acrescenta('ui.retomada_auto', { turno_origem: alvo.turno, ...(transporte ? { transporte: id } : {}) }); // F4 r7: o despacho confere esta identidade antes de gerar
  let r; try { r = harness.enviar(alvo.sessao, `Retomando de onde parei: ${agora.objetivo}`, { id: ORIGEM_RETOMADA, tipo: 'automação' }); }
  catch { return []; } // reserva consumida: a tarefa aparece parada na abertura (R4-2)
  return [{ sessao: alvo.sessao, turno: r.turno }];
}

const parada = (ev, t) => {
  if (t.estado === 'parou') return true;
  const fim = ev.findLast((e) => e.type === 'turn.end');
  if (!fim || ev.some((e) => e.type === 'turn.start' && e.turn > fim.turn)) return false; // F4: há turno mais novo em curso: não está parada
  if (fim.payload?.reason === 'interrupted' && fim.payload.retomada === true) return true;
  if (ev.some((e) => e.type === 'ui.aviso_capacidade' && e.turn === fim.turn)) return true;
  return fim.payload?.reason === 'error' && ehAutomatico(ev, fim.turn);
};

/** GET /abertura (R3-E, R4-3): `itens` deduplicado por conversa, prioridade retomada > aprovação > tarefa parada. `retomadas` = Map sessao→turno. */
export function abertura({ harness, retomadas = new Map(), ignorar = () => false }) {
  const itens = [];
  for (const { sessao, titulo } of harness.sessoes()) {
    if (ignorar(sessao)) continue;
    const ev = harness.logDe(sessao).eventos(), p = harness.desde(sessao).projecoes, t = tarefaDe(ev);
    const emCurso = p.turnos?.findLast?.((t) => t.estado === 'rodando')?.turno ?? null;
    const tipo = retomadas.get(sessao) === emCurso && emCurso !== null ? 'retomada'
      : p.aprovacoes?.some((a) => a.estado === 'pendente') ? 'aprovacao'
        : t && t.estado !== 'concluida' && parada(ev, t) ? 'tarefa_parada' : null;
    if (tipo) itens.push({ conversa: sessao, titulo: t?.objetivo || titulo || sessao, tipo });
  }
  return { itens, N: itens.length };
}
