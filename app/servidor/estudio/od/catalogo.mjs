// Toda entrada é conteúdo não confiável; o catálogo só serve como contexto de composição.
import fs from 'node:fs';
import path from 'node:path';
import { findSkillById, listSkills } from './skills.mjs';
import { renderPluginBlock, snapshotPluginDo } from './plugin-block.mjs';

function percorrer(root, filtro, max = 1000) {
  const out = [];
  const walk = (dir, depth = 0) => {
    if (depth > 12 || out.length >= max) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.isSymbolicLink() || ent.name.startsWith('.')) continue;
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p, depth + 1);
      else if (ent.isFile() && filtro(ent.name)) out.push(p);
    }
  };
  walk(root);
  return out.sort();
}

// OD205 · catálogo do Estúdio sobre a porta fiel de listSkills (od/skills.mjs, skills.ts:232).
// `roots` são raízes de assets (cada uma com `skills/`); a primeira é a do usuário, como no OD.
// Os campos `nome`/`descricao`/`caminho`/`conteudo` são a vista da Koema sobre o SkillInfo do OD.
export function listarSkillsOD(roots) {
  const skillRoots = (Array.isArray(roots) ? roots : [roots])
    .filter(Boolean)
    .map(root => path.join(root, 'skills'));
  return listSkills(skillRoots).map(({ body, dir, ...skill }) => ({
    ...skill,
    nome: String(skill.name).slice(0, 120),
    // Koema: sem `description`, cai na primeira linha do corpo (o seletor da tela precisa de texto).
    descricao: (skill.description || body.split(/\r?\n/).find(x => x.trim()) || '').slice(0, 600),
    caminho: path.join(dir, 'SKILL.md'),
    conteudo: body.slice(0, 64 * 1024),
    nao_confiavel: true,
  }));
}

// porta de apps/daemon/src/mcp.ts:2547-2563 e plugins/registry.ts:410 — catálogo local.
export function listarPluginsOD(root) {
  return percorrer(
    path.join(root, 'plugins'),
    n => n === 'open-design.json',
    3000,
  ).flatMap(file => {
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!d || typeof d !== 'object' || Array.isArray(d)) return [];
      const rel = path.relative(
        path.join(root, 'plugins'),
        path.dirname(file),
      ).split(path.sep).join('/');
      if (rel === 'scenarios/od-next-strategy') return [];
      const nome = String(d.name || d.id || path.basename(path.dirname(file))).slice(0, 160);
      return [{
        id: rel,
        nome,
        descricao: String(d.description || d.summary || '').slice(0, 800),
        tipo: String(d.type || 'plugin'),
        metadados: d,
        caminho: file,
        nao_confiavel: true,
      }];
    } catch { return []; }
  });
}

// porta de apps/daemon/src/mcp.ts:2547-2563 — formato enxuto de list_plugins.
export function formatarPluginsParaAgente(plugins = []) {
  return (Array.isArray(plugins) ? plugins : []).map(plugin => {
    const manifest = plugin?.metadados || {};
    const od = manifest.od || {};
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
}

// porta de findSkillById (apps/daemon/src/skills.ts:148) — ids legados passam por SKILL_ID_ALIASES;
// a Koema também aceita o nome exibido.
export function resolverSkillProjeto({ skills = [], id }) {
  if (!Array.isArray(skills) || !id) return null;
  return findSkillById(skills, id) || skills.find(s => s.nome === id) || null;
}

// OD208 · seleção local no projeto substitui a busca MCP e injeta o bloco do plugin.
export function comporPluginsAtivos(plugins = [], ids = []) {
  const selecionados = new Set(Array.isArray(ids) ? ids : []);
  return plugins
    .filter(plugin => selecionados.has(plugin.id) || selecionados.has(plugin.nome))
    .map(plugin => renderPluginBlock(snapshotPluginDo(plugin)));
}

