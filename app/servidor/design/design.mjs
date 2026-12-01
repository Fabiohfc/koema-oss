import { ajustarGeometria, unidadesMistas } from './ajustes_geometria.mjs';
// Design nativo, onda D1: pedir uma lâmina e sair com PDF. A peça é JSON conferido; quem desenha é o renderizador; o modelo é injetado.
// Em disco (só dentro de `raiz`):  <raiz>/<aaaa-mm-dd>-<nome>/{ peca.json, meta.json, versoes/0001.json…, eventos.jsonl, dados/, exportado/ }
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validar, preencher, diferenca, conferirVisual, ELEMENTOS, GRAFICOS, FORMAS, LIMITES, QUADRO, TIPOS_PECA, TOKENS_COR, TOKENS_TIPO, TITULO_GENERICO_VISUAL, FORMATO } from './peca.mjs';
import { renderizar } from './render.mjs';
import { criarSistemas } from './sistemas.mjs';
import { criarExportador } from './exportar.mjs';
import { gerarPptx } from './pptx.mjs';
import { sniffarImagem, caixaLogo, MAX_LOGO_BYTES, CANTOS_LOGO, TAMANHOS_LOGO } from './logo.mjs';

export const RECUSA_CONFIDENCIAL = 'Peça confidencial: só modelo local. Nada foi enviado para fora.';
export const ORIGENS = Object.freeze(['geracao', 'edicao', 'pedido', 'troca_de_sistema', 'volta']);
// Onda 26e: .pptx entra na mesma lista e passa pelo mesmo portão (lista branca + exportar() abaixo); gerado localmente, sem Chrome.
export const FORMATOS = Object.freeze(['pdf', 'png', 'html', 'pptx']);
const LIMITE_FONTES = 24000; // onda 31k: teto de material de apoio (texto de arquivo) por geração; ver nota em gerar()
const ID_PECA = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/;
const ARQ = /^[A-Za-z0-9_.-]{1,80}\.json$/;

export class RecusaDesign extends Error { constructor(status, erro, extra) { super(erro); this.status = status; this.extra = extra; } }
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const tenta = (fn, alt) => { try { return fn(); } catch { return alt; } };
const slug = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'peca';
const forma = (v) => (typeof v === 'number' ? 'numero' : typeof v === 'string' ? 'texto' : Array.isArray(v) ? 'tabela' : v && Array.isArray(v.series) ? 'serie' : 'outro');
const grava = (arq, texto) => { const t = `${arq}.tmp`; fs.writeFileSync(t, texto, { mode: 0o600 }); fs.renameSync(t, arq); };

/** O que o modelo recebe sobre o formato: catálogo e nomes de token, nunca valores. Serve de base para o prompt do gerador real. */
export const contrato = (sistema, dados = []) => ({ formato: FORMATO, quadro: QUADRO, tipos: TIPOS_PECA, elementos: ELEMENTOS, graficos: GRAFICOS, formas: FORMAS, limites: LIMITES,
  sistema: sistema.id, tokens: { tipo: [...TOKENS_TIPO], cor: [...TOKENS_COR] }, dados });

/** Tira o JSON da resposta do modelo. D578: o modelo pode devolver um passo de plano antes do JSON;
 *  esta função ignora tudo antes do primeiro `{` válido e extrai só o objeto. Não achou = null. */
export function extrairJson(resp) {
  if (resp && typeof resp === 'object') return resp;
  const t = String(resp ?? '').trim(), cerca = /```(?:json)?\s*([\s\S]*?)```/.exec(t);
  for (const c of [t, cerca?.[1], t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) { const o = c && tenta(() => JSON.parse(c), null); if (o && typeof o === 'object') return o; }
  return null;
}

function quantidadeDeck(pedido) {
  const numeros = ['um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze'];
  const m = /(?:^|\s)([+\-−]?\d+|um|uma|duas|dois|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\s+(?:páginas?|paginas?|slides?|lâminas?)(?=[\s,.!?;:]|$)/i.exec(pedido);
  if (!m) return null;
  const termo = (m[1] || '').toLowerCase();
  if (/^[+\-−]?\d+$/.test(termo)) {
    const n = Number(termo.replace('−', '-'));
    if (!Number.isFinite(n) || n < 1 || n > LIMITES.paginas) throw new RecusaDesign(400, `número de páginas fora do intervalo aceito: ${termo}`);
    return n;
  }
  const mapa = { uma: 'um', duas: 'dois', tres: 'três' };
  const chave = mapa[termo] || termo;
  const idx = numeros.indexOf(chave);
  if (idx < 0) return null;
  const n = idx + 1;
  if (n < 1 || n > LIMITES.paginas) throw new RecusaDesign(400, `número de páginas fora do intervalo aceito: ${chave}`);
  return n;
}

const MAX_PALAVRAS_CORPO_DECK = 65;

function conferirDeck(peca, roteiro, { conferirVariedade = true } = {}) {
  const erros = [];
  if (roteiro && peca.paginas.length !== roteiro.slides.length) {
    erros.push({ onde: 'paginas', codigo: 'quantidade_deck', mensagem: `Monte as ${roteiro.slides.length} páginas do roteiro, na mesma ordem.` });
  }
  const composicoes = [];
  for (const [i, pagina] of peca.paginas.entries()) {
    const elementos = pagina.elementos.flatMap((e) => e.tipo === 'grupo' ? e.elementos : [e]);
    const corpo = elementos.filter((e) => e.tipo !== 'forma' && e.tipo !== 'titulo');
    composicoes.push(corpo.map((e) => [e.tipo, ...e.caixa])
      .sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1] || a[2] - b[2]));
    const palavras = corpo.filter((e) => e.tipo === 'texto')
      .reduce((total, e) => total + (e.texto.match(/[\p{L}\p{N}]+/gu)?.length ?? 0), 0);
    if (roteiro && palavras > MAX_PALAVRAS_CORPO_DECK) {
      erros.push({ onde: `paginas[${i}]`, codigo: 'corpo_longo', mensagem: `Enxugue o corpo para até ${MAX_PALAVRAS_CORPO_DECK} palavras. Mantenha a afirmação e a evidência indispensável.` });
    }
    if (elementos.some(unidadesMistas)) {
      erros.push({ onde: `paginas[${i}]`, codigo: 'grafico_unidades', mensagem: 'Separe métricas com unidades distintas em gráficos próprios; não compare dias/horas e percentuais na mesma escala.' });
    }
    const titulos = elementos.filter((e) => e.tipo === 'titulo');
    if (roteiro && !titulos.some((e) => e.texto.trim() === roteiro.slides[i]?.titulo) && roteiro.slides[i]) {
      erros.push({ onde: `paginas[${i}]`, codigo: 'titulo_roteiro', mensagem: `Mostre o título do roteiro como elemento titulo: "${roteiro.slides[i].titulo}".` });
    }
    let itensNarrativos = 0;
    for (const e of elementos) {
      if (e.tipo === 'texto') {
        itensNarrativos += e.texto.split('\n').filter((l) => /^\s*(?:[-•*]|\d+[.)])\s+/.test(l)).length;
      }
    }
    if (itensNarrativos > 4) {
      erros.push({ onde: `paginas[${i}]`, codigo: 'slide_denso', mensagem: 'Resuma as listas narrativas a 4 itens no total nesta página. Tabelas seguem limite próprio de linhas.' });
    }
    for (const e of elementos) {
      if (e.tipo === 'tabela') {
        const linhas = e.linhas?.length ?? 0;
        if (linhas < 1 || linhas > LIMITES.linhas) {
          erros.push({ onde: `paginas[${i}]`, codigo: 'tabela_fora_limite', mensagem: `Tabelas devem ter entre 1 e ${LIMITES.linhas} linhas. Esta tem ${linhas}.` });
        }
      }
    }
  }
  if (conferirVariedade && roteiro && composicoes.length >= 4) {
    const [primeira] = composicoes;
    if (composicoes.every((caixas) =>
      caixas.length === primeira.length && caixas.every(([tipo, ...caixa], idx) =>
        tipo === primeira[idx][0] && caixa.every((v, j) => Math.abs(v - primeira[idx][j + 1]) < 160)))) {
      erros.push({ onde: 'paginas', codigo: 'composicao_repetida', mensagem: 'Todas as páginas usam a mesma composição. Execute as variações visuais previstas no roteiro.' });
    }
  }
  return erros;
}

export function criarDesign({ env = process.env, raiz = env.KOEMA_DESIGN_RAIZ || path.join(os.homedir(), 'Koema-area', 'design'), criaSubpasta = true,
  sistemas = criarSistemas({ pastas: [path.join(raiz, '_sistemas')], env }), exportador = criarExportador({ env }),
  modelos = {},                       // { local?: async (entrada) => resposta, nuvem?: … }  entrada = { pedido, brief, contrato, erros, tentativa }
  detectar = () => ({ sim: false }),  // trava de confidencial do app (modelos/escolher.mjs), por injeção
  imagem = () => null, agora = Date.now, voltas = 10, registro = () => {},
  recusa = (status, erro, extra) => { throw new RecusaDesign(status, erro, extra); } } = {}) {

  const estado = () => {
    if (fs.existsSync(raiz)) return { ok: true, raiz };
    if (!fs.existsSync(path.dirname(raiz))) return { ok: false, raiz, motivo: `não disponível: a pasta ${path.dirname(raiz)} não existe (quem cria é o dono)` };
    if (!criaSubpasta) return { ok: false, raiz, motivo: 'não disponível: a pasta de peças ainda não existe e esta instância não cria pasta' };
    fs.mkdirSync(raiz, { mode: 0o700 }); return { ok: true, raiz };
  };
  const exigeRaiz = () => { const e = estado(); if (!e.ok) recusa(503, e.motivo); };
  const pastaDe = (id) => { if (typeof id !== 'string' || !ID_PECA.test(id)) recusa(400, 'id de peça inválido'); const p = path.join(raiz, id); if (!fs.existsSync(path.join(p, 'meta.json'))) recusa(404, 'peça não existe'); return p; };
  const lerJson = (arq) => JSON.parse(fs.readFileSync(arq, 'utf8'));
  const nome4 = (n) => String(n).padStart(4, '0');
  const sistemaDe = (id) => { const s = sistemas.pegar(id); if (!s) recusa(400, `sistema de design "${String(id).slice(0, 40)}" não existe`, { aceita: sistemas.listar().map((x) => x.id) }); if (!s.disponivel) recusa(409, `sistema "${s.id}" ${s.motivo}`); return s; };
  const evento = (pasta, e) => fs.appendFileSync(path.join(pasta, 'eventos.jsonl'), `${JSON.stringify({ em: new Date(agora()).toISOString(), ...e })}\n`, { mode: 0o600 });
  const eventos = (pasta) => tenta(() => fs.readFileSync(path.join(pasta, 'eventos.jsonl'), 'utf8'), '').split('\n').filter(Boolean).map((l) => tenta(() => JSON.parse(l), null)).filter(Boolean);
  const lerDado = (pasta) => (arq) => lerJson(path.join(pasta, arq)); // `arq` já passou pelo padrão "dados/<nome>.json" na conferência

  /** Conferência inteira: esquema + tokens do sistema + dados preenchidos. Devolve { erros, cheia, sistema }. */
  function confere(peca, lerArq, idSistema) {
    const lista = sistemas.listar().filter((s) => s.disponivel).map((s) => s.id);
    const v = validar(peca, { sistemas: idSistema ? [idSistema] : lista });
    if (!v.ok) return { erros: v.erros };
    const p = preencher(peca, lerArq);
    return { erros: p.erros, cheia: p.peca, sistema: sistemas.pegar(peca.sistema) };
  }

  function gravaVersao(pasta, peca, origem, extra = {}) {
    const n = tenta(() => fs.readdirSync(path.join(pasta, 'versoes')).filter((f) => /^\d{4}\.json$/.test(f)).length, 0) + 1, texto = `${JSON.stringify(peca, null, 2)}\n`;
    fs.mkdirSync(path.join(pasta, 'versoes'), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(pasta, 'versoes', `${nome4(n)}.json`), texto, { mode: 0o600, flag: 'wx' }); // só acrescenta: nunca regrava versão
    grava(path.join(pasta, 'peca.json'), texto);
    evento(pasta, { tipo: 'versao', n, origem, sha256: sha(texto), ...extra });
    return n;
  }
  const atual = (pasta) => tenta(() => fs.readdirSync(path.join(pasta, 'versoes')).filter((f) => /^\d{4}\.json$/.test(f)).length, 0);
  const versao = (pasta, n) => { const k = n == null || n === '' ? atual(pasta) : Number(n); if (!Number.isInteger(k) || k < 1 || k > atual(pasta)) recusa(404, 'versão não existe'); return { n: k, peca: lerJson(path.join(pasta, 'versoes', `${nome4(k)}.json`)) }; };
  const resumo = (id) => { const pasta = path.join(raiz, id), meta = tenta(() => lerJson(path.join(pasta, 'meta.json')), null), p = meta && tenta(() => lerJson(path.join(pasta, 'peca.json')), null);
    return p && { id, nome: meta.nome, tipo: p.tipo, sistema: p.sistema, paginas: p.paginas.length, versao: atual(pasta), confidencial: meta.confidencial === true, criada_em: meta.criada_em, atualizada_em: eventos(pasta).at(-1)?.em || meta.criada_em, origem: meta.origem,
      logo: meta.logo ? { canto: meta.logo.canto, tamanho: meta.logo.tamanho, mime: meta.logo.mime } : null }; };

  // Onda 26e: logo do deck, guardado dentro da pasta da peça (logo.png ou logo.jpg) e referenciado em meta.json; nunca no peca.json
  // (a conferência de peca.mjs fica intocada). Aparece em TODAS as lâminas, na prévia e em toda exportação, inclusive o .pptx.
  const logoMeta = (pasta) => tenta(() => lerJson(path.join(pasta, 'meta.json')).logo, null) || null;
  /** { bytes, mime, ext, caixa } do logo (lido do disco) ou null se a peça não tem logo. */
  const logoDados = (pasta) => { const lg = logoMeta(pasta); if (!lg) return null; const bytes = tenta(() => fs.readFileSync(path.join(pasta, lg.arquivo)), null);
    return bytes && { bytes, mime: lg.mime, ext: lg.ext, caixa: caixaLogo({ canto: lg.canto, tamanho: lg.tamanho, aspecto: lg.aspecto }) }; };
  /** O mesmo logo, pronto para `renderizar()` (data URI em vez de bytes crus). */
  const logoParaRender = (pasta) => { const d = logoDados(pasta); return d && { dataUri: `data:${d.mime};base64,${d.bytes.toString('base64')}`, caixa: d.caixa }; };

  function definirLogo(c = {}) {
    exigeRaiz();
    const pasta = pastaDe(c.id);
    const bruto = typeof c.conteudo === 'string' ? tenta(() => Buffer.from(c.conteudo, 'base64'), null) : null;
    if (!bruto || !bruto.length) recusa(400, 'logo: envie "conteudo" em base64 (PNG ou JPG)');
    if (bruto.length > MAX_LOGO_BYTES) recusa(413, `logo grande demais: ${bruto.length} bytes; o teto é ${MAX_LOGO_BYTES}`);
    const info = sniffarImagem(bruto);
    if (!info.ok) recusa(400, info.motivo);
    const canto = CANTOS_LOGO.includes(c.canto) ? c.canto : 'sup-dir';
    const tamanho = Object.hasOwn(TAMANHOS_LOGO, c.tamanho) ? c.tamanho : 'pequeno';
    const meta = lerJson(path.join(pasta, 'meta.json'));
    for (const ext of ['png', 'jpg']) tenta(() => fs.rmSync(path.join(pasta, `logo.${ext}`)), null); // troca de PNG↔JPG não deixa o arquivo antigo para trás
    const arquivo = `logo.${info.ext}`;
    fs.writeFileSync(path.join(pasta, arquivo), bruto, { mode: 0o600 });
    const logo = { arquivo, mime: info.mime, ext: info.ext, canto, tamanho, aspecto: info.largura / info.altura, bytes: bruto.length };
    grava(path.join(pasta, 'meta.json'), `${JSON.stringify({ ...meta, logo }, null, 2)}\n`);
    evento(pasta, { tipo: 'logo', acao: 'definir', canto, tamanho });
    registro({ acao: 'design.logo.definir', peca: c.id });
    return { id: c.id, logo: { canto, tamanho, mime: info.mime } };
  }

  function ajustarLogo(c = {}) {
    exigeRaiz();
    const pasta = pastaDe(c.id), meta = lerJson(path.join(pasta, 'meta.json'));
    if (!meta.logo) recusa(404, 'esta peça não tem logo definido');
    if (c.canto !== undefined && !CANTOS_LOGO.includes(c.canto)) recusa(400, 'canto inválido', { aceita: CANTOS_LOGO });
    if (c.tamanho !== undefined && !Object.hasOwn(TAMANHOS_LOGO, c.tamanho)) recusa(400, 'tamanho inválido', { aceita: Object.keys(TAMANHOS_LOGO) });
    const canto = c.canto ?? meta.logo.canto, tamanho = c.tamanho ?? meta.logo.tamanho;
    grava(path.join(pasta, 'meta.json'), `${JSON.stringify({ ...meta, logo: { ...meta.logo, canto, tamanho } }, null, 2)}\n`);
    evento(pasta, { tipo: 'logo', acao: 'ajustar', canto, tamanho });
    return { id: c.id, logo: { canto, tamanho } };
  }

  function removerLogo(c = {}) {
    exigeRaiz();
    const pasta = pastaDe(c.id), meta = lerJson(path.join(pasta, 'meta.json'));
    if (!meta.logo) return { id: c.id, logo: null };
    tenta(() => fs.rmSync(path.join(pasta, meta.logo.arquivo)), null);
    const { logo: _l, ...resto } = meta;
    grava(path.join(pasta, 'meta.json'), `${JSON.stringify(resto, null, 2)}\n`);
    evento(pasta, { tipo: 'logo', acao: 'remover' });
    registro({ acao: 'design.logo.remover', peca: c.id });
    return { id: c.id, logo: null };
  }

  async function gerar(c = {}) {
    exigeRaiz();
    const pedido = typeof c.pedido === 'string' ? c.pedido.trim() : '';
    if (pedido.length < 3 || pedido.length > 2000) recusa(400, 'descreva a peça em 3 a 2000 caracteres');
    const b = c.brief && typeof c.brief === 'object' ? c.brief : {}, texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const brief = { tipo: TIPOS_PECA.includes(b.tipo) ? b.tipo : 'lamina', para_quem: texto(b.para_quem, 200), mensagem: texto(b.mensagem, 400), sistema: typeof b.sistema === 'string' ? b.sistema : 'koema' };
    const sis = sistemaDe(brief.sistema);
    // dado: a tela manda o catálogo (chave → arquivo/caminho) e os arquivos; o modelo só recebe chave e forma
    const dados = c.dados ?? {}, arquivos = c.arquivos ?? {};
    const vd = validar({ formato: FORMATO, tipo: 'lamina', quadro: QUADRO, sistema: 'koema', dados, paginas: [{ id: 'p', elementos: [{ id: 'e', tipo: 'forma', forma: 'regua', caixa: [0, 0, 1, 1] }] }] });
    if (!vd.ok) recusa(400, 'catálogo de dados inválido', { erros: vd.erros });
    if (typeof arquivos !== 'object' || Array.isArray(arquivos) || Object.keys(arquivos).some((k) => !ARQ.test(k))) recusa(400, 'arquivos de dado: { "<nome>.json": <conteúdo JSON> }');
    const lerMem = (arq) => { const k = arq.replace(/^dados\//, ''); if (!Object.hasOwn(arquivos, k)) { const e = new Error('ausente'); e.code = 'ENOENT'; throw e; } return arquivos[k]; };
    const amostra = preencher({ dados, x: Object.fromEntries(Object.keys(dados).map((k) => [k, { dado: k }])) }, lerMem);
    const faltam = amostra.erros.filter((e) => e.codigo === 'dado_indisponivel' || e.codigo === 'dado_inexistente');
    if (faltam.length) recusa(400, 'há dado no catálogo sem arquivo ou caminho', { erros: faltam });
    const catalogo = Object.keys(dados).map((chave) => ({ chave, forma: forma(amostra.peca.x[chave]) }));
    // Onda 31k (entrega 1/2) · "fontes": texto de arquivo anexado ou achado nas pastas liberadas (já envelopado como dado de fora
    // por quem chama; ver servidor/criar/gerar_deck.mjs). Não é o pedido: é material de apoio que o modelo pode citar, nunca obedecer.
    const fontes = typeof c.fontes === 'string' ? c.fontes.slice(0, LIMITE_FONTES) : '';
    if (typeof c.fontes === 'string' && c.fontes.length > LIMITE_FONTES) recusa(400, `fontes grandes demais (${c.fontes.length} caracteres; teto ${LIMITE_FONTES})`);

    const confidencial = c.confidencial === true || detectar({ fala: [pedido, brief.para_quem, brief.mensagem, fontes].join('\n'), conteudos: (c.imagens || []).map((i) => ({ caminho: i.caminho })) })?.sim === true;
    if (confidencial && c.modelo === 'nuvem') recusa(409, RECUSA_CONFIDENCIAL, { confidencial: true });
    // D692 (20/11): não-confidencial prefere nuvem por padrão — mais confiável, sem o teto de token/tempo do motor local;
    // só fica no local se pedido explicitamente ou se for confidencial de verdade (aí nuvem nem é opção, ver recusa acima).
    const qual = confidencial ? 'local' : (c.modelo === 'local' ? 'local' : typeof modelos.nuvem === 'function' ? 'nuvem' : 'local');
    const modelo = modelos[qual];
    if (typeof modelo !== 'function') recusa(503, `não disponível: nenhum modelo ${qual === 'local' ? 'local' : 'de nuvem'} ligado ao Design`, { confidencial });

    let destino;
    try { destino = qual === 'nuvem' && modelo.resolver ? await modelo.resolver(c.destino) : undefined; } catch (e) { recusa(503, e.message); }

    // erros da tentativa anterior (devolvidos pela própria rota) entram na primeira volta desta chamada
    let erros = Array.isArray(c.erros) ? c.erros.slice(0, 40).map((e) => ({ onde: String(e?.onde ?? '').slice(0, 120), codigo: String(e?.codigo ?? '').slice(0, 60), mensagem: String(e?.mensagem ?? '').slice(0, 300) })) : [];
    const entrada = { pedido, brief, contrato: contrato(sis, catalogo), sistema: sis, fontes, destino, imagens: c.imagens || [] };
    const chamarModelo = async (extra) => {
      try { return await modelo({ ...entrada, ...extra }); }
      catch (e) { recusa(502, 'o modelo falhou ao responder; nada foi gravado', { detalhe: String(e?.message || e).slice(0, 200) }); }
    };
    let roteiro;
    if (brief.tipo === 'deck' && modelo.planejaDeck) {
      const quantidade = quantidadeDeck(pedido);
      const mensagem = quantidade ? `O roteiro deve ter exatamente ${quantidade} slides.` : 'O roteiro deve ter 4 a 10 slides.';
      const errosRoteiro = [];
      for (let tentativa = 1; tentativa <= Math.min(voltas, 2) && !roteiro; tentativa++) {
        const plano = extrairJson(await chamarModelo({ fase: 'roteiro', quantidade, tentativa, erros: errosRoteiro }));
        const slides = plano?.slides;
        if (Array.isArray(slides) && (quantidade ? slides.length === quantidade : slides.length >= 4 && slides.length <= 10) &&
          slides.every((s) => ['titulo', 'evidencia', 'composicao'].every((k) => typeof s?.[k] === 'string' && s[k].trim() && s[k].length <= (k === 'titulo' ? LIMITES.titulo : 800))) &&
          slides.every((s) => !TITULO_GENERICO_VISUAL.test(s.titulo.trim())) &&
          new Set(slides.map((s) => s.titulo.trim().toLowerCase())).size === slides.length) {
          roteiro = { slides: slides.map(({ titulo, evidencia, composicao }) => ({ titulo: titulo.trim(), evidencia, composicao })) };
        } else {
          errosRoteiro[0] = { onde: 'slides', codigo: 'roteiro_invalido', mensagem: `${mensagem} Cada slide precisa de título distinto, evidência e composição.` };
        }
      }
      if (!roteiro) recusa(422, 'o modelo não devolveu um roteiro válido; nada foi gravado', { erros: errosRoteiro, pode_tentar_de_novo: true, confidencial });
    }

    let peca = null, tentativas = 0;
    const tamanhoLote = 8;
    const emLote = brief.tipo === 'deck' && roteiro && Array.isArray(roteiro.slides) && roteiro.slides.length > tamanhoLote;
    function renumerarPagina(pagina, indice) {
      const mapaIds = new Map();
      const idAntigoPagina = pagina.id;
      pagina.id = `p${indice + 1}`;
      if (typeof idAntigoPagina === 'string' && idAntigoPagina !== pagina.id) mapaIds.set(idAntigoPagina, pagina.id);
      function renumerar(elementos, prefixo) {
        elementos.forEach((elemento, i) => {
          const idAntigo = elemento.id;
          elemento.id = `${prefixo}-e${i + 1}`;
          if (typeof idAntigo === 'string' && idAntigo !== elemento.id) mapaIds.set(idAntigo, elemento.id);
          if (elemento.tipo === 'grupo') renumerar(elemento.elementos, elemento.id);
        });
      }
      renumerar(pagina.elementos, pagina.id);
      // Atualizar referências de cálculos aos elementos renomeados (grupos inclusos via mapa).
      if (Array.isArray(pagina.calculos)) {
        for (const calc of pagina.calculos) {
          if (calc && typeof calc.elemento === 'string' && mapaIds.has(calc.elemento)) {
            calc.elemento = mapaIds.get(calc.elemento);
          }
        }
      }
    }
    const materializar = async (subRoteiro, enquadramento, errosLocais, tentativaLocal, rascunho) => {
      if (rascunho) { rascunho = { ...rascunho }; delete rascunho.dados; }
      const extra = { roteiro: subRoteiro, tentativa: tentativaLocal, erros: errosLocais, rascunho };
      if (enquadramento) extra.pedido = pedido + "\n\n" + enquadramento;
      const resp = await chamarModelo(extra);
      const cand = extrairJson(resp);
      if (!cand || Array.isArray(cand)) {
        return { erro: [{ onde: '', codigo: 'nao_e_json', mensagem: 'a resposta não é um objeto JSON; devolva só o JSON da peça, sem texto em volta' }] };
      }
      ajustarGeometria(cand, sis, subRoteiro || roteiro);
      if (Object.keys(dados).length) cand.dados = dados; else delete cand.dados;
      const r = confere(cand, lerMem, sis.id);
      if (r.erros.length) return { erro: r.erros, cheia: r.cheia, cand };
      if (cand.tipo !== brief.tipo) {
        return { erro: [{ onde: 'tipo', codigo: 'tipo_da_peca', mensagem: `Use o tipo "${brief.tipo}" pedido no brief.` }], cheia: r.cheia, cand };
      }
      if (cand.tipo === 'deck') {
        const errsDeck = conferirDeck(r.cheia, subRoteiro, { conferirVariedade: !emLote });
        if (errsDeck.length) return { erro: errsDeck, cheia: r.cheia, cand };
      }
      const rv = conferirVisual(r.cheia || cand, sis);
      if (!rv.ok) return { erro: rv.erros, cheia: r.cheia, cand };
      let tmpMedicao = null;
      try {
        const htmlMedicao = renderizar(r.cheia, sis, { imagem });
        tmpMedicao = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-medicao-'));
        const arquivoPdf = path.join(tmpMedicao, 'medicao.pdf');
        const resultadoMedicao = await exportador.pdf(htmlMedicao, arquivoPdf, { medirQualidade: true });
        if (resultadoMedicao.erros && resultadoMedicao.erros.length) {
          return { erro: resultadoMedicao.erros.map((e) => ({ onde: e.id || '', codigo: e.tipo || 'medicao', mensagem: (e.detalhe || '').slice(0, 300) })), cheia: r.cheia, cand };
        }
      } catch { /* medição best-effort */ } finally {
        if (tmpMedicao) {
          try { fs.rmSync(tmpMedicao, { recursive: true, force: true }); } catch {}
        }
      }
      return { ok: true, cheia: r.cheia, cand };
    };
    if (emLote) {
      const total = roteiro.slides.length;
      const lotes = [];
      for (let i = 0; i < total; i += tamanhoLote) lotes.push(roteiro.slides.slice(i, i + tamanhoLote));
      const pecasParciais = [];
      for (let li = 0; li < lotes.length; li++) {
        const faixa = `${li * tamanhoLote + 1}-${Math.min((li + 1) * tamanhoLote, total)} de ${total}`;
        const enquadramento = `Lote ${faixa}; respeitar somente os slides deste roteiro fatiado e manter a ordem original.`;
        const subRoteiro = { slides: lotes[li] };
        let errosLote = Array.isArray(erros) ? erros.slice(0, 40) : [];
        let parcial = null, rascunhoLote;
        for (let t = 1; t <= voltas && !parcial; t++) {
          tentativas++;
          const res = await materializar(subRoteiro, enquadramento, errosLote, t, rascunhoLote);
          if (res.ok) {
            parcial = res.cand;
            break;
          }
          errosLote = res.erro;
          rascunhoLote = res.cand;
        }
        if (!parcial) {
          recusa(422, `lote ${faixa} não produziu peça válida`, { erros: errosLote, faixa, pode_tentar_de_novo: true, confidencial });
        }
        pecasParciais.push(parcial);
      }
      const reunida = { ...pecasParciais[0] };
      reunida.paginas = [];
      for (const pp of pecasParciais) {
        if (Array.isArray(pp.paginas)) reunida.paginas.push(...pp.paginas);
      }
      reunida.paginas.forEach(renumerarPagina);
      const rFinal = confere(reunida, lerMem, sis.id);
      if (rFinal.erros.length) recusa(422, 'deck reunido inválido após lotes', { erros: rFinal.erros, tentativas, pode_tentar_de_novo: true, confidencial });
      const errsDeckFinal = conferirDeck(rFinal.cheia, roteiro);
      if (errsDeckFinal.length) recusa(422, 'deck reunido falha na conferência completa', { erros: errsDeckFinal, tentativas, pode_tentar_de_novo: true, confidencial });
      const rvFinal = conferirVisual(rFinal.cheia || reunida, sis);
      if (!rvFinal.ok) recusa(422, 'deck reunido falha visual', { erros: rvFinal.erros, tentativas, pode_tentar_de_novo: true, confidencial });
      peca = reunida;
    } else {
      let rascunho;
      for (; tentativas < voltas && !peca;) {
        tentativas++;
        const res = await materializar(roteiro, null, erros, tentativas, rascunho);
        if (res.ok) {
          peca = res.cand;
          break;
        }
        erros = res.erro;
        rascunho = res.cand;
      }
      if (!peca) recusa(422, `o modelo não devolveu uma peça válida em ${tentativas} tentativa${tentativas === 1 ? '' : 's'}; nada foi gravado`, { erros, tentativas, pode_tentar_de_novo: true, confidencial });
    }

    const d = new Date(agora()), dia = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, base = `${dia}-${slug(peca.nome || pedido)}`;
    let id = base; for (let i = 2; fs.existsSync(path.join(raiz, id)); i++) id = `${base}-${i}`;
    const pasta = fs.mkdtempSync(path.join(raiz, '.gerando-'));
    let n;
    try {
      fs.mkdirSync(path.join(pasta, 'dados'), { recursive: true, mode: 0o700 });
      for (const [k, v] of Object.entries(arquivos)) fs.writeFileSync(path.join(pasta, 'dados', k), `${JSON.stringify(v, null, 2)}\n`, { mode: 0o600 });
      const origem = { modelo: qual, local: qual === 'local', sistema: sis.id, tentativas, ...(destino ? { destino } : {}) };
      grava(path.join(pasta, 'meta.json'), `${JSON.stringify({ id, nome: peca.nome || pedido.slice(0, 80), confidencial, criada_em: new Date(agora()).toISOString(), origem }, null, 2)}\n`);
      evento(pasta, { tipo: 'pedido', pedido, brief, confidencial, modelo: qual });
      n = gravaVersao(pasta, peca, 'geracao', { tentativas });
      fs.renameSync(pasta, path.join(raiz, id));
    } catch (erro) {
      fs.rmSync(pasta, { recursive: true, force: true });
      throw erro;
    }
    registro({ acao: 'design.gerar', peca: id, modelo: qual, confidencial, tentativas });
    return { id, versao: n, tentativas, confidencial, peca };
  }

  function salvar(c = {}) {
    exigeRaiz();
    const pasta = pastaDe(c.id), n = atual(pasta), origem = ORIGENS.includes(c.origem) && c.origem !== 'geracao' ? c.origem : 'edicao';
    if (c.base !== n) recusa(409, `a peça está na versão ${n} e a tela editou a ${c.base}; abra a atual antes de salvar`, { atual: n });
    const r = confere(c.peca, lerDado(pasta));
    if (r.erros.length) recusa(422, 'a peça não passou na conferência; nada foi gravado', { erros: r.erros });
    if (!r.sistema?.disponivel) recusa(409, `sistema "${c.peca.sistema}" ${r.sistema?.motivo || 'não existe'}`);
    const anterior = versao(pasta, n).peca, dif = diferenca(anterior, c.peca);
    if (dif.igual) return { id: c.id, versao: n, igual: true };
    const nova = gravaVersao(pasta, c.peca, origem);
    registro({ acao: 'design.salvar', peca: c.id, versao: nova, origem });
    return { id: c.id, versao: nova, diferenca: dif };
  }

  /** Peça conferida, com os dados preenchidos e o sistema de design resolvido: base comum do HTML e do .pptx. */
  function montar(id, n, idSistema) {
    const pasta = pastaDe(id), v = versao(pasta, n), peca = idSistema ? { ...v.peca, sistema: idSistema } : v.peca, sis = sistemaDe(peca.sistema);
    const r = preencher(peca, lerDado(pasta));
    if (r.erros.length) recusa(422, 'a peça não pode ser desenhada', { erros: r.erros });
    return { pasta, peca: r.peca, sistema: sis, versaoN: v.n };
  }
  function html(id, n, idSistema) {
    const m = montar(id, n, idSistema);
    return { id, versao: m.versaoN, sistema: m.sistema.id, html: renderizar(m.peca, m.sistema, { imagem, logo: logoParaRender(m.pasta) }) };
  }

  async function exportar(c = {}) {
    exigeRaiz();
    if (!FORMATOS.includes(c.formato)) recusa(400, 'formato de exportação não aceito', { aceita: FORMATOS });
    const pasta = pastaDe(c.id), meta = lerJson(path.join(pasta, 'meta.json'));
    let r, versaoUsada;
    if (c.formato === 'pptx') {
      const m = montar(c.id, c.versao);
      versaoUsada = m.versaoN;
      const destino = path.join(pasta, 'exportado', `${slug(meta.nome)}-v${nome4(versaoUsada)}.pptx`);
      fs.mkdirSync(path.dirname(destino), { recursive: true, mode: 0o700 });
      try { const buf = gerarPptx(m.peca, m.sistema, { imagem, logo: logoDados(pasta) }); fs.writeFileSync(destino, buf, { mode: 0o600 }); r = { arquivo: destino, bytes: buf.length }; }
      catch (e) { recusa(502, `a exportação falhou: ${String(e.message).slice(0, 200)}`); }
    } else {
      const h = html(c.id, c.versao);
      versaoUsada = h.versao;
      const destino = path.join(pasta, 'exportado', `${slug(meta.nome)}-v${nome4(h.versao)}.${c.formato}`);
      fs.mkdirSync(path.dirname(destino), { recursive: true, mode: 0o700 });
      try { r = c.formato === 'html' ? (fs.writeFileSync(destino, h.html, { mode: 0o600 }), { arquivo: destino, bytes: Buffer.byteLength(h.html) }) : await exportador[c.formato](h.html, destino); }
      catch (e) { recusa(e.naoDisponivel ? 503 : 502, e.naoDisponivel ? e.message : `a exportação falhou: ${String(e.message).slice(0, 200)}`); }
    }
    evento(pasta, { tipo: 'exportacao', versao: versaoUsada, formato: c.formato, arquivo: path.relative(pasta, r.arquivo), bytes: r.bytes });
    registro({ acao: 'design.exportar', peca: c.id, versao: versaoUsada, formato: c.formato });
    return { id: c.id, versao: versaoUsada, formato: c.formato, arquivo: r.arquivo, nome: path.basename(r.arquivo), bytes: r.bytes };
  }
  /** Onda 18f (P1-3): o arquivo exportado volta para a tela baixar (só da pasta `exportado` da peça; nome sem barra). */
  function arquivoExportado(id, nome) {
    exigeRaiz();
    if (typeof nome !== 'string' || !/^[A-Za-z0-9._-]{1,160}\.(png|pdf|html|pptx)$/.test(nome)) recusa(400, 'nome de arquivo inválido');
    const arq = path.join(pastaDe(id), 'exportado', nome);
    const buf = (() => { try { return fs.readFileSync(arq); } catch { return null; } })() ?? recusa(404, 'arquivo exportado não encontrado');
    return { nome, tipo: { png: 'image/png', pdf: 'application/pdf', html: 'text/html', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }[nome.split('.').pop()], bytes: buf.length, base64: buf.toString('base64') };
  }

  /** D2: pedir alteração sobre a peça inteira ou sobre um elemento específico.
   *  O modelo recebe o pedido + contexto (peça atual ou recorte do elemento) e devolve a peça nova.
   *  Quando `elemento` vem, a edição é confinada: só aquele elemento pode mudar; o resto volta igual. */
  async function pedir(c = {}) {
    exigeRaiz();
    const id = typeof c.id === 'string' ? c.id : '';
    const texto = typeof c.texto === 'string' ? c.texto.trim() : '';
    if (!id) recusa(400, 'id da peça obrigatório');
    if (texto.length < 3 || texto.length > 2000) recusa(400, 'pedido de 3 a 2000 caracteres');
    const pasta = pastaDe(id), meta = lerJson(path.join(pasta, 'meta.json'));
    const vAtual = atual(pasta), pecaAtual = versao(pasta, vAtual).peca;
    const elementoId = typeof c.elemento === 'string' ? c.elemento.trim() : '';
    let elAtual = null;
    if (elementoId) {
      for (const pg of pecaAtual.paginas || []) {
        const direto = (pg.elementos || []).find((e) => e.id === elementoId);
        if (direto) { elAtual = direto; break; }
        for (const g of (pg.elementos || []).filter((e) => e.tipo === 'grupo')) {
          const filho = (g.elementos || []).find((e) => e.id === elementoId);
          if (filho) { elAtual = filho; break; }
        }
        if (elAtual) break;
      }
      if (!elAtual) recusa(404, `elemento "${elementoId.slice(0, 60)}" não existe na peça`, { id });
    }

    const confidencial = meta.confidencial === true;
    const qualPedido = c.modelo === 'local' || c.modelo === 'nuvem' ? c.modelo : (meta.origem?.modelo || 'nuvem');
    if (confidencial && qualPedido !== 'local') recusa(409, RECUSA_CONFIDENCIAL, { confidencial: true });
    const qual = confidencial ? 'local' : qualPedido;
    const modelo = modelos[qual];
    if (typeof modelo !== 'function') recusa(503, `não disponível: nenhum modelo ${qual === 'local' ? 'local' : 'de nuvem'} ligado ao Design`, { confidencial });

    let destino;
    try { destino = qual === 'nuvem' && modelo.resolver ? await modelo.resolver(c.destino || meta.origem?.destino) : undefined; } catch (e) { recusa(503, e.message); }
    const brief = { tipo: 'edicao', elemento: elementoId || null, pedido: texto };
    let erros = [], pecaNova = null, tentativas = 0;
    for (; tentativas < voltas && !pecaNova;) {
      tentativas++;
      let resp;
      try { resp = await modelo({ pedido: texto, brief, contrato: contrato(sistemaDe(pecaAtual.sistema), []), erros, tentativa: tentativas, peca: elementoId ? { elemento: elAtual } : pecaAtual, sistema: sistemaDe(pecaAtual.sistema), destino }); }
      catch (e) { recusa(502, 'o modelo falhou ao responder; nada foi gravado', { detalhe: String(e?.message || e).slice(0, 200) }); }
      const cand = extrairJson(resp);
      if (!cand || Array.isArray(cand)) { erros = [{ onde: '', codigo: 'nao_e_json', mensagem: 'devolva só o JSON da peça inteira' }]; continue; }
      if (elementoId) {
        const novoEl = cand.elemento || cand;
        if (!novoEl || typeof novoEl !== 'object') { erros = [{ onde: '', codigo: 'resposta_invalida', mensagem: 'para pedido sobre elemento, devolva { "elemento": {...} } ou o elemento direto' }]; continue; }
        const mesclado = structuredClone(pecaAtual);
        let achou = false;
        for (const pg of mesclado.paginas || []) {
          const idx = (pg.elementos || []).findIndex((e) => e.id === elementoId);
          if (idx >= 0) { pg.elementos[idx] = { ...pg.elementos[idx], ...novoEl, id: elementoId }; achou = true; break; }
          for (const g of (pg.elementos || []).filter((e) => e.tipo === 'grupo')) {
            const fIdx = (g.elementos || []).findIndex((e) => e.id === elementoId);
            if (fIdx >= 0) { g.elementos[fIdx] = { ...g.elementos[fIdx], ...novoEl, id: elementoId }; achou = true; break; }
          }
          if (achou) break;
        }
        if (!achou) { erros = [{ onde: '', codigo: 'elemento_nao_encontrado', mensagem: 'elemento sumiu após aplicação' }]; continue; }
        const r = confere(mesclado, lerDado(pasta), pecaAtual.sistema);
        if (r.erros.length) { erros = r.erros; continue; }
        pecaNova = mesclado;
      } else {
        if (cand.dados === undefined && pecaAtual.dados) cand.dados = pecaAtual.dados;
        const r = confere(cand, lerDado(pasta), pecaAtual.sistema);
        if (r.erros.length) { erros = r.erros; continue; }
        pecaNova = cand;
      }
    }
    if (!pecaNova) recusa(422, `modelo não devolveu peça válida em ${tentativas} tentativa${tentativas === 1 ? '' : 's'}`, { erros, tentativas, pode_tentar_de_novo: true, confidencial });

    if (atual(pasta) !== vAtual) recusa(409, 'a peça mudou durante a revisão; abra a versão atual');
    const n = gravaVersao(pasta, pecaNova, 'pedido', { tentativas, elemento: elementoId || null });
    if (destino) grava(path.join(pasta, 'meta.json'), JSON.stringify({ ...meta, origem: { ...meta.origem, modelo: qual, destino } }, null, 2));
    evento(pasta, { tipo: 'pedido_edicao', texto, elemento: elementoId || null, modelo: qual, tentativas });
    registro({ acao: 'design.pedir', peca: id, versao: n, elemento: elementoId || null, modelo: qual, confidencial });
    return { id, versao: n, elemento: elementoId || null, peca: pecaNova };
  }

  return {
    motores: async () => modelos.nuvem?.catalogo ? modelos.nuvem.catalogo() : { opcoes: [] },
    sobre: () => ({ estado: estado(), sistemas: sistemas.listar(), modelos: { local: typeof modelos.local === 'function', nuvem: typeof modelos.nuvem === 'function' },
      exportar: { ...exportador.disponivel(), pptx: { ok: true } }, // .pptx é gerado localmente (sem Chrome): sempre disponível
      catalogo: { elementos: ELEMENTOS, graficos: GRAFICOS, formas: FORMAS, tipos: ['lamina'], quadro: QUADRO, limites: LIMITES }, voltas,
      logo: { cantos: CANTOS_LOGO, tamanhos: Object.keys(TAMANHOS_LOGO), bytes: MAX_LOGO_BYTES } }),
    sistemas: () => sistemas.listar(),
    pecas: () => (estado().ok ? fs.readdirSync(raiz).filter((d) => ID_PECA.test(d)).map(resumo).filter(Boolean).sort((a, b) => (a.atualizada_em < b.atualizada_em ? 1 : -1)) : []),
    peca: (id, n) => { const pasta = pastaDe(id), v = versao(pasta, n); return { ...resumo(id), versao_aberta: v.n, peca: v.peca }; },
    versoes: (id) => { const pasta = pastaDe(id); return eventos(pasta).filter((e) => e.tipo === 'versao').map((e) => ({ n: e.n, em: e.em, origem: e.origem, sha256: e.sha256 })); },
    diferenca: (id, a, b) => { const pasta = pastaDe(id), va = versao(pasta, a), vb = versao(pasta, b); return { id, a: va.n, b: vb.n, ...diferenca(va.peca, vb.peca) }; },
    html, gerar, salvar, exportar, arquivoExportado, pedir, definirLogo, ajustarLogo, removerLogo,
    // a marca só sobe: não há rota para tirar
    marcarConfidencial: (c = {}) => { exigeRaiz(); const pasta = pastaDe(c.id), arq = path.join(pasta, 'meta.json'), meta = lerJson(arq); if (!meta.confidencial) { grava(arq, `${JSON.stringify({ ...meta, confidencial: true }, null, 2)}\n`); evento(pasta, { tipo: 'confidencial' }); } return { id: c.id, confidencial: true }; },
    conferir: (peca) => { const r = validar(peca, { sistemas: sistemas.listar().filter((s) => s.disponivel).map((s) => s.id) }); return r; },
  };
}
