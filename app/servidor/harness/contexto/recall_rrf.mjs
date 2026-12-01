// P3: contrato somente leitura, ligado exclusivamente por dependências do servidor.
// Adaptadores retornam rankings (ordem = rank) com cobertura exata; não há busca
// implícita, expansão de escopo, persistência ou conversão de cápsulas em texto.
const campos = ['dono', 'workspace', 'sessao', 'destino'];
const igual = (a, b) => campos.every(k => a?.[k] === b?.[k]);
const idValido = x => typeof x === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(x);
const comparar = (a, b) => a < b ? -1 : a > b ? 1 : 0;

export async function recallRrf({ texto, sessao, destino, escopo }, contrato) {
  try {
    if (!escopo || !campos.every(k => idValido(escopo[k])) || destino !== 'local' ||
        escopo.destino !== destino || escopo.sessao !== sessao || typeof texto !== 'string' || !texto.trim()) return [];
    const s = Object.freeze(Object.fromEntries(campos.map(k => [k, escopo[k]])));
    if (typeof contrato?.autorizar !== 'function' || typeof contrato?.pode !== 'function' ||
        await contrato.autorizar(s) !== true) return [];
    const fontes = contrato.fontes;
    if (!Array.isArray(fontes) || !fontes.length || fontes.length > 8 ||
        fontes.some(f => !idValido(f?.id) || !['texto', 'grafo'].includes(f.tipo) || typeof f.buscar !== 'function') ||
        new Set(fontes.map(f => f.id)).size !== fontes.length) return [];
    const acumulados = new Map(), revalidar = [];
    for (const f of [...fontes].sort((a, b) => comparar(a.id, b.id))) {
      const r = await f.buscar(Object.freeze({ texto, escopo: s }));
      // Falha de qualquer fonte declarada invalida o conjunto: nunca amplia fallback.
      if (!igual(r?.cobertura, s) || !Array.isArray(r.itens) || r.itens.length > 200) return [];
      const vistos = new Set();
      for (const [indice, item] of r.itens.entries()) {
        // Só notas textuais explícitas. Contextos reservados/cápsulas não pertencem
        // a este contrato; a política nativa do adaptador continua obrigatória.
        if (!igual(item?.escopo, s) || item.tipo !== 'nota' || !idValido(item.id) ||
            item.confidencial === true || item.reservado === true || typeof item.texto !== 'string') continue;
        const dado = Object.freeze({ tipo: item.tipo, id: item.id, texto: item.texto, escopo: s });
        // A política existente precisa de TODOS os metadados (marcas, origem etc.).
        // Cópia isolada impede que o callback altere o dado que será composto.
        if (await contrato.pode(Object.freeze(structuredClone(item)), s) !== true) continue;
        revalidar.push(structuredClone(item));
        const chave = `${dado.tipo}:${dado.id}`;
        const atual = acumulados.get(chave);
        if (atual && atual.texto !== dado.texto) return []; // identidade conflitante não é evidência
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        const entrada = atual || { ...dado, pontos: 0, origens: [] };
        entrada.pontos += 1 / (60 + indice + 1);
        entrada.origens.push({ fonte: f.id, tipo: f.tipo, id: dado.id, rank: indice + 1, ...(item.origem ? { evidencia: structuredClone(item.origem) } : {}) });
        acumulados.set(chave, entrada);
      }
    }
    for (const item of revalidar) if (await contrato.pode(Object.freeze(item), s) !== true) return [];
    if (await contrato.autorizar(s) !== true) return [];
    return [...acumulados.values()].sort((a, b) => b.pontos - a.pontos || comparar(a.id, b.id));
  } catch { return []; } // erros do adaptador não viram diagnósticos com dados
}
