// Onda servidor (item F) · PROCEDÊNCIA de cada item de Personalizar (habilidade, conexão MCP…): de onde veio, que versão, quando entrou,
// quem pôs, o sha256 do conteúdo e o histórico de atualizações. Arquivo próprio do app (<dados>/procedencia.json), 0600, troca atômica.
// Para o que já existia na máquina antes deste registro, `derivar` lê o que dá para ler do disco SEM rede (data do arquivo, sha256, e o
// repositório git em volta: commit e endereço de origem, lidos dos arquivos de `.git`, sem rodar o git). O resto fica "origem não registrada".
import fs from 'node:fs';
import path from 'node:path';
import { limpa, sha, recusa, tenta } from '../onda2/comum.mjs';

export const SEM_ORIGEM = 'origem não registrada';
const TIPO = /^[a-z][a-z0-9_-]{0,23}$/, NOME = /^[A-Za-z0-9][\w.@:+-]{0,119}$/;

// Origem dita por quem cadastra → { tipo: 'endereco' | 'caminho' | 'colado', valor }. Endereço perde usuário e senha e passa pela redação
// de segredo; qualquer outra coisa é recusada (origem é dado, nunca comando).
export function normalizarOrigem(o) {
  if (o == null || o === '') return null;
  if (o === 'colado' || o?.tipo === 'colado') return { tipo: 'colado', valor: 'colado à mão' };
  const v = typeof o === 'string' ? o.trim() : typeof o?.valor === 'string' ? o.valor.trim() : '';
  if (!v || v.length > 500 || /[\u0000-\u001f\u007f]/.test(v)) recusa(400, 'origem: um endereço (https://…), um caminho absoluto ou "colado"');
  if (path.isAbsolute(v)) return { tipo: 'caminho', valor: path.normalize(v) };
  const u = tenta(() => new URL(v), null);
  if (!u || !['http:', 'https:', 'ssh:', 'git:'].includes(u.protocol)) recusa(400, 'origem: um endereço (https://…), um caminho absoluto ou "colado"');
  u.username = ''; u.password = '';
  return { tipo: 'endereco', valor: limpa(u.href) };
}

// O repositório git em volta de um caminho, lido dos arquivos (HEAD, refs, packed-refs, config). Nunca roda programa, nunca usa rede.
const repos = new Map();
export function gitDe(caminho, { agora = Date.now() } = {}) {
  let dir = tenta(() => (fs.statSync(caminho).isDirectory() ? caminho : path.dirname(caminho)), null);
  for (let n = 0; dir && n < 16; n++, dir = path.dirname(dir) === dir ? null : path.dirname(dir)) {
    const g = path.join(dir, '.git');
    if (!fs.existsSync(g)) continue;
    const c = repos.get(g);
    if (c && Math.abs(agora - c.em) < 60e3) return c.v;
    const ler = (p) => tenta(() => fs.readFileSync(path.join(g, p), 'utf8'), null), cabeca = (ler('HEAD') || '').trim(), ref = /^ref: (refs\/[\w./-]+)$/.exec(cabeca)?.[1];
    const commit = ref ? ((ler(ref) || '').trim() || (new RegExp(`^([0-9a-f]{40,64}) ${ref.replace(/[.]/g, '\\.')}$`, 'm').exec(ler('packed-refs') || '')?.[1] ?? null)) : (/^[0-9a-f]{40,64}$/.test(cabeca) ? cabeca : null);
    const url = /\[remote "origin"\][^[]*?\n\s*url\s*=\s*(\S+)/.exec(ler('config') || '')?.[1] ?? null;
    const v = { raiz: dir, commit: /^[0-9a-f]{40,64}$/.test(commit || '') ? commit : null, ramo: ref ? ref.replace(/^refs\/heads\//, '') : null, origem: url ? tenta(() => normalizarOrigem(url)?.valor, limpa(url.replace(/\/\/[^@/]*@/, '//'))) : null };
    repos.set(g, { em: agora, v });
    return v;
  }
  return null;
}

export function criarProcedencia({ arquivo, agora = Date.now, quem = 'dono (tela local)' } = {}) {
  if (!arquivo) throw new Error('criarProcedencia: informe o arquivo');
  let memo = null; // relê só quando o arquivo muda
  const ler = () => { const m = tenta(() => fs.statSync(arquivo).mtimeMs, 0); if (!memo || memo.m !== m) { const d = tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), null); memo = { m, d: d && typeof d.itens === 'object' && !Array.isArray(d.itens) ? d : { itens: {} } }; } return memo.d; };
  const grava = (d) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arquivo}.tmp`, `${JSON.stringify(d, null, 1)}\n`, { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo); memo = null; };
  const chave = (tipo, nome) => (typeof tipo === 'string' && TIPO.test(tipo) && typeof nome === 'string' && NOME.test(nome) ? `${tipo}:${nome}` : recusa(400, 'item inválido: informe tipo e nome'));
  const hoje = () => new Date(agora()).toISOString();

  return {
    arquivo,
    de: (tipo, nome) => ler().itens[chave(tipo, nome)] ?? null,
    todos: () => ler().itens,
    // Entrada ou atualização de um item. A primeira chamada cria o registro; as seguintes acrescentam ao histórico (nada é reescrito).
    registrar({ tipo, nome, origem = null, versao = null, commit = null, sha256 = null, acao = 'entrada', por = quem, extra }) {
      const d = ler(), k = chave(tipo, nome), o = normalizarOrigem(origem), em = hoje(), antes = d.itens[k];
      const passo = { em, acao, por, sha256, ...(antes && antes.sha256 !== sha256 ? { sha256_antes: antes.sha256 } : {}), ...(versao ? { versao } : {}), ...(commit ? { commit } : {}) };
      d.itens[k] = antes ? { ...antes, origem: o ?? antes.origem, versao: versao ?? antes.versao, commit: commit ?? antes.commit, sha256, presente: acao !== 'saida', atualizada: em, ...(extra ? { extra } : {}), historico: [...antes.historico, passo].slice(-200) }
        : { tipo, nome, origem: o, versao, commit, entrada: em, por, sha256, presente: acao !== 'saida', atualizada: em, ...(extra ? { extra } : {}), historico: [passo] };
      grava(d);
      return d.itens[k];
    },
    // A origem é editável: quem sabe de onde veio corrige. A troca fica no histórico (de → para).
    editarOrigem({ tipo, nome, origem, por = quem }) {
      const d = ler(), k = chave(tipo, nome), o = normalizarOrigem(origem), em = hoje(), antes = d.itens[k];
      const passo = { em, acao: 'origem editada', por, de: antes?.origem ?? null, para: o };
      d.itens[k] = antes ? { ...antes, origem: o, atualizada: em, historico: [...antes.historico, passo].slice(-200) }
        : { tipo, nome, origem: o, versao: null, commit: null, entrada: null, por: null, sha256: null, presente: true, atualizada: em, historico: [passo] };
      grava(d);
      return d.itens[k];
    },
    // O que dá para ler do disco, sem rede, para um item que já estava na máquina: data do arquivo, sha256 e o git em volta.
    derivar(caminho) {
      const st = tenta(() => fs.statSync(caminho), null);
      if (!st) return { derivada: true, caminho, existe: false, origem: null, origem_texto: SEM_ORIGEM, sha256: null, entrada: null, versao: null, commit: null };
      const g = gitDe(caminho, { agora: agora() }), conteudo = st.isFile() && st.size <= 4 << 20 ? tenta(() => fs.readFileSync(caminho), null) : null;
      return { derivada: true, caminho, existe: true, sha256: conteudo ? sha(conteudo) : null, entrada: new Date(st.mtimeMs).toISOString(), entrada_fonte: 'data de modificação do arquivo (a data de entrada não foi registrada)',
        versao: null, commit: g?.commit ?? null, ramo: g?.ramo ?? null, origem: g?.origem ? { tipo: 'endereco', valor: g.origem } : null,
        origem_texto: g?.origem ? `${g.origem} (lida do repositório em disco, não confirmada)` : SEM_ORIGEM, por: null, historico: [] };
    },
    // Resumo barato para listagem (sem ler conteúdo): só o que está registrado.
    resumo(tipo, nome) { const r = ler().itens[`${tipo}:${nome}`]; return r ? { registrada: Boolean(r.origem), origem: r.origem?.valor ?? SEM_ORIGEM, tipo_origem: r.origem?.tipo ?? null, entrada: r.entrada, sha256: r.sha256 } : { registrada: false, origem: SEM_ORIGEM, tipo_origem: null, entrada: null, sha256: null }; },
  };
}
