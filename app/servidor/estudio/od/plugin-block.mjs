// porta de packages/contracts/src/prompts/plugin-block.ts:12
export function renderPluginBlock(snapshot) {
  const lines = [];
  lines.push('\n\n## Active plugin');
  lines.push('');
  lines.push(
    `The user applied plugin **${snapshot.pluginTitle ?? snapshot.pluginId}** ` +
      `(\`${snapshot.pluginId}@${snapshot.pluginVersion}\`).`,
  );

  if (snapshot.pluginDescription) {
    lines.push('');
    lines.push(snapshot.pluginDescription.trim());
  }

  if (snapshot.query) {
    lines.push('');
    lines.push(`The plugin's example brief is: _${snapshot.query.trim()}_`);
  }

  const inputs = snapshot.inputs ?? {};
  const inputKeys = Object.keys(inputs).sort();
  if (inputKeys.length > 0) {
    lines.push('');
    lines.push('## Plugin inputs');
    lines.push('');
    lines.push(
      'Treat these as authoritative answers to questions the plugin author ' +
        'baked into the brief — do not re-ask the user about them.',
    );
    lines.push('');
    for (const key of inputKeys) {
      lines.push(`- **${key}**: ${formatInput(inputs[key])}`);
    }
  }

  const atomIds = snapshot.resolvedContext?.atoms ?? [];
  if (atomIds.length > 0) {
    lines.push('');
    lines.push('## Plugin atoms');
    lines.push('');
    lines.push(
      'The plugin opted into these workflow atoms; prefer them over ad-hoc shortcuts:',
    );
    lines.push('');
    for (const id of atomIds) lines.push(`- \`${id}\``);
  }

  return lines.join('\n');
}

function formatInput(value) {
  if (value === undefined || value === null) return '(empty)';
  if (typeof value === 'string') return value.length > 0 ? value : '(empty)';
  return String(value);
}

export function snapshotPluginDo(plugin) {
  const manifest = plugin?.metadados || {};
  const od = manifest.od || {};
  const query = od.useCase?.query;
  const atoms = (od.pipeline?.stages || []).flatMap(stage =>
    Array.isArray(stage.atoms) ? stage.atoms : [],
  );
  const inputs = {};
  for (const field of Array.isArray(od.inputs) ? od.inputs : []) {
    if (!field || typeof field.name !== 'string' || !field.name) continue;
    const value = field.default;
    if (value === undefined || value === null || value === '') continue;
    inputs[field.name] = coercePluginInput(value);
  }

  return {
    pluginId: String(manifest.name || plugin?.id || ''),
    pluginVersion: String(manifest.version || ''),
    pluginTitle: manifest.title ?? plugin?.title,
    pluginDescription: manifest.description,
    query: typeof query === 'string' ? query : query?.en,
    inputs,
    resolvedContext: { atoms },
  };
}

function coercePluginInput(value) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) return value.join(', ');
  return JSON.stringify(value);
}
