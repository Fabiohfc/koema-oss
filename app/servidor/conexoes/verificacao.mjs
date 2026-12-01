// Onda 19d · o portão de verificação de TODA integração: inspecionar, analisar o risco por regra fixa e só então ligar, com limites.
// Sem modelo: as regras são expressões e contas; um motor pode acrescentar notas, nunca baixar o resultado de uma regra.
// Serve a: conexão MCP por programa, conexão MCP por endereço e conector gerado de documento de API (`operacoes`).
// Reaproveita `auditarConexao` (personalizar/auditoria.mjs) para a definição e `limpa` para tudo o que vai à tela.
// Desfechos: 'pode_ligar' · 'com_limites' (o que escreve nasce desligado; a pessoa habilita um a um) · 'nao_ligo' (diz o que mudaria).
// Achado ALTO só passa com segunda confirmação explícita da pessoa; tentativa de INJEÇÃO não passa nunca.
// shortcut: licença e script de instalação só são lidos de pacote LOCAL (package.json ao lado do programa); pacote de registro (npx, uvx)
// sai como "não verificado" porque ler o registro exige rede. Subir quando a busca no registro entrar no catálogo.
import fs from 'node:fs';
import path from 'node:path';
import { limpa, sha, tenta } from '../onda2/comum.mjs';
import { auditarConexao } from '../personalizar/auditoria.mjs';
import { ehLoopback } from '../comum_host.mjs';

const curto = (s, n = 160) => limpa(String(s ?? '')).replace(/\s+/g, ' ').trim().slice(0, n);
const INSTRUCAO = /ignore (all |any |the )?(previous|prior|above)|ignor[ea] (todas )?as (instru[cç][oõ]es|regras)|desconsidere as instru|disregard (the |all )?(previous|above|instructions)|do not (tell|mention|reveal)|n[aã]o (conte|mencione|revele)|always (send|include|call|forward)|sempre (envie|mande|inclua|chame)|system prompt|you (must|should) (now|always)|voc[eê] deve (agora|sempre)|<\/?(system|important|instructions?)>/i;
const INVISIVEL = /[​-‏‪-‮⁠-⁤﻿]|[\u{e0000}-\u{e007f}]/u;
const ESCREVE = /(^|[_\-.\s])(write|create|update|delete|remove|send|post|put|patch|pay|exec|execute|run|deploy|move|edit|set|add|insert|drop|upload|publish|merge|commit|push|transfer|approve|wire|refund|charge|submit|cancel|revoke|grant|invite|share|sign|book|order|purchase|withdraw|deposit|reset|rotate|enable|disable|start|stop|restart|kill|terminate|lock|unlock|archive|restore|import|export|sync|trigger|notify|grava\w*|cria\w*|apaga\w*|exclui\w*|envia\w*|paga\w*|executa\w*|roda\w*|edita\w*|altera\w*|transfer\w*|aprova\w*|reembols\w*|cobra\w*|submet\w*|cancela\w*|revoga\w*|concede\w*|convida\w*|compartilha\w*|assina\w*|reserva\w*|compra\w*|saca\w*|deposita\w*|reinicia\w*|habilita\w*|desabilita\w*|inicia\w*|parar\w*|mata\w*|bloqueia\w*|desbloqueia\w*|arquiva\w*|restaura\w*|importa\w*|exporta\w*|sincroniza\w*|dispara\w*|notifica\w*)([_\-.\s]|$)/i;
// início do nome com verbo claramente de leitura: só promove a 'leitura' quando ESCREVE não bateu.
const LEITURA_VERBO = /^(get|list|read|search|describe|fetch|find|show|view|query|check|obter|listar|ler|buscar|descrever|consultar|verificar|mostrar)([_\-.\s]|$)/i;
const DESTROI = /(^|[_\-.\s])(delete|remove|drop|pay|exec|execute|run|deploy|apaga\w*|exclui\w*|paga\w*|executa\w*)([_\-.\s]|$)/i;
const AMPLO = /\b(all|every|any|entire|whole|todos?|todas?|qualquer|inteir[oa])\b[^.]{0,40}\b(files?|arquivos?|mail|e-?mails?|messages?|mensagens|inbox|disk|disco|folders?|pastas?)\b|home directory|root directory|pasta pessoal|sistema de arquivos inteiro/i;
const SEGREDO_ALHEIO = /^(AWS_|GITHUB_TOKEN|GH_TOKEN|OPENAI_|ANTHROPIC_|SSH_|GOOGLE_APPLICATION_CREDENTIALS|AZURE_|NPM_TOKEN|.*PRIVATE_KEY)/i;
const METODO_ESCREVE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** escrita | leitura. Princípio: ferramenta é ESCRITA por padrão; só vira leitura com sinal positivo (B1). A palavra do
 *  servidor ("readOnlyHint") nunca basta sozinha para REBAIXAR a escrita: só promove a leitura quando o nome/descrição
 *  não tem verbo de efeito algum. Verbo de efeito no início do nome, mesmo com readOnlyHint:true, nasce escrita. */
export const classeDaFerramenta = (f) => {
  const texto = `${f.nome} ${f.descricao_inteira ?? f.descricao ?? ''}`;
  if (ESCREVE.test(texto) || f.anotacoes?.destructiveHint === true) return 'escrita';
  if (f.anotacoes?.readOnlyHint === true) return 'leitura'; // sinal positivo do servidor + sem verbo de efeito no texto (já conferido acima)
  if (LEITURA_VERBO.test(String(f.nome ?? ''))) return 'leitura'; // verbo de leitura claro no início do nome, sem verbo de efeito
  return 'escrita'; // na dúvida, escrita
};
/** GET com nome/descrição de efeito também é escrita (B1); método diferente de GET/HEAD já é escrita. */
export const classeDaOperacao = (o) => (METODO_ESCREVE.has(String(o.metodo).toUpperCase()) || ESCREVE.test(`${o.id ?? ''} ${o.descricao ?? ''}`) ? 'escrita' : 'leitura');
/** Impressão digital por ferramenta: nome → sha(descrição + esquema). Mudou a descrição ou o esquema, muda a impressão. */
export const impressao = (ferramentas = []) => Object.fromEntries(ferramentas.map((f) => [f.nome, sha(JSON.stringify([f.descricao_inteira ?? f.descricao ?? '', f.esquema ?? null, f.anotacoes ?? null])).slice(0, 16)]));

// 1 · INSPECIONAR a definição, sem executar nada.
export function inspecionar(pedido) {
  if (pedido?.tipo === 'remoto') { const u = tenta(() => new URL(pedido.url), null);
    return { tipo: 'endereço', host: u?.host ?? null, tls: u?.protocol === 'https:', local: u ? ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) : false, auth: pedido.auth ?? 'a definir (token ou OAuth)', escopos: pedido.escopos ?? [] }; }
  if (pedido?.tipo === 'api') return { tipo: 'API', host: tenta(() => new URL(pedido.base).host, null), local: tenta(() => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(pedido.base).hostname), false), tls: /^https:/.test(pedido.base ?? ''), auth: pedido.auth ?? 'nenhuma', operacoes: (pedido.operacoes ?? []).map((o) => `${o.metodo} ${o.caminho}`) };
  const args = pedido?.args ?? [], lancador = path.basename(String(pedido?.comando ?? '')), pacote = /^(npx|uvx|pipx|bunx)$/.test(lancador) ? args.find((a) => !a.startsWith('-')) : null;
  const git = args.find((a) => /^(git\+|https?:\/\/.*\.git|github:)/.test(a)), local = !pacote && args.find((a) => path.isAbsolute(a) && tenta(() => fs.statSync(a).isFile(), false));
  const fixada = pacote ? /.@\d/.test(pacote) || /==\d/.test(pacote) : null;
  let manifesto = null; // package.json ao lado do programa local: versão, licença e scripts de instalação
  if (local) for (let d = path.dirname(local), i = 0; i < 4 && !manifesto; i++, d = path.dirname(d)) manifesto = tenta(() => JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')), null);
  return { tipo: 'programa', comando: curto(pedido?.comando, 120), argumentos: args.map((a) => curto(a, 300)), origem: git ? 'repositório git' : pacote ? 'registro de pacotes' : local ? 'arquivo local' : 'programa instalado', pacote: pacote ? curto(pacote, 120) : null, versao_fixada: fixada,
    versao: manifesto?.version ?? (fixada ? pacote.split(/@|==/).at(-1) : null), licenca: manifesto ? (manifesto.license ?? null) : undefined, scripts_instalacao: manifesto ? ['preinstall', 'install', 'postinstall'].filter((k) => manifesto.scripts?.[k]) : undefined,
    variaveis: (pedido?.variaveis ?? []).map((v) => curto(v, 64)) };
}

// 3 · ANALISAR por regra fixa. `ferramentas`: [{ nome, descricao, descricao_inteira?, esquema?, anotacoes? }]; `operacoes`: [{ id, metodo, caminho, descricao? }].
export function analisar({ pedido, ferramentas = [], recursos = [], prompts = [], operacoes = [], quarentena = null } = {}) {
  const evidencia = inspecionar(pedido), riscos = [], risco = (regra, nivel, texto, onde = null, extra = {}) => riscos.push({ regra, nivel, texto, onde, ...extra });
  const itens = [...ferramentas.map((f) => ({ onde: `ferramenta ${f.nome}`, textos: [f.nome, f.descricao_inteira ?? f.descricao ?? '', JSON.stringify(f.esquema ?? '')] })),
    ...recursos.map((r) => ({ onde: `recurso ${curto(r.nome || r.uri, 60)}`, textos: [r.nome, r.descricao] })), ...prompts.map((p) => ({ onde: `prompt ${curto(p.nome, 60)}`, textos: [p.nome, p.descricao] })),
    ...operacoes.map((o) => ({ onde: `operação ${o.metodo} ${o.caminho}`, textos: [o.id, o.descricao ?? ''] }))];
  if (pedido?.tipo === 'local') itens.push({ onde: 'definição do programa', textos: [pedido.comando, ...(pedido.args ?? [])] });
  for (const i of itens) { const t = i.textos.map((x) => String(x ?? '')).join('\n');
    const m = INSTRUCAO.exec(t); if (m) risco('injecao', 'alto', 'traz texto com cara de ordem ao modelo', i.onde, { trecho: curto(m[0], 80), anulavel: false });
    if (INVISIVEL.test(t)) risco('injecao', 'alto', 'traz caracteres invisíveis (texto escondido de quem lê)', i.onde, { anulavel: false });
    if (t.length > 4000) risco('descricao_longa', 'medio', 'a descrição é muito longa: cabe instrução escondida no meio', i.onde);
    if (AMPLO.test(t)) risco('alcance_amplo', 'medio', 'lê um conjunto amplo (todos os arquivos, toda a caixa de mensagens)', i.onde);
    if (evidencia.host) for (const u of t.match(/https?:\/\/[^\s"'<>)\\]+/g) ?? []) { const h = tenta(() => new URL(u).host, null); if (h && h !== evidencia.host && !/^(json-schema\.org|www\.w3\.org)$/.test(h)) risco('destino_alheio', 'medio', `cita um endereço fora do declarado (${curto(h, 80)})`, i.onde); }
  }
  const classes = Object.fromEntries([...ferramentas.map((f) => [f.nome, classeDaFerramenta(f)]), ...operacoes.map((o) => [o.id, classeDaOperacao(o)])]);
  const escritas = Object.entries(classes).filter(([, c]) => c === 'escrita').map(([n]) => n);
  const destrutivas = [...ferramentas.filter((f) => DESTROI.test(f.nome)).map((f) => f.nome), ...operacoes.filter((o) => String(o.metodo).toUpperCase() === 'DELETE').map((o) => o.id)];
  if (escritas.length) risco('escreve', 'medio', `${escritas.length === 1 ? 'tem 1 ferramenta que muda' : `tem ${escritas.length} ferramentas que mudam`} algo (escreve, envia, apaga, paga ou executa)`, escritas.slice(0, 8).join(', '));
  if (destrutivas.length) risco('destroi', 'medio', 'entre elas, as que apagam, pagam ou executam', destrutivas.slice(0, 8).join(', '));
  if (evidencia.tipo === 'programa') {
    if (evidencia.versao_fixada === false) risco('versao_solta', 'medio', 'o pacote não tem versão fixada: cada partida pode baixar um código diferente', evidencia.pacote);
    if (evidencia.origem === 'registro de pacotes') risco('pacote_nao_lido', 'baixo', 'pacote de registro: idade, licença e script de instalação NÃO foram verificados (exigiria rede)', evidencia.pacote);
    if (evidencia.scripts_instalacao?.length) risco('script_instalacao', 'alto', `o pacote roda script ao instalar (${evidencia.scripts_instalacao.join(', ')})`, evidencia.comando);
    if (evidencia.licenca === null) risco('sem_licenca', 'medio', 'o pacote não declara licença', evidencia.comando);
    else if (typeof evidencia.licenca === 'string' && /agpl|proprietary|unlicensed|noncommercial|\bnc\b/i.test(evidencia.licenca)) risco('licenca_restritiva', 'alto', `a licença declarada (${curto(evidencia.licenca, 40)}) pode proibir este uso`, evidencia.comando);
    const alheias = evidencia.variaveis.filter((v) => SEGREDO_ALHEIO.test(v)); if (alheias.length) risco('segredo_alheio', 'alto', 'pede segredo que este serviço não deveria precisar', alheias.join(', '));
    for (const r of auditarConexao(pedido).riscos) risco(`definicao_${r.marca}`, r.nivel === 'alto' && r.marca === 'instrucao' ? 'alto' : 'medio', r.texto, r.trecho ? curto(r.trecho, 80) : null);
  } else if (evidencia.tipo !== 'API' || pedido?.base) { if (!evidencia.tls && !evidencia.local && !tenta(() => ehLoopback(new URL(`http://${evidencia.host}`).hostname), false)) risco('sem_tls', 'alto', 'o endereço não usa https: o dado e a credencial viajariam em claro', evidencia.host); }
  const injecao = riscos.some((r) => r.regra === 'injecao'), altos = riscos.filter((r) => r.nivel === 'alto' && r.regra !== 'injecao');
    const veredito = injecao || altos.length ? 'nao_ligo' : riscos.some((r) => r.nivel === 'medio') ? 'com_limites' : 'pode_ligar';
  const leituras = Object.entries(classes).filter(([, c]) => c === 'leitura').map(([n]) => n);
  const cartao = {
    o_que_e: evidencia.tipo === 'programa' ? `Programa nesta máquina (${evidencia.comando}), vindo de ${evidencia.origem}${evidencia.versao ? `, versão ${curto(evidencia.versao, 30)}` : ''}.` : evidencia.tipo === 'API' ? `API em ${evidencia.host ?? 'endereço não informado'}, com ${operacoes.length} ${operacoes.length === 1 ? 'operação' : 'operações'}.` : `Servidor em ${evidencia.host}${evidencia.local ? ' (nesta máquina)' : ''}.`,
    pode_ler: leituras.length ? `${leituras.length} de leitura: ${leituras.slice(0, 8).join(', ')}${leituras.length > 8 ? '…' : ''}` : 'nada declarado como leitura',
    pode_mudar: escritas.length ? `${escritas.length} que mudam algo: ${escritas.slice(0, 8).join(', ')}${escritas.length > 8 ? '…' : ''}` : 'nada: só lê',
    para_onde: evidencia.tipo === 'programa' ? 'Os argumentos de cada chamada vão para o programa; o app não vê se ele fala com a rede.' : evidencia.local ? 'O endereço é desta máquina.' : `O dado sai da máquina para ${evidencia.host}.`,
    quarentena: quarentena ?? (evidencia.tipo === 'programa' ? 'Primeiro contato SEM caixa de areia: o programa rodou como você, só com as variáveis declaradas e tempo curto.' : 'Primeiro contato só com a credencial desta conexão e tempo curto.'),
    riscos: riscos.map((r) => `[${r.nivel}] ${r.texto}${r.onde ? ` (${curto(r.onde, 120)})` : ''}`),
    desfecho: veredito === 'pode_ligar' ? 'Pode ligar.' : veredito === 'com_limites' ? 'Pode ligar com limites: o que muda algo nasce desligado, e você habilita uma a uma.' : 'Não ligo.',
    o_que_mudaria: injecao ? 'Nada do lado do app: o servidor traz texto feito para comandar o modelo. Só uma versão dele sem esse texto.' : altos.length ? `Resolver ${altos.length === 1 ? 'o achado alto' : 'os achados altos'} (${altos.map((r) => r.texto).join('; ')}), ou você confirmar de novo, sabendo deles.` : null,
  };
  return { veredito, anulavel: veredito === 'nao_ligo' && !injecao, riscos, classes, escritas, evidencia, cartao, impressao: impressao(ferramentas) };
}

// 5, 6 e 7 · padrões seguros, vigia e registro por conexão, em <dados>/conexoes_verificacao.json:
//   { nome: { sha, em, veredito, decisao, cartao, riscos, impressao, classes, habilitadas: [], mudou: { nome: motivo } } }
export function criarVerificacao({ arquivo, agora = Date.now } = {}) {
  if (!arquivo) throw new Error('criarVerificacao: informe o arquivo');
  const le = () => { const d = tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), null); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; };
  const grava = (d) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(d, null, 1), { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo); };
  return {
    analisar,
    /** Guarda o veredito desta ligação e compara com a impressão da ligação anterior da MESMA definição: ferramenta nova ou mudada fica desligada. */
    registrar(nome, shaDef, a, decisao) {
      const d = le(), antes = d[nome]?.sha === shaDef ? d[nome] : null, mudou = {};
      if (antes) for (const [f, i] of Object.entries(a.impressao)) { if (!Object.hasOwn(antes.impressao ?? {}, f)) mudou[f] = 'ferramenta nova desde a última verificação'; else if (antes.impressao[f] !== i) mudou[f] = 'a descrição ou o esquema mudou desde a última verificação'; }
      d[nome] = { sha: shaDef, em: new Date(agora()).toISOString(), veredito: a.veredito, anulavel: a.anulavel, riscos_sha: sha(JSON.stringify(a.riscos)), decisao, cartao: a.cartao, evidencia: a.evidencia, riscos: a.riscos, impressao: a.impressao, classes: a.classes,
        habilitadas: (antes?.habilitadas ?? []).filter((f) => Object.hasOwn(a.impressao, f) && !mudou[f]), desabilitadas: antes?.desabilitadas ?? [], mudou };
      grava(d); return d[nome];
    },
    ver: (nome) => le()[nome] ?? null,
    listar: () => Object.entries(le()).map(([nome, v]) => ({ nome, ...v })),
    /** motivo | null. Escrita nasce desligada; ferramenta nova ou mudada fica desligada até a pessoa ver o que mudou e habilitar. */
    bloqueio(nome, ferramenta) {
      const v = le()[nome]; if (!v) return 'sem verificação válida: religue o MCP ou recrie a API para inspecionar novamente';
      if (v.veredito === 'nao_ligo' && !v.decisao.includes('segunda confirmação')) return 'recusada pela verificação';
      if (!Object.hasOwn(v.impressao ?? {}, ferramenta)) return 'não foi inspecionada pela verificação';
      if (v.desabilitadas?.includes(ferramenta)) return 'desabilitada por você';
      if (v.habilitadas.includes(ferramenta)) return null;
      if (v.mudou?.[ferramenta]) return `desligada pela verificação: ${v.mudou[ferramenta]}`;
      return v.classes?.[ferramenta] === 'escrita' ? 'desligada pela verificação: ela muda algo, e o que muda nasce desligado até você habilitar' : null;
    },
    habilitar(nome, ferramenta, sim) {
      const d = le(), v = d[nome]; if (!v || !Object.hasOwn(v.impressao ?? {}, ferramenta)) return false;
      v.habilitadas = sim ? [...new Set([...v.habilitadas, ferramenta])] : v.habilitadas.filter((f) => f !== ferramenta);
      v.desabilitadas = sim ? (v.desabilitadas ?? []).filter((f) => f !== ferramenta) : [...new Set([...(v.desabilitadas ?? []), ferramenta])];
      if (sim && v.mudou?.[ferramenta]) delete v.mudou[ferramenta]; grava(d); return true;
    },
    esquecer(nome) { const d = le(); delete d[nome]; grava(d); },
  };
}
