import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMcpEstudio } from '../servidor/estudio/mcp/index.mjs';

const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'od181-'));
test.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
const diretorioProjeto = path.join(raiz, 'p1');
fs.mkdirSync(path.join(diretorioProjeto, 'codex-product'), { recursive: true });
fs.writeFileSync(path.join(diretorioProjeto, 'codex-product', 'index.html'), '<h1>Demo</h1>');

const estudio = {
  listarProjetos: () => ({ projetos: [{ id: 'p1', nome: 'Demo' }] }),
  obter: id => ({ projeto: { id, nome: 'Demo' }, arquivos: [], fase: 'producao' }),
};

test('OD181 · delete_file envia caminho aninhado ao gate do projeto resolvido', async () => {
  let pedido;
  const mcp = criarMcpEstudio({
    estudio,
    raizProjetos: () => diretorioProjeto,
    gate: async valor => {
      pedido = valor;
      return { aprovacao: 'card', ...valor };
    },
  });

  const result = await mcp.chamar('delete_file', {
    project: 'Demo',
    path: 'codex-product/index.html',
  });

  assert.equal(pedido.argumentos.projeto, 'p1');
  assert.equal(pedido.argumentos.caminho, 'codex-product/index.html');
  assert.equal(result.aprovacao, 'card');
  assert.equal(fs.existsSync(path.join(diretorioProjeto, 'codex-product', 'index.html')), true);
  mcp.fechar();
});

test('OD181 · delete_file recusa caminho ausente antes do gate', async () => {
  let chamouGate = false;
  const mcp = criarMcpEstudio({
    estudio,
    raizProjetos: () => diretorioProjeto,
    gate: async () => { chamouGate = true; },
  });

  await assert.rejects(
    mcp.chamar('delete_file', { project: 'Demo' }),
    /path is required/,
  );
  assert.equal(chamouGate, false);
  mcp.fechar();
});

test.skip(
  'OD181 · mapeia erro daemon estruturado — motivo: gate do Estúdio substitui o HTTP; gate testado acima.',
);

test.skip(
  'OD181 · preserva erro daemon não JSON — motivo: gate do Estúdio substitui o HTTP; gate testado acima.',
);
