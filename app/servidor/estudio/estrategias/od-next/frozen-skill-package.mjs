// Porta da parte de armazenamento de apps/daemon/src/strategies/od-next/frozen-skill-package.ts
// (OpenDesign, Apache-2.0): o pacote congelado de Skills que o task-store grava e relê
// verificando identidade e digests. A captura a partir do catálogo e a materialização em
// disco (captureFrozenSkillPackage*, materializeFrozenSkillPackage) não pertencem à OD169.
import { createHash } from 'node:crypto';
import path from 'node:path';

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:26
export const OD_NEXT_FROZEN_SKILL_PACKAGE_SCHEMA = 'open-design.od-next-frozen-skill-package/v1';
const MAX_SKILL_COUNT = 8;
const MAX_SIDE_FILE_COUNT = 32;
const MAX_SKILL_BODY_BYTES = 256 * 1024;
const MAX_SIDE_FILE_BYTES = 256 * 1024;
const MAX_PACKAGE_BYTES = 1024 * 1024;

// porta de apps/daemon/src/skills.ts:28
const SKILL_ID_ALIASES = Object.freeze({
  'editorial-collage': 'open-design-landing',
  'editorial-collage-deck': 'open-design-landing-deck',
  'taste-skill': 'design-taste-frontend',
});

// porta de apps/daemon/src/skills.ts:139
function resolveSkillId(id) {
  if (typeof id !== 'string' || id.length === 0) return id;
  return SKILL_ID_ALIASES[id] ?? id;
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:74
export class InvalidFrozenSkillPackageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidFrozenSkillPackageError';
  }
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:276
export function createEmptyFrozenSkillPackage() {
  return createFrozenSkillPackage([]);
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:280
function createFrozenSkillPackage(selections) {
  const packageWithoutIdentity = {
    schema: OD_NEXT_FROZEN_SKILL_PACKAGE_SCHEMA,
    selections,
  };
  return {
    ...packageWithoutIdentity,
    identity: digestUtf8(canonicalJson(packageIdentityInput(packageWithoutIdentity))),
  };
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:293
export function migrateFrozenSkillPackageStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS strategy_task_frozen_skill_packages (
      task_execution_id TEXT PRIMARY KEY,
      schema TEXT NOT NULL,
      identity TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      FOREIGN KEY(task_execution_id) REFERENCES strategy_task_executions(task_execution_id)
        ON DELETE CASCADE
    );
  `);
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:306
export function insertFrozenSkillPackage(db, taskExecutionId, frozen) {
  const verified = verifyFrozenSkillPackage(frozen);
  db.prepare(`
    INSERT INTO strategy_task_frozen_skill_packages (
      task_execution_id, schema, identity, payload_json
    ) VALUES (?, ?, ?, ?)
  `).run(taskExecutionId, verified.schema, verified.identity, canonicalJson(verified));
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:319
export function getFrozenSkillPackage(db, taskExecutionId) {
  const row = db.prepare(`
    SELECT schema, identity, payload_json AS payloadJson
      FROM strategy_task_frozen_skill_packages
     WHERE task_execution_id = ?
  `).get(taskExecutionId);
  if (!row) {
    throw new InvalidFrozenSkillPackageError(
      'Mapped OD Next task is missing its frozen Skill package.',
    );
  }
  if (
    row.schema !== OD_NEXT_FROZEN_SKILL_PACKAGE_SCHEMA
    || typeof row.identity !== 'string'
    || typeof row.payloadJson !== 'string'
  ) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill package row is malformed.');
  }
  let parsed;
  try {
    parsed = JSON.parse(row.payloadJson);
  } catch {
    throw new InvalidFrozenSkillPackageError('Frozen Skill package JSON is malformed.');
  }
  const verified = verifyFrozenSkillPackage(parsed);
  if (verified.identity !== row.identity) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill package identity is tampered.');
  }
  return verified;
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:826
function verifyFrozenSkillPackage(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill package must be an object.');
  }
  if (
    value.schema !== OD_NEXT_FROZEN_SKILL_PACKAGE_SCHEMA
    || typeof value.identity !== 'string'
    || !Array.isArray(value.selections)
  ) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill package shape is invalid.');
  }
  if (value.selections.length > MAX_SKILL_COUNT) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill package has too many selections.');
  }
  const selections = value.selections.map((selection) => verifySelection(selection));
  const ids = selections.map((selection) => selection.canonicalId);
  if (new Set(ids).size !== ids.length) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill package contains duplicate selections.');
  }
  const materializedRoots = selections.map((selection) => frozenSkillMaterializedRoot(selection));
  if (new Set(materializedRoots).size !== materializedRoots.length) {
    throw new InvalidFrozenSkillPackageError(
      'Frozen Skill package contains colliding materialization roots.',
    );
  }
  const packageBytes = selections.reduce(
    (total, selection) => total
      + selection.bodyByteLength
      + selection.files.reduce((sum, file) => sum + file.byteLength, 0),
    0,
  );
  if (packageBytes > MAX_PACKAGE_BYTES) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill package exceeds its byte limit.');
  }
  const expected = digestUtf8(canonicalJson(packageIdentityInput({
    schema: value.schema,
    selections,
  })));
  if (value.identity !== expected) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill package digest mismatch.');
  }
  return { schema: value.schema, identity: value.identity, selections };
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:878
function verifySelection(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill selection is malformed.');
  }
  const selection = value;
  if (
    typeof selection.canonicalId !== 'string'
    || typeof selection.name !== 'string'
    || typeof selection.body !== 'string'
    || typeof selection.bodyByteLength !== 'number'
    || typeof selection.bodyDigest !== 'string'
    || !Array.isArray(selection.files)
  ) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill selection shape is invalid.');
  }
  if (
    !selection.canonicalId.trim()
    || resolveSkillId(selection.canonicalId) !== selection.canonicalId
    || !selection.name.trim()
    || /[\r\n]/.test(selection.name)
    || selection.name.length > 256
    || selection.bodyByteLength > MAX_SKILL_BODY_BYTES
    || selection.files.length > MAX_SIDE_FILE_COUNT
  ) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill selection bounds are invalid.');
  }
  if (
    Buffer.byteLength(selection.body, 'utf8') !== selection.bodyByteLength
    || digestUtf8(selection.body) !== selection.bodyDigest
  ) {
    throw new InvalidFrozenSkillPackageError(`Frozen Skill ${selection.canonicalId} body is tampered.`);
  }
  const files = selection.files.map((file) => verifyFile(file));
  const filePaths = files.map((file) => file.path);
  if (new Set(filePaths).size !== filePaths.length) {
    throw new InvalidFrozenSkillPackageError(
      `Frozen Skill ${selection.canonicalId} contains duplicate side files.`,
    );
  }
  return { ...selection, files };
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:920
function verifyFile(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill file is malformed.');
  }
  const file = value;
  if (
    typeof file.path !== 'string'
    || !isSafeRelativePath(file.path)
    || typeof file.bytesBase64 !== 'string'
    || typeof file.byteLength !== 'number'
    || typeof file.digest !== 'string'
    || file.byteLength > MAX_SIDE_FILE_BYTES
  ) {
    throw new InvalidFrozenSkillPackageError('Frozen Skill file shape is invalid.');
  }
  const bytes = Buffer.from(file.bytesBase64, 'base64');
  if (bytes.byteLength !== file.byteLength || digestBytes(bytes) !== file.digest) {
    throw new InvalidFrozenSkillPackageError(`Frozen Skill file ${file.path} is tampered.`);
  }
  return file;
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:942
function packageIdentityInput(input) {
  return {
    schema: input.schema,
    selections: input.selections.map((selection) => ({
      ...selectionIdentityInput(selection),
    })),
  };
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:954
function selectionIdentityInput(selection) {
  return {
    canonicalId: selection.canonicalId,
    name: selection.name,
    bodyDigest: selection.bodyDigest,
    bodyByteLength: selection.bodyByteLength,
    files: selection.files.map((file) => ({
      path: file.path,
      digest: file.digest,
      byteLength: file.byteLength,
    })),
  };
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:974
function canonicalJson(value) {
  return JSON.stringify(value, (_key, current) => {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return current;
    return Object.fromEntries(Object.entries(current).sort());
  });
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:981
function digestUtf8(value) {
  return digestBytes(Buffer.from(value, 'utf8'));
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:985
function digestBytes(value) {
  return `sha256:${createHash('sha256').update(value).digest('hex')}`;
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:989
function isSafeRelativePath(value) {
  return Boolean(value)
    && !path.posix.isAbsolute(value)
    && !value.includes('\\')
    && !value.includes('\0')
    && value.split('/').every((segment) => Boolean(segment) && segment !== '.' && segment !== '..');
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:997
function safeSegment(value) {
  const segment = value.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return segment || 'skill';
}

// porta de apps/daemon/src/strategies/od-next/frozen-skill-package.ts:1002
function frozenSkillMaterializedRoot(selection) {
  const canonicalIdDigest = digestUtf8(selection.canonicalId).slice(7, 17);
  const selectionDigest = digestUtf8(canonicalJson(selectionIdentityInput(selection))).slice(7, 17);
  return `.od-skills/${safeSegment(selection.canonicalId)}-${canonicalIdDigest}-${selectionDigest}`;
}
