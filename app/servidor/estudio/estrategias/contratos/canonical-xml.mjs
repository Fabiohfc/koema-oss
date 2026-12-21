// Porta de packages/contracts/src/prompts/canonical-xml.ts (OpenDesign, Apache-2.0).
// Árvore XML canônica e determinística para payloads de prompt: uma única
// codificação legal por árvore; o parser consome essa codificação literalmente.

const INDENT_UNIT = '  ';
const TAG_PATTERN = /^[a-z][a-z0-9_]*$/;
const ATTRIBUTE_NAME_PATTERN = /^[a-z][a-z0-9_]*$/;
const XML_ATTRIBUTE_ENTITIES = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  quot: '"',
};

// porta de packages/contracts/src/prompts/canonical-xml.ts:57
export function assertCanonicalXmlText(value, field) {
  if (typeof value !== 'string') {
    throw new TypeError(field + ' must be a string.');
  }
  const normalized = value.replace(/\r\n?/g, '\n');
  for (const character of normalized) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (
      codePoint === 0x09
      || codePoint === 0x0a
      || (codePoint >= 0x20 && codePoint <= 0xd7ff)
      || (codePoint >= 0xe000 && codePoint <= 0xfffd)
      || (codePoint >= 0x10000 && codePoint <= 0x10ffff)
    ) {
      continue;
    }
    throw new TypeError(field + ' contains a character forbidden by XML 1.0.');
  }
  return normalized;
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:78
function assertTag(tag, field) {
  if (!TAG_PATTERN.test(tag)) {
    throw new TypeError(field + ' must be a lowercase snake_case XML tag.');
  }
  return tag;
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:85
function escapeAttribute(value, field) {
  return assertCanonicalXmlText(value, field)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:94
function unescapeAttribute(value, field) {
  if (/&(?!amp;|apos;|gt;|lt;|quot;)/.test(value)) {
    throw new TypeError(field + ' contains an unsupported or unescaped XML entity.');
  }
  const decoded = value.replace(/&([a-z]+);/g, (_whole, entity) => {
    const replacement = XML_ATTRIBUTE_ENTITIES[entity];
    if (replacement === undefined) {
      throw new TypeError(field + ' contains an unsupported XML entity.');
    }
    return replacement;
  });
  return assertCanonicalXmlText(decoded, field);
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:112
// Uma quebra de linha num atributo quebraria a forma canônica de uma linha por lista.
function renderAttributes(attributes, field) {
  if (!attributes || attributes.length === 0) return '';
  const seen = new Set();
  return attributes
    .map(([name, value]) => {
      if (!ATTRIBUTE_NAME_PATTERN.test(name)) {
        throw new TypeError(field + ' has a non-canonical attribute name: ' + name + '.');
      }
      if (seen.has(name)) {
        throw new TypeError(field + ' repeats attribute ' + name + '.');
      }
      seen.add(name);
      const escaped = escapeAttribute(value, field + '@' + name);
      if (escaped.includes('\n')) {
        throw new TypeError(field + '@' + name + ' must not contain a newline.');
      }
      return ' ' + name + '="' + escaped + '"';
    })
    .join('');
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:141
// `]]>` é dividido entre duas seções CDATA adjacentes; o parser as reúne.
function renderCdata(value, field) {
  const text = assertCanonicalXmlText(value, field);
  return '<![CDATA[' + text.replaceAll(']]>', ']]]]><![CDATA[>') + ']]>';
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:151
function childSignature(node) {
  const attributes = (node.attributes ?? [])
    .map(([name, value]) => name + '=' + value)
    .join(' ');
  return attributes ? node.tag + '[' + attributes + ']' : node.tag;
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:158
function renderNode(node, depth, path) {
  const indent = INDENT_UNIT.repeat(depth);
  const tag = assertTag(node.tag, path);
  const attributes = renderAttributes(node.attributes, path);
  if (node.kind === 'marker') {
    return indent + '<' + tag + attributes + ' />';
  }
  if (node.kind === 'text') {
    return indent + '<' + tag + attributes + '>\n'
      + indent + INDENT_UNIT + renderCdata(node.text, path) + '\n'
      + indent + '</' + tag + '>';
  }
  if (node.children.length === 0) {
    throw new TypeError(
      path + ' is an element with no children; use a marker node instead.',
    );
  }
  const seen = new Set();
  const children = node.children.map((child, index) => {
    // Tags repetidas valem para listas com chave (`stage`/`atom`); só a colisão
    // exata de tag + atributos é ambígua.
    const signature = childSignature(child);
    if (seen.has(signature)) {
      throw new TypeError(path + ' repeats child ' + signature + '.');
    }
    seen.add(signature);
    return renderNode(child, depth + 1, path + '/' + (child.tag || '[' + index + ']'));
  });
  return indent + '<' + tag + attributes + '>\n'
    + children.join('\n') + '\n'
    + indent + '</' + tag + '>';
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:193
export function serializeCanonicalXml(root) {
  return renderNode(root, 0, root.tag);
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:202
// Cada `expect` é um casamento exato de bytes: indentação, ordem e raiz extra falham.
class CanonicalXmlCursor {
  constructor(source) {
    this.source = source;
    this.offset = 0;
  }

  get position() {
    return this.offset;
  }

  get done() {
    return this.offset >= this.source.length;
  }

  expect(literal) {
    if (!this.source.startsWith(literal, this.offset)) {
      throw new TypeError(
        'Non-canonical XML at offset ' + this.offset + '; expected ' + JSON.stringify(literal) + '.',
      );
    }
    this.offset += literal.length;
  }

  peek(literal) {
    return this.source.startsWith(literal, this.offset);
  }

  readUntil(suffix, field) {
    const end = this.source.indexOf(suffix, this.offset);
    if (end < 0) throw new TypeError(field + ' is missing its closing delimiter.');
    const value = this.source.slice(this.offset, end);
    this.offset = end + suffix.length;
    return value;
  }

  readCdata(field) {
    const chunks = [];
    do {
      this.expect('<![CDATA[');
      const end = this.source.indexOf(']]>', this.offset);
      if (end < 0) throw new TypeError(field + ' has an unterminated CDATA section.');
      chunks.push(this.source.slice(this.offset, end));
      this.offset = end + 3;
    } while (this.peek('<![CDATA['));
    return assertCanonicalXmlText(chunks.join(''), field);
  }
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:249
function parseAttributes(raw, field) {
  if (raw === '') return [];
  const attributes = [];
  let rest = raw;
  while (rest !== '') {
    const match = /^ ([a-z][a-z0-9_]*)="([^"]*)"/.exec(rest);
    if (!match) {
      throw new TypeError(field + ' has a non-canonical attribute list.');
    }
    attributes.push([match[1], unescapeAttribute(match[2], field + '@' + match[1])]);
    rest = rest.slice(match[0].length);
  }
  return attributes;
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:267
function parseNode(cursor, depth, path) {
  const indent = INDENT_UNIT.repeat(depth);
  cursor.expect(indent + '<');
  const head = cursor.readUntil('>', path);
  const marker = head.endsWith(' /');
  const body = marker ? head.slice(0, -2) : head;
  const nameEnd = body.search(/[ ]/);
  const tag = assertTag(nameEnd < 0 ? body : body.slice(0, nameEnd), path);
  const attributes = parseAttributes(nameEnd < 0 ? '' : body.slice(nameEnd), path + '<' + tag + '>');
  const nodePath = path === tag ? tag : path;
  if (marker) {
    return attributes.length > 0
      ? { kind: 'marker', tag, attributes }
      : { kind: 'marker', tag };
  }
  cursor.expect('\n');
  if (cursor.peek(indent + INDENT_UNIT + '<![CDATA[')) {
    cursor.expect(indent + INDENT_UNIT);
    const text = cursor.readCdata(nodePath);
    cursor.expect('\n' + indent + '</' + tag + '>');
    return attributes.length > 0
      ? { kind: 'text', tag, attributes, text }
      : { kind: 'text', tag, text };
  }
  const children = [];
  const seen = new Set();
  for (;;) {
    const child = parseNode(cursor, depth + 1, nodePath + '/*');
    const signature = childSignature(child);
    if (seen.has(signature)) {
      throw new TypeError(nodePath + ' repeats child ' + signature + '.');
    }
    seen.add(signature);
    children.push(child);
    if (cursor.peek('\n' + indent + '</' + tag + '>')) break;
    cursor.expect('\n');
  }
  cursor.expect('\n' + indent + '</' + tag + '>');
  return attributes.length > 0
    ? { kind: 'element', tag, attributes, children }
    : { kind: 'element', tag, children };
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:318
// Prova a canonicidade re-serializando: o que o cursor tolerou mas não faz ida e volta é rejeitado.
export function parseCanonicalXml(source) {
  if (typeof source !== 'string') {
    throw new TypeError('Canonical XML source must be a string.');
  }
  const cursor = new CanonicalXmlCursor(source);
  const root = parseNode(cursor, 0, 'root');
  if (!cursor.done) {
    throw new TypeError('Canonical XML has bytes outside its root at offset ' + cursor.position + '.');
  }
  if (serializeCanonicalXml(root) !== source) {
    throw new TypeError('Canonical XML is not in canonical form.');
  }
  return root;
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:334
export function requireCanonicalXmlText(node, field) {
  if (!node || node.kind !== 'text') {
    throw new TypeError(field + ' must be a text node.');
  }
  return node;
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:345
export function requireCanonicalXmlElement(node, field) {
  if (!node || node.kind !== 'element') {
    throw new TypeError(field + ' must be an element node.');
  }
  return node;
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:356
export function requireCanonicalXmlAttribute(node, name, field) {
  const found = node.attributes?.find(([attribute]) => attribute === name);
  if (!found) {
    throw new TypeError(field + ' is missing the ' + name + ' attribute.');
  }
  return found[1];
}

// porta de packages/contracts/src/prompts/canonical-xml.ts:369
export function indexCanonicalXmlChildren(node, allowed, field) {
  const permitted = new Set(allowed);
  const index = new Map();
  let previous = -1;
  for (const child of node.children) {
    if (!permitted.has(child.tag)) {
      throw new TypeError(field + ' has an unexpected child: ' + child.tag + '.');
    }
    const position = allowed.indexOf(child.tag);
    if (position <= previous) {
      throw new TypeError(field + ' children are out of canonical order at ' + child.tag + '.');
    }
    previous = position;
    index.set(child.tag, child);
  }
  return index;
}
