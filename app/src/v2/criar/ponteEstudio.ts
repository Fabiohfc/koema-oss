export const MANUAL_EDIT_DISCOVERY_SELECTOR =
  [
    'main, nav, section, article, aside, header, footer, div, h1, h2, h3, h4, h5, h6',
    'p, a, button, img, ul, ol, li, dl, dt, dd, table, thead, tbody, tfoot, tr, td',
    'th, caption, blockquote, figure, figcaption, label, summary, pre, code, strong',
    'em, b, i, small, mark, span',
  ].join(', ');
export const MANUAL_EDIT_SOURCE_PATH_ATTR = 'data-od-source-path';
// porta de apps/web/src/runtime/srcdoc.ts:1311-1325.
function annotateManualEditSourcePaths(html: string): string {
  if (typeof DOMParser === 'undefined') return html;
  try {
    // OD buildSrcdoc aplica annotateMissingOdIds antes dos source-paths.
    const withOdIds = annotateMissingManualEditOdIds(html);
    const parsed = new DOMParser().parseFromString(withOdIds, 'text/html');
    parsed.body.querySelectorAll(MANUAL_EDIT_DISCOVERY_SELECTOR).forEach((el) => {
      if (el.hasAttribute(MANUAL_EDIT_SOURCE_PATH_ATTR)) return;
      const parts: number[] = [];
      let node: Element | null = el;
      while (node && node !== parsed.body) {
        const parent: Element | null = node.parentElement;
        if (!parent) break;
        parts.unshift(Array.prototype.indexOf.call(parent.children, node));
        node = parent;
      }
      if (parts.length) {
        el.setAttribute(MANUAL_EDIT_SOURCE_PATH_ATTR, `path-${parts.join('-')}`);
      }
    });
    const doctype = parsed.doctype ? '<!doctype html>\n' : '';
    return `${doctype}${parsed.documentElement.outerHTML}`;
  } catch {
    return html;
  }
}

// porta de apps/web/src/runtime/srcdoc.ts:1350-1380.
function annotateMissingManualEditOdIds(html: string): string {
  if (typeof DOMParser === 'undefined') return html;
  try {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const selector = [
      'section', 'article', 'header', 'footer', 'nav', 'main', 'aside',
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'button', 'a', '[id]',
      'body > div[class]', 'body > div[id]',
      'section > div[class]', 'section > div[id]',
      'article > div[class]', 'article > div[id]',
      'main > div[class]', 'main > div[id]',
      'header > div[class]', 'header > div[id]',
      'footer > div[class]', 'footer > div[id]',
      'nav > div[class]', 'nav > div[id]',
      'aside > div[class]', 'aside > div[id]',
      '[id] > div[class]', '[id] > div[id]',
    ].join(', ');
    const skipTags = new Set([
      'script', 'style', 'template', 'noscript', 'iframe', 'object', 'embed',
    ]);
    let fallbackIndex = 0;
    parsed.body.querySelectorAll(selector).forEach((el) => {
      if (el.hasAttribute('data-od-id') || el.hasAttribute('data-screen-label')) return;
      const tag = el.tagName.toLowerCase();
      if (skipTags.has(tag)) return;
      const parts: number[] = [];
      let node: Element | null = el;
      while (node && node !== parsed.body) {
        const parent: Element | null = node.parentElement;
        if (!parent) break;
        parts.unshift(Array.prototype.indexOf.call(parent.children, node));
        node = parent;
      }
      const path = parts.length ? `path-${parts.join('-')}` : '';
      el.setAttribute('data-od-id', path || `od-${tag}-${fallbackIndex++}`);
    });
    const doctype = parsed.doctype ? '<!doctype html>\n' : '';
    return `${doctype}${parsed.documentElement.outerHTML}`;
  } catch {
    return html;
  }
}
export const MANUAL_EDIT_HOST_NODE_SELECTOR = [
  '[data-od-sandbox-shim]',
  '[data-od-deck-bridge]',
  '[data-od-comment-bridge]',
  '[data-od-edit-bridge]',
  '[data-od-comment-bridge-style]',
  '[data-od-edit-bridge-style]',
  '[data-od-deck-fix]',
].join(',');

export type ManualEditKind = 'text' | 'link' | 'image' | 'container';

// Porta de apps/web/src/components/FileViewer.tsx:17135.
export function buildSpeakerNotesSlideLabel(current: number, total: number): string {
  return `Slide ${current} / ${Math.max(total, 1)}`;
}

export function manualEditDomPathForElement(el: Element): string {
  const parts: number[] = [];
  let node: Element | null = el;
  while (node && node !== node.ownerDocument.body) {
    const parentEl: Element | null = node.parentElement;
    if (!parentEl) break;
    const children = Array.from(parentEl.children).filter((child) => !isManualEditHostNode(child));
    parts.unshift(children.indexOf(node));
    node = parentEl;
  }
  return parts.length ? `path-${parts.join('-')}` : '';
}

export function isManualEditHostNode(el: Element): boolean {
  return el.matches(MANUAL_EDIT_HOST_NODE_SELECTOR);
}

// porta de apps/web/src/edit-mode/bridge.ts:33.
export function manualEditStableIdForElement(el: Element): string {
  const explicit = el.getAttribute('data-od-id');
  if (explicit) return explicit;
  const generated =
    el.getAttribute(MANUAL_EDIT_SOURCE_PATH_ATTR)
    || el.getAttribute('data-od-runtime-id')
    || manualEditDomPathForElement(el);
  if (generated) el.setAttribute('data-od-runtime-id', generated);
  return generated || 'unknown';
}

export function isMeaningfulManualEditElement(el: Element, rect: Pick<DOMRect, 'width' | 'height'>): boolean {
  return isSourceMappableManualEditElement(el) && el.matches(MANUAL_EDIT_DISCOVERY_SELECTOR) && rect.width >= 4 && rect.height >= 4;
}

export function isSourceMappableManualEditElement(el: Element): boolean {
  if (isManualEditHostNode(el)) return false;
  return el.hasAttribute('data-od-id') || el.hasAttribute(MANUAL_EDIT_SOURCE_PATH_ATTR);
}

/**
 * A "text leaf" carries visible text and has NO element children, so a click
 * can drop a caret and the committed text round-trips through the source
 * patcher. This — not the tag name — is what makes a bare `<div>Title</div>`,
 * an `<li>`, a `<td>`, or an `<h4>` editable, exactly like a `<p>`.
 *
 * Elements with element children (even inline ones like `<strong>`/`<a>`) are
 * deliberately NOT text leaves. `applyManualEditPatch` can persist a flat
 * text edit through nested markup when exactly one descendant text node
 * carries the visible text (an icon `<span>` beside a label being the common
 * case), but it still refuses whenever that target is ambiguous — so
 * classifying every container as a text leaf would let the user type over
 * genuinely mixed inline content (e.g. `<p><strong>Nested</strong> copy</p>`)
 * and then fail to persist. Those stay containers (style-only) until caret
 * availability itself is worth broadening beyond this per-kind allowlist.
 */
export function manualEditElementIsTextLeaf(el: Element): boolean {
  const text = (el.textContent || '').trim();
  if (!text) return false;
  return el.children.length === 0;
}

/**
 * Classify what a click on an element should do in manual edit mode. `text`
 * and `link` drop a text caret (and still expose styles); `container` and
 * `image` only select for styling. An explicit `data-od-edit` attribute always
 * wins so authored markup can opt a node in or out.
 */
// porta de apps/web/src/edit-mode/bridge.ts:78.
export function manualEditKindForElement(el: Element): ManualEditKind {
  const explicit = el.getAttribute('data-od-edit');
  if (explicit) return explicit as ManualEditKind;
  const tag = el.tagName ? el.tagName.toLowerCase() : '';
  if (tag === 'a') return 'link';
  if (tag === 'img') return 'image';
  if (manualEditElementIsTextLeaf(el)) return 'text';
  return 'container';
}

// porta de apps/web/src/edit-mode/bridge.ts:88.
export function buildManualEditKeyboardGuard(): string {
  return `<script data-od-edit-keyboard-guard>(function(){
  window.__odEditGuard = window.__odEditGuard || { editingEl: null };
  function shouldBlock(){
    var el = window.__odEditGuard && window.__odEditGuard.editingEl;
    return el && el.isConnected;
  }
  function captureFromOptions(options){
    if (options == null) return false;
    if (typeof options === 'boolean') return options;
    return !!(options && options.capture);
  }
  function onceFromOptions(options){
    if (options == null) return false;
    if (typeof options === 'boolean') return false;
    return !!(options && options.once);
  }
  function signalFromOptions(options){
    if (options == null) return null;
    if (typeof options === 'boolean') return null;
    return (options && options.signal) || null;
  }
  function removeWrappedEntry(wrapped, handler){
    for (var i = wrapped.length - 1; i >= 0; i--) {
      if (wrapped[i].handler === handler) {
        wrapped.splice(i, 1);
        return;
      }
    }
  }
  function patchTarget(target){
    var originalAdd = target.addEventListener.bind(target);
    var originalRemove = target.removeEventListener.bind(target);
    var wrapped = []; // [{ original, handler, capture }] so removeEventListener can map back to the registered wrapper
    target.addEventListener = function(type, listener, options){
      if (type === 'keydown' && typeof listener === 'function') {
        var capture = captureFromOptions(options);
        for (var i = 0; i < wrapped.length; i++) {
          if (wrapped[i].original === listener && wrapped[i].capture === capture) return;
        }
        var once = onceFromOptions(options);
        var signal = signalFromOptions(options);
        if (signal && signal.aborted) {
          // Already aborted — browser will not register the listener; skip bookkeeping entirely
          return originalAdd(type, listener, options);
        }
        var handler = function(ev){
          if (once) removeWrappedEntry(wrapped, handler);
          if (shouldBlock() && (window.__odEditGuard.editingEl === ev.target || window.__odEditGuard.editingEl.contains(ev.target))) {
            return;
          }
          return listener.call(this, ev);
        };
        wrapped.push({ original: listener, handler: handler, capture: capture });
        if (signal) {
          signal.addEventListener('abort', function(){
            removeWrappedEntry(wrapped, handler);
          });
        }
        return originalAdd(type, handler, options);
      }
      return originalAdd(type, listener, options);
    };
    target.removeEventListener = function(type, listener, options){
      if (type === 'keydown' && typeof listener === 'function') {
        var capture = captureFromOptions(options);
        for (var i = wrapped.length - 1; i >= 0; i--) {
          var entry = wrapped[i];
          if (entry.original === listener && entry.capture === capture) {
            originalRemove(type, entry.handler, options);
            wrapped.splice(i, 1);
            return;
          }
        }
      }
      return originalRemove(type, listener, options);
    };
  }
  patchTarget(document);
  patchTarget(window);
})();</script>`;
}

// OD128 · porta de apps/web/src/edit-mode/bridge.ts:171.
export function buildOpenDesignManualEditBridge(enabled: boolean): string {
  return `<script data-od-edit-bridge>(function(){
  var enabled = ${JSON.stringify(enabled)};
  var discoverySelector = ${JSON.stringify(MANUAL_EDIT_DISCOVERY_SELECTOR)};
  var hostNodeSelector = ${JSON.stringify(MANUAL_EDIT_HOST_NODE_SELECTOR)};
  var sourcePathAttr = ${JSON.stringify(MANUAL_EDIT_SOURCE_PATH_ATTR)};
  var styleProps = [
    'fontFamily', 'fontSize', 'fontWeight', 'color', 'textAlign', 'lineHeight',
    'letterSpacing', 'width', 'height', 'minHeight', 'gap', 'flexDirection',
    'justifyContent', 'alignItems', 'backgroundColor', 'opacity', 'padding',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'margin',
    'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'border',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'borderStyle', 'borderColor', 'borderRadius', 'transform', 'display'
  ];
  function isHostNode(el){
    return !!(el && el.matches && el.matches(hostNodeSelector));
  }
  function domPath(el){
    var parts = [];
    var node = el;
    while (node && node !== document.body) {
      var parent = node.parentElement;
      if (!parent) break;
      var children = Array.prototype.slice.call(parent.children).filter(function(child){ return !isHostNode(child); });
      parts.unshift(children.indexOf(node));
      node = parent;
    }
    return parts.length ? 'path-' + parts.join('-') : '';
  }
  function stableId(el){
    var explicit = el.getAttribute('data-od-id');
    if (explicit) return explicit;
    var generated = el.getAttribute(sourcePathAttr) || el.getAttribute('data-od-runtime-id') || domPath(el);
    if (generated) el.setAttribute('data-od-runtime-id', generated);
    return generated || 'unknown';
  }
  function isSourceMappable(el){
    if (!el || !el.hasAttribute || isHostNode(el)) return false;
    return !!(el.hasAttribute('data-od-id') || el.hasAttribute(sourcePathAttr));
  }
  function markBrandKitTarget(el, id, kind, label){
    if (!el || !el.setAttribute || isHostNode(el)) return;
    if (!el.hasAttribute('data-od-id')) el.setAttribute('data-od-id', id);
    if (kind && !el.hasAttribute('data-od-edit')) el.setAttribute('data-od-edit', kind);
    if (label && !el.hasAttribute('data-od-label')) el.setAttribute('data-od-label', label);
  }
  function markBrandKitOne(selector, id, kind, label){
    markBrandKitTarget(document.querySelector(selector), id, kind, label);
  }
  function annotateBrandKitRuntimeTargets(){
    if (!document.getElementById('od-brand-payload')) return;
    markBrandKitOne('.kit-head', 'brand-header', 'container', 'Brand header');
    markBrandKitOne('.kit-title', 'brand-name', 'text');
    markBrandKitOne('.kit-tagline', 'brand-tagline', 'text');
    markBrandKitOne('.kit-source', 'brand-source', 'link');
    markBrandKitOne('.head-actions', 'brand-header-actions', 'container');
    markBrandKitOne('.logo-empty', 'brand-logo-empty', 'container', 'Logo empty state');
    markBrandKitOne('.logo-stage', 'brand-logo-stage', 'container', 'Logo stage');
    markBrandKitOne('#logo-img', 'brand-logo-img', 'image');
    markBrandKitOne('.logo-notes', 'brand-logo-notes', 'text');
    Array.prototype.forEach.call(document.querySelectorAll('.logo-thumb'), function(el, i){ markBrandKitTarget(el, 'brand-logo-thumb-' + i, 'image'); });
    markBrandKitOne('.fonts', 'brand-fonts', 'container');
    Array.prototype.forEach.call(document.querySelectorAll('.font-tile'), function(el, i){
      markBrandKitTarget(el, 'brand-font-tile-' + i, 'container');
      markBrandKitTarget(el.querySelector('.ag'), 'brand-font-sample-' + i, 'text');
      markBrandKitTarget(el.querySelector('.ft-name'), 'brand-font-name-' + i, 'text');
      markBrandKitTarget(el.querySelector('.ft-role'), 'brand-font-role-' + i, 'text');
    });
    markBrandKitOne('.kit-hero', 'brand-hero-image', 'container');
    markBrandKitOne('.kit-hero img', 'brand-hero-img', 'image');
    Array.prototype.forEach.call(document.querySelectorAll('.type-row'), function(el, i){
      markBrandKitTarget(el, 'brand-type-' + i, 'container');
      markBrandKitTarget(el.querySelector('.type-label'), 'brand-type-label-' + i, 'text');
      markBrandKitTarget(el.querySelector('.type-font'), 'brand-type-font-' + i, 'text');
      markBrandKitTarget(el.querySelector('.type-sample'), 'brand-type-sample-' + i, 'text');
    });
    markBrandKitOne('.palette', 'brand-palette', 'container');
    Array.prototype.forEach.call(document.querySelectorAll('.swatch'), function(el, i){
      markBrandKitTarget(el, 'brand-color-' + i, 'container');
      markBrandKitTarget(el.querySelector('.hex'), 'brand-color-hex-' + i, 'text');
      markBrandKitTarget(el.querySelector('.swatch-name'), 'brand-color-name-' + i, 'text');
      markBrandKitTarget(el.querySelector('.swatch-role'), 'brand-color-role-' + i, 'text');
      markBrandKitTarget(el.querySelector('.swatch-usage'), 'brand-color-usage-' + i, 'text');
    });
    markBrandKitOne('.voice-tone', 'brand-voice-tone', 'text');
    markBrandKitOne('.vocab .use .v', 'brand-voice-vocab-use', 'text');
    markBrandKitOne('.vocab .avoid .v', 'brand-voice-vocab-avoid', 'text');
    Array.prototype.forEach.call(
      document.querySelectorAll('.chips .chip'),
      function(el, i){ markBrandKitTarget(el, 'brand-voice-adjective-' + i, 'text'); }
    );
    Array.prototype.forEach.call(
      document.querySelectorAll('.pillars li span:last-child'),
      function(el, i){ markBrandKitTarget(el, 'brand-voice-pillar-' + i, 'text'); }
    );
    markBrandKitOne('.imagery', 'brand-imagery-card', 'container');
    markBrandKitOne('.imagery p:first-child', 'brand-imagery-style', 'text');
    markBrandKitOne('.gallery', 'brand-images-section', 'container');
    Array.prototype.forEach.call(document.querySelectorAll('.shot'), function(el, i){
      markBrandKitTarget(el, 'brand-image-' + i, 'container');
      markBrandKitTarget(el.querySelector('img'), 'brand-image-img-' + i, 'image');
      markBrandKitTarget(el.querySelector('.shot-cap'), 'brand-image-caption-' + i, 'text');
      markBrandKitTarget(el.querySelector('.shot-kind'), 'brand-image-kind-' + i, 'text');
    });
    markBrandKitOne('.ds-frame-wrap', 'brand-system-section', 'container');
    markBrandKitOne('.assets', 'brand-assets-section', 'container');
    Array.prototype.forEach.call(document.querySelectorAll('.asset'), function(el, i){
      markBrandKitTarget(el, 'brand-asset-' + i, 'container');
      markBrandKitTarget(el.querySelector('.asset-name'), 'brand-asset-name-' + i, 'text');
      markBrandKitTarget(el.querySelector('.asset-desc'), 'brand-asset-desc-' + i, 'text');
    });
  }
  function isDiscoveryTarget(el){
    return !!(el && el.matches && el.matches(discoverySelector));
  }
  function isTextLeaf(el){
    var text = (el.textContent || '').trim();
    if (!text) return false;
    return el.children.length === 0;
  }
  function inferKind(el){
    var explicit = el.getAttribute('data-od-edit');
    if (explicit) return explicit;
    var tag = el.tagName ? el.tagName.toLowerCase() : '';
    if (tag === 'a') return 'link';
    if (tag === 'img') return 'image';
    if (isTextLeaf(el)) return 'text';
    return 'container';
  }
  function labelFor(el, id, kind){
    var explicit = el.getAttribute('data-od-label');
    if (explicit) return explicit;
    var tag = el.tagName ? el.tagName.toLowerCase() : 'element';
    var text = (el.textContent || '').replace(/\\s+/g, ' ').trim();
    if (text) return text.slice(0, 42);
    if (kind === 'image') return el.getAttribute('alt') || id;
    return tag + ' #' + id;
  }
  function attrsFor(el){
    var attrs = {};
    for (var i = 0; i < el.attributes.length; i++) {
      var attr = el.attributes[i];
      if (!attr || attr.name.indexOf('data-od-runtime') === 0 || attr.name === 'data-od-edit-selected') continue;
      attrs[attr.name] = attr.value;
    }
    return attrs;
  }
  function stylesFor(el){
    var computed = window.getComputedStyle(el);
    var styles = {};
    styleProps.forEach(function(prop){ styles[prop] = el.style[prop] || computed[prop] || ''; });
    return styles;
  }
  function rectFor(el){
    if (!el || !el.getBoundingClientRect) return null;
    var rect = el.getBoundingClientRect();
    return {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height)
    };
  }
  function computedSummaryFor(el){
    var computed = window.getComputedStyle(el);
    return {
      display: computed.display || '',
      position: computed.position || '',
      fontFamily: computed.fontFamily || '',
      fontSize: computed.fontSize || '',
      fontWeight: computed.fontWeight || '',
      lineHeight: computed.lineHeight || '',
      letterSpacing: computed.letterSpacing || '',
      color: computed.color || '',
      backgroundColor: computed.backgroundColor || '',
      borderColor: computed.borderColor || '',
      borderRadius: computed.borderRadius || '',
      padding: computed.padding || '',
      margin: computed.margin || ''
    };
  }
  function siblingRectsFor(el){
    var parent = el && el.parentElement;
    if (!parent) return [];
    return Array.prototype.slice.call(parent.children)
      .filter(function(child){ return child !== el && !isHostNode(child); })
      .map(rectFor)
      .filter(Boolean)
      .slice(0, 24);
  }
  function alignmentGuidesFor(rect, parentRect){
    var guides = [];
    if (!rect) return guides;
    guides.push({ orientation: 'vertical', position: rect.x, label: 'left' });
    guides.push({ orientation: 'vertical', position: rect.x + Math.round(rect.width / 2), label: 'center' });
    guides.push({ orientation: 'vertical', position: rect.x + rect.width, label: 'right' });
    guides.push({ orientation: 'horizontal', position: rect.y, label: 'top' });
    guides.push({ orientation: 'horizontal', position: rect.y + Math.round(rect.height / 2), label: 'middle' });
    guides.push({ orientation: 'horizontal', position: rect.y + rect.height, label: 'bottom' });
    if (parentRect) {
      guides.push({ orientation: 'vertical', position: parentRect.x + Math.round(parentRect.width / 2), label: 'parent center' });
      guides.push({ orientation: 'horizontal', position: parentRect.y + Math.round(parentRect.height / 2), label: 'parent middle' });
    }
    return guides;
  }
  function measurementsFor(rect, parentRect, siblings){
    var measurements = [];
    if (!rect || !parentRect) return measurements;
    measurements.push({
      label: 'left',
      value: Math.max(0, Math.round(rect.x - parentRect.x)),
      orientation: 'horizontal',
      from: parentRect,
      to: rect
    });
    measurements.push({
      label: 'top',
      value: Math.max(0, Math.round(rect.y - parentRect.y)),
      orientation: 'vertical',
      from: parentRect,
      to: rect
    });
    measurements.push({
      label: 'right',
      value: Math.max(0, Math.round(parentRect.x + parentRect.width - rect.x - rect.width)),
      orientation: 'horizontal',
      from: rect,
      to: parentRect
    });
    measurements.push({
      label: 'bottom',
      value: Math.max(0, Math.round(parentRect.y + parentRect.height - rect.y - rect.height)),
      orientation: 'vertical',
      from: rect,
      to: parentRect
    });
    var nearest = (siblings || [])
      .map(function(sibling){
        var horizontalGap = sibling.x >= rect.x + rect.width
          ? sibling.x - rect.x - rect.width
          : rect.x >= sibling.x + sibling.width
            ? rect.x - sibling.x - sibling.width
            : null;
        var verticalGap = sibling.y >= rect.y + rect.height
          ? sibling.y - rect.y - rect.height
          : rect.y >= sibling.y + sibling.height
            ? rect.y - sibling.y - sibling.height
            : null;
        var gap = horizontalGap !== null ? horizontalGap : verticalGap;
        return gap === null ? null : { sibling: sibling, gap: Math.round(gap), orientation: horizontalGap !== null ? 'horizontal' : 'vertical' };
      })
      .filter(Boolean)
      .sort(function(a, b){ return a.gap - b.gap; })[0];
    if (nearest) {
      measurements.push({
        label: 'nearest',
        value: Math.max(0, nearest.gap),
        orientation: nearest.orientation,
        from: rect,
        to: nearest.sibling
      });
    }
    return measurements;
  }
  function isLayoutContainer(el){
    var display = window.getComputedStyle(el).display || '';
    if (display.indexOf('flex') >= 0 || display.indexOf('grid') >= 0) return true;
    return hasOwnDisplayHiddenState(el) && inferKind(el) === 'container';
  }
  function hasOwnDisplayHiddenState(el){
    var computed = window.getComputedStyle(el);
    return computed.display === 'none' || el.hasAttribute('hidden');
  }
  function hasHiddenAncestorDisplayState(el){
    var node = el;
    while (node && node !== document.documentElement) {
      if (hasOwnDisplayHiddenState(node)) return true;
      node = node.parentElement;
    }
    return false;
  }
  function isHiddenTarget(el, rect){
    var targetVisibility = window.getComputedStyle(el).visibility;
    if (targetVisibility === 'hidden' || targetVisibility === 'collapse') return true;
    return hasHiddenAncestorDisplayState(el);
  }
  function targetFrom(el, includeOuterHtml){
    var rect = el.getBoundingClientRect();
    var ownRect = rectFor(el);
    var parentRect = rectFor(el.parentElement);
    var siblingRects = siblingRectsFor(el);
    var kind = inferKind(el);
    var id = stableId(el);
    var hidden = isHiddenTarget(el, rect);
    var fields = {};
    if (kind === 'link') {
      fields.text = (el.textContent || '').trim();
      fields.href = el.getAttribute('href') || '';
    } else if (kind === 'image') {
      fields.src = el.getAttribute('src') || '';
      fields.alt = el.getAttribute('alt') || '';
    } else {
      fields.text = (el.textContent || '').trim();
    }
    return {
      id: id,
      kind: kind,
      label: labelFor(el, id, kind),
      tagName: el.tagName ? el.tagName.toLowerCase() : 'element',
      className: typeof el.className === 'string' ? el.className : '',
      text: (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 180),
      rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
      fields: fields,
      attributes: attrsFor(el),
      styles: stylesFor(el),
      computedSummary: computedSummaryFor(el),
      parentRect: parentRect,
      siblingRects: siblingRects,
      measurements: measurementsFor(ownRect, parentRect, siblingRects),
      alignmentGuides: alignmentGuidesFor(ownRect, parentRect),
      isLayoutContainer: isLayoutContainer(el),
      isHidden: hidden,
      outerHtml: includeOuterHtml
        ? (el.outerHTML || '')
          .replace(/\\sdata-od-runtime-id="[^"]*"/g, '')
          .replace(/\\sdata-od-source-path="[^"]*"/g, '')
          .replace(/\\sdata-od-id="path-[^"]*"/g, '')
          .replace(/\\sdata-od-edit-selected="[^"]*"/g, '')
        : ''
    };
  }
  function allTargets(){
    annotateBrandKitRuntimeTargets();
    var nodes = document.body ? document.body.querySelectorAll(discoverySelector) : [];
    var targets = [];
    for (var i = 0; i < nodes.length; i++) {
      var rect = nodes[i].getBoundingClientRect();
      if (!isSourceMappable(nodes[i])) continue;
      if (!isHiddenTarget(nodes[i], rect) && (rect.width < 4 || rect.height < 4)) continue;
      targets.push(targetFrom(nodes[i], false));
    }
    return targets;
  }
  function postTargets(){
    if (!enabled) return;
    window.parent.postMessage({ type: 'od-edit-targets', targets: allTargets() }, '*');
  }
  var lastHoverId = null;
  var lastHoverEl = null;
  // Hover-guides memory: which element's guides were rendered last and when
  // the hover was cleared. Survives od-edit-hover-reset so the host can ask
  // for the guides back (od-edit-guides-restore) right before a capture —
  // reaching a toolbar button always clears the live hover first.
  var guidesMemoryEl = null;
  var guidesMemoryId = null;
  var guidesMemoryClearedAt = 0;
  var guidesEnabled = true;
  var selectedTargetId = null;
  // Free drag-to-reposition state. pointerdown records a pending drag; once the
  // pointer moves past DRAG_THRESHOLD it becomes an active drag that writes an
  // inline translate() the same way the inspector writes any style, so the
  // panel's Save persists it. justDragged suppresses the click that follows a
  // drag (so the drop doesn't also select / enter text-edit).
  var DRAG_THRESHOLD = 4;
  var dragPending = null;
  var justDragged = false;
  function readTranslateBase(el){
    // Split the element's existing inline transform into a non-translate
    // prefix (rotate/scale/etc. we preserve) and the translate() we manage.
    var raw = (el.style && el.style.transform) || '';
    var base = { prefix: '', tx: 0, ty: 0 };
    var m = raw.match(/translate\\(\\s*(-?[\\d.]+)px\\s*,\\s*(-?[\\d.]+)px\\s*\\)/);
    if (m) {
      base.tx = parseFloat(m[1]) || 0;
      base.ty = parseFloat(m[2]) || 0;
      base.prefix = raw.replace(m[0], '').replace(/\\s+/g, ' ').trim();
    } else if (raw && raw !== 'none') {
      base.prefix = raw.trim();
    }
    return base;
  }
  function composeTransform(prefix, tx, ty){
    var t = 'translate(' + Math.round(tx) + 'px, ' + Math.round(ty) + 'px)';
    return prefix ? (prefix + ' ' + t) : t;
  }
  function clearHoverTracking(){
    if (lastHoverEl) guidesMemoryClearedAt = Date.now();
    lastHoverId = null;
    lastHoverEl = null;
  }
  function ensureGuidesLayer(){
    var layer = document.querySelector('[data-od-edit-guides-layer]');
    if (layer) return layer;
    layer = document.createElement('div');
    layer.setAttribute('data-od-edit-guides-layer', 'true');
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
    return layer;
  }
  function clearGuidesLayer(){
    var layer = document.querySelector('[data-od-edit-guides-layer]');
    if (layer) layer.replaceChildren();
  }
  function addGuideNode(layer, className, style, text){
    var node = document.createElement('div');
    node.className = className;
    Object.keys(style || {}).forEach(function(key){ node.style[key] = style[key]; });
    if (text) node.textContent = text;
    layer.appendChild(node);
  }
  function renderBox(layer, target, mode){
    if (!target || !target.rect) return;
    var rect = target.rect;
    addGuideNode(layer, 'od-edit-guide-box od-edit-guide-box-' + mode, {
      left: rect.x + 'px',
      top: rect.y + 'px',
      width: rect.width + 'px',
      height: rect.height + 'px'
    });
  }
  function renderSelectedChrome(layer, target){
    if (!target || !target.rect) return;
    renderBox(layer, target, 'selected');
    var rect = target.rect;
    var points = [
      [rect.x, rect.y],
      [rect.x + rect.width / 2, rect.y],
      [rect.x + rect.width, rect.y],
      [rect.x, rect.y + rect.height / 2],
      [rect.x + rect.width, rect.y + rect.height / 2],
      [rect.x, rect.y + rect.height],
      [rect.x + rect.width / 2, rect.y + rect.height],
      [rect.x + rect.width, rect.y + rect.height]
    ];
    for (var i = 0; i < points.length; i++) {
      addGuideNode(layer, 'od-edit-guide-handle', {
        left: Math.round(points[i][0]) + 'px',
        top: Math.round(points[i][1]) + 'px'
      });
    }
  }
  function renderSelectedChromeForCurrent(){
    if (!enabled || !guidesEnabled || !selectedTargetId) {
      clearGuidesLayer();
      return;
    }
    var selectedEl = findById(selectedTargetId);
    if (!selectedEl) {
      clearGuidesLayer();
      return;
    }
    var layer = ensureGuidesLayer();
    layer.replaceChildren();
    renderSelectedChrome(layer, targetFrom(selectedEl, false));
  }
  function rectCenter(rect){
    return {
      x: Math.round(rect.x + rect.width / 2),
      y: Math.round(rect.y + rect.height / 2)
    };
  }
  function addRelationMeasurement(layer, selectedRect, hoverRect){
    var selectedCenter = rectCenter(selectedRect);
    var hoverCenter = rectCenter(hoverRect);
    var horizontalGap = null;
    var verticalGap = null;
    if (hoverRect.x >= selectedRect.x + selectedRect.width) {
      horizontalGap = {
        value: Math.round(hoverRect.x - selectedRect.x - selectedRect.width),
        x1: selectedRect.x + selectedRect.width,
        x2: hoverRect.x,
        y: hoverCenter.y
      };
    } else if (selectedRect.x >= hoverRect.x + hoverRect.width) {
      horizontalGap = {
        value: Math.round(selectedRect.x - hoverRect.x - hoverRect.width),
        x1: hoverRect.x + hoverRect.width,
        x2: selectedRect.x,
        y: hoverCenter.y
      };
    }
    if (hoverRect.y >= selectedRect.y + selectedRect.height) {
      verticalGap = {
        value: Math.round(hoverRect.y - selectedRect.y - selectedRect.height),
        y1: selectedRect.y + selectedRect.height,
        y2: hoverRect.y,
        x: hoverCenter.x
      };
    } else if (selectedRect.y >= hoverRect.y + hoverRect.height) {
      verticalGap = {
        value: Math.round(selectedRect.y - hoverRect.y - hoverRect.height),
        y1: hoverRect.y + hoverRect.height,
        y2: selectedRect.y,
        x: hoverCenter.x
      };
    }
    var chosen = horizontalGap && (!verticalGap || horizontalGap.value <= verticalGap.value)
      ? { orientation: 'horizontal', gap: horizontalGap }
      : verticalGap
        ? { orientation: 'vertical', gap: verticalGap }
        : null;
    if (!chosen) {
      return;
    }
    if (chosen.orientation === 'horizontal') {
      var hg = chosen.gap;
      addGuideNode(layer, 'od-edit-guide-line od-edit-guide-line-h od-edit-guide-line-distance', {
        left: Math.min(hg.x1, hg.x2) + 'px',
        top: hg.y + 'px',
        width: Math.abs(hg.x2 - hg.x1) + 'px'
      });
      addGuideNode(layer, 'od-edit-guide-measure', {
        left: Math.max(6, Math.min(window.innerWidth - 72, Math.min(hg.x1, hg.x2) + Math.abs(hg.x2 - hg.x1) / 2 - 18)) + 'px',
        top: Math.max(6, Math.min(window.innerHeight - 24, hg.y + 8)) + 'px'
      }, hg.value + 'px');
    } else {
      var vg = chosen.gap;
      addGuideNode(layer, 'od-edit-guide-line od-edit-guide-line-v od-edit-guide-line-distance', {
        left: vg.x + 'px',
        top: Math.min(vg.y1, vg.y2) + 'px',
        height: Math.abs(vg.y2 - vg.y1) + 'px'
      });
      addGuideNode(layer, 'od-edit-guide-measure', {
        left: Math.max(6, Math.min(window.innerWidth - 72, vg.x + 8)) + 'px',
        top: Math.max(6, Math.min(window.innerHeight - 24, Math.min(vg.y1, vg.y2) + Math.abs(vg.y2 - vg.y1) / 2 - 10)) + 'px'
      }, vg.value + 'px');
    }
  }
  function renderReferenceGuides(layer, rect){
    [rect.x, rect.x + rect.width].forEach(function(x){
      addGuideNode(layer, 'od-edit-guide-line od-edit-guide-line-v od-edit-guide-line-reference', {
        left: x + 'px',
        top: '0px',
        height: window.innerHeight + 'px'
      });
    });
    [rect.y, rect.y + rect.height].forEach(function(y){
      addGuideNode(layer, 'od-edit-guide-line od-edit-guide-line-h od-edit-guide-line-reference', {
        left: '0px',
        top: y + 'px',
        width: window.innerWidth + 'px'
      });
    });
  }
  function renderHoverRelation(hoverTarget){
    if (!enabled || !guidesEnabled || !hoverTarget || !hoverTarget.rect) {
      clearGuidesLayer();
      return;
    }
    var selectedEl = selectedTargetId ? findById(selectedTargetId) : null;
    if (selectedEl && stableId(selectedEl) === hoverTarget.id) {
      // Hovering the selected element itself: the selection outline already
      // marks it, and self-relative guides would only double-draw.
      renderSelectedChromeForCurrent();
      return;
    }
    var layer = ensureGuidesLayer();
    layer.replaceChildren();
    renderReferenceGuides(layer, hoverTarget.rect);
    if (selectedEl) {
      renderSelectedChrome(layer, targetFrom(selectedEl, false));
    }
    renderBox(layer, hoverTarget, 'hover');
    if (selectedEl) {
      addRelationMeasurement(layer, targetFrom(selectedEl, false).rect, hoverTarget.rect);
    }
  }
  function postHoverTarget(el){
    if (!enabled || !el) return;
    var id = stableId(el);
    if (id === lastHoverId) return;
    lastHoverId = id;
    lastHoverEl = el;
    guidesMemoryEl = el;
    guidesMemoryId = id;
    var target = targetFrom(el, true);
    renderHoverRelation(target);
    window.parent.postMessage({ type: 'od-edit-hover', target: target }, '*');
    window.parent.postMessage({ type: 'od-edit-inspect-hover', target: target }, '*');
  }
  function renderHoverRelationOnly(el){
    if (!enabled || !el) return;
    var id = stableId(el);
    if (id === lastHoverId) return;
    lastHoverId = id;
    lastHoverEl = el;
    guidesMemoryEl = el;
    guidesMemoryId = id;
    renderHoverRelation(targetFrom(el, false));
  }
  function clearSelectedTarget(){
    var selected = document.querySelectorAll('[data-od-edit-selected]');
    for (var i = 0; i < selected.length; i++) selected[i].removeAttribute('data-od-edit-selected');
  }
  function setSelectedTarget(id){
    clearSelectedTarget();
    selectedTargetId = id || null;
    if (!id) return;
    var el = findById(id);
    if (el) el.setAttribute('data-od-edit-selected', 'true');
    renderSelectedChromeForCurrent();
  }
  function closestTarget(event){
    annotateBrandKitRuntimeTargets();
    var el = event.target;
    while (el && el !== document.documentElement) {
      if (el !== document.body && el !== document.documentElement && isSourceMappable(el) && isDiscoveryTarget(el)) {
        return el;
      }
      el = el.parentElement;
    }
    return null;
  }
  function caretRangeFromClick(clickEvent){
    try {
      if (document.caretPositionFromPoint) {
        var position = document.caretPositionFromPoint(clickEvent.clientX, clickEvent.clientY);
        if (!position) return null;
        var positionRange = document.createRange();
        positionRange.setStart(position.offsetNode, position.offset);
        positionRange.collapse(true);
        return positionRange;
      }
      if (document.caretRangeFromPoint) {
        return document.caretRangeFromPoint(clickEvent.clientX, clickEvent.clientY);
      }
    } catch (e) {}
    return null;
  }
  function placeCaretFromClick(clickEvent, el){
    var range = caretRangeFromClick(clickEvent);
    if (!range) {
      range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
    }
    try {
      var sel = window.getSelection();
      if (!sel) return;
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) {}
  }
  var guard = window.__odEditGuard || null;
  // A single in-flight inline text edit. The session is deliberately NOT tied
  // to iframe blur: moving the pointer to the host's floating inspector blurs
  // the iframe, and committing/ending on blur is exactly the #3646 focus-loss
  // bug. The session ends only on an explicit action — Enter, Escape, picking
  // another target, clicking empty background, leaving edit mode, or an
  // od-edit-text-finish message from the host.
  var activeTextEdit = null;
  function postTextSession(el, active, extra){
    if (!el) return;
    window.parent.postMessage(Object.assign({
      type: 'od-edit-text-session',
      id: stableId(el),
      active: !!active
    }, extra || {}), '*');
  }
  function finishActiveTextEdit(commit){
    if (!activeTextEdit) return false;
    var session = activeTextEdit;
    activeTextEdit = null;
    var el = session.el;
    el.removeAttribute('contenteditable');
    el.removeAttribute('data-od-editing');
    el.removeEventListener('keydown', session.onKey);
    if (guard) guard.editingEl = null;
    var value = (el.textContent || '').trim();
    var changed = value !== session.originalText.trim();
    if (commit && changed) {
      window.parent.postMessage({
        type: 'od-edit-text-commit',
        id: stableId(el),
        value: value
      }, '*');
      window.parent.postMessage({
        type: 'od-edit-source-patch',
        patch: { kind: 'set-text', id: stableId(el), value: value }
      }, '*');
    } else if (!commit) {
      el.textContent = session.originalText;
    }
    postTextSession(el, false, { committed: !!commit, changed: changed });
    return true;
  }
  function makeEditable(el, clickEvent){
    if (!el) return;
    if (activeTextEdit && activeTextEdit.el === el) {
      placeCaretFromClick(clickEvent, el);
      return;
    }
    if (activeTextEdit) finishActiveTextEdit(true);
    if (el.getAttribute('contenteditable') === 'true') return;
    var originalText = el.textContent || '';
    clearSelectedTarget();
    el.setAttribute('contenteditable', 'plaintext-only');
    el.setAttribute('data-od-editing', 'true');
    if (guard) guard.editingEl = el;
    try { el.focus(); } catch (e) {}
    placeCaretFromClick(clickEvent, el);
    function onKey(ev){
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        finishActiveTextEdit(true);
      }
      if (ev.key === 'Escape') {
        ev.preventDefault();
        finishActiveTextEdit(false);
      }
    }
    activeTextEdit = { el: el, originalText: originalText, onKey: onKey };
    el.addEventListener('keydown', onKey);
    postTextSession(el, true);
  }
  function camelToKebab(name){ return String(name).replace(/[A-Z]/g, function(m){ return '-' + m.toLowerCase(); }); }
  function cssEscapeId(value){ if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(value); return String(value).replace(/"/g, '\\\\"'); }
  function findById(id){
    if (!id) return null;
    if (id === '__body__') return document.body;
    var el = document.querySelector('[data-od-id="' + cssEscapeId(id) + '"]')
          || document.querySelector('[data-od-runtime-id="' + cssEscapeId(id) + '"]')
          || document.querySelector('[' + sourcePathAttr + '="' + cssEscapeId(id) + '"]');
    if (el) return el;
    if (typeof id === 'string' && id.indexOf('path-') === 0) {
      var parts = id.slice('path-'.length).split('-').map(function(s){ return Number(s); });
      var node = document.body;
      for (var i = 0; i < parts.length; i++) {
        if (!node) return null;
        var idx = parts[i];
        if (!Number.isInteger(idx) || idx < 0) return null;
        var children = Array.prototype.slice.call(node.children).filter(function(c){ return !isHostNode(c); });
        node = children[idx] || null;
      }
      return node;
    }
    return null;
  }
  function applyPreviewStyles(id, styles, version){
    var el = findById(id);
    if (!el) {
      window.parent.postMessage({
        type: 'od-edit-preview-style-applied', id: id || '',
        version: Number(version) || 0, ok: false, error: 'Target not found'
      }, '*');
      return;
    }
    var keys = Object.keys(styles || {});
    try {
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var value = styles[key];
        var cssName = camelToKebab(key);
        if (typeof value !== 'string' || value.trim() === '') el.style.removeProperty(cssName);
        else el.style.setProperty(cssName, value.trim());
      }
      window.parent.postMessage({
        type: 'od-edit-preview-style-applied', id: id,
        version: Number(version) || 0, ok: true
      }, '*');
      // Adapta apps/web/src/edit-mode/bridge.ts:886-903 ao salvamento versionado do Estúdio.
      window.parent.postMessage({
        type: 'od-edit-source-patch',
        patch: { kind: 'set-style', id: id, styles: styles || {} }
      }, '*');
    } catch (e) {
      window.parent.postMessage({
        type: 'od-edit-preview-style-applied', id: id,
        version: Number(version) || 0, ok: false,
        error: e && e.message ? String(e.message) : 'Could not apply preview styles'
      }, '*');
    }
  }
  window.addEventListener('message', function(ev){
    if (!ev.data) return;
    if (ev.data.type === 'od-edit-mode') {
      enabled = !!ev.data.enabled;
      document.documentElement.toggleAttribute('data-od-edit-mode', enabled);
      if (!enabled) {
        // Leaving edit mode commits the pending inline edit rather than
        // dropping it (the #3647 exit-path regression).
        finishActiveTextEdit(true);
        clearSelectedTarget();
        clearGuidesLayer();
        // Re-entering Edit must treat the first pointerover as fresh. Keeping
        // lastHoverId here made the same element look deduplicated forever
        // after an exit -> enter cycle, so its green guides never came back.
        clearHoverTracking();
        guidesMemoryEl = null;
        guidesMemoryId = null;
        guidesMemoryClearedAt = 0;
      }
      if (enabled) setTimeout(postTargets, 0);
      return;
    }
    if (ev.data.type === 'od-edit-selected-target') {
      setSelectedTarget(ev.data.id || null);
      if (!ev.data.id) clearGuidesLayer();
      else {
        renderSelectedChromeForCurrent();
      }
      return;
    }
    if (ev.data.type === 'od-edit-guides-mode') {
      guidesEnabled = ev.data.enabled !== false;
      if (!guidesEnabled) clearGuidesLayer();
      return;
    }
    if (ev.data.type === 'od-edit-capture-chrome') {
      document.documentElement.toggleAttribute('data-od-hide-edit-chrome', !!ev.data.hidden);
      return;
    }
    if (ev.data.type === 'od-edit-hover-reset') {
      // Host signals the cursor truly left the canvas, so the next pointerover
      // re-announces the hovered element (defeats the per-element dedupe) and
      // any hover guides stop lingering over the preview.
      clearHoverTracking();
      renderSelectedChromeForCurrent();
      return;
    }
    if (ev.data.type === 'od-edit-guides-restore') {
      // Re-renders the hover guides the user was looking at before the cursor
      // left the canvas (e.g. to reach a toolbar button) so a capture can
      // include them. Deliberately does NOT touch lastHoverEl and does NOT
      // post od-edit-hover: the host hover affordance stays dismissed and the
      // next od-edit-hover-reset cleanly clears the restored guides.
      var maxAge = Number(ev.data.maxAgeMs) || 0;
      var restored = false;
      var liveHoverEl = null;
      if (enabled && guidesEnabled) {
        liveHoverEl = lastHoverEl && lastHoverEl.isConnected ? lastHoverEl : null;
        var memoryEl = null;
        if (!liveHoverEl && guidesMemoryClearedAt && (!maxAge || Date.now() - guidesMemoryClearedAt <= maxAge)) {
          memoryEl = guidesMemoryEl && guidesMemoryEl.isConnected
            ? guidesMemoryEl
            : (guidesMemoryId ? findById(guidesMemoryId) : null);
        }
        var restoreEl = liveHoverEl || memoryEl;
        if (restoreEl) {
          renderHoverRelation(targetFrom(restoreEl, false));
          restored = true;
        }
      }
      // "live" tells the host the guides belong to a still-active hover (e.g.
      // a keyboard-triggered capture): clearing them afterwards would blank
      // the guides under the user's cursor, so the host must skip the clear.
      window.parent.postMessage({
        type: 'od-edit-guides-restore:result',
        id: ev.data.id || null,
        restored: restored,
        live: !!(restored && liveHoverEl)
      }, '*');
      return;
    }
    if (ev.data.type === 'od-edit-preview-style') {
      applyPreviewStyles(ev.data.id, ev.data.styles || {}, ev.data.version);
      return;
    }
    if (ev.data.type === 'od-edit-preview-text') {
      // Live text preview from the host panel's 文本 textarea — the counterpart
      // to od-edit-preview-style. Setting textContent on the (blurred, the host
      // textarea holds focus) element mirrors exactly what the set-text patch
      // will persist, so a newline typed in the panel shows immediately instead
      // of only after Save. Guarded to text leaves (no element children) so it
      // can never clobber nested markup — set-text rejects those anyway. When an
      // inline session is live on the same element, updating its textContent is
      // safe: the session commits the current textContent on save and restores
      // its own originalText on cancel, so both paths still reconcile.
      var ptEl = findById(ev.data.id || '');
      if (ptEl && ptEl !== document.body && ptEl.children.length === 0) {
        ptEl.textContent = String(ev.data.value == null ? '' : ev.data.value);
      }
      return;
    }
    if (ev.data.type === 'od-edit-text-finish') {
      finishActiveTextEdit(ev.data.commit !== false);
      return;
    }
  });
  // pointerdown records a candidate drag; the actual move/commit happens in
  // pointermove/pointerup. We don't preventDefault here so a plain press that
  // never moves still behaves as a normal click (select / enter text-edit).
  document.addEventListener('pointerdown', function(ev){
    if (!enabled || activeTextEdit) return;
    if (ev.button !== undefined && ev.button !== 0) return;
    if (ev.target && ev.target.closest && ev.target.closest('[data-od-editing="true"]')) return;
    var el = closestTarget(ev);
    if (!el) { dragPending = null; return; }
    var base = readTranslateBase(el);
    dragPending = {
      el: el,
      id: stableId(el),
      startX: ev.clientX,
      startY: ev.clientY,
      prefix: base.prefix,
      baseTx: base.tx,
      baseTy: base.ty,
      started: false
    };
  }, true);
  document.addEventListener('pointerup', function(ev){
    if (!dragPending) return;
    var drag = dragPending;
    dragPending = null;
    if (!drag.started) return; // never moved past threshold → let click select
    justDragged = true;
    ev.preventDefault();
    ev.stopPropagation();
    var transform = drag.el.style.transform || '';
    var msg = { type: 'od-edit-drag-commit', id: drag.id, transform: transform };
    if (drag.bumpedDisplay) msg.display = 'inline-block';
    window.parent.postMessage(msg, '*');
  }, true);
  document.addEventListener('click', function(ev){
    if (!enabled) return;
    // OD132: listeners no mesmo document também recebem o clique após
    // stopPropagation; durante comentários, o picker é dono da seleção.
    if (document.documentElement.hasAttribute('data-od-comment-mode')) return;
    if (justDragged) { justDragged = false; ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.target && ev.target.closest && ev.target.closest('[data-od-editing="true"]')) return;
    ev.preventDefault();
    ev.stopPropagation();
    var el = closestTarget(ev);
    if (!el) {
      // Clicking empty canvas (no source-mapped ancestor) is the gesture for
      // page-level styles; commit any in-flight edit first so the host and
      // iframe stay in sync, then let the host decide whether to surface the
      // page-styles card.
      if (activeTextEdit) finishActiveTextEdit(true);
      window.parent.postMessage({ type: 'od-edit-background' }, '*');
      return;
    }
    // Switching to a different target commits the in-flight edit first, so the
    // previous edit is never silently dropped.
    if (activeTextEdit && activeTextEdit.el !== el) finishActiveTextEdit(true);
    var kind = inferKind(el);
    var selectedTarget = targetFrom(el, true);
    setSelectedTarget(selectedTarget.id);
    renderSelectedChromeForCurrent();
    window.parent.postMessage({ type: 'od-edit-select', target: selectedTarget }, '*');
    window.parent.postMessage({ type: 'od-edit-inspect-select', target: selectedTarget }, '*');
    if (kind === 'text' || kind === 'link') {
      makeEditable(el, ev);
      return;
    }
  }, true);
  function previewHtmlFileForLink(link){
    if (!link || link.hasAttribute('download')) return null;
    var target = String(link.getAttribute('target') || '').toLowerCase();
    if (target && target !== '_self') return null;
    var href = link.getAttribute('href');
    if (!href || href.charAt(0) === '#') return null;
    try {
      var baseUrl = new URL(document.baseURI || location.href);
      var nextUrl = new URL(href, baseUrl);
      if (nextUrl.origin !== baseUrl.origin) return null;
      var fileRoot = null;
      var projectMarker = '/api/projects/';
      var projectIndex = baseUrl.pathname.indexOf(projectMarker);
      if (projectIndex < 0) return null;
      var projectIdStart = projectIndex + projectMarker.length;
      var routeMarkerStart = baseUrl.pathname.indexOf('/', projectIdStart);
      if (routeMarkerStart < 0 || routeMarkerStart === projectIdStart) return null;
      var rawMarker = '/raw/';
      if (baseUrl.pathname.slice(routeMarkerStart, routeMarkerStart + rawMarker.length) === rawMarker) {
        fileRoot = baseUrl.pathname.slice(0, routeMarkerStart + rawMarker.length);
      } else {
        var previewMarker = '/preview/';
        if (baseUrl.pathname.slice(routeMarkerStart, routeMarkerStart + previewMarker.length) !== previewMarker) return null;
        var scopeStart = routeMarkerStart + previewMarker.length;
        var scopeEnd = baseUrl.pathname.indexOf('/', scopeStart);
        if (scopeEnd < 0 || scopeEnd === scopeStart) return null;
        fileRoot = baseUrl.pathname.slice(0, scopeEnd + 1);
      }
      if (nextUrl.pathname.indexOf(fileRoot) !== 0) return null;
      var fileName = decodeURIComponent(nextUrl.pathname.slice(fileRoot.length));
      if (
        !fileName ||
        fileName.charAt(0) === '/' ||
        fileName.split('/').some(function(part){ return !part || part === '.' || part === '..'; }) ||
        !/\\.html?$/i.test(fileName)
      ) return null;
      return { fileName: fileName, search: nextUrl.search || '', hash: nextUrl.hash || '' };
    } catch (_) {
      return null;
    }
  }
  // Once Manual Edit has activated srcDoc, keep same-project HTML navigation
  // in the host workspace. Letting the iframe navigate itself replaces this
  // document (and therefore this bridge) with a raw URL response; a later Edit
  // toggle then looks active in the toolbar but cannot draw/select anything.
  document.addEventListener('click', function(ev){
    if (enabled || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    var origin = ev.target;
    var link = origin && origin.closest ? origin.closest('a[href]') : null;
    var destination = previewHtmlFileForLink(link);
    if (!destination) return;
    ev.preventDefault();
    window.parent.postMessage({
      type: 'od:preview-open-file',
      fileName: destination.fileName,
      search: destination.search,
      hash: destination.hash
    }, '*');
  }, true);
  document.addEventListener('pointerover', function(ev){
    if (!enabled) return;
    // A drag in progress owns the overlay (selection chrome only); pointerover
    // must not surface hover reference guides that would clutter the move.
    if (dragPending && dragPending.started) return;
    // While editing, hovering must not retarget the inspector or surface a new
    // affordance — that's the other half of the #3646 instability. It should
    // still draw the selected-vs-hover spacing overlay, though.
    if (activeTextEdit) {
      var hoverEditEl = closestTarget(ev);
      if (!hoverEditEl) {
        clearHoverTracking();
        renderSelectedChromeForCurrent();
        return;
      }
      renderHoverRelationOnly(hoverEditEl);
      return;
    }
    if (ev.target && ev.target.closest && ev.target.closest('[data-od-editing="true"]')) return;
    var el = closestTarget(ev);
    if (!el) return;
    postHoverTarget(el);
  }, true);
  document.addEventListener('pointermove', function(ev){
    if (!enabled) return;
    // Active/candidate drag takes over pointermove: translate the element live
    // and skip the hover-guides bookkeeping below.
    if (dragPending) {
      var dx = ev.clientX - dragPending.startX;
      var dy = ev.clientY - dragPending.startY;
      if (!dragPending.started && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
        dragPending.started = true;
        // transform() has no effect on non-replaced inline elements (plain
        // <span>/<a>), so bump those to inline-block once so the drag is
        // visible; the change is persisted with the transform on commit.
        try {
          var disp = window.getComputedStyle(dragPending.el).display;
          if (disp === 'inline') {
            dragPending.el.style.display = 'inline-block';
            dragPending.bumpedDisplay = true;
          }
        } catch (e) {}
        // Grabbing an unselected element selects it first, so the panel + the
        // selection chrome follow the element being moved.
        if (selectedTargetId !== dragPending.id) {
          setSelectedTarget(dragPending.id);
          window.parent.postMessage({ type: 'od-edit-select', target: targetFrom(dragPending.el, true) }, '*');
        }
      }
      if (dragPending.started) {
        dragPending.el.style.transform = composeTransform(dragPending.prefix, dragPending.baseTx + dx, dragPending.baseTy + dy);
        // Live guides for the element being moved: its four edge lines + the
        // selection box/handles, redrawn at the new position each frame.
        if (guidesEnabled) {
          var dragLayer = ensureGuidesLayer();
          dragLayer.replaceChildren();
          var dragTarget = targetFrom(dragPending.el, false);
          renderReferenceGuides(dragLayer, dragTarget.rect);
          renderSelectedChrome(dragLayer, dragTarget);
        } else {
          renderSelectedChromeForCurrent();
        }
        ev.preventDefault();
      }
      return;
    }
    var hoveredEl = closestTarget(ev);
    if (activeTextEdit) {
      if (!hoveredEl || (activeTextEdit.el && stableId(activeTextEdit.el) === stableId(hoveredEl))) {
        clearHoverTracking();
        renderSelectedChromeForCurrent();
      }
      return;
    }
    if (!hoveredEl) {
      clearHoverTracking();
      renderSelectedChromeForCurrent();
      return;
    }
    // A toolbar toggle or iframe visibility swap can leave the pointer inside
    // the same DOM element without producing a fresh pointerover. Treat normal
    // movement as the recovery path; postHoverTarget keeps this cheap through
    // its stable-id dedupe during ordinary movement.
    postHoverTarget(hoveredEl);
  }, true);
  window.addEventListener('resize', postTargets);
  var hoverGuidesScrollScheduled = false;
  var scheduleGuideFrame = window.requestAnimationFrame
    ? window.requestAnimationFrame.bind(window)
    : function(cb){ return setTimeout(cb, 16); };
  // Guides are drawn in viewport (fixed) coordinates, so any scroll — page or
  // inner container — invalidates them; re-measure the tracked hover element.
  window.addEventListener('scroll', function(){
    if (!enabled || hoverGuidesScrollScheduled) return;
    hoverGuidesScrollScheduled = true;
    scheduleGuideFrame(function(){
      hoverGuidesScrollScheduled = false;
      if (!lastHoverEl) return;
      if (!lastHoverEl.isConnected) {
        lastHoverEl = null;
        clearGuidesLayer();
        return;
      }
      renderHoverRelation(targetFrom(lastHoverEl, false));
    });
  }, true);
  // Double-tap Command screenshot hotkey (edit mode only). Keyboard focus can
  // live inside the sandboxed iframe, where the host's window listener never
  // hears the keys — detect here and delegate the capture to the host. Two
  // quick bare Meta taps trigger; any non-Meta key cancels (so ⌘C never
  // fires), and holding BOTH Meta keys is the module-capture chord owned by
  // the snapshot bridge, so it resets instead of triggering.
  // Registered on documentElement, NOT window/document: the keyboard guard
  // wraps window/document keydown listeners and suppresses them during inline
  // text editing, which would silently eat the hotkey exactly when the user
  // is editing a text element.
  var screenshotTap = { at: 0, left: false, right: false };
  document.documentElement.addEventListener('keydown', function(ev){
    if (!enabled) return;
    if (ev.key !== 'Meta') {
      screenshotTap.at = 0;
      return;
    }
    if (ev.code === 'MetaLeft') screenshotTap.left = true;
    if (ev.code === 'MetaRight') screenshotTap.right = true;
    if (ev.repeat) return;
    if (screenshotTap.left && screenshotTap.right) {
      screenshotTap.at = 0;
      return;
    }
    var now = Date.now();
    if (screenshotTap.at && now - screenshotTap.at <= 600) {
      screenshotTap.at = 0;
      window.parent.postMessage({ type: 'od-edit-screenshot-hotkey' }, '*');
    } else {
      screenshotTap.at = now;
    }
  }, true);
  document.documentElement.addEventListener('keyup', function(ev){
    if (ev.code === 'MetaLeft') screenshotTap.left = false;
    if (ev.code === 'MetaRight') screenshotTap.right = false;
  }, true);
  window.addEventListener('blur', function(){
    screenshotTap.at = 0;
    screenshotTap.left = false;
    screenshotTap.right = false;
  });
  function bootEditBridge(){
    annotateBrandKitRuntimeTargets();
    postTargets();
    var brandRoot = document.getElementById('root') || document.body;
    if (window.MutationObserver && brandRoot && document.getElementById('od-brand-payload')) {
      new MutationObserver(function(){ annotateBrandKitRuntimeTargets(); postTargets(); })
        .observe(brandRoot, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootEditBridge);
  else setTimeout(bootEditBridge, 0);
  document.documentElement.toggleAttribute('data-od-edit-mode', enabled);
})();</script>`;
}

export function buildManualEditBridgeStyle(): string {
  return `<style data-od-edit-bridge-style>
html[data-od-edit-mode] body * { cursor: pointer !important; }
html[data-od-edit-mode] [data-od-edit-selected] {
  outline: none !important;
}
html[data-od-edit-mode] [data-od-editing="true"] {
  outline: none !important;
  cursor: text !important;
}
[data-od-edit-guides-layer] {
  position: fixed;
  inset: 0;
  z-index: 2147483646;
  pointer-events: none;
  font: 11px/1.2 Inter, system-ui, sans-serif;
}
[data-od-edit-guides-layer] .od-edit-guide-box {
  position: fixed;
  border: 1px solid var(--selected, var(--accent, CanvasText));
  box-sizing: border-box;
}
[data-od-edit-guides-layer] .od-edit-guide-box-hover {
  border-style: dashed;
}
[data-od-edit-guides-layer] .od-edit-guide-box-selected {
  border-style: solid;
}
[data-od-edit-guides-layer] .od-edit-guide-handle {
  position: fixed;
  width: 10px;
  height: 10px;
  margin-left: -5px;
  margin-top: -5px;
  border: 2px solid var(--selected, var(--accent, CanvasText));
  border-radius: 999px;
  background: Canvas;
  box-sizing: border-box;
}
[data-od-edit-guides-layer] .od-edit-guide-line {
  position: fixed;
  background: color-mix(in srgb, var(--amber, var(--selected, var(--accent, CanvasText))) 70%, transparent);
}
[data-od-edit-guides-layer] .od-edit-guide-line-v {
  width: 1px;
}
[data-od-edit-guides-layer] .od-edit-guide-line-h {
  height: 1px;
}
[data-od-edit-guides-layer] .od-edit-guide-line-distance {
  background: var(--amber, var(--selected, var(--accent, CanvasText)));
}
[data-od-edit-guides-layer] .od-edit-guide-line-reference {
  background: color-mix(in srgb, var(--amber, var(--selected, var(--accent, CanvasText))) 36%, transparent);
}
[data-od-edit-guides-layer] .od-edit-guide-measure {
  position: fixed;
  padding: 3px 6px;
  border-radius: 4px;
  background: var(--amber, var(--selected, var(--accent, CanvasText)));
  color: var(--accent-contrast, Canvas);
  box-shadow: 0 5px 16px color-mix(in srgb, var(--selected, var(--accent, CanvasText)) 18%, transparent);
}
html[data-od-hide-edit-chrome] [data-od-edit-guides-layer],
html[data-od-hide-edit-chrome] [data-od-edit-selected],
html[data-od-hide-edit-chrome] [data-od-editing="true"] {
  opacity: 0 !important;
  box-shadow: none !important;
  outline-color: transparent !important;
}
</style>`;
}

const legacyRuntime = String.raw`<script data-koema-estudio-runtime>
(function () {
  function send(type, data) {
    parent.postMessage(Object.assign({ source: 'koema-estudio', type: type }, data || {}), '*');
  }
  // OD132: o clique de comentário é só da ponte OD (comment-bridge.ts:24); o runtime antigo não posta alvo próprio.
  document.addEventListener('input', function (event) {
    if (!event.target.hasAttribute('data-od-editing')) return;
    parent.postMessage({
      source: 'koema-estudio',
      type: 'od-edit-change',
      html: document.documentElement.outerHTML
    }, '*');
  }, true);
  addEventListener('message', function (event) {
    var message = event.data || {};
    if (message.source !== 'koema-estudio-host') return;
    if (message.type === 'od:deck-state') {
      var slides = Array.from(document.querySelectorAll('[data-slide], .slide'));
      parent.postMessage({
        source: 'koema-estudio',
        type: 'od-deck-state',
        slides: slides.map(function (el, index) {
          var heading = el.querySelector('h1, h2, h3');
          return {
            id: el.getAttribute('data-od-id') || 'slide-' + (index + 1),
            title: (heading ? heading.textContent : 'Slide ' + (index + 1)).trim(),
            speakerNotes: el.getAttribute('data-speaker-notes') || ''
          };
        })
      }, '*');
    }
    if (message.type === 'od-edit-preview-style') {
      setTimeout(function () {
        parent.postMessage({
          source: 'koema-estudio',
          type: 'od-edit-change',
          html: document.documentElement.outerHTML
        }, '*');
      }, 0);
    }
  });
})();
</script>`;

// OD128 · adapta a ponte de edição manual ao srcDoc isolado da Koema.
export function buildManualEditBridge(html: string) {
    // OD aplica IDs declarados/gerados antes de calcular os caminhos de fonte.
    // Os data-od-id autorais permanecem intactos; source-path vem depois.
    html = annotateManualEditSourcePaths(html);
    const originalCsp = [...html.matchAll(/<meta\b(?=[^>]*http-equiv=["']Content-Security-Policy["'])[^>]*>/gi)]
        .map((match) => match[0])
        .join('');
    const bytes = new TextEncoder().encode(originalCsp);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const savedCsp = btoa(binary);
    const policy = "default-src 'none'; img-src data: blob:; media-src data: blob:; "
        + "style-src 'unsafe-inline' data:; script-src 'unsafe-inline'; font-src data:; "
        + "connect-src 'none'; form-action 'none'; base-uri *";
    const csp = `<meta id="koema-estudio-csp" data-koema-original-csp="${savedCsp}" `
        + `http-equiv="Content-Security-Policy" content="${policy}">`;
    let output = html.replace(/<meta\b(?=[^>]*http-equiv=["']Content-Security-Policy["'])[^>]*>/gi, '');
    output = /<head\b[^>]*>/i.test(output)
        ? output.replace(/<head\b[^>]*>/i, (head) => `${head}${csp}`)
        : `${csp}${output}`;
    const keyboardGuard = buildManualEditKeyboardGuard();
    const bridge = `${buildManualEditBridgeStyle()}${buildOpenDesignManualEditBridge(true)}${legacyRuntime}`;
    output = /<head\b[^>]*>/i.test(output)
        ? output.replace(/(<head\b[^>]*>)/i, `$1${keyboardGuard}`)
        : output.startsWith(csp)
            ? `${csp}${keyboardGuard}${output.slice(csp.length)}`
            : `${keyboardGuard}${output}`;
    return /<\/body>/i.test(output)
        ? output.replace(/<\/body>/i, `${bridge}</body>`)
        : `${output}${bridge}`;
}

// Porta de apps/web/src/components/FileViewer.tsx:3411-3418.
export function fileVersionPreviewOptions(
  fileName: string,
  html: string | null | undefined,
  baseHref: string,
) {
  const markup = (html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const structuredDeck = /<deck-stage[\s/>]|\bdata-od-deck\b|\bclass\s*=\s*['"][^'"]*\b(?:deck-slide|ppt-slide)\b/i.test(markup)
    || /class\s*=\s*['"][^'"]*\bslide\b[^'"]*['"][^>]*\bdata-title\s*=|\bdata-title\s*=[^>]*\bclass\s*=\s*['"][^'"]*\bslide\b/i.test(markup)
    || /class\s*=\s*['"][^'"]*\bdeck\b[^'"]*['"][^>]*>\s*<[^>]*class\s*=\s*['"][^'"]*\bslide\b/i.test(markup);
  const legacySlides = [...markup.matchAll(/<([a-z][\w:-]*)\b([^>]*\bclass\s*=\s*['"][^'"]*\bslide\b[^'"]*['"][^>]*)>/gi)];
  const numberedLegacySlides = legacySlides.filter(([, , attrs]) =>
    /\b(?:data-title|data-screen-label)\s*=\s*['"]\s*\d{1,3}(?:[.):-]|\s)/i.test(attrs),
  );
  return {
    deck: Boolean(html && (structuredDeck || numberedLegacySlides.length > 1)),
    baseHref,
    fileName,
  };
}

// Porta de apps/web/src/components/FileViewer.tsx:3390-3418.
export function buildProjectAssetBaseHref(url: string, fileName: string) {
  const source = new URL(url, 'http://koema.local');
  const project = source.searchParams.get('projeto');
  const key = source.searchParams.get('k');
  if (!project || !key) return '';
  const directory = fileName.replace(/\\/g, '/').split('/').slice(0, -1).filter(Boolean);
  const encodedDirectory = directory.map(encodeURIComponent).join('/');
  const suffix = encodedDirectory ? `${encodedDirectory}/` : '';
  return `/api/k/estudio/arquivo/${encodeURIComponent(project)}/${suffix}?k=${encodeURIComponent(key)}`;
}

// Porta de apps/web/src/components/FileViewer.tsx:3779-3784.
export function schedulePreviewLoadFallback(
  onFallback: () => void,
  timers: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'> = globalThis,
) {
  const timer = timers.setTimeout(onFallback, 6000);
  return () => timers.clearTimeout(timer);
}

// Porta de apps/web/src/components/FileViewer.tsx:3448-3456.
export function deckKeyboardShortcutForEvent(event: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}): 'next' | 'prev' | 'first' | 'last' | 'reset' | null {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null;
  if (event.key === 'ArrowRight' || event.key === 'PageDown') return 'next';
  if (event.key === 'ArrowLeft' || event.key === 'PageUp') return 'prev';
  if (event.key === 'Home') return 'first';
  if (event.key === 'End') return 'last';
  if (event.key.toLowerCase() === 'r') return 'reset';
  return null;
}

// Porta de apps/web/src/components/FileViewer.tsx:3785-3795.
export function resolveDeckKeyboardAction(
  event: Parameters<typeof deckKeyboardShortcutForEvent>[0],
  state: {
    frameFocused: boolean;
    targetEditable: boolean;
    activeElementEditable: boolean;
  },
) {
  if (state.frameFocused || state.targetEditable || state.activeElementEditable) return null;
  return deckKeyboardShortcutForEvent(event);
}

// Porta de apps/web/src/runtime/comment-bridge.ts:9.
export function injectCommentBridge(doc: string, initialCommentMode = false): string {
  const script = `<script data-od-comment-bridge>(function(){
  var commentEnabled = ${initialCommentMode ? 'true' : 'false'};
  var mode = 'picker';
  var drawing = false;
  var stroke = [];
  function visible(el){
    try{
      var rect=el.getBoundingClientRect();
      return rect.width>=1&&rect.height>=1;
    }catch(_){
      return false;
    }
  }
  function selectorFor(el){
    var id=el.getAttribute('data-od-id');
    var attr='data-od-id';
    if(!id){
      id=el.getAttribute('data-screen-label');
      attr='data-screen-label';
    }
    return id ? '['+attr+'='+JSON.stringify(id)+']' : '';
  }
  // Porta de packages/contracts/src/runtime/comment-identity-selector.ts:4.
  function commentSelectorClaimsIdentity(selector){
    if(typeof selector!=='string')return false;
    var quote='';
    for(var i=0;i<selector.length;i++){
      var char=selector[i];
      if(char==='\\\\'){i++;continue;}
      if(quote){if(char===quote)quote='';continue;}
      if(char==='"'||char==="'"){quote=char;continue;}
      if(char!=='[')continue;
      var cursor=i+1;
      while(cursor<selector.length&&/\\s/.test(selector[cursor]))cursor++;
      var name='';
      while(cursor<selector.length){
        var next=selector[cursor];
        if(next==='\\\\'&&cursor+1<selector.length){
          name+=selector[cursor+1];
          cursor+=2;
          continue;
        }
        if(!/[a-zA-Z0-9_-]/.test(next))break;
        name+=next;
        cursor++;
      }
      if(name.toLowerCase()==='data-od-comment-id')return true;
    }
    return false;
  }
  function commentUuid(value){
    return typeof value==='string'
      &&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  }
  function commentSelector(uuid){
    return '[data-od-comment-id="'+uuid+'"]';
  }
  function uniqueCommentNode(uuid){
    if(!commentUuid(uuid))return null;
    var nodes=document.querySelectorAll(commentSelector(uuid));
    return nodes.length===1?nodes[0]:null;
  }
  function ownCommentIdentity(el){
    if(!el||!el.hasAttribute('data-od-comment-id'))return null;
    var uuid=el.getAttribute('data-od-comment-id');
    return uniqueCommentNode(uuid)===el
      ?{elementId:'cmt:'+uuid,selector:commentSelector(uuid)}
      :null;
  }
  function strictCommentNode(elementId,selector){
    if(typeof elementId!=='string'||elementId.indexOf('cmt:')!==0)return null;
    var uuid=elementId.slice(4);
    if(!commentUuid(uuid)||selector!==commentSelector(uuid))return null;
    return uniqueCommentNode(uuid);
  }
  function targetFrom(el,useIdentity){
    if(!el)return null;
    var selector=selectorFor(el);
    var id=el.getAttribute('data-od-id')||el.getAttribute('data-screen-label');
    if(useIdentity!==false&&el.hasAttribute('data-od-comment-id')){
      var identity=ownCommentIdentity(el);
      if(!identity)return null;
      id=identity.elementId;
      selector=identity.selector;
    }
    if(!selector||!visible(el))return null;
    var rect=el.getBoundingClientRect();
    var text=(el.textContent||'').replace(/\\s+/g,' ').trim().slice(0,160);
    var html=(el.outerHTML||'').replace(/\\s+/g,' ');
    var tag=html.match(/^<[^>]+>/);
    var target={
      elementId:id,
      selector:selector,
      label:(el.tagName||'element').toLowerCase(),
      text:text,
      position:{
        x:Math.round(rect.x),
        y:Math.round(rect.y),
        width:Math.round(rect.width),
        height:Math.round(rect.height)
      },
      htmlHint:tag?tag[0].slice(0,180):'',
      style:null
    };
    return target;
  }
  function postTargets(){
    if(!commentEnabled)return;
    var nodes=document.querySelectorAll(
      '[data-od-id], [data-screen-label], [data-od-comment-id]');
    var targets=[];
    for(var i=0;i<nodes.length;i++){
      var target=targetFrom(nodes[i]);
      if(target)targets.push(target);
    }
    window.parent.postMessage({type:'od:comment-targets',targets:targets},'*');
  }
  window.addEventListener('message',function(ev){
    var data=ev&&ev.data;
    if(!data||!data.type)return;
    if(data.type==='od:comment-mode'){
      commentEnabled=!!(data.enabled||data.active);
      mode=data.mode==='pod'?'pod':'picker';
      document.documentElement.toggleAttribute('data-od-comment-mode',commentEnabled);
      if(commentEnabled){
        postTargets();
      }
      return;
    }
    if(data.type==='od:comment-active-target'){
      var el=null;
      try{el=data.selector&&document.querySelector(String(data.selector));}catch(_){}
      if(!el&&data.elementId){
        var id=String(data.elementId);
        var byId='[data-od-id='+JSON.stringify(id)+']';
        var byLabel='[data-screen-label='+JSON.stringify(id)+']';
        el=document.querySelector(byId+', '+byLabel);
      }
      if(String(data.elementId||'').indexOf('cmt:')===0
        ||commentSelectorClaimsIdentity(data.selector)){
        el=strictCommentNode(data.elementId,data.selector);
      }
      var target=targetFrom(el);
      if(target&&data.locate){
        try{
          el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
        }catch(_){}
        target=targetFrom(el);
      }
      if(target){
        target.type='od:comment-active-target-update';
        target.requestId=data.requestId;
        window.parent.postMessage(target,'*');
      }else if(data.locate&&data.requestId){
        window.parent.postMessage({type:'od:comment-location-missing',requestId:data.requestId},'*');
      }
      return;
    }
    if(data.type==='od:preview-scroll-capture'){
      postScroll();
    }
    if(data.type==='od:preview-scroll-by'){
      var scroll=document.querySelector('.design-canvas')
        ||document.scrollingElement
        ||document.documentElement;
      scroll.scrollBy({left:Number(data.left)||0,top:Number(data.top)||0,behavior:'auto'});
      postScroll();
    }
  });
  function postScroll(){
    var canvas=document.querySelector('.design-canvas')
      ||document.scrollingElement
      ||document.documentElement;
    var frame=document.scrollingElement||document.documentElement;
    window.parent.postMessage({
      type:'od:preview-scroll',
      canvasLeft:Math.round(canvas.scrollLeft||0),
      canvasTop:Math.round(canvas.scrollTop||0),
      frameLeft:Math.round(frame.scrollLeft||0),
      frameTop:Math.round(frame.scrollTop||0)
    },'*');
  }
  document.addEventListener('click',function(ev){
    if(!commentEnabled||mode==='pod')return;
    var clicked=ev.target;
    var el=clicked&&clicked.hasAttribute
      &&clicked.hasAttribute('data-od-comment-id')
      ?clicked
      :clicked&&clicked.closest
        &&clicked.closest('[data-od-id], [data-screen-label]');
    var target=targetFrom(el,el===clicked);
    if(!target)return;
    ev.preventDefault();
    ev.stopPropagation();
    target.type='od:comment-target';
    window.parent.postMessage(target,'*');
  },true);
  document.addEventListener('pointerdown',function(ev){
    if(!commentEnabled||mode!=='pod'||ev.button!==0)return;
    drawing=true;
    stroke=[{x:Math.round(ev.clientX),y:Math.round(ev.clientY)}];
    window.parent.postMessage({type:'od:pod-stroke',points:stroke.slice()},'*');
  },true);
  document.addEventListener('pointermove',function(ev){
    if(!drawing)return;
    stroke.push({x:Math.round(ev.clientX),y:Math.round(ev.clientY)});
    window.parent.postMessage({type:'od:pod-stroke',points:stroke.slice()},'*');
  },true);
  document.addEventListener('pointerup',function(){
    if(!drawing)return;
    drawing=false;
    window.parent.postMessage({type:'od:pod-select',points:stroke.slice()},'*');
  },true);
  document.addEventListener('scroll',function(){
    postTargets();
    postScroll();
  },true);
  if(commentEnabled)setTimeout(postTargets,0);
})();</script>`;
  return /<\/body\s*>/i.test(doc)
    ? doc.replace(/<\/body\s*>/i, `${script}</body>`)
    : `${doc}${script}`;
}

// Porta de apps/web/src/runtime/srcdoc.ts:1 (buildSrcdoc, composição da prévia).
export function buildFileVersionPreviewSrcDoc(
  html: string | null | undefined,
  options: { baseHref?: string; resourceOrigin?: string } = {},
) {
  if (!html) return '';

  // Porta de apps/web/src/runtime/srcdoc.ts:468 (normalizeHtmlFragmentLikeNavigation).
  // Keep complete documents byte-for-byte and give fragments the same HTML
  // document context the browser's text/html parser supplies in the OD.
  const head = html.trimStart().slice(0, 64).toLowerCase();
  const isFullDocument = head.startsWith('<!doctype') || head.startsWith('<html');
  let preview = isFullDocument
    ? html
    : `<!doctype html><html><head></head><body>${html}</body></html>`;
  const hasAuthoredBase = /<base\b/i.test(preview);
  if (options.baseHref && !hasAuthoredBase) {
    const base = `<base href="${escapeAttribute(options.baseHref)}" `
      + 'data-koema-preview-base>';
    preview = /<head\b[^>]*>/i.test(preview)
      ? preview.replace(/<head\b[^>]*>/i, (head) => `${head}${base}`)
      : `${base}${preview}`;
    preview = injectPreviewBaseUpdateBridge(preview);
  }

  let srcDoc = buildManualEditBridge(
    injectCommentBridge(`${preview}${previewFocusGuard()}`),
  );
  if (options.resourceOrigin) {
    let origin = '';
    try {
      const parsed = new URL(options.resourceOrigin);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origin = parsed.origin;
      }
    }
    catch {
      origin = '';
    }
    if (origin) {
      srcDoc = srcDoc.replace(
        /(<meta\b[^>]*id="koema-estudio-csp"[^>]*content=")([^"]*)(")/i,
        (_match, prefix: string, policy: string, suffix: string) => {
          const next = policy
            .replace("img-src data: blob:", `img-src ${origin} data: blob:`)
            .replace("media-src data: blob:", `media-src ${origin} data: blob:`)
            .replace("style-src 'unsafe-inline' data:", `style-src 'unsafe-inline' data: ${origin}`)
            .replace('font-src data:', `font-src ${origin} data:`)
            .replace('base-uri *', `base-uri ${origin}`);
          return `${prefix}${next}${suffix}`;
        },
      );
    }
  }
  return srcDoc;
}

// Porta de apps/web/src/runtime/srcdoc.ts:150-201 (buildPreviewBaseHrefBridge).
function injectPreviewBaseUpdateBridge(html: string) {
  const script = `<script data-koema-preview-base-bridge>(function(){
var base=document.querySelector('base[data-koema-preview-base]');
if(!base)return;
window.addEventListener('message',function(event){
if(event.source!==window.parent)return;
var data=event&&event.data;
if(!data||data.type!=='od:preview-base-update'||typeof data.href!=='string')return;
base.setAttribute('href',data.href);
});
})();</script>`;
  return /<\/head\s*>/i.test(html)
    ? html.replace(/<\/head\s*>/i, `${script}</head>`)
    : `${script}${html}`;
}

function escapeAttribute(value: string) {
  return value.replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function previewFocusGuard() {
  return `<script data-koema-preview-focus-guard>(function(){
var lastTrustedInputAt=0;
function activated(){return Date.now()-lastTrustedInputAt<1000;}
function mark(event){if(event&&event.isTrusted)lastTrustedInputAt=Date.now();}
document.addEventListener('pointerdown',mark,true);
document.addEventListener('keydown',mark,true);
try{var nativeFocus=window.focus&&window.focus.bind(window);Object.defineProperty(window,'focus',{
configurable:true,writable:true,value:function(){if(activated()&&nativeFocus)return nativeFocus();}});}catch(_){}
try{var nativeElementFocus=HTMLElement.prototype.focus;Object.defineProperty(HTMLElement.prototype,'focus',{
configurable:true,writable:true,value:function(options){if(activated())return nativeElementFocus.call(this,options);}});
}catch(_){}
})();</script>`;
}

export function cleanManualEditDocument(html: string) {
    return html.replace(/<script\b[^>]*data-koema-estudio-runtime[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<script\b[^>]*data-od-edit-keyboard-guard[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<script\b[^>]*data-od-edit-bridge[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style\b[^>]*data-od-edit-bridge-style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<base\b(?=[^>]*data-koema-preview-base)[^>]*>/gi, '')
        .replace(/\sdata-od-runtime-id="[^"]*"/gi, '')
        .replace(/\sdata-od-edit-selected="[^"]*"/gi, '')
        .replace(/\sdata-od-editing="[^"]*"/gi, '')
        .replace(/\sdata-od-source-path="[^"]*"/gi, '')
        .replace(/\sdata-od-id="(?:path-|brand-)[^"]*"/gi, '')
        .replace(/\sdata-od-edit="[^"]*"/gi, '')
        .replace(/\sdata-od-label="[^"]*"/gi, '')
        .replace(/<meta\b(?=[^>]*id=["']koema-estudio-csp["'])[^>]*>/gi, (meta) => {
        const encoded = /data-koema-original-csp="([A-Za-z0-9+/=]*)"/i.exec(meta)?.[1];
        if (!encoded)
            return '';
        try {
            const binary = atob(encoded);
            const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
            return new TextDecoder().decode(bytes);
        }
        catch {
            return '';
        }
    })
        .replace(/\scontenteditable=["']true["']/gi, '');
}

const inspectStyleProperties = new Set([
    'color', 'backgroundColor', 'fontFamily', 'fontSize', 'fontWeight',
    'lineHeight', 'textAlign', 'margin', 'padding', 'borderRadius',
]);

function escapeCssString(value: string) {
    return value.replace(/[\\"'\n\r\f\0]/g, (character) => {
        return `\\${character.codePointAt(0)?.toString(16) || '0'} `;
    });
}

function cleanInspectValue(value: string) {
    return value.replace(/[;{}<>\u0000-\u001f\u007f]/g, '').trim();
}

function decodeInspectMap(encoded: string): Record<string, Record<string, string>> {
    try {
        const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
        const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        return Object.fromEntries(Object.entries(parsed).flatMap(([id, value]) => {
            if (!id || !value || typeof value !== 'object' || Array.isArray(value)) return [];
            const styles = Object.fromEntries(Object.entries(value).filter(([property, style]) => {
                return inspectStyleProperties.has(property) && typeof style === 'string';
            })) as Record<string, string>;
            return Object.keys(styles).length ? [[id, styles]] : [];
        }));
    }
    catch {
        return {};
    }
}

export function parseInspectOverridesFromSource(html: string) {
    const encoded = /<style\b[^>]*data-koema-inspect-overrides="([A-Za-z0-9+/=]+)"/i
        .exec(html)?.[1];
    return encoded ? decodeInspectMap(encoded) : {};
}

export function applyInspectOverridesToSource(
    html: string,
    overrides: Record<string, Record<string, string>>,
) {
    const source = html.replace(
        /<style\b[^>]*data-koema-inspect-overrides[^>]*>[\s\S]*?<\/style>/gi,
        '',
    );
    const rules = Object.entries(overrides).flatMap(([id, styles]) => {
        const declarations = Object.entries(styles)
            .filter(([property, value]) => inspectStyleProperties.has(property)
                && typeof value === 'string' && cleanInspectValue(value))
            .map(([property, value]) => {
                const cssProperty = property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
                return `  ${cssProperty}: ${cleanInspectValue(value)} !important;`;
            });
        if (!id || !declarations.length) return [];
        return [`[data-od-id="${escapeCssString(id)}"] {\n${declarations.join('\n')}\n}`];
    });
    if (!rules.length) return source;

    const json = JSON.stringify(overrides);
    const bytes = new TextEncoder().encode(json);
    const encoded = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
    const style = `<style data-koema-inspect-overrides="${encoded}">\n${rules.join('\n')}\n</style>`;
    if (/<\/head\s*>/i.test(source)) {
        return source.replace(/<\/head\s*>/i, `${style}</head>`);
    }
    if (/<body\b/i.test(source)) {
        return source.replace(/<body\b/i, `${style}<body`);
    }
    return `${style}${source}`;
}
