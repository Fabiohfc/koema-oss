// Rotas de Artefatos sobre o roteador ONDA2 (`criarRoteador`, onda2/comum.mjs).
// Prefixo: /api/k/d/artefatos/* — leitura só com Host; escrita com Origin, token e fora do só leitura.
// Preview é servido por rota raw dedicada (/api/k/d/artefatos/preview/<id>/<v>?k=<hmac>), NÃO por srcdoc.
// A URL de preview é devolvida nos endpoints autenticados (ler, criar, revisar, salvar) como `preview_url`.
// NENHUM código gerado é executado no servidor.
import { CSP_PREVIEW, derivarChave, montarPreviewUrl } from './previa.mjs';

export const P = '/api/k/d/artefatos';

/** Adiciona preview_url ao resultado se id e versão estiverem presentes. */
function comPreview(r, tokenSessao) {
  if (!r || !tokenSessao || !r.id || !Number.isInteger(r.versao)) return r;
  const chave = derivarChave(tokenSessao, r.id, r.versao);
  const url = montarPreviewUrl(r.id, r.versao, chave);
  return url ? { ...r, preview_url: url } : r;
}

export function registrar(roteador, artefatos, opcoes = {}) {
  const q = (s, k) => s.get(k) ?? undefined;
  const tokenDaSessao = () => (typeof opcoes.tokenSessao === 'function' ? opcoes.tokenSessao() : opcoes.tokenSessao) || null;

  // Leitura
  roteador.leitura(`${P}/sobre`, () => artefatos.sobre());
  roteador.leitura(`${P}/listar`, () => ({ itens: artefatos.listar() }));
  roteador.leitura(`${P}/ler`, (s) => comPreview(artefatos.ler(q(s, 'id'), q(s, 'versao')), tokenDaSessao()));
  roteador.leitura(`${P}/versoes`, (s) => ({ versoes: artefatos.versoes(q(s, 'id')) }));

  // Escrita
  roteador.escrita(`${P}/gerar`, async (c) => {
    const r = await artefatos.criar({ prompt: c.prompt, nome: c.nome, destino: c.destino });
    return { ok: true, ...comPreview(r, tokenDaSessao()) };
  });

  roteador.escrita(`${P}/pedir`, async (c) => {
    // "pedir" = revisar por prompt mantendo modelo; alias semântico para o frontend
    const r = await artefatos.revisar({ id: c.id, prompt: c.prompt, base: c.base, destino: c.destino });
    return { ok: true, ...comPreview(r, tokenDaSessao()) };
  });

  roteador.escrita(`${P}/salvar`, (c) => {
    const r = artefatos.salvar({ id: c.id, html: c.html, base: c.base });
    return { ok: true, ...comPreview(r, tokenDaSessao()) };
  }, { limiteCorpo: 6 * 1024 * 1024 + 8192 });

  // C1 · publicar da conversa (URL estável), fixar e apagar com confirmação.
  // C3 · banco por artefato e comentários (leitura exige o token da sessão; escrita exige token + Origin, como as demais).
  roteador.leitura(`${P}/db/colecoes`, (s) => ({ colecoes: artefatos.dbColecoes(q(s, 'id')) }));
  roteador.leitura(`${P}/db/listar`, (s) => ({ registros: artefatos.dbListar(q(s, 'id'), q(s, 'colecao')) }));
  roteador.leitura(`${P}/db/ler`, (s) => artefatos.dbLer(q(s, 'id'), q(s, 'colecao'), q(s, 'doc')));
  roteador.escrita(`${P}/db`, (c) => artefatos.dbEscrever(c.id, { acao: c.acao, colecao: c.colecao, doc: c.doc, dados: c.dados, rev: c.rev }));
  // C4 · capacidades: o cartão (decidir) e o uso passam por rota autenticada; a página nunca chama estas rotas (só o visualizador, pela ponte).
  roteador.leitura(`${P}/capacidades`, (s) => artefatos.capacidadesEstado(q(s, 'id')));
  roteador.escrita(`${P}/capacidade`, (c) => artefatos.capacidadeDecidir(c.id, { capacidade: c.capacidade, decisao: c.decisao, spec: c.spec }));
  roteador.escrita(`${P}/usar`, (c) => artefatos.usar(c.id, c.capacidade, c.metodo, c.args), { limiteCorpo: 3 * 1024 * 1024 + 8192 });
  roteador.leitura(`${P}/comentarios`, (s) => ({ comentarios: artefatos.comentarios(q(s, 'id')) }));
  roteador.escrita(`${P}/comentar`, (c) => artefatos.comentar(c.id, { texto: c.texto, versao: c.versao }));
  roteador.escrita(`${P}/comentario`, (c) => artefatos.comentarioAcao(c.id, { comentario: c.comentario, acao: c.acao }));
  roteador.leitura(`${P}/tipos`, () => ({ tipos: artefatos.tipos() }));
  roteador.escrita(`${P}/publicar`, (c) => ({ ok: true, ...artefatos.publicar({ id: c.id, nome: c.nome, html: c.html, base: c.base, tipo: c.tipo, conteudo: c.conteudo, capacidades: c.capacidades }) }), { limiteCorpo: 6 * 1024 * 1024 + 8192 });
  roteador.escrita(`${P}/fixar`, (c) => artefatos.fixar({ id: c.id, fixado: c.fixado }));
  roteador.escrita(`${P}/apagar`, (c) => artefatos.apagar({ id: c.id, confirmar: c.confirmar }));

  roteador.escrita(`${P}/exportar`, (c) => {
    const formato = c.formato || 'html';
    if (formato !== 'html' && formato !== 'zip') {
      const Err = artefatos._interno?.RecusaArtefato || class extends Error { constructor(s, m) { super(m); this.status = s; } };
      throw new Err(400, `formato de exportação desconhecido: ${formato}`);
    }
    if (formato === 'zip') {
      const r = artefatos.exportarZip(c.id, c.versao);
      return { ok: true, id: r.id, versao: r.versao, nome: r.nome, mime: r.mime, zip_base64: r.zip.toString('base64') };
    }
    const r = artefatos.exportarHtml(c.id, c.versao);
    return { ok: true, id: r.id, versao: r.versao, html: r.html, nome: r.nome, mime: r.mime };
  });
}
