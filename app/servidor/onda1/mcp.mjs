// Onda 1 · configuração em leitura: MCP configurados (S13), manifesto de agentes (S09), mods instalados (S05, parte) e Sobre (S23).
// De config de MCP sai SÓ nome, tipo e o nome do programa (ou o host). Nunca env, args, headers ou URL inteira: é ali que mora token.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { limpa as limpaPadrao, tenta } from './comum.mjs';

const NOME = /^[\w.@-]{1,80}$/;
const lerJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const deObjeto = (origem, obj) => Object.entries(obj && typeof obj === 'object' ? obj : {}).filter(([n]) => NOME.test(n)).map(([nome, c]) => {
  const url = typeof c?.url === 'string' ? tenta(() => new URL(c.url).hostname, null) : null;
  const cmd = Array.isArray(c?.command) ? c.command[0] : c?.command;
  return { nome, origem, tipo: url ? 'remoto' : 'local', programa: typeof cmd === 'string' ? path.basename(cmd).slice(0, 60) : null, host: url, desligado: c?.disabled === true || c?.enabled === false || undefined };
});

export function mcp({ koemaJson, claudeJson, codexToml, opencodeJson } = {}) {
  const fontes = {}, servidores = [];
  // D887-7: a configuração da Koema (<KOEMA_HOME>/mcp.json, mesmo formato mcpServers com type stdio/http) é a fonte primária; as de fora seguem só como leitura.
  const koema = koemaJson && tenta(() => lerJson(koemaJson), null);
  if (koema) { fontes.koema = koemaJson; servidores.push(...deObjeto('koema', koema.mcpServers)); }
  const claude = claudeJson && tenta(() => lerJson(claudeJson), null);
  if (claude) { fontes.claude = claudeJson; servidores.push(...deObjeto('claude', claude.mcpServers)); }
  const toml = codexToml && tenta(() => fs.readFileSync(codexToml, 'utf8'), null);
  if (toml !== null && toml !== undefined && codexToml) {
    fontes.codex = codexToml;
    // Leitor mínimo: só a tabela [mcp_servers.<nome>] e a linha `command`/`url` dela; subtabelas (.env) são ignoradas por inteiro.
    let atual = null;
    for (const l of toml.split('\n')) {
      const t = /^\s*\[([^\]]+)\]\s*$/.exec(l);
      if (t) { const m = /^mcp_servers\.([\w@-]{1,80})$/.exec(t[1]); atual = m ? { nome: m[1], origem: 'codex', tipo: 'local', programa: null, host: null } : null; if (atual) servidores.push(atual); continue; }
      const c = atual && /^\s*(command|url)\s*=\s*"([^"]*)"/.exec(l);
      if (c?.[1] === 'command') atual.programa = path.basename(c[2]).slice(0, 60);
      if (c?.[1] === 'url') { atual.tipo = 'remoto'; atual.host = tenta(() => new URL(c[2]).hostname, null); }
    }
  }
  const oc = opencodeJson && tenta(() => lerJson(opencodeJson), null);
  if (oc) { fontes.opencode = opencodeJson; servidores.push(...deObjeto('opencode', oc.mcp)); }
  const porOrigem = {};
  for (const s of servidores) porOrigem[s.origem] = (porOrigem[s.origem] || 0) + 1;
  return { servidores, por_origem: porOrigem, fontes };
}

// S09 · manifesto de sessões (~/.koema/sessoes.tsv: nome, pasta, comando). Do comando sai só o programa, sem o prompt.
export function manifesto(tsv, { limpa = limpaPadrao } = {}) {
  const txt = tenta(() => fs.readFileSync(tsv, 'utf8'), null);
  if (txt === null) return { agentes: null, fonte: null };
  return { fonte: tsv, agentes: txt.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => { const [nome, pasta, cmd = ''] = l.split('\t'); return { nome: String(nome).slice(0, 80), pasta: pasta || null, programa: limpa(cmd.split(' "')[0].slice(0, 120)) || null }; }) };
}

// S05 (parte) · que mods estão instalados (guarda-saida é a trava de envio). A regra em si não é lida aqui.
export function mods(pasta) {
  const nomes = tenta(() => fs.readdirSync(pasta, { withFileTypes: true }), null);
  return nomes ? { mods: nomes.filter((e) => e.isDirectory() && NOME.test(e.name)).map((e) => e.name).sort(), fonte: pasta } : { mods: null, fonte: null };
}

// S23 · Sobre: versão do app e onde roda.
export function sobre(pacote) {
  const p = tenta(() => lerJson(pacote), {});
  return { nome: p.name || null, versao: p.version || process.env.KOEMA_APP_VERSAO || null, /* no pacote, a versão vem do Electron (electron/main.ts) */ node: process.version, sistema: `${os.type()} ${os.release()}`, arquitetura: os.arch(), fonte: pacote };
}
