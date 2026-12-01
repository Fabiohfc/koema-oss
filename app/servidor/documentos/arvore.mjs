// N5 · leitura em dois níveis, no molde do contrato Notion: a página por ID só com metadados, e os filhos de uma página ou de um bloco
// em lista paginada com `tem_filhos`. O cursor é opaco e preso à revisão lida (mudou a revisão no meio = 409, sem misturar).
const falha = (status, codigo) => Object.assign(new Error(codigo), { status, codigo });
const temFilhos = (b) => (b.tipo === 'dobra' && b.corpo.split('\n').some((l) => l.trim())) || (b.tipo === 'tabela' && b.tabela.linhas.length > 0);

export function paginaMeta(doc) {
  return { objeto: 'pagina', docId: doc.docId, titulo: doc.titulo, rev: doc.rev, atualizadoEm: doc.atualizadoEm ?? null, blocos: doc.blocos.length, tem_filhos: doc.blocos.length > 0 };
}

const nivelPagina = (b) => {
  const { corpo: _c, tabela, ...resto } = b;
  return { ...resto, ...(tabela ? { tabela: { versao: tabela.versao, data: tabela.data, ...(tabela.quadro ? { quadro: tabela.quadro } : {}) } } : {}), tem_filhos: temFilhos(b) };
};
function filhosDoBloco(b) {
  if (b.tipo === 'dobra') return b.corpo.split('\n').filter((l) => l.trim()).map((texto, n) => ({ blockId: `${b.blockId}:${n}`, tipo: 'paragrafo', texto, tem_filhos: false }));
  if (b.tipo === 'tabela') return b.tabela.linhas.map((l) => ({ blockId: `${b.blockId}:${l.linhaId}`, tipo: 'linha', titulo: l.titulo, data: l.data, ...(l.estado ? { estado: l.estado } : {}), tem_filhos: false }));
  return [];
}

export const cursorDe = (rev, bloco, i, docId = '') => Buffer.from(JSON.stringify({ r: rev, b: bloco || '', i, d: String(docId) })).toString('base64url'); // `d`: o cursor é preso ao documento
export function lerCursor(c) {
  let d;
  if (!/^[A-Za-z0-9_-]+$/.test(String(c))) throw falha(400, 'entrada_invalida'); // o decoder do Node ignora caracteres fora do alfabeto: exige o alfabeto base64url puro
  try { d = JSON.parse(Buffer.from(String(c), 'base64url').toString('utf8')); } catch { throw falha(400, 'entrada_invalida'); }
  if (!d || !Number.isSafeInteger(d.r) || !Number.isSafeInteger(d.i) || d.i < 0 || typeof d.b !== 'string' || typeof d.d !== 'string') throw falha(400, 'entrada_invalida');
  return d;
}

/** Filhos diretos da página (bloco vazio) ou de um bloco, a partir do cursor. `doc` é a revisão já lida pela rota. */
export function filhos(doc, { bloco = '', cursor = null, limite = 50 } = {}) {
  if (!Number.isSafeInteger(limite) || limite < 1 || limite > 100) throw falha(400, 'entrada_invalida');
  let inicio = 0;
  if (cursor !== null && cursor !== undefined) { // string vazia também é cursor (inválido), não "sem cursor"
    const c = lerCursor(cursor);
    if (c.b !== (bloco || '') || c.d !== String(doc.docId)) throw falha(400, 'entrada_invalida');
    if (c.r !== doc.rev) throw falha(409, 'revisao_divergente');
    inicio = c.i;
  }
  let todos;
  if (!bloco) todos = doc.blocos.map(nivelPagina);
  else {
    const b = doc.blocos.find((x) => x.blockId === bloco);
    if (!b) throw falha(404, 'nao_encontrado');
    todos = filhosDoBloco(b);
  }
  const resultados = todos.slice(inicio, inicio + limite), fim = inicio + resultados.length, temMais = fim < todos.length;
  return { objeto: 'lista', rev: doc.rev, resultados, temMais, proximoCursor: temMais ? cursorDe(doc.rev, bloco, fim, doc.docId) : null };
}
