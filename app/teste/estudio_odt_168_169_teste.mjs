import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_DEFS } from '../servidor/estudio/runtimes/index.mjs';
import {
  evaluateOdNextRollout,
  odNextRolloutAnalyticsProperties,
  odNextTaskTypeForProjectScenarioBinding,
  readOdNextRolloutControlStatus,
  readOdNextRolloutPolicy,
  stableOdNextAssignmentBucket,
} from '../servidor/estudio/estrategias.mjs';

function syntheticPolicy() {
  return readOdNextRolloutPolicy({
    OD_NEXT_STRATEGY_ROLLOUT: 'active',
    OD_NEXT_STRATEGY_LOCAL_SYNTHETIC_CANARY: '1',
  });
}

function eligibleInput(overrides = {}) {
  return {
    policy: syntheticPolicy(),
    assignmentIdentity: 'project:conversation',
    taskType: 'prototype',
    agentId: 'codex',
    agentVersion: 'codex 9.9.9',
    sourceKind: 'bundled',
    ...overrides,
  };
}

test('OD168 · profiles automáticos e modo default', () => {
  const policy = readOdNextRolloutPolicy({ OD_NEXT_STRATEGY_ROLLOUT: 'active' });
  assert.deepEqual(policy.eligibleTaskTypes, [
    'prototype', 'ppt', 'marketing', 'hyperframes', 'discovery', 'motion-design',
  ]);
  assert.equal(policy.assignmentPercent, 100);
  assert.equal(readOdNextRolloutPolicy({}).requestedModeSource, 'default');
  assert.deepEqual([
    'prototype', 'ppt', 'marketing', 'hyperframes',
  ].map((taskProfile) => odNextTaskTypeForProjectScenarioBinding({
    provenance: 'automatic_default', taskProfile,
  })), ['prototype', 'ppt', 'marketing', 'hyperframes']);
  assert.equal(odNextTaskTypeForProjectScenarioBinding({
    provenance: 'explicit_user', taskProfile: 'prototype',
  }), null);
  assert.equal(odNextTaskTypeForProjectScenarioBinding({
    provenance: 'legacy_unknown', taskProfile: 'ppt',
  }), null);
  for (const taskType of policy.eligibleTaskTypes) {
    assert.equal(evaluateOdNextRollout(eligibleInput({ taskType })).eligible, true);
  }
});

test('OD168 · prefere modo padrão a preferências Labs salvas', () => {
  for (const saved of ['off', 'observe', 'active', null, undefined, 'invalid']) {
    assert.equal(readOdNextRolloutPolicy({}, { odNextStrategyMode: saved }).requestedMode,
      'active');
  }
});

test('OD168 · variável de ambiente fixa modo sobre preferência salva', () => {
  assert.equal(readOdNextRolloutPolicy(
    { OD_NEXT_STRATEGY_ROLLOUT: 'off' }, { odNextStrategyMode: 'active' },
  ).requestedMode, 'off');
  assert.equal(readOdNextRolloutPolicy(
    { OD_NEXT_STRATEGY_ROLLOUT: 'active' }, { odNextStrategyMode: 'off' },
  ).requestedMode, 'active');
});

test('OD168 · modo inválido da variável fecha em off', () => {
  assert.equal(readOdNextRolloutPolicy({
    OD_NEXT_STRATEGY_ROLLOUT: 'acive',
  }).requestedMode, 'off');
});

test('OD168 · discovery segue elegível apesar de preferência antiga off', () => {
  const decision = evaluateOdNextRollout(eligibleInput({
    policy: readOdNextRolloutPolicy({}, { odNextStrategyMode: 'off' }),
    taskType: 'discovery',
  }));
  assert.equal(decision.effectiveMode, 'active');
  assert.equal(decision.eligible, true);
});

test('OD168 · admite tarefa elegível no modo default', () => {
  const decision = evaluateOdNextRollout(eligibleInput({
    policy: readOdNextRolloutPolicy({}),
  }));
  assert.equal(decision.eligible, true);
});

test('OD168 · status informa a autoridade do modo', () => {
  assert.deepEqual(readOdNextRolloutControlStatus({}), {
    strategyId: 'od-next-strategy',
    scope: 'daemon_instance',
    requestedMode: 'active',
    requestedModeSource: 'default',
    effectiveMode: 'active',
  });
  assert.equal(readOdNextRolloutControlStatus({
    OD_NEXT_STRATEGY_ROLLOUT: 'off',
  }).effectiveMode, 'off');
});

test('OD168 · off e observe não habilitam a atribuição', () => {
  for (const requestedMode of ['off', 'observe']) {
    const decision = evaluateOdNextRollout(eligibleInput({
      policy: { ...syntheticPolicy(), requestedMode },
    }));
    assert.equal(decision.eligible, false);
    assert.equal(decision.effectiveMode, requestedMode);
  }
});

test('OD168 · analytics contém allowlist estável de baixa cardinalidade', () => {
  const decision = evaluateOdNextRollout(eligibleInput());
  assert.deepEqual(Object.keys(odNextRolloutAnalyticsProperties(decision)).sort(), [
    'strategy_rollout_assignment_class',
    'strategy_rollout_decision_class',
    'strategy_rollout_effective_mode',
    'strategy_rollout_primary_reason_code',
    'strategy_rollout_requested_mode',
    'strategy_rollout_synthetic_canary',
    'strategy_rollout_task_profile',
  ]);
  assert.equal('strategy_rollout_assignment_bucket'
    in odNextRolloutAnalyticsProperties(decision), false);
  assert.equal('strategy_rollout_reason_codes'
    in odNextRolloutAnalyticsProperties(decision), false);
});

test('OD168 · versão e capacidades do agente não são pré-requisitos', () => {
  const decision = evaluateOdNextRollout(eligibleInput({
    agentVersion: null,
    policy: readOdNextRolloutPolicy({}),
  }));
  assert.equal(decision.eligible, true);
  const synthetic = evaluateOdNextRollout(eligibleInput({
    policy: { ...syntheticPolicy(), productionActiveApproved: false },
    agentVersion: null,
  }));
  assert.equal(synthetic.syntheticCanary, process.env.NODE_ENV !== 'production');
});

test('OD168 · usa runtimes registrados por padrão e respeita lista explícita', () => {
  const added = { ...AGENT_DEFS[0], id: 'local-rollout-test-profile' };
  AGENT_DEFS.push(added);
  try {
    const defaults = readOdNextRolloutPolicy({});
    assert.ok(defaults.eligibleAgents.includes(added.id));
    for (const agent of AGENT_DEFS) {
      assert.equal(evaluateOdNextRollout(eligibleInput({
        policy: defaults,
        agentId: agent.id,
        agentVersion: null,
      })).eligible, true);
    }
  } finally {
    AGENT_DEFS.splice(AGENT_DEFS.indexOf(added), 1);
  }
  const policy = readOdNextRolloutPolicy({
    OD_NEXT_STRATEGY_AGENTS: 'qoder,byok-opencode',
  });
  assert.deepEqual(policy.eligibleAgents, ['qoder', 'byok-opencode']);
  assert.equal(evaluateOdNextRollout(eligibleInput({
    policy,
    agentId: 'hermes',
  })).eligible, false);
  assert.ok(readOdNextRolloutPolicy({}).eligibleAgents.includes('codex'));
});

test('OD168 · gates task, agente, origem, flags de conteúdo e assignment', () => {
  const policy = {
    ...syntheticPolicy(),
    contentEnabled: false,
    behaviorEnabled: false,
    assignmentPercent: 0,
  };
  const decision = evaluateOdNextRollout(eligibleInput({
    policy,
    taskType: null,
    agentId: 'cursor',
    sourceKind: 'community',
  }));
  assert.equal(decision.effectiveMode, 'off');
  for (const reason of [
    'od_next_rollout_content_disabled',
    'od_next_rollout_behavior_disabled',
    'od_next_rollout_task_bucket_ineligible',
    'od_next_rollout_agent_ineligible',
    'od_next_rollout_bundled_identity_required',
    'od_next_rollout_assignment_excluded',
  ]) assert.ok(decision.reasonCodes.includes(reason));
});

test('OD168 · assignment é estável para a mesma identidade e salt', () => {
  const bucket = stableOdNextAssignmentBucket('project:conversation', 'salt');
  assert.equal(stableOdNextAssignmentBucket('project:conversation', 'salt'), bucket);
  assert.ok(bucket >= 0 && bucket < 10_000);
});

test('OD168 · falhas anteriores não criam latch no rollout', () => {
  const first = evaluateOdNextRollout(eligibleInput());
  assert.deepEqual(evaluateOdNextRollout(eligibleInput()), first);
  assert.equal(evaluateOdNextRollout(eligibleInput({
    policy: { ...syntheticPolicy(), requestedMode: 'off' },
  })).effectiveMode, 'off');
});

test('OD168 · HyperFrames exige binding automático com perfil exato', () => {
  assert.equal(odNextTaskTypeForProjectScenarioBinding({
    provenance: 'automatic_default',
  }), null);
  assert.equal(odNextTaskTypeForProjectScenarioBinding({
    provenance: 'automatic_default', taskProfile: 'hyperframes',
  }), 'hyperframes');
});

