// Harness (D492, onda 2) · caixa única "precisa de mim": PROJEÇÃO, só leitura e contagem. Junta, por sessão e no total, o que
// espera o Fábio DENTRO do harness. A tela soma as outras fontes (decisões do painel, sessões do tmux). Função pura: não grava.
// "Lida" e "adiar" são eventos da TELA no log da sessão (`attention.read`, `attention.snoozed`); adiar não resolve nada: o item
// volta na hora marcada, e prazo de aprovação e janela de regra continuam correndo.
// Mensagens canônicas já gravadas em logs: manter os literais históricos sem
// importar adaptadores (o projetor não pode acionar arquivos, modelos ou rede).
const RECUSAS_CONHECIDAS = new Set([
  'Conversa confidencial: só modelo local. Nada foi enviado à assinatura.',
  'Conversa confidencial: só fontes locais. Nada foi enviado para fora desta máquina.',
]);

const ANTIGA = 7 * 86_400_000, MAX_ARQUIVADOS = 100;
const ehRecusa = (t) => t.estado === 'error' && (!t.falha || t.falha.tipo === 'privacidade') && RECUSAS_CONHECIDAS.has(t.erro);
const ordemDe = (i) => i.tipo === 'revisao' ? ORDEM.length : ORDEM.indexOf(i.tipo);
export const LIMITES_CAIXA = Object.freeze({ adiarMaxMs: 7 * 86_400_000 });
const ORDEM = ['aprovacao', 'pergunta', 'plano', 'ajuda', 'fila', 'regra_criada', 'memoria'];
const ALVO = (r) => (r.alvo.tipo === 'ferramenta' ? 'toda chamada' : r.alvo.caminho);

// `p` = projetar(eventos); `regras` = regras a conferir cuja origem é esta sessão; `agora` = número (ms).
export function itensDaSessao({ eventos, p, agora, regras = [] }) {
  const ts = new Map(), adiado = new Map(), enviados = new Set(), itens = [], arquivo = [], restaurado = new Set(), refaz = new Map();
  let lidoAte = 0, ultimo = 0, novidade = 0, pausa = null, estouro = null, nasceuTarefa = false, fecho = null;
  for (const e of eventos) {
    const d = e.payload || {}, tela = e.origin === 'tela';
    if (e.type === 'attention.read') { if (tela) lidoAte = Math.max(lidoAte, Number(d.ate_seq) || 0); continue; }
    if (e.type === 'attention.snoozed') { if (tela) adiado.set(d.item, Number(d.ate) || 0); continue; }
    if (e.type === 'attention.restored' || e.type === 'attention.rearchived') {
      if (tela && typeof d.item === 'string') {
        if (e.type === 'attention.restored') restaurado.add(d.item);
        else restaurado.delete(d.item);
      }
      continue;
    }
    // Uma tarefa acompanhada por sessão, como em tarefas/tarefa.mjs.
    if (e.type === 'task.marked' && tela) { nasceuTarefa = true; fecho = null; }
    else if (e.type === 'task.closed' && tela && nasceuTarefa && !fecho) fecho = e;
    else if (e.type === 'plan.proposed') nasceuTarefa = true;
    if (e.type === 'ui.refazer' && tela && Number.isInteger(d.de) && d.de > 0 && Number.isInteger(d.para) && d.para === e.turn && d.para > d.de) refaz.set(d.para, d.de);
    ultimo = e.seq;
    // rodada 8: "não lida" é resposta nova. O que a própria pessoa fez na tela (revogar regra, exportar, trocar modo) e as anotações da ponte (`ui.*`) não marcam a conversa.
    if (!tela && !e.type.startsWith('ui.')) novidade = e.seq;
    if (e.type === 'approval.ask') ts.set(d.id, e);
    else if (e.type === 'inbox.paused') pausa = e;
    else if (e.type === 'context.overflow') estouro = e.turn;
    else if (e.type === 'memory.candidate.sent' && d.ok === true) enviados.add(d.id);
  }
  const poe = (i) => itens.push({ ...i, adiado_ate: adiado.get(i.id) > agora ? adiado.get(i.id) : null });
  for (const a of p.aprovacoes) if (a.estado === 'pendente') poe({ id: `aprovacao:${a.id}`, tipo: 'aprovacao', titulo: `aprovar ${a.ferramenta}`, desde: ts.get(a.id)?.ts ?? null, prazo: a.expira, turno: a.turno, ref: a.id });
  for (const q of p.perguntas || []) if (q.estado === 'pendente') poe({ id: `pergunta:${q.id}`, tipo: 'pergunta', titulo: `responder: ${q.pergunta.slice(0, 80)}`, desde: q.desde, prazo: q.expira, turno: q.turno, ref: q.id });
  const pl = p.plano.atual;
  if (pl?.estado === 'proposto') poe({ id: `plano:${pl.id}`, tipo: 'plano', titulo: `revisar plano (${pl.passos.length} passo${pl.passos.length === 1 ? '' : 's'})`, desde: eventos[pl.seq - 1]?.ts ?? null, turno: pl.turno, ref: pl.id });
  const t = p.turnos.at(-1);
  if (p.fila.pausada && p.fila.itens.length) poe({ id: `fila:${pausa?.seq ?? 0}`, tipo: 'fila', titulo: `fila parada (${p.fila.motivo || 'sem motivo'}): ${p.fila.itens.length} mensagem${p.fila.itens.length === 1 ? '' : 's'}`, desde: pausa?.ts ?? null, n: p.fila.itens.length });
  for (const r of regras) poe({ id: `regra:${r.id}`, tipo: 'regra_criada', titulo: `regra criada: confira (${r.ferramenta} · ${ALVO(r)})`, desde: r.criada, vale_de: r.vale_de, expira: r.expira, ref: r.id });
  for (const e of eventos) {
    if (e.type !== 'memory.candidates') continue;
    const n = (e.payload.candidatos || []).filter((c) => !enviados.has(c.id)).length;
    if (n) poe({ id: `memoria:${e.seq}`, tipo: 'memoria', titulo: `${n} candidato${n === 1 ? '' : 's'} a memória aguardando clique`, desde: e.ts, n });
  }
  for (const q of p.perguntas || []) {
    if (q.estado !== 'respondida' || typeof q.resposta !== 'string' || !q.resposta.trim()) continue;
    arquivo.push({ id: `pergunta:${q.id}`, tipo: 'pergunta', titulo: `Pergunta respondida: ${q.pergunta.slice(0, 80)}`, arquivado_em: q.em, motivo: 'pergunta_respondida', turno: q.turno });
  }
  if (fecho) arquivo.push({ id: `tarefa:${fecho.seq}`, tipo: 'tarefa', titulo: 'Tarefa concluída', arquivado_em: fecho.ts, motivo: 'tarefa_encerrada' });

  // Só os dois textos emitidos pelas travas conhecidas são passíveis de envelhecer.
  // Recuperação tem nexo causal: Refazer registra de qual turno veio a nova resposta.
  const tarefaAtiva = nasceuTarefa && !fecho;
  const semAcao = itens.length === 0 && !p.fila.itens.length && !tarefaAtiva && p.status === 'idle';
  const respondido = new Set(p.mensagens.filter((m) => m.papel === 'assistant' && m.texto?.trim() && !m.chamadas?.length).map((m) => m.turno));
  const resolveu = new Map();
  for (const turn of p.turnos) {
    if (turn.estado !== 'completed' || !respondido.has(turn.turno)) continue;
    for (let de = refaz.get(turn.turno); de != null && !resolveu.has(de); de = refaz.get(de)) resolveu.set(de, turn.fim);
  }
  for (const turn of p.turnos) {
    if (!ehRecusa(turn)) continue;
    const recuperada = resolveu.get(turn.turno);
    const antiga = (semAcao || restaurado.has(`ajuda:${turn.turno}`)) && Number.isFinite(turn.fim) && agora - turn.fim >= ANTIGA;
    if (recuperada != null || antiga) arquivo.push({ id: `ajuda:${turn.turno}`, tipo: 'ajuda', titulo: turn.erro,
      arquivado_em: recuperada ?? turn.fim + ANTIGA, motivo: 'recusa_confidencial', turno: turn.turno });
  }
  if (t?.estado === 'error' && !arquivo.some((i) => i.id === `ajuda:${t.turno}`)) {
    poe({ id: `ajuda:${t.turno}`, tipo: 'ajuda', titulo: t.erro || 'o turno parou com erro',
      motivo: ehRecusa(t) ? 'recusa_confidencial' : estouro === t.turno ? 'estouro_de_contexto' : 'erro', desde: t.fim, turno: t.turno });
  }

  const arquivados = arquivo.filter((i) => !restaurado.has(i.id));
  for (const i of arquivo) if (restaurado.has(i.id)) itens.push({ ...i, tipo_arquivo: i.tipo, tipo: 'revisao', desde: i.arquivado_em, adiado_ate: null });
  itens.sort((a, b) => ordemDe(a) - ordemDe(b) || (a.desde ?? 0) - (b.desde ?? 0));
  const abertos = itens.filter((i) => !i.adiado_ate), tem = (...tipos) => abertos.some((i) => tipos.includes(i.tipo));
  // trabalhando: turno em curso · esperando_voce: há resposta sua pendente · bloqueada: parou e não anda sem você · ociosa: nada aberto
  const estado = p.status === 'waiting_approval' || tem('aprovacao', 'pergunta', 'plano') ? 'esperando_voce' : p.status === 'running' ? 'trabalhando'
    : tem('ajuda', 'fila') ? 'bloqueada' : abertos.length ? 'esperando_voce' : 'ociosa';
  return { estado, lida: novidade <= lidoAte, ultimo_seq: ultimo, itens, arquivados, abertos: abertos.length, adiados: itens.length - abertos.length };
}

// Total entre sessões. Vazio continua sendo resposta ("nada esperando você"): a caixa nunca some.
export function juntar(sessoes) {
  const itens = sessoes.flatMap((s) => s.itens.map((i) => ({ sessao: s.sessao, ...i }))), abertos = itens.filter((i) => !i.adiado_ate);
  const por_tipo = Object.fromEntries(ORDEM.map((k) => [k, abertos.filter((i) => i.tipo === k).length]));
  const revisoes = abertos.filter((i) => i.tipo === 'revisao').length;
  if (revisoes) por_tipo.revisao = revisoes;
  const arquivados = sessoes.flatMap((s) => (s.arquivados || []).map((i) => ({ sessao: s.sessao, ...i })))
    .sort((a, b) => (b.arquivado_em || 0) - (a.arquivado_em || 0) || a.sessao.localeCompare(b.sessao));
  const por_estado = Object.fromEntries(['trabalhando', 'esperando_voce', 'bloqueada', 'ociosa'].map((k) => [k, sessoes.filter((s) => s.estado === k).length]));
  return { total: abertos.length, adiados: itens.length - abertos.length, nao_lidas: sessoes.filter((s) => !s.lida).length, por_tipo, por_estado, arquivados_total: arquivados.length, arquivados: arquivados.slice(0, MAX_ARQUIVADOS),
    itens: abertos.sort((a, b) => ordemDe(a) - ordemDe(b) || (a.prazo ?? a.desde ?? 0) - (b.prazo ?? b.desde ?? 0)), sessoes: sessoes.map(({ arquivados: _arquivo, ...s }) => s) };
}
