// Automações F1 (D493) · o passo "pedir à Koema" é UM turno do harness (D488) em SÓ LEITURA. O harness chega por parâmetro:
// este arquivo não importa nada da pasta do harness, e o teste dos fluxos roda com um harness de mentira.
// Usa só o que o harness já expõe: estado().ocupado, novaSessao() (nasce em 'leitura'), enviar, espera, desde, parar.
// Nunca chama definirModo: a sessão do fluxo não tem como virar escrita. Os tetos do turno (passos, tempo) são os do harness.
const tenta = (fn) => { try { return fn(); } catch { return undefined; } };

export function pedirPeloHarness(harness) {
  return async ({ pedido, sinal }) => {
    if (harness.estado().ocupado) return { adiar: 'o motor local está ocupado com um turno da Conversa' }; // a Conversa passa na frente
    const { sessao, modo } = harness.novaSessao();
    if (modo !== 'leitura') return { ok: false, erro: 'a sessão do harness não nasceu em só leitura', sessao };
    try { harness.enviar(sessao, pedido); } catch (e) { return e?.status === 409 ? { adiar: String(e.message) } : { ok: false, erro: String(e?.message || 'o harness recusou o pedido'), sessao }; }
    const para = () => tenta(() => harness.parar(sessao));
    sinal?.addEventListener('abort', para, { once: true }); // tempo limite do passo: o turno é parado, não fica rodando solto
    try { await harness.espera(sessao); } finally { sinal?.removeEventListener('abort', para); }
    const p = harness.desde(sessao).projecoes, turno = p.turnos.at(-1);
    if (p.status !== 'idle') { para(); return { ok: false, erro: 'o turno não terminou', sessao }; }
    if (turno?.estado === 'error' && /nenhum modelo carregado/.test(turno.erro || '')) return { adiar: 'nenhum modelo pronto no motor local' };
    // ok vem do estado do turno no log do harness, não do que o modelo escreveu
    return { ok: turno?.estado === 'completed', texto: p.mensagens.filter((m) => m.papel === 'assistant').at(-1)?.texto ?? '', tokens: p.tokens, sessao, contaminada: p.contaminada === true,
      erro: turno?.estado === 'completed' ? null : turno?.erro || `turno ${turno?.estado ?? 'sem registro'}` };
  };
}

// Há modelo PRONTO no motor local? Só GET em /running; quem carrega modelo é a tela, por outra rota, nunca um fluxo.
export const prontoPeloLlama = (url, buscar = fetch) => async () => {
  const r = await buscar(`${url}/running`, { signal: AbortSignal.timeout(2500) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  return Boolean(r?.running?.some((m) => m.state === 'ready'));
};
