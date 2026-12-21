// Porta de apps/daemon/src/strategies/od-next/run-write-evidence.ts (OpenDesign, Apache-2.0):
// grava a evidência de escrita de cada Run física da tarefa, a partir do mesmo razão de
// efeitos colaterais e do mesmo desfecho terminal que o ciclo de vida real da Run usa.
import { runFilesWrittenForRun } from '../../runtimes/run-lifecycle-analytics.mjs';
import { getStrategyTaskExecutionByRunId, InvalidStrategyTaskRecordError } from '../task-store.mjs';
import { InvalidFrozenSkillPackageError } from './frozen-skill-package.mjs';
import { recordStrategyRunWriteEvidence } from './intent-resolution-store.mjs';

// porta de apps/daemon/src/strategies/od-next/run-write-evidence.ts:20
// A contagem legada sozinha não prova que o sistema de arquivos foi observado.
export function strategyRunWriteEvidence(run) {
  const outcome = run.artifactOutcome;
  return {
    filesWritten: Math.max(outcome?.filesWritten ?? 0, runFilesWrittenForRun(run)),
    filesWrittenUnknown: outcome?.filesWrittenUnknown !== false,
    filesWrittenSource: outcome?.filesWrittenSource ?? 'unknown',
  };
}

// porta de apps/daemon/src/strategies/od-next/run-write-evidence.ts:32
export function createStrategyRunWriteEvidenceRecorder(db) {
  const lastToolCount = new WeakMap();
  const taskForRun = (runId) => {
    try {
      return getStrategyTaskExecutionByRunId(db, runId);
    } catch (error) {
      // Tarefa corrompida não tem dono confiável de evidência; o ciclo de vida
      // ainda precisa persistir a falha em vez de lançar de novo ao terminar.
      if (error instanceof InvalidStrategyTaskRecordError || error instanceof InvalidFrozenSkillPackageError) {
        return null;
      }
      throw error;
    }
  };
  return {
    observeToolStream(run) {
      const filesWritten = runFilesWrittenForRun(run);
      if (filesWritten <= (lastToolCount.get(run) ?? 0)) return;
      const task = taskForRun(run.id);
      if (!task) return;
      recordStrategyRunWriteEvidence(db, {
        taskExecutionId: task.taskExecutionId,
        runId: run.id,
        filesWritten,
        unknown: false,
        source: 'tool_stream',
      });
      lastToolCount.set(run, filesWritten);
    },
    finish(run) {
      const task = taskForRun(run.id);
      if (!task) return;
      const evidence = strategyRunWriteEvidence(run);
      recordStrategyRunWriteEvidence(db, {
        taskExecutionId: task.taskExecutionId,
        runId: run.id,
        filesWritten: evidence.filesWritten,
        unknown: evidence.filesWrittenUnknown,
        source: evidence.filesWrittenSource,
      });
    },
  };
}
