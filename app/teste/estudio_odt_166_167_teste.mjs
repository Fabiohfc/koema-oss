import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareStrategyIntake,
  runIntakePreflight,
} from '../servidor/estudio/estrategias.mjs';

const intakePassou = {
  inputRefs: [{ id: 'request', accessible: true }],
  selectedAgentAvailable: true,
  taskProfileAvailable: true,
  dependencies: [],
};

test('OD166 · reports unavailable host capabilities before the agent runs', () => {
  const task = {
    route: null,
    inputStage: 'request',
    runs: [{}],
    outcome: 'running',
  };
  const resultado = prepareStrategyIntake(
    (id) => id === 'task-1' ? task : null,
    {
      taskExecutionId: 'task-1',
      intake: { ...intakePassou, selectedAgentAvailable: false },
    },
  );
  assert.deepEqual(resultado, {
    ok: false,
    reasonCodes: ['od_next_preflight_agent_unavailable'],
  });
});

test('OD167 · blocks unavailable inputs and runtime dependencies', () => {
  assert.deepEqual(runIntakePreflight({
    inputRefs: [
      { id: 'request', accessible: true },
      { id: 'brand', accessible: false },
    ],
    selectedAgentAvailable: true,
    taskProfileAvailable: false,
    dependencies: [{ id: 'font', available: false }],
  }), {
    status: 'blocked',
    reasonCodes: [
      'od_next_preflight_input_unavailable:brand',
      'od_next_preflight_task_profile_unavailable',
      'od_next_preflight_dependency_unavailable:font',
    ],
  });
});

test('OD167 · accepts usable inputs without native continuation proof', () => {
  assert.deepEqual(runIntakePreflight(intakePassou), {
    status: 'passed',
    reasonCodes: [],
  });
});
