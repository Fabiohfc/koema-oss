// r23 · controle da consulta periódica do primeiro uso (pura, sem React): a consulta de fundo não empilha, um clique invalida a que estava no ar,
// e uma consulta que nunca volta deixa de bloquear sozinha depois de `validadeMs` (achado ALTO da rodada 2 do Codex: o clique deixava o polling preso).
export function criarConsulta(agora: () => number = Date.now, validadeMs = 15_000) {
    let seq = 0, desde: number | null = null;
    return {
        /** número da consulta, ou null se uma de fundo ainda está no ar (só a consulta periódica; `forcar` sempre roda). */
        inicia(forcar = false): number | null { if (!forcar && desde !== null && agora() - desde < validadeMs) return null; desde = agora(); return ++seq; },
        /** a resposta desta consulta ainda vale? (nenhuma mais nova começou, nenhum clique a invalidou) */
        vale: (meu: number) => meu === seq,
        termina(meu: number) { if (meu === seq) desde = null; },
        /** um clique: o que estava no ar perde o valor E a próxima consulta periódica pode rodar. */
        invalida() { seq++; desde = null; },
    };
}
