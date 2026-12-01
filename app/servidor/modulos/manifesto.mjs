// D490 · formato do módulo: validação do manifesto, leitura da pasta com limites e checagem estática.
// Tudo aqui é função pura sobre uma pasta: não instala, não liga, não executa nada do módulo.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { temLeitura } from './catalogo.mjs';
import { verificarTexto } from '../mods/verificacao.mjs';

export class Defeito extends Error {}
const falha = (m) => { throw new Defeito(m); };
export const sha256 = (dado) => crypto.createHash('sha256').update(dado).digest('hex');

export const LIMITES = Object.freeze({ arquivos: 40, porArquivo: 512e3, total: 2e6, manifesto: 64e3, prazoMs: 2000 });
export const RE_NOME = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
export const RE_VERSAO = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
// até duas subpastas; só minúsculas, dígitos, _ e -; extensão de lista fechada. Ponto só antes da extensão: `..` não cabe.
export const RE_ARQUIVO = /^(?:[a-z0-9][a-z0-9_-]{0,30}\/){0,2}[a-z0-9][a-z0-9_-]{0,40}\.(html|js|css|json|png|txt)$/;
export const MIME = Object.freeze({ html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8', png: 'image/png', txt: 'text/plain; charset=utf-8' });

// O que NUNCA é módulo: peça de controle, rota ou tela que já existe. Vale para o nome inteiro e para cada trecho entre hífens.
export const RESERVADOS = new Set(['api', 'assets', 'm', 'k', 'app', 'servidor', 'server', 'harness', 'onda1', 'onda2', 'onda3', 'modulos', 'modulo', 'carregador',
  'catalogo', 'manifesto', 'trust', 'travas', 'trava', 'aprovacoes', 'aprovacao', 'decisoes', 'decisao', 'ganchos', 'gancho', 'hooks', 'hook', 'guardas', 'guarda',
  'kernel', 'koema', 'nucleo', 'core', 'sistema', 'admin', 'root', 'config', 'configuracoes', 'inbox', 'whatsapp', 'conversa', 'terminal', 'memoria', 'quadro',
  'motor', 'hoje', 'agentes', 'atividade', 'grafo', 'arquivos', 'sessao', 'sessoes', 'logs', 'index', 'static', 'electron', 'src', 'forja', 'predador', 'lixeira',
  'estado', 'registro', 'token', 'mods', 'mod', 'plugin', 'plugins', 'skill', 'skills', 'ferramenta', 'ferramentas', 'rotas', 'rota']);
const ARQUIVO_RESERVADO = /(?:^|\/)(?:trust|estado|registro|settings|hooks|package|tsconfig|preload|main|koema-ui)\.[a-z]+$/;

function chaves(obj, obrigatorias, onde, opcionais = []) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) falha(`${onde}: esperado um objeto`);
  for (const k of Object.keys(obj)) if (!obrigatorias.includes(k) && !opcionais.includes(k)) falha(`${onde}: chave desconhecida "${String(k).slice(0, 40)}" (o módulo inteiro é reprovado)`);
  for (const k of obrigatorias) if (!Object.hasOwn(obj, k)) falha(`${onde}: falta "${k}"`);
}
const texto = (v, max, onde) => { if (typeof v !== 'string' || !v.trim() || v.length > max || /[\u0000-\u001f\u007f<>]/.test(v)) falha(`${onde}: texto inválido (1 a ${max} caracteres, sem controle nem < >)`); return v; };

export function nomeReservado(nome) { return String(nome).split('-').find((t) => RESERVADOS.has(t)) || null; }

// Manifesto: toda chave é conhecida e obrigatória (menos origem.nivel e origem.referencia). Devolve o próprio objeto.
export function validaManifesto(m) {
  chaves(m, ['formato', 'nome', 'versao', 'descricao', 'autor', 'origem', 'licenca', 'acrescenta', 'leituras', 'arquivos'], 'manifesto', ['rede']);
  if (m.rede !== undefined && (!Array.isArray(m.rede) || m.rede.length > 10 || new Set(m.rede).size !== m.rede.length
    || m.rede.some((h) => typeof h !== 'string' || h.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)))) falha('rede: até dez nomes completos de sites, sem atalhos, porta ou curinga');
  if (m.formato !== 1) falha('manifesto: formato desconhecido (esta versão só entende 1)');
  if (typeof m.nome !== 'string' || !RE_NOME.test(m.nome)) falha('manifesto: nome inválido (3 a 32, minúsculas, dígitos e hífen)');
  const res = nomeReservado(m.nome);
  if (res) falha(`manifesto: nome usa "${res}", que é peça do próprio app ou do controle e nunca é módulo`);
  if (typeof m.versao !== 'string' || !RE_VERSAO.test(m.versao)) falha('manifesto: versão inválida (N.N.N)');
  texto(m.descricao, 300, 'descricao'); texto(m.autor, 80, 'autor'); texto(m.licenca, 60, 'licenca');
  chaves(m.origem, ['tipo'], 'origem', ['nivel', 'referencia']);
  if (!['forja', 'predador', 'manual'].includes(m.origem.tipo)) falha('origem.tipo: use forja, predador ou manual');
  if (m.origem.tipo === 'predador') { // F7: peça nascida de programa de terceiro traz o nível do portão de licença e a referência
    if (![0, 1, 2, 3].includes(m.origem.nivel)) falha('origem.nivel: módulo vindo do Predador declara o nível do portão de licença (0 a 3)');
    texto(m.origem.referencia, 200, 'origem.referencia');
  } else if (Object.hasOwn(m.origem, 'nivel') && ![0, 1, 2, 3].includes(m.origem.nivel)) falha('origem.nivel inválido');
  if (Object.hasOwn(m.origem, 'referencia')) texto(m.origem.referencia, 200, 'origem.referencia');
  // o que acrescenta: UMA tela com item de lateral, e mais nada (rota, ferramenta, comando, servidor: não existem nesta versão)
  chaves(m.acrescenta, ['tela'], 'acrescenta');
  chaves(m.acrescenta.tela, ['entrada', 'titulo', 'lateral'], 'acrescenta.tela');
  texto(m.acrescenta.tela.titulo, 60, 'tela.titulo');
  chaves(m.acrescenta.tela.lateral, ['rotulo'], 'tela.lateral');
  texto(m.acrescenta.tela.lateral.rotulo, 30, 'lateral.rotulo');
  if (!Array.isArray(m.leituras) || m.leituras.length > 20 || new Set(m.leituras).size !== m.leituras.length) falha('leituras: lista sem repetição, até 20');
  for (const l of m.leituras) if (!temLeitura(l)) falha(`leituras: "${String(l).slice(0, 60)}" não existe no catálogo do servidor`);
  if (!m.arquivos || typeof m.arquivos !== 'object' || Array.isArray(m.arquivos)) falha('arquivos: esperado { caminho: sha256 }');
  const nomes = Object.keys(m.arquivos);
  if (!nomes.length || nomes.length > LIMITES.arquivos) falha(`arquivos: de 1 a ${LIMITES.arquivos}`);
  for (const a of nomes) {
    if (!RE_ARQUIVO.test(a) || a === 'manifesto.json') falha(`arquivos: caminho não aceito "${a.slice(0, 80)}"`);
    if (ARQUIVO_RESERVADO.test(a)) falha(`arquivos: "${a}" tem nome de peça de controle`);
    if (typeof m.arquivos[a] !== 'string' || !/^[0-9a-f]{64}$/.test(m.arquivos[a])) falha(`arquivos: sha256 inválido em "${a}"`);
  }
  const ent = m.acrescenta.tela.entrada;
  if (typeof ent !== 'string' || !ent.endsWith('.html') || !Object.hasOwn(m.arquivos, ent)) falha('tela.entrada: tem de ser um .html listado em arquivos');
  return m;
}

// Lê a pasta inteira com limites. Link simbólico, arquivo especial, nome fora do padrão, excesso de tamanho/quantidade/tempo = Defeito.
// Não segue link nenhum (lstat), então não há laço de diretório.
export function leArvore(pasta, limites = LIMITES) {
  const fim = Date.now() + limites.prazoMs, saida = new Map();
  let total = 0;
  const raiz = fs.lstatSync(pasta);
  if (raiz.isSymbolicLink() || !raiz.isDirectory()) falha('a pasta do módulo é link ou não é pasta');
  (function anda(dir, rel, nivel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (Date.now() > fim) falha('tempo de leitura esgotado');
      const r = rel ? `${rel}/${e.name}` : e.name, cheio = path.join(dir, e.name);
      const st = fs.lstatSync(cheio);
      if (st.isSymbolicLink()) falha(`link simbólico não é aceito: ${r.slice(0, 80)}`);
      if (st.isDirectory()) { if (nivel >= 2 || !/^[a-z0-9][a-z0-9_-]{0,30}$/.test(e.name)) falha(`pasta não aceita: ${r.slice(0, 80)}`); anda(cheio, r, nivel + 1); continue; }
      if (!st.isFile()) falha(`item que não é arquivo comum: ${r.slice(0, 80)}`);
      if (r !== 'manifesto.json' && !RE_ARQUIVO.test(r)) falha(`arquivo de nome ou tipo não aceito: ${r.slice(0, 80)}`);
      if (st.size > (r === 'manifesto.json' ? limites.manifesto : limites.porArquivo)) falha(`arquivo grande demais: ${r} (${st.size} bytes)`);
      if (saida.size >= limites.arquivos + 1) falha(`arquivos demais (limite ${limites.arquivos})`);
      total += st.size;
      if (total > limites.total) falha(`módulo grande demais (limite ${limites.total} bytes)`);
      saida.set(r, fs.readFileSync(cheio));
    }
  })(pasta, '', 0);
  return saida;
}

// Pasta × manifesto: todo arquivo listado existe com o sha declarado, e não sobra nenhum. Devolve o conteúdo já lido (é ele que se serve e se instala).
export function confere(pasta, limites = LIMITES) {
  const arvore = leArvore(pasta, limites);
  const bruto = arvore.get('manifesto.json');
  if (!bruto) falha('falta manifesto.json');
  let m; try { m = JSON.parse(bruto.toString('utf8')); } catch { falha('manifesto.json não é JSON válido'); }
  validaManifesto(m);
  const textos = []; const anda = (v) => { if (typeof v === 'string') textos.push(v); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { textos.push(k); anda(x); } }; anda(m);
  if (verificarTexto('Manifesto do módulo', textos.join('\n')).riscos.some((r) => ['injecao', 'definicao_instrucao'].includes(r.regra))) falha('manifesto contém instruções dirigidas ao modelo');
  arvore.delete('manifesto.json');
  for (const a of Object.keys(m.arquivos)) {
    const dado = arvore.get(a);
    if (!dado) falha(`arquivo faltando: ${a}`);
    if (sha256(dado) !== m.arquivos[a]) falha(`arquivo alterado (sha256 não bate): ${a}`);
  }
  for (const a of arvore.keys()) if (!Object.hasOwn(m.arquivos, a)) falha(`arquivo sobrando, fora do manifesto: ${a}`);
  return { manifesto: m, arquivos: arvore, manifestoBruto: bruto, manifestoSha: sha256(bruto), bytes: [...arvore.values()].reduce((s, b) => s + b.length, 0) };
}

// Ajuda de quem constrói (Forja, testes): { caminho: sha256 } da pasta, sem o manifesto.
export function hashes(pasta) {
  const o = {};
  for (const [a, dado] of [...leArvore(pasta)].sort(([x], [y]) => x.localeCompare(y))) if (a !== 'manifesto.json') o[a] = sha256(dado);
  return o;
}

// Checagem estática, por código. É filtro de entrada, NÃO é a proteção: quem segura um módulo que passe por aqui é o quadro isolado
// (ver rotas.mjs). Por isso é larga de propósito: módulo desta versão não tem uso legítimo para nada do que está aqui.
const SO_HTML = ['html'], TEXTO = ['html', 'js', 'css', 'json', 'txt'];
const PROIBIDO = [
  [/\b(?:https?|wss?|ftp|file|stun|turns?)\s*:\s*\/\/|\b(?:javascript|vbscript)\s*:|\b(?:stun|turns?):[\w.[]/i, 'endereço externo (com esquema)'],
  [/["'`(=]\s*(?:data|blob)\s*:/i, 'conteúdo embutido por data: ou blob:'],
  [/(?:["'`=]|url\(\s*)\s*\/\/[\w[]/i, 'endereço externo (//host)'],
  [/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|RTCPeerConnection|RTCDataChannel|WebTransport|importScripts|SharedWorker|Worker|serviceWorker)\b/, 'interface de rede ou de processo (fetch, XMLHttpRequest, WebSocket e parentes)'],
  [/\beval\b|\bFunction\s*\(|\bimport\s*\(|\bset(?:Timeout|Interval)\s*\(\s*["'`]/, 'código montado em tempo de execução'],
  [/(?<![.\w$])(?:top|parent|opener|frames)\s*\.\s*(?!postMessage\b)[\w$]|(?<![.\w$])(?:top|parent|opener)\s*\[|\bwindow\s*\.\s*open\b|\blocation\s*(?:=(?!=)|\.\s*(?:href|assign|replace|reload|pathname|search|hash)\b|\[)|\bdocument\s*\.\s*(?:cookie|domain|write|writeln)\b|\bhistory\s*\./, 'navegação ou acesso à janela do app'],
  [/<\s*(?:iframe|frame|object|embed|form|base|applet|portal)\b|<\s*meta[^>]*http-equiv|<\s*link(?![^>]*rel\s*=\s*["']?stylesheet["'\s>])|<\s*a\b[^>]*\btarget\s*=/i, 'elemento que carrega, navega ou envia para fora', SO_HTML],
  [/<\s*script(?![^>]*\bsrc\s*=)[^>]*>|\son[a-z]+\s*=|<\s*style\b|\sstyle\s*=/i, 'script ou estilo embutido na página (use arquivo próprio)', SO_HTML],
  [/\.\.[/\\]|%2e|%2f|%5c|\\u002e|\\x2e/i, 'caminho que sai da pasta do módulo'],
  [/["'`]\s*\/[\w.~-]|(?:src|href|action)\s*=\s*\/|url\(\s*["']?\s*\//i, 'caminho absoluto (o módulo só enxerga a própria pasta)'],
  [/~\/|\/(?:home|etc|var|usr|tmp|proc|root|mnt|opt|run|dev)\/|(?:^|[/\"'`\s])\.(?:koema|claude|ssh|config|gnupg)\b|trust\.json|koema-ui|[A-Za-z]:\\\\/, 'caminho do sistema ou peça de controle'],
  [/koema-token|__KOEMA_TOKEN__/i, 'referência ao token do app'],
  [/\brequest(?:Fullscreen|PointerLock)\b|(?<![.\w$])(?:alert|confirm|prompt|print)\s*\(|\bshowModal\b/, 'tenta tomar a tela ou abrir diálogo (o módulo só desenha dentro do próprio quadro)'],
];

// Interface NOMEADA: o módulo só fala com o app por mensagem { tipo: 'ler', leitura: '<id do catálogo>' }, com os dois nomes
// escritos por extenso no código. Assim o servidor lista o que o módulo USA sem executar nada, e compara com o que ele DECLAROU.
export const TIPOS_DE_MENSAGEM = Object.freeze(['ler']);
export function usa(arquivos) {
  const leituras = new Set(), mensagens = new Set(), problemas = [];
  for (const [nome, dado] of arquivos) {
    if (!/\.(?:js|html)$/.test(nome)) continue;
    const t = dado.toString('utf8');
    for (const m of t.matchAll(/\b(leitura|tipo)\b["']?\s*:\s*(?:(["'])([^"'`\n]{0,80})\2|(.{0,30}))/g)) {
      const alvo = m[1] === 'leitura' ? leituras : mensagens;
      if (m[3] !== undefined) alvo.add(m[3]);
      else problemas.push(`${nome}: "${m[1]}" com nome montado em tempo de execução (tem de vir escrito por extenso): ${m[4].trim()}`);
    }
    // um id do catálogo guardado em variável também conta como uso
    for (const m of t.matchAll(/(["'`])([a-z]{2,20}\.[a-z]{2,20})\1/g)) if (temLeitura(m[2])) leituras.add(m[2]);
  }
  return { leituras: [...leituras].sort(), mensagens: [...mensagens].sort(), problemas };
}
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function estatica(arquivos, { rede = [] } = {}) {
  const problemas = [];
  for (const [nome, dado] of arquivos) {
    const ext = nome.split('.').pop();
    if (ext === 'png') { if (!dado.subarray(0, 8).equals(PNG)) problemas.push(`${nome}: não é PNG de verdade`); continue; }
    if (!TEXTO.includes(ext)) { problemas.push(`${nome}: tipo não aceito`); continue; }
    const t = dado.toString('utf8');
    if (t.includes('\u0000') || t.includes('�')) { problemas.push(`${nome}: não é texto UTF-8`); continue; }
    if (ext === 'json') { try { JSON.parse(t); } catch { problemas.push(`${nome}: JSON inválido`); } }
    if (verificarTexto(nome, t).riscos.some((r) => ['injecao', 'definicao_instrucao'].includes(r.regra))) problemas.push(`${nome}: instruções dirigidas ao modelo`);
    for (const [re, motivo, exts] of PROIBIDO) {
      // A declaração não concede acesso. O host continua bloqueando tudo até
      // a confirmação individual de cada site e só libera HTTPS na porta 443.
      if (rede.length && ['endereço externo (com esquema)', 'endereço externo (//host)', 'interface de rede ou de processo (fetch, XMLHttpRequest, WebSocket e parentes)'].includes(motivo)) continue;
      if ((!exts || exts.includes(ext)) && re.test(t)) problemas.push(`${nome}: ${motivo}`);
    }
  }
  return problemas;
}
