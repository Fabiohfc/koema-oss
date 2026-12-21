import test from 'node:test';
import assert from 'node:assert/strict';
import {
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import {
    criarEstudioOnda3,
    registrarEstudioOnda3,
} from '../servidor/estudio/artefatos/rotas.mjs';
import { importClaudeDesignZip } from '../servidor/estudio/exportar/import_claude_design_zip.mjs';

function buildZip(entries) {
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;
    for (const entry of entries) {
        const method = entry.method ?? 8;
        const name = Buffer.from(entry.name, 'utf8');
        const compressed = method === 0 ? entry.body : deflateRawSync(entry.body);
        const crc = Buffer.alloc(4);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(method, 8);
        crc.copy(local, 14);
        local.writeUInt32LE(compressed.length, 18);
        local.writeUInt32LE(entry.body.length, 22);
        local.writeUInt16LE(name.length, 26);
        localChunks.push(local, name, compressed);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(method, 10);
        crc.copy(central, 16);
        central.writeUInt32LE(compressed.length, 20);
        central.writeUInt32LE(
            entry.falsifyCentralUncompressed ? 0 : entry.body.length,
            24,
        );
        central.writeUInt16LE(name.length, 28);
        central.writeUInt32LE(offset, 42);
        centralChunks.push(central, name);
        offset += local.length + name.length + compressed.length;
    }
    const localBlob = Buffer.concat(localChunks);
    const centralBlob = Buffer.concat(centralChunks);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralBlob.length, 12);
    eocd.writeUInt32LE(localBlob.length, 16);
    return Buffer.concat([localBlob, centralBlob, eocd]);
}

async function inTempAsync(run) {
    const root = mkdtempSync(path.join(os.tmpdir(), 'od123-zip-'));
    try {
        return await run(root);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

test('OD123 · Claude ZIP imports a zero-byte deflate entry', async () => {
    await inTempAsync(async (root) => {
        const zipPath = path.join(root, 'in.zip');
        const projectDir = path.join(root, 'project');
        writeFileSync(zipPath, buildZip([
            { name: 'index.html', body: Buffer.from('<html></html>') },
            { name: 'docs/empty.md', body: Buffer.alloc(0) },
        ]));
        const result = await importClaudeDesignZip(zipPath, projectDir);
        assert.equal(result.entryFile, 'index.html');
        assert.deepEqual(result.files.sort(), ['docs/empty.md', 'index.html']);
        assert.equal(readFileSync(path.join(projectDir, 'docs/empty.md')).length, 0);
    });
});

test('OD123 · Claude ZIP preserves payload when central size is zero', async () => {
    await inTempAsync(async (root) => {
        const body = Buffer.from('# streamed entry\n\n' + 'x'.repeat(4096) + '\n');
        const zipPath = path.join(root, 'in.zip');
        const projectDir = path.join(root, 'project');
        writeFileSync(zipPath, buildZip([
            { name: 'index.html', body: Buffer.from('<html></html>') },
            { name: 'docs/streamed.md', body, falsifyCentralUncompressed: true },
        ]));
        const result = await importClaudeDesignZip(zipPath, projectDir);
        assert.ok(result.files.includes('docs/streamed.md'));
        assert.ok(readFileSync(path.join(projectDir, 'docs/streamed.md')).equals(body));
    });
});

test('OD123 · Claude ZIP rejects decoded entries over the per-file limit', async () => {
    await inTempAsync(async (root) => {
        const oversized = Buffer.alloc(25 * 1024 * 1024 + 1, 0x61);
        const zipPath = path.join(root, 'in.zip');
        writeFileSync(zipPath, buildZip([
            { name: 'index.html', body: Buffer.from('<html></html>') },
            {
                name: 'docs/oversize.bin',
                body: oversized,
                falsifyCentralUncompressed: true,
            },
        ]));
        await assert.rejects(importClaudeDesignZip(zipPath, path.join(root, 'project')));
    });
});

test('OD123 · Claude ZIP accepts more than 500 files', async () => {
    await inTempAsync(async (root) => {
        const entries = [{ name: 'index.html', body: Buffer.from('<html></html>') }];
        for (let i = 0; i < 600; i += 1) {
            entries.push({ name: `assets/icon-${i}.svg`, body: Buffer.from(`<svg>${i}</svg>`) });
        }
        const zipPath = path.join(root, 'in.zip');
        const projectDir = path.join(root, 'project');
        writeFileSync(zipPath, buildZip(entries));
        const result = await importClaudeDesignZip(zipPath, projectDir);
        assert.equal(result.entryFile, 'index.html');
        assert.equal(readdirSync(path.join(projectDir, 'assets')).length, 600);
    });
});

test('OD123 · Claude ZIP rejects paths that escape the project', async () => {
    await inTempAsync(async (root) => {
        const zipPath = path.join(root, 'in.zip');
        writeFileSync(zipPath, buildZip([
            { name: '../outside.txt', body: Buffer.from('unsafe') },
            { name: 'index.html', body: Buffer.from('<html></html>') },
        ]));
        await assert.rejects(
            importClaudeDesignZip(zipPath, path.join(root, 'project')),
            /invalid file name/,
        );
    });
});

test('OD123 · Claude ZIP requires an HTML entry file', async () => {
    await inTempAsync(async (root) => {
        const zipPath = path.join(root, 'in.zip');
        writeFileSync(zipPath, buildZip([
            { name: 'README.md', body: Buffer.from('no document') },
        ]));
        await assert.rejects(
            importClaudeDesignZip(zipPath, path.join(root, 'project')),
            /zip does not contain an HTML file/,
        );
    });
});

const canvasWithWheelAndGesture = `
function DCViewport() {
  const tf = { current: { x: 0, y: 0, scale: 1 } };
  const apply = () => {};
  const zoomAt = () => {};
  React.useEffect(() => {
    // Mouse-wheel vs trackpad-scroll heuristic. A physical wheel sends
    // line-mode deltas (Firefox) or large integer pixel deltas with no X
    // component (Chrome/Safari, typically multiples of 100/120). Trackpad
    // two-finger scroll sends small/fractional pixel deltas, often with
    // non-zero deltaX. ctrlKey is set by the browser for trackpad pinch.
    const isMouseWheel = (e) =>
      e.deltaMode !== 0 ||
      (e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 40);
    const onWheel = (e) => {
      e.preventDefault();
      if (isGesturing) return; // Safari: gesture* owns the pinch — discard concurrent wheels
      if ((e.ctrlKey || e.metaKey) && !isMouseWheel(e)) {
        // trackpad pinch, or ctrl/cmd + smooth-scroll mouse. Notched
        // wheels fall through to the fixed-step branch below.
        zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01));
      } else if (isMouseWheel(e)) {
        // notched mouse wheel — fixed-ratio step per click
        zoomAt(e.clientX, e.clientY, Math.exp(-Math.sign(e.deltaY) * 0.18));
      } else {
        // trackpad two-finger scroll — pan
        tf.current.x -= e.deltaX;
        tf.current.y -= e.deltaY;
        apply();
      }
    };

    // Safari sends native gesture* events for trackpad pinch with a smooth
    // e.scale; preferring these over the ctrl+wheel fallback gives a much
    // better feel there. No-ops on other browsers. Safari also fires
    // ctrlKey wheel events during the same pinch — isGesturing makes
    // onWheel drop those entirely so they neither zoom nor pan.
    let gsBase = 1;
    let isGesturing = false;
    const onGestureStart = (e) => { e.preventDefault(); isGesturing = true; gsBase = tf.current.scale; };
    const onGestureChange = (e) => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, (gsBase * e.scale) / tf.current.scale);
    };
    const onGestureEnd = (e) => { e.preventDefault(); isGesturing = false; };
  });
}
`;

test('OD123 · Claude ZIP normalizes the design canvas wheel and gesture handlers', async () => {
    await inTempAsync(async (root) => {
        const zipPath = path.join(root, 'in.zip');
        const projectDir = path.join(root, 'project');
        writeFileSync(zipPath, buildZip([
            { name: 'index.html', body: Buffer.from('<html></html>') },
            { name: 'design-canvas.jsx', body: Buffer.from(canvasWithWheelAndGesture) },
        ]));
        const result = await importClaudeDesignZip(zipPath, projectDir);
        assert.ok(result.files.includes('design-canvas.jsx'));
        const written = readFileSync(
            path.join(projectDir, 'design-canvas.jsx'),
            'utf8',
        );
        assert.ok(!written.includes('const isMouseWheel'));
        assert.ok(!written.includes('(gsBase * e.scale) / tf.current.scale'));
        assert.ok(written.includes('const panByWheel = (e) =>'));
        assert.ok(written.includes('if (e.ctrlKey || e.metaKey)'));
        assert.ok(written.includes('const isNotchedWheel = (e) =>'));
        assert.ok(written.includes('Math.exp(-Math.sign(e.deltaY) * 0.18)'));
        assert.ok(written.includes('Math.exp(-e.deltaY * 0.01)'));
        assert.ok(written.includes("const limit = axis === 'y' ? 72 : 160;"));
    });
});

test('OD123 · Claude ZIP warns and preserves source when wheel template drifts', async () => {
    await inTempAsync(async (root) => {
        const drifted = `
function DCViewport() {
\tReact.useEffect(() => {
\t\t// Wheel routing: distinguish trackpad pan from notched mouse wheel zoom.
\t\tconst onWheel = (e) => {
\t\t\te.preventDefault();
\t\t};
\t});
}
`;
        const zipPath = path.join(root, 'in.zip');
        const projectDir = path.join(root, 'project');
        writeFileSync(zipPath, buildZip([
            { name: 'index.html', body: Buffer.from('<html></html>') },
            { name: 'design-canvas.jsx', body: Buffer.from(drifted) },
        ]));
        const warnings = [];
        const originalWarn = console.warn;
        console.warn = (...args) => warnings.push(args);
        try {
            await importClaudeDesignZip(zipPath, projectDir);
        } finally {
            console.warn = originalWarn;
        }
        assert.equal(
            readFileSync(path.join(projectDir, 'design-canvas.jsx'), 'utf8'),
            drifted,
        );
        assert.equal(warnings.length, 1);
        assert.equal(typeof warnings[0][0], 'string');
        assert.ok(warnings[0][0].includes('[claude-design-import]'));
        assert.ok(warnings[0][0].includes('design-canvas.jsx'));
    });
});

test('OD123 · Claude ZIP warns when only gesture template drifts', async () => {
    await inTempAsync(async (root) => {
        const partialDrift = `
function DCViewport() {
  React.useEffect(() => {
    // Mouse-wheel vs trackpad-scroll heuristic. Keep this on the host so
    // an embedded export still routes Cmd+wheel through host zoom.
    const onWheel = (e) => {
      e.preventDefault();
    };

    // (Reworded) Safari trackpad pinch via native gesture* events.
    let isGesturing = false;
    const onGestureStart = (e) => { e.preventDefault(); isGesturing = true; };
    const onGestureChange = (e) => { e.preventDefault(); };
    const onGestureEnd = (e) => { e.preventDefault(); isGesturing = false; };
  });
}
`;
        const zipPath = path.join(root, 'in.zip');
        const projectDir = path.join(root, 'project');
        writeFileSync(zipPath, buildZip([
            { name: 'index.html', body: Buffer.from('<html></html>') },
            { name: 'design-canvas.jsx', body: Buffer.from(partialDrift) },
        ]));
        const warnings = [];
        const originalWarn = console.warn;
        console.warn = (...args) => warnings.push(args);
        try {
            await importClaudeDesignZip(zipPath, projectDir);
        } finally {
            console.warn = originalWarn;
        }
        const written = readFileSync(
            path.join(projectDir, 'design-canvas.jsx'),
            'utf8',
        );
        assert.ok(written.includes('const panByWheel = (e) =>'));
        assert.ok(written.includes('if (e.ctrlKey || e.metaKey)'));
        assert.ok(written.includes('(Reworded) Safari trackpad pinch'));
        assert.ok(warnings.some((args) => String(args[0]).includes('gesture-handler')));
    });
});

test('OD123 · import-zip route writes into the managed project', async () => {
    await inTempAsync(async (root) => {
        const projectRoot = path.join(root, 'projects');
        const zip = buildZip([
            { name: 'index.html', body: Buffer.from('<main>imported</main>') },
        ]);
        const handlers = new Map();
        const router = {
            leitura: (route, handler) => handlers.set(`GET ${route}`, handler),
            escrita: (route, handler) => handlers.set(`POST ${route}`, handler),
        };
        const api = criarEstudioOnda3({
            raizProjetos: projectRoot,
            raizDados: path.join(root, 'data'),
        });
        try {
            registrarEstudioOnda3(router, api);
            const handler = handlers.get('POST /api/k/estudio/import-zip');
            assert.equal(typeof handler, 'function');
            const result = await handler({
                projeto: '123e4567-e89b-12d3-a456-426614174000',
                arquivo: zip.toString('base64'),
            });
            assert.equal(result.entryFile, 'index.html');
            assert.equal(
                readFileSync(
                    path.join(projectRoot, '123e4567-e89b-12d3-a456-426614174000', 'index.html'),
                    'utf8',
                ),
                '<main>imported</main>',
            );
        } finally {
            await api.chatMaintenance.stop();
        }
    });
});
