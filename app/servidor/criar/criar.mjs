// Onda 19a · Criar: os 4 módulos que eram "Em breve" (Deck, Design system, Quadro, Animação) e o guia do topo.
// Tudo mora na mesma pasta das lâminas (raiz do Design, ~/Koema-area/design ou <dados>/Koema-area/design no ensaio):
//   deck      → peça do próprio Design (tipo "deck"), mesma pasta/versões/exportação das lâminas: <raiz>/<aaaa-mm-dd>-<nome>/
//   sistema   → <raiz>/_sistemas/<id>/{ sistema.json, tokens.css, criar.json, logo.* } (o Design já lê esta pasta: vira tema de lâmina/deck)
//   quadro    → <raiz>/_criar/<id>/{ projeto.json, exportado/ }
//   animação  → <raiz>/_criar/<id>/{ projeto.json, exportado/ }
// O conteúdo exportado (SVG/HTML/PNG) é gerado pela tela; aqui só se confere e grava dentro da pasta do projeto.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { recusa as recusaPadrao } from '../onda2/comum.mjs';
import { TOKENS_COR, TOKENS_TIPO } from '../design/peca.mjs';
import { KOEMA } from '../design/sistemas.mjs';
import { MODELO_COMFY, pngComfyValido, QUADRO_COMFY, TETO_PNG_COMFY } from './comfy-local.mjs';

export const TIPOS = Object.freeze(['quadro', 'animacao', 'roteiro']);
export const FORMATOS_EXPORT = Object.freeze({ quadro: ['svg', 'png'], animacao: ['svg', 'html'] });
export const LIMITES = Object.freeze({ projeto: 300e3, exportado: 380e3, logo: 200e3, nome: 120, notas: 300, ligacoes: 600, elementos: 40, quadros: 40 });
const ID_PROJ = /^(quadro|animacao|roteiro)-\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/;
const ID_SIS = /^[a-z][a-z0-9_-]{0,39}$/;
const HEX = /^#[0-9a-f]{6}$/i;
const FONTE = /^[\w\s",.-]{1,80}$/;
const LOGO = { png: [0x89, 0x50, 0x4e, 0x47], jpg: [0xff, 0xd8, 0xff], webp: [0x52, 0x49, 0x46, 0x46] };
const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', html: 'text/html' };
const VERSAO_PORTATIL = 1;

const tenta = (fn, alt) => { try { return fn(); } catch { return alt; } };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const grava = (arq, texto) => { const t = `${arq}.tmp`; fs.writeFileSync(t, texto, { mode: 0o600 }); fs.renameSync(t, arq); };
const lerJson = (arq) => JSON.parse(fs.readFileSync(arq, 'utf8'));
// o mesmo slug do Design (design.mjs): o id do deck tem de passar no padrão de peça de lá
export const slug = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'peca';
const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function criarCriar({ raiz, conferir = () => ({ ok: true, erros: [] }), recusa = recusaPadrao, agora = Date.now, registro = () => {}, intencao = null, comfy = null } = {}) {
  const base = () => { const r = typeof raiz === 'function' ? raiz() : raiz; if (!r) recusa(503, 'não disponível: a pasta de criações não existe nesta instância'); return r; };
  const dia = () => { const d = new Date(agora()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const iso = () => new Date(agora()).toISOString();
  const nomeDe = (v, padrao) => { const n = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''; if (n.length > LIMITES.nome) recusa(400, `nome com até ${LIMITES.nome} caracteres`); return n || padrao; };
  const livre = (pasta, b) => { let id = b; for (let i = 2; fs.existsSync(path.join(pasta, id)); i++) id = `${b}-${i}`; return id; };
  const pastaProj = (id) => { if (typeof id !== 'string' || !ID_PROJ.test(id)) recusa(400, 'id de projeto inválido'); const p = path.join(base(), '_criar', id); if (!fs.existsSync(path.join(p, 'projeto.json'))) recusa(404, 'projeto não existe'); return p; };
  const pastaSis = (id) => { if (typeof id !== 'string' || !ID_SIS.test(id) || id === KOEMA.id) recusa(400, 'id de sistema inválido'); const p = path.join(base(), '_sistemas', id); if (!fs.existsSync(path.join(p, 'criar.json'))) recusa(404, 'sistema não existe ou não foi criado aqui'); return p; };

  /** Conferência estrutural do conteúdo de cada tipo: só o que a tela desenha; campo a mais é aceito, tamanho não. */
  function confereDados(tipo, d) {
    if (!obj(d)) recusa(400, 'dados do projeto têm de ser um objeto');
    if (Buffer.byteLength(JSON.stringify(d)) > LIMITES.projeto) recusa(413, `projeto grande demais (teto ${LIMITES.projeto / 1000} kB)`);
    const num = (v) => typeof v === 'number' && Number.isFinite(v);
    if (tipo === 'quadro') {
      const notas = d.notas ?? [], ligacoes = d.ligacoes ?? [];
      if (!Array.isArray(notas) || notas.length > LIMITES.notas) recusa(400, `"notas" é uma lista de até ${LIMITES.notas}`);
      if (!Array.isArray(ligacoes) || ligacoes.length > LIMITES.ligacoes) recusa(400, `"ligacoes" é uma lista de até ${LIMITES.ligacoes}`);
      const ids = new Set();
      for (const n of notas) { if (!obj(n) || typeof n.id !== 'string' || !num(n.x) || !num(n.y) || typeof n.texto !== 'string' || n.texto.length > 2000) recusa(400, 'cada nota tem id, x, y e texto (até 2000 caracteres)'); ids.add(n.id); }
      for (const l of ligacoes) if (!obj(l) || !ids.has(l.de) || !ids.has(l.para)) recusa(400, 'cada ligação liga duas notas que existem ("de" e "para")');
    } else {
      const els = d.elementos ?? [];
      if (!num(d.duracao) || d.duracao <= 0 || d.duracao > 60) recusa(400, '"duracao" em segundos, de 0 a 60');
      if (!Array.isArray(els) || els.length > LIMITES.elementos) recusa(400, `"elementos" é uma lista de até ${LIMITES.elementos}`);
      for (const e of els) {
        if (!obj(e) || typeof e.id !== 'string' || typeof e.texto !== 'string' || e.texto.length > 300 || !Array.isArray(e.quadros) || !e.quadros.length || e.quadros.length > LIMITES.quadros) recusa(400, 'cada elemento tem id, texto (até 300) e de 1 a 40 quadros-chave');
        for (const q of e.quadros) if (!obj(q) || ![q.t, q.x, q.y, q.escala, q.opacidade].every(num) || q.t < 0 || q.t > d.duracao || q.opacidade < 0 || q.opacidade > 1) recusa(400, 'quadro-chave: t (dentro da duração), x, y, escala e opacidade (0 a 1)');
      }
    }
  }

  const NOS_ROTEIRO = Object.freeze({ ideia: null, composicao: 'ideia', entrega: 'composicao' });
  const ehRoteiro = id => typeof id === 'string' && id.startsWith('roteiro-');
  const camposExatos = (v, nomes) => obj(v) && Object.keys(v).length === nomes.length && nomes.every(n => Object.hasOwn(v, n));
  function confereRoteiro(dados) {
    if (!camposExatos(dados, ['nos', 'ligacoes']) || !Array.isArray(dados.nos) || !Array.isArray(dados.ligacoes) ||
      dados.nos.length > 24 || dados.ligacoes.length > 24) recusa(400, 'roteiro: até 24 nós e 24 ligações');
    const nos = new Map(), entradas = new Set();
    for (const n of dados.nos) {
      if (!camposExatos(n, ['id', 'tipo', 'texto']) || typeof n.id !== 'string' || !/^n_[a-f0-9]{16}$/.test(n.id) ||
        nos.has(n.id) || typeof n.tipo !== 'string' || !Object.hasOwn(NOS_ROTEIRO, n.tipo) ||
        typeof n.texto !== 'string' || n.texto.length > 600) recusa(400, 'nó de roteiro inválido ou duplicado');
      nos.set(n.id, n.tipo);
    }
    for (const l of dados.ligacoes) {
      if (!camposExatos(l, ['de', 'para']) || !nos.has(l.de) || !nos.has(l.para) || entradas.has(l.para) ||
        NOS_ROTEIRO[nos.get(l.para)] !== nos.get(l.de)) recusa(400, 'ligação de roteiro inválida ou entrada duplicada');
      entradas.add(l.para);
    }
  }
  function tipoLocal(arq, diretorio) {
    const st = fs.lstatSync(arq, { throwIfNoEntry: false });
    if (!st) recusa(404, 'roteiro não existe');
    if (diretorio ? !st.isDirectory() : !st.isFile()) recusa(409, 'local de roteiro indisponível');
  }
  function pastaRoteiro(id) {
    if (!ehRoteiro(id) || id.length > 100 || !ID_PROJ.test(id)) recusa(400, 'id de roteiro inválido');
    const pai = path.join(base(), '_criar'), pasta = path.join(pai, id);
    tipoLocal(pai, true); tipoLocal(pasta, true);
    return pasta;
  }
  function roteiro(id) {
    const arq = path.join(pastaRoteiro(id), 'projeto.json');
    tipoLocal(arq, false);
    const fd = fs.openSync(arq, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile() || st.size > LIMITES.projeto) recusa(409, 'roteiro indisponível');
      const bytes = fs.readFileSync(fd);
      const d = tenta(() => JSON.parse(bytes), null);
      if (!camposExatos(d, ['id', 'tipo', 'nome', 'criada_em', 'atualizada_em', 'dados']) || d.id !== id || d.tipo !== 'roteiro' ||
        ![d.nome, d.criada_em, d.atualizada_em].every(v => typeof v === 'string')) recusa(409, 'roteiro indisponível');
      confereRoteiro(d.dados);
      return { ...d, revisao: sha(bytes) };
    } finally { fs.closeSync(fd); }
  }
  function salvarRoteiro(c) {
    if (Object.keys(c).some(k => !['id','tipo','nome','dados','revisao'].includes(k))) recusa(400, 'campo não reconhecido no roteiro');
    confereRoteiro(c.dados);
    const nome = nomeDe(c.nome, '');
    if (!nome) recusa(400, 'dê um nome ao roteiro');
    let id = c.id, pasta, criada = iso();
    if (id !== undefined) {
      const atual = roteiro(id);
      if (atual.revisao !== c.revisao) recusa(409, 'o roteiro mudou: reabra antes de tentar salvar');
      pasta = pastaRoteiro(id);
      criada = atual.criada_em;
    } else {
      if (c.revisao !== undefined) recusa(400, 'roteiro novo ainda não tem revisão');
      const pai = path.join(base(), '_criar');
      fs.mkdirSync(pai, { recursive: true, mode: 0o700 });
      tipoLocal(pai, true);
      id = livre(pai, 'roteiro-' + dia() + '-' + slug(nome));
      pasta = path.join(pai, id);
      fs.mkdirSync(pasta, { mode: 0o700 });
    }
    const doc = { id, tipo: 'roteiro', nome, criada_em: criada, atualizada_em: iso(), dados: c.dados };
    const texto = JSON.stringify(doc, null, 1) + '\n';
    const temporario = path.join(pasta, '.roteiro-' + crypto.randomBytes(8).toString('hex'));
    fs.writeFileSync(temporario, texto, { flag: 'wx', mode: 0o600 });
    try { fs.renameSync(temporario, path.join(pasta, 'projeto.json')); }
    finally { fs.rmSync(temporario, { force: true }); }
    registro({ acao: 'criar.salvar', tipo: 'roteiro', projeto: id });
    return { id, tipo: doc.tipo, nome, atualizada_em: doc.atualizada_em, revisao: sha(texto) };
  }

  const previaRoteiro = id => path.join(pastaRoteiro(id), 'ultima-imagem.json');
  const tetoPrevia = 4 * Math.ceil(TETO_PNG_COMFY / 3) + 1024;
  function imagemRoteiro(id) {
    roteiro(id);
    const arq = previaRoteiro(id), st = fs.lstatSync(arq, { throwIfNoEntry: false });
    if (!st) return { imagem: null };
    if (!st.isFile() || st.size > tetoPrevia) recusa(409, 'Prévia local indisponível.');
    let p;
    try {
      const fd = fs.openSync(arq, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      try {
        const stat = fs.fstatSync(fd), buf = Buffer.alloc(tetoPrevia + 1);
        if (!stat.isFile() || stat.size > tetoPrevia) recusa(409, 'Prévia local indisponível.');
        let n = 0, leu;
        while (n < buf.length && (leu = fs.readSync(fd, buf, n, buf.length - n, null))) n += leu;
        if (n > tetoPrevia) recusa(409, 'Prévia local indisponível.');
        p = JSON.parse(buf.subarray(0, n).toString('utf8'));
      } finally { fs.closeSync(fd); }
    } catch { recusa(409, 'Prévia local indisponível.'); }
    if (!camposExatos(p, ['revisao', 'composicao', 'modelo', 'seed', 'largura', 'altura', 'sha256', 'png']) ||
      !/^[a-f0-9]{64}$/.test(p.revisao) || !/^n_[a-f0-9]{16}$/.test(p.composicao) ||
      p.modelo !== MODELO_COMFY || !Number.isInteger(p.seed) || p.seed < 0 || p.seed >= 2 ** 32 ||
      p.largura !== QUADRO_COMFY || p.altura !== QUADRO_COMFY || typeof p.png !== 'string') recusa(409, 'Prévia local indisponível.');
    const png = Buffer.from(p.png, 'base64');
    if (png.toString('base64') !== p.png || !pngComfyValido(png) || sha(png) !== p.sha256) recusa(409, 'Prévia local indisponível.');
    return { imagem: p };
  }

  let gerandoRoteiro = false;
  async function gerarImagemRoteiro(c) {
    if (!camposExatos(c, ['id', 'revisao', 'composicao']) || typeof c.revisao !== 'string' ||
      !/^[a-f0-9]{64}$/.test(c.revisao) || typeof c.composicao !== 'string') recusa(400, 'Escolha uma composição de um roteiro salvo.');
    const doc = roteiro(c.id);
    if (doc.revisao !== c.revisao) recusa(409, 'O roteiro mudou. Reabra e confira antes de gerar.');
    const composicao = doc.dados.nos.find(n => n.id === c.composicao && n.tipo === 'composicao');
    const ligacao = doc.dados.ligacoes.find(l => l.para === c.composicao);
    const ideia = doc.dados.nos.find(n => n.id === ligacao?.de && n.tipo === 'ideia');
    const textoParaClip = [ideia?.texto, composicao?.texto].filter(Boolean).join(' ').replace(/\s+/gu, ' ').trim();
    if (!ideia || !composicao || !textoParaClip) recusa(400, 'Escolha uma composição ligada a uma ideia e escreva uma anotação.');
    if (!comfy) recusa(503, 'ComfyUI local indisponível.');
    if (gerandoRoteiro) recusa(409, 'Já há uma geração de roteiro em andamento.');
    gerandoRoteiro = true;
    try {
      const { png, seed } = await comfy(textoParaClip);
      if (roteiro(c.id).revisao !== c.revisao) recusa(409, 'O roteiro mudou durante a geração. A prévia anterior foi preservada.');
      const arq = previaRoteiro(c.id), st = fs.lstatSync(arq, { throwIfNoEntry: false });
      if (st && !st.isFile()) recusa(409, 'Prévia local indisponível.');
      const imagem = { revisao: c.revisao, composicao: c.composicao, modelo: MODELO_COMFY, seed,
        largura: QUADRO_COMFY, altura: QUADRO_COMFY, sha256: sha(png), png: png.toString('base64') };
      const tmp = path.join(path.dirname(arq), '.imagem-' + crypto.randomBytes(8).toString('hex'));
      const fd = fs.openSync(tmp, 'wx', 0o600);
      try {
        try { fs.writeFileSync(fd, JSON.stringify(imagem) + '\n'); }
        finally { fs.closeSync(fd); }
        fs.renameSync(tmp, arq);
      } finally { fs.rmSync(tmp, { force: true }); }
      tenta(() => registro({ acao: 'criar.roteiro.imagem', projeto: c.id }), null);
      return { imagem };
    } finally { gerandoRoteiro = false; }
  }

  const resumoProj = (id) => { const p = tenta(() => ehRoteiro(id) ? roteiro(id) : lerJson(path.join(base(), '_criar', id, 'projeto.json')), null); return p && { id, tipo: p.tipo, nome: p.nome, criada_em: p.criada_em, atualizada_em: p.atualizada_em }; };
  const resumoSis = (id) => { const s = tenta(() => lerJson(path.join(base(), '_sistemas', id, 'criar.json')), null); return s && { id, tipo: 'sistema', nome: s.nome, criada_em: s.criada_em, atualizada_em: s.atualizada_em }; };
  const listaDir = (p) => tenta(() => fs.readdirSync(p), []);

  function projetos() {
    const r = typeof raiz === 'function' ? raiz() : raiz; if (!r) return [];
    return [...listaDir(path.join(r, '_criar')).filter((d) => ID_PROJ.test(d)).map(resumoProj), ...listaDir(path.join(r, '_sistemas')).filter((d) => ID_SIS.test(d)).map(resumoSis)]
      .filter(Boolean).sort((a, b) => (a.atualizada_em < b.atualizada_em ? 1 : -1));
  }

  function projeto(id) { if (ehRoteiro(id)) return roteiro(id); const p = pastaProj(id); return lerJson(path.join(p, 'projeto.json')); }

  function salvar(c = {}) {
    if (!TIPOS.includes(c.tipo)) recusa(400, 'tipo de projeto não aceito', { aceita: TIPOS });
    if (c.tipo === 'roteiro') return salvarRoteiro(c);
    if (ehRoteiro(c.id)) recusa(409, 'o projeto é de outro tipo');
    confereDados(c.tipo, c.dados);
    const nome = nomeDe(c.nome, c.tipo === 'quadro' ? 'Quadro sem nome' : 'Animação sem nome');
    let id = c.id, criada = iso();
    if (id) { const p = pastaProj(id), atual = lerJson(path.join(p, 'projeto.json')); if (atual.tipo !== c.tipo) recusa(409, 'o projeto é de outro tipo'); criada = atual.criada_em; }
    else { const pai = path.join(base(), '_criar'); fs.mkdirSync(pai, { recursive: true, mode: 0o700 }); id = livre(pai, `${c.tipo}-${dia()}-${slug(nome)}`); fs.mkdirSync(path.join(pai, id), { mode: 0o700 }); }
    const doc = { id, tipo: c.tipo, nome, criada_em: criada, atualizada_em: iso(), dados: c.dados };
    grava(path.join(base(), '_criar', id, 'projeto.json'), `${JSON.stringify(doc, null, 1)}\n`);
    registro({ acao: 'criar.salvar', tipo: c.tipo, projeto: id });
    return { id, tipo: c.tipo, nome, atualizada_em: doc.atualizada_em };
  }

  /** O arquivo vem pronto da tela; aqui confere tipo, tamanho e assinatura e grava em <projeto>/exportado/. */
  function exportar(c = {}) {
    if (ehRoteiro(c.id)) { roteiro(c.id); recusa(400, 'roteiro não oferece exportação'); }
    const p = pastaProj(c.id), proj = lerJson(path.join(p, 'projeto.json'));
    if (!FORMATOS_EXPORT[proj.tipo].includes(c.formato)) recusa(400, 'formato de exportação não aceito para este tipo', { aceita: FORMATOS_EXPORT[proj.tipo] });
    let buf;
    if (c.formato === 'png') {
      buf = typeof c.base64 === 'string' ? Buffer.from(c.base64, 'base64') : Buffer.alloc(0);
      if (!LOGO.png.every((b, i) => buf[i] === b)) recusa(400, 'o conteúdo não é um PNG');
    } else {
      const t = typeof c.conteudo === 'string' ? c.conteudo : '';
      if (c.formato === 'svg' && !/^<svg[\s>]/.test(t.trimStart())) recusa(400, 'o conteúdo não é um SVG');
      if (c.formato === 'html' && !/^<!doctype html>/i.test(t.trimStart())) recusa(400, 'o conteúdo não é um HTML');
      buf = Buffer.from(t);
    }
    if (!buf.length || buf.length > LIMITES.exportado) recusa(413, `arquivo vazio ou maior que ${LIMITES.exportado / 1000} kB`);
    const nome = `${slug(proj.nome)}-${new Date(agora()).toISOString().replace(/[-:]/g, '').slice(0, 15)}.${c.formato}`, destino = path.join(p, 'exportado', nome);
    fs.mkdirSync(path.dirname(destino), { recursive: true, mode: 0o700 });
    fs.writeFileSync(destino, buf, { mode: 0o600 });
    registro({ acao: 'criar.exportar', projeto: c.id, formato: c.formato });
    return { id: c.id, formato: c.formato, arquivo: destino, nome, bytes: buf.length, sha256: sha(buf) };
  }

  function sistema(id) {
    const p = pastaSis(id), def = lerJson(path.join(p, 'criar.json'));
    const logo = def.logo && tenta(() => `data:${MIME[def.logo.split('.').pop()]};base64,${fs.readFileSync(path.join(p, def.logo)).toString('base64')}`, null);
    return { ...def, id, logo: logo || null };
  }

  /** Design system: grava os 3 arquivos que o Design já sabe ler (sistema.json + tokens.css) e o rascunho editável (criar.json). */
  function salvarSistema(c = {}) {
    const nome = nomeDe(c.nome, ''); if (!nome) recusa(400, 'dê um nome ao sistema');
    const cores = obj(c.cores) ? c.cores : {}, cor = {};
    for (const t of TOKENS_COR) { const v = cores[t] ?? KOEMA.cor[t]; if (typeof v !== 'string' || !HEX.test(v)) recusa(400, `cor "${t}" tem de ser #rrggbb`); cor[t] = v.toLowerCase(); }
    const fonte = typeof c.fonte === 'string' && c.fonte.trim() ? c.fonte.trim() : 'Inter';
    if (!FONTE.test(fonte)) recusa(400, 'fonte: só o nome (letras, números, espaço, vírgula, aspas, ponto e hífen)');
    let fonteTitulos = null;
    if (c.fonteTitulos !== undefined && c.fonteTitulos !== null) {
      const ft = typeof c.fonteTitulos === 'string' ? c.fonteTitulos.trim() : '';
      if (ft) { if (!FONTE.test(ft)) recusa(400, 'fonteTitulos: só o nome (letras, números, espaço, vírgula, aspas, ponto e hífen)'); fonteTitulos = ft; }
    }
    const raio = Number(c.raio ?? 8); if (!Number.isFinite(raio) || raio < 0 || raio > 40) recusa(400, 'raio de 0 a 40 px');
    const tamanhos = {};
    for (const [t, v] of Object.entries(obj(c.tamanhos) ? c.tamanhos : {})) { if (!TOKENS_TIPO.includes(t)) recusa(400, `tamanho "${t}" não existe`, { aceita: TOKENS_TIPO }); const n = Number(v); if (!Number.isFinite(n) || n < 10 || n > 200) recusa(400, `tamanho "${t}" de 10 a 200`); tamanhos[t] = Math.round(n); }
    let logo = null;
    if (obj(c.logo) && typeof c.logo.base64 === 'string') {
      const buf = Buffer.from(c.logo.base64, 'base64'), ext = Object.keys(LOGO).find((k) => LOGO[k].every((b, i) => buf[i] === b) && (k !== 'webp' || buf.subarray(8, 12).toString() === 'WEBP'));
      if (!ext) recusa(400, 'logo: envie PNG, JPG ou WebP');
      if (buf.length > LIMITES.logo) recusa(413, `logo com até ${LIMITES.logo / 1000} kB`);
      logo = { ext, buf };
    }
    const pai = path.join(base(), '_sistemas');
    let id = c.id, criada = iso(), anterior = null;
    if (id) { const p = pastaSis(id); anterior = lerJson(path.join(p, 'criar.json')); criada = anterior.criada_em; }
    else { fs.mkdirSync(pai, { recursive: true, mode: 0o700 }); const b = slug(nome).replace(/^[^a-z]+/, '') || 'marca'; id = livre(pai, b === KOEMA.id ? 'koema-marca' : b); fs.mkdirSync(path.join(pai, id), { mode: 0o700 }); }
    const p = path.join(pai, id);
    let arqLogo = c.logo === null ? null : anterior?.logo || null;
    if (logo) { for (const e of Object.keys(LOGO)) fs.rmSync(path.join(p, `logo.${e}`), { force: true }); arqLogo = `logo.${logo.ext}`; fs.writeFileSync(path.join(p, arqLogo), logo.buf, { mode: 0o600 }); }
    if (c.logo === null) for (const e of Object.keys(LOGO)) fs.rmSync(path.join(p, `logo.${e}`), { force: true });
    const css = `:root {\n${TOKENS_COR.map((t) => `  --c-${t.replace(/_/g, '-')}: ${cor[t]};`).join('\n')}\n  --fonte: ${fonte}, "Noto Sans", "Liberation Sans", Arial, sans-serif;${fonteTitulos ? `\n  --fonte-titulos: ${fonteTitulos}, "Noto Sans", "Liberation Sans", Arial, sans-serif;` : ''}\n  --raio: ${raio}px;\n}\n`;
    grava(path.join(p, 'tokens.css'), css);
    grava(path.join(p, 'sistema.json'), `${JSON.stringify({ nome, tokens_css: 'tokens.css', fonte_var: '--fonte', ...(fonteTitulos ? { fonte_titulos_var: '--fonte-titulos' } : {}), raio_var: '--raio',
      cor: Object.fromEntries(TOKENS_COR.map((t) => [t, `--c-${t.replace(/_/g, '-')}`])), tipo: Object.fromEntries(Object.entries(tamanhos).map(([t, n]) => [t, { t: n }])) }, null, 2)}\n`);
    const def = { nome, cores: cor, fonte, ...(fonteTitulos ? { fonteTitulos } : {}), raio, tamanhos, logo: arqLogo, criada_em: criada, atualizada_em: iso() };
    grava(path.join(p, 'criar.json'), `${JSON.stringify(def, null, 2)}\n`);
    registro({ acao: 'criar.sistema', sistema: id });
    return { id, nome, atualizada_em: def.atualizada_em };
  }

  /** Deck: a peça (tipo "deck") vem montada pela tela, slide a slide; a conferência é a do Design. Grava no formato das lâminas. */
  function novoDeck(c = {}) {
    const peca = c.peca;
    if (!obj(peca) || peca.tipo !== 'deck') recusa(400, 'a peça do deck tem de ter tipo "deck"');
    const v = conferir(peca); if (!v.ok) recusa(422, 'o deck não passou na conferência; nada foi gravado', { erros: v.erros });
    const nome = nomeDe(peca.nome, 'Deck sem nome'), r = base();
    const id = livre(r, `${dia()}-${slug(nome)}`), pasta = path.join(r, id), texto = `${JSON.stringify(peca, null, 2)}\n`;
    fs.mkdirSync(path.join(pasta, 'versoes'), { recursive: true, mode: 0o700 }); fs.mkdirSync(path.join(pasta, 'dados'), { mode: 0o700 });
    grava(path.join(pasta, 'meta.json'), `${JSON.stringify({ id, nome, confidencial: false, criada_em: iso(), origem: { modelo: 'nenhum', local: true, sistema: peca.sistema, tentativas: 0, montado: 'criar/deck' } }, null, 2)}\n`);
    fs.writeFileSync(path.join(pasta, 'versoes', '0001.json'), texto, { mode: 0o600, flag: 'wx' });
    grava(path.join(pasta, 'peca.json'), texto);
    fs.appendFileSync(path.join(pasta, 'eventos.jsonl'), `${JSON.stringify({ em: iso(), tipo: 'versao', n: 1, origem: 'geracao', sha256: sha(texto) })}\n`, { mode: 0o600 });
    registro({ acao: 'criar.deck', peca: id, paginas: peca.paginas.length });
    return { id, versao: 1 };
  }

  function exportarSistema(id) {
    const p = pastaSis(id), def = lerJson(path.join(p, 'criar.json'));
    let logoBase64 = null;
    if (def.logo) {
      try {
        const buf = fs.readFileSync(path.join(p, def.logo));
        const ext = String(def.logo).split('.').pop();
        const mime = MIME[ext] || 'application/octet-stream';
        logoBase64 = `data:${mime};base64,${buf.toString('base64')}`;
      } catch { /* ignora logo ilegível: exporta sem ele */ }
    }
    return {
      versao: VERSAO_PORTATIL,
      nome: def.nome,
      cores: def.cores,
      fonte: def.fonte,
      ...(def.fonteTitulos ? { fonteTitulos: def.fonteTitulos } : {}),
      raio: def.raio,
      tamanhos: def.tamanhos,
      ...(logoBase64 ? { logo: logoBase64 } : {}),
    };
  }

  /** Importa sistema portátil. Valida schema, fontes, cores, logo e conflito de id/nome. */
  function importarSistema(c = {}) {
    if (!obj(c)) recusa(400, 'corpo do import tem de ser um objeto');
    if (c.tokens_css !== undefined && c.tokens_css !== null) recusa(400, 'campo proibido: tokens_css não é aceito na importação portátil');
    if (c.versao !== VERSAO_PORTATIL) recusa(400, `versão do JSON não suportada (aceita: ${VERSAO_PORTATIL})`);
    const nome = nomeDe(c.nome, ''); if (!nome) recusa(400, 'dê um nome ao sistema importado');
    const cores = obj(c.cores) ? c.cores : {};
    for (const t of TOKENS_COR) { const v = cores[t]; if (typeof v !== 'string' || !HEX.test(v)) recusa(400, `cor "${t}" tem de ser #rrggbb`); }
    const cor = Object.fromEntries(TOKENS_COR.map((t) => [t, cores[t].toLowerCase()]));
    const fonte = typeof c.fonte === 'string' && c.fonte.trim() ? c.fonte.trim() : '';
    if (!fonte || !FONTE.test(fonte)) recusa(400, 'fonte: só o nome (letras, números, espaço, vírgula, aspas, ponto e hífen)');
    let fonteTitulos = null;
    if (c.fonteTitulos !== undefined && c.fonteTitulos !== null) {
      const ft = typeof c.fonteTitulos === 'string' ? c.fonteTitulos.trim() : '';
      if (ft) { if (!FONTE.test(ft)) recusa(400, 'fonteTitulos: só o nome (letras, números, espaço, vírgula, aspas, ponto e hífen)'); fonteTitulos = ft; }
    }
    const raio = Number(c.raio ?? 8); if (!Number.isFinite(raio) || raio < 0 || raio > 40) recusa(400, 'raio de 0 a 40 px');
    const tamanhos = {};
    for (const [t, v] of Object.entries(obj(c.tamanhos) ? c.tamanhos : {})) {
      if (!TOKENS_TIPO.includes(t)) recusa(400, `tamanho "${t}" não existe`, { aceita: TOKENS_TIPO });
      const n = Number(v); if (!Number.isFinite(n) || n < 10 || n > 200) recusa(400, `tamanho "${t}" de 10 a 200`);
      tamanhos[t] = Math.round(n);
    }
    let logo = null;
    if (typeof c.logo === 'string') {
      const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(c.logo);
      if (!m) recusa(400, 'logo: data URI inválida (esperado image/png|jpeg|webp em base64)');
      const buf = Buffer.from(m[2], 'base64');
      const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
      if (!LOGO[ext] || !LOGO[ext].every((b, i) => buf[i] === b) || (ext === 'webp' && buf.subarray(8, 12).toString() !== 'WEBP')) recusa(400, 'logo: conteúdo não confere com o MIME');
      if (buf.length > LIMITES.logo) recusa(413, `logo com até ${LIMITES.logo / 1000} kB`);
      logo = { ext, buf };
    }
    const pai = path.join(base(), '_sistemas');
    const b = slug(nome).replace(/^[^a-z]+/, '') || 'marca';
    const idCandidato = b === KOEMA.id ? 'koema-marca' : b;
    const destino = path.join(pai, idCandidato);
    if (fs.existsSync(destino)) recusa(409, 'já existe sistema com este nome/id; escolha outro nome ou renomeie antes de importar', { id: idCandidato });
    fs.mkdirSync(pai, { recursive: true, mode: 0o700 });
    fs.mkdirSync(destino, { mode: 0o700 });
    let arqLogo = null;
    if (logo) { arqLogo = `logo.${logo.ext}`; fs.writeFileSync(path.join(destino, arqLogo), logo.buf, { mode: 0o600 }); }
    const css = `:root {\n${TOKENS_COR.map((t) => `  --c-${t.replace(/_/g, '-')}: ${cor[t]};`).join('\n')}\n  --fonte: ${fonte}, "Noto Sans", "Liberation Sans", Arial, sans-serif;${fonteTitulos ? `\n  --fonte-titulos: ${fonteTitulos}, "Noto Sans", "Liberation Sans", Arial, sans-serif;` : ''}\n  --raio: ${raio}px;\n}\n`;
    grava(path.join(destino, 'tokens.css'), css);
    grava(path.join(destino, 'sistema.json'), `${JSON.stringify({ nome, tokens_css: 'tokens.css', fonte_var: '--fonte', ...(fonteTitulos ? { fonte_titulos_var: '--fonte-titulos' } : {}), raio_var: '--raio',
      cor: Object.fromEntries(TOKENS_COR.map((t) => [t, `--c-${t.replace(/_/g, '-')}`])), tipo: Object.fromEntries(Object.entries(tamanhos).map(([t, n]) => [t, { t: n }])) }, null, 2)}\n`);
    const def = { nome, cores: cor, fonte, ...(fonteTitulos ? { fonteTitulos } : {}), raio, tamanhos, logo: arqLogo, criada_em: iso(), atualizada_em: iso() };
    grava(path.join(destino, 'criar.json'), `${JSON.stringify(def, null, 2)}\n`);
    registro({ acao: 'criar.sistema.importar', sistema: idCandidato });
    return { id: idCandidato, nome, atualizada_em: def.atualizada_em };
  }

  return { projetos, projeto, salvar, exportar, sistema, salvarSistema, exportarSistema, importarSistema, novoDeck, imagemRoteiro, gerarImagemRoteiro,
    intencao: async (c = {}) => (intencao ? intencao(c) : { fonte: 'regras', motivo: 'sem motor de linguagem' }) };
}
