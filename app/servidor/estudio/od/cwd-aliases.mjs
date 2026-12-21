// OD205 · porta de apps/daemon/src/cwd-aliases.ts:1-215.
// Copia a skill ativa para o projeto, isolando os arquivos laterais do original.
import { createReadStream, createWriteStream } from 'node:fs';
import {
  chmod, cp, lstat, mkdir, readdir, rm, stat, utimes,
} from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { SKILLS_CWD_ALIAS } from './skills.mjs';

export { SKILLS_CWD_ALIAS };

const RECOVERABLE_COPY_CODES = new Set(['EPERM', 'EXDEV', 'ENOTSUP', 'EOPNOTSUPP']);
const UNSAFE_ALIAS_RE = /[\\/]|\0/;

// porta de apps/daemon/src/cwd-aliases.ts:208
function isSafeAliasSegment(name) {
  if (typeof name !== 'string' || name.length === 0) return false;
  if (name === '.' || name === '..' || UNSAFE_ALIAS_RE.test(name)) return false;
  return !path.isAbsolute(name);
}

// porta de apps/daemon/src/cwd-aliases.ts:74
async function copyTreeDereferenced(srcDir, destDir) {
  await mkdir(destDir, { recursive: true });
  for (const entry of await readdir(srcDir, { withFileTypes: true })) {
    const from = path.join(srcDir, entry.name);
    const to = path.join(destDir, entry.name);
    const entryStat = await stat(from);
    if (entryStat.isDirectory()) {
      await copyTreeDereferenced(from, to);
    } else if (entryStat.isFile()) {
      await pipeline(createReadStream(from), createWriteStream(to));
      await chmod(to, entryStat.mode & 0o777);
      await utimes(to, entryStat.atime, entryStat.mtime);
    }
  }
}

// porta de apps/daemon/src/cwd-aliases.ts:108
export async function stageActiveSkill(
  cwd,
  folderName,
  sourceDir,
  log = () => {},
  nativeCopy = (source, destination, options) => cp(source, destination, options),
) {
  if (!cwd) return { staged: false, reason: 'no project cwd' };
  if (!isSafeAliasSegment(folderName)) {
    return { staged: false, reason: `unsafe folder name "${folderName}"` };
  }

  let sourceStat;
  try {
    sourceStat = await stat(sourceDir);
  } catch (err) {
    return { staged: false, reason: `source missing: ${err.message}` };
  }
  if (!sourceStat.isDirectory()) {
    return { staged: false, reason: 'source is not a directory' };
  }

  const aliasRoot = path.join(cwd, SKILLS_CWD_ALIAS);
  const stagedPath = path.join(aliasRoot, folderName);
  try {
    const aliasStat = await lstat(aliasRoot);
    if (aliasStat.isSymbolicLink()) {
      log(`[od] skill-stage: replacing legacy symlink at ${aliasRoot} with a real directory`);
      await rm(aliasRoot, { recursive: true, force: true });
    } else if (!aliasStat.isDirectory()) {
      log(`[od] skill-stage: ${aliasRoot} exists and is not a directory; refusing to stage`);
      return { staged: false, reason: 'alias root taken by a non-directory entry' };
    }
  } catch {
    // Alias root does not exist yet.
  }

  try {
    await rm(stagedPath, { recursive: true, force: true });
    try {
      await nativeCopy(sourceDir, stagedPath, {
        recursive: true,
        dereference: true,
        preserveTimestamps: true,
      });
    } catch (err) {
      const code = err.code ?? '';
      if (!RECOVERABLE_COPY_CODES.has(code)) throw err;
      log(`[od] skill-stage: native copy failed (${code}); retrying with stream copy`);
      await rm(stagedPath, { recursive: true, force: true });
      await copyTreeDereferenced(sourceDir, stagedPath);
    }
    return { staged: true, stagedPath };
  } catch (err) {
    log(`[od] skill-stage failed: ${err.message}`);
    return { staged: false, reason: err.message };
  }
}
