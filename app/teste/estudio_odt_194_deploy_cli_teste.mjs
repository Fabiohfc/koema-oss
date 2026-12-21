import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { executarCLI } from '../servidor/estudio/cli/index.mjs';

async function executar(args, { credencial, chamarMcp } = {}) {
  let stdout = '';
  let stderr = '';
  const codigo = await executarCLI(['deploy', ...args], {
    credenciais: credencial ? { deploy: credencial } : {},
    chamar: chamarMcp,
    stdout: { write: valor => { stdout += valor; } },
    stderr: { write: valor => { stderr += valor; } },
  });
  return { codigo, stdout, stderr };
}

const credencial = { referencia: 'cofre:deploy' };
const resposta = {
  id: 'deploy-abc',
  url: 'https://example.test',
  target: 'production',
  status: 'ready',
};

describe('OD194 · runDeploy', () => {
  test('case 1: envia target preview e o arquivo ao MCP', async () => {
    let chamada;
    const r = await executar([
      'proj-1', '--file', 'index.html', '--target', 'preview',
    ], { credencial, chamarMcp: async (...args) => { chamada = args; return resposta; } });
    assert.equal(r.codigo, 0);
    assert.deepEqual(chamada, ['deploy', {
      projectId: 'proj-1', fileName: 'index.html', providerId: 'vercel-self',
      target: 'preview',
    }]);
  });

  test('case 2: envia target production', async () => {
    let payload;
    const r = await executar([
      'proj-1', '--file', 'index.html', '--target', 'production',
    ], { credencial, chamarMcp: async (_nome, dados) => { payload = dados; return resposta; } });
    assert.equal(r.codigo, 0);
    assert.equal(payload.target, 'production');
  });

  test('case 3: omite target quando não foi informado', async () => {
    let payload;
    await executar(['proj-1', '--file', 'index.html'], {
      credencial,
      chamarMcp: async (_nome, dados) => { payload = dados; return resposta; },
    });
    assert.equal(Object.hasOwn(payload, 'target'), false);
  });

  test('case 4: rejeita target inválido sem chamar o MCP', async () => {
    let chamadas = 0;
    const r = await executar([
      'proj-1', '--file', 'index.html', '--target', 'staging',
    ], { credencial, chamarMcp: async () => { chamadas += 1; } });
    assert.equal(r.codigo, 2);
    assert.match(r.stderr, /staging/);
    assert.equal(chamadas, 0);
  });

  test('case 5: --json escreve a resposta MCP em JSON', async () => {
    const r = await executar(['proj-1', '--file', 'index.html', '--json'], {
      credencial,
      chamarMcp: async () => resposta,
    });
    assert.deepEqual(JSON.parse(r.stdout), resposta);
  });

  test('case 6a: mostra erro do MCP e retorna código não zero', async () => {
    const r = await executar(['proj-1', '--file', 'index.html'], {
      credencial,
      chamarMcp: async () => { throw new Error('fileName required'); },
    });
    assert.equal(r.codigo, 1);
    assert.match(r.stderr, /fileName required/);
  });

  test('case 6b: falha do MCP retorna código não zero', async () => {
    const r = await executar(['proj-1', '--file', 'index.html'], {
      credencial,
      chamarMcp: async () => { throw new Error('internal error'); },
    });
    assert.equal(r.codigo, 1);
  });

  test('case 7: envia provedor e opções Cloudflare', async () => {
    let payload;
    const r = await executar([
      'proj-1', '--file', 'index.html', '--provider', 'cloudflare-pages',
      '--cf-zone-id', 'zone-abc', '--cf-zone-name', 'example.com',
      '--cf-domain-prefix', 'my-project',
    ], {
      credencial,
      chamarMcp: async (_nome, dados) => { payload = dados; return resposta; },
    });
    assert.equal(r.codigo, 0);
    assert.equal(payload.providerId, 'cloudflare-pages');
    assert.deepEqual(payload.cloudflarePages, {
      zoneId: 'zone-abc', zoneName: 'example.com', domainPrefix: 'my-project',
    });
  });

  test('case 8: usa vercel-self como provedor padrão', async () => {
    let payload;
    await executar(['proj-1', '--file', 'index.html'], {
      credencial,
      chamarMcp: async (_nome, dados) => { payload = dados; return resposta; },
    });
    assert.equal(payload.providerId, 'vercel-self');
  });

  test('case 9: exige --file e não chama MCP', async () => {
    let chamadas = 0;
    const r = await executar(['proj-1'], {
      credencial,
      chamarMcp: async () => { chamadas += 1; },
    });
    assert.equal(r.codigo, 2);
    assert.match(r.stderr, /--file/i);
    assert.equal(chamadas, 0);
  });

  test('case 10: exige projectId e não chama MCP', async () => {
    let chamadas = 0;
    const r = await executar(['--file', 'index.html'], {
      credencial,
      chamarMcp: async () => { chamadas += 1; },
    });
    assert.equal(r.codigo, 2);
    assert.equal(chamadas, 0);
  });

  test('recusa deploy sem credencial do cofre antes de chamar MCP', async () => {
    let chamadas = 0;
    const r = await executar(['proj-1', '--file', 'index.html'], {
      chamarMcp: async () => { chamadas += 1; },
    });
    assert.equal(r.codigo, 2);
    assert.match(r.stderr, /credencial no cofre da Koema/);
    assert.equal(chamadas, 0);
  });
});
