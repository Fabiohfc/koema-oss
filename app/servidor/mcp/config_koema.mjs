// D887 · fatia 1 · a configuração de MCP da KOEMA (<KOEMA_HOME>/mcp.json, mesmo formato do `mcpServers` do Claude Code, mas é da Koema).
// `lerConfigKoema` converte cada entrada no "pedido" que o cliente MCP PRÓPRIO do app entende (servidor/mcp/cliente.mjs): stdio → local, http → remoto.
// Só NOMES de variável de ambiente saem daqui (o valor nunca é lido); entrada inválida é descartada em silêncio; arquivo ausente/ilegível = nenhuma conexão.
import fs from 'node:fs';

const NOME = /^[A-Za-z0-9][\w.-]{0,63}$/, VAR = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export function lerConfigKoema(arquivo) {
  let j; try { j = JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return {}; }
  const servidores = j && typeof j === 'object' && !Array.isArray(j) && j.mcpServers && typeof j.mcpServers === 'object' && !Array.isArray(j.mcpServers) ? j.mcpServers : {};
  const saida = {};
  for (const [nome, v] of Object.entries(servidores)) {
    if (!NOME.test(nome) || !v || typeof v !== 'object') continue;
    if (v.type === 'stdio' && typeof v.command === 'string' && v.command) saida[nome] = { pedido: { tipo: 'local', comando: v.command, args: Array.isArray(v.args) ? v.args.filter((a) => typeof a === 'string') : [], variaveis: Object.keys(v.env && typeof v.env === 'object' ? v.env : {}).filter((k) => VAR.test(k)), ...(v.sessaoGrafica === true ? { sessaoGrafica: true } : {}) } };
    else if (v.type === 'http' && typeof v.url === 'string' && v.url) saida[nome] = { pedido: { tipo: 'remoto', url: v.url } };
  }
  return saida;
}
