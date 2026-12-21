import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { buildDocumentPreview } from '../servidor/estudio/exportar/exportar.mjs';

function zip(entries) {
    const local = [];
    const central = [];
    let offset = 0;
    for (const [name, text] of Object.entries(entries)) {
        const nameBytes = Buffer.from(name);
        const bytes = Buffer.from(text);
        const compressed = deflateRawSync(bytes);
        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(8, 8);
        localHeader.writeUInt32LE(compressed.length, 18);
        localHeader.writeUInt32LE(bytes.length, 22);
        localHeader.writeUInt16LE(nameBytes.length, 26);
        local.push(localHeader, nameBytes, compressed);
        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(8, 10);
        centralHeader.writeUInt32LE(compressed.length, 20);
        centralHeader.writeUInt32LE(bytes.length, 24);
        centralHeader.writeUInt16LE(nameBytes.length, 28);
        centralHeader.writeUInt32LE(offset, 42);
        central.push(centralHeader, nameBytes);
        offset += localHeader.length + nameBytes.length + compressed.length;
    }
    const centralBytes = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(Object.keys(entries).length, 8);
    end.writeUInt16LE(Object.keys(entries).length, 10);
    end.writeUInt32LE(centralBytes.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...local, centralBytes, end]);
}

describe('OD126 · buildDocumentPreview', () => {
    test('recusa tipos que não são PDF ou documentos Office', async () => {
        await assert.rejects(
            buildDocumentPreview({ name: 'readme.txt', buffer: Buffer.from('text') }),
            (error) => error.message === 'unsupported preview type' && error.statusCode === 415,
        );
    });

    test('PDF extrai linhas, ignora vazias e limita tamanho da ferramenta', async () => {
        let called;
        const result = await buildDocumentPreview(
            { name: 'nested/report.pdf', buffer: Buffer.from('%PDF') },
            {
                tmpdir: '/tmp',
                mkdtemp: async () => '/tmp/od-preview-test',
                writeFile: async () => {},
                rm: async () => {},
                execFile: async (...args) => {
                    called = args;
                    return { stdout: 'First  \n\n Second\t\n' };
                },
            },
        );
        assert.deepEqual(result, {
            kind: 'pdf',
            title: 'report.pdf',
            sections: [{ title: 'PDF', lines: ['First', ' Second'] }],
        });
        assert.equal(called[0], 'pdftotext');
        assert.deepEqual(called[1].slice(0, 1), ['-layout']);
        assert.equal(called[2].timeout, 5000);
        assert.equal(called[2].maxBuffer, 2 * 1024 * 1024);
    });

    test('PDF sem texto retorna aviso, e falha do extrator retorna instrução de abrir/baixar', async () => {
        const base = {
            tmpdir: '/tmp',
            mkdtemp: async () => '/tmp/od-preview-test',
            writeFile: async () => {},
            rm: async () => {},
        };
        const empty = await buildDocumentPreview(
            { name: 'empty.pdf', buffer: Buffer.from('pdf') },
            { ...base, execFile: async () => ({ stdout: ' \n' }) },
        );
        assert.deepEqual(empty.sections[0].lines, ['No readable text found.']);
        const failed = await buildDocumentPreview(
            { name: 'bad.pdf', buffer: Buffer.from('pdf') },
            { ...base, execFile: async () => { throw new Error('pdftotext failed'); } },
        );
        assert.deepEqual(failed.sections[0].lines, [
            'Text preview is unavailable. Use Open or Download to inspect the PDF.',
        ]);
    });

    test('recusa PDF acima do limite de entrada', async () => {
        const input = Buffer.alloc(10 * 1024 * 1024 + 1);
        await assert.rejects(
            buildDocumentPreview({ name: 'large.pdf', buffer: input }, {
                mkdtemp: async () => '/tmp/x',
            }),
            (error) => error.message === 'document too large to preview'
                && error.statusCode === 413,
        );
    });

    test('DOCX extrai parágrafos em ordem, decodifica XML e usa texto vazio como fallback', async () => {
        const result = await buildDocumentPreview({
            name: 'memo.docx',
            buffer: zip({
                'word/document.xml': '<w:document><w:p><w:r><w:t>Hello &amp; world</w:t>'
                    + '</w:r><w:r><w:t> again</w:t></w:r></w:p><w:p><w:r><w:t>Next</w:t>'
                    + '</w:r></w:p></w:document>',
            }),
        });
        assert.deepEqual(result.sections, [{
            title: 'Document',
            lines: ['Hello & world again', 'Next'],
        }]);
        const blank = await buildDocumentPreview({
            name: 'blank.docx', buffer: zip({ 'word/document.xml': '<w:document/>' }),
        });
        assert.deepEqual(blank.sections[0].lines, ['No readable text found.']);
    });

    test('recusa DOCX com XML entities e falha se o XML principal estiver ausente', async () => {
        await assert.rejects(
            buildDocumentPreview({
                name: 'unsafe.docx',
                buffer: zip({ 'word/document.xml': '<!DOCTYPE x [<!ENTITY y "bad">]>' }),
            }),
            (error) => error.message === 'unsupported XML entities' && error.statusCode === 415,
        );
        await assert.rejects(
            buildDocumentPreview({ name: 'missing.docx', buffer: zip({}) }),
            /missing word\/document.xml/,
        );
    });

    test('PPTX ordena slides numericamente e preserva placeholder de slide sem texto', async () => {
        const result = await buildDocumentPreview({
            name: 'deck.pptx',
            buffer: zip({
                'ppt/slides/slide10.xml': '<p:sld><a:t>Ten</a:t></p:sld>',
                'ppt/slides/slide2.xml': '<p:sld><a:t>Two &lt; 3</a:t></p:sld>',
                'ppt/slides/slide1.xml': '<p:sld/>',
            }),
        });
        assert.deepEqual(result.sections, [
            { title: 'Slide 1', lines: ['No readable text found.'] },
            { title: 'Slide 2', lines: ['Two < 3'] },
            { title: 'Slide 3', lines: ['Ten'] },
        ]);
        const empty = await buildDocumentPreview({ name: 'empty.pptx', buffer: zip({}) });
        assert.deepEqual(empty.sections, [{
            title: 'Presentation', lines: ['No readable slides found.'],
        }]);
    });

    test('XLSX resolve nomes/relacionamentos, strings compartilhadas, inline e valores', async () => {
        const result = await buildDocumentPreview({
            name: 'budget.xlsx',
            buffer: zip({
                'xl/sharedStrings.xml': '<sst><si><t>Revenue &amp; costs</t></si></sst>',
                'xl/workbook.xml': '<workbook><sheets><sheet name="Annual" r:id="rId1"/>'
                    + '</sheets></workbook>',
                'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" '
                    + 'Target="worksheets/sheet1.xml"/></Relationships>',
                'xl/worksheets/sheet1.xml': '<worksheet><row>'
                    + '<c t="s"><v>0</v></c><c t="inlineStr"><is><t>Plan</t></is></c>'
                    + '<c><v>42</v></c><c t="s"><v>bad</v></c></row></worksheet>',
            }),
        });
        assert.deepEqual(result.sections, [{
            title: 'Annual', lines: ['Revenue & costs | Plan | 42'],
        }]);
    });

    test('XLSX usa fallback de worksheets e de workbook, e mantém folhas sem células legíveis', async () => {
        const fallback = await buildDocumentPreview({
            name: 'fallback.xlsx',
            buffer: zip({
                'xl/worksheets/sheet2.xml': '<worksheet><row><c><v>2</v></c></row></worksheet>',
                'xl/worksheets/sheet1.xml': '<worksheet/>',
            }),
        });
        assert.deepEqual(fallback.sections, [
            { title: 'Sheet 1', lines: ['No readable cell values found.'] },
            { title: 'Sheet 2', lines: ['2'] },
        ]);
        const empty = await buildDocumentPreview({ name: 'empty.xlsx', buffer: zip({}) });
        assert.deepEqual(empty.sections, [{
            title: 'Spreadsheet', lines: ['No readable sheets found.'],
        }]);
    });

    test('limita entrada compactada, conteúdo descompactado e tamanho individual de XML', async () => {
        const oversizedInput = Buffer.alloc(10 * 1024 * 1024 + 1);
        await assert.rejects(
            buildDocumentPreview({ name: 'large.docx', buffer: oversizedInput }),
            (error) => error.statusCode === 413,
        );
        const expanded = 'x'.repeat(50 * 1024 * 1024 + 1);
        await assert.rejects(
            buildDocumentPreview({
                name: 'expanded.docx', buffer: zip({ 'word/document.xml': expanded }),
            }),
            (error) => error.message === 'document too large to preview'
                && error.statusCode === 413,
        );
        const hugeXml = 'x'.repeat(5 * 1024 * 1024 + 1);
        await assert.rejects(
            buildDocumentPreview({
                name: 'section.docx', buffer: zip({ 'word/document.xml': hugeXml }),
            }),
            (error) => error.message === 'document section too large to preview'
                && error.statusCode === 413,
        );
    });

    test('recusa ZIP inválido', async () => {
        await assert.rejects(
            buildDocumentPreview({ name: 'invalid.docx', buffer: Buffer.from('no zip') }),
            /invalid ZIP archive/,
        );
    });
});
