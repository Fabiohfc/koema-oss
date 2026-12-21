// D1023 · visão do modelo local: o llama-swap lista os modelos sem `architecture`; quem declara as entradas é o servidor do modelo
// carregado (mesma porta dos slots). Sem isso o inkling-26b com mmproj aparecia como "não lê imagem".
// Rodar: node --test teste/d1023_visao_do_motor_carregado_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarModelos } from '../servidor/modelos/loja.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'd1023-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

function loja(entradasDoMotor) {
  const raiz = path.join(TMP, String(Math.random()).slice(2)), pol = path.join(raiz, 'routing-policy.json'), semente = path.join(raiz, 'semente.json');
  fs.mkdirSync(raiz, { recursive: true });
  fs.writeFileSync(pol, JSON.stringify({ version: 1, default_model: 'a', models: { a: {}, b: {} }, evaluations: [] }));
  fs.writeFileSync(semente, JSON.stringify({ modelos: {} }));
  const buscar = async (url) => {
    const corpo = url === 'http://127.0.0.1:1/v1/models' ? { data: [{ id: 'a', status: { value: 'loaded' } }, { id: 'b', status: { value: 'unloaded' } }] }
      : url.endsWith('/running') ? { running: [{ model: 'a', state: 'ready', proxy: 'http://127.0.0.1:10003' }] }
      : url === 'http://127.0.0.1:10003/slots' ? [{ is_processing: false }]
      : url === 'http://127.0.0.1:10003/v1/models' && entradasDoMotor ? { data: [{ id: 'a', architecture: { input_modalities: entradasDoMotor } }] } : null;
    return { ok: corpo !== null, json: async () => corpo };
  };
  return criarModelos({ dir: path.join(raiz, 'estado'), politica: pol, semente, llm: 'http://127.0.0.1:1', buscar, filas: () => [], agora: () => Date.now() });
}

test('modelo carregado cujo servidor declara imagem: visao true; o que não está carregado segue null', async () => {
  const v = await loja(['text', 'image']).vivo();
  assert.equal(v.carregado, 'a');
  assert.equal(v.modelos.a.visao, true);
  assert.equal(v.modelos.b.visao, null);
});

test('servidor do modelo diz só texto: visao false; sem resposta do servidor: null (não inventa)', async () => {
  assert.equal((await loja(['text']).vivo()).modelos.a.visao, false);
  assert.equal((await loja(null).vivo()).modelos.a.visao, null);
});
