// Rotas locais da Onda 3. Não há cliente nem fallback para o daemon Open Design.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createProjectArtifactFile, markArtifactFocus } from './criar.mjs';
import { bundleStandaloneHtml } from './standalone.mjs';
import { createChatArtifactStore } from './chat-blobs.mjs';
import {
    resolveChatArtifactMaintenanceIntervalMs,
    startChatArtifactMaintenance,
} from './chat-maintenance.mjs';
import {
    createLiveArtifact,
    createLiveArtifactStore,
    getLiveArtifact,
    listLiveArtifacts,
    refreshLiveArtifact,
} from './vivos.mjs';
import {
    buildProjectPreviewUrl,
    createProjectFileVersion,
    ensureCurrentProjectFileVersion,
    listProjectFileVersions,
    readProjectFileVersion,
    restoreProjectFileVersion,
    markProjectFileVersionStoreDeleted,
    withProjectFileVersionLock,
} from '../versoes/versoes.mjs';
import {
    buildDesktopPdfExportInput,
    buildDocumentPreview,
    buildExportManifest,
    buildProjectExportManifest,
    buildStandaloneHtmlExportResponse,
    exportArtifact,
    importProjectFolder,
} from '../exportar/exportar.mjs';
import { importClaudeDesignZipBuffer } from '../exportar/import_claude_design_zip.mjs';
import { Recusa } from '../../onda2/comum.mjs';
const TTL_CONTEXTO_ATIVO_MS = 5 * 60 * 1000;
// porta de apps/daemon/src/routes/active-context.ts:14-108.
export function criarContextoAtivo(agora = () => Date.now()) {
  let contexto = null;
  let projetos = () => [];
  return {
    definirCatalogo(fn) { projetos = typeof fn === 'function' ? fn : () => []; },
    atualizar(corpo = {}) {
      if (corpo.ativo === false) {
        contexto = null;
        return { ativo: false };
      }
      if (typeof corpo.projeto !== 'string' || !corpo.projeto) {
        throw new Recusa(400, 'projeto é obrigatório para atualizar o contexto ativo');
      }
      const projeto = projetos().find((item) => item.id === corpo.projeto);
      if (!projeto) throw new Recusa(400, 'projeto inexistente');
      contexto = {
        projeto: corpo.projeto,
        projetoNome: projeto.nome ?? null,
        arquivo: typeof corpo.arquivo === 'string' && corpo.arquivo ? corpo.arquivo : null,
        ts: agora(),
      };
      return { ativo: true, ...contexto };
    },
    ler() {
      if (!contexto || agora() - contexto.ts > TTL_CONTEXTO_ATIVO_MS) {
        contexto = null;
        return { ativo: false };
      }
      const projeto = projetos().find((item) => item.id === contexto.projeto);
      if (!projeto) {
        contexto = null;
        return { ativo: false };
      }
      contexto.projetoNome = projeto.nome ?? null;
      return { ativo: true, ...contexto, idadeMs: agora() - contexto.ts };
    },
  };
}
const idValido = (id) => /^[a-f0-9-]{36}$/i.test(String(id));
// porta de apps/daemon/src/projects.ts:270-284
const detectarArquivoEntrada = (arquivos = []) => {
    if (arquivos.includes('index.html')) return 'index.html';
    return arquivos.find((nome) => !nome.includes('/') && /\.html?$/i.test(nome)) || null;
};
const project = (root, id) => {
    if (!idValido(id))
        throw new Error('id de projeto inválido');
    const base = path.resolve(root), target = path.join(base, id);
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    try {
        if (fs.lstatSync(base).isSymbolicLink())
            throw new Error('raiz do projeto não pode ser link simbólico');
    }
    catch (e) {
        if (e.code !== 'ENOENT')
            throw e;
    }
    try {
        if (fs.lstatSync(target).isSymbolicLink())
            throw new Error('projeto não pode ser link simbólico');
    }
    catch (e) {
        if (e.code !== 'ENOENT')
            throw e;
    }
    return target;
};
export function resolverRaizesImportacao(raw) {
    if (typeof raw !== 'string' || raw.trim() === '') return [];
    let roots;
    try {
        roots = JSON.parse(raw);
    }
    catch {
        return [];
    }
    if (!Array.isArray(roots)) return [];
    return roots
        .filter((root) => typeof root === 'string' && path.isAbsolute(root.trim()))
        .map((root) => path.resolve(root.trim()));
}
export function criarEstudioOnda3({
    raizProjetos,
    raizDados = raizProjetos,
    raizDadosRuntime = raizDados,
    homeDirectory = os.homedir(),
    listarProjetos = () => ({ projetos: [] }),
    renderer = {},
    documentPreviewDependencies = {},
    previewBaseUrl = '',
    importRoots = [],
    estudio = null,
    runChatMaintenance = true,
}) {
    const chatArtifactRoot = path.join(raizDados, 'chat-artifacts');
    const blobs = createChatArtifactStore(chatArtifactRoot);
    const chatMaintenance = runChatMaintenance && fs.existsSync(chatArtifactRoot)
        ? startChatArtifactMaintenance({
        store: blobs,
        intervalMs: resolveChatArtifactMaintenanceIntervalMs(process.env),
        gcDryRun: process.env.OD_CHAT_ARTIFACT_GC !== '1',
        runImmediately: false,
    }) : { stop: async () => {} };
    const vivos = createLiveArtifactStore(path.join(raizDados, 'live-artifacts'));
    return {
        listarProjetos,
        async criar({ projeto, nome, conteudo, manifesto }) {
            const dir = project(raizProjetos, projeto);
            fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
            const out = createProjectArtifactFile({ projectDir: dir, fileName: nome, content: conteudo, manifest: manifesto });
            markArtifactFocus(dir, nome, null);
            return out;
        },
        // Porta de apps/daemon/src/routes/project/index.ts:7380.
        versoes(projeto, nome) {
            const dir = project(raizProjetos, projeto);
            if (!/\.html?$/i.test(String(nome || ''))) {
                throw Object.assign(
                    new Error('versions are only available for HTML files'),
                    { status: 400 },
                );
            }
            const listed = listProjectFileVersions(dir, nome);
            const filePath = path.resolve(dir, nome);
            const fileExists = filePath.startsWith(`${path.resolve(dir)}${path.sep}`)
                && fs.existsSync(filePath)
                && fs.statSync(filePath).isFile();
            if (fileExists && listed.versions.length === 0) {
                ensureCurrentProjectFileVersion(dir, nome, {
                    source: 'manual',
                    promptSource: 'manual',
                });
                const refreshed = listProjectFileVersions(dir, nome);
                listed.versions = refreshed.versions;
                listed.current = refreshed.current;
            }
            if (!fileExists && listed.versions.length === 0) {
                throw Object.assign(new Error('file not found'), { status: 404 });
            }
            if (!fileExists && listed.versions.length > 0) {
                listed.versions = listed.versions.map((version, index, versions) => ({
                    ...version,
                    current: index === versions.length - 1,
                }));
            }
            const latest = listed.versions.at(-1);
            const stat = fileExists ? fs.statSync(filePath) : null;
            return {
                file: {
                    name: nome,
                    path: nome,
                    type: 'file',
                    size: stat?.size ?? latest.bytes,
                    mtime: stat?.mtime.toISOString() ?? latest.createdAt,
                    kind: 'html',
                    mime: 'text/html; charset=utf-8',
                },
                ...listed,
            };
        },
        versao(projeto, nome, id) { return readProjectFileVersion(project(raizProjetos, projeto), nome, id); },
        salvar(projeto, nome, conteudo, options) { return createProjectFileVersion(project(raizProjetos, projeto), nome, conteudo, options); },
        // Porta de apps/daemon/src/routes/project/index.ts:7458.
        async criarVersao(projeto, nome, options = {}) {
            const dir = project(raizProjetos, projeto);
            const fileName = String(nome || '');
            const segments = fileName.split(/[\\/]/);
            if (segments.includes('.file-versions') || segments.includes('.versions')) {
                throw Object.assign(new Error('file not found'), { status: 404 });
            }
            listProjectFileVersions(dir, fileName);
            const filePath = path.resolve(dir, fileName);
            if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
                throw Object.assign(new Error('file not found'), { status: 404 });
            }
            if (!/\.html?$/i.test(fileName)) {
                throw Object.assign(
                    new Error('versions are only available for HTML files'),
                    { status: 400 },
                );
            }
            const source = options.source ?? 'manual';
            if (!['ai', 'manual', 'restore'].includes(source)) {
                throw new Error('invalid source; expected one of: ai, manual, restore');
            }
            const manualPrompt = typeof options.prompt === 'string' && options.prompt.trim()
                ? options.prompt.trim()
                : null;
            const promptSource = manualPrompt || source === 'manual'
                ? 'manual'
                : source === 'restore' ? 'restore' : undefined;
            return withProjectFileVersionLock(dir, fileName, async (lock) => {
                const currentPath = path.resolve(dir, fileName);
                const currentContent = fs.readFileSync(currentPath);
                const parentId = source === 'manual'
                    && typeof options.parentVersionId === 'string'
                    ? options.parentVersionId.trim()
                    : '';
                let parentVersionId;
                if (parentId) {
                    const match = lock.matchVersionContent(
                        currentContent.toString('utf8'),
                        parentId,
                    );
                    if (match.status === 'matched' && match.version?.id === parentId) {
                        parentVersionId = parentId;
                    }
                }
                return lock.createVersion(currentContent, {
                    prompt: manualPrompt,
                    ...(promptSource ? { promptSource } : {}),
                    source,
                    label: typeof options.label === 'string' ? options.label : null,
                    ...(parentVersionId ? { parentVersionId } : {}),
                });
            });
        },
        // Porta de apps/daemon/src/routes/project/index.ts:7586.
        async restaurar(projeto, nome, id, options = {}) {
            const dir = project(raizProjetos, projeto);
            const restored = readProjectFileVersion(dir, nome, id);
            const prompt = typeof options.prompt === 'string' && options.prompt.trim()
                ? options.prompt.trim()
                : restored.prompt;
            let version = null;
            let versionWarning;
            try {
                version = await restoreProjectFileVersion(dir, nome, id, {
                    prompt,
                    promptSource: options.prompt ? 'manual' : 'restore',
                });
            }
            catch (error) {
                const filePath = path.resolve(dir, nome);
                const restoredOnDisk = error.restoredContent
                    && fs.existsSync(filePath)
                    && fs.readFileSync(filePath).equals(restored.content);
                if (!restoredOnDisk) throw error;
                versionWarning = {
                    code: 'PROJECT_FILE_VERSION_CAPTURE_FAILED',
                    message: 'File restored, but the restore version could not be recorded.',
                };
            }
            const filePath = path.resolve(dir, nome);
            const stat = fs.statSync(filePath);
            return {
                file: {
                    name: nome,
                    path: nome,
                    type: 'file',
                    size: stat.size,
                    mtime: stat.mtime.toISOString(),
                    kind: /\.html?$/i.test(nome) ? 'html' : 'file',
                    mime: /\.html?$/i.test(nome) ? 'text/html; charset=utf-8' : 'application/octet-stream',
                },
                version,
                ...(versionWarning ? { versionWarning } : {}),
            };
        },
        marcarArquivoRemovido(projeto, nome) { return markProjectFileVersionStoreDeleted(project(raizProjetos, projeto), nome); },
        // Porta de apps/daemon/src/routes/project/index.ts:6846.
        previewUrl(projeto, nome, key) {
            const dir = project(raizProjetos, projeto);
            if (!key) {
                throw Object.assign(new Error('chave de prévia obrigatória'), { status: 400 });
            }
            let projectRoot;
            try {
                projectRoot = fs.realpathSync(dir);
            }
            catch (error) {
                if (error.code === 'ENOENT') {
                    throw Object.assign(new Error('project not found'), { status: 404 });
                }
                throw error;
            }
            const filePath = path.resolve(projectRoot, String(nome || ''));
            if (!filePath.startsWith(`${projectRoot}${path.sep}`)) {
                throw Object.assign(new Error('invalid preview path'), { status: 400 });
            }
            let realFile;
            try {
                realFile = fs.realpathSync(filePath);
            }
            catch (error) {
                if (error.code === 'ENOENT') {
                    throw Object.assign(new Error('file not found'), { status: 404 });
                }
                throw error;
            }
            if (!realFile.startsWith(`${projectRoot}${path.sep}`)) {
                throw Object.assign(new Error('invalid preview path'), { status: 400 });
            }
            if (!fs.statSync(realFile).isFile()) {
                throw Object.assign(new Error('file not found'), { status: 404 });
            }
            return buildProjectPreviewUrl({
                baseUrl: previewBaseUrl,
                projectId: projeto,
                fileName: nome,
                key,
            });
        },
        standalone(projeto, nome, html) { return bundleStandaloneHtml({ projectDir: project(raizProjetos, projeto), entry: nome, html }); },
        // Porta de apps/daemon/src/import-export-routes.ts:810.
        exportarHtml(projeto, pedido = {}) {
            return buildStandaloneHtmlExportResponse({
                projectDir: project(raizProjetos, projeto),
                fileName: pedido.fileName,
                title: pedido.title,
                versionId: pedido.versionId,
            });
        },
        exportar(projeto, nome, html, formato, outputPath) { return exportArtifact({ html, projectDir: project(raizProjetos, projeto), entry: nome, format: formato, renderer, outputPath }); },
        // Porta de apps/daemon/src/import-export-routes.ts:1441.
        async exportarPdf({ projeto, nome, title, deck, versionId }) {
            if (typeof nome !== 'string' || nome.length === 0)
                throw Object.assign(new Error('fileName required'), { status: 400 });
            const projectDir = project(raizProjetos, projeto);
            if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory())
                throw Object.assign(new Error('project not found'), { status: 404 });
            const sourceHtml = versionId
                ? readProjectFileVersion(projectDir, nome, versionId).content.toString('utf8')
                : undefined;
            const input = await buildDesktopPdfExportInput({
                projectDir,
                fileName: nome,
                sourceHtml,
                title,
                deck,
            });
            if (typeof renderer.desktopPdfExporter === 'function')
                return renderer.desktopPdfExporter(input);
            const result = await exportArtifact({
                html: input.html,
                projectDir,
                entry: nome,
                format: 'pdf',
                renderer,
            });
            return {
                ok: true,
                filename: input.defaultFilename,
                bytes: result.bytes.toString('base64'),
            };
        },
        manifestExport: buildExportManifest,
        // Porta de apps/daemon/src/import-export-routes.ts:1430.
        exportarManifesto(projetoId, projetoInfo = {}) {
            const dir = project(raizProjetos, projetoId);
            const files = [];
            const walk = (base, prefix = '') => {
                for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
                    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
                    const full = path.join(base, entry.name);
                    if (entry.isDirectory()) {
                        walk(full, name);
                        continue;
                    }
                    if (!entry.isFile() || name.endsWith('.manifest.json')) continue;
                    const ext = path.extname(name).toLowerCase();
                    const kind = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp']
                        .includes(ext) ? 'image'
                        : ['.mp4', '.webm', '.mov'].includes(ext) ? 'video'
                            : ['.mp3', '.wav', '.ogg'].includes(ext) ? 'audio'
                                : ['.html', '.htm'].includes(ext) ? 'html'
                                    : ['.js', '.mjs', '.css', '.ts'].includes(ext)
                                        ? 'code' : 'text';
                    const file = { name, kind };
                    try {
                        file.artifactManifest = JSON.parse(fs.readFileSync(
                            `${full}.manifest.json`, 'utf8',
                        ));
                    }
                    catch {}
                    files.push(file);
                }
            };
            walk(dir);
            return buildProjectExportManifest({
                project: { name: String(projetoInfo.nome || projetoId),
                    metadata: projetoInfo.metadata || {} },
                projectId: projetoId,
                files,
            });
        },
        // Adapta apps/daemon/src/import-export-routes.ts:367 à cópia gerenciada Koema.
        importar(p, origem, allowedRoots = importRoots) {
            return importProjectFolder({
                sourceDir: origem,
                projectDir: project(raizProjetos, p),
                allowedRoots,
            });
        },
        importarZip(p, arquivo) {
            if (!Buffer.isBuffer(arquivo)) {
                throw Object.assign(new Error('arquivo ZIP inválido'), { status: 400 });
            }
            return importClaudeDesignZipBuffer(arquivo, project(raizProjetos, p));
        },
        consumirPromptPendente(id) {
            return estudio?.consumirPromptPendente(id) ?? null;
        },
        // Adaptação de apps/daemon/src/import-export-routes.ts:113; mantém cópia gerenciada Koema.
        async importarZipNovo({ arquivo, sourceFileName }) {
            if (!estudio?.criarProjeto) throw new Error('serviço do Estúdio indisponível');
            const nomeOrigem = String(sourceFileName || 'Claude Design export.zip');
            const nome = path.basename(nomeOrigem, path.extname(nomeOrigem)).trim();
            if (!nome || !/\.zip$/i.test(nomeOrigem)) {
                throw Object.assign(new Error('expected a .zip file'), { status: 400 });
            }
            const criado = estudio.criarProjeto({ nome, kind: 'prototype' });
            try {
                const imported = await this.importarZip(criado.id, arquivo);
                const pendingPrompt = `Imported from Claude Design ZIP: ${nomeOrigem}. Continue editing ${imported.entryFile}.`;
                estudio.marcarProjetoImportado(criado.id, {
                    importedFrom: 'claude-design', entryFile: imported.entryFile,
                    sourceFileName: nomeOrigem, pendingPrompt,
                });
                return { ...criado, ...imported, pendingPrompt };
            } catch (error) {
                estudio.descartarProjetoImportacao?.(criado.id);
                throw error;
            }
        },
        // Adaptação de apps/daemon/src/import-export-routes.ts:367; pasta vira cópia gerenciada Koema.
        async importarPastaNova(origem) {
            if (!estudio?.criarProjeto) throw new Error('serviço do Estúdio indisponível');
            if (origem && typeof origem === 'object' && Array.isArray(origem.files)) {
                const nome = String(origem.directoryName || '').trim();
                if (!nome || nome !== path.basename(nome) || nome !== path.win32.basename(nome)
                    || nome === '.' || nome === '..') {
                    throw Object.assign(new Error('nome de pasta inválido'), { status: 400 });
                }
                const bloqueados = process.platform === 'win32'
                    ? ['windows', 'program files', 'program files (x86)']
                    : ['etc', 'proc', 'sys', 'dev', 'boot'];
                const credenciais = ['.ssh', '.aws', '.gnupg', '.kube', '.docker'];
                if (bloqueados.includes(nome.toLowerCase())
                    || credenciais.includes(nome.toLowerCase())
                    || nome.toLowerCase() === path.basename(homeDirectory).toLowerCase()) {
                    throw Object.assign(new Error('diretório de sistema ou credenciais recusado'), { status: 400 });
                }
                if (origem.files.length > 1000 || origem.files.some((file) => (
                    !file || typeof file.name !== 'string' || typeof file.content !== 'string'
                ))) {
                    throw Object.assign(new Error('lista de arquivos de pasta inválida'), { status: 400 });
                }
                const criado = estudio.criarProjeto({ nome, kind: 'prototype' });
                try {
                    const imported = importProjectFolder({
                        files: origem.files.map((file) => ({
                            name: file.name,
                            content: Buffer.from(file.content, 'base64'),
                        })),
                        projectDir: project(raizProjetos, criado.id),
                    });
                    const entryFile = detectarArquivoEntrada(imported.imported);
                    estudio.marcarProjetoImportado(criado.id, { importedFrom: 'folder', entryFile });
                    return { ...criado, ...imported, entryFile };
                } catch (error) {
                    estudio.descartarProjetoImportacao?.(criado.id);
                    throw error;
                }
            }
            const input = typeof origem === 'string' ? origem.trim() : '';
            if (!input || !path.isAbsolute(input)) {
                throw Object.assign(new Error('origem de importação precisa ser absoluta'), { status: 400 });
            }
            const requested = path.resolve(input);
            if (path.parse(requested).root === requested) {
                throw Object.assign(new Error('não é possível importar a raiz do sistema'), { status: 400 });
            }
            const source = fs.realpathSync(requested);
            if (!fs.lstatSync(source).isDirectory()) {
                throw Object.assign(new Error('origem de importação precisa ser uma pasta'), { status: 400 });
            }
            const within = (candidate, root) => candidate === root || candidate.startsWith(`${root}${path.sep}`);
            const systemRoots = process.platform === 'win32'
                ? ['C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)']
                : ['/etc', '/proc', '/sys', '/dev', '/boot'];
            const blockedSystem = systemRoots.some((root) => {
                let canonical = root;
                try { canonical = fs.realpathSync(root); } catch { /* keep configured root */ }
                return within(source, canonical) || within(canonical, source);
            });
            let home = homeDirectory;
            try { home = fs.realpathSync(homeDirectory); } catch { /* keep configured home */ }
            const credentialRoot = ['.ssh', '.aws', '.gnupg', '.kube', '.docker']
                .some((name) => within(source, path.join(home, name)));
            let dataRoot = raizDadosRuntime;
            try { dataRoot = fs.realpathSync(raizDadosRuntime); } catch { /* keep configured data root */ }
            if (within(source, dataRoot)) {
                throw Object.assign(new Error('não é possível importar o diretório de dados'), { status: 400 });
            }
            if (blockedSystem || source === home || credentialRoot) {
                throw Object.assign(new Error('diretório de sistema ou credenciais recusado'), { status: 400 });
            }
            const nome = path.basename(source).trim();
            const criado = estudio.criarProjeto({ nome, kind: 'prototype' });
            try {
                const roots = importRoots.length ? importRoots : [source];
                const imported = this.importar(criado.id, source, roots);
                const entryFile = detectarArquivoEntrada(imported.imported);
                estudio.marcarProjetoImportado(criado.id, { importedFrom: 'folder', entryFile });
                return { ...criado, ...imported, entryFile };
            } catch (error) {
                estudio.descartarProjetoImportacao?.(criado.id);
                throw error;
            }
        },
        previaDocumento(projetoId, nome) {
            const dir = project(raizProjetos, projetoId);
            const full = path.resolve(dir, String(nome || ''));
            if (!full.startsWith(`${dir}${path.sep}`)) {
                throw Object.assign(new Error('file not found'), { status: 404 });
            }
            let current = dir;
            for (const part of path.relative(dir, full).split(path.sep)) {
                current = path.join(current, part);
                try {
                    if (fs.lstatSync(current).isSymbolicLink()) {
                        throw Object.assign(new Error('file not found'), { status: 404 });
                    }
                }
                catch (error) {
                    if (error.status) throw error;
                    throw Object.assign(new Error('file not found'), { status: 404 });
                }
            }
            if (!fs.statSync(full).isFile()) {
                throw Object.assign(new Error('file not found'), { status: 404 });
            }
            return buildDocumentPreview(
                { name: nome, buffer: fs.readFileSync(full) },
                documentPreviewDependencies,
            );
        },
        async criarVivo({ projeto: projetoId, input, templateHtml }) {
            const projectDir = project(raizProjetos, projetoId);
            const criado = await createLiveArtifact({
                projectsRoot: raizProjetos,
                projectId: projetoId,
                input,
                templateHtml,
            });
            const nome = `artefato-vivo-${criado.artifact.id}.html`;
            const destino = path.join(projectDir, nome);
            const previa = fs.readFileSync(criado.paths.generatedPreviewHtmlPath);
            fs.writeFileSync(destino, previa, { mode: 0o600, flag: 'wx' });
            return { artifact: criado.artifact, previewFile: nome };
        },
        criarArtefatoVivo(projetoId, input, templateHtml, options = {}) {
            const id = String(projetoId || '');
            project(raizProjetos, id);
            return createLiveArtifact({ projectsRoot: raizProjetos, projectId: id,
                input, templateHtml, ...(options.createdByRunId
                    ? { createdByRunId: options.createdByRunId } : {}) });
        },
        // Porta de apps/daemon/src/live-artifacts/store.ts:724.
        listarArtefatosVivos(projetoId) {
            const id = String(projetoId || '');
            project(raizProjetos, id);
            return listLiveArtifacts({ projectsRoot: raizProjetos, projectId: id });
        },
        // porta de apps/daemon/src/routes/live-artifact.ts:53.
        async previaArtefatoVivo(projetoId, artifactId) {
            const id = String(projetoId || '');
            project(raizProjetos, id);
            const live = await getLiveArtifact({ projectsRoot: raizProjetos,
                projectId: id, artifactId: String(artifactId || '') });
            return {
                html: await fs.promises.readFile(live.paths.generatedPreviewHtmlPath, 'utf8'),
                code: await fs.promises.readFile(live.paths.templateHtmlPath, 'utf8'),
                data: live.artifact.document?.dataJson ?? {},
            };
        },
        // porta de apps/daemon/src/routes/live-artifact.ts:112.
        async historicoArtefatoVivo(projetoId, artifactId) {
            const id = String(projetoId || '');
            project(raizProjetos, id);
            const live = await getLiveArtifact({ projectsRoot: raizProjetos,
                projectId: id, artifactId: String(artifactId || '') });
            try {
                const raw = await fs.promises.readFile(live.paths.refreshesJsonlPath, 'utf8');
                return raw.split('\n').filter(Boolean).map((line) => JSON.parse(line));
            }
            catch (error) {
                if (error.code === 'ENOENT') return [];
                throw error;
            }
        },
        // Porta de apps/daemon/src/live-artifacts/refresh.ts:706.
        async atualizarArtefatoVivo(projetoId, artifactId, signal) {
            const id = String(projetoId || '');
            project(raizProjetos, id);
            const result = await refreshLiveArtifact({ projectsRoot: raizProjetos,
                projectId: id, artifactId: String(artifactId || ''),
                ...(signal ? { signal } : {}) });
            const live = await getLiveArtifact({ projectsRoot: raizProjetos,
                projectId: id, artifactId: String(artifactId || '') });
            result.previewHtml = await fs.promises.readFile(
                live.paths.generatedPreviewHtmlPath, 'utf8');
            return result;
        },
        chat: blobs,
        chatMaintenance,
        vivos,
    };
}
export function registrarEstudioOnda3(roteador, api, sessao = {}) {
  const contextoAtivo = criarContextoAtivo();
  contextoAtivo.definirCatalogo(() => api.listarProjetos?.().projetos || []);
  roteador.escrita('/api/k/estudio/ativo', (corpo) => {
    const resultado = contextoAtivo.atualizar(corpo);
    if (resultado.ativo && sessao.arquivoSessao && sessao.token && sessao.url) {
      fs.mkdirSync(path.dirname(sessao.arquivoSessao), { recursive: true, mode: 0o700 });
      fs.writeFileSync(sessao.arquivoSessao, JSON.stringify({ token: sessao.token, url: sessao.url }), { mode: 0o600 });
      fs.chmodSync(sessao.arquivoSessao, 0o600);
    } else if (resultado.ativo === false && sessao.arquivoSessao) {
      try { fs.unlinkSync(sessao.arquivoSessao); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    return resultado;
  });
  roteador.leitura('/api/k/estudio/ativo', () => contextoAtivo.ler());
    const handle = (fn) => async (body = {}) => { try {
        return await fn(body);
    }
    catch (e) {
        const status = Number.isInteger(e.status) ? e.status : 400;
        throw new Recusa(status, e.message || 'operação do Estúdio falhou', e.extra);
    } };
  roteador.escrita('/api/k/estudio/artifacts', handle((b) => {
    // Captura opt-in do corpo recebido; OD apps/daemon/src/artifacts/create.ts:44-52.
    const captura = process.env.KOEMA_TEST_ARTIFACT_REQUEST_LOG === '1'
      ? path.join(process.env.KOEMA_UI_DADOS || os.tmpdir(), 'artifact_request.jsonl')
      : process.env.KOEMA_TEST_ARTIFACT_REQUEST_LOG;
    if (captura) {
      fs.mkdirSync(path.dirname(captura), { recursive: true, mode: 0o700 });
      fs.appendFileSync(captura, `${JSON.stringify(b)}\n`, { mode: 0o600 });
    }
    return api.criar({
    projeto: b.projeto,
    nome: b.nome,
    conteudo: b.encoding === 'base64' ? Buffer.from(b.conteudo, 'base64') : b.conteudo,
    manifesto: b.manifesto,
    });
  }));
  roteador.escrita('/api/k/estudio/live-artifacts', handle((b) => api.criarVivo({
    projeto: b.projeto,
    input: b.input,
    templateHtml: b.templateHtml,
  })));
  // porta de apps/daemon/src/live-artifacts/store.ts:724.
  roteador.leitura('/api/k/estudio/live-artifacts', (q) =>
      api.listarArtefatosVivos(q.get('projeto')));
  // porta de apps/daemon/src/routes/live-artifact.ts:53.
  roteador.leitura('/api/k/estudio/live-artifacts/preview', (q) =>
      api.previaArtefatoVivo(q.get('projeto'), q.get('artifactId')));
  // porta de apps/daemon/src/routes/live-artifact.ts:112.
  roteador.leitura('/api/k/estudio/live-artifacts/refreshes', (q) =>
      api.historicoArtefatoVivo(q.get('projeto'), q.get('artifactId')));
  // porta de apps/daemon/src/live-artifacts/refresh-service.ts:108.
  roteador.escrita('/api/k/estudio/live-artifacts/refresh', handle((b) =>
      api.atualizarArtefatoVivo(b.projeto, b.artifactId)));
    roteador.leitura('/api/k/estudio/files/versions', (q) => api.versoes(q.get('projeto'), q.get('nome')));
    roteador.leitura('/api/k/estudio/files/version', (q) => api.versao(q.get('projeto'), q.get('nome'), q.get('id')));
    roteador.escrita('/api/k/estudio/files/versions', handle(async (b) => {
        if (typeof b.conteudo === 'string') {
            // Porta de apps/web/src/components/FileViewer.tsx:14142.
            const version = await api.salvar(b.projeto, b.nome, b.conteudo, {
                source: 'manual',
                promptSource: 'manual',
            });
            return { version };
        }
        const version = await api.criarVersao(b.projeto, b.nome, {
            prompt: b.prompt,
            source: b.source,
            label: b.label,
            parentVersionId: b.parentVersionId,
        });
        return { version };
    }));
    roteador.escrita('/api/k/estudio/files/restore', handle((b) => api.restaurar(
        b.projeto,
        b.nome,
        b.id,
        { prompt: b.prompt },
    )));
    roteador.leitura('/api/k/estudio/preview-url', (q) => ({ url: api.previewUrl(q.get('projeto'), q.get('nome'), q.get('k')) }));
    roteador.escrita('/api/k/estudio/export', handle((b) => api.exportar(b.projeto, b.nome, b.html, b.formato || 'html', b.destino)));
    roteador.escrita('/api/k/estudio/export/html', handle((b) => api.exportarHtml(
        b.projeto,
        { fileName: b.fileName, title: b.title, versionId: b.versionId },
    )));
    roteador.escrita('/api/k/estudio/export/pdf', handle((b) => api.exportarPdf({
        projeto: b.projeto,
        nome: b.fileName,
        title: b.title,
        deck: b.deck,
        versionId: b.versionId,
    })));
    roteador.escrita('/api/k/estudio/export/manifest', handle((b) =>
        api.exportarManifesto(b.projeto, b.projetoInfo || {})));
    // A rota Koema importa uma pasta autorizada para a cópia do projeto.
    roteador.escrita(
        '/api/k/estudio/import',
        handle((b) => api.importar(b.projeto, b.origem)),
    );
    roteador.escrita(
        '/api/k/estudio/import-zip',
        handle((b) => api.importarZip(
            b.projeto,
            typeof b.arquivo === 'string' ? Buffer.from(b.arquivo, 'base64') : null,
        )),
    );
    roteador.escrita('/api/k/estudio/importar-zip-novo', handle((b) => api.importarZipNovo({
        arquivo: typeof b.arquivo === 'string' ? Buffer.from(b.arquivo, 'base64') : null,
        sourceFileName: b.sourceFileName,
    })));
    roteador.escrita('/api/k/estudio/importar-pasta-nova', handle((b) => api.importarPastaNova(b.origem)));
    roteador.escrita('/api/k/estudio/prompt-pendente/consumir', handle((b) => api.consumirPromptPendente(b.projeto)));
    roteador.escrita('/api/k/estudio/document-preview', handle((b) =>
        api.previaDocumento(b.projeto, b.nome)));
}
