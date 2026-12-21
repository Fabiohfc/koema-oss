import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { executarCLI } from '../servidor/estudio/cli/index.mjs';

function saidas() {
  let stdout = '';
  let stderr = '';
  return {
    stdout: { write: texto => { stdout += texto; } },
    stderr: { write: texto => { stderr += texto; } },
    ler: () => ({ stdout, stderr }),
  };
}

test('OD198 · Figma CLI', async t => {
  await t.test('recusa sem credencial antes de chamar o MCP', async () => {
  const io = saidas();
  let chamadas = 0;
  const resultado = await executarCLI(
    [
      'figma', 'import', '--project', 'p1',
      '--figma-url', 'https://figma.com/file/a',
    ],
    {
      credenciais: {},
      chamar: async () => { chamadas += 1; },
      ...io,
    },
  );

  assert.equal(resultado, 2);
  assert.equal(chamadas, 0);
  assert.match(io.ler().stderr, /recusado.*cofre da Koema/);
  });

  await t.test('valida projeto e fonte antes de exigir credencial', async () => {
  const semProjeto = saidas();
  const resultadoProjeto = await executarCLI(
    ['figma', 'import', '--file', 'kit.fig'],
    { ...semProjeto },
  );
  assert.equal(resultadoProjeto, 2);
  assert.match(semProjeto.ler().stderr, /--project <id> is required/);

  const semFonte = saidas();
  const resultadoFonte = await executarCLI(
    ['figma', 'import', '--project', 'p1'],
    { ...semFonte },
  );
  assert.equal(resultadoFonte, 2);
  assert.match(semFonte.ler().stderr, /one of --file.*--figma-url/);
  });

  await t.test('continua fechado sem ferramenta ligada ao gate', async () => {
  const io = saidas();
  let chamadas = 0;
  const resultado = await executarCLI(
    ['figma', 'import', '--project', 'p1', '--file', 'kit.fig'],
    {
      credenciais: { figma: { referencia: 'cofre:figma' } },
      ...io,
    },
  );

  assert.equal(resultado, 2);
  assert.equal(chamadas, 0);
  assert.match(io.ler().stderr, /ferramenta com portão de aprovação/);
  });

  await t.test(
    'emite somente JSON quando --build e --json são usados juntos',
    async () => {
      const diretorio = await mkdtemp(path.join(os.tmpdir(), 'od-figma-cli-'));
      const arquivo = path.join(diretorio, 'Mock kit.fig');
      await writeFile(arquivo, Buffer.from('fake fig bytes'));
      const io = saidas();
      const chamadas = [];
      const dados = {
        label: 'Mock kit.fig',
        snapshotDir: 'figma',
        files: ['figma/tree.json'],
        inventory: {
          decoded: true,
          nodeCount: 1,
          pageCount: 1,
          frameCount: 1,
          componentCount: 0,
          colors: ['#3366ff'],
          fonts: [],
          assetCount: 0,
          hasThumbnail: false,
          warnings: [],
        },
        contextPath: 'figma/DESIGN-context.md',
        suggestedPrompt: 'Build from figma/DESIGN-context.md',
      };

      try {
        const resultado = await executarCLI(
          [
            'figma', 'import', '--project', 'project-1', '--file', arquivo,
            '--build', '--json',
          ],
          {
            chamar: async (ferramenta, argumentos) => {
              chamadas.push({ ferramenta, argumentos });
              return ferramenta === 'figma_import'
                ? dados
                : { runId: 'run-1', status: 'queued' };
            },
            ...io,
          },
        );

        assert.equal(resultado, 0);
        assert.equal(io.ler().stderr, '');
        assert.doesNotMatch(io.ler().stdout, /\[figma\]/);
        const payload = JSON.parse(io.ler().stdout);
        assert.equal(payload.label, 'Mock kit.fig');
        assert.equal(payload.build.runId, 'run-1');
        assert.deepEqual(chamadas.map(item => item.ferramenta), [
          'figma_import',
          'start_run',
        ]);
        assert.deepEqual(chamadas[0].argumentos, {
          project: 'project-1',
          fileName: 'Mock kit.fig',
          fileBase64: Buffer.from('fake fig bytes').toString('base64'),
        });
      } finally {
        await rm(diretorio, { recursive: true, force: true });
      }
    },
  );
});
