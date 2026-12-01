// Harness (D488, onda 1) · motor: UMA função `motor({ mensagens, ferramentas, sinal })` que devolve um fluxo de
// { tipo: 'texto' | 'raciocinio', delta } · { tipo: 'chamada', nome, args } · { tipo: 'medida', tokens, tps, contexto }.
// Este é o adaptador do llama-swap (OpenAI-compatível). Só conversa com o modelo que JÁ está pronto em /running:
// nunca chama carga nem descarga. Mesmo protocolo do laço de hoje em koema-ui.mjs (`conversa`).
// `comJanela` (D489): pergunta ao servidor do modelo o tamanho da janela (`n_ctx` em /upstream/<modelo>/props), uma vez por
// modelo, e devolve em `medida.janela`. Sem resposta, não inventa: a janela fica sem número e o medidor diz "não medido".
// Extensão opt-in do catálogo de cada adaptador/modelo. Sem declaração, nenhum valor é inferido.
const NIVEIS = Object.freeze(['baixo', 'medio', 'alto']);
const VALORES = new Set(['minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
export function contratoEsforco(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
  const niveis = {};
  for (const n of NIVEIS) {
    if (!Object.hasOwn(c, n)) continue;
    const valor = c[n];
    // Um valor ambíguo não pode ser traduzido com segurança de volta ao nome na UI.
    if (!VALORES.has(valor) || Object.values(niveis).includes(valor)) return null;
    niveis[n] = valor;
  }
  return Object.keys(niveis).length ? { ...niveis, observado: Object.hasOwn(c, 'observado') && c.observado === true } : null;
}
export function prepararEsforco(adaptador, modelo, preferencia, contrato) {
  if (!NIVEIS.includes(preferencia)) return null;
  const c = contratoEsforco(contrato);
  const valor = c?.[preferencia];
  return { adaptador, modelo, preferencia, solicitado: valor ? { nivel: preferencia, valor } : null, observado: null, contrato: c };
}
export function observarEsforco(medicao, usage) {
  if (!medicao?.contrato?.observado || !Object.hasOwn(usage ?? {}, 'reasoning_effort')) return;
  const valor = usage.reasoning_effort;
  const nivel = NIVEIS.find(n => typeof valor === 'string' && medicao.contrato[n] === valor);
  medicao.observado = nivel ? { nivel, valor } : null;
}
export function fecharEsforco(medicao) {
  if (!medicao) return null;
  const { adaptador, modelo, preferencia, solicitado, observado } = medicao;
  return { adaptador, modelo, preferencia, solicitado, observado };
}

export function motorLlama({ url, maxTokens = 900, buscar = fetch, comJanela = false, modeloPrivado = null }) {
  const janelas = new Map();
  return async function* motor({ mensagens, ferramentas = [], sinal, fixado, preferenciaEsforco, exigirAreaLer = false, sinteseDiretaArea = false }) {
    if (sinteseDiretaArea && !modeloPrivado) throw new Error('Síntese de área só é válida no motor privado.');
    let modelo = modeloPrivado || fixado?.modelo;
    if (!fixado && !modeloPrivado) {
      const estado = await buscar(`${url}/running`, { signal: AbortSignal.timeout(2500) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      modelo = estado?.running?.find((r) => r.state === 'ready')?.model;
      if (!modelo) throw new Error('nenhum modelo carregado no motor local');
    }
    if (comJanela && !janelas.has(modelo)) {
      if (fixado) await fixado.revalidar();
      const timeout = AbortSignal.timeout(2500);
      const props = await buscar(`${url}/upstream/${encodeURIComponent(modelo)}/props`, { signal: fixado ? AbortSignal.any([fixado.sinal, timeout]) : timeout }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      fixado?.conferir();
      janelas.set(modelo, Number(props?.default_generation_settings?.n_ctx) || null);
    }
    const janela = janelas.get(modelo) || undefined;
    // Só consulta a capacidade se há escolha explícita. A declaração é do alias realmente selecionado.
    let contrato = null;
    if (['baixo', 'medio', 'alto'].includes(preferenciaEsforco)) {
      if (fixado) await fixado.revalidar();
      const prazo = AbortSignal.timeout(2500);
      const lista = await buscar(`${url}/v1/models`, { signal: AbortSignal.any([sinal, fixado?.sinal, prazo].filter(Boolean)) })
        .then(r => r.ok ? r.json() : null).catch(() => null);
      sinal?.throwIfAborted();
      fixado?.conferir();
      const candidatos = Array.isArray(lista?.data) ? lista.data.filter(m => m?.id === modelo) : [];
      if (candidatos.length === 1) contrato = candidatos[0].capabilities?.reasoning_effort;
    }
    const esforco = prepararEsforco('local', modelo, preferenciaEsforco, contrato);
    if (exigirAreaLer && (!modeloPrivado || ferramentas.length !== 1 || ferramentas[0].function?.name !== 'area_ler')) {
      throw new Error('Recuperação de leitura só é válida no motor privado com area_ler.');
    }
    const body = JSON.stringify({ model: modelo, stream: true, max_tokens: maxTokens, ...(exigirAreaLer ? { temperature: 0 } : {}), ...(sinteseDiretaArea ? { reasoning_effort: 'none' } : esforco?.solicitado ? { reasoning_effort: esforco.solicitado.valor } : {}), messages: mensagens, ...(ferramentas.length ? { tools: ferramentas, tool_choice: exigirAreaLer ? 'required' : 'auto' } : {}) });
    if (fixado) {
      await fixado.revalidar();
      fixado.aoPost();
    }
    let terminou = false;
    try {
      const r = await buscar(`${url}/v1/chat/completions`, { method: 'POST', redirect: 'manual', signal: sinal, headers: { 'content-type': 'application/json' }, body });
      fixado?.aoCabecalho?.();
      if (!r.ok || !r.body) throw new Error(`motor local devolveu ${r.status}`);
      let resto = '', viuDone = false, tipoEvento = '';
      const chamadas = [];
      let divergiu = false;
      const ofertas = fixado ? new Set(ferramentas.map(f => f.function?.name)) : null;
      const chamadaValida = c => {
        if (!ofertas?.has(c.nome)) return false;
        try { const x = JSON.parse(c.args || '{}'); return x != null && typeof x === 'object' && !Array.isArray(x); } catch { return false; }
      };
      let fim = null; // rodada 10B (A11): por que o modelo parou (stop, length, tool_calls…), para explicar resposta vazia
      for await (const parte of r.body.pipeThrough(new TextDecoderStream())) {
        const linhas = (resto + parte).split('\n'); resto = linhas.pop();
        for (const l of linhas) {
          if (!l.trim()) { tipoEvento = ''; continue; }
          if (l.startsWith('event:')) { tipoEvento = l.slice(6).trim().toLowerCase(); continue; }
          if (!l.startsWith('data: ')) continue;
          if (l.slice(6).trim() === '[DONE]') { viuDone = true; continue; }
          if (/^(progress|loading|heartbeat|ping|keepalive)$/.test(tipoEvento)) continue;
          let o = null;
          try { o = JSON.parse(l.slice(6)); } catch { continue; }
          if (esforco && typeof o?.model === 'string' && o.model !== modelo) divergiu = true;
          observarEsforco(esforco, o?.usage);
          if (modeloPrivado && o?.model !== modeloPrivado) throw new Error('Identidade privada divergente no fluxo.');
          const d = o?.choices?.[0]?.delta || {};
          if (o?.choices?.[0]?.finish_reason) fim = String(o.choices[0].finish_reason);
          if (d.reasoning_content) {
            if (typeof d.reasoning_content === 'string' && d.reasoning_content.trim()) fixado?.aoDelta?.('raciocinio');
            yield { tipo: 'raciocinio', delta: d.reasoning_content };
          }
          if (d.content) {
            if (typeof d.content === 'string' && d.content.trim()) fixado?.aoDelta?.('texto');
            yield { tipo: 'texto', delta: d.content };
          }
          for (const c of d.tool_calls || []) {
            if(modeloPrivado && (!Number.isInteger(c.index) || c.index<0 || c.index>32 || (c.type!==undefined && c.type!=='function') || (c.function?.name!==undefined && typeof c.function.name!=='string') || (c.function?.arguments!==undefined && typeof c.function.arguments!=='string'))) throw new Error('tool_calls privado malformado.');
            const alvo = (chamadas[c.index ?? 0] ||= { nome: '', args: '', marco: null });
            if(c.id) alvo.id=c.id;
            if(c.type) alvo.type=c.type;
            if (c.function?.name) {
              alvo.nome += c.function.name;
              alvo.marco = null;
            }
            if (c.function?.arguments) {
              if (!alvo.args) alvo.marco = null; // Os argumentos explícitos substituem o {} implícito.
              alvo.args += c.function.arguments;
            }
            if (fixado && alvo.marco === null && chamadaValida(alvo)) alvo.marco = performance.now();
          }
          if (o?.timings?.predicted_n != null) yield { tipo: 'medida', tps: o.timings.predicted_per_second, tokens: o.timings.predicted_n, contexto: (o.timings.prompt_n || 0) + (o.timings.cache_n || 0) + (o.timings.predicted_n || 0), cache: o.timings.cache_n || 0, janela };
        }
      }
      fixado?.aoFimFluxo?.(viuDone || fim !== null ? 'completo' : 'incompleto');
      terminou = true;
      if (modeloPrivado && (!viuDone || (chamadas.length && fim !== 'tool_calls'))) throw new Error('Fluxo privado incompleto ou tool_calls inválidos.');
      for (const c of chamadas.filter(Boolean)) {
        if(modeloPrivado && (typeof c.id!=='string' || !c.id || c.type!=='function' || !ferramentas.some(f=>f.function?.name===c.nome))) throw new Error('tool_calls privado fora do contrato.');
        if (fixado && c.marco !== null && chamadaValida(c)) fixado.aoDelta?.('chamada', c.marco);
        yield { tipo: 'chamada', nome: c.nome, args: c.args || '{}' };
      }
      if (esforco && divergiu) esforco.observado = null;
      yield { tipo: 'fim', motivo: fim, ...(esforco && (viuDone || fim !== null) ? { esforco: fecharEsforco(esforco) } : {}) };
    } finally {
      if (!terminou) fixado?.aoFimFluxo?.(sinal?.aborted ? 'interrompido' : 'erro');
    }
  };
}
