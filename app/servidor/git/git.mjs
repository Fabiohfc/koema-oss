// Integração git segura (Onda 18): consulta status/diff/log/branch e executa commit/push/pr/open sob cartão de aprovação.
// Regras: (1) nunca expõe segredo; (2) push/PR são escrita perigosa → exigem confirmação; (3) open usa `code` se existir;
// (4) tudo roda dentro da raiz informada (defesa contra path traversal); (5) gh ausente = erro legível, não crash.
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { recusa, exigeConfirmacao, pedirConfirmacao } from '../onda2/comum.mjs';

const TIMEOUT_MS = 15_000;
const MAX_SAIDA = 200_000; // 200 KB de saída por comando; além disso corta para não estourar memória da ponte

function dentroDaRaiz(raiz, alvo) {
    const r = path.resolve(raiz);
    const a = path.resolve(raiz, alvo);
    return a === r || a.startsWith(r + path.sep);
}

// Onda 18h (P0-1) · repositório alheio pode trazer config que EXECUTA programa. Toda chamada (git e o gh, que roda git por dentro) leva a
// config de linha de comando abaixo pelo ambiente (GIT_CONFIG_COUNT/KEY/VALUE, git >= 2.31): vale para o git e para todo git filho.
const TRAVAS = [
    ['core.fsmonitor', 'false'], ['core.hooksPath', '/dev/null'], ['core.pager', 'cat'], ['diff.external', ''], ['protocol.ext.allow', 'never'],
    ['core.untrackedCache', 'false'], ['log.showSignature', 'false'], ['gpg.program', 'false'], ['gpg.ssh.program', 'false'], ['gpg.x509.program', 'false'],
    ['commit.gpgSign', 'false'], ['tag.gpgSign', 'false'], ['core.sshCommand', 'false'], ['credential.helper', ''], ['core.askPass', ''],
    ['core.alternateRefsCommand', ''], ['gc.auto', '0'], ['maintenance.auto', 'false'], ['submodule.recurse', 'false'], ['diff.ignoreSubmodules', 'all'],
    ['status.submoduleSummary', 'false'], ['fetch.recurseSubmodules', 'false'], ['push.recurseSubmodules', 'no'], ['protocol.file.allow', 'never'],
];
// Onda 18k (P1) · POR CONSTRUÇÃO, não por nome. (1) Atributos: nenhum .gitattributes da árvore conta (GIT_ATTR_SOURCE = árvore vazia),
// nem o do sistema (GIT_ATTR_NOSYSTEM) nem o da config (core.attributesFile=/dev/null); config do sistema e global não são lidas
// (GIT_CONFIG_NOSYSTEM/GIT_CONFIG_GLOBAL=/dev/null): essas variáveis passam para todo git filho, inclusive o de submódulo. (2) Filtro:
// todo driver que a config visível define (lida com -z, nome com espaço, aspas, tab ou "=" incluso) é anulado pela linha de comando; o
// .git/info/attributes, que a árvore vazia não cobre, não acha driver para rodar. (3) Submódulo: nenhum comando desce nele (comparar
// leva --ignore-submodules=all na linha de comando; o commit prepara uma lista explícita de arquivos sem gitlink, sem `add -A`).
// Não há chave de config por nome de submódulo.
const COMPARAM = new Set(['status', 'diff', 'diff-index', 'diff-files']);
const ARVORE_VAZIA = { sha1: '4b825dc642cb6eb9a060e54bf8d69288fbee4904', sha256: '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321' };
// Do usuário (config global/sistema, que não é lida nos comandos): só o que muda o resultado sem rodar nada.
const DO_USUARIO = ['user.name', 'user.email', 'core.excludesFile'];
/** Saída de `git config -z --get-regexp`: [[chave, valor]]. Chave até a 1ª quebra de linha; NUL separa entradas. */
export const paresZ = (out) => String(out || '').split('\0').filter(Boolean).map((e) => { const i = e.indexOf('\n'); return i < 0 ? [e, ''] : [e.slice(0, i), e.slice(i + 1)]; });
async function travasDoRepo(raiz, { timeout, exec } = {}) {
    const [r, fmt, ...us] = await Promise.all([
        rodaGit(raiz, ['--no-optional-locks', '-C', raiz, 'config', '-z', '--get-regexp', '^filter\\.'], TRAVAS, { timeout, exec }),
        rodaGit(raiz, ['--no-optional-locks', '-C', raiz, 'rev-parse', '--show-object-format'], TRAVAS, { timeout, exec }),
        ...DO_USUARIO.map((k) => rodaGit(raiz, ['--no-optional-locks', '-C', raiz, 'config', ...(k === 'core.excludesFile' ? ['--path'] : []), '--get', k], TRAVAS, { timeout, exec, cru: true }).catch(() => ({ code: 1 })))]);
    const nomes = new Set();
    for (const [chave] of paresZ(r.out)) { const m = /^filter\.([\s\S]+)\.[^.]+$/.exec(chave); if (m) nomes.add(m[1]); }
    const extra = [['core.attributesFile', '/dev/null']];
    for (const n of nomes) extra.push([`filter.${n}.clean`, ''], [`filter.${n}.smudge`, ''], [`filter.${n}.process`, ''], [`filter.${n}.required`, 'false']);
    DO_USUARIO.forEach((k, i) => { const v = us[i]?.code === 0 ? us[i].out.replace(/\n$/, '') : ''; if (v && !v.includes('\n')) extra.push([k, v]); });
    return { pares: [...TRAVAS, ...extra], arvore: ARVORE_VAZIA[fmt.out.trim()] || ARVORE_VAZIA.sha1 };
}
// Onda 18n (P3) · AMBIENTE POR LISTA DO QUE PASSA, não "o do pai menos alguns". Do ambiente da ponte só passam os nomes de PASSA; NENHUMA
// GIT_* herdada sobrevive (GIT_INDEX_FILE, GIT_OBJECT_DIRECTORY, GIT_ALTERNATE_OBJECT_DIRECTORIES, GIT_NAMESPACE, GIT_CEILING_DIRECTORIES,
// GIT_SSH, GIT_SSH_COMMAND, GIT_ASKPASS, GIT_EXEC_PATH, GIT_TEMPLATE_DIR, GIT_CONFIG*, GIT_PROXY_COMMAND, GIT_TRACE*, GIT_DIR…), nem
// SSH_ASKPASS/SSH_ASKPASS_REQUIRE/DISPLAY (programa de senha na tela). As GIT_* do filho são só as que este arquivo escreve abaixo.
// DECISÃO sobre o agente ssh: SSH_AUTH_SOCK PASSA (é só o caminho do soquete do agente do próprio usuário; sem ele o push por ssh com
// chave no agente deixa de funcionar; nenhum programa roda por causa dele). SSH_AGENT_PID não passa (o ssh não usa).
// XDG_CONFIG_HOME, XDG_RUNTIME_DIR e DBUS_SESSION_BUS_ADDRESS passam para o ajudante de credencial do usuário (libsecret, gh) achar o cofre.
// O último grupo é o mínimo do Windows. Para o gh (e só para ele) passam também as variáveis de login dele (PASSA_GH).
const PASSA = /^(?:PATH|HOME|USER|LOGNAME|LANG|LANGUAGE|LC_[A-Z_]+|TZ|TMPDIR|SSH_AUTH_SOCK|XDG_CONFIG_HOME|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS|SYSTEMROOT|USERPROFILE|APPDATA|LOCALAPPDATA|PATHEXT|TEMP|TMP)$/i;
const PASSA_GH = /^(?:GH_TOKEN|GITHUB_TOKEN|GH_HOST|GH_CONFIG_DIR)$/;
export const ambienteTravado = (pares, base = process.env, { cru = false, arvore = null, gh = false } = {}) => {
    const env = {};
    for (const [k, v] of Object.entries(base)) if (v != null && (PASSA.test(k) || (gh && PASSA_GH.test(k)))) env[k] = v;
    Object.assign(env, { GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: String(pares.length) });
    pares.forEach(([k, v], i) => { env[`GIT_CONFIG_KEY_${i}`] = k; env[`GIT_CONFIG_VALUE_${i}`] = v; });
    if (!cru) Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ATTR_NOSYSTEM: '1', GIT_LITERAL_PATHSPECS: '1' });
    if (arvore) env.GIT_ATTR_SOURCE = arvore;
    return env;
};

// Onda 18i (P1-1a) · ÚNICA porta de execução do git no servidor: todo git (e o gh, que roda git por dentro) passa por aqui, com o ambiente
// travado. teste/git_porta_unica_teste.mjs falha se aparecer git rodado fora deste arquivo. `exec` (assinatura do execFile) só para teste.
// `cru`: lê a config global/sistema (só leitura de config); `arvore`: GIT_ATTR_SOURCE; `entrada`: o que vai no stdin.
// Onda 18l (P2) · repositório e árvore de trabalho EXPLÍCITOS (GIT_DIR/GIT_WORK_TREE valem para o git e para o gh): core.worktree e a
// descoberta de repositório não contam; nada de fora da raiz entra em status, diff ou commit.
export const pastasExplicitas = (raiz) => ({ GIT_DIR: path.join(raiz, '.git'), GIT_WORK_TREE: raiz });
async function rodaGit(raiz, args, pares, { cmd = 'git', envExtra = {}, timeout = TIMEOUT_MS, exec = execFile, cru = false, arvore = null, entrada = null, semPastas = false, binario = false, vigiar = null } = {}) {
    exigeEstruturaDentro(raiz); // 18n: inclusive leituras de config e chamadas diretas, antes de criar QUALQUER filho
    return new Promise((resolve, reject) => {
        // `semPastas`: só o clone (cria um repositório novo dentro da raiz de clones; com GIT_DIR/GIT_WORK_TREE ele usaria a própria raiz)
        let monitor = null, limite = false;
        const filho = exec(cmd, args, { cwd: raiz, env: { ...ambienteTravado(pares, process.env, { cru, arvore, gh: cmd === 'gh' }), ...(semPastas ? {} : pastasExplicitas(raiz)), ...envExtra }, timeout, maxBuffer: binario ? 512 * 1024 : MAX_SAIDA, ...(binario ? { encoding: 'buffer' } : {}), windowsHide: true }, (e, out, err) => {
            if (monitor) clearInterval(monitor);
            if (limite) return reject(new Error('O repositório excedeu o limite de transferência.'));
            if (!e) return resolve({ code: 0, out: binario ? Buffer.from(out ?? '') : String(out ?? ''), err: String(err ?? '') });
            if (typeof e.code === 'number') return resolve({ code: e.code, out: String(out ?? ''), err: String(err || e.stderr || '') });
            if (e.killed || e.signal || e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return reject(Object.assign(new Error('saída grande demais ou tempo esgotado'), { tempo: true }));
            reject(e);
        });
        if (vigiar) monitor = setInterval(() => { if (!dentroDoLimite(vigiar)) { limite = true; filho?.kill('SIGKILL'); } }, 25);
        try { filho?.stdin?.end(entrada ?? undefined); } catch { /* sem stdin */ }
    });
}

/** Roda `git args` (ou o gh, com `cmd: 'gh'`) em `raiz` com as travas e os filtros do repositório neutralizados. Devolve { code, out, err };
 *  rejeita só em tempo esgotado/saída grande (`e.tempo`) ou programa ausente. `ajuste`: pares que trocam travas nesta chamada (push). */
export async function git(raiz, args, { ajuste = [], cmd = 'git', timeout = TIMEOUT_MS, exec, entrada, binario = false, vigiar = null, somenteLocal = false } = {}) {
    const pre = cmd === 'git' ? ['--no-optional-locks', '-C', raiz] : [];
    if (args[0] !== 'clone') exigeEstruturaDentro(raiz); // onda 18n (P2): na porta única, ANTES de qualquer git (ou gh) neste repositório
    const { pares: base, arvore } = await travasDoRepo(raiz, { timeout, exec });
    const pares = [...base.filter(([k]) => !ajuste.some(([a]) => a === k)), ...ajuste];
    const a = cmd === 'git' && COMPARAM.has(args[0]) ? [args[0], '--ignore-submodules=all', ...args.slice(1)] : args;
    // Leitura de objetos do grafo e da revisão: não aceitar objetos substituídos nem buscar conteúdo faltante de um clone parcial.
    const envExtra = somenteLocal ? { GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' } : {};
    return rodaGit(raiz, [...pre, ...a], pares, { cmd, timeout, exec, arvore, entrada, binario, vigiar, envExtra, semPastas: cmd === 'git' && args[0] === 'clone' });
}
const execGit = git;

// Clone de análise: nunca faz checkout. Nenhum hook, filtro LFS, submódulo ou script do remoto roda.
export const argsCloneQuarentena = (url, destino) => ['clone', '--no-checkout', '--depth=1', '--single-branch', '--no-tags', '--no-recurse-submodules', '--template=', '--upload-pack=git-upload-pack', '--', url, destino];
function dentroDoLimite(dir) {
    let bytes = 0, entradas = 0;
    function anda(d, nivel = 0) {
        if (nivel > 10) return false;
        let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return true; }
        for (const e of es) {
            if (++entradas > 4000 || e.isSymbolicLink()) return false;
            const p = path.join(d, e.name);
            if (e.isDirectory()) { if (!anda(p, nivel + 1)) return false; }
            else { try { bytes += fs.lstatSync(p).size; } catch { /* temporário do git removido */ } if (bytes > 32 * 1024 * 1024) return false; }
        }
        return true;
    }
    return anda(dir);
}
export async function baixarRepositorio(url, base, { exec } = {}) {
    const remoto = enderecoRemoto(url);
    if (!remoto) recusa(400, 'Endereço de repositório recusado.');
    exigeEstruturaDentro(base); await exigeConfigPermitida(base, 'Baixar repositório', { exec });
    const repo = path.join(base, 'repo'), arquivos = path.join(base, 'arquivos');
    if (fs.existsSync(repo) || fs.existsSync(arquivos)) recusa(409, 'A área de transferência já foi usada.');
    const fim = Date.now() + 60_000;
    const roda = (dir, args, extra = {}) => git(dir, args, { exec, timeout: Math.max(1, fim - Date.now()), ...extra });
    try {
        const r = await roda(base, argsCloneQuarentena(remoto.url, repo), { ajuste: [...TRANSPORTE_FIXO,
            ['core.sshCommand', 'ssh -F /dev/null -oBatchMode=yes -oStrictHostKeyChecking=yes -oClearAllForwardings=yes -oPermitLocalCommand=no'],
            ['filter.lfs.smudge', ''], ['filter.lfs.process', ''], ['filter.lfs.required', 'false']], vigiar: base });
        if (r.code || !dentroDoLimite(base)) recusa(422, 'Não consegui baixar o repositório dentro dos limites.');
        await exigeConfigPermitida(repo, 'Analisar repositório', { exec });
        const arvore = await roda(repo, ['ls-tree', '-r', '-l', '-z', 'HEAD']);
        if (arvore.code) recusa(422, 'Não consegui listar os arquivos do repositório.');
        const es = arvore.out.split('\0').filter(Boolean); let total = 0;
        if (!es.length || es.length > 100) recusa(422, 'O repositório precisa ter de 1 a 100 arquivos.');
        const lista = es.map((l) => {
            const m = /^(100644|100755) blob ([a-f0-9]{40,64})\s+(\d+)\t(.+)$/.exec(l);
            if (!m || /[\\\x00-\x1f\x7f:%]/.test(m[4]) || m[4].split('/').length > 6 || m[4].split('/').some((p) => !/^[a-zA-Z0-9_. -]{1,80}$/.test(p) || ['.', '..', '.git'].includes(p.toLowerCase()))) recusa(422, 'Links, submódulos e caminhos especiais não entram.');
            const bytes = Number(m[3]); total += bytes;
            if (bytes > 512 * 1024 || total > 2 * 1024 * 1024) recusa(422, 'Os arquivos do repositório excedem o limite de tamanho.');
            return { hash: m[2], bytes, nome: m[4] };
        });
        fs.mkdirSync(arquivos, { mode: 0o700 });
        for (const e of lista) {
            if (Date.now() >= fim) recusa(422, 'Tempo de análise esgotado.');
            const b = await roda(repo, ['cat-file', 'blob', e.hash], { binario: true });
            if (b.code || b.out.length !== e.bytes) recusa(422, 'Arquivo incompleto na transferência.');
            const p = path.join(arquivos, e.nome); fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 }); fs.writeFileSync(p, b.out, { mode: 0o600, flag: 'wx' });
        }
        return { pasta: arquivos, remoto, bytes: total, arquivos: lista.length };
    } catch (e) { fs.rmSync(arquivos, { recursive: true, force: true }); throw e; }
    finally { fs.rmSync(repo, { recursive: true, force: true }); }
}

// Onda 18l (P1/P2) · LISTA DO QUE PODE, não do que não pode. Antes de push e de commit, a config do PRÓPRIO repositório (local, worktree e tudo
// o que ela inclui, com include/includeIf; sistema e global não são lidos) só pode ter estas chaves. Qualquer outra (http.*, url.*, credential.*,
// filter.*, core.worktree, include.path…) recusa a ação ANTES do diálogo, com as chaves nomeadas.
const PERMITIDAS = [/^core\.(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks)$/i, /^extensions\.objectformat$/i,
    // onda 18m: nome de remoto só [A-Za-z0-9._-]; um remoto chamado "https://…" faria o git trocar a URL do push pelo url dele
    /^remote\.[A-Za-z0-9._-]+\.(?:url|fetch)$/i, /^branch\..+\.(?:remote|merge)$/is, /^user\.(?:name|email)$/i,
    /^submodule\..+\.(?:url|active|ignore|branch)$/is]; // o que `git submodule init` grava; nenhum comando do app desce no submódulo (update/fetch ficam fora)
export const chavePermitida = (k) => PERMITIDAS.some((re) => re.test(k));
/** Saída de `git config --list --show-scope --show-origin -z`: [{ escopo, origem, chave, valor }]. */
export const entradasConfig = (out) => {
    const p = String(out || '').split('\0'), r = [];
    for (let i = 0; i + 2 < p.length; i += 3) { const kv = p[i + 2], j = kv.indexOf('\n'); r.push({ escopo: p[i], origem: p[i + 1], chave: j < 0 ? kv : kv.slice(0, j), valor: j < 0 ? '' : kv.slice(j + 1) }); }
    return r;
};
export async function configDoRepo(raiz, { exec } = {}) {
    const r = await rodaGit(raiz, ['--no-optional-locks', '-C', raiz, 'config', '--list', '--show-scope', '--show-origin', '--includes', '-z'], [], { exec });
    if (r.code) recusa(409, 'não consegui ler a configuração deste repositório: a ação foi recusada');
    return entradasConfig(r.out).filter((e) => e.escopo !== 'command');
}
export async function exigeConfigPermitida(raiz, acao, { exec } = {}) {
    const cfg = await configDoRepo(raiz, { exec });
    const fora = [...new Set(cfg.filter((e) => !chavePermitida(e.chave)).map((e) => e.chave.replace(/[^\x20-\x7e]/g, '?').slice(0, 80)))];
    if (fora.length) recusa(409, `${acao} recusado: a configuração deste repositório tem ${fora.length === 1 ? 'uma chave que o app não aceita' : `${fora.length} chaves que o app não aceita`}: ${fora.slice(0, 12).join(', ')}${fora.length > 12 ? '…' : ''}. `
        + 'O app só aceita endereço de remoto, ramo, nome e e-mail na config do repositório. Tire essas chaves (git config --unset) ou faça a ação pelo terminal.', { chaves_recusadas: fora });
    return cfg;
}
// Onda 18m (P1) · UM analisador estrito do endereço do remoto, e o git recebe a URL REMONTADA das partes lidas: o que a tela mostra ("Para" e
// "Conecta em") é exatamente o que o git disca. Só três formas canônicas; host = [A-Za-z0-9.-] começando por letra ou dígito, ou IPv6 entre
// colchetes. Nada de usuário:senha, '#', '?', '\', '%', '@' extra, espaço ou caractere de controle em parte nenhuma: recusa antes do diálogo.
const HOST = String.raw`([A-Za-z0-9][A-Za-z0-9.-]{0,252}|\[[0-9A-Fa-f:.]{2,45}\])`, PORTA = String.raw`(?::(\d{1,5}))?`, CAMINHO = String.raw`([A-Za-z0-9._~+-][A-Za-z0-9._~+/-]{0,400})`;
const FORMAS = [
    ['https', new RegExp(`^https://${HOST}${PORTA}/${CAMINHO}$`)],
    ['ssh', new RegExp(`^ssh://(git@)?${HOST}${PORTA}/${CAMINHO}$`)], // sem usuário = o do sistema; nenhum outro usuário aceito
    ['scp', new RegExp(`^git@${HOST}:${CAMINHO}$`)],
];
/** { esquema, host, porta, caminho, url (remontada) } ou null. */
export function enderecoRemoto(u) {
    const s = String(u ?? '');
    for (const [forma, re] of FORMAS) {
        const m0 = re.exec(s); if (!m0) continue;
        const usuario = forma === 'ssh' ? m0[1] || '' : '', m = forma === 'ssh' ? [m0[0], ...m0.slice(2)] : m0;
        const host = m[1], caminho = forma === 'scp' ? m[2] : m[3], p = forma === 'scp' ? null : m[2];
        if (p != null && (Number(p) < 1 || Number(p) > 65535)) return null;
        // scp: o caminho precisa de '/', senão o git trata o endereço como NOME de remoto e lê .git/remotes/<nome> (arquivo do repositório)
        if (forma === 'scp' && !caminho.includes('/')) return null;
        if (/\.\.|\/\//.test(caminho)) return null;
        const esquema = forma === 'https' ? 'https' : 'ssh', porta = p ? Number(p) : esquema === 'https' ? 443 : 22;
        const monta = (h) => (forma === 'https' ? `https://${h}${p ? `:${porta}` : ''}/${caminho}` : forma === 'ssh' ? `ssh://${usuario}${h}${p ? `:${porta}` : ''}/${caminho}` : `git@${h}:${caminho}`);
        if (monta(host) !== s) return null; // remontada tem de ser igual à lida: nenhuma parte escondida
        const canonico = hostCanonico(host); // onda 18n (P3): a tela mostra e o git disca o host CANÔNICO
        return canonico ? { esquema, host: canonico, porta, caminho, url: monta(canonico) } : null;
    }
    return null;
}
// Onda 18n (P3) · host numérico não canônico: a tela mostrava 010.0.0.1 e o curl discava 8.0.0.1 (octal); 10.1 discava 10.0.0.1. O host lido
// passa pelo analisador de URL da plataforma e tem de sair IGUAL ao digitado (em minúsculas): forma octal, hexadecimal ou curta de IPv4,
// IPv6 não comprimido e nome que o analisador reescreve são recusados. Só dígitos e pontos = IPv4 de quatro partes decimais, sem zero à esquerda.
export function hostCanonico(host) {
    const h = String(host ?? '').toLowerCase();
    let c; try { c = new URL(`https://${h}`).hostname; } catch { return null; }
    if (c !== h) return null;
    if (/^[0-9.]+$/.test(h) && !/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(h)) return null;
    return c;
}
/** Para onde o transporte conecta de fato: o host e a porta lidos pelo mesmo analisador que remonta a URL entregue ao git. */
export const destinoDe = (u) => { const e = enderecoRemoto(u); return e ? `${e.host} (${e.esquema}, porta ${e.porta})` : '?'; };

// Push de verdade precisa de transporte e credencial, mas nunca os do repositório: ssh do sistema (onda 18n: GIT_SSH_COMMAND herdado
// não passa mais), ajudantes de credencial só da config global/sistema. O receive-pack vai na linha de comando (vale mais que a config).
// Onda 18l (P1): na linha de comando do push, valem mais que qualquer config que tenha escapado da lista.
export const TRANSPORTE_FIXO = [['http.sslVerify', 'true'], ['http.proxy', ''], ['http.followRedirects', 'false']];
const SSH_SEM_CONFIG = process.platform === 'win32' ? 'ssh -F NUL' : 'ssh -F /dev/null';
export async function transporteDeRede(raiz) {
    const ajudantes = [];
    for (const escopo of ['--system', '--global']) {
        const r = await rodaGit(raiz, ['--no-optional-locks', '-C', raiz, 'config', escopo, '--get-all', 'credential.helper'], TRAVAS, { cru: true }).catch(() => ({ out: '' }));
        ajudantes.push(...r.out.split('\n').filter(Boolean));
    }
    return [['core.sshCommand', SSH_SEM_CONFIG], ['credential.helper', ''], ...ajudantes.map((h) => ['credential.helper', h])];
}

// Onda 18i (P1-1b) · push só para remoto de rede (ssh ou https). Remoto local (caminho, file://) faz o git rodar os ganchos do repositório
// de destino e limpar GIT_CONFIG_* no transporte: recusado. Credencial no endereço nunca aparece na tela.
export const remotoDeRede = (u) => enderecoRemoto(u) !== null;

// Onda 18m (P3) · o repositório tem de morar DENTRO da raiz: `.git` é pasta de verdade (não arquivo-ponteiro nem link) e o git-dir e o
// common-dir resolvidos (realpath) ficam dentro dela. Worktree (gitfile) não é suportado.
// Onda 18n (P2) · CONTENÇÃO POR ESTRUTURA. git-dir e common-dir dentro da raiz não bastam: com .git/objects e .git/refs trocados por links
// para um repositório privado de fora, um clique de push mandava o commit de fora e o commit gravava objetos fora. Antes de QUALQUER git,
// a pasta .git INTEIRA é conferida no disco (sem rodar nada): HEAD, config, index, objects (info/pack inclusos), refs, packed-refs,
// info, hooks, modules, logs, shallow, worktrees e TODOS os descendentes. Nenhum link é aceito, mesmo para dentro;
// cada entrada resolve (realpath) para dentro de <raiz>/.git; objects/info/alternates e http-alternates
// não podem existir (emprestam objetos de outro repositório). A conferência tem teto de profundidade e de entradas: bateu no teto, RECUSA.
// Ausência de .git é permitida aqui para init/clone e testes de execução; .git arquivo ou link sempre recusa.
export const LIMITE_ESTRUTURA = Object.freeze({ fundo: 8, entradas: 20000 });
export function exigeEstruturaDentro(raiz, limite = LIMITE_ESTRUTURA) {
    const gd = path.join(raiz, '.git');
    const fora = (nome, porque) => recusa(409, `repositório recusado: a entrada .git/${String(nome).replace(/[^\x20-\x7e]/g, '?').slice(0, 120)} ${porque}. `
        + 'O app só trabalha com repositório que mora inteiro dentro da própria pasta; para este, use o terminal.', { repo_fora: true, entrada: `.git/${nome}`.slice(0, 200) });
    let st;
    try { st = fs.lstatSync(gd); } catch (e) { if (e.code === 'ENOENT') return; fora('.', 'não pôde ser lida'); }
    if (!st.isDirectory()) fora('.', 'não é uma pasta de verdade');
    let base;
    try { base = fs.realpathSync(gd); } catch { fora('.', 'não pôde ser resolvida'); }
    let vistas = 0;
    const anda = (rel, fundo) => {
        let dir;
        try { dir = fs.opendirSync(path.join(gd, rel)); } catch (e) { if (rel && e.code === 'ENOENT') return; fora(rel || '.', 'não pôde ser lida'); } // sumiu no meio (lock de manutenção do git): nada a conferir
        try { for (let d; (d = dir.readSync());) {
            const nome = rel ? `${rel}/${d.name}` : d.name;
            if (++vistas >= limite.entradas) fora(nome, `atingiu o teto de ${limite.entradas} entradas que o app confere`);
            if (d.isSymbolicLink()) fora(nome, 'é um link simbólico');
            let r;
            try { r = fs.realpathSync(path.join(gd, nome)); } catch (e) { if (e.code === 'ENOENT') continue; fora(nome, 'não pôde ser resolvida'); }
            if (!r.startsWith(base + path.sep)) fora(nome, 'aponta para fora da pasta .git deste repositório');
            if (nome === 'objects/info/alternates' || nome === 'objects/info/http-alternates') fora(nome, 'empresta objetos de outro repositório');
            if (d.isDirectory()) { if (fundo + 1 >= limite.fundo) fora(nome, `atingiu a profundidade ${limite.fundo} que o app confere`); anda(nome, fundo + 1); }
        } } finally { dir.closeSync(); }
    };
    anda('', 0);
}
export async function exigeRepoDentro(raiz, { exec } = {}) {
    const st = (() => { try { return fs.lstatSync(path.join(raiz, '.git')); } catch { return null; } })();
    if (!st || !st.isDirectory()) recusa(409, 'este repositório não tem a pasta .git dentro dele (o .git é um arquivo que aponta para outro lugar, ou um link). '
        + 'Worktree e repositório separado não são suportados pelo app: use o terminal.', { repo_fora: true });
    exigeEstruturaDentro(raiz); // onda 18n (P2): antes do primeiro git (o rev-parse abaixo já leria os links)
    const r = await git(raiz, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'], { exec });
    // forma canônica dos dois lados (no Windows: nome longo e caixa real; o git devolve C:/Users/longo, a pasta pode vir como RUNNER~1)
    const reais = r.code ? [] : r.out.split('\n').filter(Boolean).map((p) => { try { return fs.realpathSync.native(p.trim()); } catch { return null; } });
    const base = fs.realpathSync.native(raiz);
    if (reais.length !== 2 || reais.some((p) => !p || !(p === base || p.startsWith(base + path.sep))))
        recusa(409, 'o repositório deste projeto mora fora da pasta (git-dir ou common-dir apontam para outro lugar). Worktree não é suportado pelo app: use o terminal.', { repo_fora: true });
}

/** null = gh instalado e com login; senão, o texto que a tela mostra. `gh auth token` só lê o login local (a saída é descartada). */
export async function ghPronto(raiz) {
    if (!(await temComando('gh'))) return 'Para abrir PR por aqui, instale o GitHub CLI (gh). Sem ele, abra o PR pelo site do GitHub.';
    const r = await rodaGit(raiz, ['auth', 'token'], TRAVAS, { cmd: 'gh' }).catch(() => ({ code: 1 }));
    return r.code === 0 ? null : 'O GitHub CLI (gh) está instalado, mas sem login. Rode "gh auth login" no terminal uma vez e tente de novo.';
}

/** Onda 18h (P0-1): a raiz do git tem de ser um repositório da lista do app ou estar dentro de uma pasta de projeto, conferido por realpath. */
export function raizPermitida(raiz, { repos = [], raizes = [] } = {}) {
    const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
    const r = real(String(raiz || '')) || recusa(404, 'essa pasta não existe');
    const ok = repos.some((p) => real(p) === r) || raizes.some((p) => { const b = real(p); return b && r.startsWith(b + path.sep); });
    if (!ok) recusa(403, 'essa pasta não está na lista de repositórios nem dentro das pastas de projeto');
    return r;
}

async function temComando(nome) {
    return new Promise((resolve) => {
        const c = spawn('which', [nome], { stdio: 'ignore' });
        c.on('close', (code) => resolve(code === 0));
        c.on('error', () => resolve(false));
    });
}

/** O que mudou, para o commit: { arquivos (para o diálogo), caminhos (para o índice), fora (submódulo/repositório aninhado), temSubmodulo }. */
async function mudancas(raiz) {
    const [st, ls] = await Promise.all([execGit(raiz, ['status', '--porcelain=v1', '-z', '--untracked-files=all']), execGit(raiz, ['ls-files', '-s', '-z'])]);
    if (st.code) recusa(500, st.err || 'não consegui ler o que mudou');
    const gitlinks = new Set(String(ls.out).split('\0').filter((e) => e.startsWith('160000 ')).map((e) => e.slice(e.indexOf('\t') + 1)));
    const arquivos = [], caminhos = [], fora = [], ent = String(st.out).split('\0');
    for (let i = 0; i < ent.length; i++) {
        const e = ent[i]; if (e.length < 4) continue;
        const xy = e.slice(0, 2), nome = e.slice(3), antigo = /[RC]/.test(xy[0]) ? ent[++i] : null; // renomeado/copiado: a entrada seguinte é o nome antigo
        if (nome.endsWith('/') || gitlinks.has(nome) || fs.existsSync(path.join(raiz, nome, '.git'))) { fora.push(nome); continue; }
        arquivos.push(xy === '??' ? `${nome} (novo, não rastreado)` : /D/.test(xy) ? `${nome} (apagado)` : nome);
        caminhos.push(nome); if (antigo && !gitlinks.has(antigo)) caminhos.push(antigo);
    }
    return { arquivos, caminhos, fora, temSubmodulo: gitlinks.size > 0 || fs.existsSync(path.join(raiz, '.gitmodules')) };
}

/** Onda 19b · as conferências do push, num lugar só, valem iguais para o pull: nome de remoto, ramo local que existe, lista do que pode na
 *  config e o analisador estrito do endereço. `acao` = 'Push' | 'Pull' (só muda o texto). Devolve { remoto, ramo, dest } ou recusa. */
async function remotoERamo(raiz, corpo, acao) {
    const verbo = acao.toLowerCase();
    // onda 18j (P3a): nome que começa com '-' viraria opção (--force, --mirror, --all). Recusa em vez de limpar, e o ramo passa pelo
    // check-ref-format do próprio git. Os nomes ainda vão depois de `--`.
    const remoto = String(corpo.remoto || 'origin');
    if (!/^[A-Za-z0-9._][A-Za-z0-9._-]{0,99}$/.test(remoto)) recusa(400, `nome de remoto não aceito: "${remoto.slice(0, 60)}"`);
    // onda 18k (P3): só um RAMO LOCAL que existe (refs/heads/<x>, conferido na lista -z do próprio git). Nada de '+' (força), ':' (refspec),
    // HEAD/@/head, tag ou nome de ref completo. O refspec é montado por quem chama.
    const ramo = typeof corpo.ramo === 'string' && corpo.ramo ? corpo.ramo : (await execGit(raiz, ['symbolic-ref', '-q', '--short', 'HEAD'])).out.trim();
    const locais = new Set(String((await execGit(raiz, ['for-each-ref', '--format=%(refname)%00', 'refs/heads/'])).out).split('\0').map((x) => x.trim()).filter(Boolean));
    if (!ramo || ramo.length > 200 || /[^\x21-\x7e]/.test(ramo) || /^[-+]/.test(ramo) || /[:^~?*[\\]|@\{|\.\.|\/\/|^@$|^refs\//.test(ramo) || /^head$/i.test(ramo)
        || !locais.has(`refs/heads/${ramo}`)) recusa(400, `nome de ramo não aceito: "${String(ramo).slice(0, 60)}" (só um ramo local que existe)`);
    // onda 18l: só a lista do que pode; o endereço sai da própria config (pushurl e insteadOf já foram recusados)
    const cfg = await exigeConfigPermitida(raiz, acao);
    const enderecos = cfg.filter((e) => e.chave.toLowerCase() === `remote.${remoto.toLowerCase()}.url` && e.chave.slice(7, -4) === remoto).map((e) => e.valor.trim()).filter(Boolean);
    if (!enderecos.length) recusa(400, `o remoto "${remoto}" não existe neste repositório`);
    if (enderecos.length > 1) recusa(400, `o remoto "${remoto}" tem ${enderecos.length} endereços: o app só faz ${verbo} para um. Deixe um só (git remote set-url) ou faça pelo terminal.`);
    // onda 18m (P1): o endereço passa pelo analisador estrito; o git recebe a URL REMONTADA (não o nome do remoto nem o texto cru da config)
    const dest = enderecoRemoto(enderecos[0]);
    // a recusa não ecoa o endereço (um pedaço dele poderia ser lido como outro host, ou ser senha): diz só o que há de errado nele
    const achados = [['@', /@/.test(enderecos[0].replace(/^ssh:\/\/git@|^git@/, ''))], ['#', /#/.test(enderecos[0])], ['?', /\?/.test(enderecos[0])], ['\\', /\\/.test(enderecos[0])],
        ['%', /%/.test(enderecos[0])], ['espaço ou caractere de controle', /[\s\x00-\x1f\x7f]/.test(enderecos[0])]].filter(([, s]) => s).map(([c]) => c);
    if (!dest) recusa(400, `${verbo} só para remoto de rede, num endereço que o app aceita: o do remoto "${remoto}" não serve${achados.length ? ` (tem ${achados.join(', ')})` : ''}. `
        + 'Aceito só https://host[:porta]/caminho, ssh://git@host[:porta]/caminho ou git@host:dono/repo, sem usuário ou senha no endereço e sem #, ?, %, \\ ou @ a mais. '
        + 'Pasta deste computador ou file:// também não: o git rodaria programas do repositório de destino.', { remoto_local: true, endereco_recusado: true });
    return { remoto, ramo, dest };
}
/** Onda 19b · a linha de comando do pull: só avanço rápido, sem rebase, sem etiqueta, sem submódulo, com o programa do outro lado fixado. O
 *  ramo remoto entra no ramo de acompanhamento e de lá no ramo atual; se divergiu, o git recusa e nada muda. */
export const argsPull = (url, remoto, ramo) => ['pull', '--ff-only', '--no-rebase', '--no-tags', '--no-recurse-submodules', '--no-verify', '--no-autostash', '--no-edit',
    '--upload-pack=git-upload-pack', '--', url, `+refs/heads/${ramo}:refs/remotes/${remoto}/${ramo}`];
/** Onda 19b · a pilha de mudanças guardadas (stash): [{ n, em (ms), assunto }]. */
async function guardadas(raiz) {
    const r = await execGit(raiz, ['stash', 'list', '--format=%gd%x1f%ct%x1f%gs']);
    return r.code ? [] : r.out.split('\n').filter(Boolean).map((l) => l.split('\x1f')).filter((p) => p.length === 3 && /^stash@\{\d+\}$/.test(p[0]))
        .map(([ref, em, assunto]) => ({ n: Number(ref.slice(7, -1)), em: Number(em) * 1000 || null, assunto: assunto.slice(0, 200) }));
}

export async function gitConsultar(raiz, opcao, params = {}) {
    if (!raiz || !dentroDaRaiz(raiz, '.')) recusa(400, 'raiz inválida');
    if (!fs.existsSync(path.join(raiz, '.git'))) return { ok: false, erro: 'não é um repositório git', opcao };
    await exigeRepoDentro(raiz); // onda 18m: status/diff/log nunca leem um repositório de fora da raiz
    switch (opcao) {
        case 'status': {
            // onda 19b: nome com acento sai como é (sem isto vinha "com espa\303\247o.txt" e o "Preparar" não achava o arquivo).
            // shortcut: nome com aspas, barra invertida ou quebra de linha ainda vem entre aspas; trocar por `-z` se isso aparecer.
            const r = await execGit(raiz, ['status', '--porcelain=v2', '--branch'], { ajuste: [['core.quotePath', 'false']] });
            return { ok: r.code === 0, opcao, texto: r.out, erro: r.code ? r.err : undefined };
        }
        case 'diff': {
            const arquivo = params.arquivo ? String(params.arquivo) : null;
            if (arquivo && !dentroDaRaiz(raiz, arquivo)) recusa(400, 'arquivo fora da raiz');
            const args = ['diff', '--no-color', '--no-ext-diff', '--no-textconv'];
            if (params.staged) args.push('--staged');
            if (arquivo) args.push('--', arquivo);
            const r = await execGit(raiz, args);
            return { ok: r.code === 0 || r.code === 1, opcao, texto: r.out, erro: r.code && !r.out ? r.err : undefined };
        }
        case 'log': {
            const n = Math.min(Math.max(Number(params.n) || 20, 1), 200);
            const r = await execGit(raiz, ['log', '-n', String(n), '--pretty=format:%h|%an|%ad|%s', '--date=short']);
            const linhas = r.out.split('\n').filter(Boolean).map((l) => {
                const [hash, autor, data, ...resto] = l.split('|');
                return { hash, autor, data, assunto: resto.join('|') };
            });
            return { ok: r.code === 0, opcao, itens: linhas, erro: r.code ? r.err : undefined };
        }
        case 'branches': {
            const r = await execGit(raiz, ['branch', '--list', '--no-color']);
            const atual = (await execGit(raiz, ['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim();
            const lista = r.out.split('\n').map((l) => l.replace(/^\*?\s+/, '').trim()).filter(Boolean);
            return { ok: r.code === 0, opcao, atual, itens: lista, erro: r.code ? r.err : undefined };
        }
        case 'stash': return { ok: true, opcao, itens: await guardadas(raiz) }; // onda 19b
        default:
            recusa(400, `opção desconhecida: ${opcao}`);
    }
}

export async function gitAcao(raiz, acao, corpo = {}, { confirmacao } = {}) {
    if (!raiz || !dentroDaRaiz(raiz, '.')) recusa(400, 'raiz inválida');
    if (!fs.existsSync(path.join(raiz, '.git'))) recusa(400, 'não é um repositório git');
    if (acao !== 'open') await exigeRepoDentro(raiz); // onda 18m: commit/push/pr nunca agem num repositório de fora da raiz
    switch (acao) {
        case 'commit': {
            const msg = String(corpo.mensagem || '').trim();
            if (!msg || msg.length > 500) recusa(400, 'mensagem de commit: 1–500 caracteres');
            // Onda 18k (P1): lista EXPLÍCITA de arquivos (status -z, que já leva --ignore-submodules=all), sem gitlink nem repositório
            // aninhado; o índice é atualizado por `update-index -z --stdin` (caminho literal, sem pathspec, sem descer em submódulo).
            await exigeConfigPermitida(raiz, 'Commit'); // onda 18l: core.worktree e afins ficam fora da lista
            const { arquivos: todos, caminhos, fora } = await mudancas(raiz);
            // onda 19b: `so_preparado` = entra só o que já está no índice (preparado arquivo a arquivo); o resto fica como está
            const so = corpo.so_preparado === true, arquivos = so ? String((await execGit(raiz, ['diff', '--cached', '--name-only', '-z'])).out).split('\0').filter(Boolean) : todos;
            if (!arquivos.length) recusa(400, so ? 'nada preparado: prepare um arquivo antes, ou faça o commit de tudo' : 'nada para commitar: nenhum arquivo mudou');
            const TETO = 40, lista = arquivos.slice(0, TETO).map((a) => `• ${a}`);
            if (arquivos.length > TETO) lista.push(`… e mais ${arquivos.length - TETO}`);
            const n = `${arquivos.length} ${arquivos.length === 1 ? 'arquivo' : 'arquivos'}`;
            const resumo = `Commit no repositório ${path.basename(raiz)}:\n${msg}\n\n${so ? `Entra SÓ o que está preparado (${n}); o que mudou e não foi preparado fica de fora` : `Entra TUDO o que mudou, inclusive arquivo não rastreado (${n})`}:\n${lista.join('\n')}`
                + (fora.length ? `\n\nFicam de fora (submódulo ou repositório dentro desta pasta: o app não entra neles): ${fora.slice(0, 10).join(', ')}${fora.length > 10 ? '…' : ''}` : '');
            if (!confirmacao) return { precisaConfirmar: true, resumo, pedido: pedirConfirmacao(resumo) };
            exigeConfirmacao({ confirmacao }, resumo); // onda 18e: token do diálogo, não o eco do resumo
            const add = so ? { code: 0 } : await execGit(raiz, ['update-index', '--add', '--remove', '-z', '--stdin'], { entrada: caminhos.join('\0') + '\0' });
            if (add.code) return { ok: false, erro: add.err || 'falha ao preparar arquivos' };
            const r = await execGit(raiz, ['commit', '--no-verify', '-m', msg]);
            return { ok: r.code === 0, feito: r.out.trim() || 'commit criado', erro: r.code ? r.err : undefined };
        }
        case 'push': {
            const { remoto, ramo, dest } = await remotoERamo(raiz, corpo, 'Push');
            // onda 18n: "certificado conferido" só vale para https; no ssh quem confere a chave do servidor é o ssh do sistema
            const resumo = `Push em ${remoto}/${ramo} do repositório ${path.basename(raiz)}.\nPara: ${dest.url}\nConecta em: ${dest.host} (${dest.esquema}, porta ${dest.porta}), `
                + (dest.esquema === 'https' ? 'sem proxy do repositório e com o certificado conferido' : 'pelo ssh do sistema (a chave do servidor é conferida por ele), sem comando de ssh do repositório');
            if (!confirmacao) return { precisaConfirmar: true, resumo, pedido: pedirConfirmacao(resumo), destino: { host: dest.host, porta: dest.porta, esquema: dest.esquema, url: dest.url } };
            exigeConfirmacao({ confirmacao }, resumo); // onda 18e: token do diálogo, não o eco do resumo
            const r = await execGit(raiz, ['push', '--receive-pack=git-receive-pack', '--no-recurse-submodules', '--no-verify', '--no-force-with-lease', '--', dest.url, `refs/heads/${ramo}:refs/heads/${ramo}`], { ajuste: [...await transporteDeRede(raiz), ...TRANSPORTE_FIXO] });
            return { ok: r.code === 0, feito: r.out.trim() || r.err?.trim() || 'push enviado', erro: r.code ? r.err : undefined };
        }
        // ── Onda 19b: pull (só avanço rápido), preparar por arquivo e mudanças guardadas (stash). Tudo pela porta única, com a lista do que pode.
        case 'pull': {
            const { remoto, ramo, dest } = await remotoERamo(raiz, corpo, 'Pull');
            const atual = (await execGit(raiz, ['symbolic-ref', '-q', '--short', 'HEAD'])).out.trim();
            if (ramo !== atual) recusa(400, `o pull só atualiza o ramo em que você está (${atual || 'nenhum'}); troque de ramo no terminal antes`);
            const resumo = `Pull de ${remoto}/${ramo} no repositório ${path.basename(raiz)}, só por avanço rápido.\nDe: ${dest.url}\nConecta em: ${dest.host} (${dest.esquema}, porta ${dest.porta}), `
                + (dest.esquema === 'https' ? 'sem proxy do repositório e com o certificado conferido\n' : 'pelo ssh do sistema (a chave do servidor é conferida por ele), sem comando de ssh do repositório\n')
                + 'Se o seu ramo e o remoto divergiram, nada muda: o app não faz merge nem rebase.';
            if (!confirmacao) return { precisaConfirmar: true, resumo, pedido: pedirConfirmacao(resumo), destino: { host: dest.host, porta: dest.porta, esquema: dest.esquema, url: dest.url } };
            exigeConfirmacao({ confirmacao }, resumo);
            const r = await execGit(raiz, argsPull(dest.url, remoto, ramo), { timeout: 60_000, ajuste: [...await transporteDeRede(raiz), ...TRANSPORTE_FIXO] });
            return { ok: r.code === 0, feito: r.out.trim().split('\n').pop() || 'pull feito', erro: r.code ? (/not possible to fast-forward|non-fast-forward|diverg/i.test(r.err) ? 'o seu ramo e o remoto divergiram: o app só faz avanço rápido. Resolva pelo terminal.' : r.err) : undefined };
        }
        case 'preparar': {
            const arq = String(corpo.arquivo || ''), tirar = corpo.tirar === true;
            if (!arq || arq.includes('\0') || path.isAbsolute(arq) || !dentroDaRaiz(raiz, arq)) recusa(400, 'arquivo fora da raiz');
            await exigeConfigPermitida(raiz, 'Preparar');
            const { caminhos, fora } = await mudancas(raiz);
            if (fora.includes(arq)) recusa(400, 'submódulo ou repositório dentro desta pasta: o app não entra nele');
            if (!caminhos.includes(arq)) recusa(400, 'esse arquivo não tem mudança');
            // caminho literal nos dois sentidos: update-index pelo stdin; reset com GIT_LITERAL_PATHSPECS (sempre ligado) depois de `--`
            const r = tirar ? await execGit(raiz, ['reset', '-q', '--', arq]) : await execGit(raiz, ['update-index', '--add', '--remove', '-z', '--stdin'], { entrada: `${arq}\0` });
            return { ok: r.code === 0, feito: tirar ? `${arq} saiu do preparado` : `${arq} preparado para o commit`, erro: r.code ? r.err || 'o git recusou' : undefined };
        }
        case 'ramo': { // D1035 · abre um ramo novo a partir de onde você está e passa para ele; o que mudou na pasta vai junto
            const nome = String(corpo.nome || '').trim();
            if (!/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,99}$/.test(nome) || /\.\.|\/\/|\/$|\.$|\.lock$|\/\./.test(nome) || /^head$/i.test(nome))
                recusa(400, `nome de ramo não aceito: "${nome.slice(0, 60)}" (letras, números, ponto, hífen e barra)`);
            if ((await execGit(raiz, ['check-ref-format', '--branch', nome])).code) recusa(400, `o git não aceita "${nome}" como nome de ramo`);
            if (!(await execGit(raiz, ['show-ref', '--verify', '--quiet', `refs/heads/${nome}`])).code) recusa(409, `o ramo "${nome}" já existe`);
            await exigeConfigPermitida(raiz, 'Ramo');
            const atual = (await execGit(raiz, ['symbolic-ref', '-q', '--short', 'HEAD'])).out.trim() || 'commit solto';
            const resumo = `Abrir o ramo "${nome}" a partir de ${atual} no repositório ${path.basename(raiz)} e passar para ele.\nNada sai desta máquina; o que mudou na pasta continua como está, agora no ramo novo.`;
            if (!confirmacao) return { precisaConfirmar: true, resumo, pedido: pedirConfirmacao(resumo) };
            exigeConfirmacao({ confirmacao }, resumo);
            const r = await execGit(raiz, ['switch', '--no-track', '-c', nome]);
            return { ok: r.code === 0, feito: `ramo ${nome} aberto (antes: ${atual})`, erro: r.code ? r.err || 'o git recusou' : undefined };
        }
        case 'stash_guardar': {
            const msg = String(corpo.mensagem || '').trim().replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 200);
            await exigeConfigPermitida(raiz, 'Guardar');
            // Só o que o git acompanha. `--include-untracked` limpa a pasta com o pathspec mágico `:/`, que os caminhos literais (sempre ligados
            // aqui) não entendem: o arquivo novo ficaria na pasta E na pilha, e o "Aplicar" bateria nele. Arquivo novo fica onde está, e o cartão diz.
            const todas = (await mudancas(raiz)).arquivos, novos = todas.filter((a) => a.endsWith(' (novo, não rastreado)')).length, arquivos = todas.filter((a) => !a.endsWith(' (novo, não rastreado)'));
            if (!arquivos.length) recusa(400, novos ? 'nada para guardar: só há arquivo novo que o git ainda não acompanha (prepare-o antes, e ele entra)' : 'nada para guardar: nenhum arquivo mudou');
            const resumo = `Guardar as mudanças do repositório ${path.basename(raiz)} na pilha (stash)${msg ? `: ${msg}` : ''}.\n${arquivos.length} ${arquivos.length === 1 ? 'arquivo sai' : 'arquivos saem'} da pasta de trabalho e ${arquivos.length === 1 ? 'fica guardado' : 'ficam guardados'}. `
                + `Volta com “Aplicar”.${novos ? ` Arquivo novo que o git ainda não acompanha fica na pasta como está (${novos}).` : ''}\n${arquivos.slice(0, 20).map((a) => `• ${a}`).join('\n')}${arquivos.length > 20 ? `\n… e mais ${arquivos.length - 20}` : ''}`;
            if (!confirmacao) return { precisaConfirmar: true, resumo, pedido: pedirConfirmacao(resumo) };
            exigeConfirmacao({ confirmacao }, resumo);
            const r = await execGit(raiz, ['stash', 'push', ...(msg ? ['-m', msg] : [])]);
            return { ok: r.code === 0, feito: 'mudanças guardadas na pilha', erro: r.code ? r.err || r.out : undefined };
        }
        case 'stash_aplicar': {
            const n = Number(corpo.n), item = Number.isInteger(n) ? (await guardadas(raiz)).find((x) => x.n === n) : null;
            if (!item) recusa(404, 'essa mudança guardada não existe mais');
            await exigeConfigPermitida(raiz, 'Aplicar');
            const resumo = `Aplicar a mudança guardada ${n} (“${item.assunto}”) no repositório ${path.basename(raiz)}.\nEla continua guardada na pilha. Se bater com o que mudou depois, o git avisa do conflito (pode deixar marcas de conflito nos arquivos); a mudança guardada não é perdida.`;
            if (!confirmacao) return { precisaConfirmar: true, resumo, pedido: pedirConfirmacao(resumo) };
            exigeConfirmacao({ confirmacao }, resumo);
            const r = await execGit(raiz, ['stash', 'apply', '--quiet', `stash@{${n}}`]);
            return { ok: r.code === 0, feito: 'mudança guardada aplicada', erro: r.code ? r.err || r.out : undefined };
        }
        case 'pr': {
            const gh = await ghPronto(raiz);
            if (gh) recusa(400, gh, { sem_gh: true });
            // onda 18k: o gh roda `git status` por dentro, sem a opção que impede descer em submódulo: repositório com submódulo não abre PR por aqui
            if ((await mudancas(raiz)).temSubmodulo) recusa(400, 'este repositório tem submódulo: abra o PR pelo site do GitHub (o app não roda o gh onde ele entraria no submódulo)');
            const titulo = String(corpo.titulo || '').trim();
            if (!titulo || titulo.length > 200) recusa(400, 'título do PR: 1–200 caracteres');
            const base = String(corpo.base || 'main').replace(/[^a-zA-Z0-9._/-]/g, '');
            const rascunho = corpo.draft === true;
            const corpoPr = String(corpo.body || '').slice(0, 4000); // sem --body o gh pergunta no terminal (aqui não há terminal)
            // B3: o resumo (e o sha do token de confirmação) passam a cobrir título, BASE, RASCUNHO e o CORPO inteiro do PR:
            // antes, aprovar título+base liberava qualquer corpo/rascunho, porque o resumo nunca olhava para esses dois campos.
            const resumo = `Abrir PR "${titulo}" → ${base} no repositório ${path.basename(raiz)}.\n${rascunho ? 'Como RASCUNHO (draft): não fica visível a todos ainda.' : 'Não é rascunho: fica visível a quem acessa o repositório.'}\nCorpo do PR:\n${corpoPr || '(vazio)'}`;
            if (!confirmacao) return { precisaConfirmar: true, resumo, pedido: pedirConfirmacao(resumo) };
            exigeConfirmacao({ confirmacao }, resumo); // onda 18e: token do diálogo, não o eco do resumo
            const args = ['pr', 'create', '--title', titulo, '--base', base, '--body', corpoPr];
            if (rascunho) args.push('--draft');
            // onda 18h (P2-4): era `git pr` (não existe). O gh roda git por dentro: leva as mesmas travas pelo ambiente.
            const r = await execGit(raiz, args, { cmd: 'gh' });
            const url = (r.out || r.err || '').match(/https?:\/\/\S+/)?.[0] || null;
            return { ok: r.code === 0, feito: url || 'PR criado', url, erro: r.code ? r.err : undefined };
        }
        case 'open': {
            const alvo = corpo.alvo ? String(corpo.alvo) : '.';
            if (!dentroDaRaiz(raiz, alvo)) recusa(400, 'alvo fora da raiz');
            const caminho = path.resolve(raiz, alvo);
            const editor = process.env.KOEMA_EDITOR || 'code';
            const resumo = `Abrir ${alvo === '.' ? 'o repositório' : alvo} no editor (${editor}).`;
            if (!confirmacao) return { precisaConfirmar: true, resumo, pedido: pedirConfirmacao(resumo) };
            exigeConfirmacao({ confirmacao }, resumo); // onda 18e: token do diálogo, não o eco do resumo
            return new Promise((resolve) => {
                const c = spawn(editor, [caminho], { stdio: 'ignore', detached: true });
                c.on('error', (e) => resolve({ ok: false, erro: `editor não abriu: ${e.message}` }));
                c.on('spawn', () => { try { c.unref(); } catch { /* ok */ } resolve({ ok: true, feito: resumo }); });
            });
        }
        default:
            recusa(400, `ação desconhecida: ${acao}`);
    }
}

/** `permitidas()` = { repos: [caminho], raizes: [caminho] } (lista de repositórios do app e pastas de projeto). */
export function registrarGit(roteador, { permitidas = () => ({}) } = {}) {
    roteador.leitura('/api/k/git/consultar', async (q) => {
        if (!q.get('raiz')) recusa(400, 'falta raiz');
        const raiz = raizPermitida(q.get('raiz'), permitidas());
        return gitConsultar(raiz, q.get('opcao'), { arquivo: q.get('arquivo'), staged: q.get('staged') === '1', n: q.get('n') });
    });
    roteador.escrita('/api/k/git/acao', async (c) => {
        if (!c.raiz) recusa(400, 'falta raiz');
        const raiz = raizPermitida(c.raiz, permitidas());
        return gitAcao(raiz, c.acao, c.corpo || {}, { confirmacao: c.confirmacao });
    });
}
