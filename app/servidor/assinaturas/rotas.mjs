// Assinaturas (D503) · rotas sobre o `criarRoteador` da D484 (onda2/comum.mjs): leitura = GET; escrita = POST com Host, Origin,
// token e fora do modo só leitura. A trava de confidencialidade mora em `conversar`, não aqui: vale para qualquer chamada.
import { recusa } from '../onda2/comum.mjs';

export const P = '/api/k/a';
export function registrar(roteador, assinaturas) {
  roteador.leitura(`${P}/catalogo`, (q) => assinaturas.catalogo({ conversa: q.get('conversa') || undefined }));
  if (assinaturas.escolha) roteador.leitura(`${P}/escolha`, q => assinaturas.escolha(q.get('conversa')));
  if (assinaturas.escolher) roteador.escrita(`${P}/escolher`, (c, x) => assinaturas.escolher(c, x));
  roteador.leitura(`${P}/saida`, (q) => assinaturas.saida(q.get('pedido') ?? recusa(400, 'falta o pedido'), q.get('desde') ?? 0));
  roteador.escrita(`${P}/conversar`, async (c, x) => { const { terminou: _fim, ...r } = await assinaturas.conversar(c, { origem: x?.origem }); return { ...r, ler: { rota: `${P}/saida`, pedido: r.pedido } }; });
  roteador.escrita(`${P}/cancelar`, (c) => assinaturas.cancelar(c));
  if (assinaturas.testar) roteador.escrita(`${P}/testar`, (c) => assinaturas.testar(c));
  if (assinaturas.filaContas) roteador.leitura(`${P}/pool`, () => assinaturas.filaContas()); // onda 18f (C7)
  return assinaturas;
}
