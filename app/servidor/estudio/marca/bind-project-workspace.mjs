// porta de apps/daemon/src/brand-routes.ts:191
// O Estúdio é local e não tem a tabela workspace_projects do daemon. Guarda a
// mesma atribuição pessoal/local no metadata do projeto, sem publicar o recurso.
export function bindBrandProjectIntoRequestWorkspace(
  context,
  projectId,
  now,
  saveWorkspaceProject,
) {
  if (!context || context.memberStatus !== 'active') return false;

  saveWorkspaceProject({
    projectId,
    workspaceId: context.workspaceId,
    visibility: 'personal',
    resourceState: 'active',
    createdByWorkspaceMemberId: context.workspaceMemberId,
    updatedByWorkspaceMemberId: context.workspaceMemberId,
    syncState: 'local_only',
    resourceHubResourceId: null,
    cloudTombstonedAt: null,
    createdAt: now,
    updatedAt: now,
  });
  return true;
}
