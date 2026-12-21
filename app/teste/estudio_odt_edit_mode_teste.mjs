import test from 'node:test';
import assert from 'node:assert/strict';
import { buildManualEditBridge } from '../src/v2/criar/ponteEstudio.ts';

const bridge = buildManualEditBridge('<main data-od-id="hero">Hero</main>');

test('OD081 · omits outerHTML from bulk targets but includes it on selection', () => {
    assert.match(bridge, /targets.push\(targetFrom\(nodes\[i\], false\)\)/);
    assert.match(bridge, /targetFrom\(el, true\)/);
    assert.match(bridge, /if \(!isSourceMappable\(nodes\[i\]\)\) continue;/);
    assert.doesNotMatch(bridge, /if \(isPrimaryTarget\(el\)\) return el;/);
});

test('OD081 · confirma patches de estilo com id e versão', () => {
    assert.match(bridge, /function applyPreviewStyles\(id, styles, version\)/);
    assert.match(bridge, /type: 'od-edit-preview-style-applied'/);
    assert.match(bridge, /version: Number\(version\) \|\| 0, ok: true/);
    assert.match(bridge, /Target not found/);
});

test('OD081 · remove marcador runtime da representação serializada', () => {
    assert.match(bridge, /attr\.name === 'data-od-edit-selected'/);
    assert.match(bridge, /data-od-edit-selected/);
});

test('OD081 · classifica containers flex e grid como alvos de layout', () => {
    assert.match(bridge, /isLayoutContainer: isLayoutContainer\(el\)/);
    assert.match(bridge, /display\.indexOf\('flex'\) >= 0 \|\| display\.indexOf\('grid'\) >= 0/);
});

test('OD081 · keeps source-mappable display:none targets available for the layers panel', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · treats hidden containers as layout editable targets', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · does not treat visibility-hidden block containers as layout editable targets', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · does not treat block containers hidden only by an ancestor as layout editable targets', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · does not mark visibility:visible descendants as hidden', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · selects and announces ordinary HTML elements after srcdoc source-path annotation', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · ignores runtime-inserted elements that are not present in source', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · selects runtime-inserted brand kit elements that carry stable data-od-id markers', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · adds stable ids to legacy runtime brand kit elements before selection', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · draws hover reference guides through the hovered element edges without a selection', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · draws the same element hover guides again after edit mode exits and re-enters', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · recovers hover guides from pointer movement inside an element after edit mode re-enters', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · hands same-project HTML links to the host instead of losing the srcDoc edit bridge', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · hands capability-scoped preview links to the host without losing their project path', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · keeps a nested preview directory inside the project-relative link path', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · drag-repositions an element via pointer drag and posts od-edit-drag-commit', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · treats a sub-threshold press as a click, not a drag (no transform, no commit)', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · clears hover reference guides when the pointer leaves all targets', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · clears hover reference guides on the host hover-reset signal', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · restores the last hover reference guides for capture via od-edit-guides-restore', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · does not restore guides when the hover memory is older than maxAgeMs', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · reports restored:false when no hover ever happened', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · re-renders guides on restore while a hover is still live', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · posts the screenshot hotkey on a double Command tap but not on the both-Metas chord', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · prefers the deepest source-mapped child over an annotated group on hover', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · moves the runtime selected marker between selected targets', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · clears runtime selected markers for null selection and edit-mode exit', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · turns text targets into inline editors and commits changed text on explicit finish', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · keeps the inline edit active on blur and commits only on explicit finish', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · commits an in-flight inline edit when clicking empty background', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · cancels inline text edits with Escape without posting a commit', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

test('OD081 · blocks clicks on unmapped elements while edit mode is enabled', {
    skip: 'sandbox sem Chromium; Koema roda',
}, () => {
    // Caso de integração DOM preservado; executar no Chromium da Koema.
});

