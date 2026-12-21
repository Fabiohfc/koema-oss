import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveExportCliDeckMode } from '../servidor/estudio/exportar/exportar.mjs';

// Porta de apps/daemon/tests/export-cli-routing.test.ts:79-114.
test('OD121 · modos explícitos de página selecionam exportação sem deck', () => {
    const pageMode = resolveExportCliDeckMode({ format: 'pdf', page: true });
    assert.equal(pageMode, false);
    const noDeckMode = resolveExportCliDeckMode({ format: 'image', noDeck: true });
    assert.equal(noDeckMode, false);
});

test('OD121 · rejeita modos conflitantes ou incompatíveis com formato', () => {
    assert.throws(
        () => resolveExportCliDeckMode({ format: 'pdf', deck: true, page: true }),
        /cannot be combined/,
    );
    assert.throws(
        () => resolveExportCliDeckMode({ format: 'pptx', page: true }),
        /not valid with --format pptx/,
    );
    assert.throws(
        () => resolveExportCliDeckMode({ format: 'html', deck: true }),
        /not valid with --format html/,
    );
});
