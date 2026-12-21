// Porta de apps/daemon/src/critique/ratchet.ts:137
const FASES = ['M0', 'M1', 'M2', 'M3'];
const DIA_MS = 24 * 60 * 60 * 1000;

function proximaFase(fase) {
  const indice = FASES.indexOf(fase);
  return indice >= 0 && indice < FASES.length - 1
    ? FASES[indice + 1]
    : null;
}

function faseAnterior(fase) {
  const indice = FASES.indexOf(fase);
  return indice > 0 ? FASES[indice - 1] : null;
}

function diaIso(data) {
  return data.toISOString().slice(0, 10);
}

function datasJanela(agora, dias) {
  const datas = [];
  for (let indice = 0; indice < dias; indice += 1) {
    datas.push(diaIso(new Date(agora.getTime() - indice * DIA_MS)));
  }
  return datas;
}

export function evaluateRollout(params) {
  const janelaBruta = params.windowDays ?? 14;
  const limiarShipBruto = params.shippedThreshold ?? 0.90;
  const limiarParseBruto = params.cleanParseThreshold ?? 0.95;
  const manter = motivo => ({
    kind: 'hold',
    current: params.current,
    reason: motivo,
    passingDays: 0,
    observedDays: 0,
  });

  if (!Number.isFinite(janelaBruta) || janelaBruta <= 0) {
    return manter(`invalid windowDays: ${janelaBruta}`);
  }
  if (
    !Number.isFinite(limiarShipBruto) ||
    limiarShipBruto < 0 ||
    limiarShipBruto > 1
  ) {
    return manter(`invalid shippedThreshold: ${limiarShipBruto}`);
  }
  if (
    !Number.isFinite(limiarParseBruto) ||
    limiarParseBruto < 0 ||
    limiarParseBruto > 1
  ) {
    return manter(`invalid cleanParseThreshold: ${limiarParseBruto}`);
  }

  const diasJanela = Math.floor(janelaBruta);
  const agora = (params.now ?? (() => new Date()))();
  const datas = datasJanela(agora, diasJanela);
  const conjuntoDatas = new Set(datas);
  const porDia = new Map();

  for (const linha of params.history) {
    if (!conjuntoDatas.has(linha.date)) {
      continue;
    }
    if (!Number.isFinite(linha.totalRuns) || linha.totalRuns <= 0) {
      continue;
    }
    if (
      !Number.isFinite(linha.shippedRate) ||
      linha.shippedRate < 0 ||
      linha.shippedRate > 1
    ) {
      continue;
    }
    if (
      !Number.isFinite(linha.cleanParseRate) ||
      linha.cleanParseRate < 0 ||
      linha.cleanParseRate > 1
    ) {
      continue;
    }

    const agregado = porDia.get(linha.date) ?? {
      runs: 0,
      shipped: 0,
      clean: 0,
    };
    agregado.runs += linha.totalRuns;
    agregado.shipped += linha.shippedRate * linha.totalRuns;
    agregado.clean += linha.cleanParseRate * linha.totalRuns;
    porDia.set(linha.date, agregado);
  }

  let diasConformes = 0;
  let diaParaRecuo = null;
  const pisoRecuo = limiarShipBruto / 2;

  for (const data of datas) {
    const agregado = porDia.get(data);
    if (agregado === undefined) {
      continue;
    }
    const taxaShip = agregado.shipped / agregado.runs;
    const taxaParse = agregado.clean / agregado.runs;
    if (taxaShip >= limiarShipBruto && taxaParse >= limiarParseBruto) {
      diasConformes += 1;
    }
    if (taxaShip < pisoRecuo && diaParaRecuo === null) {
      diaParaRecuo = data;
    }
  }

  const diasObservados = porDia.size;
  if (diaParaRecuo !== null) {
    const destino = faseAnterior(params.current);
    if (destino !== null) {
      return {
        kind: 'demote',
        from: params.current,
        to: destino,
        reason: `fleet shipped-rate fell below ${(pisoRecuo * 100).toFixed(0)}% on ${diaParaRecuo}`,
      };
    }
    return {
      kind: 'hold',
      current: params.current,
      reason: `would demote (shipped-rate floor breach on ${diaParaRecuo}) but already at M0`,
      passingDays: diasConformes,
      observedDays: diasObservados,
    };
  }

  if (diasConformes >= diasJanela) {
    const destino = proximaFase(params.current);
    if (destino !== null) {
      return {
        kind: 'promote',
        from: params.current,
        to: destino,
        evidenceDays: diasConformes,
      };
    }
    return {
      kind: 'hold',
      current: params.current,
      reason: `would promote (${diasConformes} consecutive passing days) but already at M3`,
      passingDays: diasConformes,
      observedDays: diasObservados,
    };
  }

  const motivo = diasObservados < diasJanela
    ? `insufficient data: ${diasObservados} / ${diasJanela} days observed`
    : `near-miss: ${diasConformes} / ${diasJanela} days cleared the ` +
      `${(limiarShipBruto * 100).toFixed(0)}% / ` +
      `${(limiarParseBruto * 100).toFixed(0)}% thresholds`;
  return {
    kind: 'hold',
    current: params.current,
    reason: motivo,
    passingDays: diasConformes,
    observedDays: diasObservados,
  };
}
