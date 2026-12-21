// porta de apps/daemon/src/design-systems/frontmatter.ts:15
export function parseFrontmatter(src = '') {
  const text = String(src).replace(/^\uFEFF/, '');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) return { data: {}, body: text };
  return { data: parseYamlSubset(match[1] ?? ''), body: match[2] ?? '' };
}

function parseYamlSubset(src) {
  const lines = src.split(/\r?\n/);
  const root = {};
  const stack = [{ indent: -1, container: root, key: null }];
  let index = 0;

  while (index < lines.length) {
    const raw = lines[index] ?? '';
    if (/^\s*(#.*)?$/.test(raw)) {
      index += 1;
      continue;
    }
    const indent = raw.match(/^\s*/)?.[0].length ?? 0;
    const line = raw.slice(indent);
    const isSequenceItem = line.startsWith('- ');

    while (stack.length > 1 && indent <= (stack.at(-1)?.indent ?? -1)) {
      const entry = stack.at(-1);
      if (
        isSequenceItem &&
        indent === entry.indent &&
        entry.key !== null &&
        (Array.isArray(entry.container) || Object.keys(entry.container).length === 0)
      ) break;
      stack.pop();
    }

    const top = stack.at(-1);
    if (!top) throw new Error('frontmatter parser stack invariant violated');

    if (isSequenceItem) {
      const value = line.slice(2).trim();
      let container = top.container;
      if (!Array.isArray(container)) {
        const parent = stack.at(-2);
        if (parent && top.key) {
          if (Array.isArray(parent.container)) throw new Error('invalid frontmatter array nesting');
          parent.container[top.key] = [];
          container = parent.container[top.key];
          top.container = container;
        } else {
          index += 1;
          continue;
        }
      }
      if (value.includes(':')) {
        const object = {};
        const colon = value.indexOf(':');
        const key = value.slice(0, colon).trim();
        const scalar = value.slice(colon + 1).trim();
        if (scalar) object[key] = coerce(scalar);
        container.push(object);
        stack.push({ indent, container: object, key: null });
      } else {
        container.push(coerce(value));
      }
      index += 1;
      continue;
    }

    const pair = /^([^:]+):\s*(.*)$/.exec(line);
    if (!pair) {
      index += 1;
      continue;
    }
    const key = (pair[1] ?? '').trim();
    const value = pair[2];

    if (value === '' || value === undefined) {
      if (Array.isArray(top.container)) throw new Error('frontmatter object container expected');
      top.container[key] = {};
      stack.push({ indent, container: top.container[key], key });
      index += 1;
      continue;
    }

    if (['|', '|-', '>', '>-'].includes(value)) {
      const collected = [];
      let blockIndent = -1;
      index += 1;
      while (index < lines.length) {
        const next = lines[index] ?? '';
        if (/^\s*$/.test(next)) {
          collected.push('');
          index += 1;
          continue;
        }
        const nextIndent = next.match(/^\s*/)?.[0].length ?? 0;
        if (nextIndent <= indent) break;
        if (blockIndent === -1) blockIndent = nextIndent;
        if (nextIndent < blockIndent) break;
        collected.push(next.slice(blockIndent));
        index += 1;
      }
      if (Array.isArray(top.container)) throw new Error('frontmatter object container expected');
      top.container[key] = collected.join('\n').trimEnd();
      continue;
    }

    if (Array.isArray(top.container)) throw new Error('frontmatter object container expected');
    if (value === '[]') {
      top.container[key] = [];
    } else if (value.startsWith('[') && value.endsWith(']')) {
      top.container[key] = splitInlineArrayItems(value.slice(1, -1))
        .map(item => coerce(item.trim()))
        .filter(item => item !== '');
    } else {
      top.container[key] = coerce(value);
    }
    index += 1;
  }
  return root;
}

// porta de apps/daemon/src/design-systems/frontmatter.ts:150
function splitInlineArrayItems(inner) {
  const items = [];
  let buffer = '';
  let quote = null;
  for (const character of inner) {
    if (quote) {
      buffer += character;
      if (character === quote) quote = null;
    } else if ((character === '"' || character === "'") && buffer.trim() === '') {
      quote = character;
      buffer += character;
    } else if (character === ',') {
      items.push(buffer);
      buffer = '';
    } else {
      buffer += character;
    }
  }
  items.push(buffer);
  return items;
}

// porta de apps/daemon/src/design-systems/frontmatter.ts:177
function coerce(raw) {
  if (raw === undefined) return '';
  const value = raw.trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) return value.slice(1, -1);
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null' || value === '~') return null;
  if (/^-?\d+$/.test(value) || /^-?(?:\d+\.\d+|\.\d+)$/.test(value)) {
    return Number(value);
  }
  return value;
}
