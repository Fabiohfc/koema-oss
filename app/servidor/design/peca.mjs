// Esquema da peça e conferência por código. A peça é DADO: catálogo fechado de 8 elementos, estilo só por nome de token,
// dado só por referência. Campo desconhecido reprova a peça inteira. Cada erro diz onde, por quê e o que é aceito, para o modelo corrigir.
import { validarCalculos, idsDeElementos } from './calculos.mjs';

export const FORMATO = 1;
export const QUADRO = Object.freeze({ largura: 1920, altura: 1080 });
export const TIPOS_PECA = Object.freeze(['lamina', 'deck', 'pagina', 'tela']);
export const ELEMENTOS = Object.freeze(['titulo', 'texto', 'numero', 'tabela', 'grafico', 'imagem', 'forma', 'grupo']);
export const GRAFICOS = Object.freeze(['barra', 'linha', 'cascata']);
export const FORMAS = Object.freeze(['regua', 'caixa']);
export const ALINHAMENTOS = Object.freeze(['esquerda', 'centro', 'direita']);
// Nomes de token: os mesmos em todo sistema de design; o valor é que muda. É esta lista que o modelo recebe.
export const TOKENS_TIPO = Object.freeze(['display', 'titulo', 'subtitulo', 'sobretitulo', 'corpo_grande', 'corpo', 'legenda', 'numero']);
export const TOKENS_COR = Object.freeze(['texto', 'texto_suave', 'acento', 'acento_forte', 'positivo', 'negativo', 'alerta', 'fundo', 'superficie', 'superficie_alt', 'linha', 'sobre_acento',
  'serie1', 'serie2', 'serie3', 'serie4', 'serie5', 'serie6']);
// p143 (correção): teto de peça por tipo. Lâmina mantém 200 kB (uma página só); deck sobe para 1.6 MB (até 96 páginas).
// `bytes` continua sendo o teto padrão (lâmina e validação genérica); `bytesDeck` é consultado pelas rotas HTTP que recebem deck inteiro.
export const LIMITES = Object.freeze({ bytes: 200e3, bytesDeck: 1.6e6, paginas: 96, elementos: 60, titulo: 200, texto: 2000, rotulo: 120, colunas: 12, linhas: 30, series: 6, pontos: 36, dados: 40, notas: 2000 });

const ID = /^[a-z][a-z0-9_-]{0,39}$/;
export const CHAVE_DADO = /^[a-z][a-z0-9_.-]{0,63}$/;
const ARQ_DADO = /^dados\/[A-Za-z0-9_.-]{1,80}\.json$/;
const CAMINHO_DADO = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){0,7}$/;
const ORIGEM_IMG = /^(biblioteca|referencia):[A-Za-z0-9_.-]{1,80}$/;
const LITERAL = /#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(|\d(px|pt|em|rem)\b|font-family|[;{}]/i;

const eObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const eRef = (v) => eObj(v) && 'dado' in v;

/** validar(peca, { tokens }) → { ok, erros: [{ onde, codigo, mensagem, aceita? }] }.
 *  `tokens` = { tipo: [nomes], cor: [nomes] } do sistema escolhido (padrão: a lista inteira). */
export function validar(peca, { tokens = { tipo: TOKENS_TIPO, cor: TOKENS_COR }, sistemas = null } = {}) {
  const erros = [], ids = new Set();
  const erro = (onde, codigo, mensagem, aceita) => { if (erros.length < 40) erros.push({ onde, codigo, mensagem, ...(aceita ? { aceita } : {}) }); };
  const fim = () => ({ ok: erros.length === 0, erros });

  if (!eObj(peca)) { erro('', 'nao_e_objeto', 'a peça tem de ser um objeto JSON'); return fim(); }
  const bytes = Buffer.byteLength(JSON.stringify(peca));
  const tetoBytes = peca.tipo === 'deck' ? LIMITES.bytesDeck : LIMITES.bytes;
  if (bytes > tetoBytes) { erro('', 'grande_demais', `a peça tem ${bytes} bytes; o teto é ${tetoBytes}. Tire elementos ou encurte textos`); return fim(); }

  const dados = eObj(peca.dados) ? peca.dados : {};
  const so = (o, onde, campos, obrig) => { // campos fechados
    for (const k of Object.keys(o)) if (!campos.includes(k)) erro(`${onde}.${k}`.replace(/^\./, ''), 'campo_desconhecido', `o campo "${k}" não existe aqui`, campos);
    for (const k of obrig) if (o[k] === undefined) erro(`${onde}.${k}`.replace(/^\./, ''), 'campo_faltando', `falta o campo obrigatório "${k}"`);
  };
  const txt = (max) => (v, onde) => { if (typeof v !== 'string' || !v.trim()) erro(onde, 'texto_invalido', 'tem de ser texto não vazio'); else if (v.length > max) erro(onde, 'texto_longo', `tem ${v.length} caracteres; o teto é ${max}`); };
  const token = (lista, que) => (v, onde) => {
    if (typeof v === 'string' && lista.includes(v)) return;
    const literal = typeof v === 'string' && LITERAL.test(v);
    erro(onde, 'estilo_nao_e_token', literal ? `"${v}" é valor literal; ${que} só entra por nome de token do sistema de design` : `"${String(v).slice(0, 40)}" não é token de ${que} deste sistema`, lista);
  };
  const tTipo = token(tokens.tipo, 'tipografia'), tCor = token(tokens.cor, 'cor');
  const um = (lista) => (v, onde) => { if (!lista.includes(v)) erro(onde, 'valor_fora_da_lista', `"${String(v).slice(0, 40)}" não é aceito`, lista); };
  const ref = (v, onde) => {
    if (Object.keys(v).length !== 1 || typeof v.dado !== 'string') return erro(onde, 'referencia_invalida', 'referência de dado é só { "dado": "<chave>" }');
    if (!Object.hasOwn(dados, v.dado)) erro(onde, 'dado_inexistente', `o dado "${v.dado.slice(0, 64)}" não está no catálogo desta peça`, Object.keys(dados));
  };
  const celula = (v, onde) => { if (typeof v === 'number' ? !Number.isFinite(v) : typeof v !== 'string' || v.length > LIMITES.rotulo) erro(onde, 'celula_invalida', `tem de ser número ou texto de até ${LIMITES.rotulo} caracteres`); };
  const valor = (v, onde) => (eRef(v) ? ref(v, onde) : celula(v, onde));
  const linhas = (v, onde) => {
    if (eRef(v)) return ref(v, onde);
    if (!Array.isArray(v) || !v.length || v.length > LIMITES.linhas) return erro(onde, 'tabela_invalida', `"linhas" é uma lista de 1 a ${LIMITES.linhas} linhas (ou uma referência de dado)`);
    v.forEach((l, i) => { if (!Array.isArray(l) || !l.length || l.length > LIMITES.colunas) erro(`${onde}[${i}]`, 'tabela_invalida', `cada linha é uma lista de 1 a ${LIMITES.colunas} células`); else l.forEach((c, j) => celula(c, `${onde}[${i}][${j}]`)); });
  };
  const colunas = (v, onde) => {
    if (!Array.isArray(v) || !v.length || v.length > LIMITES.colunas) return erro(onde, 'tabela_invalida', `"colunas" é uma lista de 1 a ${LIMITES.colunas}`);
    v.forEach((c, i) => { if (!eObj(c)) return erro(`${onde}[${i}]`, 'tabela_invalida', 'cada coluna é { "titulo", "alinhamento"? }'); so(c, `${onde}[${i}]`, ['titulo', 'alinhamento'], ['titulo']); if (c.titulo !== undefined) txt(LIMITES.rotulo)(c.titulo, `${onde}[${i}].titulo`); if (c.alinhamento !== undefined) um(ALINHAMENTOS)(c.alinhamento, `${onde}[${i}].alinhamento`); });
  };
  const serie = (v, onde) => {
    if (eRef(v)) return ref(v, onde);
    if (!eObj(v)) return erro(onde, 'grafico_invalido', '"dados" é { "categorias": [...], "series": [{ "nome", "valores": [...] }] } ou uma referência de dado');
    so(v, onde, ['categorias', 'series'], ['categorias', 'series']);
    const cat = Array.isArray(v.categorias) ? v.categorias : [];
    if (!cat.length || cat.length > LIMITES.pontos || cat.some((c) => typeof c !== 'string' || c.length > 40)) erro(`${onde}.categorias`, 'grafico_invalido', `de 1 a ${LIMITES.pontos} categorias, cada uma texto de até 40 caracteres`);
    if (!Array.isArray(v.series) || !v.series.length || v.series.length > LIMITES.series) return erro(`${onde}.series`, 'grafico_invalido', `de 1 a ${LIMITES.series} séries`);
    v.series.forEach((s, i) => {
      if (!eObj(s)) return erro(`${onde}.series[${i}]`, 'grafico_invalido', 'cada série é { "nome", "valores" }');
      so(s, `${onde}.series[${i}]`, ['nome', 'valores'], ['nome', 'valores']);
      if (s.nome !== undefined) txt(60)(s.nome, `${onde}.series[${i}].nome`);
      if (!Array.isArray(s.valores) || s.valores.length !== cat.length || s.valores.some((n) => typeof n !== 'number' || !Number.isFinite(n))) erro(`${onde}.series[${i}].valores`, 'grafico_invalido', `"valores" tem de ter ${cat.length} números (um por categoria)`);
    });
  };
  const inteiro = (v, onde) => { if (!Number.isInteger(v) || v < 0 || v >= LIMITES.linhas) erro(onde, 'valor_fora_da_lista', 'índice de linha, a partir de 0'); };
  const origem = (v, onde) => { if (typeof v !== 'string' || !ORIGEM_IMG.test(v)) erro(onde, 'imagem_invalida', 'imagem só por "biblioteca:<id>" ou "referencia:<nome>"; endereço de rede e caminho de arquivo não entram'); };

  // campo → conferência. `!` no nome = obrigatório.
  const COMUM = { id: null, tipo: null, caixa: null };
  const CAMPOS = {
    titulo: { 'texto!': txt(LIMITES.titulo), estilo: tTipo, cor: tCor, alinhamento: um(ALINHAMENTOS) },
    texto: { 'texto!': txt(LIMITES.texto), estilo: tTipo, cor: tCor, alinhamento: um(ALINHAMENTOS) },
    numero: { 'valor!': valor, rotulo: txt(LIMITES.rotulo), nota: txt(LIMITES.rotulo), cor: tCor, cor_nota: tCor, alinhamento: um(ALINHAMENTOS) },
    tabela: { 'colunas!': colunas, 'linhas!': linhas, destaque: inteiro },
    grafico: { 'forma!': um(GRAFICOS), 'dados!': serie, titulo: txt(LIMITES.rotulo), total: txt(40), cor: tCor },
    imagem: { 'origem!': origem, legenda: txt(LIMITES.rotulo) },
    forma: { 'forma!': um(FORMAS), cor: tCor, fundo: tCor },
    grupo: { 'elementos!': null, fundo: tCor, borda: tCor },
  };

  function elemento(e, onde, larg, alt, dentroDeGrupo) {
    if (!eObj(e)) return erro(onde, 'elemento_invalido', 'cada elemento é um objeto');
    if (!ELEMENTOS.includes(e.tipo)) return erro(`${onde}.tipo`, 'elemento_fora_do_catalogo', `"${String(e.tipo).slice(0, 40)}" não existe; o catálogo é fechado`, ELEMENTOS);
    if (e.tipo === 'grupo' && dentroDeGrupo) return erro(`${onde}.tipo`, 'grupo_dentro_de_grupo', 'grupo não entra dentro de grupo');
    const spec = { ...COMUM, ...CAMPOS[e.tipo] }, nomes = Object.keys(spec).map((k) => k.replace('!', ''));
    so(e, onde, nomes, ['id', 'caixa', ...Object.keys(spec).filter((k) => k.endsWith('!')).map((k) => k.slice(0, -1))]);
    if (e.id !== undefined) { if (typeof e.id !== 'string' || !ID.test(e.id)) erro(`${onde}.id`, 'id_invalido', 'id: letras minúsculas, números, _ e -, começando por letra, até 40'); else if (ids.has(e.id)) erro(`${onde}.id`, 'id_repetido', `o id "${e.id}" já foi usado`); else ids.add(e.id); }
    let cx = null;
    if (e.caixa !== undefined) {
      const c = e.caixa;
      if (!Array.isArray(c) || c.length !== 4 || c.some((n) => typeof n !== 'number' || !Number.isFinite(n))) erro(`${onde}.caixa`, 'caixa_invalida', 'caixa é [x, y, largura, altura] em unidades do quadro');
      else if (c[0] < 0 || c[1] < 0 || c[2] <= 0 || c[3] <= 0 || c[0] + c[2] > larg || c[1] + c[3] > alt) erro(`${onde}.caixa`, 'fora_do_quadro', `a caixa [${c.join(', ')}] sai da área de ${larg} × ${alt}${dentroDeGrupo ? ' do grupo (coordenadas do grupo são relativas a ele)' : ''}`);
      else cx = c;
    }
    for (const [k, fn] of Object.entries(spec)) { const nome = k.replace('!', ''); if (fn && e[nome] !== undefined) fn(e[nome], `${onde}.${nome}`); }
    if (e.tipo === 'grafico' && e.forma === 'cascata' && eObj(e.dados) && Array.isArray(e.dados.series) && e.dados.series.length !== 1) erro(`${onde}.dados.series`, 'grafico_invalido', 'cascata tem exatamente 1 série (as variações, na ordem)');
    if (e.tipo === 'grupo' && e.elementos !== undefined) {
      if (!Array.isArray(e.elementos) || !e.elementos.length) erro(`${onde}.elementos`, 'elemento_invalido', 'grupo tem pelo menos 1 elemento');
      else e.elementos.forEach((f, i) => elemento(f, `${onde}.elementos[${i}]`, cx ? cx[2] : larg, cx ? cx[3] : alt, true));
    }
  }

  so(peca, '', ['formato', 'tipo', 'nome', 'quadro', 'sistema', 'paginas', 'dados'], ['formato', 'tipo', 'quadro', 'sistema', 'paginas']);
  if (peca.formato !== undefined && peca.formato !== FORMATO) erro('formato', 'formato_invalido', `formato tem de ser ${FORMATO}`);
  if (peca.tipo !== undefined) um(TIPOS_PECA)(peca.tipo, 'tipo');
  if (peca.nome !== undefined) txt(80)(peca.nome, 'nome');
  if (peca.quadro !== undefined && (!eObj(peca.quadro) || peca.quadro.largura !== QUADRO.largura || peca.quadro.altura !== QUADRO.altura || Object.keys(peca.quadro).length !== 2))
    erro('quadro', 'quadro_invalido', `nesta versão o quadro é { "largura": ${QUADRO.largura}, "altura": ${QUADRO.altura} }`);
  if (peca.sistema !== undefined && (typeof peca.sistema !== 'string' || !ID.test(peca.sistema) || (sistemas && !sistemas.includes(peca.sistema)))) erro('sistema', 'sistema_invalido', 'sistema de design desconhecido', sistemas || undefined);
  if (peca.dados !== undefined) {
    if (!eObj(peca.dados) || Object.keys(peca.dados).length > LIMITES.dados) erro('dados', 'dados_invalidos', `"dados" é um objeto chave → { "arquivo", "caminho" }, com até ${LIMITES.dados} chaves`);
    else for (const [k, d] of Object.entries(peca.dados)) {
      const onde = `dados.${k}`;
      if (!CHAVE_DADO.test(k)) erro(onde, 'dados_invalidos', 'chave de dado: minúsculas, números, ponto, _ e -');
      if (!eObj(d)) { erro(onde, 'dados_invalidos', 'cada dado é { "arquivo": "dados/<nome>.json", "caminho": "a.b" }'); continue; }
      so(d, onde, ['arquivo', 'caminho'], ['arquivo', 'caminho']);
      if (d.arquivo !== undefined && (typeof d.arquivo !== 'string' || !ARQ_DADO.test(d.arquivo))) erro(`${onde}.arquivo`, 'dados_invalidos', 'arquivo de dado mora em "dados/<nome>.json", dentro da pasta da peça');
      if (d.caminho !== undefined && (typeof d.caminho !== 'string' || !CAMINHO_DADO.test(d.caminho))) erro(`${onde}.caminho`, 'dados_invalidos', 'caminho é nomes separados por ponto, ex.: "resumo.total"');
    }
  }
  if (peca.paginas !== undefined) {
    const max = peca.tipo === 'lamina' ? 1 : LIMITES.paginas;
    if (!Array.isArray(peca.paginas) || !peca.paginas.length) erro('paginas', 'paginas_invalidas', 'a peça tem pelo menos 1 página');
    else if (peca.paginas.length > max) erro('paginas', 'paginas_demais', peca.tipo === 'lamina' ? 'lâmina tem exatamente 1 página' : `o teto é ${max} páginas`);
    else peca.paginas.forEach((p, i) => {
      const onde = `paginas[${i}]`;
      if (!eObj(p)) return erro(onde, 'paginas_invalidas', 'cada página é um objeto');
      so(p, onde, ['id', 'titulo', 'fundo', 'elementos', 'notas', 'calculos'], ['id', 'elementos']);
      if (p.id !== undefined) { if (typeof p.id !== 'string' || !ID.test(p.id) || ids.has(p.id)) erro(`${onde}.id`, 'id_invalido', 'id de página inválido ou repetido'); else ids.add(p.id); }
      if (p.titulo !== undefined) txt(LIMITES.titulo)(p.titulo, `${onde}.titulo`);
      if (p.fundo !== undefined) tCor(p.fundo, `${onde}.fundo`);
      // Onda 31k (entrega 2): "notas" é proveniência (de onde veio cada número/afirmação tirada de arquivo) — metadado da página,
      // NUNCA desenhado pelo renderizador nem pelo exportador de .pptx. Texto livre, não é token nem referência de dado.
      if (p.notas !== undefined) txt(LIMITES.notas)(p.notas, `${onde}.notas`);
      if (p.elementos === undefined) return;
      if (!Array.isArray(p.elementos) || !p.elementos.length) return erro(`${onde}.elementos`, 'elemento_invalido', 'a página tem pelo menos 1 elemento');
      const total = p.elementos.reduce((n, e) => n + 1 + (Array.isArray(e?.elementos) ? e.elementos.length : 0), 0);
      if (total > LIMITES.elementos) return erro(`${onde}.elementos`, 'elementos_demais', `a página tem ${total} elementos; o teto é ${LIMITES.elementos}`);
      p.elementos.forEach((e, j) => elemento(e, `${onde}.elementos[${j}]`, QUADRO.largura, QUADRO.altura, false));
      // Validação opcional de cálculos declarados (retrocompatível: peças sem calculos seguem funcionando)
      if (p.calculos !== undefined) {
        const idsElementos = idsDeElementos(p);
        const errosCalc = validarCalculos(p.calculos, idsElementos);
        for (const ec of errosCalc) erro(`${onde}.${ec.onde}`, ec.codigo, ec.mensagem, ec.aceita);
      }
    });
  }
  return fim();
}

/** Todos os elementos, achatados, com o caminho (para diferença e para a tela). */
export function elementos(peca) {
  const out = [];
  for (const p of peca?.paginas || []) for (const e of p.elementos || []) { out.push({ pagina: p.id, grupo: null, e }); for (const f of e.tipo === 'grupo' ? e.elementos || [] : []) out.push({ pagina: p.id, grupo: e.id, e: f }); }
  return out;
}

/** Troca cada { dado } pelo valor lido do arquivo. `ler(arquivo)` devolve o JSON já aberto (ou lança). Devolve { peca, erros }.
 *  A forma do valor é conferida depois, validando a peça preenchida (número onde cabe número, série onde cabe série). */
export function preencher(peca, ler) {
  const erros = [], cache = new Map();
  const pega = (chave, onde) => {
    const d = peca.dados?.[chave];
    if (!d) { erros.push({ onde, codigo: 'dado_inexistente', mensagem: `o dado "${chave}" não está no catálogo desta peça` }); return ''; }
    try {
      if (!cache.has(d.arquivo)) cache.set(d.arquivo, ler(d.arquivo));
      const v = d.caminho.split('.').reduce((o, k) => (o != null && Object.hasOwn(Object(o), k) ? o[k] : undefined), cache.get(d.arquivo));
      if (v === undefined) throw new Error(`o caminho "${d.caminho}" não existe em ${d.arquivo}`);
      return v;
    } catch (e) { erros.push({ onde, codigo: 'dado_indisponivel', mensagem: `não disponível: ${e.code === 'ENOENT' ? `o arquivo ${d.arquivo} não existe na pasta da peça` : e.message}` }); return ''; }
  };
  const anda = (v, onde) => (eRef(v) ? pega(v.dado, onde) : Array.isArray(v) ? v.map((x, i) => anda(x, `${onde}[${i}]`)) : eObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, anda(x, onde ? `${onde}.${k}` : k)])) : v);
  const { dados: _d, ...resto } = peca;
  const cheia = anda(resto, '');
  if (!erros.length) erros.push(...validar(cheia).erros.map((e) => ({ ...e, codigo: `dado_${e.codigo}`, mensagem: `depois de preencher o dado: ${e.mensagem}` })));
  return { peca: cheia, erros };
}

// ---- Conferência visual programática (sem modelo) ---------------------------------------------------------------
// Verifica contraste, transbordo de texto e regras checáveis por código DEPOIS da validação de esquema.
// Erros usam o mesmo formato { onde, codigo, mensagem } para voltar ao modelo como correção.

export const TITULO_GENERICO_VISUAL = /^(contexto|o que mudou|pr[oó]ximos passos|resumo|introdu[cç][aã]o|conclus[aã]o|vis[aã]o geral|dashboard|relat[oó]rio|apresenta[cç][aã]o)$/i;

/** Luminância relativa (WCAG 2.x). Entrada: cor hex (#rgb, #rrggbb). */
function luminancia(hex) {
  const h = String(hex || '').replace(/^#/, '');
  if (h.length !== 3 && h.length !== 6) return null;
  const expand = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(expand.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste WCAG entre duas cores hex. Null se não conseguir parsear. */
export function contraste(a, b) {
  const la = luminancia(a), lb = luminancia(b);
  if (la === null || lb === null) return null;
  const claro = Math.max(la, lb), escuro = Math.min(la, lb);
  return (claro + 0.05) / (escuro + 0.05);
}

/** Resolve token de cor → hex usando o sistema de design. Se já for hex, devolve direto. */
function resolveCor(tokenOuHex, sis) {
  if (!tokenOuHex) return null;
  if (typeof tokenOuHex === 'string' && tokenOuHex.startsWith('#')) return tokenOuHex;
  return sis?.cor?.[tokenOuHex] ?? null;
}

/** Tamanho em px do token de tipo no sistema. Fallback conservador se não achar. */
function tamanhoTipo(token, sis) {
  return sis?.tipo?.[token]?.t ?? 24;
}

/** Tokens de tipo considerados "texto grande" para contraste (≥ 3:1 em vez de 4.5:1). */
const TIPOS_GRANDES = new Set(['display', 'titulo', 'numero']);

/** Conferência visual de uma peça já validada no esquema. Devolve { ok, erros }.
 *  `sis` = sistema de design resolvido (com .cor e .tipo). Sem ele, pula contraste/transbordo. */
export function conferirVisual(peca, sis) {
  const erros = [];
  const erro = (onde, codigo, mensagem) => { if (erros.length < 40) erros.push({ onde, codigo, mensagem }); };

  if (!peca?.paginas) return { ok: true, erros };

  const fundoPadrao = resolveCor('fundo', sis) || '#ffffff';
  // Formas sólidas pintadas antes do texto também são fundo (cartões). Usar
  // só o fundo da página produzia falsos erros de branco sobre branco.
  const fundoSob = (el, anteriores, padrao) => {
    const [x,y,w,h] = el.caixa || [];
    let fundo = padrao;
    for (const a of anteriores) {
      if (!(a.tipo === 'forma' && a.forma === 'caixa') && !(a.tipo === 'grupo' && a.fundo)) continue;
      const [ax,ay,aw,ah] = a.caixa || [];
      if (ax <= x && ay <= y && ax+aw >= x+w && ay+ah >= y+h)
        fundo = resolveCor(a.fundo || 'superficie', sis) || fundo;
    }
    return fundo;
  };

  for (const [pi, pg] of peca.paginas.entries()) {
    const prefixo = `paginas[${pi}]`;
    const fundoPagina = resolveCor(pg.fundo, sis) || fundoPadrao;

    // Regra de conteúdo: título genérico (reaproveita regex de gerar_deck.mjs + anti_cliche.md)
    const tituloPagina = (pg.titulo || '').trim();
    if (tituloPagina && TITULO_GENERICO_VISUAL.test(tituloPagina)) {
      erro(`${prefixo}.titulo`, 'titulo_generico', `o título "${tituloPagina}" é um rótulo genérico; use uma frase que afirme algo concreto`);
    }

    for (const [ei, el] of (pg.elementos || []).entries()) {
      const onde = `${prefixo}.elementos[${ei}]`;
      const elementosParaChecar = el.tipo === 'grupo' ? (el.elementos || []) : [el];
      const fundoAtras = fundoSob(el, pg.elementos.slice(0, ei), fundoPagina);
      const fundoGrupo = el.tipo === 'grupo' ? (resolveCor(el.fundo, sis) || fundoAtras) : fundoAtras;

      for (const [fi, fel] of elementosParaChecar.entries()) {
        const subOnde = el.tipo === 'grupo' ? `${onde}.elementos[${fi}]` : onde;
        const fundoEfetivo = el.tipo === 'grupo' ? fundoSob(fel, el.elementos.slice(0, fi), fundoGrupo) : fundoAtras;

        // (a) Contraste texto/fundo para elementos com texto
        if (['titulo', 'texto', 'numero'].includes(fel.tipo)) {
          const tokenCor = fel.cor || (fel.tipo === 'numero' ? 'acento_forte' : 'texto');
          const corTexto = resolveCor(tokenCor, sis);
          if (corTexto && fundoEfetivo) {
            const razao = contraste(corTexto, fundoEfetivo);
            const eGrande = TIPOS_GRANDES.has(fel.estilo || (fel.tipo === 'numero' ? 'numero' : ''));
            const minimo = eGrande ? 3.0 : 4.5;
            if (razao !== null && razao < minimo) {
              erro(`${subOnde}.cor`, 'contraste_baixo',
                `contraste ${razao.toFixed(1)}:1 entre "${tokenCor}" e o fundo; mínimo ${minimo}:1 para ${eGrande ? 'texto grande' : 'texto normal'} (WCAG AA)`);
            }
          }
        }

        // (b) Transbordo estimado de texto (usa fator 0.6 × tamanho da fonte, igual a render.mjs:cabeNumero)
        if (['titulo', 'texto'].includes(fel.tipo) && fel.caixa && sis) {
          const [, , w, h] = fel.caixa;
          const tokenEstilo = fel.estilo || (fel.tipo === 'titulo' ? 'titulo' : 'corpo');
          const fs = tamanhoTipo(tokenEstilo, sis);
          const charWidth = fs * 0.6;
          const texto = fel.texto || '';
          const linhasTexto = texto.split('\n');
          const maxCharsPorLinha = Math.floor(w / charWidth);
          const lineHeight = fs * (sis?.tipo?.[tokenEstilo]?.a || 1.4);
          const linhasQueCabem = Math.floor(h / lineHeight);
          const totalLinhasEstimado = linhasTexto.reduce((acc, l) => acc + Math.max(1, Math.ceil(l.length / Math.max(maxCharsPorLinha, 1))), 0);
          // Só reporta quando o texto realmente não cabe verticalmente. Linhas individuais longas
          // que o renderizador quebra com text-wrap:balance/pretty NÃO são erro — o total de linhas
          // estimadas (com wrap) é que importa.
          if (totalLinhasEstimado > linhasQueCabem && linhasQueCabem > 0) {
            erro(`${subOnde}.caixa`, 'texto_transborda',
              `texto estimado em ~${totalLinhasEstimado} linhas mas a caixa comporta ~${linhasQueCabem}; aumente a caixa ou reduza o texto`);
          }
        }

        // (c) Título de elemento genérico (anti-clichê: título de seção sem conteúdo)
        if (fel.tipo === 'titulo' && fel.texto && TITULO_GENERICO_VISUAL.test(fel.texto.trim())) {
          erro(`${subOnde}.texto`, 'titulo_generico', `"${fel.texto.trim()}" é rótulo genérico; substitua por uma afirmação concreta`);
        }
      }
    }
  }
  return { ok: erros.length === 0, erros };
}

/** Diferença por elemento entre duas versões: acrescentados, tirados e alterados (com o campo que mudou). */
export function diferenca(a, b) {
  const mapa = (p) => new Map(elementos(p).map((x) => [x.e.id, x])), A = mapa(a), B = mapa(b), igual = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const sem = (e) => { const { elementos: _f, ...r } = e; return r; };
  const alterados = [];
  for (const [id, x] of B) {
    const y = A.get(id); if (!y) continue;
    const ea = sem(y.e), eb = sem(x.e), campos = [...new Set([...Object.keys(ea), ...Object.keys(eb)])].filter((k) => !igual(ea[k], eb[k])).map((k) => ({ campo: k, de: ea[k] ?? null, para: eb[k] ?? null }));
    if (y.pagina !== x.pagina || y.grupo !== x.grupo) campos.push({ campo: 'lugar', de: [y.pagina, y.grupo].filter(Boolean).join('/'), para: [x.pagina, x.grupo].filter(Boolean).join('/') });
    if (campos.length) alterados.push({ id, tipo: x.e.tipo, campos });
  }
  const peca = ['tipo', 'nome', 'sistema', 'dados'].filter((k) => !igual(a?.[k], b?.[k])).map((k) => ({ campo: k, de: a?.[k] ?? null, para: b?.[k] ?? null }));
  if ((a?.paginas || []).length !== (b?.paginas || []).length) peca.push({ campo: 'paginas', de: (a?.paginas || []).length, para: (b?.paginas || []).length });
  // onda 19a: deck reordenado ou página renomeada não é "igual" (antes o salvar descartava a troca de ordem dos slides)
  else { const pg = (p) => (p?.paginas || []).map((x) => ({ id: x.id, titulo: x.titulo ?? null, fundo: x.fundo ?? null })); if (!igual(pg(a), pg(b))) peca.push({ campo: 'paginas', de: pg(a).map((x) => x.id), para: pg(b).map((x) => x.id) }); }
  const lista = (M, N) => [...M].filter(([id]) => !N.has(id)).map(([id, x]) => ({ id, tipo: x.e.tipo, pagina: x.pagina }));
  const r = { acrescentados: lista(B, A), tirados: lista(A, B), alterados, peca };
  return { ...r, igual: !r.acrescentados.length && !r.tirados.length && !alterados.length && !peca.length };
}
