// Onda 1 · repositórios (F20: últimos commits e alerta de autor terceiro) e proveniência (F21).
// Só leitura do git local. O app antigo fazia `git fetch` antes; aqui NÃO (fetch fala com a rede e grava em .git):
// "à frente/atrás" valem para o último fetch feito por fora.
import fs from 'node:fs';
import path from 'node:path';
import { git as gitTravado } from '../git/git.mjs';
import { limpa as limpaPadrao, inteiro, tenta } from './comum.mjs';

export async function repositorios(repos, { exec, proprio = /fabio|koema/i, commits, limpa = limpaPadrao } = {}) {
  const n = inteiro(commits, 6, 1, 30), saida = [];
  for (const { nome, caminho } of repos) {
    if (!tenta(() => fs.existsSync(path.join(caminho, '.git')), false)) { saida.push({ nome, existe: false, caminho }); continue; }
    // Onda 18d (P1-5): git que falha ou estoura o tempo devolve o MOTIVO; o repositório fica âmbar com ele, nunca conta como lido.
    const motivos = [];
    // Onda 18i (P1-1a): todo git pela porta única (ambiente travado: fsmonitor, filtros, paginador e afins do repositório não rodam).
    const git = (...a) => gitTravado(caminho, a, { timeout: 6000, exec }).then((r) => {
      if (r.code === 0) return r.out;
      motivos.push(`o git falhou em "${a[0]}"${r.err ? `: ${limpa(String(r.err).trim().split('\n')[0].slice(0, 160))}` : ''}`);
      return null;
    }, (e) => { motivos.push(e?.tempo ? `o git passou de 6 s em "${a[0]}"` : `o git falhou em "${a[0]}"`); return null; });
    const [ramo, sujo, dif, log] = await Promise.all([git('rev-parse', '--abbrev-ref', 'HEAD'), git('status', '--porcelain'),
      // sem ramo remoto (@{u}) o rev-list falha por natureza: isso não é leitura falha, só "sem à frente/atrás"
      gitTravado(caminho, ['rev-list', '--left-right', '--count', '@{u}...HEAD'], { timeout: 6000, exec }).then((r) => (r.code === 0 ? r.out : null), () => null),
      git('log', `-n${n}`, '--pretty=%h%x1f%an%x1f%cI%x1f%s')]);
    const lista = (log || '').split('\n').filter(Boolean).map((l) => l.split('\x1f')).filter((p) => p.length === 4)
      .map(([hash, autor, quando, assunto]) => ({ hash, autor: autor.slice(0, 80), em: Date.parse(quando) || null, assunto: limpa(assunto.slice(0, 200)), terceiro: !proprio.test(autor) }));
    const [atras, frente] = (dif || '').trim().split(/\s+/).map(Number);
    saida.push({ nome, existe: true, caminho, ramo: ramo?.trim() || null, sem_commit: sujo === null ? null : sujo.split('\n').filter(Boolean).length,
      atras: Number.isFinite(atras) ? atras : null, a_frente: Number.isFinite(frente) ? frente : null, commits: lista, de_terceiros: lista.filter((c) => c.terceiro).length,
      ...(motivos.length ? { erro: motivos.join('; ') } : {}) });
  }
  const alerta = saida.reduce((t, r) => t + (r.de_terceiros || 0), 0);
  return { repos: saida, alerta, ...resumoRepos(saida, alerta), fonte: 'git local, sem fetch' };
}

// Onda 18c (P1-5): o estado geral nunca é verde com dado falso. Pasta não encontrada = amarelo, com a contagem; sem repositório = neutro.
export function resumoRepos(repos, alerta = 0) {
  const faltando = repos.filter((r) => !r.existe).length, comErro = repos.filter((r) => r.existe && r.erro).length, lidos = repos.length - faltando - comErro, partes = [];
  if (faltando) partes.push(`${faltando} ${faltando === 1 ? 'pasta não encontrada' : 'pastas não encontradas'}`);
  if (comErro) partes.push(`${comErro} ${comErro === 1 ? 'repositório não pôde ser lido' : 'repositórios não puderam ser lidos'}`);
  if (alerta) partes.push(`${alerta} ${alerta === 1 ? 'mudança recente veio' : 'mudanças recentes vieram'} de outra pessoa: confira antes de usar`);
  const tom = faltando || comErro || alerta ? 'ambar' : lidos ? 'verde' : 'neutro';
  const frase = partes.length ? partes.join(' · ') : lidos ? `${lidos} ${lidos === 1 ? 'repositório lido' : 'repositórios lidos'}, nenhuma mudança recente de fora` : 'Nenhum repositório na lista';
  return { faltando, ...(comErro ? { com_erro: comErro } : {}), tom, frase };
}

// F21 · arquivo de proveniência (UPSTREAM.md): texto como está, com teto e redação.
export function proveniencia(arquivo, { limpa = limpaPadrao } = {}) {
  const st = tenta(() => fs.statSync(arquivo), null);
  if (!st?.isFile()) return { texto: null, fonte: null };
  return { texto: limpa(fs.readFileSync(arquivo, 'utf8').slice(0, 64 * 1024)), modificado: st.mtimeMs, cortado: st.size > 64 * 1024, fonte: arquivo };
}
