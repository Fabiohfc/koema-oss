// Assinaturas (D503) · catálogo, trava de confidencialidade e executor. A conversa fala com o programa da assinatura em
// modo não interativo: sem shell (vetor de argumentos), ambiente por lista de permitidos, pasta de trabalho vazia fora da
// home, tempo limite, tetos de entrada e saída, e cancelamento que mata o grupo do processo. O app não guarda credencial
// e não abre arquivo de login: quem autentica é o próprio programa, com o que ele já tem.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { LANCADORES } from '../onda2/terminal.mjs';
import { recusa, limpa, tenta, semLinkDoSistema } from '../onda2/comum.mjs';
import { mataGrupo } from '../plataforma/processo.mjs';
import { detectar } from '../modelos/escolher.mjs';
import { checkWindowsCmdShimCommandLineSize } from '../estudio/sistemas/limite-comando-windows.mjs';
import { FAMILIAS, LANCADOR, FORA, FALTA_LOGIN, ESFORCO_CLI, FAMILIAS_COM_ESFORCO, esforcoObservado, modeloObservado, usoCodex, cotaCodex } from './tabela.mjs';

export const RECUSA_CONFIDENCIAL = 'Conversa confidencial: só modelo local. Nada foi enviado à assinatura.';
// Variáveis que o filho recebe. Nada de token do app, chave de API ou variável da sessão que subiu a ponte.
const AMBIENTE = ['HOME', 'PATH', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS',
  'KOEMA_ESTUDIO_SESSION_FILE', 'KOEMA_ESTUDIO_URL',
  // Windows (teste real no maquina-b, 27/11): sem a casa e as pastas do perfil o claude.exe não acha o próprio login e a conta logada some do passo 4/7.
  'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'windir', 'PATHEXT', 'TEMP', 'TMP', 'ComSpec'];
// Mesma regra do terminal (`instalado` lá não é exportado e o arquivo não pode ser editado).
const instaladoReal = (bin) => tenta(() => { fs.accessSync(bin, fs.constants.X_OK); return fs.statSync(bin).isFile(); }, false);

// Trava: o critério é o `detectar` de modelos/escolher.mjs, sem regra nova. Olha a frente e TODAS as mensagens, no texto
// como veio e em minúsculas (as marcas "business plan" e "plano de negócios" de lá só casam em minúsculas).
// `marca` = a marca que a conversa já tem no servidor. `confidencial: true` da tela só sobe; `false` é ignorado.
// D1028 · cota do codex: o `exec` não a imprime e roda --ephemeral (sem arquivo de sessão). O `app-server` do mesmo programa responde
// account/rateLimits/read; só esse pedido vai, sem conversa. Sem resposta em `prazo`, cota fica null (não informada).
export function cotaAppServer(bin, env, { prazo = 10e3, gerar = spawn } = {}) {
  return new Promise((ok) => {
    let filho, buf = '', feito = false;
    const fim = (v) => { if (feito) return; feito = true; clearTimeout(t); tenta(() => filho?.kill('SIGKILL')); ok(v); };
    const t = setTimeout(() => fim(null), prazo);
    try { filho = gerar(bin, ['app-server'], { env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); } catch { return fim(null); }
    filho.on('error', () => fim(null)); filho.on('close', () => fim(null));
    filho.stdout.on('data', (d) => {
      buf += d; const ls = buf.split('\n'); buf = ls.pop();
      for (const l of ls) { const m = tenta(() => JSON.parse(l), null); if (m?.id === 2) return fim(cotaCodex(m.result?.rateLimits)); if (m?.id === 1 && !m.result) return fim(null); }
    });
    filho.stdin.on('error', () => {});
    filho.stdin.write(['{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"koema","version":"1"}}}', '{"jsonrpc":"2.0","method":"initialized"}', '{"jsonrpc":"2.0","id":2,"method":"account/rateLimits/read"}', ''].join('\n'));
  });
}
export function trava({ mensagens = [], frente, confidencial, conteudos = [] } = {}, marca = []) {
  const textos = [frente, ...(Array.isArray(mensagens) ? mensagens : []).map((m) => m?.content)].filter((t) => typeof t === 'string');
  const achados = detectar({ conteudos: [...textos.flatMap((t) => [{ texto: t }, { texto: t.toLowerCase() }]), ...(Array.isArray(conteudos) ? conteudos : [])] });
  const tipos = [...new Set([...(Array.isArray(marca) ? marca : []), ...achados, ...(confidencial === true ? ['marcado_na_tela'] : [])])].sort();
  return { confidencial: tipos.length > 0, tipos };
}

// Uma mensagem só vai como veio. Várias viram um texto corrido com os papéis marcados.
export function montar(mensagens) {
  if (!Array.isArray(mensagens) || !mensagens.length || mensagens.length > 400) recusa(400, 'mensagens inválidas');
  for (const m of mensagens) if (!['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string' || m.content.includes('\0')) recusa(400, 'mensagem inválida: papel user ou assistant, conteúdo em texto');
  if (mensagens.at(-1).role !== 'user' || !mensagens.at(-1).content.trim()) recusa(400, 'a última mensagem tem de ser do usuário e ter texto');
  if (mensagens.length === 1) return mensagens[0].content;
  return `Conversa até aqui. Responda só à última mensagem do usuário.\n\n${mensagens.map((m) => `[${m.role === 'user' ? 'usuário' : 'assistente'}]\n${m.content}`).join('\n\n')}`;
}

// stderr é controlado pelo CLI. Preserva só termos diagnósticos de uma lista
// fechada, sem gravar valores arbitrários (conta, organização, token ou caminho).
function linhasDiagnosticas(stderr) {
  return String(stderr || '').split(/\r?\n/).filter(l => l.trim()).slice(0, 3).map(l => {
    const termos = l.match(/\b(?:EACCES|EINVAL|ENOENT|EPERM|ETIMEDOUT|ENOTDIR|ECONNREFUSED|timeout|timed out|access denied|permission denied|not found|appdata|cwd|spawn|error)\b/gi);
    return termos?.join(' ').slice(0, 160) || '[linha omitida para proteger dados da conta]';
  });
}

export function gravadorLogin(arquivo) {
  return (dados) => {
    if (!arquivo) return;
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    fs.appendFileSync(arquivo, JSON.stringify(dados) + '\n', { mode: 0o600 });
  };
}

// Predator 19/12: no Windows o os.tmpdir() fica DENTRO da home (C:\\Users\\<u>\\AppData\\Local\\Temp) e o raiz() recusava
// tudo ('etapa cwd'). Lá a base vai para a raiz do disco do sistema, uma pasta por usuário, fora da home; o programa
// então não sobe até C:\\Users\\<u>\\CLAUDE.md. A ACL é fechada só para o usuário (protegerPastaWindows).
export function basePadraoAssinaturas({ plataforma = process.platform, ambiente = process.env, tmp = os.tmpdir(), reserva = false } = {}) {
  if (plataforma !== 'win32') return reserva ? null : path.join(ambiente.XDG_RUNTIME_DIR || tmp, 'koema-assinaturas');
  const disco = String(ambiente.SystemDrive || ambiente.SYSTEMDRIVE || 'C:').replace(/[\\/]+$/, '');
  const usuario = String(ambiente.USERNAME || ambiente.username || 'usuario').replace(/[^A-Za-z0-9._-]/g, '_') || 'usuario';
  // reserva: máquina com a raiz do disco trancada (o padrão do Windows deixa usuário comum criar pasta lá; empresa pode tirar).
  // ProgramData também fica fora da home e aceita pasta nova de usuário comum; a ACL é conferida do mesmo jeito.
  const pai = reserva ? String(ambiente.ProgramData || ambiente.PROGRAMDATA || path.win32.join(disco + '\\', 'ProgramData')) : disco + '\\';
  return path.win32.join(pai, 'koema-assinaturas-' + usuario);
}

// Windows: herança da raiz do disco deixa 'Authenticated Users' modificar subpastas; corta a herança e dá controle total
// só ao usuário atual. Depois CONFERE a ACL efetiva por SID (independe do idioma do Windows): dono tem de ser o usuário
// (ou Administradores/SYSTEM), herança cortada, e nenhuma regra de permissão para outro SID. Pasta pré-criada por outro
// usuário ou com ACE explícita alheia vira recusa (nada é rodado numa pasta aberta). Roda uma vez por processo e pasta.
export const SIDS_CONFIAVEIS = Object.freeze(['S-1-5-18', 'S-1-5-32-544']); // SYSTEM, Administradores
const LER_ACL_PS = "$a=Get-Acl -LiteralPath $env:KOEMA_PASTA_ACL;$S=[System.Security.Principal.SecurityIdentifier];" +
  "[pscustomobject]@{eu=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;dono=$a.GetOwner($S).Value;" +
  "protegida=$a.AreAccessRulesProtected;regras=@($a.GetAccessRules($true,$true,$S)|%{[pscustomobject]@{sid=$_.IdentityReference.Value;tipo=[string]$_.AccessControlType}})}|ConvertTo-Json -Compress -Depth 4";
// Aberto de dentro do PowerShell 7, o filho herda o PSModulePath do 7 e o powershell.exe (5.1) não carrega o Get-Acl.
// Sem a variável, o 5.1 monta o caminho padrão dele.
export const semPsModulePath = (amb) => Object.fromEntries(Object.entries(amb).filter(([k]) => k.toUpperCase() !== 'PSMODULEPATH'));
export function protegerPastaWindows(pastaBase, { ambiente = process.env, executar = execFileSyncReal } = {}) {
  const dono = ambiente.USERDOMAIN ? `${ambiente.USERDOMAIN}\\${ambiente.USERNAME}` : ambiente.USERNAME;
  if (!dono) recusa(500, 'não foi possível identificar o usuário do Windows para proteger a pasta das assinaturas: nada foi rodado');
  executar('icacls', [pastaBase, '/inheritance:r', '/grant:r', `${dono}:(OI)(CI)F`], { windowsHide: true, timeout: 15000, stdio: 'ignore' });
  const bruto = executar('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', LER_ACL_PS],
    { windowsHide: true, timeout: 30000, encoding: 'utf8', env: { ...semPsModulePath(ambiente), KOEMA_PASTA_ACL: pastaBase } });
  conferirAclWindows(JSON.parse(String(bruto || '').trim() || 'null'));
}
export function conferirAclWindows(acl) {
  const nega = (m) => recusa(500, `a pasta de trabalho das assinaturas não é só do usuário (${m}): apague a pasta e tente de novo; nada foi rodado`);
  if (!acl || typeof acl.eu !== 'string' || !acl.eu.startsWith('S-1-')) nega('ACL ilegível');
  const confia = new Set([acl.eu, ...SIDS_CONFIAVEIS]);
  if (!confia.has(acl.dono)) nega('dono é outro usuário');
  if (acl.protegida !== true) nega('herança não foi cortada');
  const regras = Array.isArray(acl.regras) ? acl.regras : acl.regras ? [acl.regras] : [];
  const alheia = regras.find(r => r?.tipo === 'Allow' && !confia.has(r.sid));
  if (alheia) nega('há permissão para outro usuário');
  if (!regras.some(r => r?.tipo === 'Allow' && r.sid === acl.eu)) nega('o usuário não tem acesso');
}
function execFileSyncReal(...a) { return execFileSync(...a); }

export function criarAssinaturas({
  lancadores = LANCADORES, instalado = instaladoReal, familias = FAMILIAS, mapa = LANCADOR, fora = FORA,
  lancadoresEnxame = [],
  marcaDe = () => [], registro = () => {}, agora = Date.now, ambiente = process.env,
  plataforma = process.platform, base = basePadraoAssinaturas({ plataforma, ambiente }), home = os.homedir(),
  baseReserva = basePadraoAssinaturas({ plataforma, ambiente, reserva: true }),
  // icacls só existe no Windows de verdade; testes que simulam win32 no Linux injetam protegerPasta quando querem vê-lo
  protegerPasta = plataforma === 'win32' && process.platform === 'win32' ? (b) => protegerPastaWindows(b, { ambiente }) : () => {}, executarEstado = execFile, diagnosticoLogin = () => {},
  tempoLimite = 180e3, tetoEntrada = 96 << 10, tetoEntradaPorConversa = null, tetoSaida = 512 << 10, graca = 1500, validadeEstado = 60e3, guarda = 600e3, maxAtivas = 3,
  politica = () => ({ modo: 'leitura', pastas: [] }),
  lerCota = null, // D1028: consulta de cota do codex (o app passa cotaAppServer); sem ela, cota do codex fica não informada
  pool = null, // onda 18f (C7): fila de contas por família (assinaturas/pool.mjs); sem pool, a conta é a da casa, como antes
} = {}) {
  const pedidos = new Map(), visto = new Map(), cacheEstado = new Map();
  const valorEnv = k => ambiente[k] ?? (plataforma === 'win32' ? ambiente[Object.keys(ambiente).find(nome => nome.toUpperCase() === k.toUpperCase())] : undefined);
  const env = (conta = null) => ({ ...Object.fromEntries(AMBIENTE.map(k => [k, valorEnv(k)]).filter(([, v]) => v != null)), TERM: 'dumb', NO_COLOR: '1',
    // conta do pool: a pasta de configuração dela (só o caminho; login é feito pelo dono no Terminal)
    ...(conta?.home ? (conta.provedor === 'codex' ? { CODEX_HOME: conta.home } : conta.provedor === 'claude' ? { CLAUDE_CONFIG_DIR: conta.home } : conta.provedor === 'gemini' ? { GEMINI_CLI_HOME: conta.home } : {}) : {}) });
  const nota = (extra) => tenta(() => registro({ em: new Date(agora()).toISOString(), ...extra }));

  // Pasta própria e vazia por assinatura, fora da home (dentro dela o programa subiria até o CLAUDE.md/AGENTS.md do dono).
  let protegida = null;
  function raiz() {
    try { fs.mkdirSync(base, { recursive: true, mode: 0o700 }); }
    catch (e) {
      if (!baseReserva || baseReserva === base || !['EACCES', 'EPERM'].includes(e?.code)) throw e;
      base = baseReserva; fs.mkdirSync(base, { recursive: true, mode: 0o700 }); // a ACL desta também é fechada e conferida abaixo
    }
    if (protegida !== base) { protegerPasta(base); protegida = base; }
    const real = fs.realpathSync(base), st = fs.lstatSync(base), casa = tenta(() => fs.realpathSync(home), home);
    // A3: process.getuid não existe no Windows (chamar quebraria com TypeError toda vez). Lá a checagem de dono/permissão
    // POSIX não se aplica; confia-se na ACL padrão da pasta do usuário (a pasta nasce com mkdirSync acima, sem reaproveitar).
    const posix = typeof process.getuid === 'function';
    if (real !== semLinkDoSistema(base) || !st.isDirectory() || (posix && (st.uid !== process.getuid() || (st.mode & 0o077)))) recusa(500, 'a pasta de trabalho das assinaturas não é só do usuário: nada foi rodado');
    if (real === casa || real.startsWith(casa + path.sep) || casa.startsWith(real + path.sep)) recusa(500, 'a pasta de trabalho das assinaturas não pode ficar na home: nada foi rodado');
    return real;
  }
  function pasta(id) { const d = path.join(raiz(), id); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { mode: 0o700 }); return d; }

  const itens = () => lancadores.filter((l) => l.id !== 'shell' && instalado(l.bin));
  const itensEnxame = () => lancadoresEnxame.filter(l => instalado(l.bin));
  const ficha = (l) => { const m = mapa[l.id], f = m && familias[m.familia]; return f ? { id: l.id, nome: l.nome, bin: l.bin, familia: m.familia, nuvem: !m.local, m, f } : null; };
  const acha = (id, enxame = false) => (typeof id === 'string' && (enxame ? itensEnxame() : itens().map(ficha)).find((a) => a?.id === id)) || recusa(404, 'assinatura fora do catálogo, não instalada ou ainda não suportada');

  // Estado sem gastar cota: subcomando de estado do próprio programa, quando existe; senão, o que a última conversa mostrou.
  async function estadoDe(a, forcar = false) {
    const v = visto.get(a.id), semMeio = a.m.semEstado ?? a.f.semEstado;
    if (!a.f.estado || a.m.local) return v ? { estado: v.estado, motivo: `visto na última conversa (${v.em})` } : { estado: 'desconhecido', motivo: semMeio };
    const c = cacheEstado.get(a.id);
    if (!forcar && c && agora() - c.t < validadeEstado) return c.r;
    // Windows (maquina-b 27/11): .cmd/.bat sem shell faz o execFile LANÇAR (spawn EINVAL) e derrubava o catálogo inteiro; aqui vira só o estado deste programa.
    const ambienteFilho = env(), args = a.f.estado.args;
    let etapa = 'cwd';
    const execucao = await new Promise(ok => {
      try {
        const cwd = raiz();
        etapa = 'exec';
        executarEstado(a.bin, args, { env: ambienteFilho, cwd, timeout: 8000, maxBuffer: 1 << 20, windowsHide: true },
          (erro, out, err) => ok({ erro, out, err }));
      } catch (erro) { ok({ erro }); }
    });
    const logado = a.f.estado.le(a.familia === 'claude' ? execucao.out || '' : `${execucao.out || ''}\n${execucao.err || ''}`);
    const bin = (plataforma === 'win32' ? path.win32 : path.posix).basename(a.bin);
    if (a.familia === 'claude' && (execucao.erro || logado == null)) {
      const e = execucao.erro, codigo = typeof e?.code === 'number' || /^[A-Z][A-Z0-9_]{1,40}$/.test(e?.code ?? '') ? e.code : null;
      tenta(() => diagnosticoLogin({ em: new Date(agora()).toISOString(), comando: [bin, ...args], codigo,
        etapa: e ? etapa : 'formato', timeout: e?.killed === true, pathPresente: Boolean(ambienteFilho.PATH),
        appDataPresente: Boolean(ambienteFilho.APPDATA), stderr: linhasDiagnosticas(execucao.err) }));
    }
    const falha = a.familia === 'claude' ? 'Não consegui conferir o login. Confira a conta no Terminal.'
      : 'O programa falhou ao conferir o login. Abra o programa no Terminal para conferir a conta.';
    const formato = a.familia === 'claude' ? 'Não consegui ler o estado de login do programa.'
      : 'o programa não respondeu o estado de login de um jeito que eu saiba ler';
    const r = logado === true && !execucao.erro ? { estado: 'conectado', motivo: `\`${bin} ${args.join(' ')}\`` }
      : logado === false ? { estado: 'precisa_entrar', motivo: a.m.familia === 'claude' ? 'o Claude Code está instalado, mas sem login: clique em "Entrar com a conta Claude"' : `abra ${a.nome} no Terminal e faça o login por lá` }
        : { estado: 'desconhecido', motivo: execucao.erro ? (execucao.erro.killed ? 'O programa demorou mais de 8 segundos para conferir o login.' : falha) : formato };
    cacheEstado.set(a.id, { t: agora(), r });
    return r;
  }

  async function testar(c = {}) {
    const a = acha(c.id);
    if (!a.f.estado || a.m.local) return { teste: { ok: false, explicacao: 'Este programa não oferece uma consulta de login. O app não consegue testar a conexão sem enviar uma mensagem.' } };
    const r = await estadoDe(a, true);
    return { teste: { ok: r.estado === 'conectado', explicacao: r.estado === 'conectado' ? 'O programa confirmou o login. Este teste consulta a conta; não envia mensagem ao modelo.' : r.motivo } };
  }

  async function catalogo({ conversa } = {}) {
    const marca = conversa ? marcaDe(conversa) : [], todos = itens();
    const assinaturas = await Promise.all(todos.map(ficha).filter(Boolean).map(async (a) => {
      const bloqueada = a.nuvem && marca.length > 0;
      return { id: a.id, nome: a.nome, familia: a.familia, nuvem: a.nuvem, ...(await estadoDe(a)), bloqueada, ...(bloqueada ? { bloqueio: RECUSA_CONFIDENCIAL } : {}) };
    }));
    return { grupo: 'Assinaturas', assinaturas, nao_suportadas: todos.filter((l) => !ficha(l)).map((l) => ({ id: l.id, nome: l.nome, motivo: fora[l.id] ?? 'modo não interativo não conferido' })),
      limites: { tempo_s: tempoLimite / 1000, entrada_bytes: tetoEntrada, saida_bytes: tetoSaida } };
  }

  const mata = (p) => {
    const sinal = (s) => mataGrupo(p.filho.pid, s, { plataforma }); // o grupo inteiro: netos vão junto (Windows: a árvore, pelo taskkill)
    sinal('SIGTERM'); setTimeout(() => sinal('SIGKILL'), graca).unref(); // sem cancelar: neto que ignora o primeiro sinal cai no segundo
  };
  const limpaVelhos = () => { for (const [id, p] of pedidos) if (p.fim != null && agora() - p.fim > guarda) pedidos.delete(id); };

  // corpo = { assinatura, mensagens: [{ role, content }], conversa?, frente?, confidencial? }. `aoTexto` é para uso interno do servidor.
  async function conversar(corpo = {}, { aoTexto, enxame = false } = {}) {
    const a = acha(corpo.assinatura, enxame);
    // A trava vem antes de qualquer outra coisa e não depende do que a tela mostrou.
    const t = trava(corpo, corpo.conversa ? marcaDe(corpo.conversa) : []);
    if (a.nuvem && t.confidencial) { nota({ assinatura: a.id, desfecho: 'recusa_confidencial', marcas: t.tipos }); recusa(403, RECUSA_CONFIDENCIAL, { marcas: t.tipos, alternativa: 'modelo local' }); }
    const texto = montar(corpo.mensagens), bytes = Buffer.byteLength(texto);
    const limiteEntrada = a.f.entrada === 'stdin' ? tetoEntradaPorConversa?.(corpo.conversa) || tetoEntrada : tetoEntrada;
    if (bytes > limiteEntrada) recusa(413, `conversa grande demais para a assinatura (${bytes} bytes; teto ${limiteEntrada}): compacte antes`);
    limpaVelhos();
    const ativas = ocupacao();
    // Paralelo (07/12): uma pasta POR PEDIDO, então a mesma assinatura atende várias conversas juntas; o teto geral (maxAtivas) segue valendo.
    if (ativas.length >= maxAtivas) recusa(409, 'muitas conversas com assinatura ao mesmo tempo', { ocupacao_assinatura: true });
    const imagens = Array.isArray(corpo.imagens) ? corpo.imagens : [];
    if (imagens.length && !['claude', 'codex'].includes(a.familia)) recusa(422, `${a.nome} não recebe imagem por este launcher`);
    if (imagens.length > 4 || imagens.some((i) => !Buffer.isBuffer(i?.dados) || !/^image\/(png|jpeg|gif|webp)$/.test(i.mime))) recusa(400, 'imagens inválidas');
    const permissao = enxame ? { modo: 'leitura', pastas: [] } : politica(corpo.conversa);
    // Gerar um deck estruturado pode levar mais que uma conversa curta.
    // O prazo maior é por pedido e limitado; não muda o padrão das conversas.
    const prazo = Number.isFinite(corpo.tempoLimiteMs) ? Math.max(1000, Math.min(600000, Math.floor(corpo.tempoLimiteMs))) : tempoLimite;
    const cwd = pasta(`${a.id}-${crypto.randomBytes(6).toString('hex')}`), porArg = a.f.entrada !== 'stdin';
    // Só o lançador base da família usa a fila: os outros (claude-8, claudep, codex-kotas…) já trazem a própria pasta de configuração.
    const idConta = !enxame && a.id === a.familia ? pool?.escolher(a.familia) ?? null : null, conta = idConta ? pool.lista().find((c) => c.id === idConta) : null; // onda 18f (C7)
    if (idConta) pool.registrarUso(idConta);
    const fotos = imagens.map((i, n) => { const caminho = path.join(cwd, `imagem-${n}.${i.mime.split('/')[1]}`); fs.writeFileSync(caminho, i.dados, { mode: 0o600 }); return { ...i, caminho }; });
    if (corpo.esquema && !['claude', 'codex'].includes(a.familia)) recusa(422, 'saída estruturada disponível apenas para Claude Code e Codex');
    const ambienteDaConta = env(enxame && a.home ? { provedor: a.familia, home: a.home } : conta);
    const entrada = a.familia === 'claude' && fotos.length ? JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: texto }, ...fotos.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.dados.toString('base64') } }))] } }) + '\n' : a.familia === 'codex' && corpo.esquema && typeof corpo.sistema === 'string' && corpo.sistema.trim() ? `${corpo.sistema.slice(0, 20000)}\n\n----- CONVERSA -----\n${texto}` : texto; // o Codex não tem opção de instrução de sistema: com esquema ela vai à frente do texto
    // D1027: nível pedido pela conversa; só vai ao programa que aceita (Claude, Codex). Os outros respondem sem e a linha diz "não se aplica".
    const pedidoEsforco = Object.hasOwn(ESFORCO_CLI, corpo.esforco ?? '') && FAMILIAS_COM_ESFORCO.has(a.familia) ? { nivel: corpo.esforco, valor: ESFORCO_CLI[corpo.esforco] } : null;
    let fd, filho, esquemaArquivo = null;
    try {
      if (corpo.esquema && a.familia === 'codex') { esquemaArquivo = path.join(cwd, 'esquema.json'); fs.writeFileSync(esquemaArquivo, JSON.stringify(corpo.esquema), { mode: 0o600 }); } // o Codex lê o esquema de um arquivo, na pasta do pedido (removida no fim ou se isto falhar)
      // Alguns gateways só leem stdin regular/FIFO. O pipe do spawn é um socket.
      // Entrega por fd, nunca por argumento. O nome do arquivo some antes do spawn quando o SO permite.
      if (enxame && a.f.stdinRegular && !porArg) {
        const tmp = path.join(cwd, 'entrada');
        fs.writeFileSync(tmp, entrada, { mode: 0o600, flag: 'wx' });
        fd = fs.openSync(tmp, 'r');
        tenta(() => fs.unlinkSync(tmp)); // no Windows, o cleanup do cwd depois do close cobre arquivo aberto.
      }
      const argv = a.f.args(porArg ? texto : undefined, typeof corpo.sistema === 'string' ? corpo.sistema : undefined, { ...permissao, imagens: fotos, esquema: corpo.esquema, esquemaArquivo, esforco: pedidoEsforco?.valor ?? null });
      // porta de app/servidor/estudio/sistemas/limite-comando-windows.mjs:13
      const limiteCmd = checkWindowsCmdShimCommandLineSize(a.f, a.bin, argv);
      if (limiteCmd) recusa(413, limiteCmd.message, { ...limiteCmd });
      // maquina-b r18 (28/11): identidade + catálogo de ferramentas passaram o limite de ~32 mil caracteres da linha de comando do Windows
      // (spawn ENAMETOOLONG). O sistema vai por arquivo na pasta própria do pedido (apagada no fim), em toda plataforma.
      const iSis = argv.indexOf('--system-prompt');
      if (iSis >= 0) { const arq = path.join(cwd, 'sistema.txt'); fs.writeFileSync(arq, argv[iSis + 1] ?? '', { mode: 0o600, flag: 'wx' }); argv.splice(iSis, 2, '--system-prompt-file', arq); }
      filho = spawn(a.bin, argv,
        { cwd, env: ambienteDaConta, shell: false, detached: true, windowsHide: true, stdio: [fd ?? 'pipe', 'pipe', 'pipe'] }); // windowsHide: sem console por cima do usuário no Windows
    } catch (e) {
      tenta(() => fs.rmSync(cwd, { recursive: true, force: true }));
      throw e;
    } finally { if (fd != null) fs.closeSync(fd); }
    const p = { id: crypto.randomBytes(12).toString('hex'), assinatura: a.id, nome: a.nome, familia: a.familia, nuvem: a.nuvem, conversa: typeof corpo.conversa === 'string' ? corpo.conversa.slice(0, 80) : null,
      filho, estado: 'andando', texto: '', bytes: 0, aviso: null, erro: null, inicio: agora(), fim: null,
      esforco: Object.hasOwn(ESFORCO_CLI, corpo.esforco ?? '') ? { preferencia: corpo.esforco, solicitado: pedidoEsforco, observado: null } : null };
    pedidos.set(p.id, p);
    const mem = { estruturada: Boolean(corpo.esquema) }, dec = new StringDecoder('utf8'), decErr = new StringDecoder('utf8'); let resto = '', stderr = '', erroPrograma = null, stderrInicio = '';
    const emite = (s) => {
      if (!s || p.estado !== 'andando') return;
      const cabe = tetoSaida - p.bytes, b = Buffer.from(s);
      const parte = b.length > cabe ? b.subarray(0, cabe).toString('utf8').replace(/�+$/, '') : s;
      p.texto += parte; p.bytes += Buffer.byteLength(parte); if (parte) tenta(() => aoTexto?.(parte));
      if (b.length > cabe) { p.estado = 'cortada'; p.aviso = `resposta cortada em ${Math.round(tetoSaida / 1024)} KiB: o programa foi encerrado`; mata(p); }
    };
    const le = (pedaco) => { const r = a.f.le(pedaco, mem) || {}; if (r.erro) erroPrograma = r.erro; emite(r.texto); };
    filho.stdout.on('data', (d) => {
      if (!a.f.porLinha) return le(dec.write(d));
      const linhas = (resto + dec.write(d)).split('\n'); resto = linhas.pop();
      if (resto.length > (4 << 20)) resto = ''; // linha sem fim: descarta em vez de crescer sem teto
      for (const l of linhas) if (l.trim()) le(l);
    });
    filho.stderr.on('data', (d) => { const t = decErr.write(d); stderr = (stderr + t).slice(-4000); if (stderrInicio.length < 8000) stderrInicio += t; }); // o cabeçalho (esforço do codex) vem no começo
    filho.stdin?.on('error', () => {}); // o programa pode fechar a entrada antes de ler tudo
    filho.stdin?.end(porArg ? '' : entrada);
    const relogio = setTimeout(() => { if (p.estado !== 'andando') return; p.estado = 'tempo'; p.aviso = `sem resposta completa em ${prazo / 1000} s: o programa foi encerrado`; mata(p); }, prazo);
    p.terminou = new Promise((ok) => {
      const fecha = (codigo, falha) => {
        if (p.fim != null) return;
        clearTimeout(relogio); if (a.f.porLinha && resto.trim()) le(resto);
        if (p.estado === 'andando') {
          const motivo = falha || erroPrograma || (!p.texto.trim() && codigo === 0 ? 'resposta vazia do programa' : null) || (codigo !== 0 ? stderr.trim() || `o programa saiu com código ${codigo}` : null);
          if (motivo) {
            // Há programa que avisa da falta de login pela saída normal (Hermes): o fim do texto também é olhado.
            const disse = limpa(motivo.split('\n').find((l) => l.trim()) ?? '').trim().slice(0, 200);
            p.estado = 'erro'; p.precisa_entrar = FALTA_LOGIN.test(`${motivo}\n${p.texto.slice(-2000)}`);
            p.erro = p.precisa_entrar ? `${a.nome} precisa de login: abra no Terminal e entre por lá. O programa disse: ${disse}` : `${a.nome} falhou: ${limpa(motivo).slice(0, 300)}`;
          } else p.estado = 'fim';
        }
        p.fim = agora();
        if (p.esforco) p.esforco.observado = esforcoObservado(a.familia, stderrInicio);
        p.modelo = modeloObservado(a.familia, stderrInicio);
        if (a.familia === 'claude') { p.uso = mem.uso ?? null; p.cota = mem.cota ?? null; }
        else if (a.familia === 'codex') p.uso = usoCodex(stderr);
        if (idConta && p.estado === 'erro' && (p.precisa_entrar || pool.ehLimite(p.erro, p.texto.slice(-2000)))) tenta(() => pool.marcarLimite(idConta, p.precisa_entrar ? 'precisa de login' : 'perto do limite')); // a próxima vai para outra conta
        if (plataforma !== 'win32') mataGrupo(filho.pid, 'SIGKILL'); // neto que ficou para trás no grupo depois de o programa sair (Windows: pai morto, pid pode ser reusado; não se mata árvore de pid alheio)
        if (p.estado === 'fim' || p.precisa_entrar) { visto.set(a.id, { estado: p.estado === 'fim' ? 'conectado' : 'precisa_entrar', em: new Date(p.fim).toISOString() }); cacheEstado.delete(a.id); }
        tenta(() => fs.rmSync(cwd, { recursive: true, force: true }));
        // Registro: tamanhos e desfecho. Nunca o texto, a saída de erro, os argumentos ou o ambiente.
        nota({ assinatura: a.id, familia: a.familia, nuvem: a.nuvem, pedido: p.id, ...(idConta ? { conta: idConta } : {}), desfecho: p.precisa_entrar ? 'precisa_entrar' : p.estado, entrada_bytes: bytes, saida_bytes: p.bytes, ms: p.fim - p.inicio });
        // D1028: a cota do codex vem de uma consulta à parte; o pedido só "acaba" (saida/terminou) depois dela, com ou sem resposta
        if (a.familia === 'codex' && p.estado === 'fim' && lerCota) { p.cotaPendente = true; lerCota(a.bin, ambienteDaConta).catch(() => null).then((c) => { p.cota = c; p.cotaPendente = false; ok(p); }); }
        else ok(p);
      };
      filho.on('error', (e) => fecha(null, `não deu para rodar o programa (${e.code || 'erro'})`));
      filho.on('close', (codigo) => fecha(codigo));
    });
    return { feito: `Assinaturas: conversa enviada a ${a.nome} (${bytes} bytes)${conta ? ` pela conta ${conta.rotulo}` : ''}`, pedido: p.id, assinatura: a.id, nuvem: a.nuvem, ...(conta ? { conta: conta.rotulo } : {}), terminou: p.terminou };
  }

  const pega = (id) => pedidos.get(String(id ?? '')) || recusa(404, 'pedido não existe ou já expirou');
  // Leitura em fluxo por pedaços: a tela chama de novo com `desde` = `proximo` até `acabou`.
  function saida(id, desde = 0) {
    const p = pega(id), de = Math.max(0, Math.min(Number(desde) || 0, p.texto.length));
    const acabou = p.estado !== 'andando' && p.fim != null && !p.cotaPendente;
    return { pedido: p.id, assinatura: p.assinatura, estado: p.estado, acabou, texto: p.texto.slice(de), proximo: p.texto.length, aviso: p.aviso, erro: p.erro, precisa_entrar: Boolean(p.precisa_entrar), esforco: acabou ? p.esforco ?? null : null, modelo: acabou ? p.modelo ?? null : null, uso: acabou ? p.uso ?? null : null, cota: acabou ? p.cota ?? null : null };
  }
  function cancelar(corpo = {}) {
    const p = pega(corpo.pedido);
    if (p.estado !== 'andando') recusa(409, 'esse pedido já terminou');
    p.estado = 'cancelada'; p.aviso = 'cancelado por você: o programa foi encerrado'; mata(p);
    return { feito: `Assinaturas: conversa com ${p.nome} cancelada`, pedido: p.id };
  }
  // O mesmo executor como fluxo assíncrono, para o servidor consumir sem passar pela rota (ex.: o motor do harness).
  // `sinal` abortado ou consumidor que desiste = cancelamento. Falha, tempo e cancelamento viram exceção com o texto da tela.
  async function* fluxo(corpo, { sinal, medida } = {}) { // D1027: `medida.esforco` recebe o esforço pedido/observado ao terminar
    const fila = []; let acorda = () => {}, fim = null;
    const r = await conversar(corpo, { aoTexto: (t) => { fila.push(t); acorda(); } });
    const para = () => tenta(() => cancelar({ pedido: r.pedido }));
    r.terminou.then((p) => { fim = p; acorda(); });
    sinal?.addEventListener('abort', para, { once: true }); if (sinal?.aborted) para();
    try {
      for (;;) {
        while (fila.length) yield fila.shift();
        if (fim) break;
        await new Promise((ok) => { acorda = ok; });
      }
      if (medida) {
        medida.esforco = fim.esforco ?? null; medida.nome = fim.nome; // D1028: uso SOMADO dos pedidos do passo; cota = a última informada
        if (fim.uso) { const a = medida.uso || {}; medida.uso = Object.fromEntries(['entrada', 'saida', 'tokens', 'custo_usd'].map((k) => [k, fim.uso[k] == null ? a[k] ?? null : (a[k] ?? 0) + fim.uso[k]])); }
        if (fim.cota) medida.cota = fim.cota;
      }
      if (fim.estado === 'cortada') yield `\n\n[${fim.aviso}]`;
      else if (fim.estado !== 'fim') throw Object.assign(new Error(fim.erro || fim.aviso), { estado: fim.estado, precisa_entrar: Boolean(fim.precisa_entrar) });
    } finally { sinal?.removeEventListener('abort', para); if (!fim) para(); }
  }
  // Para o desligamento da ponte: encerra o que estiver rodando.
  const encerrarTudo = () => { for (const p of pedidos.values()) if (p.estado === 'andando') { p.estado = 'cancelada'; p.aviso = 'o servidor foi encerrado'; mata(p); } };
  const ocupacao = () => [...pedidos.values()].filter(p => p.fim == null).map(p => ({ assinatura: p.assinatura }));
  const contasEnxame = () => itensEnxame().map(a => ({ id: a.id, nome: a.nome, modelo: a.modelo, estado: visto.get(a.id)?.estado ?? 'desconhecido' }));
  async function executarEnxame(assinatura, { texto, conversa, sinal }) {
    if (sinal?.aborted) return { estado: 'cancelada' };
    const r = await conversar({ assinatura, conversa, mensagens: [{ role: 'user', content: texto }] }, { enxame: true });
    const parar = () => tenta(() => cancelar({ pedido: r.pedido }));
    sinal?.addEventListener('abort', parar, { once: true });
    if (sinal?.aborted) parar();
    try {
      const p = await r.terminou;
      const detalhe = p.estado === 'erro' ? p.erro || '' : '';
      const bloqueio = /\b403\b|ip não autorizado|forbidden/i.test(detalhe) ? 'gateway' : p.precisa_entrar ? 'login'
        : /\b429\b|\b503\b|too many requests|rate.?limit|usage limit|quota|cota esgotada|cota semanal|overloaded/i.test(detalhe) ? 'limite' : null;
      return { estado: p.estado, texto: p.estado === 'fim' ? p.texto : '', bloqueio };
    } finally { sinal?.removeEventListener('abort', parar); }
  }

  // Onda servidor · para a Sala: os pedidos em curso e os que terminaram pedindo login (ainda esperam o dono). Só metadado:
  // nunca o texto, o erro do programa, os argumentos ou o ambiente.
  const ativas = () => { limpaVelhos(); return [...pedidos.values()].filter((p) => p.estado === 'andando' || p.precisa_entrar)
    .map((p) => ({ id: p.id, assinatura: p.assinatura, nome: p.nome, familia: p.familia, nuvem: p.nuvem, estado: p.estado, inicio: p.inicio, fim: p.fim, conversa: p.conversa, ...(p.precisa_entrar ? { precisa_entrar: true } : {}) })); };

  // onda 18f (C7): a fila de contas, para a tela (rótulo, família, se está perto do limite; nunca a pasta)
  const filaContas = () => (pool ? { ...pool.resumo(), contas: pool.lista().map((c) => ({ id: c.id, rotulo: c.rotulo, familia: c.provedor, no_limite: c.limiteEm > 0 && agora() - c.limiteEm < 15 * 60_000, usada_em: c.ultimaUsada > 0 ? c.ultimaUsada : null })) } : { contas: [], provedores: 0, noLimite: 0, ligada: false });
  return { catalogo, testar, conversar, fluxo, saida, cancelar, encerrarTudo, ativas, filaContas, ocupacao, contasEnxame, executarEnxame,
    trava: (corpo) => trava(corpo, corpo?.conversa ? marcaDe(corpo.conversa) : []) };
}
