import assert from 'node:assert/strict';
import test from 'node:test';
import { criarArmazenamentoPrevia, politicaPrevia } from '../servidor/estudio/preview-doc.mjs';

test('documento de prévia tem URL opaca, expiração e limites', () => {
    let agora = 1_000;
    const store = criarArmazenamentoPrevia({ agora: () => agora });
    const url = store.guardar('<!doctype html><p>ensaio</p>');
    const chave = url.split('/').at(-1);
    assert.match(url, /^\/api\/k\/estudio\/preview-doc\/[A-Za-z0-9_-]{32}$/);
    assert.equal(store.obter(chave), '<!doctype html><p>ensaio</p>');
    agora += 10 * 60 * 1000;
    assert.equal(store.obter(chave), null);
    assert.throws(() => store.guardar('  '), { status: 400 });
    assert.throws(() => store.guardar('x'.repeat(20 * 1024 * 1024 + 1)), { status: 413 });
});

test('política da prévia permite recursos da base e bloqueia rede e formulários', () => {
    const csp = politicaPrevia('<base href="http://127.0.0.1:38081/arquivo/">');
    assert.match(csp, /script-src 'unsafe-inline'/);
    assert.match(csp, /img-src data: blob: http:\/\/127\.0\.0\.1:38081/);
    assert.match(csp, /connect-src 'none'/);
    assert.match(csp, /form-action 'none'/);
    assert.match(politicaPrevia('<html>'), /base-uri 'self'/);
});
