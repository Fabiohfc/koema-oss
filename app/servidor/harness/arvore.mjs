// Harness (D492, onda 4) · ÁRVORE de subchamadas e TRAJETÓRIA da sessão: funções puras sobre o log. Nada aqui grava nem executa.
// O resultado de cada nó é o que o SERVIDOR gravou no evento de fim (`tool.end`, `node.end`, `turn.end`); o texto do modelo
// não é lido para decidir nada: turno com nó filho falho aparece "com falha", diga o modelo o que disser.
// Formato para quem pendurar filhos depois (ferramenta com subchamadas, passo `pedir_koema` das automações): todo evento
// `turn.start`, `tool.start` ou `node.start {id, kind, name}` aceita `parent_id` no envelope (opção `pai` do log) apontando para o
// id do nó-mãe (`t<turno>`, o `call_id` ou o `id` de um nó); o fim é `node.end {id, result, ms}`. Sem `parent_id`, a mãe é o turno.
import { sha } from '../onda2/comum.mjs';
import { projetar } from './log.mjs';
import { INTERNAS } from './plano.mjs';

export const RESULTADOS = Object.freeze(['ok', 'falha', 'recusada', 'negada', 'pulada', 'interrompida']);
const FALHA = new Set(['falha', 'recusada']); // negada (pelo Fábio) e pulada (guiar) não são falha; interrompida é resultado desconhecido
const CTX = { 'context.compacted': (d) => [d.nivel === 'B' ? 'resumo_pelo_modelo' : `compactacao_${d.nivel}`, 'ok'], 'context.restart': () => ['reinicio_limpo', 'ok'],
  'context.compact_failed': () => ['compactacao', 'falha'], 'context.overflow': () => ['estouro_de_contexto', 'falha'] };
const seg = (ms) => (ms == null ? 'duração não medida' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1).replace('.', ',')} s`);

export function arvore(eventos) {
  const nos = new Map(), porIdUnico = new Map(), ligar = [], nomes = new Map(), encerradas = new Set(), turnos = [];
  const chave = (turno, id) => `${turno}:${id}`;
  const novo = (id, e, campos) => {
    const k = chave(e.turn, id);
    if (nos.has(k)) return Object.assign(nos.get(k), campos);
    const n = { id, pai: null, tipo: 'ferramenta', nome: null, turno: e.turn, inicio: e.ts, fim: null, ms: null, resultado: 'rodando', seq: [e.seq, null], filhos: [], falhas_abaixo: 0, ...campos };
    porIdUnico.set(id, porIdUnico.has(id) ? null : n); // parent_id explícito também pode apontar para um fluxo fora deste turno
    nos.set(k, n); ligar.push([n, e.parent_id ?? null]);
    return n;
  };
  const fecha = (n, e, resultado, ms) => Object.assign(n, { fim: e.ts, ms: Number.isFinite(ms) ? ms : e.ts - n.inicio, resultado, seq: [n.seq[0], e.seq] });
  for (const e of eventos) {
    if (e.session_id !== eventos[0].session_id) continue;
    const d = e.payload || {};
    if (e.type.startsWith('tool.') && (e.origin !== 'servidor' || typeof d.call_id !== 'string'
      || nos.get(chave(e.turn, `t${e.turn}`))?.fim != null)) continue;
    switch (e.type) {
      case 'turn.start': turnos.push(novo(`t${e.turn}`, e, { tipo: 'turno', nome: `turno ${e.turn}`, guiado: d.guiado === true })); break;
      case 'turn.end': {
        const t = nos.get(chave(e.turn, `t${e.turn}`)); if (!t) break;
        // nó que o turno deixou aberto: o servidor não sabe o desfecho → interrompida (nunca "ok")
        for (const n of nos.values()) if (n.turno === e.turn && n !== t && n.resultado === 'rodando') fecha(n, e, 'interrompida');
        fecha(t, e, d.reason === 'error' ? 'falha' : d.reason === 'interrupted' ? 'interrompida' : 'ok');
        Object.assign(t, { desfecho: d.reason, motivo: d.erro || null });
        break;
      }
      case 'message.end': for (const c of d.tool_calls || []) nomes.set(chave(e.turn, c.id), c.name); break;
      case 'tool.start':
        if (typeof d.name === 'string' && !nos.has(chave(e.turn, d.call_id))) novo(d.call_id, e, { tipo: Object.hasOwn(INTERNAS, d.name) || d.name === 'sessao_ler' ? 'interna' : 'ferramenta', nome: d.name, nivel: d.nivel ?? null });
        break;
      case 'tool.refused': {
        const k = chave(e.turn, d.call_id), n = nos.get(k);
        if (n && !encerradas.has(k)) Object.assign(n, { recusada: true, codigo: d.codigo ?? null, resultado: 'recusada', motivo: d.motivo });
        break;
      }
      case 'tool.end': {
        const k = chave(e.turn, d.call_id);
        if (encerradas.has(k) || (!nos.has(k) && d.pulada !== true && d.interrompida !== true)) break;
        encerradas.add(k);
        const n = novo(d.call_id, e, {}); n.nome ??= nomes.get(chave(e.turn, d.call_id)) ?? null;
        fecha(n, e, n.recusada ? 'recusada' : d.pulada ? 'pulada' : d.negado ? 'negada' : d.interrompida ? 'interrompida' : d.ok === true ? 'ok' : 'falha', d.ms);
        if (n.resultado !== 'ok') n.motivo = n.motivo ?? d.resumo ?? null;
        break;
      }
      case 'node.start': novo(String(d.id), e, { tipo: String(d.kind || 'interna'), nome: String(d.name ?? '') }); break;
      case 'node.end': { // fim de nó genérico; sem `node.start`, o início vem do payload (chamada medida pelo servidor de fora)
        const n = novo(String(d.id), Number.isFinite(d.inicio) ? { ...e, ts: d.inicio } : e, nos.has(chave(e.turn, d.id)) ? {} : { tipo: String(d.kind || 'interna'), nome: String(d.name ?? '') });
        fecha(n, e, RESULTADOS.includes(d.result) ? d.result : 'falha', d.ms);
        if (d.motivo) n.motivo = String(d.motivo);
        if (Number.isInteger(d.de_seq) && Number.isInteger(d.ate_seq)) n.cobre = [d.de_seq, d.ate_seq]; // adota os nós de contexto gravados nesse intervalo
        // Onda 18 C13: tokens e custo por nó (subagente, ferramenta aninhada). Vêm do evento node.end quando presentes.
        if (Number.isFinite(d.tokens) && d.tokens > 0) n.tokens = Number(d.tokens);
        if (Number.isFinite(d.custo) && d.custo > 0) n.custo = Number(d.custo);
        break;
      }
      default:
        if (CTX[e.type]) { const [nome, r] = CTX[e.type](d); const n = novo(`x${e.seq}`, e, { tipo: 'interna', nome, ...(d.motivo ? { motivo: d.motivo } : {}), ...(d.de_seq ? { trecho: [d.de_seq, d.ate_seq] } : {}) }); fecha(n, e, r, null); n.ms = null; }
    }
  }
  const adotivos = [...nos.values()].filter((n) => n.cobre);
  for (const [n, pai] of ligar) {
    if (n.tipo === 'turno' && !pai) continue;
    const declarada = pai && (nos.get(chave(n.turno, pai)) ?? porIdUnico.get(pai));
    const mae = declarada ?? (n.id.startsWith('x') ? adotivos.find((a) => a.turno === n.turno && n.seq[0] >= a.cobre[0] && n.seq[0] <= a.cobre[1]) : null) ?? nos.get(chave(n.turno, `t${n.turno}`));
    if (pai && !declarada) n.orfao = true; // mãe declarada não existe no log: fica no turno, marcado
    if (mae && mae !== n) { n.pai = mae.id; mae.filhos.push(n); }
  }
  // Falha sobe: cada nó sabe quantos descendentes falharam; o turno aponta o primeiro nó falho (o mais fundo do primeiro ramo).
  const sobe = (n) => { n.falhas_abaixo = n.filhos.reduce((k, f) => k + sobe(f) + (FALHA.has(f.resultado) ? 1 : 0), 0); return n.falhas_abaixo; };
  const primeiro = (n) => { for (const f of n.filhos) { const x = primeiro(f); if (x) return x; if (FALHA.has(f.resultado)) return f; } return null; };
  const todos = (n) => n.filhos.flatMap((f) => [f, ...todos(f)]);
  for (const t of turnos) {
    sobe(t);
    const desc = todos(t), conta = Object.fromEntries(['rodando', ...RESULTADOS].map((r) => [r, desc.filter((n) => n.resultado === r).length]).filter(([, k]) => k)), falho = primeiro(t);
    Object.assign(t, { chamadas: desc.length, por_resultado: conta, com_falha: t.resultado === 'falha' || t.falhas_abaixo > 0, no_falha: falho?.id ?? null });
    // Dobrado: no máximo 3 linhas, com a falha à vista mesmo fechado.
    t.dobrado = [`Turno ${t.turno} · ${t.resultado === 'rodando' ? 'em curso' : `${{ completed: 'concluído', interrupted: 'interrompido', steered: 'guiado', error: 'parou com erro' }[t.desfecho] || t.desfecho} em ${seg(t.ms)}`}${t.com_falha ? ' · COM FALHA' : ''}`,
      desc.length ? `${desc.length} chamada${desc.length === 1 ? '' : 's'}: ${Object.entries(conta).map(([r, k]) => `${k} ${r}`).join(', ')}` : 'nenhuma chamada',
      ...(falho ? [`falha em: ${falho.nome || 'chamada'} (${falho.id})${t.falhas_abaixo > 1 ? ` e mais ${t.falhas_abaixo - 1}` : ''}`] : t.motivo ? [`erro do turno: ${t.motivo}`] : [])];
  }
  return { sessao: eventos[0]?.session_id ?? null, ultimo_seq: eventos.length, turnos, nos: nos.size };
}

// ---- trajetória: o que aconteceu, com totais. Por padrão SEM conteúdo: nenhum texto de mensagem, argumento, saída, pendência,
// plano ou motivo escrito com palavras do modelo; ficam tamanho, sha256 e `seq` (quem tem acesso ao log reabre o original).
// Campos pensados para um avaliador posterior (juiz independente), que NÃO é construído aqui.
const DOC = /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b|\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
export function trajetoria(eventos, { agora = null, comConteudo = false } = {}) {
  const p = projetar(eventos), a = arvore(eventos), turno = new Map(), sessao = [], ask = new Map();
  const txt = (t) => (typeof t === 'string' ? { caracteres: t.length, sha256: sha(t), ...(comConteudo ? { texto: t.replace(DOC, '[DOC]') } : {}) } : null);
  const plano = (n) => [{ id: n.id, pai: n.pai, tipo: n.tipo, nome: comConteudo || n.tipo !== 'ferramenta' || n.nivel != null ? n.nome : '(ferramenta inexistente)', resultado: n.resultado, ms: n.ms, seq: n.seq,
    ...(n.codigo ? { codigo: n.codigo } : {}), ...(n.falhas_abaixo ? { falhas_abaixo: n.falhas_abaixo } : {}), ...(n.orfao ? { orfao: true } : {}), ...(comConteudo && n.motivo ? { motivo: n.motivo } : {}) }, ...n.filhos.flatMap(plano)];
  for (const n of a.turnos) turno.set(n.turno, { turno: n.turno, inicio: n.inicio, fim: n.fim, ms: n.ms, desfecho: n.desfecho ?? 'em curso', guiado: n.guiado, com_falha: n.com_falha, no_falha: n.no_falha, erro: comConteudo ? n.motivo : (n.motivo ? '(texto omitido)' : null),
    seq: n.seq, pedido: null, resposta: null, passos: 0, tokens: null, aprovacoes: [], automaticas: [], arquivos: [], efeitos: [], contexto: [], planos: [], desfeito: false, chamadas: n.filhos.flatMap(plano) });
  for (const e of eventos) {
    const d = e.payload || {}, t = turno.get(e.turn);
    if (e.type === 'turn.reverted') { const alvo = turno.get(d.turn); if (alvo) alvo.desfeito = true; }
    if (!t) { if (e.origin === 'tela' && !e.type.startsWith('attention.')) sessao.push({ seq: e.seq, ts: e.ts, tipo: e.type, ...(e.type === 'plan.decided' ? { decisao: d.decision } : {}), ...(d.mode ? { modo: d.mode } : {}), ...(typeof d.plan_mode === 'boolean' ? { planejar: d.plan_mode } : {}) }); continue; }
    switch (e.type) {
      case 'message.user': t.pedido = { seq: e.seq, origem: e.origin, entrega: d.entrega ?? 'direta', ...txt(d.text) }; break;
      case 'message.end': if (d.text) t.resposta = { seq: e.seq, ...txt(d.text), ...(d.cortada ? { cortada: d.cortada } : {}) }; break;
      case 'step.end': t.passos++; if (Number(d.tokens) > 0) t.tokens = (t.tokens || 0) + Number(d.tokens); break;
      case 'approval.ask': ask.set(d.id, e); t.aprovacoes.push({ seq: e.seq, ferramenta: d.ferramenta, escolhas: d.escolhas, resposta: 'pendente', por: null, espera_ms: null, ...(d.fora_do_plano ? { fora_do_plano: true } : {}), ...(d.externas?.length ? { sessao_contaminada: true } : {}) }); break;
      case 'approval.reply': { const q = ask.get(d.id), x = q && turno.get(q.turn)?.aprovacoes.find((y) => y.seq === q.seq); if (x) Object.assign(x, { resposta: d.choice, por: d.by, espera_ms: e.ts - q.ts }); break; }
      case 'approval.auto': t.automaticas.push({ seq: e.seq, ferramenta: d.ferramenta, por: d.por, ...(d.regra ? { regra: d.regra } : {}) }); break;
      case 'rule.created': t.automaticas.push({ seq: e.seq, ferramenta: d.ferramenta, por: 'regra_criada', regra: d.id, alvo: d.alvo }); break;
      case 'file.changed': t.arquivos.push({ seq: e.seq, caminho: d.caminho, acao: d.existia ? 'substituído' : 'criado', bytes: d.bytes_depois, sha256: d.sha_depois }); break;
      case 'side.effect': t.efeitos.push({ seq: e.seq, tipo: d.tipo, ...(comConteudo ? { texto: d.texto } : {}) }); break;
      case 'plan.proposed': t.planos.push({ seq: e.seq, id: d.id, passos: d.passos?.length ?? 0, sha256: d.sha, contaminado: d.contaminado === true }); break;
      default: if (e.type.startsWith('context.')) t.contexto.push({ seq: e.seq, tipo: e.type, ...(d.nivel ? { nivel: d.nivel } : {}) });
    }
  }
  const turnos = [...turno.values()], chamadas = turnos.flatMap((t) => t.chamadas), soma = (f) => turnos.reduce((n, t) => n + f(t), 0), medidos = turnos.filter((t) => t.tokens != null);
  return { formato: 'koema.trajetoria/1', sessao: a.sessao, gerada_em: agora, ate_seq: eventos.length, com_conteudo: comConteudo,
    modo: p.modo, contaminada: p.contaminada, fontes_externas: p.fontes_externas,
    totais: { turnos: turnos.length, passos: soma((t) => t.passos), chamadas: chamadas.length,
      por_resultado: Object.fromEntries(['rodando', ...RESULTADOS].map((r) => [r, chamadas.filter((c) => c.resultado === r).length])),
      tempo_ms: soma((t) => t.ms || 0), tempo_em_chamadas_ms: chamadas.filter((c) => c.pai?.startsWith('t')).reduce((n, c) => n + (c.ms || 0), 0),
      tokens: medidos.length ? medidos.reduce((n, t) => n + t.tokens, 0) : null, tokens_medidos_em: `${medidos.length} de ${turnos.length} turnos`,
      turnos_com_falha: turnos.filter((t) => t.com_falha).length, guiados: turnos.filter((t) => t.guiado || t.desfecho === 'steered').length, desfeitos: turnos.filter((t) => t.desfeito).length,
      aprovacoes: soma((t) => t.aprovacoes.length), negadas: soma((t) => t.aprovacoes.filter((x) => x.resposta === 'negar').length), usos_de_regra: soma((t) => t.automaticas.filter((x) => x.por === 'regra').length),
      arquivos_alterados: new Set(turnos.flatMap((t) => t.arquivos.map((x) => x.caminho))).size, pendencias_e_propostas: soma((t) => t.efeitos.length),
      compactacoes: soma((t) => t.contexto.filter((x) => x.tipo === 'context.compacted').length), reinicios: soma((t) => t.contexto.filter((x) => x.tipo === 'context.restart').length), planos: soma((t) => t.planos.length) },
    turnos, acoes_da_tela: sessao };
}

export function trajetoriaMd(t) {
  const T = t.totais, l = [`# Trajetória da sessão ${t.sessao}`, '', `Formato ${t.formato} · até o seq ${t.ate_seq} · ${t.com_conteudo ? 'COM conteúdo (textos do log, já sem segredo)' : 'sem conteúdo (só tamanhos, sha256 e seq)'}`,
    `Modo: ${t.modo} · conteúdo externo lido: ${t.contaminada ? `sim (${t.fontes_externas.join(', ')})` : 'não'}`, '', '## Totais', '',
    `- ${T.turnos} turnos (${T.turnos_com_falha} com falha, ${T.guiados} guiados, ${T.desfeitos} desfeitos), ${T.passos} passos, ${T.chamadas} chamadas`,
    `- chamadas por resultado: ${Object.entries(T.por_resultado).filter(([, n]) => n).map(([r, n]) => `${n} ${r}`).join(', ') || 'nenhuma'}`,
    `- tempo: ${seg(T.tempo_ms)} de turno, ${seg(T.tempo_em_chamadas_ms)} em chamadas · tokens: ${T.tokens ?? 'não medido'} (medidos em ${T.tokens_medidos_em})`,
    `- aprovações pedidas: ${T.aprovacoes} (${T.negadas} negadas) · usos de regra "Sempre": ${T.usos_de_regra} · arquivos alterados: ${T.arquivos_alterados} · pendências e propostas: ${T.pendencias_e_propostas}`,
    `- planos: ${T.planos} · compactações: ${T.compactacoes} · reinícios limpos: ${T.reinicios}`, ''];
  const filhos = (cs, pai, nivel) => cs.filter((c) => c.pai === pai).flatMap((c) => [`${'  '.repeat(nivel)}- ${FALHA.has(c.resultado) ? '**' : ''}${c.nome || 'chamada'} · ${c.resultado}${FALHA.has(c.resultado) ? '**' : ''} · ${seg(c.ms)}${c.codigo ? ` · código ${c.codigo}` : ''}${c.falhas_abaixo ? ` · ${c.falhas_abaixo} falha(s) abaixo` : ''}${c.motivo ? ` · ${c.motivo}` : ''}`, ...filhos(cs, c.id, nivel + 1)]);
  for (const x of t.turnos) {
    l.push(`## Turno ${x.turno} · ${x.desfecho}${x.com_falha ? ' · COM FALHA' : ''}${x.guiado ? ' · guiado' : ''}${x.desfeito ? ' · desfeito' : ''}`, '',
      `- duração ${seg(x.ms)} · ${x.passos} passos · tokens ${x.tokens ?? 'não medido'} · seq ${x.seq[0]}–${x.seq[1] ?? '…'}`,
      `- pedido: ${x.pedido ? `seq ${x.pedido.seq}, ${x.pedido.caracteres} caracteres${x.pedido.texto ? `: ${x.pedido.texto}` : ''}` : 'nenhum'}`,
      `- resposta: ${x.resposta ? `seq ${x.resposta.seq}, ${x.resposta.caracteres} caracteres${x.resposta.texto ? `: ${x.resposta.texto}` : ''}` : 'nenhuma'}`);
    if (x.no_falha) l.push(`- nó da falha: ${x.no_falha}`);
    for (const q of x.aprovacoes) l.push(`- aprovação (${q.ferramenta}): ${q.resposta}${q.por ? ` por ${q.por}` : ''}${q.espera_ms != null ? ` em ${seg(q.espera_ms)}` : ''}${q.fora_do_plano ? ' · fora do plano' : ''}`);
    for (const q of x.automaticas) l.push(`- ${q.por === 'regra' ? `sem cartão, pela regra ${q.regra}` : q.por === 'regra_criada' ? `regra "Sempre" criada: ${q.regra}` : q.por === 'controle_total' ? 'sem cartão, por Controle total' : 'sem cartão, por "Nesta sessão"'} (${q.ferramenta})`);
    for (const q of x.arquivos) l.push(`- arquivo ${q.acao}: ${q.caminho} (${q.bytes} bytes)`);
    for (const q of x.efeitos) l.push(`- ${{ pendencia: 'pendência criada', terminal: 'tecla enviada a terminal', caixa: 'comando rodado em caixa de areia', mcp: 'ferramenta de conexão MCP chamada', modulo: 'pedido de módulo aberto na Forja', proposta: 'proposta de memória enviada' }[q.tipo] ?? q.tipo}${q.texto ? `: ${q.texto}` : ''}`); // núcleo 2: cada tipo com o seu nome (antes, tudo o que não era pendência nem terminal saía como "proposta de memória")
    for (const q of x.contexto) l.push(`- contexto: ${q.tipo}${q.nivel ? ` nível ${q.nivel}` : ''}`);
    if (x.chamadas.length) l.push('', 'Chamadas:', ...filhos(x.chamadas, `t${x.turno}`, 0));
    l.push('');
  }
  if (t.acoes_da_tela.length) l.push('## Ações da tela fora de turno', '', ...t.acoes_da_tela.map((x) => `- seq ${x.seq}: ${x.tipo}${x.decisao ? ` (${x.decisao})` : ''}${x.modo ? ` (${x.modo})` : ''}`), '');
  return l.join('\n');
}
