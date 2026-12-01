// Onda 18 C10 · Proveniência, esquecimento (tombstone) e correção da memória.
// Escopo: linha "Proveniência e esquecer; memória que se corrige" do tabelão.
// - Proveniência de TODA nota: frontmatter (date/tags/description) + git log do arquivo da nota no hub.
// - Esquecer: tombstone reversível dentro da pasta de dados do app (NUNCA apaga o hub). A nota some da tela
//   enquanto o tombstone existir; restaurar remove o tombstone.
// - Corrigir: gera uma PROPOSTA de nova versão na quarentena (via prepararMemoria). Nunca escreve no hub.
// Teste obrigatório com hub falso: nenhuma função daqui lê/grava ~/.claude/koema-memory real nos testes.
import fs from 'node:fs';
import path from 'node:path';
import { limpa, sha, recusa as recusaPadrao, exigeConfirmacao as confirmaPadrao, tenta } from './onda2/comum.mjs';
import { prepararMemoria } from './harness/ferramentas.mjs';

const ID_NOTA = /^[\w.\- ]{1,200}$/;
const RE_TOMB = /^t-[0-9a-f]{12}$/;

function lerFrontmatter(texto) {
  const m = /^---\n([\s\S]*?)\n---/.exec(texto || '');
  if (!m) return {};
  const fm = {};
  for (const linha of m[1].split('\n')) {
    const kv = /^([\w-]+)\s*:\s*(.*?)\s*$/.exec(linha);
    if (kv) fm[kv[1]] = kv[2].replace(/^["']|["']$/g, '');
  }
  return fm;
}

export function criarMemoriaProveniencia({ hub, dir, preparaProposta = prepararMemoria, agora = Date.now, recusa = recusaPadrao, exigeConfirmacao = confirmaPadrao, rodaGit } = {}) {
  if (!hub || !dir) throw new Error('criarMemoriaProveniencia: informe `hub` e `dir`');
  const tombDir = path.join(dir, 'tombstones');
  const corrDir = path.join(dir, 'correcoes');

  const caminhoNota = (id) => {
    if (!ID_NOTA.test(id)) return null;
    const raiz = path.join(hub, `${id}.md`);
    if (fs.existsSync(raiz)) return raiz;
    const sk = path.join(hub, 'skills', `${id}.md`);
    if (fs.existsSync(sk)) return sk;
    return null;
  };

  const leTombstones = () => {
    const m = new Map();
    for (const n of tenta(() => fs.readdirSync(tombDir), [])) {
      if (!RE_TOMB.test(n.replace(/\.json$/, ''))) continue;
      const o = tenta(() => JSON.parse(fs.readFileSync(path.join(tombDir, n), 'utf8')), null);
      if (o && typeof o.nota === 'string') m.set(o.nota, o);
    }
    return m;
  };

  const gravaJson = (pasta, id, obj) => {
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    const tmp = path.join(pasta, `${id}.tmp`), fim = path.join(pasta, `${id}.json`);
    fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
    fs.renameSync(tmp, fim);
  };

  function proveniencia(id) {
    const p = caminhoNota(id);
    if (!p) recusa(404, 'nota não encontrada');
    const texto = tenta(() => fs.readFileSync(p, 'utf8'), '');
    const fm = lerFrontmatter(texto);
    const stat = tenta(() => fs.statSync(p), null);
    let git = null;
    if (rodaGit) {
      try {
        const out = rodaGit(['log', '--pretty=format:%H|%cI|%an|%s', '-n', '5', '--', p]);
        if (out && out.trim()) {
          git = out.trim().split('\n').map((l) => {
            const [hash, data, autor, msg] = l.split('|');
            return { hash, data, autor, msg };
          });
        }
      } catch (_) { /* git pode falhar: hub sem repo */ }
    }
    return {
      id, caminho: p, frontmatter: fm, modificada: stat ? stat.mtimeMs : null, git,
      origem: fm.fonte || fm.source || null, data: fm.date || null,
      tags: fm.tags || null, descricao: fm.description || null,
    };
  }

  function previaEsquecer(id) {
    const p = caminhoNota(id);
    if (!p) recusa(404, 'nota não encontrada');
    const t = leTombstones().get(id);
    if (t) recusa(409, 'esta nota já está esquecida (tombstone existe)');
    const texto = tenta(() => fs.readFileSync(p, 'utf8'), '');
    const fm = lerFrontmatter(texto);
    return { id, titulo: fm.description || fm.name || id, data: fm.date || null, tags: fm.tags || null,
      aviso: 'A nota some da tela enquanto o tombstone existir. O arquivo no hub NÃO é apagado.' };
  }

  function esquecer(c = {}) {
    const prev = previaEsquecer(c.id);
    exigeConfirmacao(c, `Esquecer a nota "${prev.titulo}" (${c.id})?\nEla vai sumir da tela de Memória, mas o arquivo continua no hub.\nRestaurar remove o tombstone e a nota volta.`);
    const obj = { id: `t-${sha(`${c.id}${agora()}`).slice(0, 12)}`, nota: c.id, em: agora(), motivo: limpa(String(c.motivo || '')).slice(0, 300) || null };
    gravaJson(tombDir, obj.id, obj);
    return { feito: `nota ${c.id} esquecida (tombstone ${obj.id})`, tombstone: obj.id };
  }

  function restaurar(c = {}) {
    const id = typeof c.tombstone === 'string' && RE_TOMB.test(c.tombstone) ? c.tombstone : null;
    if (!id) recusa(400, 'tombstone inválido');
    const p = path.join(tombDir, `${id}.json`);
    const obj = tenta(() => JSON.parse(fs.readFileSync(p, 'utf8')), null);
    if (!obj) recusa(404, 'tombstone não encontrado');
    fs.unlinkSync(p);
    return { feito: `nota ${obj.nota} restaurada (tombstone ${id} removido)`, nota: obj.nota };
  }

  function listaTombstones() {
    return [...leTombstones().values()].sort((a, b) => b.em - a.em);
  }

  function proporCorrecao(c = {}) {
    const id = c.id, novoTexto = c.texto;
    if (!ID_NOTA.test(id)) recusa(400, 'id de nota inválido');
    if (typeof novoTexto !== 'string' || novoTexto.trim().length < 1 || novoTexto.length > 60000) recusa(400, 'texto: 1 a 60000 caracteres');
    const p = caminhoNota(id);
    if (!p) recusa(404, 'nota não encontrada');
    const atual = tenta(() => fs.readFileSync(p, 'utf8'), '');
    if (atual === novoTexto) recusa(409, 'o texto proposto é igual ao atual');
    const fm = lerFrontmatter(atual);
    const prep = preparaProposta({ args: { titulo: `Correção de ${fm.name || id}`, conteudo: `# Correção proposta para ${id}\n\n## Texto atual (resumo)\n${atual.slice(0, 800)}\n\n## Novo texto\n${novoTexto}\n\n---\nOrigem: tela de Memória (Corrigir). Revisar antes de entrar no hub.` } });
    const obj = { id: `c-${sha(`${id}${agora()}`).slice(0, 12)}`, nota: id, em: agora(), titulo: prep.titulo, conteudo: prep.conteudo, resumo: prep.resumo };
    gravaJson(corrDir, obj.id, obj);
    return { feito: `correção proposta para ${id} (quarentena ${obj.id})`, proposta: obj.id, resumo: prep.resumo };
  }

  function listaCorrecoes() {
    const lista = [];
    for (const n of tenta(() => fs.readdirSync(corrDir), [])) {
      if (!/^c-[0-9a-f]{12}\.json$/.test(n)) continue;
      const o = tenta(() => JSON.parse(fs.readFileSync(path.join(corrDir, n), 'utf8')), null);
      if (o) lista.push(o);
    }
    return lista.sort((a, b) => b.em - a.em);
  }

  return {
    hub, dir, tombDir, corrDir,
    proveniencia, previaEsquecer, esquecer, restaurar, listaTombstones,
    proporCorrecao, listaCorrecoes,
  };
}

export const P = '/api/k/o3/memoria-proveniencia';
export function registrarMemoriaProveniencia(roteador, m) {
  roteador.leitura(`${P}/proveniencia`, (q) => m.proveniencia(q.get('id')));
  roteador.leitura(`${P}/esquecer-previa`, (q) => m.previaEsquecer(q.get('id')));
  roteador.escrita(`${P}/esquecer`, (c) => m.esquecer(c));
  roteador.escrita(`${P}/restaurar`, (c) => m.restaurar(c));
  roteador.leitura(`${P}/tombstones`, () => ({ tombstones: m.listaTombstones() }));
  roteador.escrita(`${P}/corrigir`, (c) => m.proporCorrecao(c));
  roteador.leitura(`${P}/correcoes`, () => ({ correcoes: m.listaCorrecoes() }));
  return m;
}