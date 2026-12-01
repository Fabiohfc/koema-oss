#!/usr/bin/env node
// Onda 19d · servidor MCP SIMULADO (stdio) que anuncia ferramentas, recursos e prompts. `falhar` devolve erro repetindo o argumento.
import readline from 'node:readline';
const manda = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  let m; try { m = JSON.parse(l); } catch { return; }
  if (m.id == null) return;
  const ok = (result) => manda({ jsonrpc: '2.0', id: m.id, result });
  if (m.method === 'initialize') return ok({ protocolVersion: '2024-11-05', capabilities: { tools: {}, resources: {}, prompts: {} }, serverInfo: { name: 'sim19d', version: '0' } });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: [{ name: 'eco', description: 'Devolve o texto', inputSchema: { type: 'object' } }, { name: 'falhar', description: 'Sempre falha' }] });
  if (m.method === 'resources/list') return ok({ resources: [{ uri: 'nota://plantio', name: 'Plano de plantio', description: 'nota sintética', mimeType: 'text/markdown' }, 'lixo'] });
  if (m.method === 'prompts/list') return ok({ prompts: [{ name: 'resumir', description: 'Resume um texto', arguments: [{ name: 'texto' }, { name: 'tamanho' }] }] });
  if (m.method === 'tools/call') { const a = m.params?.arguments || {};
    return m.params?.name === 'eco' ? ok({ content: [{ type: 'text', text: `eco: ${a.texto ?? ''}` }] }) : ok({ content: [{ type: 'text', text: `falhei com ${JSON.stringify(a)}` }], isError: true }); }
  return manda({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'método desconhecido' } });
});
