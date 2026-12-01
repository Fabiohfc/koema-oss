// Artefatos interativos HTML/CSS/JS (equivalência OpenDesign/Claude Artifacts).
// Backend vertical: criar por prompt, ler/listar, revisar mantendo modelo, salvar com controle otimista,
// versões persistidas e exportar HTML standalone + pacote ZIP offline.
// Preview é servido por rota raw dedicada (previa.mjs) com CSP própria; a meta tag injetada aqui usa
// a MESMA constante CSP_PREVIEW para consistência. O sandbox também é aplicado no cabeçalho HTTP do documento de prévia.
// NENHUM código gerado é executado no Node nem via eval no host.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarZip } from '../design/pptx.mjs';
import { CSP_PREVIEW } from './previa.mjs';
import { TIPOS, renderizar } from './modelos.mjs';
import { criarBanco, RecusaBanco } from './banco.mjs';
import { validarDeclaracao, specSha, estadoDe, aprovacoesMantidas, fonteDe, criarArquivos, criarLimitador, LIMITES_CAP } from './capacidades.mjs';

const ID_ARTEFATO = /^[a-z0-9][a-z0-9-]{2,63}$/;
const VERSAO_MAX = 9999;
const LIMITE_HTML_BYTES = 1 * 1024 * 1024; // 1 MB
const LIMITE_PROMPT = 8000;
const NOME_SEGURO = /^[A-Za-z0-9_.-]{1,80}$/;

export class RecusaArtefato extends Error {
  constructor(status, erro, extra) { super(erro); this.status = status; this.extra = extra; }
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const tenta = (fn, alt) => { try { return fn(); } catch { return alt; } };
const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'artefato';
const gravaAtomico = (arq, texto) => {
  const tmp = `${arq}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, texto, { mode: 0o600 });
  fs.renameSync(tmp, arq);
};

// CSP_PREVIEW é importada de ./previa.mjs (fonte única). A meta tag injetada no HTML usa a mesma
// constante do header da rota raw, garantindo consistência entre os dois mecanismos de isolamento.
const metaCsp = (csp) => `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
const HEAD_ABERTURA = /<head\b[^>]*>/i;
const META_CSP_PREVIEW = metaCsp(CSP_PREVIEW);

/** Injeta <meta http-equiv="Content-Security-Policy"> no <head> do HTML.
 *  Remove quaisquer meta tags CSP existentes para evitar conflito/duplicação. */
function aplicarCsp(html, csp) {
  const limpo = html.replace(/<meta\s+http-equiv=(?:"Content-Security-Policy"|'Content-Security-Policy'|Content-Security-Policy)\s+content=(?:"[^"]*"|'[^']*')\s*\/?>/gi, '');
  const meta = metaCsp(csp);
  if (HEAD_ABERTURA.test(limpo)) return limpo.replace(HEAD_ABERTURA, (head) => head + meta);
  // fallback: insere no início se não houver <head>
  return `${meta}\n${limpo}`;
}

/** Retira apenas a moldura que ler() acrescenta, sem reserializar o documento. */
function retirarMetaDeLeitura(html) {
  const head = HEAD_ABERTURA.exec(html);
  if (head) {
    const fim = head.index + head[0].length;
    if (html.startsWith(META_CSP_PREVIEW, fim)) {
      return html.slice(0, fim) + html.slice(fim + META_CSP_PREVIEW.length);
    }
  } else if (html.startsWith(`${META_CSP_PREVIEW}\n`)) {
    return html.slice(META_CSP_PREVIEW.length + 1);
  }
  return html;
}

export function criarArtefatos({
  raiz = process.env.KOEMA_DESIGN_RAIZ ? path.join(process.env.KOEMA_DESIGN_RAIZ, '_artefatos') : path.join(os.homedir(), 'Koema-area', 'design', '_artefatos'),
  criaSubpasta = true,
  modelos = {}, // { local?: async ({prompt, htmlAnterior}) => {html, destino}, nuvem?: async ({prompt, htmlAnterior}) => {html, destino} }
  catalogoModelos = null, // async () => [{tipo, fonte?, modelo?, assinatura?, nome}]
  agora = Date.now,
  recusa = (status, erro, extra) => { throw new RecusaArtefato(status, erro, extra); },
  provedores = {}, // C4: { perguntar?: async ({prompt, id}) => {texto} } — o que a página pode usar além do próprio artefato (cada um atrás de cartão de aprovação)
} = {}) {

  const estado = () => {
    if (fs.existsSync(raiz)) return { ok: true, raiz };
    if (!criaSubpasta) return { ok: false, raiz, motivo: 'não disponível: pasta de artefatos não existe e esta instância não cria' };
    const pai = path.dirname(raiz);
    if (!fs.existsSync(pai) && !fs.existsSync(path.dirname(pai))) {
      return { ok: false, raiz, motivo: `não disponível: área de projetos ${path.dirname(pai)} não existe` };
    }
    fs.mkdirSync(raiz, { recursive: true, mode: 0o700 });
    return { ok: true, raiz };
  };

  const exigeRaiz = () => { const e = estado(); if (!e.ok) recusa(503, e.motivo); };

  const validarId = (id) => {
    if (typeof id !== 'string' || !ID_ARTEFATO.test(id)) recusa(400, 'id de artefato inválido');
    if (id.includes('..') || id.includes('/') || id.includes('\\')) recusa(400, 'id de artefato inválido');
    return id;
  };

  const pastaDe = (id) => {
    validarId(id);
    const p = path.join(raiz, id);
    if (!fs.existsSync(path.join(p, 'meta.json'))) recusa(404, 'artefato não existe');
    return p;
  };

  const lerJson = (arq) => JSON.parse(fs.readFileSync(arq, 'utf8'));

  const listaVersoes = (pasta) => tenta(() => fs.readdirSync(path.join(pasta, 'versoes'))
    .filter((f) => /^\d{4}\.html$/.test(f)).length, 0);

  const evento = (pasta, e) => fs.appendFileSync(path.join(pasta, 'eventos.jsonl'),
    `${JSON.stringify({ em: new Date(agora()).toISOString(), ...e })}\n`, { mode: 0o600 });

  /** Normaliza retorno do modelo: aceita string (legacy) ou {html, destino}. */
  function normalizarRetornoModelo(ret, destinoPedido) {
    if (typeof ret === 'string') return { html: ret, destino: destinoPedido || null };
    if (ret && typeof ret.html === 'string') return { html: ret.html, destino: ret.destino || destinoPedido || null };
    return { html: '', destino: destinoPedido || null };
  }

  /** Gera HTML via modelo injetado. Se htmlAnterior for fornecido, mantém o mesmo modelo (revisão).
   *  Retorna {html, destino} onde destino é o provedor/modelo concreto usado. */
  async function gerarHtml({ prompt, htmlAnterior, destino }) {
    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) recusa(400, 'prompt vazio');
    if (prompt.length > LIMITE_PROMPT) recusa(413, `prompt excede ${LIMITE_PROMPT} caracteres`);
    const m = destino === 'local' ? modelos.local : (destino === 'nuvem' ? modelos.nuvem : (modelos.local || modelos.nuvem));
    if (typeof m !== 'function') recusa(503, 'nenhum modelo configurado para artefatos');
    let ret;
    try {
      ret = await m({ prompt, htmlAnterior: htmlAnterior || null, destino });
    } catch (e) {
      if (e && typeof e.status === 'number') recusa(e.status, e.message || 'erro do modelo');
      recusa(502, `modelo falhou: ${String(e?.message || e)}`);
    }
    const { html, destino: dest } = normalizarRetornoModelo(ret, destino);
    if (typeof html !== 'string' || !html.trim()) recusa(502, 'resposta vazia do modelo');
    if (Buffer.byteLength(html, 'utf8') > LIMITE_HTML_BYTES) recusa(413, `HTML gerado excede ${LIMITE_HTML_BYTES} bytes`);
    return { html, destino: dest };
  }

  async function sobre() {
    const cat = typeof catalogoModelos === 'function' ? await catalogoModelos().catch(() => []) : [];
    return {
      limite_html_bytes: LIMITE_HTML_BYTES,
      limite_prompt: LIMITE_PROMPT,
      id_padrao: 'letras minúsculas, dígitos e hífen; 3-64 caracteres; começa com letra/dígito',
      csp_preview: CSP_PREVIEW,
      sandbox: 'allow-scripts', // sem allow-same-origin
      catalogo_modelos: cat,
    };
  }

  function listar() {
    exigeRaiz();
    const dirs = tenta(() => fs.readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory()), []);
    const itens = [];
    for (const d of dirs) {
      if (!ID_ARTEFATO.test(d.name)) continue;
      const meta = tenta(() => lerJson(path.join(raiz, d.name, 'meta.json')), null);
      if (!meta) continue;
      itens.push({
        id: d.name,
        nome: meta.nome || d.name,
        criado_em: meta.criado_em,
        atualizado_em: meta.atualizado_em,
        versao: listaVersoes(path.join(raiz, d.name)),
        modelo: meta.modelo || null,
        fixado: meta.fixado === true,
        tipo: meta.tipo || 'pagina',
      });
    }
    return itens.sort((a, b) => (Number(b.fixado) - Number(a.fixado)) || String(b.atualizado_em || '').localeCompare(String(a.atualizado_em || '')));
  }

  function ler(id, versao) {
    exigeRaiz();
    const pasta = pastaDe(id);
    const v = versao == null || versao === '' ? listaVersoes(pasta) : Number(versao);
    if (!Number.isInteger(v) || v < 1 || v > listaVersoes(pasta)) recusa(404, 'versão não existe');
    const nomeV = `${String(v).padStart(4, '0')}.html`;
    const htmlBruto = fs.readFileSync(path.join(pasta, 'versoes', nomeV), 'utf8');
    const html = aplicarCsp(htmlBruto, CSP_PREVIEW);
    const meta = lerJson(path.join(pasta, 'meta.json'));
    return {
      id, versao: v, html,
      nome: meta.nome, modelo: meta.modelo || null,
      criado_em: meta.criado_em, atualizado_em: meta.atualizado_em,
      base: sha(htmlBruto), // base é sha do HTML BRUTO (sem CSP injetada), para controle otimista consistente
      csp: CSP_PREVIEW, sandbox: 'allow-scripts',
    };
  }

  /** Cria novo artefato por prompt. Gera HTML, salva versão 1 e meta.
   *  Se a geração falhar, NENHUM diretório permanece em disco (não aparece em listar). */
  async function criar({ prompt, nome, destino }) {
    exigeRaiz();
    const { html, destino: destUsado } = await gerarHtml({ prompt, destino });
    const id = `${new Date(agora()).toISOString().slice(0, 10).replace(/-/g, '')}-${slug(nome || prompt)}`.slice(0, 64);
    let finalId = id, sufixo = 1;
    while (idEmUso(finalId)) {
      finalId = `${id}-${sufixo++}`.slice(0, 64);
      if (sufixo > 99) recusa(409, 'não foi possível gerar id único');
    }
    if (!ID_ARTEFATO.test(finalId)) recusa(500, 'id gerado inválido');
    const pasta = path.join(raiz, finalId);
    fs.mkdirSync(path.join(pasta, 'versoes'), { recursive: true, mode: 0o700 });
    const iso = new Date(agora()).toISOString();
    const meta = { id: finalId, nome: nome || slug(prompt), criado_em: iso, atualizado_em: iso, modelo: destUsado || 'auto', base: sha(html) };
    try {
      gravaAtomico(path.join(pasta, 'versoes', '0001.html'), html);
      gravaAtomico(path.join(pasta, 'meta.json'), JSON.stringify(meta, null, 2));
      evento(pasta, { tipo: 'criar', versao: 1, sha256: sha(html), origem: 'geracao', destino: destUsado });
    } catch (e) {
      // Limpa pasta parcial em caso de falha de escrita
      tenta(() => fs.rmSync(pasta, { recursive: true, force: true }), null);
      throw e;
    }
    return { id: finalId, versao: 1, html, nome: meta.nome, modelo: meta.modelo, criado_em: iso, csp: CSP_PREVIEW, sandbox: 'allow-scripts' };
  }

  /** Revisa artefato existente por prompt.
   *  Controle otimista OBRIGATÓRIO: `base` deve ser fornecido e bater com o sha da versão atual.
   *  A base é RECONFERIDA após o await do modelo para detectar modificações concorrentes durante a geração. */
  async function revisar({ id, prompt, base, destino }) {
    exigeRaiz();
    if (base == null || typeof base !== 'string') recusa(400, 'base obrigatória para revisão (controle otimista)');
    const pasta = pastaDe(id);
    const meta = lerJson(path.join(pasta, 'meta.json'));
    const vAtual = listaVersoes(pasta);
    const htmlAtual = fs.readFileSync(path.join(pasta, 'versoes', `${String(vAtual).padStart(4, '0')}.html`), 'utf8');
    if (base !== sha(htmlAtual)) recusa(409, 'conflito: o artefato foi modificado desde sua leitura (base diferente)', { base_atual: sha(htmlAtual) });
    const modeloDestino = destino || meta.modelo || 'auto';
    const { html, destino: destUsado } = await gerarHtml({ prompt, htmlAnterior: htmlAtual, destino: modeloDestino });
    // Reconferência pós-await: outra revisão pode ter ocorrido durante a geração
    const versaoAtualPos = listaVersoes(pasta);
    const htmlAtualPos = fs.readFileSync(path.join(pasta, 'versoes', `${String(versaoAtualPos).padStart(4, '0')}.html`), 'utf8');
    if (versaoAtualPos !== vAtual || sha(htmlAtualPos) !== sha(htmlAtual)) recusa(409, 'conflito: o artefato foi modificado durante a geração', { base_atual: sha(htmlAtualPos) });
    if (vAtual >= VERSAO_MAX) recusa(413, `limite de ${VERSAO_MAX} versões atingido`);
    const n = vAtual + 1;
    const nomeV = `${String(n).padStart(4, '0')}.html`;
    const iso = new Date(agora()).toISOString();
    meta.atualizado_em = iso;
    meta.modelo = destUsado || modeloDestino;
    meta.base = sha(html);
    gravaAtomico(path.join(pasta, 'versoes', nomeV), html);
    gravaAtomico(path.join(pasta, 'meta.json'), JSON.stringify(meta, null, 2));
    evento(pasta, { tipo: 'revisao', versao: n, sha256: sha(html), origem: 'revisao', destino: destUsado });
    return { id, versao: n, html, nome: meta.nome, modelo: meta.modelo, atualizado_em: iso, csp: CSP_PREVIEW, sandbox: 'allow-scripts' };
  }

  /** Salva HTML direto (edição manual) com controle otimista OBRIGATÓRIO por base. */
  function salvar({ id, html, base }) {
    exigeRaiz();
    if (base == null || typeof base !== 'string') recusa(400, 'base obrigatória para salvar (controle otimista)');
    if (typeof html !== 'string') recusa(400, 'html vazio');
    html = retirarMetaDeLeitura(html);
    if (!html.trim()) recusa(400, 'html vazio');
    if (Buffer.byteLength(html, 'utf8') > LIMITE_HTML_BYTES) recusa(413, `HTML excede ${LIMITE_HTML_BYTES} bytes`);
    const pasta = pastaDe(id);
    const meta = lerJson(path.join(pasta, 'meta.json'));
    const vAtual = listaVersoes(pasta);
    const htmlAtual = fs.readFileSync(path.join(pasta, 'versoes', `${String(vAtual).padStart(4, '0')}.html`), 'utf8');
    if (base !== sha(htmlAtual)) recusa(409, 'conflito: base diferente', { base_atual: sha(htmlAtual) });
    if (vAtual >= VERSAO_MAX) recusa(413, `limite de ${VERSAO_MAX} versões atingido`);
    const n = vAtual + 1;
    const nomeV = `${String(n).padStart(4, '0')}.html`;
    gravaAtomico(path.join(pasta, 'versoes', nomeV), html);
    const iso = new Date(agora()).toISOString();
    meta.atualizado_em = iso;
    meta.base = sha(html);
    gravaAtomico(path.join(pasta, 'meta.json'), JSON.stringify(meta, null, 2));
    evento(pasta, { tipo: 'salvar', versao: n, sha256: sha(html), origem: 'edicao_manual' });
    return { id, versao: n, html, nome: meta.nome, atualizado_em: iso, csp: CSP_PREVIEW, sandbox: 'allow-scripts' };
  }

  function versoes(id) {
    exigeRaiz();
    const pasta = pastaDe(id);
    const n = listaVersoes(pasta);
    const lista = [];
    for (let i = 1; i <= n; i++) {
      const nomeV = `${String(i).padStart(4, '0')}.html`;
      const conteudo = fs.readFileSync(path.join(pasta, 'versoes', nomeV), 'utf8');
      lista.push({ versao: i, sha256: sha(conteudo), bytes: Buffer.byteLength(conteudo, 'utf8') });
    }
    return lista;
  }


  // Um id apagado fica RESERVADO pela lixeira: o link antigo (/p/<id>[/<v>]) nunca passa a servir outro artefato.
  // Lixeira que existe e não dá para ler = NÃO libera id (falha fechada); só "não existe ainda" (ENOENT) conta como vazia.
  const idEmUso = (id) => {
    if (fs.existsSync(path.join(raiz, id, 'meta.json'))) return true;
    let nomes = [];
    try { nomes = fs.readdirSync(path.join(raiz, '_lixeira')); } catch (e) { if (e?.code !== 'ENOENT') recusa(503, 'lixeira ilegível: não dá para reservar ids com segurança'); }
    return nomes.some((n) => n.startsWith(`${id}-`) && /^\d+(-\d+)?$/.test(n.slice(id.length + 1)));
  };
  const LIMITE_NOME = 120;
  const urlEstavel = (id) => `/api/k/d/artefatos/p/${id}`;
  const htmlValido = (html) => {
    if (typeof html !== 'string') recusa(400, 'html vazio');
    const h = retirarMetaDeLeitura(html);
    if (!h.trim()) recusa(400, 'html vazio');
    if (Buffer.byteLength(h, 'utf8') > LIMITE_HTML_BYTES) recusa(413, `HTML excede ${LIMITE_HTML_BYTES} bytes`);
    return h;
  };

  /** Publica HTML que veio da conversa (sem modelo). Sem `id` cria (v1); com `id` republica = nova versão no MESMO endereço.
   *  `base` (sha do HTML bruto atual) é opcional: se vier e divergir, 409. Devolve a URL estável. */
  function publicar({ id, nome, html, base, tipo, conteudo, capacidades } = {}) {
    exigeRaiz();
    const decl = capacidades === undefined ? undefined : viaBanco(() => validarDeclaracao(capacidades)); // C4: declaração inválida = 400 antes de gravar qualquer coisa
    // C2: tipo ≠ pagina = o MODELO do tipo recebe o conteúdo e gera o HTML; html e tipo juntos são ambíguos; conteúdo fora do formato = 400, nada gravado.
    let tipoUsado = 'pagina';
    if (tipo != null && tipo !== 'pagina') {
      if (html != null) recusa(400, 'informe html OU tipo+conteudo, não os dois');
      if (conteudo == null) recusa(400, 'conteudo obrigatório para este tipo');
      try { html = renderizar(tipo, conteudo); } catch (e) { if (e?.status === 400) recusa(400, e.message); throw e; }
      tipoUsado = tipo;
    } else if (html == null && conteudo != null) {
      try { html = renderizar('pagina', conteudo); } catch (e) { if (e?.status === 400) recusa(400, e.message); throw e; }
    }
    const h = htmlValido(html), iso = new Date(agora()).toISOString();
    if (id != null) {
      const pasta = pastaDe(id), meta = lerJson(path.join(pasta, 'meta.json')), vAtual = listaVersoes(pasta);
      if ((meta.tipo || 'pagina') !== tipoUsado) recusa(400, `este artefato é do tipo ${meta.tipo || 'pagina'}: envie tipo+conteudo do mesmo tipo (ou use salvar para editar o HTML)`);
      const atual = fs.readFileSync(path.join(pasta, 'versoes', `${String(vAtual).padStart(4, '0')}.html`), 'utf8');
      if (base != null && (typeof base !== 'string' || base !== sha(atual))) recusa(409, 'conflito: base diferente', { base_atual: sha(atual) });
      if (vAtual >= VERSAO_MAX) recusa(413, `limite de ${VERSAO_MAX} versões atingido`);
      const n = vAtual + 1;
      const arqVersao = path.join(pasta, 'versoes', `${String(n).padStart(4, '0')}.html`);
      gravaAtomico(arqVersao, h);
      if (decl !== undefined) { meta.aprovacoes = aprovacoesMantidas(meta, decl); meta.capacidades = decl; } // só sobrevive a aprovação de quem NÃO mudou
      meta.atualizado_em = iso; meta.base = sha(h); meta.publicado = true;
      try { gravaAtomico(path.join(pasta, 'meta.json'), JSON.stringify(meta, null, 2)); } catch (e) { tenta(() => fs.unlinkSync(arqVersao), null); throw e; } // sem meta nova, a versão nova não fica órfã com permissões antigas
      evento(pasta, { tipo: 'publicar', versao: n, sha256: sha(h), origem: 'conversa' });
      return { id, versao: n, nome: meta.nome, tipo: tipoUsado, atualizado_em: iso, url_estavel: urlEstavel(id) };
    }
    const nomeLimpo = String(nome ?? '').trim().slice(0, LIMITE_NOME) || 'artefato';
    const baseId = `${new Date(agora()).toISOString().slice(0, 10).replace(/-/g, '')}-${slug(nomeLimpo)}`.slice(0, 64);
    let finalId = baseId, sufixo = 1;
    while (idEmUso(finalId)) { finalId = `${baseId}-${sufixo++}`.slice(0, 64); if (sufixo > 99) recusa(409, 'não foi possível gerar id único'); }
    if (!ID_ARTEFATO.test(finalId)) recusa(500, 'id gerado inválido');
    const pasta = path.join(raiz, finalId);
    fs.mkdirSync(path.join(pasta, 'versoes'), { recursive: true, mode: 0o700 });
    try {
      gravaAtomico(path.join(pasta, 'versoes', '0001.html'), h);
      gravaAtomico(path.join(pasta, 'meta.json'), JSON.stringify({ id: finalId, nome: nomeLimpo, criado_em: iso, atualizado_em: iso, modelo: 'conversa', publicado: true, tipo: tipoUsado, capacidades: decl ?? {}, aprovacoes: {}, base: sha(h) }, null, 2));
      evento(pasta, { tipo: 'publicar', versao: 1, sha256: sha(h), origem: 'conversa' });
    } catch (e) { tenta(() => fs.rmSync(pasta, { recursive: true, force: true }), null); throw e; }
    return { id: finalId, versao: 1, nome: nomeLimpo, tipo: tipoUsado, criado_em: iso, url_estavel: urlEstavel(finalId) };
  }

  // C3: banco e comentários por artefato (dentro da pasta dele). Recusas do banco viram a recusa do módulo (mesmo transporte de erro).
  const banco = criarBanco({ agora });
  const viaBanco = (fn) => { try { return fn(); } catch (e) { if (e instanceof RecusaBanco) recusa(e.status, e.message, e.extra); throw e; } };
  const dbColecoes = (id) => { exigeRaiz(); return viaBanco(() => banco.colecoes(pastaDe(id))); };
  const dbListar = (id, colecao) => { exigeRaiz(); return viaBanco(() => banco.listar(pastaDe(id), colecao)); };
  const dbLer = (id, colecao, doc) => { exigeRaiz(); return viaBanco(() => banco.ler(pastaDe(id), colecao, doc)); };
  const dbEscrever = (id, args) => { exigeRaiz(); return viaBanco(() => banco.escrever(pastaDe(id), args)); };
  const comentarios = (id) => { exigeRaiz(); return viaBanco(() => banco.comentarios(pastaDe(id))); };
  const comentar = (id, args) => { exigeRaiz(); const pasta = pastaDe(id); return viaBanco(() => banco.comentar(pasta, args, { versoes: listaVersoes(pasta) })); };
  const comentarioAcao = (id, args) => { exigeRaiz(); return viaBanco(() => banco.comentarioAcao(pastaDe(id), args)); };

  // C4: capacidades declaradas + cartão. Nada roda sem declaração E aprovação; a aprovação é presa à declaração exata.
  const arquivos = criarArquivos({ agora }), limitador = criarLimitador({ agora });
  const metaDe = (pasta) => lerJson(path.join(pasta, 'meta.json'));
  const capacidadesEstado = (id) => { exigeRaiz(); return { declaradas: estadoDe(metaDe(pastaDe(id))) }; };
  const capacidadeDecidir = (id, { capacidade, decisao, spec } = {}) => {
    exigeRaiz(); const pasta = pastaDe(id), meta = metaDe(pasta), decl = meta.capacidades || {};
    if (!['permitir', 'negar'].includes(decisao)) recusa(400, 'decisão inválida: permitir ou negar');
    if (typeof capacidade !== 'string' || !Object.prototype.hasOwnProperty.call(decl, capacidade)) recusa(400, 'capacidade não declarada por este artefato');
    // PERMITIR vale só para a declaração que o cartão MOSTROU: outra aba pode ter republicado com outra declaração antes do clique. Negar/revogar não precisa.
    if (decisao === 'permitir') { if (spec === undefined) recusa(400, 'permitir exige a declaração que o cartão mostrou (spec)'); if (specSha(spec) !== specSha(decl[capacidade])) recusa(409, 'a declaração mudou desde que o cartão foi mostrado: reabra o cartão', { capacidade, estado: 'pendente' }); }
    const estado = decisao === 'permitir' ? 'aprovada' : 'negada';
    meta.aprovacoes = { ...(meta.aprovacoes || {}), [capacidade]: { estado, spec: specSha(decl[capacidade]), em: new Date(agora()).toISOString() } };
    gravaAtomico(path.join(pasta, 'meta.json'), JSON.stringify(meta, null, 2)); evento(pasta, { tipo: 'capacidade', capacidade, estado, origem: 'cartao' });
    return { ok: true, capacidade, estado };
  };
  function usar(id, capacidade, metodo, args) {
    exigeRaiz(); const pasta = pastaDe(id), meta = metaDe(pasta), e = estadoDe(meta).find((x) => x.capacidade === capacidade);
    if (!e) recusa(403, 'capacidade não declarada por este artefato', { capacidade: String(capacidade).slice(0, 30), estado: 'nao_declarada' });
    if (e.estado !== 'aprovada') recusa(403, e.estado === 'negada' ? 'capacidade negada pelo dono' : 'capacidade aguardando a sua aprovação', { capacidade, estado: e.estado });
    const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    if (capacidade === 'arquivos') { if (!['listar', 'gravar', 'ler', 'apagar'].includes(metodo)) recusa(400, 'método desconhecido'); return viaBanco(() => arquivos[metodo](pasta, a)); }
    if (capacidade === 'dados') {
      if (metodo !== 'ler') recusa(400, 'método desconhecido'); const f = fonteDe(a.fonte); if (!f) recusa(400, 'fonte inválida: use artefato:<id>/<coleção>');
      if (!e.spec.fontes.includes(a.fonte)) recusa(403, 'fonte não declarada por este artefato', { capacidade, estado: 'fonte_nao_declarada' });
      return { registros: viaBanco(() => banco.listar(pastaDe(f.artefato), f.colecao)) };
    }
    if (metodo !== 'perguntar') recusa(400, 'método desconhecido');
    const prompt = a.prompt; if (typeof prompt !== 'string' || !prompt.trim()) recusa(400, 'pergunta vazia'); if (prompt.length > LIMITES_CAP.prompt) recusa(400, `pergunta passa de ${LIMITES_CAP.prompt} caracteres`);
    if (typeof provedores.perguntar !== 'function') recusa(503, 'perguntar à Koema não está disponível nesta instância');
    if (!limitador.permite(id)) recusa(429, `muitas perguntas: no máximo ${LIMITES_CAP.perguntas_por_minuto} por minuto`);
    return (async () => {
      let r; try { r = await provedores.perguntar({ prompt: prompt.trim(), id }); } catch (err) { recusa(502, `o modelo não respondeu: ${String(err?.message || err).slice(0, 120)}`); }
      return { texto: (typeof r?.texto === 'string' ? r.texto : '').slice(0, LIMITES_CAP.resposta) };
    })();
  }

  /** Tipos prontos (modelos) com nome, descrição e um exemplo de conteúdo. */
  const tipos = () => Object.entries(TIPOS).map(([tipo, d]) => ({ tipo, nome: d.nome, descricao: d.descricao, exemplo: d.exemplo }));

  /** Fixa/desfixa na galeria (meta.fixado); `listar` põe os fixados primeiro. */
  function fixar({ id, fixado } = {}) {
    exigeRaiz();
    if (typeof fixado !== 'boolean') recusa(400, 'fixado deve ser true ou false');
    const pasta = pastaDe(id), meta = lerJson(path.join(pasta, 'meta.json'));
    meta.fixado = fixado; gravaAtomico(path.join(pasta, 'meta.json'), JSON.stringify(meta, null, 2));
    evento(pasta, { tipo: 'fixar', fixado, origem: 'galeria' });
    return { ok: true, id, fixado };
  }

  /** Apaga COM confirmação (`confirmar` === id): MOVE para <raiz>/_lixeira/<id>-<carimbo>, sem sobrescrever; nada é destruído. */
  function apagar({ id, confirmar } = {}) {
    exigeRaiz(); validarId(id);
    if (confirmar !== id) recusa(400, 'apagar exige confirmar igual ao id do artefato');
    const pasta = pastaDe(id), lixeira = path.join(raiz, '_lixeira');
    fs.mkdirSync(lixeira, { recursive: true, mode: 0o700 });
    let dest = path.join(lixeira, `${id}-${agora()}`), n = 1; while (fs.existsSync(dest)) dest = path.join(lixeira, `${id}-${agora()}-${n++}`);
    fs.renameSync(pasta, dest);
    return { ok: true, id, lixeira: path.basename(dest) };
  }

  /** Leitura para a URL ESTÁVEL (sem chave): só artefato PUBLICADO. Um artefato criado por prompt e nunca publicado continua atrás da chave do preview. */
  function lerPublicado(id, versao) {
    exigeRaiz();
    if (lerJson(path.join(pastaDe(id), 'meta.json')).publicado !== true) recusa(404, 'artefato não publicado');
    return ler(id, versao);
  }

  /** Exporta HTML standalone com CSP aplicada. */
  function exportarHtml(id, versao) {
    exigeRaiz();
    const r = ler(id, versao);
    return { id: r.id, versao: r.versao, html: r.html, nome: r.nome, mime: 'text/html; charset=utf-8' };
  }

  /** Exporta pacote ZIP offline: index.html (com CSP) + meta.json (sem credenciais).
   *  Usa criarZip canônico de design/pptx.mjs. */
  function exportarZip(id, versao) {
    exigeRaiz();
    const r = ler(id, versao);
    const metaLimpa = { id: r.id, nome: r.nome, versao: r.versao, criado_em: r.criado_em, atualizado_em: r.atualizado_em, modelo: r.modelo };
    const zip = criarZip([
      { nome: 'index.html', dados: Buffer.from(r.html, 'utf8') },
      { nome: 'meta.json', dados: Buffer.from(JSON.stringify(metaLimpa, null, 2), 'utf8') },
    ]);
    return { id: r.id, versao: r.versao, nome: `${r.nome || 'artefato'}-v${r.versao}.zip`, zip, mime: 'application/zip' };
  }

  return Object.assign(function artefatos() { return sobre(); }, {
    sobre, listar, ler, criar, revisar, salvar, versoes, exportarHtml, exportarZip, lerPublicado, publicar, fixar, apagar, tipos, capacidadesEstado, capacidadeDecidir, usar, dbColecoes, dbListar, dbLer, dbEscrever, comentarios, comentar, comentarioAcao,
    _interno: { raiz: () => raiz, CSP_PREVIEW, LIMITE_HTML_BYTES, LIMITE_PROMPT, aplicarCsp },
  });
}
