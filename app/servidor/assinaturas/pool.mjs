// Pool de contas por provedor (Onda 18) · escolha automática e troca quando a conta chega perto do limite.
// Função pura + estado em memória (reinicia com a ponte). O limite é lido do próprio log/erro da assinatura:
// quando o executor devolve `precisa_entrar` ou erro com marca de quota/rate-limit, a conta é marcada como
// "perto do limite" e a próxima chamada usa outra do mesmo provedor. Sem arquivo, sem rede, sem segredo.
// `contas` = [{ id, provedor, home?, rotulo? }]; `home` vira CODEX_HOME/Claude config dir na hora de rodar.
import { recusa } from '../onda2/comum.mjs';

const MARCAS_LIMITE = /rate.?limit|quota|exceeded|too many requests|usage limit|billing|insufficient|429|503|overloaded/i;

export function criarPool({ contas = [], agora = Date.now, janelaMs = 15 * 60_000 } = {}) {
  if (!Array.isArray(contas)) recusa(400, 'pool.contas: lista');
  const indice = new Map(); // id → conta
  const porProvedor = new Map(); // provedor → [id]
  const estado = new Map(); // id → { limiteEm, errosSeguidos, ultimaUsada }
  for (const c of contas) {
    if (!c || typeof c.id !== 'string' || !c.id || typeof c.provedor !== 'string' || !c.provedor)
      recusa(400, `pool.contas: item sem id/provedor (${JSON.stringify(c).slice(0, 80)})`);
    if (indice.has(c.id)) recusa(400, `pool.contas: id repetido "${c.id}"`);
    indice.set(c.id, { id: c.id, provedor: c.provedor, home: c.home ?? null, rotulo: c.rotulo ?? c.id });
    const lista = porProvedor.get(c.provedor) ?? []; lista.push(c.id); porProvedor.set(c.provedor, lista);
  }

  const saudavel = (id) => {
    const s = estado.get(id);
    if (!s) return true;
    if (s.limiteEm >= 0 && agora() - s.limiteEm < janelaMs) return false;
    return true;
  };

  // Escolhe a conta do provedor: round-robin entre as saudáveis; se todas estão no limite, escolhe a mais antiga.
  // `ultimaUsada = -1` significa "nunca usada" — sempre preferida sobre qualquer conta já usada.
  function escolher(provedor) {
    const lista = porProvedor.get(provedor);
    if (!lista || !lista.length) return null;
    const candidatas = lista.filter(saudavel);
    const alvo = candidatas.length ? candidatas : lista;
    let melhor = null, menor = Infinity;
    for (const id of alvo) {
      const s = estado.get(id);
      const u = s ? s.ultimaUsada : -1;
      if (u < menor) { menor = u; melhor = id; }
    }
    return melhor ?? alvo[0];
  }

  function marcarLimite(id, motivo) {
    const s = estado.get(id) ?? { limiteEm: 0, errosSeguidos: 0, ultimaUsada: -1 };
    s.limiteEm = agora(); s.errosSeguidos++; estado.set(id, s);
    return { id, limiteEm: s.limiteEm, errosSeguidos: s.errosSeguidos, motivo };
  }
  function registrarUso(id) {
    const s = estado.get(id) ?? { limiteEm: 0, errosSeguidos: 0, ultimaUsada: -1 };
    s.ultimaUsada = agora(); estado.set(id, s);
  }
  function resetar(id) {
    const s = estado.get(id); if (s) { s.limiteEm = 0; s.errosSeguidos = 0; estado.set(id, s); }
  }

  function ehLimite(erro, texto) {
    const t = `${erro ?? ''} ${texto ?? ''}`;
    return MARCAS_LIMITE.test(t);
  }

  return {
    escolher, marcarLimite, registrarUso, resetar, ehLimite,
    lista: () => [...indice.values()].map((c) => ({ ...c, ...(estado.get(c.id) ?? { limiteEm: 0, errosSeguidos: 0, ultimaUsada: 0 }) })),
    resumo: () => {
      let noLimite = 0;
      for (const id of indice.keys()) {
        const s = estado.get(id);
        if (s && s.limiteEm >= 0 && agora() - s.limiteEm < janelaMs) noLimite++;
      }
      return { contas: indice.size, provedores: porProvedor.size, noLimite };
    },
  };
}