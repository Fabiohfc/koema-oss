// Porta de apps/daemon/src/qa/deck-layout.ts: passe estático de QA do deck gerado da marca.
//
// O OD usa cheerio para consultar o HTML. A Koema não adiciona dependência: `parseHtml` abaixo monta
// uma árvore mínima (elementos, classes, texto) e as consultas usam só o que o OD usa — classe,
// descendente e texto. shortcut: parser tolerante sem as regras de inserção implícita do HTML5
// (o deck é gerado pelo próprio motor e é bem-formado); trocar por um parser HTML5 completo se o
// guard passar a validar HTML de terceiros.

const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr',
]);
const RAW_TEXT_ELEMENTS = new Set(['script', 'style', 'textarea', 'title']);

function element(name, attrs, parent) {
  return { name, attrs, parent, children: [] };
}

function parseAttrs(source) {
  const attrs = {};
  const re = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(source))) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return attrs;
}

// Árvore mínima equivalente ao que cheerio.load entrega para as consultas deste módulo.
function parseHtml(html) {
  const root = element('#root', {}, null);
  let current = root;
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) {
      current.children.push(html.slice(i));
      break;
    }
    if (lt > i) current.children.push(html.slice(i, lt));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const end = html.indexOf('>', lt);
      i = end < 0 ? html.length : end + 1;
      continue;
    }
    const close = /^<\/([a-zA-Z][^\s>]*)\s*>/.exec(html.slice(lt));
    if (close) {
      const name = close[1].toLowerCase();
      let node = current;
      while (node !== root && node.name !== name) node = node.parent;
      if (node !== root) current = node.parent;
      i = lt + close[0].length;
      continue;
    }
    const open = /^<([a-zA-Z][^\s\/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/.exec(html.slice(lt));
    if (!open) {
      current.children.push('<');
      i = lt + 1;
      continue;
    }
    const name = open[1].toLowerCase();
    const node = element(name, parseAttrs(open[2]), current);
    current.children.push(node);
    i = lt + open[0].length;
    if (RAW_TEXT_ELEMENTS.has(name)) {
      const end = html.toLowerCase().indexOf(`</${name}`, i);
      const stop = end < 0 ? html.length : end;
      node.children.push(html.slice(i, stop));
      const gt = end < 0 ? -1 : html.indexOf('>', end);
      i = gt < 0 ? html.length : gt + 1;
      continue;
    }
    if (!VOID_ELEMENTS.has(name) && !/\/\s*$/.test(open[2])) current = node;
  }
  return root;
}

function descendants(node, out = []) {
  for (const child of node.children) {
    if (typeof child === 'string') continue;
    out.push(child);
    descendants(child, out);
  }
  return out;
}

function hasClass(node, cls) {
  return parseClasses(node.attrs.class).includes(cls);
}

function byClass(node, cls) {
  return descendants(node).filter((n) => hasClass(n, cls));
}

function byTag(node, tag) {
  return descendants(node).filter((n) => n.name === tag);
}

function textOf(node) {
  return node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
}

/** Class names that truncate text to a fixed line count and therefore cut
 *  variable-length brand copy. They are safe on uniform card tiles but never
 *  on the headline / lede slots that carry the slide's primary message. */
const TRUNCATION_CLASSES = ['clamp-1', 'clamp-2', 'clamp-3'];

/** Headline / lede slots whose copy must never be silently truncated. */
const MESSAGE_SLOT_CLASSES = ['s-mega', 's-title', 's-lede'];

/**
 * Parse a rendered deck artifact and return layout-robustness findings.
 *
 * Deterministic and side-effect free. An empty (no-slide) document yields a
 * single `no-slides` error so a malformed deck cannot pass silently.
 */
// porta de apps/daemon/src/qa/deck-layout.ts:60
export function analyseDeckLayout(html) {
  const $ = parseHtml(html);
  const issues = [];

  const slideCount = byClass($, 'slide').length;
  if (slideCount === 0) {
    issues.push({
      code: 'no-slides',
      severity: 'error',
      message: 'Deck has no `.slide` sections — the document is not a renderable deck.',
    });
    return { issues, slideCount };
  }

  const styleText = byTag($, 'style').map(textOf).join('');
  const scriptText = byTag($, 'script').map(textOf).join('');

  // 1. The frame must be a *size* container so type can scale against the
  //    fixed height, not only the width.
  if (!/container-type:\s*size/.test(styleText)) {
    issues.push({
      code: 'frame-not-size-container',
      severity: 'error',
      message:
        'Slide frame is not a `container-type: size` container; height-aware scaling is unavailable '
        + 'so tall slides can overflow.',
    });
  }

  // 2. The shrink-to-fit runtime must be shipped (marker emitted by the deck
  //    script). Without it nothing keeps oversized content inside the frame.
  if (!scriptText.includes('od-deck-fit')) {
    issues.push({
      code: 'fit-runtime-missing',
      severity: 'error',
      message:
        'Shrink-to-fit runtime (`od-deck-fit`) is missing; slides taller than the frame would be clipped '
        + 'instead of scaled.',
    });
  }

  // 3. Every slide body must wrap its content in a `.f-fit` layer the runtime
  //    can scale. A body without one is unprotected.
  const unprotected = countBodiesWithoutFitLayer($);
  if (unprotected > 0) {
    issues.push({
      code: 'fit-layer-missing',
      severity: 'error',
      message: `${unprotected} slide ${plural(unprotected, 'body', 'bodies')} lack a \`.f-fit\` shrink-to-fit layer; `
        + 'their content is not protected from clipping.',
    });
  }

  // 4. No headline / lede slot may carry a fixed line-clamp truncation class —
  //    that silently cuts brand copy (the "problem paragraph cut mid-sentence"
  //    defect). The runtime fit replaces clamping.
  for (const selector of truncatedMessageSlots($)) {
    issues.push({
      code: 'headline-truncation',
      severity: 'error',
      message: `Message slot \`${selector}\` uses a line-clamp truncation class; headline/lede copy must scale to fit, `
        + 'not be cut.',
    });
  }

  // 5. A market funnel value label must not live inside the fixed-height
  //    `.track` pill, where a long label wraps and is clipped. It must sit in
  //    its own column (the `.val` element).
  if (funnelTracksCarryText($)) {
    issues.push({
      code: 'funnel-label-clipped',
      severity: 'error',
      message:
        'A funnel `.track` pill carries its value text inline; long labels wrap and clip. '
        + 'Render the value in a sibling `.val` element instead.',
    });
  }

  return { issues, slideCount };
}

/**
 * Throw when the deck has any blocking (`error`) layout issue. Used as a hard
 * guard in the brand-system rebuild so a clipping deck cannot be written.
 */
// porta de apps/daemon/src/qa/deck-layout.ts:140
export function assertDeckLayoutSafe(html) {
  const { issues } = analyseDeckLayout(html);
  const blocking = issues.filter((issue) => issue.severity === 'error');
  if (blocking.length === 0) return;
  const detail = blocking.map((issue) => `  - [${issue.code}] ${issue.message}`).join('\n');
  throw new Error(`Generated brand deck failed layout validation:\n${detail}`);
}

// porta de apps/daemon/src/qa/deck-layout.ts:150
function countBodiesWithoutFitLayer($) {
  let count = 0;
  for (const node of byClass($, 'f-body')) {
    if (byClass(node, 'f-fit').length === 0) count += 1;
  }
  return count;
}

// porta de apps/daemon/src/qa/deck-layout.ts:158
function truncatedMessageSlots($) {
  const found = [];
  for (const slot of MESSAGE_SLOT_CLASSES) {
    for (const node of byClass($, slot)) {
      const classes = parseClasses(node.attrs.class);
      if (classes.some((c) => TRUNCATION_CLASSES.includes(c))) {
        found.push(classes.join('.'));
      }
    }
  }
  return found;
}

// porta de apps/daemon/src/qa/deck-layout.ts:171
function funnelTracksCarryText($) {
  let clipped = false;
  for (const bar of byClass($, 's-bar')) {
    for (const node of byClass(bar, 'track')) {
      if (textOf(node).trim().length > 0) clipped = true;
    }
  }
  return clipped;
}

// porta de apps/daemon/src/qa/deck-layout.ts:179
function parseClasses(raw) {
  if (!raw) return [];
  return raw.split(/\s+/).filter(Boolean);
}

// porta de apps/daemon/src/qa/deck-layout.ts:184
function plural(n, singular, pluralForm) {
  return n === 1 ? singular : pluralForm;
}
