// Harness (D488, onda 1) · liga o harness ao roteador da D484 (`criarRoteador`, onda2/comum.mjs). Toda ação é POST e passa
// pelas travas dele (Host, Origin, JSON, token, só leitura da instância). Leituras são GET com conferência de Host.
import { recusa, exigeConfirmacao } from '../onda2/comum.mjs';
import { usoPorFonte, usoGeral, usoPeriodo } from './log.mjs';
export { usoPorFonte, usoGeral };

export const P = '/api/k/h';
export function registrar(roteador, harness, { herdaMarca = null } = {}) {
  roteador.leitura(`${P}/estado`, () => harness.estado());
 // TIME-PORTATIL F1: criar a raiz de trabalho sob demanda (primeiro uso). POST com confirmação; as mesmas travas de Host/Origin/token do roteador valem.
 roteador.escrita(`${P}/criar-raiz`, (c) => ({ feito: 'harness: raiz criada', ...harness.criarRaiz(c.confirmacao) }));
  roteador.leitura(`${P}/sessoes`, () => ({ sessoes: harness.sessoes() }));
  roteador.leitura(`${P}/sessao`, (q) => harness.desde(q.get('id') ?? recusa(400, 'falta a sessão'), Number(q.get('desde')) || 0));
  roteador.escrita(`${P}/sessao/nova`, () => ({ feito: 'harness: sessão criada', ...harness.novaSessao({ modo: 'escrita_aprovada' }) })); // FIX-ELEGIVEL: conversa do dono
  // 10C (D512): ligar o Controle total é esta mesma rota de escrita, com `prazo` e `confirmacao` (texto exato; 428 devolve o texto). A janela que ligou fica no registro.
  roteador.escrita(`${P}/modo`, (c, x) => { const r = harness.definirModo(c.sessao, c.modo, { prazo: c.prazo, confirmacao: c.confirmacao, bypass: c.bypass === true }, x?.origem); return { feito: `harness: modo da sessão = ${r.modo}${r.prazo ? ` (${r.prazo})` : ''}`, ...r }; });
  roteador.escrita(`${P}/controle/encerrar`, (c) => { const r = harness.encerrarControle(c.sessao, c.motivo === 'app' ? 'o app foi fechado' : c.motivo === 'dono' ? 'desligado na tela' : 'a conversa foi fechada'); return { feito: `harness: Controle total ${r.encerrado ? 'encerrado' : 'já não estava ligado'}`, ...r }; });
  roteador.escrita(`${P}/enviar`, (c, x) => ({ feito: 'harness: mensagem enviada', ...harness.enviar(c.sessao, c.texto, x?.origem) })); // o texto da mensagem não vai para o log de escritas
  // conselho 4 (B3): a tela vincula à CONVERSA os anexos que subiu nela; só anexo vinculado é lido por `planilha_ler`. O modelo não alcança esta rota.
  roteador.escrita(`${P}/anexo/vincular`, (c) => { const ids = Array.isArray(c.anexos) ? c.anexos.filter((x) => typeof x === 'string' && /^[a-f0-9]{16}-[^/\\]{1,120}$/.test(x)).slice(0, 12) : [];
    if (!ids.length) recusa(400, 'informe os identificadores dos anexos');
    harness.logDe(c.sessao ?? recusa(400, 'falta a sessão')).acrescenta('ui.anexo', { anexos: ids.map((id) => ({ id, nome: id.slice(17) })) }, { origem: 'tela' });
    return { feito: `harness: ${ids.length} anexo(s) vinculado(s) à conversa`, vinculados: ids.length }; });
  roteador.escrita(`${P}/parar`, (c) => ({ feito: 'harness: parar', ...harness.parar(c.sessao) }));
  roteador.escrita(`${P}/aprovacao/responder`, (c, x) => { const r = harness.responderAprovacao(c.id, c, x?.origem); return { feito: `harness: aprovação ${String(c.id).slice(0, 10)}… = ${r.escolha} (${r.por})`, ...r }; });
  roteador.escrita(`${P}/pergunta/responder`, (c, x) => ({ feito: 'harness: pergunta respondida', ...harness.responderPergunta(c.sessao, c, x?.origem) })); // conselho 4 (R6a): a janela que respondeu vai ao registro; // o texto da resposta não vai para o log de escritas
  roteador.escrita(`${P}/concessao/cancelar`, (c) => { const r = harness.cancelarConcessoes(c.sessao); return { feito: `harness: "Nesta sessão" cancelada (${r.canceladas.join(', ')})`, ...r }; });
  roteador.escrita(`${P}/desfazer`, (c) => harness.desfazer(c.sessao, c));
  roteador.leitura(`${P}/diferenca`, (q) => harness.diferenca(q.get('id') ?? recusa(400, 'falta a sessão'), { turno: q.get('turno'), caminho: q.get('caminho') })); // rodada 10B (A9)
  roteador.escrita(`${P}/arquivo/decidir`, (c) => harness.decidirArquivo(c.sessao, c)); // onda 19b: aceitar/rejeitar um arquivo do turno
  roteador.leitura(`${P}/diferenca_sessao`, (q) => harness.diferencaSessao(q.get('id') ?? recusa(400, 'falta a sessão'))); // onda 19b
  // Onda 3 (D492): plano, tarefas e fila. Tudo é POST com token e Origin local: é a ÚNICA porta que cria item de fila, decide plano ou marca tarefa.
  roteador.escrita(`${P}/planejar`, (c) => ({ feito: `harness: planejar antes = ${c.ligado === true}`, ...harness.planejar(c.sessao, c.ligado) }));
  roteador.escrita(`${P}/plano/decidir`, (c) => ({ feito: `harness: plano ${String(c.decisao)}`, ...harness.decidirPlano(c.sessao, c) })); // o texto do plano não vai para o log de escritas
  roteador.escrita(`${P}/plano/comentar`, (c) => ({ feito: 'harness: comentário no plano', ...harness.comentarPlano(c.sessao, c) }));
  roteador.leitura(`${P}/plano/evidencias`, q => harness.revisaoDoPlano(q.get('id'), q.get('plano')));
  roteador.escrita(`${P}/plano/evidencias`, c => harness.vincularEvidenciaDoPlano(c.sessao, c), { limiteCorpo: 1024 });
  roteador.escrita(`${P}/tarefa/marcar`, (c) => ({ feito: `harness: tarefa ${Number(c.n)} = ${String(c.estado)}`, ...harness.marcarTarefa(c.sessao, c) }));
  // Objetivo: cria/atualiza a tarefa-objetivo da sessão e inicia o turno.
  roteador.escrita(`${P}/objetivo`, (c, x) => ({ feito: 'harness: objetivo definido', ...harness.definirObjetivo(c.sessao, c.texto, c.criterio, x?.origem) }));
  roteador.escrita(`${P}/fila/adicionar`, (c, x) => ({ feito: 'harness: mensagem na fila', ...harness.enfileirar(c.sessao, c.texto, x?.origem) }));
  roteador.escrita(`${P}/fila/editar`, (c) => ({ feito: 'harness: item da fila editado', ...harness.editarFila(c.sessao, c) }));
  roteador.escrita(`${P}/fila/remover`, (c) => ({ feito: 'harness: item da fila removido', ...harness.removerFila(c.sessao, c) }));
  roteador.escrita(`${P}/fila/guiar`, (c, x) => ({ feito: 'harness: guiar (enviar já)', ...harness.guiar(c.sessao, c, x?.origem) }));
  roteador.escrita(`${P}/fila/retomar`, (c) => ({ feito: 'harness: fila retomada', ...harness.retomarFila(c.sessao) }));
  // Juiz: processa a pendência registrada no fim do turno anterior (agnóstico de motor).
  roteador.leitura(`${P}/juiz`, (q) => {
    const sessao = q.get('id'); if (!sessao) recusa(400, 'falta a sessão');
    return harness.processarJuiz(sessao);
  });
  // Ondas 2 e 4 (D492). Criar regra é a resposta "sempre" do cartão (rota `aprovacao/responder`, com `regra` e `confirmacao_regra`); não há rota que edite regra.
  const sessaoDe = (q) => q.get('id') ?? recusa(400, 'falta a sessão');
  roteador.leitura(`${P}/regras`, () => harness.regras());
  roteador.escrita(`${P}/regras/revogar`, (c) => { const r = harness.revogarRegra(c); return { feito: `harness: ${r.revogadas.length} regra(s) revogada(s)`, ...r }; });
  roteador.escrita(`${P}/regras/conferir`, (c) => ({ feito: 'harness: regra conferida', ...harness.conferirRegra(c) }));
  // OB4 parte P + R1: chave "Perguntar tudo" desliga todas as regras sem apagá-las.
  // LIGAR vai direto (mais restritivo). DESLIGAR exige confirmação pelo resumo exato (428 devolve o texto; 409 se não bate).
  roteador.leitura(`${P}/regras/perguntar-tudo`, () => ({ ativo: harness.perguntarTudo() }));
  roteador.escrita(`${P}/regras/perguntar-tudo`, (c) => {
    const ativo = !!c?.ativo;
    if (!ativo && harness.perguntarTudo()) {
      const resumo = 'Desligar "Perguntar tudo": todas as regras "Sempre" voltam a valer imediatamente. Os próximos pedidos que casarem com uma regra vigente serão executados sem pedir aprovação.';
      exigeConfirmacao({ confirmacao: c?.confirmacao }, resumo);
    }
    harness.setPerguntarTudo(ativo);
    return { ativo };
  });
  roteador.leitura(`${P}/precisa-de-mim`, () => harness.precisaDeMim());
  roteador.escrita(`${P}/atencao/lida`, (c) => ({ feito: 'harness: sessão marcada como lida', ...harness.marcarLida(c.sessao) }));
  roteador.escrita(`${P}/atencao/adiar`, (c) => ({ feito: 'harness: item adiado', ...harness.adiar(c.sessao, c) }));
  roteador.escrita(`${P}/atencao/restaurar`, (c) => ({ feito: 'harness: item restaurado para revisão', ...harness.moverArquivoAtencao(c.sessao, c.item, true) }), { limiteCorpo: 2048 });
  roteador.escrita(`${P}/atencao/rearquivar`, (c) => ({ feito: 'harness: revisão arquivada', ...harness.moverArquivoAtencao(c.sessao, c.item, false) }), { limiteCorpo: 2048 });
  roteador.leitura(`${P}/arvore`, (q) => harness.arvore(sessaoDe(q)));
  roteador.leitura(`${P}/trajetoria`, (q) => harness.trajetoria(sessaoDe(q))); // sempre sem conteúdo; com conteúdo só exportando, por ação da tela
  roteador.escrita(`${P}/trajetoria/exportar`, (c) => harness.exportarTrajetoria(c.sessao, c));
  roteador.escrita(`${P}/ramificar`, (c) => ramificar(harness, c, { herdaMarca })); // onda uso diário (item 4): conversa nova a partir de uma resposta; a original fica intacta
  roteador.leitura(`${P}/uso/periodo`, () => usoPeriodo(harness)); // D1028
  roteador.leitura(`${P}/uso`, (q) => (q.get('id') ? { sessao: q.get('id'), fontes: usoPorFonte(harness.logDe(q.get('id')).eventos()) } : usoGeral(harness))); // onda modelos (item 6)
  roteador.leitura(`${P}/busca`, (q) => buscarNasSessoes(harness, q.get('q'))); // onda uso diário (item 6): texto dentro das conversas, só leitura
  // Isolamento por tarefa (worktree): abrir, diff, aplicar, descartar, listar. Só existe se o harness foi criado com worktree configurado.
  const wt = harness.worktree;
  if (wt) {
    // onda 18f (C6): criar o isolamento também passa por confirmação (antes só aplicar e descartar)
    roteador.escrita(`${P}/worktree/abrir`, (c) => {
      if (typeof c.nome !== 'string' || !c.nome.trim() || c.nome.length > 120) recusa(400, 'dê um nome de 1 a 120 caracteres à tarefa');
      if (typeof c.sessao !== 'string' || !c.sessao) recusa(400, 'escolha a conversa que fica isolada');
      exigeConfirmacao(c, `Isolar a tarefa "${c.nome.trim()}": o app faz uma cópia separada da pasta de trabalho, e as escritas desta conversa vão para a cópia até você aplicar ou descartar. A pasta de trabalho não é tocada.`);
      return { feito: 'isolamento da tarefa criado', ...wt.abrir(c) };
    });
    roteador.leitura(`${P}/worktree/diff`, (q) => wt.diff(q.get('id') ?? recusa(400, 'falta o id do worktree')));
    roteador.escrita(`${P}/worktree/aplicar`, async (c) => ({ feito: 'harness: worktree aplicado', ...await harness.aplicarWorktree(c.id, c) }));
    roteador.escrita(`${P}/worktree/descartar`, (c) => ({ feito: 'harness: worktree descartado', ...wt.descartar(c.id, c) }));
    roteador.leitura(`${P}/worktree/listar`, () => ({ worktrees: wt.listar() }));
  }
  return { atendeFluxo: (req, res, opcoes) => atendeFluxo(harness, req, res, { hosts: roteador.hosts, ...opcoes }) };
}

// GET /api/k/h/fluxo?id=…&desde=N · SSE: primeiro os eventos depois de N (retomada), depois os novos e o texto parcial.
// A tela pode cair e voltar com o último seq que tem: não há buraco nem repetição. Fechar a tela NÃO para o turno.
// Onda uso diário (item 6) · busca o texto nas mensagens (pedido e resposta) de todas as sessões do harness. Só leitura sobre o registro; devolve
// a sessão, o turno e um trecho em volta do achado. Sem acento e sem caixa. Teto: 3 achados por sessão e 30 no total.
// shortcut: varre os registros inteiros a cada busca (sem índice); trocar por índice quando houver centenas de sessões longas.
const semAcento = (t) => String(t).split('').map((c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()[0] ?? c).join(''); // mesmo comprimento (em unidades UTF-16) do original: o índice serve para cortar o texto
// Onda uso diário (item 4) · ramificar: copia para uma sessão NOVA o texto dos turnos até `turno` (pergunta e resposta, como a importação faz),
// em só leitura. Ferramentas, aprovações, arquivos e regras não vêm (o ramo é conversa, não repetição do que foi feito). A original não é tocada.
// Se a original leu conteúdo de fora, o ramo nasce marcado igual: ramificar não pode limpar a marca (é ela que barra "Sempre" e "Nesta sessão").
// `turnos` (opcional): quais turnos copiar, na ordem, quando a tela mostra só uma das versões de uma resposta refeita; todos têm de ser <= `turno`.
export function ramificar(harness, { sessao, turno, turnos } = {}, { herdaMarca = null } = {}) {
  const p = harness.desde(sessao ?? recusa(400, 'falta a sessão'), 999_999_999).projecoes, n = Number(turno);
  const feitos = p.turnos.filter((t) => t.estado === 'completed'), alvo = feitos.find((t) => t.turno === n) ?? recusa(404, 'esse turno não existe ou não terminou: só dá para ramificar de uma resposta pronta');
  const escolha = Array.isArray(turnos) ? turnos.map(Number) : feitos.filter((t) => t.turno <= alvo.turno).map((t) => t.turno);
  if (!escolha.length || escolha.length > 400 || escolha.at(-1) !== alvo.turno || escolha.some((x, i) => !feitos.some((t) => t.turno === x) || x > alvo.turno || (i && x <= escolha[i - 1]))) recusa(400, 'ramificar: lista de turnos inválida');
  const texto = (k, papel) => p.mensagens.filter((m) => m.turno === k && m.papel === papel && m.texto).at(-1)?.texto ?? '';
  const nova = harness.novaSessao({ modo: 'escrita_aprovada' }).sessao, log = harness.logDe(nova); // FIX-ELEGIVEL: ramo é conversa nova do dono
  // Conselho 3 (6): a marca durável de confidencial passa para o ramo ANTES de qualquer texto ser copiado e antes de o identificador sair
  // daqui. Se a herança falhar, o erro sobe e o ramo fica vazio (nada da conversa marcada chegou a ele).
  if (herdaMarca) herdaMarca(sessao, nova);
  const privadaArea = harness.logDe(sessao).eventos().findLast(e=>e.type==='session.private_area');
  if (privadaArea) log.acrescenta('session.private_area', privadaArea.payload);
  if (p.contaminada) log.acrescenta('session.tainted', { fonte: `ramo de uma conversa que leu conteúdo de fora (${(p.fontes_externas || []).join(', ') || 'origem não registrada'})` });
  escolha.forEach((k, i) => {
    const t = { turno: i + 1 };
    log.acrescenta('turn.start', { modo: 'leitura', importado: true }, { ...t, origem: 'tela' });
    log.acrescenta('message.user', { text: texto(k, 'user').slice(0, 8000) || '(pergunta não guardada)' }, { ...t, origem: 'tela' });
    log.acrescenta('message.end', { text: texto(k, 'assistant').slice(0, 20000) || '(resposta sem texto: na original este turno só usou ferramentas)', tool_calls: [] }, t);
    log.acrescenta('turn.end', { reason: 'completed', importado: true }, t);
  });
  log.acrescenta('ui.ramo', { de: sessao, turno: alvo.turno, turnos: escolha.length }, { origem: 'tela' });
  log.acrescenta('attention.read', { ate_seq: log.eventos().length }, { origem: 'tela' }); // o ramo nasce lido: não é novidade
  return { feito: `harness: conversa ramificada de ${sessao} no turno ${alvo.turno} (${escolha.length} turnos copiados)`, sessao: nova, de: sessao, turno: alvo.turno, turnos: escolha.length, contaminada: !!p.contaminada };
}

export function buscarNasSessoes(harness, q) {
  const termo = semAcento(String(q ?? '').trim());
  if (termo.length < 2 || termo.length > 100) recusa(400, 'busca: de 2 a 100 letras');
  const resultados = [], sessoes = harness.sessoes();
  for (const s of sessoes) {
    let n = 0;
    for (const e of harness.logDe(s.sessao).eventos()) {
      if (resultados.length >= 30 || n >= 3) break;
      // Conselho 3 (9a): turno respondido por assinatura fica em `ui.assinatura` (pergunta e texto no mesmo evento), não em message.*
      const partes = e.type === 'ui.assinatura' ? [['voce', e.payload?.pergunta], ['koema', e.payload?.texto]] : e.type === 'message.user' ? [['voce', e.payload?.text]] : e.type === 'message.end' ? [['koema', e.payload?.text]] : [];
      const [papel, texto] = partes.find(([, t]) => typeof t === 'string' && semAcento(t).includes(termo)) ?? [];
      const i = texto ? semAcento(texto).indexOf(termo) : -1;
      if (i < 0) continue;
      const de = Math.max(0, i - 20), ate = Math.min(texto.length, i + termo.length + 100); // pouco antes do achado: em janela estreita a tela corta o fim, não o achado
      resultados.push({ sessao: s.sessao, titulo: s.titulo || '', turno: e.turn ?? null, papel, seq: e.seq, ...(e.type === 'ui.assinatura' ? { assinatura: true } : {}),
        trecho: `${de ? '…' : ''}${texto.slice(de, ate).replace(/\s+/g, ' ')}${ate < texto.length ? '…' : ''}` });
      n++;
    }
  }
  return { q: String(q).trim(), resultados, sessoes_olhadas: sessoes.length, cortado: resultados.length >= 30 };
}

export function atendeFluxo(harness, req, res, { hosts, cabecalhos = {} }) {
  const url = new URL(req.url, 'http://local');
  if (url.pathname !== `${P}/fluxo` || req.method !== 'GET') return false;
  const falha = (status, erro) => { res.writeHead(status, { ...cabecalhos, 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ erro })); return true; };
  if (!hosts.has(req.headers.host || '')) return falha(403, 'host não permitido');
  let inicio;
  try { inicio = harness.desde(url.searchParams.get('id'), Number(url.searchParams.get('desde')) || 0); } catch (e) { return falha(e.status || 500, e.status ? e.message : 'falha interna'); }
  res.writeHead(200, { ...cabecalhos, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
  const manda = (tipo, dado) => res.write(`event: ${tipo}\ndata: ${JSON.stringify(dado)}\n\n`);
  let ultimo = Number(url.searchParams.get('desde')) || 0;
  for (const e of inicio.eventos) { manda('evento', e); ultimo = e.seq; }
  const sai = harness.assinar(inicio.sessao, (m) => {
    if (m.parcial) manda('parcial', m.parcial);
    else if (m.evento.seq > ultimo) { ultimo = m.evento.seq; manda('evento', m.evento); }
  });
  res.on('close', sai);
  return true;
}
