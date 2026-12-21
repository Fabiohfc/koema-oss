import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';
import { criarEstudio } from '../servidor/estudio/estudio.mjs';

const projeto = { id: 'project-1', nome: 'Demo' };
const estudio = {
  listarProjetos: () => ({ projetos: [projeto] }),
  obter: id => ({
    projeto: { ...projeto, id },
    arquivos: [],
    fase: 'producao',
    sessao: 'sessao-1',
  }),
};

function criarHarness({ gate, contextoAtivo } = {}) {
  return criarMcpEstudio({
    estudio,
    raizProjetos: () => process.cwd(),
    gate,
    obterContextoAtivoAtual: contextoAtivo,
    idleMs: 0,
  });
}

describe('OD179 · create_artifact', () => {
  test('OD090 · executor MCP só grava após aprovação e devolve o resultado', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od090-mcp-'));
    const harness = {
      novaSessao: () => ({ sessao: 'sessao-od090' }),
      assinar: () => {},
      desde: () => ({ eventos: [] }),
    };
    try {
      const estudioReal = criarEstudio({ raiz: root, harness: () => harness });
      const { id, sessao } = estudioReal.criarProjeto({ nome: 'Projeto Sintético OD090', kind: 'document' });
      const projectDir = path.join(root, 'projetos', id);
      fs.writeFileSync(path.join(projectDir, 'fixture.html'), '<p>Fixture sintético</p>');
      assert.equal(estudioReal.mcpAutonomo(sessao, 'estudio', 'criar_artefato'), false);
      const chamada = {
        ferramenta: 'criar_artefato',
        argumentos: { name: 'aprovado.html', content: Buffer.from('<h1>Sintético</h1>').toString('base64'),
          encoding: 'base64', artifactManifest: { kind: 'html', renderer: 'html', exports: ['html'] } },
      };
      assert.ok(estudioReal.catalogoMcp(sessao).ferramentas.some(item => item.nome === 'criar_artefato'));
      const cartao = estudioReal.confere(chamada, { sessao });
      assert.equal(cartao.ferramenta, 'criar_artefato');
      assert.equal(fs.existsSync(path.join(projectDir, 'aprovado.html')), false);
      const result = estudioReal.chamar(cartao);
      assert.equal(result.ok, true);
      assert.equal(fs.readFileSync(path.join(projectDir, 'aprovado.html'), 'utf8'), '<h1>Sintético</h1>');
      assert.equal(JSON.parse(fs.readFileSync(path.join(projectDir, 'aprovado.html.manifest.json'), 'utf8')).entry, 'aprovado.html');
      const recusada = estudioReal.confere({ ...chamada, argumentos: { ...chamada.argumentos, name: 'recusado.html' } }, { sessao });
      assert.equal(fs.existsSync(path.join(projectDir, 'recusado.html')), false);
      assert.equal(recusada.ferramenta, 'criar_artefato');
      assert.equal(fs.existsSync(path.join(projectDir, 'recusado.html')), false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  test('resolve nome do projeto e abre cartão com criação sem sobrescrita', async () => {
    let pedido;
    const mcp = criarHarness({ gate: async action => {
      pedido = action;
      return { approval: 'card', arquivo: 'deck.html' };
    } });

    try {
      const result = await mcp.chamar('create_artifact', {
        project: 'Demo',
        name: 'deck.html',
        content: '<!doctype html><h1>Deck</h1>',
      });

      assert.equal(pedido.ferramenta, 'criar_artefato');
      assert.deepEqual(pedido.argumentos, {
        project: 'project-1',
        name: 'deck.html',
        content: '<!doctype html><h1>Deck</h1>',
        encoding: 'utf8',
      });
      assert.deepEqual(result, { approval: 'card', arquivo: 'deck.html' });
    } finally {
      mcp.fechar();
    }
  });

  test('usa o projeto ativo quando project é omitido', async () => {
    let pedido;
    const active = {
      active: true,
      projectId: 'project-1',
      projectName: 'Demo',
      fileName: null,
    };
    const mcp = criarHarness({
      contextoAtivo: async () => active,
      gate: async action => {
        pedido = action;
        return { approval: 'card' };
      },
    });

    try {
      const result = await mcp.chamar('create_artifact', {
        name: 'index.html',
        content: '<!doctype html><h1>Active</h1>',
      });

      assert.equal(pedido.argumentos.project, 'project-1');
      assert.deepEqual(result.usedActiveContext, {
        projectId: 'project-1',
        projectName: 'Demo',
        fileName: null,
        ageMs: null,
      });
    } finally {
      mcp.fechar();
    }
  });

  test('resolve id de projeto não UUID e preserva codificação base64 e manifesto', async () => {
    let pedido;
    const mcp = criarHarness({ gate: async action => {
      pedido = action;
      return { approval: 'card' };
    } });

    try {
      const result = await mcp.chamar('create_artifact', {
        project: 'project-1',
        name: 'index.html',
        content: 'PCFkb2N0eXBlIGh0bWw+',
        encoding: 'base64',
        artifactManifest: { kind: 'html', entry: 'index.html' },
      });

      assert.equal(pedido.argumentos.project, 'project-1');
      assert.equal(pedido.argumentos.encoding, 'base64');
      assert.deepEqual(pedido.argumentos.artifactManifest, {
        kind: 'html',
        entry: 'index.html',
      });
      assert.deepEqual(result, { approval: 'card' });
    } finally {
      mcp.fechar();
    }
  });

  test('rejeita campos obrigatórios ausentes antes de abrir o cartão', async () => {
    let cards = 0;
    const mcp = criarHarness({ gate: async () => {
      cards += 1;
      return { approval: 'card' };
    } });

    try {
      await assert.rejects(
        mcp.chamar('create_artifact', {
          project: 'Demo',
          content: '<!doctype html>',
        }),
        /name is required/,
      );
      assert.equal(cards, 0);
    } finally {
      mcp.fechar();
    }
  });

  test('rejeita manifesto que não seja objeto antes de abrir o cartão', async () => {
    let cards = 0;
    const mcp = criarHarness({ gate: async () => {
      cards += 1;
      return { approval: 'card' };
    } });

    try {
      await assert.rejects(
        mcp.chamar('create_artifact', {
          project: 'Demo',
          name: 'index.html',
          content: '<!doctype html>',
          artifactManifest: 'not-a-manifest',
        }),
        /artifactManifest must be an object/,
      );
      assert.equal(cards, 0);
    } finally {
      mcp.fechar();
    }
  });
});
