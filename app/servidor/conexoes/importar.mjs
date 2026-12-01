// Importação declarativa. Não executa configuração e nunca transporta valores de env/headers.
export function mapaConfiguracao(texto) {
  let j;
  try { j = JSON.parse(texto); } catch {
    // Subconjunto estrito do TOML do Codex: tabelas MCP, strings e arrays de strings.
    // Forma desconhecida falha explicitamente, sem interpretar código.
    const mapa = {}; let atual = null, emEnv = false;
    for (const linha of texto.split(/\r?\n/)) {
      const l = linha.trim(); if (!l || l.startsWith('#')) continue;
      const tabela = /^\[mcp_servers\.(?:"([\w.-]+)"|([\w-]+))(\.env)?\]\s*(?:#.*)?$/.exec(l);
      if (tabela) { const nome = tabela[1] || tabela[2]; atual = mapa[nome] ??= {}; emEnv = Boolean(tabela[3]); continue; }
      if (l.startsWith('[')) { atual = null; continue; }
      if (!atual) continue;
      const m = /^([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(.*)$/.exec(l); if (!m) throw new Error('TOML MCP não reconhecido. Exporte o bloco como JSON ou use strings e arrays em uma linha.');
      const [, k, valor] = m;
      if (emEnv) { (atual.env ??= {})[k] = `\${${k}}`; continue; }
      if (!['command', 'args', 'url', 'env_vars'].includes(k)) continue;
      let v; try { v = JSON.parse(valor); } catch { throw new Error(`Campo TOML ${k}: use uma string ou lista de strings em uma linha, ou importe JSON.`); }
      if (k === 'env_vars') { if (!Array.isArray(v)) throw new Error('env_vars precisa ser uma lista de nomes.'); atual.env = Object.fromEntries(v.map((n) => [n, `\${${n}}`])); }
      else atual[k] = v;
    }
    if (!Object.keys(mapa).length) throw new Error('Não achei servidores MCP. Envie mcpServers (Claude/Cursor), servers (VS Code), mcp (opencode) ou mcp_servers (Codex).');
    return mapa;
  }
  const mapa = j?.mcpServers ?? j?.servers ?? j?.mcp_servers ?? j?.mcp ?? j;
  if (!mapa || typeof mapa !== 'object' || Array.isArray(mapa)) throw new Error('O mapa de servidores MCP precisa ser um objeto.');
  return Object.fromEntries(Object.entries(mapa).map(([nome, v]) => [nome, v && typeof v === 'object' ? { ...v, ...(v.environment ? { env: v.environment } : {}) } : v]));
}
