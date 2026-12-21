// porta de apps/daemon/src/design-systems/source-context.ts:51
export async function collectDesignSystemSourceContext(input, options = {}) {
  const urls = input.provenance?.githubUrls ?? [];
  const repos = uniqueRepositories(urls).slice(0, options.maxRepos ?? 3);
  if (repos.length === 0) return { github: [], notes: '' };

  const fetchFn = options.fetch ?? ((url, init) => fetch(url, init));
  const github = await Promise.all(repos.map((repo) => readRepository(repo, {
    fetch: fetchFn,
    maxReadmeChars: options.maxReadmeChars ?? 720,
    timeoutMs: options.timeoutMs ?? 3500,
  })));

  return { github, notes: formatNotes(github) };
}

// porta de apps/daemon/src/design-systems/source-context.ts:74
export function mergeSourceContextIntoInput(input, context) {
  const contextNotes = cleanMultiline(context.notes);
  if (!contextNotes) return input;

  const sourceNotes = joinUniqueBlocks([input.sourceNotes, contextNotes]);
  const provenanceNotes = joinUniqueBlocks([
    provenanceOnlySourceNotes(input),
    contextNotes,
  ]);
  return {
    ...input,
    sourceNotes,
    provenance: { ...(input.provenance ?? {}), sourceNotes: provenanceNotes },
  };
}

function provenanceOnlySourceNotes(input) {
  const provenanceNotes = cleanMultiline(input.provenance?.sourceNotes);
  const sourceNotes = cleanMultiline(input.sourceNotes);
  if (!provenanceNotes || provenanceNotes === sourceNotes) return '';
  return provenanceNotes;
}

async function readRepository(repo, options) {
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(repo.owner)}`
    + `/${encodeURIComponent(repo.repo)}`;
  const api = await fetchJson(options.fetch, apiUrl, options.timeoutMs);
  if (!api.ok) {
    return { ...repo, error: `GitHub repository metadata unavailable (${api.error})` };
  }

  const payload = asRecord(api.value);
  const description = readOptionalString(payload.description);
  const homepage = readOptionalString(payload.homepage);
  const defaultBranch = readOptionalString(payload.default_branch) ?? 'main';
  const language = readOptionalString(payload.language);
  const stars = readOptionalNumber(payload.stargazers_count);
  const topics = parseTopics(payload.topics);
  const [readme, packageJson] = await Promise.all([
    readRawFile(options.fetch, repo, branchCandidates(defaultBranch),
      ['README.md', 'readme.md'], options.timeoutMs),
    readRawFile(options.fetch, repo, branchCandidates(defaultBranch),
      ['package.json'], options.timeoutMs),
  ]);
  const packageInfo = parsePackageInfo(packageJson);

  return {
    ...repo,
    ...(description ? { description } : {}),
    ...(homepage ? { homepage } : {}),
    ...(defaultBranch ? { defaultBranch } : {}),
    ...(language ? { language } : {}),
    ...(typeof stars === 'number' ? { stars } : {}),
    ...(topics.length > 0 ? { topics } : {}),
    ...(readme ? { readmeExcerpt: excerptMarkdown(readme, options.maxReadmeChars) } : {}),
    ...(packageInfo.name ? { packageName: packageInfo.name } : {}),
    ...(packageInfo.description ? { packageDescription: packageInfo.description } : {}),
  };
}

function uniqueRepositories(urls) {
  const seen = new Set();
  const repos = [];
  for (const url of urls) {
    const parsed = parseRepositoryUrl(url);
    if (!parsed) continue;
    const key = `${parsed.owner.toLowerCase()}/${parsed.repo.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    repos.push(parsed);
  }
  return repos;
}

function parseRepositoryUrl(raw) {
  const clean = String(raw).trim();
  const ssh = /^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?(?:[#?].*)?$/.exec(clean);
  if (ssh?.[1] && ssh[2]) return repository(ssh[1], ssh[2]);

  try {
    const parsed = new URL(clean);
    if (!['github.com', 'www.github.com'].includes(parsed.hostname)) return null;
    const [owner, repo] = parsed.pathname.split('/').filter(Boolean);
    return owner && repo ? repository(owner, repo) : null;
  } catch {
    return null;
  }
}

function repository(owner, repo) {
  const clean = repo.replace(/\.git$/i, '');
  return { owner, repo: clean, url: `https://github.com/${owner}/${clean}` };
}

async function fetchJson(fetchFn, url, timeoutMs) {
  try {
    const response = await fetchWithTimeout(fetchFn, url, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'open-design-local',
      },
    }, timeoutMs);
    if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
    return { ok: true, value: await response.json() };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: message };
  }
}

async function readRawFile(fetchFn, repo, branches, files, timeoutMs) {
  for (const branch of branches) {
    for (const file of files) {
      try {
        const url = rawGithubUrl(repo, branch, file);
        const response = await fetchWithTimeout(fetchFn, url, {
          headers: { accept: 'text/plain', 'user-agent': 'open-design-local' },
        }, timeoutMs);
        if (response.ok) return await response.text();
      } catch {
        // Continue to the next branch/file candidate.
      }
    }
  }
  return '';
}

async function fetchWithTimeout(fetchFn, url, init, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

function rawGithubUrl(repo, branch, file) {
  const parts = [repo.owner, repo.repo, branch, ...file.split('/')];
  return `https://raw.githubusercontent.com/${parts.map(encodeURIComponent).join('/')}`;
}

function branchCandidates(defaultBranch) {
  return [...new Set([defaultBranch, 'main', 'master'].map(x => x.trim()).filter(Boolean))];
}

function parsePackageInfo(raw) {
  if (!raw) return {};
  try {
    const record = asRecord(JSON.parse(raw));
    const name = readOptionalString(record.name);
    const description = readOptionalString(record.description);
    return { ...(name ? { name } : {}), ...(description ? { description } : {}) };
  } catch {
    return {};
  }
}

function formatNotes(repos) {
  if (repos.length === 0) return '';
  const lines = ['Fetched GitHub context:'];
  for (const repo of repos) {
    lines.push(`- ${repo.owner}/${repo.repo}: `
      + `${repo.description || repo.error || 'No repository description found.'}`);
    const metadata = [
      repo.language ? `language ${repo.language}` : '',
      typeof repo.stars === 'number' ? `${repo.stars} stars` : '',
      repo.defaultBranch ? `default branch ${repo.defaultBranch}` : '',
    ].filter(Boolean).join(', ');
    if (metadata) lines.push(`  Metadata: ${metadata}.`);
    if (repo.homepage) lines.push(`  Homepage: ${repo.homepage}`);
    if (repo.topics?.length) lines.push(`  Topics: ${repo.topics.join(', ')}`);
    if (repo.packageName || repo.packageDescription) {
      lines.push(`  package.json: `
        + `${[repo.packageName, repo.packageDescription].filter(Boolean).join(' - ')}`);
    }
    if (repo.readmeExcerpt) lines.push(`  README excerpt: ${repo.readmeExcerpt}`);
  }
  return lines.join('\n');
}

function excerptMarkdown(raw, maxChars) {
  const cleaned = raw.replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/`{1,3}/g, '')
    .replace(/\r\n/g, '\n')
    .split('\n').map(line => line.trim()).filter(Boolean).join(' ')
    .replace(/\s+/g, ' ').trim();
  return cleaned.length > maxChars
    ? `${cleaned.slice(0, Math.max(0, maxChars - 3)).trim()}...`
    : cleaned;
}

function cleanMultiline(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n/g, '\n').split('\n')
    .map(line => line.trim().replace(/[ \t]+/g, ' ')).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}

function joinUniqueBlocks(blocks) {
  const seen = new Set();
  const output = [];
  for (const block of blocks) {
    const clean = cleanMultiline(block);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    output.push(clean);
  }
  return output.join('\n\n');
}

function parseTopics(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter(value => typeof value === 'string')
    .map(value => value.trim()).filter(Boolean).slice(0, 12);
}

function readOptionalString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function readOptionalNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
