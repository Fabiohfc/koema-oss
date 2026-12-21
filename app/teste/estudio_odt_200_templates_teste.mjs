import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executarCLI } from '../servidor/estudio/cli/index.mjs';
import { criarEstudio } from '../servidor/estudio/estudio.mjs';

const BASE = 'http://127.0.0.1:7456';

function resposta(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

async function executar(args, responder = () => resposta(200, { ok: true })) {
  let stdout = '';
  let stderr = '';
  const chamadas = [];
  const fetchImpl = async (url, init = {}) => {
    chamadas.push({ url, init });
    return responder(url, init);
  };
  const codigo = await executarCLI(['templates', ...args], {
    endpoint: BASE,
    fetchImpl,
    stdout: { write: texto => { stdout += texto; } },
    stderr: { write: texto => { stderr += texto; } },
  });
  return { codigo, stdout, stderr, chamadas };
}

describe('OD200 · runTemplates (cli-templates.test.ts)', () => {
  test('case 1: help prints usage and does not request the API', async () => {
    const r = await executar(['help']);
    assert.equal(r.codigo, 0);
    assert.match(r.stdout, /od templates/);
    assert.match(r.stdout, /save/);
    assert.match(r.stdout, /delete/);
    assert.equal(r.chamadas.length, 0);
  });

  test('case 2: list prints id and name columns', async () => {
    const payload = { templates: [
      { id: 't-1', name: 'Cards' }, { id: 't-2', name: 'Pricing' },
    ] };
    const r = await executar(['list'], () => resposta(200, payload));
    assert.equal(r.codigo, 0);
    assert.equal(r.chamadas.length, 1);
    assert.equal(r.chamadas[0].url, `${BASE}/api/k/estudio/templates`);
    assert.match(r.stdout, /t-1\tCards/);
    assert.match(r.stdout, /t-2\tPricing/);
  });

  test('case 3: list --json emits raw response JSON', async () => {
    const payload = { templates: [{ id: 't-1', name: 'Cards', files: [] }] };
    const r = await executar(['list', '--json'], () => resposta(200, payload));
    assert.deepEqual(JSON.parse(r.stdout), payload);
  });

  test('case 4: save posts name and sourceProjectId', async () => {
    const r = await executar(['save', 'proj-1', '--name', 'Cards'], () =>
      resposta(200, { template: { id: 't-new', name: 'Cards' } }));
    assert.equal(r.codigo, 0);
    assert.equal(r.chamadas[0].init.method, 'POST');
    assert.equal(r.chamadas[0].url, `${BASE}/api/k/estudio/templates/save`);
    assert.deepEqual(JSON.parse(r.chamadas[0].init.body), {
      name: 'Cards', sourceProjectId: 'proj-1',
    });
    assert.match(r.stdout, /t-new/);
  });

  test('case 5: save forwards optional description', async () => {
    const r = await executar([
      'save', 'proj-9', '--name', 'Pricing', '--description', 'About pricing',
    ]);
    assert.deepEqual(JSON.parse(r.chamadas[0].init.body), {
      name: 'Pricing', description: 'About pricing', sourceProjectId: 'proj-9',
    });
  });

  test('case 6: save without name exits 2 without a request', async () => {
    const r = await executar(['save', 'proj-1']);
    assert.equal(r.codigo, 2);
    assert.match(r.stderr, /--name/);
    assert.equal(r.chamadas.length, 0);
  });

  test('case 7: save without projectId exits 2 without a request', async () => {
    const r = await executar(['save', '--name', 'Cards']);
    assert.equal(r.codigo, 2);
    assert.match(r.stderr, /projectId/i);
    assert.equal(r.chamadas.length, 0);
  });

  test('case 8: delete posts the template id', async () => {
    const r = await executar(['delete', 't-1']);
    assert.equal(r.codigo, 0);
    assert.equal(r.chamadas[0].init.method, 'POST');
    assert.equal(r.chamadas[0].url, `${BASE}/api/k/estudio/templates/delete`);
    assert.deepEqual(JSON.parse(r.chamadas[0].init.body), { id: 't-1' });
    assert.match(r.stdout, /t-1/);
  });

  test('case 9: delete without id exits 2 without a request', async () => {
    const r = await executar(['delete']);
    assert.equal(r.codigo, 2);
    assert.match(r.stderr, /<id>/);
    assert.equal(r.chamadas.length, 0);
  });

  test('case 10: no sub-verb prints usage and exits 2', async () => {
    const r = await executar([]);
    assert.equal(r.codigo, 2);
    assert.match(r.stdout, /od templates/);
  });

  test('case 11: unknown sub-verb returns non-zero', async () => {
    const r = await executar(['frobnicate']);
    assert.notEqual(r.codigo, 0);
    assert.match(r.stderr, /unknown subcommand/i);
    assert.equal(r.chamadas.length, 0);
  });

  test('case 12: list reports clean network errors', async () => {
    const r = await executar(['list'], async () => {
      throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    });
    assert.equal(r.codigo, 3);
    assert.match(r.stderr, /failed to reach daemon at http:\/\/127\.0\.0\.1:/);
    assert.doesNotMatch(r.stderr, /TypeError: fetch failed/);
  });

  test('case 13: save reports clean network errors', async () => {
    const r = await executar(['save', 'proj-1', '--name', 'Cards'], async () => {
      throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    });
    assert.equal(r.codigo, 3);
    assert.match(r.stderr, /failed to reach daemon at http:\/\/127\.0\.0\.1:/);
    assert.doesNotMatch(r.stderr, /TypeError: fetch failed/);
  });

  test('case 14: delete reports clean network errors', async () => {
    const r = await executar(['delete', 't-1'], async () => {
      throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    });
    assert.equal(r.codigo, 3);
    assert.match(r.stderr, /failed to reach daemon at http:\/\/127\.0\.0\.1:/);
    assert.doesNotMatch(r.stderr, /TypeError: fetch failed/);
  });

  test('case 15: save accepts projectId after --daemon-url', async () => {
    const r = await executar(['save', '--daemon-url', BASE, 'proj-1', '--name', 'Cards']);
    assert.equal(r.codigo, 0);
    assert.equal(r.chamadas.length, 1);
    assert.deepEqual(JSON.parse(r.chamadas[0].init.body), {
      name: 'Cards', sourceProjectId: 'proj-1',
    });
  });

  test('case 16: delete accepts id after --daemon-url', async () => {
    const r = await executar(['delete', '--daemon-url', BASE, 't-1']);
    assert.equal(r.codigo, 0);
    assert.deepEqual(JSON.parse(r.chamadas[0].init.body), { id: 't-1' });
  });

  test('case 17: save maps 404 to project-not-found', async () => {
    const r = await executar(['save', 'missing-project', '--name', 'Cards'], () =>
      resposta(404, { error: 'source project not found' }));
    assert.equal(r.codigo, 68);
    const envelope = JSON.parse(r.stderr.trim());
    assert.equal(envelope.error.code, 'project-not-found');
    assert.equal(envelope.error.message, 'source project not found');
  });

  test('case 18: save maps 400 to missing-input', async () => {
    const r = await executar(['save', 'proj-1', '--name', 'Cards'], () =>
      resposta(400, { error: 'name required' }));
    assert.equal(r.codigo, 67);
    const envelope = JSON.parse(r.stderr.trim());
    assert.equal(envelope.error.code, 'missing-input');
    assert.equal(envelope.error.message, 'name required');
  });
});

test('OD200 · o serviço do Estúdio snapshot, atualiza e exclui arquivos do projeto', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od200-'));
  try {
    const studio = criarEstudio({
      raiz: path.join(root, 'estudio'),
      harness: () => ({ novaSessao: () => ({ sessao: 'sess-ensaio' }), assinar: () => {} }),
    });
    const project = studio.criarProjeto({ nome: 'Projeto Sintético', kind: 'document' });
    const projectDir = path.join(root, 'estudio', 'projetos', project.id);
    fs.writeFileSync(path.join(projectDir, 'guia.txt'), 'Conteúdo 100% sintético.\n');
    const saved = studio.salvarTemplate({
      name: 'Guia Sintético', sourceProjectId: project.id, description: 'Primeira descrição',
    }).template;
    assert.deepEqual(saved.files, [{ name: 'guia.txt', content: 'Conteúdo 100% sintético.\n' }]);
    const updated = studio.salvarTemplate({
      name: 'Guia Sintético', sourceProjectId: project.id, description: 'Descrição atualizada',
    }).template;
    assert.equal(updated.id, saved.id);
    assert.equal(updated.description, 'Descrição atualizada');
    assert.equal(studio.listarTemplates().templates.length, 1);
    assert.deepEqual(studio.excluirTemplate(saved.id), { ok: true });
    assert.deepEqual(studio.listarTemplates().templates, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
