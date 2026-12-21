import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BRAND_USAGE,
  isBrandHelpArg,
} from '../servidor/estudio/cli/brand.mjs';
import { executarCLI } from '../servidor/estudio/cli/index.mjs';

test('OD197 · od brand · superfície de ajuda', async t => {
  await t.test('roteia help, --help e -h para o texto de uso', () => {
    assert.equal(isBrandHelpArg('help'), true);
    assert.equal(isBrandHelpArg('--help'), true);
    assert.equal(isBrandHelpArg('-h'), true);
  });

  await t.test('não trata subcomandos nem argumento ausente como ajuda', () => {
    assert.equal(isBrandHelpArg('list'), false);
    assert.equal(isBrandHelpArg('continue'), false);
    assert.equal(isBrandHelpArg(undefined), false);
  });

  await t.test('anuncia os comandos de marca e a extração determinística', () => {
    assert.match(BRAND_USAGE, /od brand list/);
    assert.match(BRAND_USAGE, /od brand create/);
    assert.match(BRAND_USAGE, /od brand continue/);
    assert.match(BRAND_USAGE, /od brand extract-from-html/);
    assert.match(BRAND_USAGE, /od brand finalize/);
  });

  await t.test('continua extração determinística pela rota da API', async () => {
    const seenRequests = [];
    const stdout = { value: '', write(chunk) { this.value += chunk; } };
    const stderr = { value: '', write(chunk) { this.value += chunk; } };
    const fetchImpl = async (url, init) => {
      seenRequests.push({ url, method: init.method, body: init.body ?? '' });
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            id: 'acme',
            projectId: 'brand-acme',
            conversationId: 'conv-acme',
            sourceUrl: 'https://example.com',
            status: 'extracting',
          };
        },
      };
    };

    const result = await executarCLI([
      'brand', 'continue', 'acme', '--daemon-url', 'http://127.0.0.1:12345', '--json',
    ], { fetchImpl, stdout, stderr });

    assert.deepEqual(seenRequests, [{
      url: 'http://127.0.0.1:12345/api/brands/acme/continue-extraction',
      method: 'POST',
      body: '',
    }]);
    assert.deepEqual(JSON.parse(stdout.value), {
      ok: true,
      id: 'acme',
      projectId: 'brand-acme',
      conversationId: 'conv-acme',
      sourceUrl: 'https://example.com',
      status: 'extracting',
    });
    assert.equal(stderr.value, '');
    assert.equal(result, 0);
  });
});
