// Fontes de modelo · rotas sobre o `criarRoteador` (onda2/comum.mjs): leitura = GET; escrita = POST com Host, Origin, token e fora do
// só leitura. Nenhuma rota devolve a chave, e o registro de escritas só recebe o campo `feito` (que nunca a contém).
export const P = '/api/k/fontes';
export function registrar(roteador, fontes, locais = null) {
  roteador.leitura(`${P}/lista`, () => fontes.listar());
  roteador.leitura(`${P}/catalogo`, (q) => fontes.catalogo({ conversa: q.get('conversa') || undefined }));
  roteador.escrita(`${P}/adicionar`, (c) => fontes.adicionar(c));
  roteador.escrita(`${P}/testar`, (c) => fontes.testar(c));
  roteador.escrita(`${P}/modelos`, (c) => fontes.buscarModelos(c)); // "buscar modelos": consulta o endereço e guarda a lista
  roteador.escrita(`${P}/ligar`, (c) => fontes.ligar(c));
  roteador.escrita(`${P}/remover`, (c) => fontes.remover(c));
  roteador.escrita(`${P}/favorito`, (c) => fontes.favorito(c));
  if (locais) { // r24 · Adicionar modelo: detecção (só loopback) e teste de uma resposta curta
    roteador.leitura(`${P}/local/detectar`, () => locais.detectar());
    roteador.escrita(`${P}/local/testar`, (c) => locais.testar(c));
    roteador.escrita(`${P}/api/testar`, (c) => locais.testarApi(c));
  }
  return fontes;
}
