import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';

import { criarEstudio, registrarEstudio } from '../servidor/estudio/estudio.mjs';
import {
  insertProject,
  openEstudioProjectDb,
} from '../servidor/estudio/marca/projetos-db.mjs';

const assets = fileURLToPath(new URL('../servidor/estudio/od/', import.meta.url));
const PROJECT_ID = '11111111-1111-4111-8111-111111111111';

function fixture(t, { falhaEnvio = false, id = PROJECT_ID } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od053-prompt-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const raiz = path.join(dir, 'estudio');
  const sent = [];
  let nextSession = 0;
  const harness = () => ({
    novaSessao: () => ({ sessao: `s_${String(++nextSession).padStart(16, '0')}` }),
    assinar: () => {},
    desde: () => ({ eventos: [] }),
    enviar: (sessao, texto, origem) => {
      if (falhaEnvio) throw new Error('falha sintética do harness');
      sent.push({ sessao, texto, origem });
      return { sessao, turno: sent.length };
    },
    memoriaPara: async () => '',
  });
  const api = criarEstudio({ raiz, harness, assets });
  fs.mkdirSync(path.join(raiz, 'projetos', id), { recursive: true });
  const db = openEstudioProjectDb(raiz);
  insertProject(db, {
    id,
    name: 'Sistema de Ensaio',
    metadata: { kind: 'brand', brandId: 'sistema-ensaio' },
    pendingPrompt: 'Continue the brand extraction for the synthetic test system.',
    createdAt: 1,
    updatedAt: 1,
  });
  return { api, db, sent };
}

describe('OD053 · consumo do pendingPrompt', () => {
  test.skip(
    'prefills chat once and clears persistence — motivo: Koema não tem compositor web ProjectView; envio está coberto nos casos locais',
  );

  test('GET do projeto é leitura pura; POST de abertura consome pendingPrompt', async t => {
    const { api, sent } = fixture(t);
    const leituras = new Map();
    const escritas = new Map();
    registrarEstudio({
      leitura: (rota, handler) => leituras.set(rota, handler),
      escrita: (rota, handler) => escritas.set(rota, handler),
    }, api);

    const query = new URLSearchParams(`id=${PROJECT_ID}`);
    const antes = await leituras.get('/api/k/estudio/projeto')(query);
    assert.equal(sent.length, 0);
    assert.equal(antes.projeto.id, PROJECT_ID);

    const depois = await escritas.get('/api/k/estudio/projeto')({ acao: 'abrir', projeto: PROJECT_ID });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].texto, 'Continue the brand extraction for the synthetic test system.');
    assert.equal(depois.projeto.id, PROJECT_ID);
  });

  test('abrir projeto envia pendingPrompt uma vez e persiste sessão/consumo', async t => {
    const { api, db, sent } = fixture(t);

    const aberto = await api.abrir(PROJECT_ID);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].texto, 'Continue the brand extraction for the synthetic test system.');
    assert.equal(sent[0].sessao, aberto.sessao);
    assert.equal(aberto.sessao, 's_0000000000000001');
    const registro = JSON.parse(fs.readFileSync(db.arquivo, 'utf8')).projetos[PROJECT_ID];
    assert.equal(registro.pendingPrompt, null);

    await api.abrir(PROJECT_ID);
    assert.equal(sent.length, 1);
  });

  // r48 c23: o projeto da marca do OD tem id `brand-<brandId>` (brands/index.ts:2033); a Koema só aceitava UUID e o
  // GET /api/k/estudio/projeto respondia 400 antes de chegar ao consumo.
  test('abrir projeto com id brand-<id> do OD (isSafeId, não UUID) envia o pendingPrompt', async t => {
    const id = 'brand-127-2c9b63';
    const { api, sent } = fixture(t, { id });
    const aberto = await api.abrir(id);
    assert.equal(sent.length, 1);
    assert.equal(aberto.projeto.id, id);
    await assert.rejects(api.abrir('../fora'), /inválido/);
  });

  test('mantém pendingPrompt se o envio falhar', async t => {
    const { api, db } = fixture(t, { falhaEnvio: true });

    await assert.rejects(api.abrir(PROJECT_ID), /falha sintética/);
    assert.equal(
      JSON.parse(fs.readFileSync(db.arquivo, 'utf8')).projetos[PROJECT_ID].pendingPrompt,
      'Continue the brand extraction for the synthetic test system.',
    );
  });
});
