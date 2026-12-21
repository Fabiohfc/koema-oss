// Predador · ferramentas embarcadas (REA, Craft Anything, CLI-Anything) faladas como MCP por stdio, a partir do runtime que vem DENTRO
// do app (resources/predador-tools; em desenvolvimento, build/predador-tools/<plataforma>, montado por scripts/predador/montar_ferramentas.sh).
// Nada do que está instalado na máquina é usado: cada processo é lançado pelo caminho absoluto do runtime, com ambiente filtrado (sem
// chave, token nem senha), dados e temporários em ~/.koema/predador/<ferramenta>.
// Craft sobe sempre em clean-room e restrito (sem --allow-run, sem --deep). Toda chamada que pode rodar código do alvo (ou mexer em
// aparelho, rede ou processo) passa pela confirmação do dono pelo texto exato (exigeConfirmacao); só o que lê o arquivo por fora vai direto.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { recusa, exigeConfirmacao, tenta } from '../onda2/comum.mjs';
import { proibido, realAteOndeExiste } from '../harness/ferramentas.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === 'win32';
const PLATAFORMA = `${WIN ? 'win' : process.platform}-x64`;
const exe = (n) => (WIN ? `${n}.exe` : n);

/** A pasta do runtime embarcado: a do pacote (resources/predador-tools) ou, fora do pacote, a montada em build/. */
export function raizRuntime(candidatas = [path.join(AQUI, '..', '..', 'predador-tools'), path.join(AQUI, '..', '..', 'build', 'predador-tools', PLATAFORMA)]) {
  return candidatas.find((c) => fs.existsSync(path.join(c, 'versoes.json'))) ?? null;
}

// REA: o que lê o artefato por fora (estrutura, cadeias, cabeçalhos, pacote JS) vai direto; o resto (sessões, captura, Frida, ADB, depurador,
// página ao vivo, escrita no alvo) pede aprovação. Lista fechada: ferramenta nova do REA nasce pedindo aprovação.
const REA_DIRETO = new Set(['inspect_artifact', 'binary_overview', 'list_strings', 'search_strings', 'inspect_binary_layout', 'inspect_byte_entropy',
  'inspect_elf_notes', 'inspect_pe_imports', 'inspect_pe_resources', 'inspect_pe_certificates', 'inspect_pe_load_config', 'inspect_macho',
  'inspect_signature', 'inspect_native_exports', 'inspect_wasm_artifact', 'inspect_python_pyc', 'inspect_sqlite_database', 'inspect_plist',
  'inspect_managed_artifact', 'inspect_go_binary', 'inspect_rust_binary', 'inspect_dart_aot', 'inspect_model_artifact', 'inspect_electron_fuses',
  'inspect_desktop_application', 'analyze_javascript_application', 'analyze_web_bundle', 'compare_artifacts', 'inspect_keyed_archive', 'demangle_swift',
  'list_architectures', 'inspect_analysis_settings']);
const CLI_DIRETO = new Set(['hub_listar', 'metodo', 'criar_cli', 'listar_clis']);
// Craft: a memória da investigação e a leitura do que já foi coletado vão direto; abrir site, capturar, instalar motor, mudar ajuste ou
// construir pedem aprovação (o próprio Craft ainda recusa o que roda código, porque sobe sem --allow-run).
const CRAFT_DIRETO = new Set(['core_session_show', 'core_targets_list', 'core_target_select', 'core_target_close', 'core_evidence_show', 'core_evidence_browse',
  'core_evidence_export', 'core_unknowns_show', 'core_unknown_add', 'core_unknown_edit', 'core_unknown_verify', 'core_investigation_show', 'core_brief_write',
  'core_plan_update', 'core_hypothesis_record', 'core_hypothesis_update', 'core_finding_record', 'core_finding_edit', 'core_handoff_write', 'core_journal_read',
  'core_report_write', 'list_toolsets', 'enable_toolset', 'engines_list', 'settings_show', 'rebuild_check']);
const TIPOS_CRAFT = [[/^\x7fELF/, 'elf'], [/^MZ/, 'pe'], [/^\0asm/, 'wasm'], [/^PK\x03\x04/, 'zip'], [/^\xca\xfe\xba\xbe/, 'java-class']];

export const FERRAMENTAS = {
  rea: { nome: 'REA', faz: 'Engenharia reversa de app, binário, pacote JS/Electron e site, por análise estática.', licenca: 'MIT',
    precisaAprovar: (t) => !REA_DIRETO.has(t) },
  craft: { nome: 'Craft Anything', faz: 'Investigação clean-room de software com evidência (só olha por fora; nada do alvo é lido nem roda).', licenca: 'Apache-2.0',
    precisaAprovar: (t) => !CRAFT_DIRETO.has(t) },
  'cli-anything': { nome: 'CLI-Anything', faz: 'Monta uma CLI agent-native (ponte) para um sistema que a Koema ainda não alcança.', licenca: 'Apache-2.0',
    precisaAprovar: (t) => !CLI_DIRETO.has(t) },
};

/** Como lançar cada uma a partir do runtime. Só caminho absoluto, nunca PATH. */
export function comando(id, raiz, dados, alvos = []) {
  const node = path.join(raiz, 'node', exe('node'));
  if (id === 'rea') return { cmd: node, args: [path.join(raiz, 'rea', 'node_modules', 'rea-agents', 'scripts', 'rea.mjs'), 'mcp'],
    precisa: [node, path.join(raiz, 'rea', 'node_modules', 'rea-agents', 'package.json')] };
  if (id === 'craft') { const bin = path.join(raiz, 'craft', exe('craft-anything-cli'));
    // clean-room e restrito (sem --allow-run, sem --deep); só a web fica disponível, e abrir site ainda passa pela aprovação acima
    return { cmd: bin, args: ['mcp', '--clean-room', '--restricted', '--allow-web', '--project', path.join(dados, 'koema.cany'),
      ...alvos.flatMap((a) => ['--target', JSON.stringify(a)])], precisa: [bin] }; }
  if (id === 'cli-anything') { const py = WIN ? path.join(raiz, 'python', 'python.exe') : path.join(raiz, 'python', 'bin', 'python3');
    return { cmd: py, args: ['-I', path.join(raiz, 'koema_cli_anything_mcp.py')], precisa: [py, path.join(raiz, 'koema_cli_anything_mcp.py')] }; }
  return recusa(404, 'ferramenta desconhecida');
}

/** Ambiente do filho: sem segredo, sem NODE_OPTIONS/ELECTRON_RUN_AS_NODE; tudo que a ferramenta grava cai na pasta dela. */
export function ambiente(dados, base = process.env) {
  const limpo = Object.fromEntries(Object.entries(base).filter(([k]) => !['node_options', 'electron_run_as_node', 'koema_ui_chave_fd', 'pythonpath', 'pythonhome'].includes(k.toLowerCase())
    && !/(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i.test(k)));
  const sub = (n) => path.join(dados, n);
  return { ...limpo, XDG_CONFIG_HOME: sub('config'), XDG_CACHE_HOME: sub('cache'), XDG_DATA_HOME: sub('dados'), XDG_STATE_HOME: sub('estado'),
    TMPDIR: sub('tmp'), TEMP: sub('tmp'), TMP: sub('tmp'), ...(WIN ? { LOCALAPPDATA: sub('local'), APPDATA: sub('roaming') } : {}),
    KOEMA_CLI_ANYTHING_DADOS: dados, REA_TELEMETRY: '0', DO_NOT_TRACK: '1', PYTHONDONTWRITEBYTECODE: '1' };
}

/** Cliente MCP mínimo (JSON-RPC por linha no stdio). */
export function clienteMcp({ cmd, args, env, cwd, log, prazoMs = 120000 }) {
  const filho = spawn(cmd, args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const pendentes = new Map(); let seq = 0, resto = '', morto = null;
  const registro = log ? fs.createWriteStream(log, { flags: 'a' }) : null;
  filho.stderr.on('data', (d) => registro?.write(d));
  filho.stdout.setEncoding('utf8').on('data', (d) => {
    resto += d; let i;
    while ((i = resto.indexOf('\n')) >= 0) {
      const linha = resto.slice(0, i).trim(); resto = resto.slice(i + 1);
      if (!linha) continue;
      let m; try { m = JSON.parse(linha); } catch { registro?.write(`[stdout não-JSON] ${linha.slice(0, 500)}\n`); continue; }
      const p = m.id != null && pendentes.get(m.id);
      if (!p) continue; // notificação ou pedido do servidor: ignorados
      pendentes.delete(m.id); clearTimeout(p.t);
      m.error ? p.erro(Object.assign(new Error(m.error.message || 'erro do MCP'), { status: 502 })) : p.ok(m.result);
    }
  });
  const fim = (motivo) => { morto ??= motivo; for (const p of pendentes.values()) { clearTimeout(p.t); p.erro(Object.assign(new Error(motivo), { status: 502 })); } pendentes.clear(); registro?.end(); };
  filho.on('error', (e) => fim(`não foi possível iniciar: ${e.message}`));
  filho.on('exit', (c, s) => fim(`a ferramenta saiu (${c ?? s})`));
  const pede = (method, params, prazo = prazoMs) => new Promise((ok, erro) => {
    if (morto) return erro(Object.assign(new Error(morto), { status: 502 }));
    const id = ++seq, t = setTimeout(() => { pendentes.delete(id); erro(Object.assign(new Error(`sem resposta em ${Math.round(prazo / 1000)} s`), { status: 504 })); }, prazo);
    pendentes.set(id, { ok, erro, t });
    filho.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const avisa = (method, params) => { if (!morto) filho.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n'); };
  return { pede, avisa, filho, vivo: () => !morto, fechar: () => { try { filho.stdin.end(); filho.kill(); } catch { /* já saiu */ } } };
}

export function criarFerramentas({ raiz = raizRuntime(), home = os.homedir(), base = process.env } = {}) {
  const versoes = raiz ? JSON.parse(fs.readFileSync(path.join(raiz, 'versoes.json'), 'utf8')) : null;
  const abertos = new Map(); // id → Promise<{ cliente, servidor, ferramentas }>
  const alvosCraft = []; // alvos entregues ao Craft por metadados (caminho + sha256): em clean-room ele não abre o arquivo
  const dadosDe = (id) => path.join(home, '.koema', 'predador', id);
  const conhecida = (id) => (Object.hasOwn(FERRAMENTAS, id) ? id : recusa(404, 'ferramenta desconhecida'));
  const erros = new Map(); // id → frase simples da última falha que o conserto automático não resolveu

  function estadoDe(id) {
    const f = FERRAMENTAS[id], falta = [];
    if (!raiz) falta.push('o runtime embarcado não veio neste pacote (predador-tools): reinstale a Koema completa');
    else for (const arq of comando(id, raiz, dadosDe(id)).precisa) if (!fs.existsSync(arq)) falta.push(`falta ${path.relative(raiz, arq)} no pacote`);
    const aberto = abertos.get(id)?.pronto;
    return { id, nome: f.nome, faz: f.faz, licenca: f.licenca, versao: String(versoes?.[id === 'cli-anything' ? 'cli_anything' : id] ?? '').replace(/^([0-9a-f]{7})[0-9a-f]{33}$/, '$1') || null,
      pronta: falta.length === 0, falta, ligada: Boolean(aberto?.cliente.vivo()), preparando: Boolean(abertos.get(id) && !aberto), erro: erros.get(id) ?? null,
      servidor: aberto?.servidor ?? null, dados: dadosDe(id) };
  }

  function abrir(id) {
    const atual = abertos.get(id);
    if (atual && (!atual.pronto || atual.pronto.cliente.vivo())) return atual.promessa;
    const e = estadoDe(id);
    if (!e.pronta) recusa(503, `${e.nome} não está pronta: ${e.falta.join('; ')}`);
    const dados = dadosDe(id);
    for (const sub of ['config', 'cache', 'dados', 'estado', 'tmp', ...(WIN ? ['local', 'roaming'] : [])]) fs.mkdirSync(path.join(dados, sub), { recursive: true, mode: 0o700 });
    const { cmd, args } = comando(id, raiz, dados, id === 'craft' ? alvosCraft : []);
    const cliente = clienteMcp({ cmd, args, env: ambiente(dados, base), cwd: dados, log: path.join(dados, 'mcp.log') });
    const registro = { pronto: null, promessa: null };
    registro.promessa = (async () => {
      const ini = await cliente.pede('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'koema-predador', version: '1' } }, 60000);
      cliente.avisa('notifications/initialized', {});
      const lista = await cliente.pede('tools/list', {}, 60000);
      registro.pronto = { cliente, servidor: ini?.serverInfo ?? null, ferramentas: lista?.tools ?? [] };
      return registro.pronto;
    })().catch((x) => { cliente.fechar(); abertos.delete(id); throw x; });
    abertos.set(id, registro);
    return registro.promessa;
  }
  // Sobe sozinha e se conserta: se a partida falha, fecha o que sobrou, recria as pastas dela e tenta mais uma vez; só então vira erro simples.
  async function ligar(id) {
    try { const r = await abrir(id).catch(() => { abertos.get(id)?.pronto?.cliente.fechar(); abertos.delete(id); return abrir(id); }); erros.delete(id); return r; }
    catch (x) { erros.set(id, `${FERRAMENTAS[id].nome} não ligou: ${String(x?.message || x).slice(0, 200)}`); throw x; }
  }
  // Nenhum argumento aponta para caminho de controle (chaves, ~/.ssh, ~/.koema, configuração, código do app): a mesma cerca do harness.
  function confereCaminhos(v, fundo = 0) {
    if (fundo > 4) return;
    if (typeof v === 'string' && (v.startsWith('/') || v.startsWith('~/') || /^[A-Za-z]:[\\/]/.test(v))) {
      const real = tenta(() => realAteOndeExiste(v.startsWith('~/') ? path.join(home, v.slice(2)) : v), null);
      const motivo = real ? proibido(real, home) : null;
      if (motivo) recusa(403, `o Predador não aponta ferramenta para ${motivo}`);
    } else if (v && typeof v === 'object') for (const x of Object.values(v)) confereCaminhos(x, fundo + 1);
  }
  // O núcleo de toda chamada. `aprovado` só vem de código do servidor (cartão do harness já respondido); a rota HTTP nunca passa isto.
  async function executar(id, tool, args, { aprovado = false, confirmacao = undefined } = {}) {
    if (typeof tool !== 'string' || !/^[A-Za-z0-9_.-]{1,80}$/.test(tool)) recusa(400, 'falta a ferramenta (tool)');
    if (args == null) args = {};
    if (typeof args !== 'object' || Array.isArray(args)) recusa(400, 'args deve ser um objeto');
    if (JSON.stringify(args).length > 20000) recusa(413, 'argumentos grandes demais');
    confereCaminhos(args);
    let { cliente, ferramentas } = await ligar(id);
    if (!ferramentas.some((t) => t.name === tool)) recusa(404, `${FERRAMENTAS[id].nome} não oferece ${tool} neste modo`);
    const pede = FERRAMENTAS[id].precisaAprovar(tool);
    if (pede && !aprovado) exigeConfirmacao({ confirmacao }, resumoDe(id, tool, args));
    let r;
    try { r = await cliente.pede('tools/call', { name: tool, arguments: args }); }
    catch (x) { // processo caiu no meio: leitura por fora pode repetir uma vez; o que roda código do alvo não repete sozinho
      if (pede || cliente.vivo()) throw x;
      ({ cliente } = await ligar(id)); r = await cliente.pede('tools/call', { name: tool, arguments: args });
    }
    const texto = (r?.content ?? []).filter((x) => x?.type === 'text').map((x) => x.text).join('\n');
    return { feito: `${FERRAMENTAS[id].nome}: ${tool}`, ferramenta: id, tool, erro: Boolean(r?.isError), texto: texto.slice(0, 200000), cortado: texto.length > 200000,
      estruturado: r?.structuredContent ?? null, confiavel: 'conteúdo não confiável: vem do alvo e da ferramenta' };
  }
  const resumoDe = (id, tool, args) => `${FERRAMENTAS[id].nome} vai executar ${tool}, que pode rodar código do alvo ou agir fora dele.\nArgumentos: ${JSON.stringify(args).slice(0, 600)}\nDados em ${dadosDe(id)}.`;

  return {
    estado: () => ({ runtime: raiz ? { plataforma: PLATAFORMA, versoes } : null, ferramentas: Object.keys(FERRAMENTAS).map(estadoDe) }),
    /** Liga as que ainda não estão no ar, sem esperar (a tela chama ao abrir; erro fica no estado como frase simples). */
    aquecer() { for (const id of Object.keys(FERRAMENTAS)) if (estadoDe(id).pronta && !abertos.has(id)) ligar(id).catch(() => {}); },
    executar: (id, tool, args, o) => executar(conhecida(id), tool, args, o),
    resumoDe: (id, tool, args) => resumoDe(conhecida(id), tool, args),
    async lista(id) {
      const { servidor, ferramentas } = await ligar(conhecida(id));
      return { id, servidor, ferramentas: ferramentas.map((t) => ({ nome: t.name, descricao: String(t.description ?? '').slice(0, 400), entrada: t.inputSchema ?? null,
        pede_aprovacao: FERRAMENTAS[id].precisaAprovar(t.name) })) };
    },
    // corpo: { ferramenta, tool, args?, confirmacao? }. O resultado vem do alvo: a tela mostra como texto, nunca como ordem.
    async chamar(c = {}) {
      return executar(conhecida(String(c.ferramenta ?? '')), c.tool, c.args, { confirmacao: c.confirmacao });
    },
    // corpo: { caminho }. Entrega um alvo ao Craft só por metadados: caminho absoluto, sha256 e tipo pela assinatura (4 bytes), como o
    // reconhecedor do Predador. O Craft sobe de novo com --target; em clean-room ele não lê o conteúdo.
    async alvoCraft(c = {}) {
      const caminho = typeof c.caminho === 'string' && path.isAbsolute(c.caminho) ? path.resolve(c.caminho) : recusa(400, 'diga o caminho absoluto do alvo');
      const st = await fs.promises.stat(caminho).catch(() => recusa(404, 'o alvo não existe'));
      if (!st.isFile()) recusa(400, 'por enquanto o alvo do Craft é um arquivo');
      const hash = crypto.createHash('sha256');
      for await (const parte of fs.createReadStream(caminho)) hash.update(parte);
      const cabeca = await fs.promises.open(caminho).then(async (h) => { const b = Buffer.alloc(4); await h.read(b, 0, 4, 0); await h.close(); return b.toString('latin1'); });
      const alvo = { path: caminho, sha256: hash.digest('hex'), kind: TIPOS_CRAFT.find(([re]) => re.test(cabeca))?.[1] ?? 'script' };
      const i = alvosCraft.findIndex((a) => a.path === caminho);
      if (i >= 0) alvosCraft.splice(i, 1);
      alvosCraft.push(alvo); if (alvosCraft.length > 8) alvosCraft.shift();
      abertos.get('craft')?.pronto?.cliente.fechar(); abertos.delete('craft');
      await ligar('craft');
      return { feito: 'Craft: alvo entregue por metadados (clean-room: o conteúdo não é lido)', alvo };
    },
    fechar() { for (const r of abertos.values()) r.pronto?.cliente.fechar(); abertos.clear(); },
  };
}

export function registrar(roteador, ferramentas, P = '/api/k/p') {
  roteador.leitura(`${P}/ferramentas`, () => { ferramentas.aquecer(); return ferramentas.estado(); }); // abrir a tela já liga as três
  roteador.leitura(`${P}/ferramentas/lista`, (q) => ferramentas.lista(q.get('id') ?? recusa(400, 'falta o id da ferramenta')));
  roteador.escrita(`${P}/ferramentas/chamar`, (c) => ferramentas.chamar(c));
  roteador.escrita(`${P}/ferramentas/alvo`, (c) => ferramentas.alvoCraft(c));
  process.once('exit', () => ferramentas.fechar());
  return ferramentas;
}

// ── Harness · a Koema usa as três sozinha numa conversa. Leitura por fora = ferramenta de LEITURA do harness (sem cartão; a saída volta no
// envelope de conteúdo externo). O que roda código do alvo vai por `mcp_chamar` com servidor "predador:<ferramenta>", que SEMPRE pede cartão.
const IDS = Object.keys(FERRAMENTAS);
export const SERVIDOR_HARNESS = /^predador:(rea|craft|cli-anything)$/;
export function paraHarness(ferr) {
  const qual = (v) => (IDS.includes(v) ? v : recusa(400, `ferramenta deve ser uma de: ${IDS.join(', ')}`));
  // modelo local esquece campo ou manda o objeto como texto JSON: o servidor acerta o que dá para acertar sem adivinhar intenção
  const objeto = (v) => { if (typeof v === 'string') { try { v = JSON.parse(v); } catch { recusa(400, 'argumentos deve ser um objeto JSON'); } } return v ?? {}; };
  const deQuem = async (ferramenta, tool) => {
    if (IDS.includes(ferramenta)) return ferramenta;
    for (const id of IDS) if ((await ferr.lista(id)).ferramentas.some((t) => t.nome === tool)) return id;
    return recusa(400, `não achei ${tool} em ${IDS.join(', ')}: veja os nomes com predador_ferramentas`);
  };
  async function analisar(a = {}) {
    if (IDS.includes(a.tool) && !IDS.includes(a.ferramenta)) a = { ...a, ferramenta: a.tool, tool: a.ferramenta }; // campos trocados pelo modelo
    if (typeof a.tool !== 'string' || !a.tool) { // sem o nome: devolve a lista certa para o modelo corrigir na próxima chamada
      const id = qual(a.ferramenta), nomes = (await ferr.lista(id)).ferramentas.filter((t) => !t.pede_aprovacao).map((t) => t.nome).slice(0, 30);
      recusa(400, `falta "tool" (o nome da ferramenta do ${id}). Use uma de: ${nomes.join(', ')}`);
    }
    const id = await deQuem(a.ferramenta, String(a.tool));
    if (FERRAMENTAS[id].precisaAprovar(String(a.tool))) recusa(403, `${a.tool} pode rodar código do alvo ou agir fora dele: chame mcp_chamar com servidor "predador:${id}", ferramenta "${a.tool}" (o dono aprova com um clique)`);
    const r = await ferr.executar(id, a.tool, objeto(a.argumentos));
    return { ferramenta: id, tool: r.tool, erro: r.erro, texto: r.texto.slice(0, 12000), cortado: r.cortado || r.texto.length > 12000 };
  }
  return {
    leituras: () => ({
      predador_ferramentas: { descricao: 'Lista o que as ferramentas de engenharia reversa e ponte que vêm na Koema oferecem: rea (analisa arquivo, app, binário, pacote JS/Electron, .asar, .apk, wasm, site, por análise estática), craft (investigação clean-room: só metadados e anotações; não lê o alvo), cli-anything (monta uma CLI/ponte para um sistema que a Koema não alcança). Use para achar o nome e os argumentos certos antes de predador_analisar.',
        parametros: { ferramenta: { type: 'string', enum: IDS }, busca: { type: 'string', description: 'opcional: palavra para filtrar (ex.: electron, pe, elf, strings, web)' } }, obrigatorios: ['ferramenta'],
        resumo: (r) => `${r.ferramenta}: ${r.ferramentas.length} ferramentas`,
        roda: async (a) => {
          const id = qual(a.ferramenta), l = await ferr.lista(id), b = String(a.busca ?? '').toLowerCase();
          const itens = l.ferramentas.filter((t) => !b || `${t.nome} ${t.descricao}`.toLowerCase().includes(b)).slice(0, 40);
          return { ferramenta: id, ferramentas: itens.map((t) => ({ nome: t.nome, descricao: t.descricao.slice(0, 240), argumentos: Object.keys(t.entrada?.properties ?? {}), obrigatorios: t.entrada?.required ?? [], tipos: Object.fromEntries(Object.entries(t.entrada?.properties ?? {}).map(([k, v]) => [k, v?.type ?? (v?.enum ? 'enum' : '?')])), como: t.pede_aprovacao ? `mcp_chamar servidor=predador:${id} (pede aprovação)` : 'predador_analisar (direto)' })) };
        } },
      predador_analisar: { descricao: 'Roda uma ferramenta de LEITURA POR FORA (não executa o alvo) do REA, do Craft ou do CLI-Anything e devolve o resultado. Para "analisa este arquivo/app": rea com inspect_desktop_application {path} para app, inspect_native_exports/inspect_elf_notes/inspect_pe_imports/inspect_byte_entropy {path} para binário, analyze_javascript_application {path} para pacote JS/Electron. Para "cria uma ponte/CLI para X": cli-anything criar_cli {nome, descricao}, depois metodo para o passo a passo. Caminho sempre absoluto. O que roda código do alvo não está aqui: use mcp_chamar com servidor "predador:<ferramenta>".',
        parametros: { ferramenta: { type: 'string', enum: IDS }, tool: { type: 'string', description: 'nome exato, como veio de predador_ferramentas' }, argumentos: { type: 'object' } }, obrigatorios: ['tool'],
        resumo: (r) => (/^não rodou/.test(r.texto) ? 'chamada mal montada; a Koema corrige' : `${r.ferramenta}/${r.tool}: ${r.erro ? 'a ferramenta devolveu erro' : 'respondeu'}`),
        // erro volta como resultado (com o motivo) para o modelo corrigir: o harness só diria "a ferramenta falhou"
        roda: (a) => analisar(a).catch((x) => ({ ferramenta: a?.ferramenta ?? null, tool: a?.tool ?? null, erro: true, texto: `não rodou: ${String(x?.message || x).slice(0, 400)}` })) },
    }),
    // cartão do mcp_chamar: confere tudo ANTES de o dono ver o texto; a execução só acontece depois do clique
    confere(a = {}) {
      const id = qual(String(a.servidor).replace(/^predador:/, '')), tool = String(a.ferramenta ?? ''), args = objeto(a.argumentos);
      if (!FERRAMENTAS[id].precisaAprovar(tool)) recusa(400, `${tool} é leitura por fora: use predador_analisar (não precisa de aprovação)`);
      return { servidor: `predador:${id}`, ferramenta: tool, argumentos: args, resumo: ferr.resumoDe(id, tool, args) };
    },
    async chamar(p) {
      const r = await ferr.executar(qual(String(p.servidor).replace(/^predador:/, '')), p.ferramenta, p.argumentos ?? {}, { aprovado: true });
      return { ok: !r.erro, texto: r.texto };
    },
  };
}
