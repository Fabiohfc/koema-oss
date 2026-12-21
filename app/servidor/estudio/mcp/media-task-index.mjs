// Porta de apps/daemon/src/media/task-batches.ts:48-99.
const AINDA_ATIVA = Number.POSITIVE_INFINITY;

function chaveLote(tarefa) {
  const dono = tarefa.runId ? `run:${tarefa.runId}` : `task:${tarefa.id}`;
  return `${dono}\u0000${tarefa.surface ?? ''}`;
}

export function atribuirLotesTarefasMidia(tarefas) {
  const ordenadas = [...tarefas].sort((a, b) => a.sequence - b.sequence);
  const lotes = [];
  const abertos = new Map();

  for (const tarefa of ordenadas) {
    const chave = chaveLote(tarefa);
    const atual = abertos.get(chave);
    const terminaEm = tarefa.endedAt ?? AINDA_ATIVA;
    if (atual && tarefa.startedAt < atual.terminaEm) {
      atual.membros.push(tarefa);
      atual.terminaEm = Math.max(atual.terminaEm, terminaEm);
      continue;
    }
    const membros = [tarefa];
    abertos.set(chave, { membros, terminaEm });
    lotes.push(membros);
  }

  const resultado = new Map();
  for (const membros of lotes) {
    const primeiro = membros[0];
    membros.forEach((membro, indice) => {
      resultado.set(membro.id, {
        batchId: primeiro.id,
        batchIndex: indice + 1,
        batchSize: membros.length,
      });
    });
  }
  return resultado;
}

// Porta de apps/daemon/src/routes/media.ts:50-118.
const TOLERANCIA_MTIME_MS = 1;

function candidatosArquivoTarefa(arquivo, arquivos, reivindicados) {
  if (!arquivo || typeof arquivo !== 'object') return [];
  const nome = typeof arquivo.name === 'string' ? arquivo.name.trim() : '';
  if (!nome || !Number.isFinite(arquivo.size) || !Number.isFinite(arquivo.mtime)) return [];
  const tipo = typeof arquivo.kind === 'string' && arquivo.kind ? arquivo.kind : null;
  return arquivos.filter(candidato => !reivindicados.has(candidato.name)
    && candidato.size === arquivo.size
    && Math.abs(candidato.mtime - arquivo.mtime) <= TOLERANCIA_MTIME_MS
    && (tipo === null || candidato.kind === tipo));
}

export function resolverArquivoTarefaMidia(arquivo, arquivos, reivindicados = new Set()) {
  if (!arquivo || typeof arquivo !== 'object') return null;
  const nome = typeof arquivo.name === 'string' ? arquivo.name.trim() : '';
  if (!nome) return null;
  if (!reivindicados.has(nome)) {
    const exato = arquivos.find(candidato => candidato.name === nome);
    if (exato) return exato;
  }
  const candidatos = candidatosArquivoTarefa(arquivo, arquivos, reivindicados);
  return candidatos.length === 1 ? candidatos[0] : null;
}

export function resolverArquivosMovidosTarefaMidia(tarefas, arquivos, reivindicados = new Set()) {
  const porTarefa = new Map();
  const contagem = new Map();
  for (const tarefa of tarefas) {
    const candidatos = candidatosArquivoTarefa(tarefa.file, arquivos, reivindicados);
    porTarefa.set(tarefa.taskId, candidatos);
    for (const candidato of candidatos) {
      contagem.set(candidato.name, (contagem.get(candidato.name) || 0) + 1);
    }
  }
  const resultado = new Map();
  for (const [taskId, candidatos] of porTarefa) {
    if (candidatos.length === 1 && contagem.get(candidatos[0].name) === 1) {
      resultado.set(taskId, candidatos[0]);
    }
  }
  return resultado;
}
