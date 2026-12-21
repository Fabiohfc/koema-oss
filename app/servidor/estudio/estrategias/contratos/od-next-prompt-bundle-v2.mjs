// Porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts (OpenDesign, Apache-2.0):
// o Prompt Bundle inicial do OD Next como árvore de elementos canônica. A ordem dos
// blocos é parte da identidade: a cabeça estável vem primeiro e o pedido do usuário por último.
import {
  indexCanonicalXmlChildren,
  parseCanonicalXml,
  requireCanonicalXmlAttribute,
  requireCanonicalXmlElement,
  requireCanonicalXmlText,
  serializeCanonicalXml,
} from './canonical-xml.mjs';

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:12
export const OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2 = 'open-design.od-next-prompt-bundle/v2';

const CORE_SYSTEM_PROMPT_SLOTS = [
  'execution_boundary',
  'native_execution',
  'discovery_and_planning_surface',
  'core_strategy',
  'output_contract',
  'echo_guard',
];
const SESSION_SKILL_SLOTS = [
  'general_orchestration_skill',
  'task_type_skill',
  'user_selected_skills',
];
const TASK_METADATA_SLOTS = [
  'task_type',
  'attachments',
  'task_configuration',
  'title_directive',
];
const CONTEXT_SLOTS = [
  'recipe_identity',
  'runtime_facts',
  'runtime_tool_environment',
  'stable_request_context',
  'frozen_skill_package',
  'request_input_facts',
  'research_command_contract',
  'run_context',
  'connected_external_mcp',
  'browser_unavailable_guard',
  'client_system_prompt',
  'form_override',
  'prior_transcript',
];
const BUNDLE_SLOTS = [
  'open_design_core_system_prompt',
  'session_skills',
  'active_stages',
  'task_metadata',
  'context',
  'user_first_prompt',
];
const RECIPE_IDENTITY_ATTRIBUTES = [
  ['recipe', 'recipe'],
  ['strategy_id', 'strategyId'],
  ['strategy_version', 'strategyVersion'],
  ['applied_snapshot', 'appliedSnapshot'],
  ['task_profile_version', 'taskProfileVersion'],
];
// Slots opcionais de texto, na ordem canônica: [tag, campo].
const TASK_METADATA_OPTIONAL = [
  ['attachments', 'attachments'],
  ['task_configuration', 'taskConfiguration'],
  ['title_directive', 'titleDirective'],
];
const CONTEXT_OPTIONAL = [
  ['runtime_facts', 'runtimeFacts'],
  ['runtime_tool_environment', 'runtimeToolEnvironment'],
  ['stable_request_context', 'stableRequestContext'],
  ['frozen_skill_package', 'frozenSkillPackage'],
  ['request_input_facts', 'requestInputFacts'],
  ['research_command_contract', 'researchCommandContract'],
  ['run_context', 'runContext'],
  ['connected_external_mcp', 'connectedExternalMcp'],
  ['browser_unavailable_guard', 'browserUnavailableGuard'],
  ['client_system_prompt', 'clientSystemPrompt'],
  ['form_override', 'formOverride'],
  ['prior_transcript', 'priorTranscript'],
];
const EXECUTION_PROFILES = new Set(['filesystem', 'text_artifact']);
const STAGE_NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:162
function requireBody(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new TypeError(field + ' must not be empty.');
  }
  return value;
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:170
// Slot de texto só é emitido com conteúdo (regra de nenhum slot vazio).
function optionalTextNode(tag, value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  return { kind: 'text', tag, text: value };
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:178
function textNode(tag, value, field) {
  return { kind: 'text', tag, text: requireBody(value, field) };
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:182
function present(nodes) {
  return nodes.filter((node) => node !== null);
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:186
function stageNode(stage, index) {
  const field = 'activeStages[' + index + ']';
  if (!STAGE_NAME_PATTERN.test(stage.name)) {
    throw new TypeError(field + '.name must be a lowercase kebab-case stage id.');
  }
  if (stage.atoms.length === 0) {
    throw new TypeError(field + ' must declare at least one atom.');
  }
  const seen = new Set();
  const atoms = stage.atoms.map((atom, atomIndex) => {
    const atomField = field + '.atoms[' + atomIndex + ']';
    if (!STAGE_NAME_PATTERN.test(atom.name)) {
      throw new TypeError(atomField + '.name must be a lowercase kebab-case atom id.');
    }
    if (seen.has(atom.name)) {
      throw new TypeError(atomField + ' repeats atom ' + atom.name + '.');
    }
    seen.add(atom.name);
    // Átomo sem fragmento de prompt é um marcador de presença.
    if (typeof atom.body !== 'string' || !atom.body.trim()) {
      return { kind: 'marker', tag: 'atom', attributes: [['name', atom.name]] };
    }
    return { kind: 'text', tag: 'atom', attributes: [['name', atom.name]], text: atom.body };
  });
  return {
    kind: 'element',
    tag: 'stage',
    attributes: [['name', stage.name]],
    children: atoms,
  };
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:229
function buildTree(input) {
  const core = input.coreSystemPrompt;
  if (!EXECUTION_PROFILES.has(core.nativeExecution.profile)) {
    throw new TypeError('nativeExecution.profile must be filesystem or text_artifact.');
  }
  const skills = input.sessionSkills;
  if (input.activeStages.length === 0) {
    throw new TypeError('activeStages must declare at least one stage.');
  }
  const selected = skills.userSelectedSkills;
  if (selected && selected.skillNames.length === 0) {
    throw new TypeError('userSelectedSkills must name at least one Skill.');
  }
  return {
    kind: 'element',
    tag: 'open_design_prompt_bundle',
    attributes: [['schema', OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2]],
    children: [
      {
        kind: 'element',
        tag: 'open_design_core_system_prompt',
        children: [
          textNode('execution_boundary', core.executionBoundary, 'executionBoundary'),
          {
            kind: 'text',
            tag: 'native_execution',
            attributes: [['profile', core.nativeExecution.profile]],
            text: requireBody(core.nativeExecution.body, 'nativeExecution.body'),
          },
          textNode(
            'discovery_and_planning_surface',
            core.discoveryAndPlanningSurface,
            'discoveryAndPlanningSurface',
          ),
          textNode('core_strategy', core.coreStrategy, 'coreStrategy'),
          textNode('output_contract', core.outputContract, 'outputContract'),
          textNode('echo_guard', core.echoGuard, 'echoGuard'),
        ],
      },
      {
        kind: 'element',
        tag: 'session_skills',
        children: present([
          {
            kind: 'text',
            tag: 'general_orchestration_skill',
            attributes: [['skill_name', skills.generalOrchestrationSkill.skillName]],
            text: requireBody(
              skills.generalOrchestrationSkill.body,
              'generalOrchestrationSkill.body',
            ),
          },
          {
            kind: 'text',
            tag: 'task_type_skill',
            attributes: [['skill_name', skills.taskTypeSkill.skillName]],
            text: requireBody(skills.taskTypeSkill.body, 'taskTypeSkill.body'),
          },
          selected
            ? {
              kind: 'text',
              tag: 'user_selected_skills',
              attributes: [['skill_names', selected.skillNames.join(',')]],
              text: requireBody(selected.body, 'userSelectedSkills.body'),
            }
            : null,
        ]),
      },
      {
        kind: 'element',
        tag: 'active_stages',
        children: input.activeStages.map(stageNode),
      },
      {
        kind: 'element',
        tag: 'task_metadata',
        children: present([
          textNode('task_type', input.taskMetadata.taskType, 'taskType'),
          ...TASK_METADATA_OPTIONAL.map(([tag, field]) => optionalTextNode(tag, input.taskMetadata[field])),
        ]),
      },
      {
        kind: 'element',
        tag: 'context',
        children: present([
          {
            kind: 'marker',
            tag: 'recipe_identity',
            attributes: RECIPE_IDENTITY_ATTRIBUTES.map(([attribute, field]) => [
              attribute,
              requireBody(input.context.recipeIdentity[field], 'recipeIdentity.' + field),
            ]),
          },
          ...CONTEXT_OPTIONAL.map(([tag, field]) => optionalTextNode(tag, input.context[field])),
        ]),
      },
      textNode('user_first_prompt', input.userFirstPrompt, 'userFirstPrompt'),
    ],
  };
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:344
export function serializeOdNextPromptBundleV2(input) {
  return serializeCanonicalXml(buildTree(input));
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:348
function readText(index, tag, field) {
  return requireCanonicalXmlText(index.get(tag), field).text;
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:356
function readOptionalText(index, tag, field) {
  const node = index.get(tag);
  if (!node) return undefined;
  return requireCanonicalXmlText(node, field).text;
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:366
function readStages(node) {
  return node.children.map((child, index) => {
    const field = 'active_stages/stage[' + index + ']';
    if (child.tag !== 'stage' || child.kind !== 'element') {
      throw new TypeError(field + ' must be a stage element.');
    }
    return {
      name: requireCanonicalXmlAttribute(child, 'name', field),
      atoms: child.children.map((atom, atomIndex) => {
        const atomField = field + '/atom[' + atomIndex + ']';
        if (atom.tag !== 'atom' || atom.kind === 'element') {
          throw new TypeError(atomField + ' must be an atom text or marker node.');
        }
        const name = requireCanonicalXmlAttribute(atom, 'name', atomField);
        return atom.kind === 'text' ? { name, body: atom.text } : { name };
      }),
    };
  });
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:546
function optionalField(key, value) {
  return value === undefined ? {} : { [key]: value };
}

function readOptionalFields(index, slots) {
  return Object.assign({}, ...slots.map(([tag, field]) => optionalField(field, readOptionalText(index, tag, tag))));
}

// porta de packages/contracts/src/prompts/od-next-prompt-bundle-v2.ts:391
// Lê o Bundle e prova que é byte a byte o que esta versão emitiria.
export function parseOdNextPromptBundleV2(source) {
  const root = requireCanonicalXmlElement(parseCanonicalXml(source), 'bundle');
  if (root.tag !== 'open_design_prompt_bundle') {
    throw new TypeError('Prompt Bundle root must be open_design_prompt_bundle.');
  }
  if (requireCanonicalXmlAttribute(root, 'schema', 'bundle') !== OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2) {
    throw new TypeError('Prompt Bundle schema is not ' + OD_NEXT_PROMPT_BUNDLE_SCHEMA_V2 + '.');
  }
  const top = indexCanonicalXmlChildren(root, BUNDLE_SLOTS, 'bundle');
  const coreNode = requireCanonicalXmlElement(
    top.get('open_design_core_system_prompt'),
    'open_design_core_system_prompt',
  );
  const core = indexCanonicalXmlChildren(
    coreNode,
    CORE_SYSTEM_PROMPT_SLOTS,
    'open_design_core_system_prompt',
  );
  const nativeExecution = requireCanonicalXmlText(core.get('native_execution'), 'native_execution');
  const profile = requireCanonicalXmlAttribute(nativeExecution, 'profile', 'native_execution');
  if (!EXECUTION_PROFILES.has(profile)) {
    throw new TypeError('native_execution profile must be filesystem or text_artifact.');
  }
  const skillsNode = requireCanonicalXmlElement(top.get('session_skills'), 'session_skills');
  const skills = indexCanonicalXmlChildren(skillsNode, SESSION_SKILL_SLOTS, 'session_skills');
  const general = requireCanonicalXmlText(
    skills.get('general_orchestration_skill'),
    'general_orchestration_skill',
  );
  const taskTypeSkill = requireCanonicalXmlText(skills.get('task_type_skill'), 'task_type_skill');
  const selectedNode = skills.get('user_selected_skills');
  const metadataNode = requireCanonicalXmlElement(top.get('task_metadata'), 'task_metadata');
  const metadata = indexCanonicalXmlChildren(metadataNode, TASK_METADATA_SLOTS, 'task_metadata');
  const contextNode = requireCanonicalXmlElement(top.get('context'), 'context');
  const context = indexCanonicalXmlChildren(contextNode, CONTEXT_SLOTS, 'context');
  const identityNode = context.get('recipe_identity');
  if (!identityNode || identityNode.kind !== 'marker') {
    throw new TypeError('recipe_identity must be a marker node.');
  }
  const identity = Object.fromEntries(
    RECIPE_IDENTITY_ATTRIBUTES.map(([attribute, field]) => [
      field,
      requireCanonicalXmlAttribute(identityNode, attribute, 'recipe_identity'),
    ]),
  );
  const parsed = {
    coreSystemPrompt: {
      executionBoundary: readText(core, 'execution_boundary', 'execution_boundary'),
      nativeExecution: { profile, body: nativeExecution.text },
      discoveryAndPlanningSurface: readText(
        core,
        'discovery_and_planning_surface',
        'discovery_and_planning_surface',
      ),
      coreStrategy: readText(core, 'core_strategy', 'core_strategy'),
      outputContract: readText(core, 'output_contract', 'output_contract'),
      echoGuard: readText(core, 'echo_guard', 'echo_guard'),
    },
    sessionSkills: {
      generalOrchestrationSkill: {
        skillName: requireCanonicalXmlAttribute(general, 'skill_name', 'general_orchestration_skill'),
        body: general.text,
      },
      taskTypeSkill: {
        skillName: requireCanonicalXmlAttribute(taskTypeSkill, 'skill_name', 'task_type_skill'),
        body: taskTypeSkill.text,
      },
      ...(selectedNode
        ? {
          userSelectedSkills: {
            skillNames: requireCanonicalXmlAttribute(
              selectedNode,
              'skill_names',
              'user_selected_skills',
            ).split(','),
            body: requireCanonicalXmlText(selectedNode, 'user_selected_skills').text,
          },
        }
        : {}),
    },
    activeStages: readStages(requireCanonicalXmlElement(top.get('active_stages'), 'active_stages')),
    taskMetadata: {
      taskType: readText(metadata, 'task_type', 'task_type'),
      ...readOptionalFields(metadata, TASK_METADATA_OPTIONAL),
    },
    context: {
      recipeIdentity: identity,
      ...readOptionalFields(context, CONTEXT_OPTIONAL),
    },
    userFirstPrompt: readText(top, 'user_first_prompt', 'user_first_prompt'),
  };
  if (serializeOdNextPromptBundleV2(parsed) !== source) {
    throw new TypeError('Prompt Bundle is not in canonical form.');
  }
  return parsed;
}
