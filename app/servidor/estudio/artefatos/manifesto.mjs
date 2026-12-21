// Porta de apps/daemon/src/artifacts/manifest.ts:86, 217, 263.
import path from 'node:path';

const MANIFEST_VERSION = 1;
const MAX_TITLE_LENGTH = 200;
const MAX_SOURCE_SKILL_ID_LENGTH = 128;
const MAX_DESIGN_SYSTEM_ID_LENGTH = 128;
const MAX_SUPPORTING_FILE_LENGTH = 260;
const MAX_SUPPORTING_FILES = 128;
const MAX_METADATA_BYTES = 16 * 1024;

const KINDS = new Set([
  'html', 'deck', 'react-component', 'markdown-document', 'svg',
  'diagram', 'code-snippet', 'mini-app', 'design-system',
]);
const RENDERERS = new Set([
  'html', 'deck-html', 'react-component', 'markdown', 'svg',
  'diagram', 'code', 'mini-app', 'design-system',
]);
const EXPORTS = new Set(['html', 'pdf', 'zip', 'jsx', 'md', 'svg', 'txt']);
const STATUSES = new Set(['streaming', 'complete', 'error']);

function plainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function boundedString(value, field, maxLength, allowEmpty = false) {
  if (typeof value !== 'string') return `${field} must be a string`;
  if (!allowEmpty && value.length === 0) return `${field} is required`;
  if (value.length > maxLength) return `${field} exceeds max length (${maxLength})`;
  return null;
}

function validateSupportingPath(value) {
  if (typeof value !== 'string') return 'supportingFiles entries must be strings';
  if (!value) return 'supportingFiles entries cannot be empty';
  if (value.length > MAX_SUPPORTING_FILE_LENGTH) {
    return `supportingFiles entries exceed max length (${MAX_SUPPORTING_FILE_LENGTH})`;
  }
  if (/^[A-Za-z]:/.test(value) || value.startsWith('/')) {
    return 'supportingFiles cannot contain absolute paths';
  }
  if (value.includes('\0')) return 'supportingFiles cannot contain null bytes';
  const normalized = value.replace(/\\/g, '/');
  if (normalized.includes('..')) {
    return 'supportingFiles cannot contain traversal segments';
  }
  const parts = normalized.split('/').filter(Boolean);
  if (!parts.length || parts.some((part) => part === '.' || part === '..')) {
    return 'supportingFiles cannot contain traversal segments';
  }
  return null;
}

export function validateArtifactManifestInput(manifest, entry, options = {}) {
  if (manifest == null) return { ok: true, value: null };
  if (!plainObject(manifest)) {
    return { ok: false, error: 'artifactManifest must be an object' };
  }

  const kindError = boundedString(manifest.kind, 'artifactManifest.kind', 64);
  if (kindError) return { ok: false, error: kindError };
  if (!KINDS.has(manifest.kind)) {
    return { ok: false, error: 'artifactManifest.kind is not allowed' };
  }

  const rendererError = boundedString(manifest.renderer, 'artifactManifest.renderer', 64);
  if (rendererError) return { ok: false, error: rendererError };
  if (!RENDERERS.has(manifest.renderer)) {
    return { ok: false, error: 'artifactManifest.renderer is not allowed' };
  }

  if (!Array.isArray(manifest.exports) || manifest.exports.length === 0) {
    return { ok: false, error: 'artifactManifest.exports must be a non-empty array' };
  }
  for (const format of manifest.exports) {
    if (typeof format !== 'string') {
      return { ok: false, error: 'artifactManifest.exports must contain strings' };
    }
    if (!EXPORTS.has(format)) {
      return {
        ok: false,
        error: `artifactManifest.exports contains unsupported value: ${format}`,
      };
    }
  }

  if (manifest.status !== undefined) {
    if (typeof manifest.status !== 'string') {
      return { ok: false, error: 'artifactManifest.status must be a string' };
    }
    if (!STATUSES.has(manifest.status)) {
      return { ok: false, error: 'artifactManifest.status is not allowed' };
    }
  }

  if (manifest.primary !== undefined && manifest.primary !== true) {
    const error = validateSupportingPath(manifest.primary);
    if (error) return { ok: false, error: `artifactManifest.primary ${error}` };
  }

  if (manifest.supportingFiles !== undefined) {
    if (!Array.isArray(manifest.supportingFiles)) {
      return { ok: false, error: 'artifactManifest.supportingFiles must be an array' };
    }
    if (manifest.supportingFiles.length > MAX_SUPPORTING_FILES) {
      return {
        ok: false,
        error: `artifactManifest.supportingFiles exceeds max items (${MAX_SUPPORTING_FILES})`,
      };
    }
    for (const file of manifest.supportingFiles) {
      const error = validateSupportingPath(file);
      if (error) return { ok: false, error };
    }
  }

  const stringFields = [
    ['title', 'artifactManifest.title', MAX_TITLE_LENGTH, false],
    ['sourceSkillId', 'artifactManifest.sourceSkillId', MAX_SOURCE_SKILL_ID_LENGTH, true],
    ['designSystemId', 'artifactManifest.designSystemId', MAX_DESIGN_SYSTEM_ID_LENGTH, true],
  ];
  for (const [key, label, limit, allowEmpty] of stringFields) {
    if (manifest[key] === undefined || manifest[key] === null && key === 'designSystemId') {
      continue;
    }
    const error = boundedString(manifest[key], label, limit, allowEmpty);
    if (error) return { ok: false, error };
  }

  if (manifest.metadata !== undefined) {
    if (!plainObject(manifest.metadata)) {
      return { ok: false, error: 'artifactManifest.metadata must be a plain object' };
    }
    const serialized = JSON.stringify(manifest.metadata);
    if (typeof serialized !== 'string') {
      return { ok: false, error: 'artifactManifest.metadata must be JSON-serializable' };
    }
    if (Buffer.byteLength(serialized, 'utf8') > MAX_METADATA_BYTES) {
      return {
        ok: false,
        error: `artifactManifest.metadata exceeds max size (${MAX_METADATA_BYTES} bytes)`,
      };
    }
  }

  const candidate = typeof manifest.entry === 'string' && manifest.entry.trim()
    ? manifest.entry.trim()
    : entry;
  const entryError = validateSupportingPath(candidate);
  if (entryError) {
    return { ok: false, error: `artifactManifest.entry ${entryError}` };
  }
  const safeEntry = candidate.replace(/\\/g, '/');
  return { ok: true, value: sanitizeManifest(manifest, safeEntry, options) };
}

export function sanitizeManifest(manifest, entry, options = {}) {
  const now = new Date().toISOString();
  return {
    version: MANIFEST_VERSION,
    kind: manifest.kind,
    title: manifest.title || entry,
    entry,
    renderer: manifest.renderer,
    status: STATUSES.has(manifest.status) ? manifest.status : 'complete',
    exports: manifest.exports,
    primary: manifest.primary === true
      ? true
      : typeof manifest.primary === 'string'
        ? manifest.primary.replace(/\\/g, '/')
        : undefined,
    supportingFiles: Array.isArray(manifest.supportingFiles)
      ? manifest.supportingFiles.map((file) => String(file).replace(/\\/g, '/'))
      : undefined,
    createdAt: typeof manifest.createdAt === 'string' ? manifest.createdAt : now,
    updatedAt: options.preserveUpdatedAt && typeof manifest.updatedAt === 'string'
      ? manifest.updatedAt
      : now,
    sourceSkillId: manifest.sourceSkillId,
    designSystemId: manifest.designSystemId ?? undefined,
    metadata: manifest.metadata,
  };
}

export function inferLegacyManifest(fileName) {
  const lower = String(fileName).toLowerCase();
  const ext = path.extname(lower);
  const deck = ext === '.html'
    && ['deck', 'slides', 'pitch'].some((word) => lower.includes(word));
  if (ext === '.html' || ext === '.htm') {
    return {
      version: MANIFEST_VERSION,
      kind: deck ? 'deck' : 'html',
      title: fileName,
      entry: fileName,
      renderer: deck ? 'deck-html' : 'html',
      status: 'complete',
      exports: ['html', 'pdf', 'zip'],
      metadata: { inferred: true },
    };
  }
  if (ext === '.md') {
    return {
      version: MANIFEST_VERSION,
      kind: 'markdown-document',
      title: fileName,
      entry: fileName,
      renderer: 'markdown',
      status: 'complete',
      exports: ['md', 'html', 'pdf', 'zip'],
      metadata: { inferred: true },
    };
  }
  if (ext === '.svg') {
    return {
      version: MANIFEST_VERSION,
      kind: 'svg',
      title: fileName,
      entry: fileName,
      renderer: 'svg',
      status: 'complete',
      exports: ['svg', 'zip'],
      metadata: { inferred: true },
    };
  }
  return null;
}

export function resolveCreateArtifactManifest(input) {
  const name = input.name ?? input.fileName;
  const manifest = input.artifactManifest ?? input.manifest ?? inferLegacyManifest(name);
  if (!manifest) {
    const error = new Error(
      `artifactManifest is required for ${name}; no safe default manifest can be inferred`,
    );
    error.code = 'ARTIFACT_MANIFEST_REQUIRED';
    throw error;
  }
  const result = validateArtifactManifestInput(manifest, name);
  if (!result.ok) {
    const error = new Error(`invalid artifactManifest: ${result.error}`);
    error.code = 'ARTIFACT_MANIFEST_INVALID';
    throw error;
  }
  return result.value;
}
