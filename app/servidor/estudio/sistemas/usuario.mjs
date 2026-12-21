import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { recusa } from '../../onda2/comum.mjs';

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

function readGeneratedManifest(dir) {
  const ledgerPath = path.join(dir, '.od-generated.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => (
      typeof value === 'string'
    )));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return {};
    throw error;
  }
}

// porta de apps/daemon/src/design-systems/index.ts:2336
export function filterGeneratedWritesPreservingUserEdits(dir, writes, manifest) {
  if (!Array.isArray(writes)) {
    return writeGeneratedFilesPreservingUserEdits(dir, writes);
  }

  const kept = [];
  const nextManifest = {};
  const root = path.resolve(dir);
  for (const write of writes) {
    const targetPath = path.resolve(write.targetPath);
    if (!targetPath.startsWith(`${root}${path.sep}`)) {
      recusa(400, 'caminho inválido');
    }
    rejectSymlinks(root, targetPath);
    const key = path.relative(root, targetPath).split(path.sep).join('/');
    let current;
    try {
      current = fs.readFileSync(targetPath, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (current === undefined) {
      kept.push(write);
      nextManifest[key] = hashGeneratedContent(write.content);
      continue;
    }
    const recorded = manifest?.[key];
    if (recorded !== undefined && hashGeneratedContent(current) === recorded) {
      kept.push(write);
      nextManifest[key] = hashGeneratedContent(write.content);
      continue;
    }
    if (recorded !== undefined) nextManifest[key] = recorded;
  }
  return { writes: kept, nextManifest };
}

function writeGeneratedFilesPreservingUserEdits(dir, files) {
  const root = path.resolve(dir);
  const manifest = readGeneratedManifest(root);
  const writes = Object.entries(files).map(([relative, content]) => {
    const safe = safeRelative(relative);
    return { targetPath: resolveContainedPath(root, safe), content: String(content) };
  });
  const result = filterGeneratedWritesPreservingUserEdits(root, writes, manifest);
  for (const write of result.writes) atomicWrite(write.targetPath, write.content);

  const sorted = Object.fromEntries(Object.entries(result.nextManifest).sort(([a], [b]) => (
    a.localeCompare(b)
  )));
  atomicWrite(path.join(root, '.od-generated.json'), `${JSON.stringify(sorted, null, 2)}\n`);
  return result.writes.map(write => path.relative(root, write.targetPath).split(path.sep).join('/'));
}

// porta de apps/daemon/src/design-systems/index.ts:1282
export function createUserDesignSystem({ root, id, name, category = 'other', designMd = '', files = {} }) {
  if (!ID.test(id)) recusa(400, 'id inválido');
  const destination = path.join(root, id);
  if (fs.existsSync(destination)) recusa(409, 'sistema já existe');

  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  let created = false;
  try {
    fs.mkdirSync(destination, { mode: 0o700 });
    created = true;
    const title = name || id;
    const markdown = String(designMd || `---\nname: ${title}\ncategory: ${category}\n---\n\n# ${title}\n`);
    atomicWrite(path.join(destination, 'DESIGN.md'), markdown);

    const manifest = {
      schemaVersion: 'od-design-system-project/v1',
      id,
      name: title,
      category,
      files: { design: 'DESIGN.md', tokens: 'tokens.css' },
      ...files.manifest,
    };
    atomicWrite(path.join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2));
    atomicWrite(path.join(destination, 'metadata.json'), JSON.stringify({ artifactMode: 'generated' }, null, 2));
    filterGeneratedWritesPreservingUserEdits(destination, files.generated || {});
    return readUserSystem(root, id);
  } catch (error) {
    if (created) fs.rmSync(destination, { recursive: true, force: true });
    throw error;
  }
}

// porta de apps/daemon/src/design-systems/index.ts:1346
export function updateUserDesignSystem({ root, id, designMd, files = {} }) {
  if (!ID.test(id)) recusa(400, 'id inválido');
  const directory = path.join(root, id);
  if (!fs.existsSync(path.join(directory, 'DESIGN.md'))) {
    recusa(404, 'sistema não encontrado');
  }

  if (designMd != null) atomicWrite(path.join(directory, 'DESIGN.md'), String(designMd));
  // No OD a atualização roda o gerador inteiro ou nenhum (index.ts:1387, artifactMode 'agent-managed'); sem
  // `files.generated` o gerador não rodou e o ledger fica como está. Regravar `{}` apagava as impressões e a
  // regeneração seguinte tratava todo arquivo gerado como edição do dono (r48 c21, OD040).
  const written = files.generated ? filterGeneratedWritesPreservingUserEdits(directory, files.generated) : [];
  writeManualDesignSystemFiles(directory, files.manual || {});
  const metadataPath = path.join(directory, 'metadata.json');
  let metadata = {};
  try {
    metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  } catch {}

  atomicWrite(metadataPath, JSON.stringify({ ...metadata, updatedAt: new Date().toISOString() }, null, 2));
  return { system: readUserSystem(root, id), written };
}

export function readUserDesignSystemFile({ root, id, file }) {
  if (!ID.test(id)) recusa(400, 'id inválido');
  const relative = safeDesignSystemTextPath(file);
  const directory = path.resolve(root, id);
  const target = resolveContainedPath(directory, relative);
  rejectSymlinks(directory, target);
  try {
    if (!fs.statSync(target).isFile()) return null;
    return fs.readFileSync(target, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// porta de apps/daemon/src/design-systems/index.ts:2336-2363
function writeManualDesignSystemFiles(directory, files) {
  for (const [file, content] of Object.entries(files)) {
    const relative = safeDesignSystemTextPath(file);
    const target = resolveContainedPath(directory, relative);
    rejectSymlinks(directory, target);
    try {
      if (!fs.statSync(target).isFile()) recusa(400, 'arquivo editável não encontrado');
    } catch (error) {
      if (error.code === 'ENOENT') recusa(404, 'arquivo editável não encontrado');
      throw error;
    }
    atomicWrite(target, String(content));
  }
}

function safeDesignSystemTextPath(file) {
  const relative = safeRelative(file);
  if (!/\.(md|html|css|txt)$/i.test(relative)
    || relative.split('/').some(part => part.startsWith('.'))) {
    recusa(400, 'arquivo de texto inválido');
  }
  return relative;
}

// porta de apps/daemon/src/design-systems/index.ts:1604
export function deleteUserDesignSystem({ root, id }) {
  if (typeof id !== 'string') return false;
  const dirId = id.startsWith('user:') ? id.slice('user:'.length) : id;
  if (!/^[a-zA-Z0-9._-]+$/.test(dirId) || dirId === '.' || dirId === '..') return false;

  try {
    fs.rmSync(path.join(root, dirId), { recursive: true, force: false });
    return true;
  } catch {
    return false;
  }
}

// porta de apps/daemon/src/design-systems/index.ts:2445
export function syncUserDesignSystemAssetsFromFiles({ root, id, files }) {
  if (!ID.test(id)) return { synced: [] };
  const directory = path.join(root, id);
  if (!fs.existsSync(path.join(directory, 'DESIGN.md'))) return { synced: [] };

  const ledgerPath = path.join(directory, '.od-generated.json');
  let ledger = {};
  try {
    ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  } catch {}

  const synced = [];
  let ledgerChanged = false;
  for (const file of files || []) {
    const relative = typeof file.path === 'string' ? file.path.replaceAll('\\', '/') : '';
    const safe = relative && !relative.startsWith('/')
      && !relative.split('/').some(part => !part || part === '.' || part === '..');
    if (!safe || !(relative === 'brand.json' || relative === 'assets' || relative.startsWith('assets/'))) {
      continue;
    }

    const target = path.resolve(directory, relative);
    if (!target.startsWith(`${path.resolve(directory)}${path.sep}`)) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, Buffer.from(file.content));
    if (relative in ledger) {
      delete ledger[relative];
      ledgerChanged = true;
    }
    synced.push(relative);
  }

  if (!synced.length) return { synced };
  if (ledgerChanged) atomicWrite(ledgerPath, JSON.stringify(ledger, null, 2));

  const metadataPath = path.join(directory, 'metadata.json');
  let metadata = {};
  try {
    metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  } catch {}
  if (metadata.artifactMode !== 'agent-managed') {
    metadata.artifactMode = 'agent-managed';
    metadata.updatedAt = new Date().toISOString();
    atomicWrite(metadataPath, JSON.stringify(metadata, null, 2));
  }
  return { synced };
}

function safeRelative(value) {
  if (typeof value !== 'string' || !value || value.includes('\0') || value.includes('\\')
    || path.isAbsolute(value) || /^[a-z]:/i.test(value)
    || value.split('/').some(part => !part || part === '.' || part === '..')) {
    recusa(400, 'caminho inválido');
  }
  return value;
}

function resolveContainedPath(root, relative) {
  const absolute = path.resolve(root, safeRelative(relative));
  if (!absolute.startsWith(`${path.resolve(root)}${path.sep}`)) recusa(403, 'caminho fora da raiz');
  return absolute;
}

function rejectSymlinks(root, target) {
  let current = root;
  try {
    if (fs.lstatSync(root).isSymbolicLink()) recusa(403, 'link simbólico recusado');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  for (const part of path.relative(root, target).split(path.sep)) {
    current = path.join(current, part);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) recusa(403, 'link simbólico recusado');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

function readUserSystem(root, id) {
  const directory = path.join(root, id);
  const design = fs.readFileSync(path.join(directory, 'DESIGN.md'), 'utf8');
  let manifest = {};
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
  } catch {}
  return { id, nome: manifest.name || id, categoria: manifest.category || 'other', design, manifest };
}

function atomicWrite(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.tmp-${crypto.randomBytes(5).toString('hex')}`;
  fs.writeFileSync(temporary, contents, { mode: 0o600, flag: 'wx' });
  fs.renameSync(temporary, file);
}

function hashGeneratedContent(content) {
  return crypto.createHash('sha256').update(content,'utf8').digest('hex');
}
