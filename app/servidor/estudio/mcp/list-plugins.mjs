// Porta de apps/daemon/src/mcp.ts:2547-2562.
export async function listarPluginsMcp({ obterPlugins }) {
  const raw = await obterPlugins();
  const plugins = (raw?.plugins ?? []).map((plugin) => {
    const manifest = plugin?.manifest ?? {};
    const od = manifest.od ?? {};
    const resultado = {
      id: plugin?.id,
      title: manifest.title ?? plugin?.title ?? plugin?.id,
    };

    if (typeof manifest.description === 'string') {
      resultado.description = manifest.description;
    }

    const kind = od.taskKind ?? od.kind;
    if (typeof kind === 'string') resultado.kind = kind;
    if (Array.isArray(manifest.tags)) resultado.tags = manifest.tags;

    return resultado;
  });

  return { plugins };
}
