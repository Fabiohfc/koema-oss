// Porta de apps/daemon/src/mcp.ts:2573-2596 (Open Design @ ac476788b).
const MAX_MODELS = 10;

export async function listarAgentes(
  { includeUnavailable = false } = {},
  { obterAgentes },
) {
  const raw = await obterAgentes();
  const all = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.agents)
      ? raw.agents
      : raw && typeof raw === 'object'
        ? Object.values(raw)
        : [];
  const filtered = includeUnavailable
    ? all
    : all.filter(agent => agent?.available === true);
  const agents = filtered.map(agent => {
    const models = Array.isArray(agent?.models) ? agent.models : [];
    const out = {
      id: agent?.id,
      name: agent?.name,
      models: models.slice(0, MAX_MODELS),
      modelsCount: models.length,
    };
    if (typeof agent?.version === 'string' && agent.version.length > 0) {
      out.version = agent.version;
    }
    if (includeUnavailable) {
      out.available = Boolean(agent?.available);
      if (typeof agent?.installUrl === 'string') {
        out.installUrl = agent.installUrl;
      }
    }
    return out;
  });
  return { agents };
}
