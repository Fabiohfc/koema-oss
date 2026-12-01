// Onda 19e · memória de quem começa: notas em Markdown numa pasta dos dados do app, com busca BM25 feita aqui mesmo. Vale só no modo
// portátil (computador sem o kernel da Koema); com kernel, a memória continua sendo a dele. Começa vazia e não sai deste computador.
// O formato das notas é o mesmo que a ponte já lê (cabeçalho `date`, `tags`, `description`): a tela Memória e a busca da ponte funcionam.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { intervaloDeData } from '../harness/contexto/contexto.mjs';

const tenta = (fn, alt = null) => { try { return fn(); } catch { return alt; } };
const PARADAS = new Set('a o e de da do das dos em no na nos nas um uma para por com que se ao aos os as the of and to in'.split(' '));
export const termosDe = (t) => (String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9_]{2,}/g) || []).filter((x) => !PARADAS.has(x));

// Onda 32m (item 2) · trecho do CORPO da nota: o começo (contexto) + o trecho que casa com algum termo da pergunta (se achar).
// Devolve texto cru (sem teto agressivo): quem corta no tamanho certo é o mesmo pipeline que já particiona e ranqueia trechos
// (servidor/harness/contexto/contexto.mjs: `trechos`/`buscar`/`escolher`) — aqui só garante que o CORPO chega, não só o título.
export function extrairTrecho(corpo, termos = [], { comeco = 280, janela = 700 } = {}) {
  const texto = String(corpo ?? '').replace(/\s+/g, ' ').trim();
  const ini = texto.slice(0, comeco).trim();
  const baixo = texto.toLowerCase();
  let pos = -1;
  for (const t of termos) { const i = baixo.indexOf(String(t).toLowerCase()); if (i >= 0 && (pos < 0 || i < pos)) pos = i; }
  if (pos < 0 || pos < comeco) return ini; // sem termo achado, ou já coberto pelo começo
  const de = Math.max(comeco, pos - 80);
  const casa = texto.slice(de, de + janela).trim();
  return `${ini} […] ${casa}`;
}

/** BM25 clássico (k1 = 1,5; b = 0,75). `docs` = [{ id, texto }] → [{ id, pontos }] do mais para o menos relevante, só quem pontua. */
// `radical` (TIME-PORTATIL 1.1.4, bancada v4): palavras longas casam pelas 6 primeiras letras ("arredondamento" ~ "arredondar"); só a memória local
// do portátil liga; o recall do dono segue exato.
const raiz6 = (t) => (t.length > 6 ? t.slice(0, 6) : t);
export function bm25(docs, consulta, { k1 = 1.5, b = 0.75, limite = 12, radical = false } = {}) {
  const termosR = (x) => (radical ? termosDe(x).map(raiz6) : termosDe(x));
  const q = [...new Set(termosR(consulta))];
  if (!q.length || !docs.length) return [];
  const tf = docs.map((d) => { const m = new Map(); for (const t of termosR(d.texto)) m.set(t, (m.get(t) || 0) + 1); return m; });
  const tam = tf.map((m) => [...m.values()].reduce((s, n) => s + n, 0)), media = tam.reduce((s, n) => s + n, 0) / docs.length || 1;
  const idf = new Map(q.map((t) => { const n = tf.filter((m) => m.has(t)).length; return [t, Math.log(1 + (docs.length - n + 0.5) / (n + 0.5))]; }));
  return docs.map((d, i) => ({ id: d.id, pontos: q.reduce((s, t) => { const f = tf[i].get(t) || 0; return s + (f ? idf.get(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * tam[i] / media)) : 0); }, 0) }))
    .filter((r) => r.pontos > 0).sort((x, y) => y.pontos - x.pontos || x.id.localeCompare(y.id)).slice(0, limite);
}

const nomeDeArquivo = (titulo, agora) => `${new Date(agora).toISOString().slice(0, 10)}_${String(titulo).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'nota'}`;

export function criarMemoriaLocal({ dir, agora = Date.now } = {}) {
  const arqQuadro = path.join(dir, '_estado', 'quadro.json');
  const listar = () => tenta(() => fs.readdirSync(dir), []).filter((f) => f.endsWith('.md')).map((f) => ({ id: f.slice(0, -3), texto: tenta(() => fs.readFileSync(path.join(dir, f), 'utf8'), '') }));
  const lerQuadro = () => { const q = tenta(() => JSON.parse(fs.readFileSync(arqQuadro, 'utf8'))); return q && typeof q === 'object' && !Array.isArray(q) ? { pendencias: [], frentes: [], ...q } : { pendencias: [], frentes: [] }; };
  const gravaAtomico = (arq, texto) => { fs.mkdirSync(path.dirname(arq), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arq}.tmp`, texto, { mode: 0o600 }); fs.renameSync(`${arq}.tmp`, arq); };
  /** Guarda uma nota. Título repetido no mesmo dia ganha sufixo: nota nunca é sobrescrita. → { id } */
  function guardar({ titulo, conteudo, tipo = 'nota' }) {
    if (typeof titulo !== 'string' || !titulo.trim() || typeof conteudo !== 'string' || !conteudo.trim()) throw new Error('nota: título e conteúdo em texto');
    const t = agora(), base = nomeDeArquivo(titulo, t); let id = base;
    for (let i = 2; fs.existsSync(path.join(dir, `${id}.md`)); i++) id = `${base}-${i}`;
    const umaLinha = titulo.trim().replace(/\s+/g, ' ').replace(/"/g, "'").slice(0, 200);
    gravaAtomico(path.join(dir, `${id}.md`), `---\ndate: ${new Date(t).toISOString().slice(0, 10)}\ntags: [${String(tipo).replace(/[^\w-]/g, '') || 'nota'}]\ndescription: "${umaLinha}"\n---\n\n# ${umaLinha}\n\n${conteudo.trim()}\n`);
    return { id };
  }
  // P0d: reserva idempotente no quadro existente. Não apaga nem desfaz dados alheios.
  // A sessão é completada pelo harness; uma falha entre as duas escritas retém a reserva.
  const quadroFrentes = () => {
    if (!fs.existsSync(arqQuadro)) return { frentes: [], pendencias: [] };
    const q = JSON.parse(fs.readFileSync(arqQuadro, 'utf8'));
    if (!q || !Array.isArray(q.frentes) || !Array.isArray(q.pendencias)) throw new Error('quadro local inválido; nada foi alterado');
    return q;
  };
  function prepararFrente(args, rota) {
    if (!args || Object.keys(args).some(k => !['titulo', 'proximo'].includes(k))) throw new Error('frente: argumentos inválidos');
    const linha = v => {
      if (typeof v !== 'string' || !v.trim() || v.length > 240 || /[\x00-\x1f\x7f]/.test(v)) throw new Error('frente: título e próximo passo devem ser linhas de até 240 caracteres');
      return v.normalize('NFC').trim().replace(/\s+/g, ' ');
    };
    const titulo = linha(args.titulo), proximo = linha(args.proximo);
    // A identidade da operação é do perfil, não do processo de inferência.
    // A rota original continua no registro, sem migrar o histórico da tarefa.
    const operacao = crypto.createHash('sha256').update(JSON.stringify([path.resolve(dir), titulo.toLocaleLowerCase('pt-BR'), proximo.toLocaleLowerCase('pt-BR')])).digest('hex');
    const existente = quadroFrentes().frentes.find(f => f.operacao === operacao);
    return existente || { id: 'f_' + operacao.slice(0, 24), operacao, titulo, assunto: titulo, status: 'Próxima tarefa aprovada', proximo, sessao: 's_' + operacao.slice(0, 16), rota, origem: 'conversa-portatil' };
  }
  function reservarFrente(par, origem) {
    const q = quadroFrentes(), anterior = q.frentes.find(f => f.operacao === par.operacao);
    if (anterior) return anterior;
    const f = { ...par, origem_sessao: origem.sessao, aprovacao: origem.aprovacao, em: agora(), atualizado: agora() };
    q.frentes.push(f); gravaAtomico(arqQuadro, JSON.stringify(q, null, 1)); return f;
  }
  return {
    dir, listar, guardar, lerQuadro,
    buscar: (consulta, limite = 12) => { const docs = listar(), porId = new Map(docs.map((d) => [d.id, d])); return bm25(docs.map((d) => ({ id: d.id, texto: `${d.id} ${d.texto}` })), consulta, { limite, radical: true }).map((r) => ({ ...r, texto: porId.get(r.id).texto })); },
    /** Os efeitos que o harness chamaria no kernel (`koema_quadro`, `koema_propose`), atendidos aqui. A pessoa já aprovou o cartão na tela. */
    efeitos: {
      memoriaLocal: true,
      frenteLocal: { preparar: prepararFrente, reservar: reservarFrente },
      lerQuadro,
      kernel: async (nome, a = {}) => {
        try {
          if (nome === 'koema_quadro' && a.acao === 'pendencia') { const q = lerQuadro(); q.pendencias.push({ texto: String(a.texto ?? ''), em: agora() }); gravaAtomico(arqQuadro, JSON.stringify(q, null, 1)); return { ok: true, dado: {} }; }
          if (nome === 'koema_propose') return { ok: true, dado: guardar({ titulo: a.title, conteudo: a.content }) };
          return { ok: false, erro: 'esta ação não existe na memória local deste computador' };
        } catch (e) { return { ok: false, erro: String(e?.message || e).slice(0, 200) }; }
      },
    },
  };
}

const dataDaNota = (texto) => /^date:\s*(\d{4}-\d{2}-\d{2})/m.exec(/^---\n([\s\S]*?)\n---/.exec(texto)?.[1] || '')?.[1] || null;
const naFaixa = (data, intervalo) => { if (!data || !intervalo) return false; const ts = Date.parse(`${data}T12:00:00`); return Number.isFinite(ts) && ts >= intervalo.de && ts < intervalo.ate; };
/** Mesmo contrato da busca da ponte; leitura sem cache para uma nota recém-aprovada já poder ser lembrada. */
export function buscarNotasLocais(dir, consulta, limite = 12) {
  const termos = termosDe(consulta), mem = criarMemoriaLocal({ dir }), porPalavra = mem.buscar(consulta, limite);
  // onda 32m (item 3): "hoje"/"ontem"/... sozinho não casa palavra nenhuma do corpo — sem isto, a busca por data achava
  // zero notas mesmo quando havia nota datada no intervalo (defeito medido no diagnóstico, RELATORIO.md item 1 e 3).
  const intervalo = intervaloDeData(consulta);
  const vistos = new Set(porPalavra.map((d) => d.id));
  const porData = intervalo ? mem.listar().filter((d) => !vistos.has(d.id) && naFaixa(dataDaNota(d.texto), intervalo)) : [];
  return [...porData, ...porPalavra].slice(0, limite).map(({ id, texto }) => {
    const fm = /^---\n([\s\S]*?)\n---/.exec(texto)?.[1] || '';
    const corpo = texto.replace(/^---\n[\s\S]*?\n---\n*/, '');
    return { id, tag: /^tags:\s*\[?\s*([\w-]+)/m.exec(fm)?.[1] || 'nota',
      data: /^date:\s*(\d{4}-\d{2}-\d{2})/m.exec(fm)?.[1] || null,
      desc: (/^description:\s*"?(.*?)"?\s*$/m.exec(fm)?.[1] || '').slice(0, 300),
      // onda 32m (item 2): começo + trecho que casa com a pergunta, não só o início cego do corpo
      trecho: extrairTrecho(corpo, termos) };
  });
}
