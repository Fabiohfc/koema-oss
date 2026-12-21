import test from 'node:test';
import assert from 'node:assert/strict';
import {
    escapeHtmlTemplateValue,
    renderHtmlTemplateV1,
    validateHtmlTemplateV1Security,
} from '../servidor/estudio/artefatos/vivos.mjs';

test('OD105 · rejeita script elements', () => {
    assert.throws(() => validateHtmlTemplateV1Security('<div><script>alert(1)</script></div>'), /script elements/i);
});

test('OD105 · rejeita iframe elements', () => {
    assert.throws(() => validateHtmlTemplateV1Security('<iframe src="/evil.html"></iframe>'), /iframe elements/i);
});

test('OD105 · rejeita atributos srcdoc', () => {
    assert.throws(() => validateHtmlTemplateV1Security('<my-frame srcdoc="<b>x</b>"></my-frame>'), /srcdoc attributes/i);
});

test('OD105 · rejeita atributos de evento inline', () => {
    assert.throws(() => validateHtmlTemplateV1Security('<img src="x" onerror="alert(1)">'), /event handler attributes/i);
});

test('OD105 · rejeita URLs javascript', () => {
    assert.throws(() => validateHtmlTemplateV1Security('<a href="javascript:alert(1)">x</a>'), /javascript: URLs/i);
});

test('OD105 · rejeita diretivas de inserção HTML crua', () => {
    assert.throws(() => validateHtmlTemplateV1Security('<div data-od-html="x"></div>'), /raw HTML insertion directives/i);
});

test('OD105 · aceita template sem padrões executáveis', () => {
    assert.doesNotThrow(() => validateHtmlTemplateV1Security('<div class="card"><p>Hello {{ data.name }}</p></div>'));
});

test('OD105 · escapa os cinco caracteres HTML significativos', () => {
    assert.equal(escapeHtmlTemplateValue('<'), '&lt;');
    assert.equal(escapeHtmlTemplateValue('>'), '&gt;');
    assert.equal(escapeHtmlTemplateValue('&'), '&amp;');
    assert.equal(escapeHtmlTemplateValue('"'), '&quot;');
    assert.equal(escapeHtmlTemplateValue("'"), '&#39;');
});

test('OD105 · escapa ampersand antes dos outros caracteres', () => {
    assert.equal(escapeHtmlTemplateValue('<a&b>'), '&lt;a&amp;b&gt;');
});

test('OD105 · converte valores não textuais com String()', () => {
    assert.equal(escapeHtmlTemplateValue(42), '42');
    assert.equal(escapeHtmlTemplateValue(true), 'true');
    assert.equal(escapeHtmlTemplateValue(null), 'null');
});

test('OD105 · preserva texto simples', () => {
    assert.equal(escapeHtmlTemplateValue('hello world'), 'hello world');
});

test('OD105 · substitui binding de dados pelo valor escapado', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<p>Hello, {{ data.name }}!</p>',
        dataJson: { name: 'Ada' },
    });
    assert.equal(result.html, '<p>Hello, Ada!</p>');
});

test('OD105 · escapa valores para impedir injeção de marcação', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<p>{{ data.note }}</p>',
        dataJson: { note: '<script>x</script>' },
    });
    assert.equal(result.html, '<p>&lt;script&gt;x&lt;/script&gt;</p>');
});

test('OD105 · percorre chaves aninhadas por caminhos pontuados', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<p>{{ data.user.name }}</p>',
        dataJson: { user: { name: 'Grace' } },
    });
    assert.equal(result.html, '<p>Grace</p>');
});

test('OD105 · rejeita interpolação crua com chaves triplas', () => {
    assert.throws(() => renderHtmlTemplateV1({
        templateHtml: '<p>{{{ data.note }}}</p>',
        dataJson: { note: 'x' },
    }), /raw template interpolation/i);
});

test('OD105 · expande data-od-repeat uma vez por item', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<ul><li data-od-repeat="row in data.kpis"><b>{{ row.label }}</b>: {{ row.value }}</li></ul>',
        dataJson: { kpis: [{ label: 'GMV', value: '¥128' }, { label: 'Orders', value: '8,742' }] },
    });
    assert.equal(result.html, '<ul><li><b>GMV</b>: ¥128</li><li><b>Orders</b>: 8,742</li></ul>');
});

test('OD105 · trata texto literal da diretiva em conteúdo e comentários como cópia', () => {
    const prose = renderHtmlTemplateV1({
        templateHtml: '<p>Example: data-od-repeat="row in data.rows" repeats a row. {{ data.note }}</p>',
        dataJson: { note: 'ok' },
    });
    assert.equal(prose.html, '<p>Example: data-od-repeat="row in data.rows" repeats a row. ok</p>');
    const comment = renderHtmlTemplateV1({
        templateHtml: '<div><!-- use data-od-repeat="item in data.list" here --><span>{{ data.note }}</span></div>',
        dataJson: { note: 'ok' },
    });
    assert.equal(comment.html, '<div><!-- use data-od-repeat="item in data.list" here --><span>ok</span></div>');
    const mixed = renderHtmlTemplateV1({
        templateHtml: '<p>docs: data-od-repeat="x in data.y"</p><ul><li data-od-repeat="t in data.tags">{{ t }}</li></ul>',
        dataJson: { tags: ['a', 'b'] },
    });
    assert.equal(mixed.html, '<p>docs: data-od-repeat="x in data.y"</p><ul><li>a</li><li>b</li></ul>');
});

test('OD105 · preserva menção literal dentro de elemento repetido', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<ul><li data-od-repeat="row in data.rows"><span>docs: data-od-repeat="x in data.y"</span>{{ row }}</li></ul>',
        dataJson: { rows: ['a', 'b'] },
    });
    assert.equal(result.html, '<ul><li><span>docs: data-od-repeat="x in data.y"</span>a</li><li><span>docs: data-od-repeat="x in data.y"</span>b</li></ul>');
});

test('OD105 · ignora texto de diretiva em atributo citado', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: `<div title='docs data-od-repeat="x in data.y"'>{{ data.note }}</div>`,
        dataJson: { note: 'ok', y: ['a', 'b'] },
    });
    assert.equal(result.html, `<div title='docs data-od-repeat="x in data.y"'>ok</div>`);
});

test('OD105 · mantém comentários com tag igual inertes no elemento repetido', () => {
    const open = renderHtmlTemplateV1({
        templateHtml: '<ul><div data-od-repeat="row in data.rows"><!-- <div> --><span>{{ row }}</span></div></ul>',
        dataJson: { rows: ['a', 'b'] },
    });
    assert.equal(open.html, '<ul><div><!-- <div> --><span>a</span></div><div><!-- <div> --><span>b</span></div></ul>');
    const close = renderHtmlTemplateV1({
        templateHtml: '<ul><div data-od-repeat="row in data.rows"><!-- </div> --><span>{{ row }}</span></div></ul>',
        dataJson: { rows: ['a'] },
    });
    assert.equal(close.html, '<ul><div><!-- </div> --><span>a</span></div></ul>');
});

test('OD105 · ignora tag com diretiva dentro de comentário HTML', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<section><!-- <div data-od-repeat="row in data.rows">example</div> --><p>{{ data.note }}</p></section>',
        dataJson: { note: 'ok', rows: ['a', 'b'] },
    });
    assert.equal(result.html, '<section><!-- <div data-od-repeat="row in data.rows">example</div> --><p>ok</p></section>');
});

test('OD105 · rejeita elemento data-od-repeat realmente aninhado', () => {
    assert.throws(() => renderHtmlTemplateV1({
        templateHtml: '<ul><li data-od-repeat="row in data.rows"><span data-od-repeat="x in data.y">{{ x }}</span></li></ul>',
        dataJson: { rows: ['a'], y: ['b'] },
    }), /nested data-od-repeat/);
});

test('OD105 · renderiza binding simples de entradas escalares', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<ul><li data-od-repeat="tag in data.tags">{{ tag }}</li></ul>',
        dataJson: { tags: ['a', 'b', 'c'] },
    });
    assert.equal(result.html, '<ul><li>a</li><li>b</li><li>c</li></ul>');
});

test('OD105 · resolve bindings globais junto da variável do loop', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<div data-od-repeat="s in data.stages">{{ s.name }} of {{ data.total }}</div>',
        dataJson: { total: 'Q3', stages: [{ name: 'visit' }, { name: 'pay' }] },
    });
    assert.equal(result.html, '<div>visit of Q3</div><div>pay of Q3</div>');
});

test('OD105 · escapa dados vinculados ao loop', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<span data-od-repeat="r in data.rows">{{ r.note }}</span>',
        dataJson: { rows: [{ note: '<script>x</script>' }] },
    });
    assert.equal(result.html, '<span>&lt;script&gt;x&lt;/script&gt;</span>');
});

test('OD105 · não reprocessa valores interpolados', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<span data-od-repeat="r in data.rows">{{ r.note }}</span>',
        dataJson: { rows: [{ note: '{{ data.secret }}' }], secret: 'LEAKED' },
    });
    assert.equal(result.html, '<span>{{ data.secret }}</span>');
});

test('OD105 · não produz saída para array repetido vazio', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<ul><li data-od-repeat="r in data.rows">{{ r.v }}</li></ul>',
        dataJson: { rows: [] },
    });
    assert.equal(result.html, '<ul></ul>');
});

test('OD105 · encontra limites com tags iguais aninhadas', () => {
    const result = renderHtmlTemplateV1({
        templateHtml: '<div data-od-repeat="c in data.cards"><div class="inner">{{ c.t }}</div></div>',
        dataJson: { cards: [{ t: 'one' }, { t: 'two' }] },
    });
    assert.equal(result.html, '<div><div class="inner">one</div></div><div><div class="inner">two</div></div>');
});

test('OD105 · rejeita diretiva repeat aninhada', () => {
    assert.throws(() => renderHtmlTemplateV1({
        templateHtml: '<div data-od-repeat="a in data.groups"><span data-od-repeat="b in a.items">{{ b }}</span></div>',
        dataJson: { groups: [{ items: [1] }] },
    }), /nested data-od-repeat/i);
});

test('OD105 · rejeita origem de repeat que não é array', () => {
    assert.throws(() => renderHtmlTemplateV1({
        templateHtml: '<li data-od-repeat="r in data.rows">{{ r }}</li>',
        dataJson: { rows: 'oops' },
    }), /not an array/i);
});

test('OD105 · rejeita diretiva repeat malformada', () => {
    assert.throws(() => renderHtmlTemplateV1({
        templateHtml: '<li data-od-repeat="just-a-name">{{ x }}</li>',
        dataJson: {},
    }), /invalid data-od-repeat directive/i);
});
