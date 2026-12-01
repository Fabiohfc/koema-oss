// Onda 33r (item 2) · detector automático: dois sinais independentes de "tem uma chamada agora" (microfone em uso
// por OUTRO programa; janela/app de chamada conhecido) — nesta rodada SEM agenda (item 2c: "não construa conector
// novo"). Puro: quem chama decide os sinais (`sinalMic`, `sinalApp`), o relógio (`agora`), o modo
// (`modo()` → 'desligado'|'perguntar'|'sempre') e o que fazer ao começar/parar (`aoComecar`/`aoParar`). Sem
// `setInterval` aqui dentro: quem chama escolhe de quanto em quanto tempo chama `tique()` — isso é o que o teste de
// unidade e o de tela controlam, sem depender de relógio de verdade.
export function criarDetector({ sinalMic, sinalApp = () => false, proibidoAgora = () => false, agora = Date.now,
  aoComecar, aoParar, confirmaS = 8, semMicS = 60, modo = () => 'desligado' } = {}) {
  let estado = 'ocioso', desdeSinal = null, livreDesde = null, naoGravarEsta = false, alvo = null, modoVisto = null;

  async function parar() {
    const a = alvo; estado = 'ocioso'; desdeSinal = null; livreDesde = null; naoGravarEsta = false; alvo = null;
    await Promise.resolve(aoParar?.(a));
  }
  async function iniciar() {
    estado = 'gravando'; livreDesde = null;
    alvo = await Promise.resolve(aoComecar?.());
  }
  /** Chamar a cada N segundos (quem chama decide N). Devolve o estado depois do tique. */
  async function tique() {
    const m = modo();
    // retomada 18/11: trocar de modo é escolha nova da pessoa — a recusa ("não gravar esta") da chamada anterior não vale mais
    if (modoVisto !== null && m !== modoVisto) naoGravarEsta = false;
    modoVisto = m;
    if (m === 'desligado') { if (estado !== 'ocioso' && estado !== 'gravando') { estado = 'ocioso'; desdeSinal = null; } return estado; }
    if (estado === 'gravando') {
      const mic = Boolean(await Promise.resolve(sinalMic()));
      if (mic) livreDesde = null;
      else { livreDesde ??= agora(); if (agora() - livreDesde >= semMicS * 1000) await parar(); }
      return estado;
    }
    const sinal = (Boolean(await Promise.resolve(sinalMic())) || Boolean(await Promise.resolve(sinalApp()))) && !proibidoAgora();
    if (!sinal) { desdeSinal = null; naoGravarEsta = false; estado = 'ocioso'; return estado; }
    if (estado === 'perguntando') return estado; // a tela ainda não respondeu; não reavalia sozinho
    // "Não gravar esta" vale enquanto o sinal desta chamada continuar ligado — fica ocioso sem reabrir a contagem.
    if (naoGravarEsta) { estado = 'ocioso'; return estado; }
    desdeSinal ??= agora();
    estado = 'confirmando';
    if (agora() - desdeSinal >= confirmaS * 1000) {
      if (m === 'perguntar') estado = 'perguntando'; else await iniciar();
    }
    return estado;
  }
  return {
    tique, estado: () => estado, alvoAtual: () => alvo,
    // "Não gravar esta": vale para a chamada em curso (até o sinal cair e voltar, que conta como outra chamada).
    naoGravarEsta() { naoGravarEsta = true; if (estado === 'confirmando' || estado === 'perguntando') { estado = 'ocioso'; desdeSinal = null; } },
    confirmarInicio: async () => { if (estado === 'perguntando') await iniciar(); },
    recusarInicio: () => { if (estado === 'perguntando') { estado = 'ocioso'; desdeSinal = null; naoGravarEsta = true; } },
    pararAgora: parar,
  };
}
