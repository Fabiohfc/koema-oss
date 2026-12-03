// Estado de um turno manual local. Os marcos monotônicos só vivem neste processo.
// O log recebe transições e durações. Reabrir a projeção não aciona o motor.
const TETO_CARGA = 120_000;
const INTERVALO = 500;
const duracao = (inicio, fim) => Math.max(0, Math.round(fim - inicio));

export function modeloInelegivel(motivo) {
  return Object.assign(new Error(motivo), { code: 'MODELO_FIXADO_INELEGIVEL' });
}

function pausa(ms, sinal) {
  sinal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { sinal.removeEventListener('abort', cancelar); resolve(); }, ms);
    function cancelar() { clearTimeout(timer); reject(sinal.reason); }
    sinal.addEventListener('abort', cancelar, { once: true });
  });
}

export function turnoFixado({ modelo, inicio, prazoTurno, carga }) {
  let primeiroStarting = null, esperaMs = null, pedidoMs = null, desfecho = 'sem_observacao';
  let cabecalhos = null, primeiraAtividade = null, primeiroTexto = null, fimFluxo = null;
  let semResposta = false;
  const prazo = () => Math.min(prazoTurno, primeiroStarting !== null && pedidoMs === null ? primeiroStarting + TETO_CARGA : Infinity);
  function expirar() {
    if (prazo() === prazoTurno) {
      if (pedidoMs === null) desfecho = 'prazo_turno';
      return new Error('teto de tempo por turno');
    }
    desfecho = semResposta ? 'motor_inacessivel' : 'prazo_carga';
    return new Error(semResposta ? 'Motor local inacessível até o prazo de carga.' : 'Prazo de carga do modelo fixado expirou.');
  }

  const prazoBase = prazoTurno;
  function tentativa(sinalTurno, { passo = 1, tentativa = 1, pausadoMs = 0 } = {}) {
    // Tempo que o turno ficou parado esperando o dono (cartão/pergunta) não conta no prazo
    // (missão 02/12: o clique no cartão estourava o turno logo depois do envio aprovado).
    prazoTurno = prazoBase + (Number.isFinite(pausadoMs) ? Math.max(0, pausadoMs) : 0);
    const limite = new AbortController();
    const sinal = AbortSignal.any([sinalTurno, limite.signal]);
    let timer, postEm = null, primeiroPost = false;
    function conferir() {
      sinalTurno.throwIfAborted();
      if (performance.now() >= prazo()) throw expirar();
      sinal.throwIfAborted();
    }
    function armar() {
      clearTimeout(timer);
      conferir();
      timer = setTimeout(() => limite.abort(expirar()), Math.ceil(prazo() - performance.now()));
    }
    armar();
    async function aguardar(decisao, lerRunning) {
      conferir();
      const observado = decisao.observadoEm;
      if (decisao.estadoFixado === 'ready') {
        esperaMs = 0; desfecho = 'pronto_imediato'; carga('ready');
        return;
      }
      primeiroStarting = observado;
      desfecho = 'aguardando';
      carga('starting', duracao(observado, performance.now()));
      armar();
      let proxima = observado + INTERVALO;
      for (;;) {
        const demora = Math.min(proxima, prazo()) - performance.now();
        if (demora > 0) await pausa(demora, sinal);
        conferir();
        proxima = performance.now() + INTERVALO;
        semResposta = true;
        const lista = await lerRunning(sinal, Math.min(1000, Math.ceil(prazo() - performance.now())));
        // Um GET que retornou com estado conhecido em D+1 já perdeu o prazo,
        // mesmo quando o callback do timer ainda não foi processado.
        semResposta = !Array.isArray(lista);
        conferir();
        if (semResposta) continue;
        const estado = lista.find(r => r.model === modelo)?.state;
        if (estado === 'ready') {
          esperaMs = duracao(observado, performance.now());
          desfecho = 'pronto'; carga('ready');
          return;
        }
        if (estado !== 'starting') {
          desfecho = 'indisponivel';
          throw new Error('O modelo fixado não está mais disponível no motor local.');
        }
      }
    }
    function aoPost() {
      conferir();
      postEm = performance.now();
      primeiroPost = pedidoMs === null;
      pedidoMs ??= duracao(inicio, postEm);
      clearTimeout(timer);
    }
    function aoCabecalho() {
      if (primeiroPost) cabecalhos ??= duracao(postEm, performance.now());
    }
    function aoDelta(tipo, em = performance.now()) {
      if (postEm === null || !['texto', 'raciocinio', 'chamada'].includes(tipo)) return;
      const marco = { ms: duracao(postEm, em), passo, tentativa };
      if (!primeiraAtividade || (primeiraAtividade.passo === passo && primeiraAtividade.tentativa === tentativa && marco.ms < primeiraAtividade.ms)) primeiraAtividade = { ...marco, tipo };
      if (tipo === 'texto') primeiroTexto ??= marco;
    }
    function aoFimFluxo(estado) {
      if (primeiroPost && fimFluxo === null) fimFluxo = { estado, ms: estado === 'completo' ? duracao(postEm, performance.now()) : null };
    }
    return { sinal, conferir, aguardar, aoPost, aoCabecalho, aoDelta, aoFimFluxo, fechar: () => clearTimeout(timer) };
  }

  function recibo(terminal) {
    const fim = performance.now();
    return { versao: 1, total_ms: duracao(inicio, fim), pedido_ms: pedidoMs,
      espera_ms: esperaMs ?? (primeiroStarting === null ? null : duracao(primeiroStarting, Math.min(fim, prazo()))),
      desfecho: desfecho === 'aguardando' ? (terminal === 'interrupted' || terminal === 'steered' ? 'interrompida' : 'indisponivel') : desfecho,
      cabecalhos_ms: cabecalhos, primeira_atividade: primeiraAtividade, primeiro_texto: primeiroTexto, fim_fluxo: fimFluxo };
  }
  return { modelo, tentativa, recibo };
}
