// Onda 18e (P2-7) · o "clique" do diálogo nos testes. O servidor não aceita mais o eco do resumo: o 428 traz `pedido`, a tela abre o
// diálogo (`confirmar/abrir`) e o botão libera um token de uso único (`confirmar/liberar`). Aqui as MESMAS funções que as rotas chamam.
import { abrirConfirmacao, liberarConfirmacao } from '../servidor/onda2/comum.mjs';

/** Recebe o `extra` da Recusa 428/409 (ou o corpo JSON da resposta, ou o retorno com `precisaConfirmar`) e devolve o token do clique. */
export function clica(extra) {
  if (!extra?.pedido) throw new Error('o servidor não devolveu `pedido` para confirmar na tela');
  abrirConfirmacao(extra.pedido);
  return liberarConfirmacao(extra.pedido).token;
}
/** Chama `fn(corpo)`; se vier 428 com pedido, "clica" e chama de novo com o token. Devolve o resultado da segunda chamada. */
export async function confirmaPelaTela(fn, corpo) {
  try { return await fn(corpo); } catch (e) { if (e?.status !== 428 || !e.extra?.pedido) throw e; return fn({ ...corpo, confirmacao: clica(e.extra) }); }
}
/** Pela rota HTTP de verdade: `posta(caminho, corpo)` → { status, dado }. Abre e libera pelas rotas /api/k/o2/confirmar/*. */
export async function clicaHttp(posta, dado, prefixo = '/api/k/o2/confirmar') {
  if (!dado?.pedido) throw new Error('o servidor não devolveu `pedido` para confirmar na tela');
  const a = await posta(`${prefixo}/abrir`, { pedido: dado.pedido }); if (a.status !== 200) throw new Error(`abrir: ${a.status}`);
  const l = await posta(`${prefixo}/liberar`, { pedido: dado.pedido }); if (l.status !== 200) throw new Error(`liberar: ${l.status}`);
  return l.dado.token;
}
