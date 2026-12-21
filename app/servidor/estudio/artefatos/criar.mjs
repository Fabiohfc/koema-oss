// Porta de apps/daemon/src/artifacts/create.ts:55,69,87;
// apps/daemon/src/artifacts-cli.ts:106; apps/daemon/src/artifact-focus-marker.ts:1.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { decidir } from '../../plataforma/partida.mjs';
import crypto from 'node:crypto';
import { resolveCreateArtifactManifest } from './manifesto.mjs';
export { createArtifactFocusMarkerStripper, resolveArtifactFocusProjectPath } from './focus-marker.mjs';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const seguro = (root, relative) => {
    if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.includes('\0'))
        throw new Error('caminho inválido');
    const base = path.resolve(root), target = path.resolve(base, relative);
    if (!target.startsWith(`${base}${path.sep}`))
        throw new Error('caminho fora do projeto');
    try {
        if (fs.lstatSync(base).isSymbolicLink())
            throw new Error('raiz de projeto não pode ser link simbólico');
    }
    catch (e) {
        if (e.code !== 'ENOENT')
            throw e;
    }
    let parent = base;
    for (const part of path.relative(base, path.dirname(target)).split(path.sep).filter(Boolean)) {
        parent = path.join(parent, part);
        try {
            if (fs.lstatSync(parent).isSymbolicLink())
                throw new Error('link simbólico recusado');
        }
        catch (e) {
            if (e.code !== 'ENOENT')
                throw e;
        }
    }
    return target;
};
const writeExclusive = (file, bytes) => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const fd = fs.openSync(file, 'wx', 0o600);
    try {
        fs.writeFileSync(fd, bytes);
        fs.fsyncSync(fd);
    }
    finally {
        fs.closeSync(fd);
    }
};
export function createProjectArtifactFile({ projectDir, fileName, content, manifest, encoding = 'utf8', now = new Date().toISOString() }) {
    const bytes = Buffer.isBuffer(content)
        ? content
        : encoding === 'base64'
            ? Buffer.from(String(content ?? ''), 'base64')
            : Buffer.from(String(content ?? ''), 'utf8');
    if (!bytes.length || bytes.length > 20 * 1024 * 1024)
        throw new Error('conteúdo vazio ou acima do limite de 20 MiB');
    const entry = seguro(projectDir, fileName);
    const resolvedManifest = resolveCreateArtifactManifest({ manifest, fileName });
    const metaFile = seguro(projectDir, `${fileName}.manifest.json`);
    writeExclusive(entry, bytes);
    try {
        writeExclusive(metaFile, Buffer.from(JSON.stringify({ ...resolvedManifest, sha256: sha(bytes), bytes: bytes.length, createdAt: now }, null, 2)));
    }
    catch (e) {
        fs.unlinkSync(entry);
        throw e;
    }
    return { fileName, sha256: sha(bytes), bytes: bytes.length, manifest: resolvedManifest };
}
export function buildCreateArtifactRequestBody(input) {
    return {
        projeto: input.projectId,
        nome: input.name,
        conteudo: input.content,
        encoding: input.encoding === 'base64' ? 'base64' : 'utf8',
        manifesto: input.manifest,
        artifact: true, // porta de apps/daemon/src/artifacts/create.ts:49.
        overwrite: false,
    };
}
export async function postCreateArtifactRequest({ baseUrl, projectId, input, headers = {}, fetchImpl = fetch }) {
    const response = await fetchImpl(`${String(baseUrl).replace(/\/$/, '')}/api/k/estudio/artifacts`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
        body: JSON.stringify(buildCreateArtifactRequestBody({ ...input, projectId })),
    });
    const text = await response.text();
    let body = text;
    if (text) {
        try {
            body = JSON.parse(text);
        }
        catch {
            body = { message: text };
        }
    }
    if (!response.ok) {
        const error = new Error(`daemon artifact endpoint failed with ${response.status}`);
        error.details = body;
        error.status = response.status;
        throw error;
    }
    return body;
}
export function runArtifactsCli(argv, { projectDir, cwd = process.cwd(), ...httpOptions } = {}) {
    if (argv.some((arg) => ['--daemon-url', '--project', '--name', '--input'].includes(arg))
        || argv.some((arg) => ['-h', '--help'].includes(arg))) {
        return runArtifactsHttpCli(argv, { cwd, ...httpOptions });
    }
    const [action, source, destination, ...flags] = argv;
    if (action !== 'create' || !source || !destination)
        throw new Error('uso: koema-estudio artefato create <arquivo-local> <destino-no-projeto> [--manifest arquivo.json]');
    const ix = flags.indexOf('--manifest');
    const manifest = ix >= 0 ? JSON.parse(fs.readFileSync(path.resolve(cwd, flags[ix + 1]), 'utf8')) : undefined;
    const content = fs.readFileSync(path.resolve(cwd, source));
    return createProjectArtifactFile({ projectDir, fileName: destination, content, manifest });
}

// porta de apps/daemon/src/artifacts-cli.ts:106.
export async function runArtifactsHttpCli(argv, {
    cwd = process.cwd(), fetchImpl = fetch, writeOut = () => {}, writeErr = () => {},
    env = process.env,
} = {}) {
    const parsed = parseArtifactsCliOptions(argv);
    if (parsed.error) {
        writeErr({ ok: false, error: { message: parsed.error } });
        return { exitCode: 1 };
    }
    if (parsed.help || !parsed.command) {
        writeOut(ARTIFACTS_CLI_USAGE);
        return { exitCode: parsed.command ? 0 : 1 };
    }
    if (parsed.command !== 'create') {
        writeErr({ ok: false, error: { message: `unknown artifacts command: ${parsed.command}` } });
        return { exitCode: 1 };
    }
    if (!parsed.name) {
        writeErr({ ok: false, error: { message: 'create requires --name <path>' } });
        return { exitCode: 1 };
    }
    if (!parsed.inputPath) {
        writeErr({ ok: false, error: { message: 'create requires --input <file>' } });
        return { exitCode: 1 };
    }
    try {
        const daemonUrl = await resolveArtifactsDaemonUrl(parsed.daemonUrl, env);
        const token = lerTokenSessao(env);
        const { id: projectId, resolved, active } = await resolveArtifactsProject(
            daemonUrl, parsed.project, token, fetchImpl,
        );
        const bytes = fs.readFileSync(path.resolve(cwd, parsed.inputPath));
        const payload = {
            name: parsed.name,
            content: parsed.encoding === 'base64' ? bytes.toString('base64') : bytes.toString('utf8'),
            encoding: parsed.encoding,
        };
        if (parsed.manifestPath) {
            payload.manifest = readArtifactManifest(path.resolve(cwd, parsed.manifestPath));
        }
        const result = await postCreateArtifactRequest({
            baseUrl: daemonUrl, projectId, input: payload, headers: headersDeSessao(daemonUrl, env), fetchImpl,
        });
        const body = result && typeof result === 'object' && !Array.isArray(result)
            ? result : { result };
        writeOut({ ok: true, ...withArtifactsActiveEcho(body, active, resolved) });
        return { exitCode: 0 };
    } catch (error) {
        const message = error.status == null
            ? error.message || String(error)
            : `daemon artifact endpoint failed with ${error.status}`;
        writeErr({
            ok: false,
            ...(error.status == null ? {} : { status: error.status }),
            error: {
                message,
                ...(error.details == null ? {} : { details: error.details }),
            },
        });
        return { exitCode: 1 };
    }
}

const ARTIFACTS_CLI_USAGE = `Usage:
  od artifacts create --name <path> --input <file> [--project <id-or-name>]
    [--manifest artifact.json] [--encoding utf8|base64] [--daemon-url <url>]

Creates one normal OpenDesign project artifact entry file through the local daemon.
When --project is omitted, the active OpenDesign project is used.
Existing target paths are rejected.
`;

// porta de apps/daemon/src/artifacts-cli.ts:40.
function parseArtifactsCliOptions(args) {
    const [first, ...rest] = args;
    const options = {
        command: first === '-h' || first === '--help' ? undefined : first,
        encoding: 'utf8',
        help: first === '-h' || first === '--help',
    };
    const names = {
        '--project': 'project', '--name': 'name', '--input': 'inputPath',
        '--manifest': 'manifestPath', '--daemon-url': 'daemonUrl', '--encoding': 'encoding',
    };
    for (let index = 0; index < rest.length; index += 1) {
        const flag = rest[index];
        if (flag === '-h' || flag === '--help') {
            options.help = true;
            continue;
        }
        if (!names[flag]) return { error: `unknown option: ${flag}` };
        const value = rest[++index];
        if (flag === '--name' && !value) return { error: '--name requires a path' };
        if (flag === '--input' && !value) return { error: '--input requires a file path' };
        if (flag === '--project' && !value) return { error: '--project requires a value' };
        if (flag === '--manifest' && !value) return { error: '--manifest requires a file path' };
        if (flag === '--daemon-url' && !value) return { error: '--daemon-url requires a URL' };
        if (flag === '--encoding' && value !== 'utf8' && value !== 'base64') {
            return { error: '--encoding must be utf8 or base64' };
        }
        options[names[flag]] = value;
    }
    return options;
}

// porta de apps/daemon/src/daemon-url.ts:35, com descoberta por ambiente Koema.
async function resolveArtifactsDaemonUrl(flagUrl, env) {
    if (flagUrl) return flagUrl.replace(/\/+$/, '');
    const envUrl = env.OD_DAEMON_URL || env.KOEMA_ESTUDIO_URL;
    if (envUrl) return String(envUrl).replace(/\/+$/, '');
    const sessao = lerSessaoEstudio(env);
    if (sessao.url) return sessao.url.replace(/\/+$/, '');
    const ports = String(env.KOEMA_ENSAIO_PORTAS || '').split(',');
    if (ports[0] && /^\d+$/.test(ports[0])) return `http://127.0.0.1:${ports[0]}`;
    throw new Error('URL do Estúdio indisponível: sessão ausente ou sem URL. Abra o app ou defina KOEMA_ESTUDIO_URL.');
}

function headersDeSessao(baseUrl, env) {
    const token = lerTokenSessao(env);
    if (!token) throw new Error('KOEMA_TOKEN indisponível: arquivo de sessão do Estúdio ausente ou sem token. Abra o app e tente novamente.');
    const endpoint = new URL(baseUrl);
    if (endpoint.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(endpoint.hostname)) {
        throw new Error('Estúdio deve usar uma URL HTTP local em 127.0.0.1 ou localhost');
    }
    return { 'x-koema-token': token, origin: `http://${endpoint.hostname}:${endpoint.port}` };
}

function lerTokenSessao(env) {
    const direto = String(env.KOEMA_TOKEN || '').trim();
    if (direto) return direto;
    return lerSessaoEstudio(env).token;
}

function lerSessaoEstudio(env) {
    const arquivo = env.KOEMA_ESTUDIO_SESSION_FILE
        || path.join(decidir({ env, casa: env.HOME || os.homedir() }).dados, 'estudio-session-token');
    try {
        const conteudo = fs.readFileSync(arquivo, 'utf8').trim();
        try {
            const sessao = JSON.parse(conteudo);
            return { token: String(sessao.token || '').trim(), url: String(sessao.url || '').trim() };
        } catch {
            return { token: conteudo, url: '' };
        }
    } catch {
        return { token: '', url: '' };
    }
}

async function resolveArtifactsProject(baseUrl, project, token, fetchImpl) {
    const headers = headersDeSessao(baseUrl, { KOEMA_TOKEN: token });
    if (!project) {
        let response;
        let activeContext;
        try {
            response = await fetchImpl(`${baseUrl}/api/k/estudio/ativo`, { headers });
            activeContext = await response.json();
        } catch (error) {
            const detail = error.message || String(error);
            throw new Error(
                `project arg omitted and active context lookup failed: ${detail}. `
                + 'Pass project="<id-or-name>".',
            );
        }
        if (!response.ok) {
            throw new Error(
                `project arg omitted and active context lookup failed: ${response.status}. `
                + 'Pass project="<id-or-name>".',
            );
        }
        if (!activeContext.ativo || !activeContext.projeto) {
            throw new Error(
                'project arg omitted and OpenDesign has no active project. The active context expires '
                + 'about 5 minutes after the last user interaction with OpenDesign - the user may need '
                + 'to click into a project to wake it up. Otherwise pass project="<id-or-name>".',
            );
        }
        return {
            id: activeContext.projeto,
            resolved: null,
            active: {
                projectId: activeContext.projeto,
                projectName: activeContext.projetoNome,
                fileName: activeContext.arquivo,
                ageMs: activeContext.idadeMs,
            },
        };
    }
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(project)) {
        return { id: project, resolved: { id: project, name: project, source: 'uuid' }, active: null };
    }
    const response = await fetchImpl(`${baseUrl}/api/k/estudio/projetos`, { headers });
    if (!response.ok) {
        const body = await response.text();
        throw new Error(
            `daemon ${response.status} on ${baseUrl}/api/k/estudio/projetos: ${body || response.statusText}`,
        );
    }
    const data = await response.json();
    const projects = Array.isArray(data.projetos) ? data.projetos : [];
    if (!projects.length) throw new Error('no projects on this daemon');
    const norm = value => String(value || '').toLowerCase().replace(/\s*\(\d+\)\s*$/, '').replace(/[\s_-]+/g, '-');
    const byId = projects.find(item => item.id === project);
    if (byId) return { id: byId.id, resolved: { id: byId.id, name: byId.nome, source: 'id' }, active: null };
    const lower = project.toLowerCase();
    const exact = projects.filter(item => String(item.nome || '').toLowerCase() === lower);
    if (exact.length === 1) return { id: exact[0].id, resolved: { id: exact[0].id, name: exact[0].nome, source: 'exact' }, active: null };
    const slugged = projects.filter(item => norm(item.nome) === norm(project));
    if (slugged.length === 1) return { id: slugged[0].id, resolved: { id: slugged[0].id, name: slugged[0].nome, source: 'slug' }, active: null };
    const matches = projects.filter(item => String(item.nome || '').toLowerCase().includes(lower));
    if (matches.length === 1) return { id: matches[0].id, resolved: { id: matches[0].id, name: matches[0].nome, source: 'substring' }, active: null };
    if (matches.length > 1) {
        const choices = matches.map(item => `${item.nome} (${item.id})`).join(', ');
        throw new Error(`multiple projects match "${project}": ${choices}. Pass the UUID instead.`);
    }
    throw new Error(`no project matches "${project}"`);
}

// porta de apps/daemon/src/mcp.ts:3220-3235.
function withArtifactsActiveEcho(payload, active, resolved) {
    const result = active ? {
        ...payload,
        usedActiveContext: {
            projectId: active.projectId,
            projectName: active.projectName ?? null,
            fileName: active.fileName ?? null,
            ageMs: active.ageMs ?? null,
        },
    } : payload;
    if (resolved && ['slug', 'substring'].includes(resolved.source)) {
        return { ...result, resolvedProject: { id: resolved.id, name: resolved.name } };
    }
    return result;
}

// porta de apps/daemon/src/artifacts-cli.ts:70-80.
function readArtifactManifest(filePath) {
    const text = fs.readFileSync(filePath, 'utf8');
    try {
        const value = JSON.parse(text);
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            throw new Error(`${filePath} must contain a JSON object`);
        }
        return value;
    } catch (error) {
        if (error.message === `${filePath} must contain a JSON object`) throw error;
        throw new Error(`invalid JSON in ${filePath}: ${error.message}`);
    }
}
export function markArtifactFocus(projectDir, fileName, version = null) {
    const target = seguro(projectDir, fileName);
    if (!fs.statSync(target).isFile())
        throw new Error('artefato não é arquivo');
    const marker = path.join(projectDir, '.artifact-focus.json');
    const tmp = `${marker}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ fileName, version, focusedAt: new Date().toISOString() }), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, marker);
    return JSON.parse(fs.readFileSync(marker, 'utf8'));
}
