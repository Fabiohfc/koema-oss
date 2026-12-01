#!/usr/bin/env node
// Onda 19d · o lado stdio do servidor MCP do app. É ESTE programa que o outro (Claude Code, Codex, um editor) roda:
//   node servidor/mcp/stdio.mjs <caminho do soquete>      (o comando exato aparece em Configurações › MCP e conectores)
// Ele não tem lógica: liga a entrada e a saída padrão ao soquete Unix da ponte, que é quem responde. App fechado ou nenhuma capacidade
// ligada = o soquete não existe, e este programa sai com código 1 dizendo isso no erro padrão.
import net from 'node:net';

const soquete = process.argv[2];
if (!soquete) { process.stderr.write('uso: node stdio.mjs <caminho do soquete do Koema>\n'); process.exit(2); }
const s = net.createConnection(soquete);
s.on('error', () => { process.stderr.write('Koema: o app não está aberto ou nenhuma capacidade do servidor MCP está ligada.\n'); process.exit(1); });
s.on('connect', () => { process.stdin.pipe(s); s.pipe(process.stdout); });
s.on('close', () => process.exit(0));
