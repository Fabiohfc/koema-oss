// Sala, primeiro degrau: só LEITURA. Junta numa visão única o que as fontes do app já sabem: quem trabalha agora, em quê,
// quem espera pelo dono e por quê, e a linha do tempo de passagens. Não manda nada a ninguém e não grava nada.
// Toda fonte é injetada; fonte ausente ou que falha vira "não disponível: <motivo>" e o resto da visão continua de pé.

// As mesmas marcas da ponte (ESPERA_TECLA em koema-ui.mjs): o texto do aviso → o que a pessoa precisa fazer.
const TECLA = [[/enter/i, 'você apertar Enter'], [/y\/n|proceed|allow/i, 'você responder sim ou não'], [/esc/i, 'você confirmar ou cancelar']];
const AGENTE = /claude|codex/i, NARRA = /^\s*[●•]\s+\S/, FERRAMENTA = /^\s*[●•]\s+(Ran|Explored|Called|Read|Edited|Updated|Searched|Wrote|Bash|Worked)\b/;
/* 19/11: a barra do mod (rodapé "full $x,xx … Review Audit Board Details") às vezes também começa com ●. O teste de 16:01 só
   cobria a barra SEM bullet; com bullet ela batia em NARRA e virava "o que a sessão faz agora" (achado ao vivo em k-c8b/k-evolucao). */
const BARRA_MOD = /Review\s+Audit\s+Board/i;
const PORQUE = { aprovacao: 'pede aprovação para agir', plano: 'propôs um plano e espera a sua decisão', ajuda: 'parou com erro', fila: 'a fila de mensagens está parada', regra_criada: 'criou uma regra "Sempre": confira' };

export const ORIGENS = Object.freeze(['terminal_app', 'sessao', 'fora_do_manifesto', 'agente_externo', 'subagente', 'assinatura', 'conversa']);

export function criarSala({ fontes = {}, limpa, agora = Date.now, janelaAtiva = 90e3, prefixoApp = 'kapp-', pagina = 30 } = {}) {
  if (typeof limpa !== 'function') throw new Error('criarSala: injete `limpa` (a redação de segredo do app); a Sala não mostra texto de terminal sem ela');
  // uma linha, sem segredo, sem controle, com teto
  const linha = (s, max = 160) => { const t = limpa(String(s ?? '')).replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
  const pasta = (p) => (p ? String(p).replace(/\/+$/, '') : null);

  async function le() {
    const dado = {}, estado = [];
    for (const nome of ['agentes', 'precisaDeMim', 'trajetorias', 'assinaturas', 'passagens']) {
      if (typeof fontes[nome] !== 'function') { estado.push({ fonte: nome, ok: false, motivo: 'não disponível: fonte não ligada' }); continue; }
      try { dado[nome] = await fontes[nome](); estado.push({ fonte: nome, ok: dado[nome] != null, ...(dado[nome] == null ? { motivo: 'não disponível: a fonte não respondeu' } : {}) }); }
      catch (e) { estado.push({ fonte: nome, ok: false, motivo: `não disponível: ${linha(e?.message || 'a fonte falhou', 120)}` }); }
    }
    return { dado, estado };
  }

  /* 18/11: sessão de agente (claude/codex) sem fala narrada não usa a última linha da tela: ali fica a barra do mod/rodapé, não o que ela faz */
  const ultimaFala = (tela = [], agente = false) => { const f = [...tela].reverse().find((l) => NARRA.test(l) && !FERRAMENTA.test(l) && !BARRA_MOD.test(l)); return f ? f.replace(/^\s*[●•]\s+/, '') : agente ? '' : (tela.at(-1) || ''); };

  function monta({ dado, estado }) {
    const t = agora(), trabalhando = [], parados = [], esperando = [];
    const poe = (c) => (c.estado === 'parado' ? parados : trabalhando).push(c);

    // 1. Terminais (tmux): do app, do manifesto e de fora. Pulso e conversa do Claude Code na mesma pasta entram no cartão, não viram outro.
    const ag = dado.agentes || {}, usados = new Set();
    // D626 (retomada 18/11): frentes que dividem a MESMA pasta (ex.: app, modelos, orcamento-bp, todas em ~) viravam cartões com o
    // mesmo nome (o da pasta) e grudavam o mesmo pulso/conversa. Pasta compartilhada: o nome é o da sessão e nada se acha pela pasta.
    const porPasta = new Map();
    for (const s of ag.tmux || []) if (pasta(s.pasta)) porPasta.set(pasta(s.pasta), (porPasta.get(pasta(s.pasta)) || 0) + 1);
    for (const s of ag.tmux || []) {
      const recente = t - (s.atividade || 0) < janelaAtiva, origem = String(s.nome).startsWith(prefixoApp) ? 'terminal_app' : s.pasta ? 'sessao' : 'fora_do_manifesto';
      const unica = porPasta.get(pasta(s.pasta)) === 1;
      // `pulso_id` (frentes do koema-sessao): o pulso da PRÓPRIA sessão, mesmo com a pasta dividida
      const pulso = s.pulso_id ? (ag.sessoes || []).find((p) => p.id === s.pulso_id) || null : unica ? (ag.sessoes || []).find((p) => pasta(p.pasta) && pasta(p.pasta) === pasta(s.pasta)) : null, conv = s.claude_id ? (ag.claude || []).find((c) => c.id === s.claude_id) || null : unica ? (ag.claude || []).find((c) => pasta(s.pasta) && pasta(c.projeto)?.endsWith(pasta(s.pasta).split('/').slice(-2).join('/'))) : null;
      if (pulso) usados.add(`p:${pulso.id}`); if (conv) usados.add(`c:${conv.id}`);
      const id = `tmux:${s.nome}`, nome = s.pasta && unica ? pasta(s.pasta).split('/').pop() : s.nome;
      poe({ id, nome, origem, sessao: s.nome, motor: linha(s.comando, 60) || null, estado: s.precisa ? 'esperando_voce' : s.pulso_id && pulso ? (pulso.estado === 'busy' ? 'trabalhando' : pulso.estado === 'waiting' ? 'esperando_voce' : 'parado') : recente ? 'trabalhando' : 'parado', // frente: estado do pulso (a barra do Claude redesenha a tela e enganava a atividade do tmux)
        // frente (18/11): o assunto da ordem escrita ou a última fala da tela; nunca o comando cru do pulso ("Bash: sleep 10; …")
        em_que: s.frente ? linha(s.assunto || ultimaFala(s.tela, AGENTE.test(s.comando || ''))) || null : linha(pulso?.fazendo || ultimaFala(s.tela, AGENTE.test(s.comando || '')) || conv?.passo), frente: s.frente === true, desde: s.criada || null, atualizado: s.frente && pulso ? (pulso.estado === 'busy' ? pulso.atualizado : pulso.desde || pulso.atualizado) || null : s.atividade || null, /* frente: trabalhando = última atualização ("agora"); parada = desde quando parou (o pulso), não a tela redesenhando */ anexada: s.anexada === true, de_quem: 'dono (abriu o terminal)' });
      if (s.precisa) esperando.push({ id: `tecla:${s.nome}`, tipo: 'tecla', quem: nome, origem, porque: `parou num aviso e espera ${TECLA.find(([r]) => r.test(s.precisa))?.[1] || 'uma tecla sua'}`,
        detalhe: linha(s.precisa, 80), desde: s.atividade || null, onde: { tela: 'terminal', sessao: s.nome } });
    }
    // 2. Agentes de fora que só deixaram pulso ou conversa (sem terminal conhecido)
    for (const p of ag.sessoes || []) if (!usados.has(`p:${p.id}`)) poe({ id: `pulso:${p.id}`, nome: linha(p.origem, 40) || 'agente', origem: 'agente_externo', motor: linha(p.origem, 40) || null,
      estado: p.estado === 'waiting' ? 'esperando_voce' : p.estado === 'busy' ? 'trabalhando' : 'parado', em_que: linha(p.fazendo), desde: p.desde || null, atualizado: p.atualizado || null, de_quem: null });
    for (const p of ag.sessoes || []) if (!usados.has(`p:${p.id}`) && p.estado === 'waiting') esperando.push({ id: `pulso:${p.id}`, tipo: 'agente', quem: linha(p.origem, 40) || 'agente', origem: 'agente_externo', porque: 'o agente diz que espera você', detalhe: linha(p.fazendo, 80), desde: p.atualizado || null, onde: { tela: 'terminal', pasta: p.pasta || null } });
    for (const c of ag.claude || []) if (!usados.has(`c:${c.id}`) && t - (c.atualizado || 0) < janelaAtiva) poe({ id: `conversa:${c.id}`, nome: linha(c.projeto, 60), origem: 'agente_externo', motor: 'claude', estado: 'trabalhando', em_que: linha(c.passo), desde: null, atualizado: c.atualizado, de_quem: null });

    // 3. Conversa do app (harness): turno em curso, subagentes (nós com pai que não são ferramenta) e o que espera o dono
    const titulos = new Map((dado.precisaDeMim?.sessoes || []).map((s) => [s.sessao, linha(s.titulo, 80)]));
    for (const tr of dado.trajetorias || []) {
      const turno = (tr.turnos || []).at(-1), nome = titulos.get(tr.sessao) || `conversa ${String(tr.sessao).slice(0, 8)}`;
      if (!turno) continue;
      const vivo = turno.desfecho === 'em curso';
      if (vivo) poe({ id: `conversa:${tr.sessao}`, nome, origem: 'conversa', motor: 'local', local: true, estado: turno.aprovacoes?.some((a) => a.resposta === 'pendente') ? 'esperando_voce' : 'trabalhando',
        em_que: linha((turno.chamadas || []).filter((c) => c.resultado === 'rodando').at(-1)?.nome || `turno ${turno.turno}`), desde: turno.inicio || null, atualizado: turno.inicio || null, de_quem: 'dono' });
      for (const c of turno.chamadas || []) if (c.tipo !== 'ferramenta' && c.tipo !== 'interna' && c.resultado === 'rodando')
        poe({ id: `sub:${tr.sessao}:${c.id}`, nome: linha(c.nome, 60) || 'subagente', origem: 'subagente', motor: 'local', local: true, estado: 'trabalhando', em_que: linha(c.nome), desde: null, atualizado: null, de_quem: nome });
    }
    for (const s of dado.precisaDeMim?.sessoes || []) for (const i of s.itens || []) if (PORQUE[i.tipo] && !(i.adiado_ate > t))
      esperando.push({ id: `${s.sessao}:${i.id}`, tipo: i.tipo, quem: linha(s.titulo, 80) || `conversa ${String(s.sessao).slice(0, 8)}`, origem: 'conversa', porque: PORQUE[i.tipo], detalhe: linha(i.titulo, 120), desde: i.desde ?? null, ...(i.prazo ? { prazo: i.prazo } : {}), onde: { tela: 'conversa', sessao: s.sessao, item: i.id } });

    // 4. Conversas com assinatura
    for (const a of dado.assinaturas || []) {
      const rodando = a.estado === 'andando' || a.estado === 'rodando' || (a.fim == null && a.estado == null); // 'andando' é o nome do motor de assinaturas
      poe({ id: `assinatura:${a.id}`, nome: linha(a.nome || a.assinatura, 40), origem: 'assinatura', motor: linha(a.assinatura, 40), familia: a.familia || null, local: a.nuvem === false, estado: a.precisa_entrar ? 'esperando_voce' : rodando ? 'trabalhando' : 'parado',
        em_que: rodando ? 'respondendo a um pedido' : linha(a.estado || 'terminou'), desde: a.inicio || null, atualizado: a.fim || a.inicio || null, de_quem: a.conversa ? (titulos.get(a.conversa) || `conversa ${String(a.conversa).slice(0, 8)}`) : 'dono' });
      if (a.precisa_entrar) esperando.push({ id: `entrar:${a.id}`, tipo: 'entrar', quem: linha(a.nome || a.assinatura, 40), origem: 'assinatura', porque: 'a assinatura pede que você entre na conta', detalhe: '', desde: a.fim || a.inicio || null, onde: { tela: 'terminal', lancador: a.assinatura } });
    }

    const ord = (a, b) => (b.atualizado || 0) - (a.atualizado || 0) || String(a.id).localeCompare(String(b.id));
    esperando.sort((a, b) => (a.desde ?? Infinity) - (b.desde ?? Infinity) || String(a.id).localeCompare(String(b.id))); // quem espera há mais tempo, primeiro
    return { gerada_em: t, esperando, trabalhando: trabalhando.sort(ord), parados: parados.sort(ord), fontes: estado,
      totais: { esperando: esperando.length, trabalhando: trabalhando.filter((c) => c.estado === 'trabalhando').length, parados: parados.length, antigas_fora_da_lista: ag.antigas || 0 },
      vazio: !esperando.length && !trabalhando.length ? 'Ninguém trabalhando. Chame um colega com @ na Conversa.' : null };
  }

  /** Passagens de trabalho: quem pediu o quê a quem, quando e no que deu. Sai da trajetória do harness (sem conteúdo: o pedido aparece
   *  por tamanho, não por texto) e, quando existir, do registro de repasses (`fontes.passagens`). */
  function passagens(dado) {
    const out = [], titulos = new Map((dado.precisaDeMim?.sessoes || []).map((s) => [s.sessao, linha(s.titulo, 80)]));
    for (const tr of dado.trajetorias || []) {
      const conversa = titulos.get(tr.sessao) || `conversa ${String(tr.sessao).slice(0, 8)}`, ref = { sessao: tr.sessao };
      for (const t of tr.turnos || []) {
        const pedido = t.pedido?.texto ? linha(t.pedido.texto) : t.pedido ? `pedido de ${t.pedido.caracteres} caracteres` : `turno ${t.turno}`;
        out.push({ quando: t.inicio ?? null, seq: t.seq?.[0] ?? 0, de: t.pedido?.origem === 'tela' || !t.pedido?.origem ? 'dono' : linha(t.pedido.origem, 40), para: 'Koema', onde: conversa, pedido, resultado: t.desfeito ? 'desfeito' : t.com_falha ? 'falha' : t.desfecho || 'em curso', ms: t.ms ?? null, ref: { ...ref, turno: t.turno } });
        for (const c of t.chamadas || []) if (c.tipo !== 'ferramenta' && c.tipo !== 'interna')
          out.push({ quando: t.inicio ?? null, seq: c.seq?.[0] ?? 0, de: 'Koema', para: linha(c.nome, 60) || 'subagente', onde: conversa, pedido: `repasse no turno ${t.turno}`, resultado: c.resultado, ms: c.ms ?? null, ref: { ...ref, turno: t.turno, no: c.id } });
        for (const a of t.aprovacoes || [])
          out.push({ quando: t.inicio ?? null, seq: a.seq ?? 0, de: 'Koema', para: 'dono', onde: conversa, pedido: `aprovar ${linha(a.ferramenta, 60)}`, resultado: a.resposta === 'pendente' ? 'esperando' : linha(a.resposta, 40), ms: a.espera_ms ?? null, por: a.por ?? null, ref: { ...ref, turno: t.turno } });
      }
    }
    for (const p of dado.passagens || []) out.push({ quando: p.quando ?? null, seq: p.seq ?? 0, de: linha(p.de, 60), para: linha(p.para, 60), onde: linha(p.onde, 80) || null, pedido: linha(p.pedido), resultado: linha(p.resultado || 'em curso', 40), ms: p.ms ?? null, ref: p.ref ?? null });
    return out.sort((a, b) => (b.quando || 0) - (a.quando || 0) || b.seq - a.seq || String(a.para).localeCompare(String(b.para))); // mais nova primeiro, ordem estável
  }

  return {
    visao: async () => monta(await le()),
    /** { limite?, cursor? } → { itens, proximo, total }. `cursor` é o que a página anterior devolveu em `proximo`. */
    async linhaDoTempo({ limite, cursor } = {}) {
      const { dado, estado } = await le(), todas = passagens(dado), n = Math.max(1, Math.min(100, Number(limite) || pagina)), de = Math.max(0, Number.parseInt(cursor ?? '0', 10) || 0);
      const itens = todas.slice(de, de + n);
      // shortcut: cursor por posição; se entrar passagem nova entre duas páginas, um item pode repetir. Trocar por (quando, seq) quando houver registro próprio de repasses.
      return { itens, total: todas.length, proximo: de + n < todas.length ? String(de + n) : null, fontes: estado.filter((f) => ['trajetorias', 'passagens', 'precisaDeMim'].includes(f.fonte)) };
    },
  };
}
