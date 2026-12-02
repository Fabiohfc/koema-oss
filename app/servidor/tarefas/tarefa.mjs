// Onda núcleo 2 (item 3) · VISÃO ÚNICA DE TAREFA. A tarefa é uma PROJEÇÃO DE LEITURA do registro da conversa (o mesmo `.jsonl` de onde saem
// a Conversa, a linha do tempo e "Precisa de você"): não existe estado próprio de tarefa que possa divergir do que aconteceu.
// Uma conversa vira tarefa por (a) gesto do dono, "acompanhar como tarefa" (evento `task.marked`, só vale com origem `tela`), ou (b) quando
// um turno abre plano (`plan.proposed`). As ÚNICAS escritas são três eventos da tela: `task.marked`, `task.closed` e `task.schedule`. Marcar de novo reabre.
// Tudo o que aparece aqui (objetivo, etapas, bloqueio, resultado) é texto do registro: a tela mostra como texto, nunca como marcação.
// P0d acrescenta task.created, de origem servidor, somente depois do cartão para frente/tarefa portátil. Não simula task.marked da tela.
// Projeção pura, duas leituras e três escritas locais. A coordenação da agenda fica no seu próprio módulo.
import { identidadeDosEventos, projetar } from '../harness/log.mjs';
import { itensDaSessao } from '../harness/caixa.mjs';
import { exigeConfirmacaoAgenda, recusa, sha } from '../onda2/comum.mjs';
import { ID_SESSAO } from '../harness/log.mjs';
import { agendaCrua, avaliarGrafo, comTravaAgenda, normalizarAgenda } from './agenda.mjs';
import { P } from '../harness/rotas.mjs';

export const LIMITES_TAREFA = Object.freeze({ criterio: 300, texto: 240, itens: 40, lista: 200 });
export const ESTADOS_TAREFA = Object.freeze(['esperando', 'andando', 'parou', 'concluida']); // a ordem é a da tela: primeiro o que depende do dono
const linha = (v, n = LIMITES_TAREFA.texto) => { const t = String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const TIPO_BLOQUEIO = { aprovacao: 'cartao', pergunta: 'pergunta', plano: 'plano', fila: 'fila', ajuda: 'erro' };

// `eventos` = registro inteiro de UMA conversa. Devolve null se a conversa não é tarefa. `detalhe: true` acrescenta linha do tempo e resultado.
export function tarefaDe(eventos, { agora = Date.now(), detalhe = false } = {}) {
  let criterio = null, primeira = null, fecho = null, primeiroPlano = null, objetivoMarcado = null, paradaObjetivo = null; // `primeira` fixa o nascimento (e o objetivo); marcar de novo só reabre ou troca o critério
  for (const e of eventos) {
    if (e.type === 'task.created' && e.origin === 'servidor') { primeira ??= e; }
    else if (e.type === 'task.marked') { if (e.origin === 'tela') { primeira ??= e; fecho = null; paradaObjetivo = null; if (e.payload?.objetivo === true) objetivoMarcado = e; if (e.payload?.criterio) criterio = e.payload.criterio; } } // marcar de novo reabre; evento que não veio da tela não vale
    else if (e.type === 'task.closed') { if (e.origin === 'tela' || (e.origin === 'servidor' && e.payload?.objetivo === true && objetivoMarcado && eventos.some(j => j.seq === e.seq - 1 && j.type === 'objetivo.juiz' && j.origin === 'servidor' && j.payload?.cumprido === true))) fecho = e; }
    else if (e.type === 'task.updated' && e.origin === 'servidor' && e.payload?.estado === 'parou' && objetivoMarcado) paradaObjetivo = e;
    else if (e.type === 'plan.proposed' && !primeiroPlano) primeiroPlano = e;
  }
  const nasce = [primeira, primeiroPlano].filter(Boolean).sort((a, b) => a.seq - b.seq)[0];
  if (!nasce) return null;
  const p = projetar(eventos), sessao = eventos[0]?.session_id ?? null, pl = p.plano.atual, ultimoTurno = p.turnos.at(-1);
  const pedidoDe = (turno) => p.mensagens.find((m) => m.papel === 'user' && m.turno === turno)?.texto;
  const objetivo = linha(primeira?.payload?.proximo || pl?.titulo || pedidoDe(nasce.turn) || p.mensagens.findLast((m) => m.papel === 'user' && m.seq <= nasce.seq)?.texto || p.mensagens.find((m) => m.papel === 'user')?.texto || '(sem pedido registrado)');
  // etapas: o plano e a lista de tarefas que o harness já mantém; sem eles, cada turno é uma etapa
  const etapas = p.tarefas.length ? p.tarefas.map((t) => ({ n: t.n, texto: linha(t.texto), estado: t.estado, de: 'plano' }))
    : pl?.passos?.length ? pl.passos.map((x, i) => ({ n: i + 1, texto: linha(x.texto), estado: pl.estado === 'proposto' ? 'a decidir' : 'pendente', de: 'plano' }))
      : p.turnos.map((t) => ({ n: t.turno, texto: linha(pedidoDe(t.turno) || `turno ${t.turno}`), estado: t.estado === 'completed' ? 'feita' : t.estado === 'rodando' ? 'em_andamento' : 'parou', de: 'turno', turno: t.turno }));
  const atual = etapas.find((x) => x.estado === 'em_andamento') ?? etapas.find((x) => ['pendente', 'a decidir', 'parou'].includes(x.estado)) ?? etapas.at(-1) ?? null;
  // bloqueio: o primeiro item ABERTO da caixa "precisa de você" desta conversa (cartão, pergunta, plano, fila, erro), com o ponto exato (seq e turno)
  const caixa = itensDaSessao({ eventos, p, agora }), aberto = caixa.itens.find((i) => !i.adiado_ate && TIPO_BLOQUEIO[i.tipo]);
  const seqDe = (i) => (i.tipo === 'aprovacao' ? eventos.find((e) => e.type === 'approval.ask' && e.payload.id === i.ref)?.seq : i.tipo === 'pergunta' ? eventos.find((e) => e.type === 'question.ask' && e.payload.id === i.ref)?.seq
    : i.tipo === 'plano' ? pl?.seq : i.tipo === 'ajuda' ? eventos.findLast((e) => e.type === 'turn.end' && e.turn === i.turno)?.seq : eventos.findLast((e) => e.type === 'inbox.paused')?.seq) ?? null;
  let estado, bloqueio = null;
  if (fecho) estado = 'concluida';
  else if (paradaObjetivo) { estado = 'parou'; bloqueio = { tipo: 'erro', texto: linha(paradaObjetivo.payload.motivo), desde: paradaObjetivo.ts, prazo: null, turno: ultimoTurno?.turno ?? null, seq: paradaObjetivo.seq, ref: null }; }
  else if (aberto && aberto.tipo !== 'ajuda') { estado = 'esperando'; bloqueio = { tipo: TIPO_BLOQUEIO[aberto.tipo], texto: linha(aberto.titulo), desde: aberto.desde ?? null, prazo: aberto.prazo ?? null, turno: aberto.turno ?? ultimoTurno?.turno ?? null, seq: seqDe(aberto), ref: aberto.ref ?? null }; }
  else if (p.status === 'running') estado = 'andando';
  else if (ultimoTurno && ['error', 'interrupted'].includes(ultimoTurno.estado)) { estado = 'parou'; bloqueio = { tipo: 'erro', texto: linha(ultimoTurno.estado === 'error' ? (ultimoTurno.erro || 'o turno parou com erro') : 'interrompida por você'), desde: ultimoTurno.fim, prazo: null, turno: ultimoTurno.turno, seq: eventos.findLast((e) => e.type === 'turn.end' && e.turn === ultimoTurno.turno)?.seq ?? null, ref: null }; }
  // nada rodando, nada pendente e a tarefa não foi encerrada: a bola está com o dono (conferir e encerrar, ou pedir o próximo passo)
  else { estado = 'esperando'; bloqueio = { tipo: 'conferir', texto: ultimoTurno ? 'a resposta chegou: confira e encerre a tarefa, ou peça o próximo passo' : 'nenhum pedido ainda nesta conversa', desde: ultimoTurno?.fim ?? nasce.ts, prazo: null, turno: ultimoTurno?.turno ?? null, seq: p.mensagens.findLast((m) => m.papel === 'assistant')?.seq ?? null, ref: null }; }
  const feitas = etapas.filter((x) => x.estado === 'feita').length;
  const t = { sessao, objetivo, criterio: criterio ? linha(criterio, LIMITES_TAREFA.criterio) : null, origem: primeira && (!primeiroPlano || primeira.seq <= primeiroPlano.seq) ? (primeira.type === 'task.created' ? 'frente aprovada' : 'gesto') : primeira ? 'plano e gesto' : 'plano',
    estado, desde: nasce.ts, atualizada: eventos.findLast(e => e.type !== 'task.schedule')?.ts ?? nasce.ts, encerrada: fecho ? { em: fecho.ts, nota: fecho.payload?.nota ? linha(fecho.payload.nota) : null } : null,
    etapa: atual ? { n: atual.n, de: etapas.length, texto: atual.texto, estado: atual.estado } : null, etapas_feitas: feitas, etapas_total: etapas.length, bloqueio, agenda: agendaCrua(eventos) };
  if (!detalhe) return t;
  // linha do tempo: só o que conta para acompanhar (pedido, plano, cartão, pergunta, arquivo, comando, erro, resposta final de cada turno), com o seq
  const tempo = [], nomeDe = new Map(), poe = (e, tipo, texto, extra = {}) => tempo.push({ seq: e.seq, em: e.ts, turno: e.turn ?? null, tipo, texto: linha(texto), ...extra });
  for (const e of eventos) {
    const d = e.payload || {};
    switch (e.type) {
      case 'task.created': if (e.origin === 'servidor') poe(e, 'tarefa', `Tarefa criada por ação aprovada: ${d.proximo}`); break;
      case 'task.marked': if (e.origin === 'tela') poe(e, 'tarefa', 'Você passou a acompanhar esta conversa como tarefa'); break;
      case 'task.closed': if (e.origin === 'tela') poe(e, 'tarefa', `Você encerrou a tarefa${d.nota ? `: ${d.nota}` : ''}`); break;
      case 'message.user': poe(e, 'pedido', d.text); break;
      case 'message.end': if (d.text && !(d.tool_calls || []).length) poe(e, 'resposta', d.text); break;
      case 'plan.proposed': poe(e, 'plano', `Plano proposto: ${d.titulo || ''} (${(d.passos || []).length} passos)`); break;
      case 'plan.decided': if (e.origin === 'tela') poe(e, 'plano', `Plano ${{ approved: 'aprovado', rejected: 'recusado', closed: 'encerrado' }[d.decision] || d.decision} por você`); break;
      case 'tool.start': nomeDe.set(d.call_id, d.name); break;
      case 'approval.ask': poe(e, 'cartao', `Pediu a sua aprovação: ${d.ferramenta}`, { ref: d.id }); break;
      case 'approval.reply': poe(e, 'cartao', `Aprovação: ${d.choice === 'negar' ? (d.by === 'prazo' ? 'negada por prazo' : 'negada') : 'aprovada'}`); break;
      case 'question.ask': poe(e, 'pergunta', `Perguntou: ${d.pergunta}`, { ref: d.id }); break;
      case 'question.reply': poe(e, 'pergunta', d.by === 'prazo' ? 'Pergunta ficou sem resposta no prazo' : 'Você respondeu a pergunta'); break;
      case 'file.changed': poe(e, 'arquivo', `${d.existia ? 'Alterou' : 'Criou'} ${d.caminho}`, { caminho: d.caminho }); break;
      case 'side.effect': poe(e, d.tipo === 'caixa' ? 'comando' : 'efeito', d.tipo === 'caixa' ? `Rodou em caixa de areia: ${d.texto} (código ${d.codigo})` : `${d.tipo}: ${d.texto}`); break;
      case 'tool.refused': poe(e, 'recusa', `Recusado pelo servidor (${nomeDe.get(d.call_id) || d.name || 'chamada'}): ${d.motivo}`); break;
      case 'turn.end': if (d.reason === 'error' || d.reason === 'interrupted') poe(e, 'erro', d.reason === 'error' ? `O turno parou: ${d.erro || 'erro'}` : 'Interrompida por você'); break;
      default: break;
    }
  }
  // resultado: arquivos (com a diferença pela rota que já existe), comandos e a saída deles, fontes lidas, a entrega (a última resposta)
  const arquivos = p.turnos.flatMap((x) => x.arquivos.map((a) => ({ turno: x.turno, caminho: a.caminho, acao: a.existia ? 'alterado' : 'criado', bytes: a.bytes_depois, desfeito: x.desfeito === true })));
  const comandos = p.chamadas.filter((c) => c.nome === 'rodar_comando' && c.estado === 'fim' && !c.recusada).map((c) => ({ turno: c.turno, comando: linha(c.args?.comando, 400), ok: c.ok === true, resumo: linha(c.resumo), saida: String(c.saida ?? '').slice(0, 1500) }));
  const lidas = p.chamadas.filter((c) => c.nivel === 1 && c.estado === 'fim' && c.ok === true && c.nome !== 'perguntar' && c.nome !== 'tarefas' && c.nome !== 'propor_plano')
    .map((c) => ({ turno: c.turno, ferramenta: c.nome, alvo: linha(Object.values(c.args || {}).filter((v) => typeof v === 'string').join(' · '), 160), de_fora: p.fontes_externas.includes(c.nome) }));
  const ultima = p.mensagens.findLast((m) => m.papel === 'assistant' && m.texto);
  return { ...t, etapas: etapas.slice(0, LIMITES_TAREFA.itens), tempo: tempo.slice(-LIMITES_TAREFA.lista), tempo_cortada: tempo.length > LIMITES_TAREFA.lista,
    resultado: { arquivos: arquivos.slice(-LIMITES_TAREFA.itens), comandos: comandos.slice(-LIMITES_TAREFA.itens), fontes: lidas.slice(-LIMITES_TAREFA.itens), fontes_de_fora: p.fontes_externas,
      entrega: ultima ? { seq: ultima.seq, turno: ultima.turno, texto: String(ultima.texto).slice(0, 2000), cortada: String(ultima.texto).length > 2000 } : null } };
}

// `ignorar(sessao)`: a ponte diz quais conversas não entram na lista (tiradas da lista pelo dono, sessões de automação).
export function registrarTarefas(roteador, harness, { ignorar = () => false, agora = Date.now, arquivoAgenda = null, soLeitura = false } = {}) {
  const eventos = (id) => harness.eventosDaAgenda ? harness.eventosDaAgenda(id) : harness.logDe(id ?? recusa(400, 'falta a sessão')).eventos();
  const ids = () => harness.idsDaAgenda ? harness.idsDaAgenda() : harness.sessoes().map(s => s.sessao);
  const temTarefa = (ev) => Boolean(ev?.some(e => e.type === 'plan.proposed' || (e.type === 'task.created' && e.origin === 'servidor') || (e.type === 'task.marked' && e.origin === 'tela')));
  function projetaVinculos(t, localiza) {
    if (!t) return null;
    return { ...t, agenda: { ...t.agenda, depende_de: t.agenda.depende_de.map(sessao => {
      const p = localiza(sessao);
      return p ? { sessao, titulo: p.objetivo, concluida: p.estado === 'concluida', indisponivel: false }
        : { sessao, concluida: false, indisponivel: true };
    }) } };
  }
  // A lista é pedida a cada poucos segundos: a projeção de cada conversa é refeita só quando o registro dela cresce (ou o minuto vira, por causa
  // de prazo e de item adiado). É memória de processo, não estado: apagar o mapa não muda nenhuma resposta.
  const memo = new Map();
  const resumoDe = (id) => {
    const ev = eventos(id);
    if (!ev) { memo.delete(id); return null; }
    const chave = `${ev.length}:${Math.floor(agora() / 60_000)}`, m = memo.get(id);
    if (m?.chave === chave) return m.t;
    const t = tarefaDe(ev, { agora: agora() });
    memo.set(id, { chave, t });
    if (memo.size > 2000) memo.delete(memo.keys().next().value);
    return t;
  };
  const listarTarefas = () => { // P1: a mesma lista serve à rota e ao feed ICS
    const ativos = ids().filter(id => !ignorar(id)).map(resumoDe).filter(Boolean)
      .sort((a, b) => ESTADOS_TAREFA.indexOf(a.estado) - ESTADOS_TAREFA.indexOf(b.estado) || (b.atualizada || 0) - (a.atualizada || 0));
    const porId = new Map(ativos.map(t => [t.sessao, t]));
    return ativos.map(t => projetaVinculos(t, id => porId.get(id)));
  };
  roteador.leitura(`${P}/tarefas`, () => {
    const tarefas = listarTarefas();
    return { tarefas, agenda_escrita: Boolean(arquivoAgenda) && !soLeitura,
      por_estado: Object.fromEntries(ESTADOS_TAREFA.map((e) => [e, tarefas.filter((t) => t.estado === e).length])) };
  });
  roteador.leitura(`${P}/tarefa`, (q) => {
    const id = q.get('id');
    if (typeof id !== 'string' || !ID_SESSAO.test(id)) recusa(400, 'sessão inválida');
    const ev = eventos(id);
    if (!ev) recusa(404, 'sessão não existe');
    const tarefa = tarefaDe(ev, { agora: agora(), detalhe: true });
    return { tarefa: projetaVinculos(tarefa, de => ignorar(de) ? null : resumoDe(de)) };
  });
  // Marcar e encerrar preservam a execução já existente; só o terceiro gesto edita arestas.
  roteador.escrita(`${P}/tarefa/marcar`, (c) => {
    const log = harness.logDe(c.sessao ?? recusa(400, 'falta a sessão'));
    const criterio = typeof c.criterio === 'string' && c.criterio.trim();
    const evento = log.acrescenta('task.marked', criterio ? { criterio: linha(criterio, LIMITES_TAREFA.criterio) } : {}, {
      origem: 'tela',
      validar(eventos) {
        const ja = tarefaDe(eventos, { agora: agora() });
        if (ja && !ja.encerrada && ja.origem !== 'plano' && !criterio) recusa(409, 'esta conversa já é acompanhada como tarefa');
        if (c.criterio != null && (typeof c.criterio !== 'string' || c.criterio.length > LIMITES_TAREFA.criterio)) recusa(400, `critério de pronto: texto de até ${LIMITES_TAREFA.criterio} caracteres`);
      },
    });
    return { feito: 'harness: conversa acompanhada como tarefa', sessao: c.sessao, tarefa: tarefaDe(log.desde(0, evento.seq), { agora: agora() }) };
  });
  roteador.escrita(`${P}/tarefa/encerrar`, (c) => {
    const log = harness.logDe(c.sessao ?? recusa(400, 'falta a sessão'));
    const nota = typeof c.nota === 'string' && c.nota.trim();
    const evento = log.acrescenta('task.closed', nota ? { nota: linha(nota) } : {}, {
      origem: 'tela',
      validar(eventos) {
        const ja = tarefaDe(eventos, { agora: agora() }) ?? recusa(404, 'esta conversa não é uma tarefa');
        if (ja.encerrada) recusa(409, 'a tarefa já está encerrada');
        if (c.nota != null && (typeof c.nota !== 'string' || c.nota.length > LIMITES_TAREFA.texto)) recusa(400, `nota: texto de até ${LIMITES_TAREFA.texto} caracteres`);
      },
    });
    return { feito: 'harness: tarefa encerrada', sessao: c.sessao, tarefa: tarefaDe(log.desde(0, evento.seq), { agora: agora() }) };
  });

  if (arquivoAgenda || soLeitura) roteador.escrita(`${P}/tarefa/agendar`, (corpo, ctx) => {
    if (soLeitura) recusa(403, 'modo somente leitura', { codigo: 'modo_somente_leitura' });
    const { sessao, inicio, fim, depende_de, rev, confirmacao } = normalizarAgenda(corpo);
    return comTravaAgenda({ arquivo: arquivoAgenda }, () => {
      const lidos = new Map();
      const le = (id) => {
        if (!lidos.has(id)) lidos.set(id, harness.eventosDaAgenda(id));
        return lidos.get(id);
      };
      const ev = le(sessao);
      if (!temTarefa(ev) || ignorar(sessao)) recusa(404, 'tarefa não encontrada', { codigo: 'tarefa_nao_encontrada' });
      const revisaoMudou = agendaCrua(ev).rev !== rev;
      const conflitoRev = () => recusa(409, 'A agenda desta tarefa mudou. Recarregue antes de editar.', { codigo: 'agenda_revisao_divergente' });
      if (revisaoMudou && !confirmacao) conflitoRev();
      const visiveis = depende_de.map(id => temTarefa(le(id)) && !ignorar(id));
      const grafo = avaliarGrafo({ sessao, depende_de, lerAgenda: (id) => {
        const eventos = le(id);
        return temTarefa(eventos) ? agendaCrua(eventos) : null;
      } });
      const bloqueio = visiveis.includes(false) ? 'Dependência indisponível.'
        : grafo.ciclo ? 'Essa dependência fecha um ciclo.' : grafo.limite ? 'A agenda ultrapassa 200 tarefas alcançáveis.' : '';
      const acrescimo = { inicio, fim, depende_de, rev };
      const alvo = `tarefa ${sessao} (revisão ${rev})`;
      const intencao = inicio ? `Agendar ${alvo}. Início ${inicio}. Fim ${fim}.`
        : depende_de.length ? `Guardar vínculos da ${alvo} sem datas.`
          : `Limpar agenda da ${alvo}. Datas e vínculos serão removidos.`;
      const resumo = intencao + ` Dependências: ${depende_de.join(', ') || 'nenhuma'}.\nDetalhe técnico: grafo ${sha(JSON.stringify([grafo.assinatura, visiveis]))}`;
      const confirmar = consome => exigeConfirmacaoAgenda(confirmacao, resumo, {
        roteador, ctx, sessao, identidade: identidadeDosEventos(ev), consome,
      });
      if (revisaoMudou) {
        // A guarda dá 428 para um token já gasto/expirado, inclusive quando o
        // próprio sucesso deixou a revisão antiga. Se o resumo ainda bate,
        // esta conferência de revisão não consome o cartão.
        try { confirmar(false); }
        catch (e) { if (e?.status !== 409) throw e; }
        conflitoRev();
      }
      const mudou = () => recusa(409, 'As datas ou os vínculos mudaram desde a confirmação. Confira e tente de novo.', { codigo: 'agenda_grafo_divergente' });
      if (bloqueio) {
        if (!confirmacao) recusa(422, bloqueio, { codigo: 'agenda_dependencia_invalida' });
        try { confirmar(false); }
        catch (e) { if (e?.status === 409) mudou(); throw e; }
        mudou();
      }
      try { confirmar(); }
      catch (e) { if (e?.status === 409) mudou(); throw e; }
      const evento = harness.anexaAgenda(sessao, acrescimo);
      if (!evento) recusa(409, 'A tarefa não está mais disponível.', { codigo: 'agenda_tarefa_mudou' });
      return { feito: 'harness: agenda da tarefa guardada', sessao, rev: evento.seq };
    });
  });

  return { listarTarefas };
}
