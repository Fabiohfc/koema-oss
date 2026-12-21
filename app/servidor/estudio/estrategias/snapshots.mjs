// Porta de apps/daemon/src/plugins/snapshots.ts e do DDL de applied_plugin_snapshots em
// apps/daemon/src/plugins/persistence.ts:57 (OpenDesign, Apache-2.0). Só o necessário
// para o task-store: criar, ler e podar Snapshots aplicados. A ligação a Run/projeto/conversa
// (linkSnapshotTo*) e o `od plugin doctor` ficam de fora (fora da linha OD169).
import { randomUUID } from 'node:crypto';

import {
  safeParseAppliedStrategyBindingV2,
  strategyPackageHashFromDigests,
} from './contratos/strategy-v2.mjs';

// porta de packages/contracts/src/plugins/manifest.ts:8
const OPEN_DESIGN_PLUGIN_SPEC_VERSION = '1.0.0';
// porta de apps/daemon/src/app-config.ts:73 (OD_SNAPSHOT_UNREFERENCED_TTL_DAYS, padrão 30)
const DEFAULT_SNAPSHOT_UNREFERENCED_TTL_DAYS = 30;

// porta de apps/daemon/src/plugins/persistence.ts:57
export function migrateAppliedPluginSnapshotStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS applied_plugin_snapshots (
      id                       TEXT PRIMARY KEY,
      project_id               TEXT NOT NULL,
      conversation_id          TEXT,
      run_id                   TEXT,
      plugin_id                TEXT NOT NULL,
      plugin_spec_version      TEXT NOT NULL DEFAULT '1.0.0',
      plugin_version           TEXT NOT NULL,
      manifest_source_digest   TEXT NOT NULL,
      strategy_json            TEXT,
      source_marketplace_id    TEXT,
      source_marketplace_entry_name TEXT,
      source_marketplace_entry_version TEXT,
      marketplace_trust        TEXT,
      resolved_source          TEXT,
      resolved_ref             TEXT,
      archive_integrity        TEXT,
      pinned_ref               TEXT,
      task_kind                TEXT NOT NULL,
      inputs_json              TEXT NOT NULL,
      resolved_context_json    TEXT NOT NULL,
      craft_requires_json      TEXT NOT NULL DEFAULT '[]',
      pipeline_json            TEXT,
      genui_surfaces_json      TEXT NOT NULL DEFAULT '[]',
      capabilities_granted     TEXT NOT NULL,
      capabilities_required    TEXT NOT NULL DEFAULT '[]',
      assets_staged_json       TEXT NOT NULL,
      connectors_required_json TEXT NOT NULL DEFAULT '[]',
      connectors_resolved_json TEXT NOT NULL DEFAULT '[]',
      mcp_servers_json         TEXT NOT NULL DEFAULT '[]',
      plugin_title             TEXT,
      plugin_description       TEXT,
      query_text               TEXT,
      status                   TEXT NOT NULL DEFAULT 'fresh',
      applied_at               INTEGER NOT NULL,
      expires_at               INTEGER,
      FOREIGN KEY (project_id)      REFERENCES projects(id)      ON DELETE CASCADE,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_snapshots_project ON applied_plugin_snapshots(project_id);
    CREATE INDEX IF NOT EXISTS idx_snapshots_run     ON applied_plugin_snapshots(run_id);
    CREATE INDEX IF NOT EXISTS idx_snapshots_plugin  ON applied_plugin_snapshots(plugin_id, plugin_version);
  `);
}

// porta de apps/daemon/src/plugins/snapshots.ts:70
// shortcut: o TTL vem de `options.snapshotUnreferencedTtlDays` (padrão 30) em vez da env do OD;
// ligar a uma configuração da Koema quando o Estúdio expuser o knob.
export function createSnapshot(db, input, options = {}) {
  // Valida antes do INSERT para nunca persistir linha que só falharia na leitura.
  const strategy = input.strategy == null
    ? undefined
    : validateStrategyBinding(input.strategy, input.pluginId, input.pluginVersion);
  const id = randomUUID();
  const now = Date.now();
  const ttlDays = options.snapshotUnreferencedTtlDays ?? DEFAULT_SNAPSHOT_UNREFERENCED_TTL_DAYS;
  // Snapshot sem Run ganha expiração; com Run já é referenciado e o GC não toca.
  const expiresAt = input.runId
    ? null
    : ttlDays > 0
      ? now + ttlDays * 24 * 60 * 60 * 1000
      : null;

  db.prepare(`
    INSERT INTO applied_plugin_snapshots (
      id, project_id, conversation_id, run_id, plugin_id, plugin_spec_version, plugin_version,
      manifest_source_digest, strategy_json, source_marketplace_id, source_marketplace_entry_name,
      source_marketplace_entry_version, marketplace_trust, resolved_source,
      resolved_ref, archive_integrity, pinned_ref, task_kind,
      inputs_json, resolved_context_json, craft_requires_json, pipeline_json, genui_surfaces_json,
      capabilities_granted, capabilities_required, assets_staged_json,
      connectors_required_json, connectors_resolved_json, mcp_servers_json,
      plugin_title, plugin_description, query_text,
      status, applied_at, expires_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'fresh', ?, ?)
  `).run(
    id,
    input.projectId,
    input.conversationId ?? null,
    input.runId ?? null,
    input.pluginId,
    input.pluginSpecVersion ?? OPEN_DESIGN_PLUGIN_SPEC_VERSION,
    input.pluginVersion,
    input.manifestSourceDigest,
    strategy ? JSON.stringify(strategy) : null,
    input.sourceMarketplaceId ?? null,
    input.sourceMarketplaceEntryName ?? null,
    input.sourceMarketplaceEntryVersion ?? null,
    input.marketplaceTrust ?? null,
    input.resolvedSource ?? null,
    input.resolvedRef ?? null,
    input.archiveIntegrity ?? null,
    input.pinnedRef ?? null,
    input.taskKind,
    JSON.stringify(input.inputs),
    JSON.stringify(input.resolvedContext),
    JSON.stringify(input.craftRequires ?? []),
    input.pipeline ? JSON.stringify(input.pipeline) : null,
    JSON.stringify(input.genuiSurfaces ?? []),
    JSON.stringify(input.capabilitiesGranted),
    JSON.stringify(input.capabilitiesRequired),
    JSON.stringify(input.assetsStaged),
    JSON.stringify(input.connectorsRequired),
    JSON.stringify(input.connectorsResolved),
    JSON.stringify(input.mcpServers),
    input.pluginTitle ?? null,
    input.pluginDescription ?? null,
    input.query ?? null,
    now,
    expiresAt,
  );

  return buildSnapshot({
    id,
    appliedAt: now,
    input: { ...input, strategy },
    status: 'fresh',
  });
}

// porta de apps/daemon/src/plugins/snapshots.ts:147
export function getSnapshot(db, snapshotId) {
  const row = db.prepare('SELECT * FROM applied_plugin_snapshots WHERE id = ?').get(snapshotId);
  if (!row) return null;
  return rowToSnapshot(row);
}

// porta de apps/daemon/src/plugins/snapshots.ts:288
// Apaga linhas com expires_at vencido. `before` força a remoção de linhas não referenciadas
// mais antigas; `retentionDays` alcança linhas cujo projeto já foi apagado. Snapshots
// presos a uma StrategyTaskExecution durável nunca entram no lote.
export function pruneExpiredSnapshots(db, options = {}) {
  const now = options.now ?? Date.now();
  const cutoff = typeof options.before === 'number' ? options.before : now;
  const hasStrategyTaskStore = Boolean(db.prepare(`
    SELECT 1 FROM sqlite_master
     WHERE type = 'table' AND name = 'strategy_task_executions'
  `).get());
  const excludeStrategyTaskSnapshot = hasStrategyTaskStore
    ? `AND NOT EXISTS (
         SELECT 1 FROM strategy_task_executions AS task
          WHERE task.snapshot_id = snapshot.id
       )`
    : '';
  const expiredIds = db.prepare(`
    SELECT snapshot.id FROM applied_plugin_snapshots AS snapshot
     WHERE snapshot.expires_at IS NOT NULL AND snapshot.expires_at <= ?
       ${excludeStrategyTaskSnapshot}
  `).all(cutoff);
  const beforeIds = typeof options.before === 'number'
    ? db.prepare(`
        SELECT snapshot.id FROM applied_plugin_snapshots AS snapshot
         WHERE snapshot.expires_at IS NULL
           AND snapshot.run_id IS NULL
           AND snapshot.applied_at <= ?
           ${excludeStrategyTaskSnapshot}
      `).all(options.before)
    : [];

  const retentionIds = [];
  if (typeof options.retentionDays === 'number' && options.retentionDays > 0) {
    const retentionCutoff = now - options.retentionDays * 24 * 60 * 60 * 1000;
    const rows = db.prepare(`
      SELECT snapshot.id AS id
        FROM applied_plugin_snapshots AS snapshot
        LEFT JOIN projects p ON p.id = snapshot.project_id
       WHERE snapshot.applied_at <= ?
         AND p.id IS NULL
         ${excludeStrategyTaskSnapshot}
    `).all(retentionCutoff);
    retentionIds.push(...rows);
  }

  const ids = [...expiredIds, ...beforeIds, ...retentionIds].map((row) => row.id);
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) return { removed: 0, ids: [] };
  const placeholders = unique.map(() => '?').join(', ');
  db.prepare(`DELETE FROM applied_plugin_snapshots WHERE id IN (${placeholders})`).run(...unique);
  return { removed: unique.length, ids: unique };
}

// porta de apps/daemon/src/plugins/snapshots.ts:364
function buildSnapshot({ id, appliedAt, input, status }) {
  return {
    snapshotId: id,
    pluginId: input.pluginId,
    pluginSpecVersion: input.pluginSpecVersion ?? OPEN_DESIGN_PLUGIN_SPEC_VERSION,
    pluginVersion: input.pluginVersion,
    manifestSourceDigest: input.manifestSourceDigest,
    ...(input.strategy ? { strategy: input.strategy } : {}),
    sourceMarketplaceId: input.sourceMarketplaceId ?? undefined,
    sourceMarketplaceEntryName: input.sourceMarketplaceEntryName ?? undefined,
    sourceMarketplaceEntryVersion: input.sourceMarketplaceEntryVersion ?? undefined,
    marketplaceTrust: input.marketplaceTrust ?? undefined,
    resolvedSource: input.resolvedSource ?? undefined,
    resolvedRef: input.resolvedRef ?? undefined,
    archiveIntegrity: input.archiveIntegrity ?? undefined,
    pinnedRef: input.pinnedRef ?? undefined,
    inputs: input.inputs,
    resolvedContext: input.resolvedContext,
    craftRequires: input.craftRequires ?? [],
    capabilitiesGranted: input.capabilitiesGranted,
    capabilitiesRequired: input.capabilitiesRequired,
    assetsStaged: input.assetsStaged,
    taskKind: input.taskKind,
    appliedAt,
    connectorsRequired: input.connectorsRequired,
    connectorsResolved: input.connectorsResolved,
    mcpServers: input.mcpServers,
    pipeline: input.pipeline,
    genuiSurfaces: input.genuiSurfaces,
    pluginTitle: input.pluginTitle,
    pluginDescription: input.pluginDescription,
    query: input.query,
    status,
  };
}

const optionalString = (value) => (value != null ? String(value) : undefined);

// porta de apps/daemon/src/plugins/snapshots.ts:407
export function rowToSnapshot(row) {
  const pipeline = parseJsonOrUndefined(row.pipeline_json);
  const pluginId = String(row.plugin_id);
  const pluginVersion = String(row.plugin_version);
  const strategy = parseStrategyBinding(row.strategy_json, pluginId, pluginVersion);
  return {
    snapshotId: String(row.id),
    pluginId,
    pluginSpecVersion: optionalString(row.plugin_spec_version),
    pluginVersion,
    manifestSourceDigest: String(row.manifest_source_digest),
    ...(strategy ? { strategy } : {}),
    sourceMarketplaceId: optionalString(row.source_marketplace_id),
    sourceMarketplaceEntryName: optionalString(row.source_marketplace_entry_name),
    sourceMarketplaceEntryVersion: optionalString(row.source_marketplace_entry_version),
    marketplaceTrust: row.marketplace_trust != null ? row.marketplace_trust : undefined,
    resolvedSource: optionalString(row.resolved_source),
    resolvedRef: optionalString(row.resolved_ref),
    archiveIntegrity: optionalString(row.archive_integrity),
    pinnedRef: optionalString(row.pinned_ref),
    inputs: parseJsonOr(row.inputs_json, {}),
    resolvedContext: parseJsonOr(row.resolved_context_json, { items: [] }),
    craftRequires: parseJsonOr(row.craft_requires_json, []),
    capabilitiesGranted: parseJsonOr(row.capabilities_granted, []),
    capabilitiesRequired: parseJsonOr(row.capabilities_required, []),
    assetsStaged: parseJsonOr(row.assets_staged_json, []),
    taskKind: row.task_kind,
    appliedAt: Number(row.applied_at),
    connectorsRequired: parseJsonOr(row.connectors_required_json, []),
    connectorsResolved: parseJsonOr(row.connectors_resolved_json, []),
    mcpServers: parseJsonOr(row.mcp_servers_json, []),
    pipeline,
    genuiSurfaces: parseJsonOr(row.genui_surfaces_json, []),
    pluginTitle: optionalString(row.plugin_title),
    pluginDescription: optionalString(row.plugin_description),
    query: optionalString(row.query_text),
    status: row.status === 'stale' ? 'stale' : 'fresh',
  };
}

// porta de apps/daemon/src/plugins/snapshots.ts:448
export class InvalidAppliedStrategySnapshotError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidAppliedStrategySnapshotError';
  }
}

// porta de apps/daemon/src/plugins/snapshots.ts:455
function parseStrategyBinding(value, pluginId, pluginVersion) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new InvalidAppliedStrategySnapshotError('Applied strategy binding must be JSON text.');
  }
  let parsed;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new InvalidAppliedStrategySnapshotError('Applied strategy binding contains invalid JSON.');
  }
  return validateStrategyBinding(parsed, pluginId, pluginVersion);
}

// porta de apps/daemon/src/plugins/snapshots.ts:473
function validateStrategyBinding(value, pluginId, pluginVersion) {
  const binding = safeParseAppliedStrategyBindingV2(value);
  if (!binding.success) {
    throw new InvalidAppliedStrategySnapshotError('Applied strategy binding failed schema validation.');
  }
  let recomputed;
  try {
    recomputed = strategyPackageHashFromDigests(binding.data.assetDigests);
  } catch {
    throw new InvalidAppliedStrategySnapshotError('Applied strategy digest roster is invalid.');
  }
  if (recomputed !== binding.data.packageHash) {
    throw new InvalidAppliedStrategySnapshotError(
      'Applied strategy package hash does not match its asset digests.',
    );
  }
  if (binding.data.id !== pluginId || binding.data.version !== pluginVersion) {
    throw new InvalidAppliedStrategySnapshotError(
      'Applied strategy binding does not match the snapshot plugin identity.',
    );
  }
  return binding.data;
}

// porta de apps/daemon/src/plugins/snapshots.ts:501
function parseJsonOr(value, fallback) {
  if (typeof value !== 'string' || value.length === 0) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

// porta de apps/daemon/src/plugins/snapshots.ts:510
function parseJsonOrUndefined(value) {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}
