#!/usr/bin/env node
// Servidor MCP SIMULADO que devolve IMAGEM (como o koema-tela `tela_screenshot`). stdio, JSON-RPC por linha; sem rede, não grava nada.
// `tela`: PNG 1x1 válido · `disfarce`: diz PNG mas o conteúdo não é · `grande`: PNG acima do teto do teste · `b64ruim`: base64 quebrado · `gif`: tipo fora da lista.
import readline from 'node:readline';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const manda = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const img = (data, mimeType = 'image/png') => ({ type: 'image', data, mimeType });
const RES = {
  tela: [{ type: 'text', text: 'captura feita' }, img(PNG)],
  disfarce: [img(Buffer.from('GIF89a isto não é png').toString('base64'))],
  grande: [img(Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(4000)]).toString('base64'))],
  b64ruim: [img('@@@nao-e-base64@@@')],
  gif: [img(Buffer.from('GIF89a\x01\x00\x01\x00').toString('base64'), 'image/gif')],
};
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  let m; try { m = JSON.parse(l); } catch { return; }
  if (m.id == null) return;
  if (m.method === 'initialize') return manda({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'tela-simulada', version: '0' } } });
  if (m.method === 'tools/list') return manda({ jsonrpc: '2.0', id: m.id, result: { tools: Object.keys(RES).map((name) => ({ name, description: name, inputSchema: { type: 'object' } })) } });
  const c = RES[m.params?.name];
  return manda({ jsonrpc: '2.0', id: m.id, result: { content: c ?? [{ type: 'text', text: 'desconhecida' }], isError: !c } });
});
