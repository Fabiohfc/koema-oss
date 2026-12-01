#!/usr/bin/env node
// Onda 19d · servidor MCP SIMULADO para o portão de verificação: a lista de ferramentas vem de um arquivo JSON (argumento 1), relido a cada
// tools/list, para o teste trocar a lista entre uma ligação e outra. Toda ferramenta devolve "feito: <nome>" e anota a chamada no arquivo .log.
import fs from 'node:fs';
import readline from 'node:readline';
const arq = process.argv[2], manda = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  let m; try { m = JSON.parse(l); } catch { return; }
  if (m.id == null) return;
  const ok = (result) => manda({ jsonrpc: '2.0', id: m.id, result });
  if (m.method === 'initialize') return ok({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'simv', version: '0' } });
  if (m.method === 'tools/list') return ok({ tools: JSON.parse(fs.readFileSync(arq, 'utf8')) });
  if (m.method === 'tools/call') { fs.appendFileSync(`${arq}.log`, `${m.params?.name}\n`); return ok({ content: [{ type: 'text', text: `feito: ${m.params?.name}` }] }); }
  return manda({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'método desconhecido' } });
});
