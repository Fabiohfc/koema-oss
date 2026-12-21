import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  bindBrandProjectIntoRequestWorkspace,
  bindLocalBrandWorkspace,
} from '../servidor/estudio/sistemas-od.mjs';
import {
  getProject,
  insertProject,
  openEstudioProjectDb,
  closeEstudioProjectDb,
} from '../servidor/estudio/marca/projetos-db.mjs';

describe('OD068 · bindBrandProjectIntoRequestWorkspace', () => {
  const context = {
    workspaceId: 'workspace-local',
    workspaceMemberId: 'member-local',
    memberStatus: 'active',
  };

  test('persiste atribuição pessoal e local para membro ativo', () => {
    const writes = [];
    const bound = bindBrandProjectIntoRequestWorkspace(
      context,
      'brand-project',
      1234,
      value => writes.push(value),
    );

    assert.equal(bound, true);
    assert.deepEqual(writes, [{
      projectId: 'brand-project',
      workspaceId: 'workspace-local',
      visibility: 'personal',
      resourceState: 'active',
      createdByWorkspaceMemberId: 'member-local',
      updatedByWorkspaceMemberId: 'member-local',
      syncState: 'local_only',
      resourceHubResourceId: null,
      cloudTombstonedAt: null,
      createdAt: 1234,
      updatedAt: 1234,
    }]);
  });

  test('não grava quando o contexto está ausente', () => {
    let writes = 0;
    const bound = bindBrandProjectIntoRequestWorkspace(null, 'p', 1, () => writes++);

    assert.equal(bound, false);
    assert.equal(writes, 0);
  });

  test('não grava para membro inativo', () => {
    let writes = 0;
    const inactive = { ...context, memberStatus: 'suspended' };
    const bound = bindBrandProjectIntoRequestWorkspace(inactive, 'p', 1, () => writes++);

    assert.equal(bound, false);
    assert.equal(writes, 0);
  });

  test('persiste o vínculo no metadata do projeto do Estúdio', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'od068-'));
    const db = openEstudioProjectDb(root);
    try {
      insertProject(db, {
        id: 'brand-project',
        name: 'Brand project',
        createdAt: 1000,
        updatedAt: 1000,
        metadata: { kind: 'brand' },
      });

      assert.equal(bindLocalBrandWorkspace(db, context, 'brand-project', 1234), true);
      assert.deepEqual(getProject(db, 'brand-project').metadata.workspaceProject, {
        projectId: 'brand-project',
        workspaceId: 'workspace-local',
        visibility: 'personal',
        resourceState: 'active',
        createdByWorkspaceMemberId: 'member-local',
        updatedByWorkspaceMemberId: 'member-local',
        syncState: 'local_only',
        resourceHubResourceId: null,
        cloudTombstonedAt: null,
        createdAt: 1234,
        updatedAt: 1234,
      });
    } finally {
      closeEstudioProjectDb(db);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test.skip('OD brand route creates a team workspace projection — motivo: a Koema substitui '
    + 'workspace_projects por metadata.workspaceProject no projeto local; o substituto é exercitado '
    + 'nos três testes ativos deste describe');
  test.skip('OD brand creation leaves a project unbound before the route fix — motivo: a Koema '
    + 'registra atribuição local via metadata.workspaceProject, exercitada neste describe');
  test.skip('OD team project move uses the brand extraction projection — motivo: a Koema não tem '
    + 'hub de times nem rota de mover projeto; seu vínculo local está exercitado neste describe');
  test.skip('web useBrandExtract attaches workspace headers — motivo: caso de UI web sem '
    + 'equivalente na tela nativa da Koema');
  test.skip('web useBrandExtract omits workspace headers without context — motivo: caso de UI web '
    + 'sem equivalente na tela nativa da Koema');
});
