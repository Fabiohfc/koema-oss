#!/usr/bin/env node
// Igual ao simulador da onda 19d, mas a ferramenta `mudo` faz o servidor parar de responder ao `ping` e `fala` volta a responder (para provar a sonda que falha).
import readline from 'node:readline';
let mudo = false;
const manda = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  let m; try { m = JSON.parse(l); } catch { return; }
  if (m.id == null) return;
  const ok = (result) => manda({ jsonrpc: '2.0', id: m.id, result });
  if (m.method === 'initialize') return ok({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'simmudo', version: '0' } });
  if (m.method === 'ping') return mudo ? undefined : ok({});
  if (m.method === 'tools/list') return ok({ tools: [{ name: 'eco', description: 'Devolve o texto', inputSchema: { type: 'object' } }, { name: 'falhar', description: 'Sempre falha' }, { name: 'mudo', description: 'Para de responder ao ping' }, { name: 'fala', description: 'Volta a responder ao ping' }] });
  if (m.method === 'tools/call') { const a = m.params?.arguments || {};
    if (m.params?.name === 'mudo' || m.params?.name === 'fala') { mudo = m.params.name === 'mudo'; return ok({ content: [{ type: 'text', text: mudo ? 'mudo' : 'fala' }] }); }
    return m.params?.name === 'eco' ? ok({ content: [{ type: 'text', text: `eco: ${a.texto ?? ''}` }] }) : ok({ content: [{ type: 'text', text: `falhei com ${JSON.stringify(a)}` }], isError: true }); }
  return manda({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'método desconhecido' } });
});
