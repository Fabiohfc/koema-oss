// Onda 18f/18h (P1-1/P3) · qual pedido do servidor um diálogo de confirmação libera. Sem dependência (o teste node importa direto).
// Regra (onda 18h): um diálogo = um pedido, achado pelo ID que o fluxo passa ao diálogo (o `pedido` do 428), NUNCA pelo texto (a 6ª
// auditoria mostrou que achar o resumo dentro do texto deixa um diálogo que cita outro resumo liberar o pedido errado). Sem ID, vale só o pedido
// que chegou nos últimos 15 s, e então `peloId: false` obriga o diálogo a MOSTRAR o resumo desse pedido antes de o botão liberar.
// ID dado que não está pendente = nada (nunca cai para outro pedido). Nunca "todos os recentes".
export interface Pendente { pedido: string; em: number }
export const VIDA_PEDIDO = 120e3, JANELA_SEM_TEXTO = 15e3;
export function escolhePedido(pendentes: Iterable<[string, Pendente]>, pedido: string | null | undefined, agora: number): { resumo: string; pedido: string; peloId: boolean } | null {
    const vivos = [...pendentes].filter(([, p]) => agora - p.em <= VIDA_PEDIDO).sort((a, b) => b[1].em - a[1].em);
    const peloId = pedido ? vivos.find(([, p]) => p.pedido === pedido) : undefined;
    if (pedido && !peloId) return null;
    const escolhido = peloId ?? vivos.find(([, p]) => agora - p.em <= JANELA_SEM_TEXTO);
    return escolhido ? { resumo: escolhido[0], pedido: escolhido[1].pedido, peloId: Boolean(peloId) } : null;
}
