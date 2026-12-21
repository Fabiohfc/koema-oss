#!/usr/bin/env node
// CLI do Estúdio. A instância da aplicação injeta o transporte MCP; esta entrada não contorna o harness.
// `artefato` e `export` rodam aqui (sem daemon); o resto vai para cli/index.mjs.
import path from 'node:path';
import fs from 'node:fs';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { runArtifactsCli } from '../servidor/estudio/artefatos/criar.mjs';
import {
    buildExportCliRequestBody,
    exportArtifact,
    exportRoutePath,
    resolveExportCliDeckMode,
} from '../servidor/estudio/exportar/exportar.mjs';
import { executarCLI } from '../servidor/estudio/cli/index.mjs';

const [area, ...args] = process.argv.slice(2);

// porta de apps/daemon/src/cli.ts:12547-12667 — mutações CLI exigem aceite explícito.
async function aprovarMutacaoNoTerminal({ path: rota, method }) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        process.stderr.write('mutação CLI recusada: confirmação interativa indisponível.\n');
        return false;
    }
    const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
        const resposta = await terminal.question(`${method} ${rota} — confirmar? [s/N] `);
        return ['s', 'sim', 'y', 'yes'].includes(resposta.trim().toLowerCase());
    }
    finally {
        terminal.close();
    }
}
if (area === 'artefato') {
    const httpCli = args.some((arg) => ['--daemon-url', '--project', '--name', '--input'].includes(arg))
        || args.some((arg) => ['-h', '--help'].includes(arg));
    if (httpCli) {
        const resultado = await runArtifactsCli(args, {
            cwd: process.cwd(),
            writeOut: (value) => process.stdout.write(
                typeof value === 'string' ? value : `${JSON.stringify(value)}\n`,
            ),
            writeErr: (value) => process.stderr.write(`${JSON.stringify(value)}\n`),
        });
        process.exitCode = resultado.exitCode;
    } else {
        const projeto = process.env.KOEMA_ESTUDIO_PROJETO;
        if (!projeto)
            throw new Error('defina KOEMA_ESTUDIO_PROJETO com a pasta do projeto');
        const resultado = runArtifactsCli(args, { projectDir: path.resolve(projeto) });
        process.stdout.write(`${JSON.stringify(resultado)}\n`);
    }
}
else if (area === 'export') {
    const [format = 'html', ...flags] = args;
    const val = (name) => { const i = flags.indexOf(name); return i < 0 ? undefined : flags[i + 1]; };
    const deck = resolveExportCliDeckMode({
        format,
        deck: flags.includes('--deck'),
        noDeck: flags.includes('--no-deck'),
        page: flags.includes('--page'),
    });
    if (flags.includes('--execute')) {
        const projectDir = process.env.KOEMA_ESTUDIO_PROJETO;
        const fileName = val('--file');
        if (!projectDir || !fileName) {
            throw new Error('--execute requer KOEMA_ESTUDIO_PROJETO e --file');
        }
        const root = fs.realpathSync(projectDir);
        const entry = path.resolve(root, fileName);
        if (!entry.startsWith(`${root}${path.sep}`)) {
            throw new Error('arquivo fora do projeto');
        }
        let parent = root;
        for (const segment of path.relative(root, entry).split(path.sep).slice(0, -1)) {
            parent = path.join(parent, segment);
            if (fs.existsSync(parent) && fs.lstatSync(parent).isSymbolicLink()) {
                throw new Error('link simbólico recusado');
            }
        }
        const stat = fs.lstatSync(entry);
        if (stat.isSymbolicLink() || !stat.isFile()) {
            throw new Error('arquivo do projeto não é regular');
        }
        const html = fs.readFileSync(entry, 'utf8');
        const output = path.resolve(val('--out') || `${path.basename(fileName, path.extname(fileName))}.html`);
        const result = await exportArtifact({ html, projectDir: root, entry: fileName,
            format: format === 'image' ? 'png' : format, outputPath: output });
        process.stdout.write(`${JSON.stringify({ ok: true, path: output,
            bytes: fs.statSync(output).size, format, route: exportRoutePath(format),
            result: { dependencies: result.dependencies?.length ?? 0 } })}\n`);
        process.exit(0);
    }
    // Porta de apps/daemon/src/export-cli-routing.ts:1.
    process.stdout.write(`${JSON.stringify({
        route: exportRoutePath(format),
        body: buildExportCliRequestBody({
        fileName: val('--file'),
        format,
        deck,
        imageFormat: val('--image-format'),
        title: val('--title'),
        }),
    })}\n`);
}
else {
    executarCLI(process.argv.slice(2), { approvalPort: aprovarMutacaoNoTerminal }).then(resultado => {
        if (typeof resultado === 'number') process.exitCode = resultado;
    }).catch(erro => {
        process.stderr.write(`${erro.message}\n`);
        process.exitCode = 2;
    });
}
