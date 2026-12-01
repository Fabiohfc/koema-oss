import { buscarOrigem, lerPaginaPublica } from './busca_origem.mjs';
// Documentos não é transportado pelo roteador de gerações nem por ferramentas.
import fs from 'node:fs';
import path from 'node:path';
import { criarCofreDocumentos } from './cofre.mjs';
import { filhos, paginaMeta } from './arvore.mjs';
import { cerca, numeracao } from './listas.mjs';
import { criarComentariosLinha } from './comentarios.mjs';
import { buscarModelos, paginaDoModelo, verModelo } from './modelos.mjs';
import { csvDaTabela } from './csv.mjs';
import { criarGeradorPdfDocumento, htmlDaRevisao } from './pdf.mjs';
import { criarGeradorPngDocumento } from './png.mjs';
import { criarRepositorioDocumentos, prepararMutacao, validarUuid } from './repositorio.mjs';
import { gerarIa, NOMES_PEDIDO } from './ia.mjs';

const PREFIXO = '/api/k/docs/';
const TETO = 512 * 1024;
const falha = (status, codigo) => Object.assign(new Error(codigo), { status, codigo });
const invalido = () => falha(400, 'entrada_invalida');
const indisponivel = () => falha(503, 'documentos_indisponiveis');
const ausente = () => falha(404, 'nao_encontrado');
const codigos = new Map([
  ['documentos_caminho_invalido', 503], ['documentos_migracao_necessaria', 503],
  ['entrada_invalida', 400], ['modo_somente_leitura', 403], ['nao_encontrado', 404],
  ['revisao_divergente', 409], ['op_id_reutilizado', 409], ['limite_documento', 413],
  ['documentos_indisponiveis', 503], ['documentos_ocupados', 503], ['espaco_documentos', 507],
  ['contexto_vazio', 400], ['ia_indisponivel', 503], // N2 · bloco de IA
]);
const vazia = () => ({ itens: [], proximoCursor: null });

function literalMarkdown(linha) {
  if (/(?:https?:\/\/|www\.|@)/i.test(linha)) {
    // GFM também detecta autolinks depois de interpretar escapes e entidades.
    const limite = Math.max(0, ...(linha.match(/\x60+/g) || []).map(run => run.length));
    const borda = '\x60'.repeat(limite + 1);
    return borda + ' ' + linha + ' ' + borda;
  }
  if (linha === '') return '&#32;';
  let primeiro = 0, ultimo = linha.length;
  while (primeiro < ultimo && (linha[primeiro] === ' ' || linha[primeiro] === '\t')) primeiro++;
  while (ultimo > primeiro && (linha[ultimo - 1] === ' ' || linha[ultimo - 1] === '\t')) ultimo--;
  const borda = s => s.replace(/[ \t]/g, c => c === ' ' ? '&#32;' : '&#9;');
  return borda(linha.slice(0, primeiro)) +
    linha.slice(primeiro, ultimo).replace(/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/g, '\\$&') +
    borda(linha.slice(ultimo));
}

const ESTADO_TABELA_MD = { a_fazer: 'A fazer', em_curso: 'Em curso', concluido: 'Concluído' };

/** N8: resolve a referência pela revisão atual do destino; nunca devolve as linhas. Ausente, apagado ou não-tabela = 404. */
export function resolverReferencia(ler, ref) {
  let doc;
  try { doc = ler(ref.docId); } catch { throw falha(404, 'nao_encontrado'); }
  const b = doc?.blocos?.find(x => x.blockId === ref.blockId);
  if (!b || b.tipo !== 'tabela') throw falha(404, 'nao_encontrado');
  return { titulo: doc.titulo, rev: doc.rev, linhas: b.tabela.linhas.length, versao: b.tabela.versao };
}
const comRefs = (ler, doc) => ({ ...doc, refs: Object.fromEntries(doc.blocos.filter(b => b.tipo === 'referencia').flatMap(b => {
  try { const r = resolverReferencia(ler, b.ref); return [[b.blockId, { titulo: r.titulo, linhas: r.linhas, docId: b.ref.docId }]]; } catch { return []; }
})) });

export function markdownDocumento(doc) {
  const nums = numeracao(doc.blocos); // N7
  return ['# ' + literalMarkdown(doc.titulo),
    ...doc.blocos.map((bloco, i) => {
      if (bloco.tipo === 'marcador' || bloco.tipo === 'numerado') return '  '.repeat(bloco.nivel) + (bloco.tipo === 'marcador' ? '- ' : nums[i] + '. ') + literalMarkdown(bloco.texto);
      if (bloco.tipo === 'referencia') { const r = doc.refs?.[bloco.blockId]; return r ? '[Tabela em «' + literalMarkdown(r.titulo) + '»](#/criar/documentos/' + r.docId + ')' : '_Referência a tabela indisponível_'; }
      if (bloco.tipo === 'codigo') { const f = cerca(bloco.texto); return f + bloco.linguagem + '\n' + bloco.texto + '\n' + f; }
      if (bloco.tipo === 'tabela') {
        const { data, linhas, quadro } = bloco.tabela;
        const itens = linhas.map(l => '- ' + (l.titulo ? literalMarkdown(l.titulo) : '(sem título)') +
          (data ? ' — ' + (l.data || 'sem data') : '') + (quadro ? ' — ' + ESTADO_TABELA_MD[l.estado] : ''));
        return ['### Tabela', ...(data ? ['Propriedade de data — ' + literalMarkdown(data.rotulo)] : []),
          ...(quadro ? ['Propriedade de estado — Estado'] : []),
          itens.length ? itens.join('\n') : 'Sem linhas.'].join('\n\n');
      }
      if (bloco.tipo === 'ia') return bloco.texto.trim() ? ['_Gerado por IA · ' + NOMES_PEDIDO[bloco.ia.pedido] + '_', ...bloco.texto.split('\n').map(literalMarkdown)].join('  \n') : '_Bloco de IA sem conteúdo_';
      if (bloco.tipo === 'dobra') return '<details><summary>' + literalMarkdown(bloco.texto) + '</summary>\n\n' + bloco.corpo.split('\n').map(literalMarkdown).join('  \n') + '\n\n</details>';
      if (bloco.tipo === 'tarefa') return (bloco.feita ? '- [x] ' : '- [ ] ') + literalMarkdown(bloco.texto);
      const prefixo = bloco.tipo === 'subtitulo' ? '## ' : bloco.tipo === 'citacao' ? '> ' : '';
      return bloco.texto.split('\n').map(linha => prefixo + literalMarkdown(linha)).join('  \n');
    })].join('\n\n') + '\n';
}

function statSeHouver(pasta) {
  try { return fs.lstatSync(pasta); } catch (erro) {
    if (erro?.code === 'ENOENT') return null;
    throw erro;
  }
}

function conferirArquivo(st) {
  if (!st.isFile() || st.nlink !== 1) throw indisponivel();
  if (process.platform !== 'win32' &&
      ((st.mode & 0o777) !== 0o600 || st.uid !== process.getuid())) throw indisponivel();
}

function abrirPasta(cofre, criar) {
  const atual = cofre.perfil();
  const raiz = path.dirname(atual);
  for (const pasta of [path.dirname(raiz), raiz, atual]) {
    if (statSeHouver(pasta)) continue;
    if (!criar) return null;
    try { fs.mkdirSync(pasta, { mode: 0o700 }); }
    catch (erro) { if (erro.code !== 'EEXIST') throw erro; }
    cofre.perfil();
  }
  const arq = path.join(atual, 'documentos.db');
  let st = statSeHouver(arq);
  if (!st && criar) {
    // Ao contrário do default do SQLite, o novo arquivo já nasce privado.
    try { fs.closeSync(fs.openSync(arq, 'wx', 0o600)); }
    catch (erro) { if (erro?.code !== 'EEXIST') throw erro; }
    st = fs.lstatSync(arq);
  }
  if (!st) return null;
  conferirArquivo(st);
  for (const sufixo of ['-journal', '-wal', '-shm']) {
    const sidecar = statSeHouver(arq + sufixo);
    if (sidecar) conferirArquivo(sidecar);
  }
  return atual;
}

function parametros(url, permitidos) {
  const vistos = new Set();
  for (const nome of url.searchParams.keys()) {
    if (!permitidos.includes(nome) || vistos.has(nome)) throw invalido();
    vistos.add(nome);
  }
  return url.searchParams;
}

function inteiro(str) {
  if (!/^[1-9][0-9]*$/.test(str) || !Number.isSafeInteger(Number(str))) throw invalido();
  return Number(str);
}

const cursorDe = dupla => Buffer.from(JSON.stringify(dupla), 'utf8').toString('base64url');
function duplaDe(cursor) {
  if (cursor.length > 160 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw invalido();
  let dupla;
  try { dupla = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')); }
  catch { throw invalido(); }
  if (!Array.isArray(dupla) || dupla.length !== 2 || typeof dupla[0] !== 'string' || !validarUuid(dupla[1])) throw invalido();
  const data = new Date(dupla[0]);
  if (!Number.isFinite(+data) || data.toISOString() !== dupla[0] || cursorDe(dupla) !== cursor) throw invalido();
  return dupla;
}

async function corpoJson(req) {
  if (Number(req.headers['content-length']) > TETO) throw falha(413, 'limite_documento');
  let n = 0;
  const partes = [];
  // Não conservar bytes além do teto. Levantado o código, o handler drena o
  // restante sem buffer para ainda poder devolver um 413.
  for await (const parte of req.iterator({ destroyOnReturn: false })) {
    n += parte.length;
    if (n > TETO) throw falha(413, 'limite_documento');
    partes.push(parte);
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(partes))); }
  catch { throw invalido(); }
}

// N2: `ia` = { motor(prompt) | null, lerReuniao(pasta) } resolvidos na hora (a ponte monta o motor depois das rotas).
export function criarRotasDocumentos({ dados, home, cofre = criarCofreDocumentos({ home, dados }), soLeitura, tokenOk, origemOk, cabecalhos, carregarPagina = lerPaginaPublica, ia = null }) {
  const pdfDaRevisao = criarGeradorPdfDocumento();
  const pngDaRevisao = criarGeradorPngDocumento();
  async function atende(req, res, url) {
    const get = req.method === 'GET', post = req.method === 'POST';
    const rota = url.pathname.slice(PREFIXO.length);
    const responder = (status, dado) => {
      req.resume();
      res.writeHead(status, { ...cabecalhos, 'content-type': 'application/json; charset=utf-8',
        ...(get && { 'x-koema-docs-somente-leitura': soLeitura ? '1' : '0' }) });
      res.end(JSON.stringify(dado));
    };
    if (!tokenOk(req)) return responder(403, { erro: 'token ausente ou inválido' });
    if (post && !origemOk(req.headers.origin)) return responder(403, { erro: 'origem não permitida' });
    if (!(get && ['listar', 'ler', 'exportar', 'historico', 'pagina', 'blocos', 'modelos', 'modelo', 'referencia', 'comentarios'].includes(rota)) && !(post && ['criar', 'criar-de-modelo', 'salvar', 'comentar', 'restaurar', 'buscar-origem', 'ia'].includes(rota))) return responder(404, { erro: 'nao_encontrado' });
    if (post && soLeitura) return responder(403, { erro: 'modo_somente_leitura' });
    let resultado, status = 200;
    function usar(pasta, readOnly, fn) {
      if (cofre.perfil() !== pasta) throw falha(503, 'documentos_caminho_invalido');
      const repo = criarRepositorioDocumentos({ diretorio: pasta, somenteLeitura: readOnly, diretorioPreparado: true });
      try { return fn(repo); } finally { repo.fechar(); }
    }
    try {
      if (rota === 'listar') {
        const args = parametros(url, ['limite', 'cursor']);
        const limite = args.has('limite') ? inteiro(args.get('limite')) : 20;
        if (limite > 100) throw invalido();
        const anterior = args.has('cursor') ? duplaDe(args.get('cursor')) : null;
        const pasta = abrirPasta(cofre, false);
        if (!pasta) resultado = vazia();
        else {
          const { itens, proximo } = usar(pasta, true, repo => repo.listar({ limite, anterior }));
          resultado = { itens, proximoCursor: proximo && cursorDe(proximo) };
        }
      } else if (rota === 'historico') {
        const args = parametros(url, ['id', 'antes']);
        const docId = args.get('id');
        if (!validarUuid(docId)) throw invalido();
        const antes = args.has('antes') ? inteiro(args.get('antes')) : null;
        const pasta = abrirPasta(cofre, false);
        if (!pasta) throw ausente();
        resultado = usar(pasta, true, repo => repo.historico({ docId, antes }));
      } else if (rota === 'ler' || rota === 'exportar') {
        const args = parametros(url, rota === 'exportar' ? ['id', 'rev', 'formato', 'bloco'] : ['id', 'rev']);
        const formato = args.get('formato');
        const csv = formato === 'csv';
        const blocoId = args.get('bloco');
        if ((args.has('formato') && !['csv', 'pdf', 'html', 'png', 'snapshot'].includes(formato)) ||
            (csv ? !validarUuid(blocoId) : args.has('bloco'))) throw invalido();
        const docId = args.get('id');
        if (!validarUuid(docId)) throw invalido();
        const rev = args.has('rev') || rota === 'exportar' ? inteiro(args.get('rev')) : undefined;
        const pasta = abrirPasta(cofre, false);
        if (!pasta) throw ausente();
        resultado = usar(pasta, true, repo => {
          if (!csv) return rota === 'exportar' ? comRefs(d => repo.ler({ docId: d }), repo.ler({ docId, rev })) : repo.ler({ docId, rev });
          // CSV só da revisão corrente. Markdown mantém sua leitura histórica.
          const atual = repo.ler({ docId });
          if (atual.rev !== rev) throw falha(409, 'revisao_divergente');
          return atual;
        });
        if (rota === 'exportar') {
          let texto, tipo, nome;
          if (formato === 'pdf' || formato === 'png') {
            let bytes;
            if (formato === 'pdf') bytes = await pdfDaRevisao(resultado);
            else {
              const controle = new AbortController();
              const abortar = () => controle.abort();
              res.once('close', abortar);
              if (res.destroyed) abortar();
              try { bytes = await pngDaRevisao(resultado, {signal:controle.signal}); }
              finally { res.off('close', abortar); }
            }
            if (res.destroyed) return;
            req.resume();
            res.writeHead(200, { ...cabecalhos, 'content-type': formato === 'pdf' ? 'application/pdf' : 'image/png',
              'content-disposition': 'attachment; filename="documento.' + formato + '"', 'cache-control': 'no-store',
              'x-content-type-options': 'nosniff' });
            res.end(bytes);
            return;
          }
          if (formato === 'html') {
            texto = htmlDaRevisao(resultado);
            tipo = 'text/html'; nome = 'documento.html';
          } else if (formato === 'snapshot') {
            const { docId, rev, titulo, blocos } = resultado;
            texto = JSON.stringify({ schema:'koema.documentos.snapshot/v1', docId, rev, titulo, blocos },null,2) + '\n';
            tipo = 'application/json'; nome = 'documento.snapshot.json';
          } else if (csv) {
            const alvo = resultado.blocos.find(b => b.blockId === blocoId);
            if (!alvo) throw ausente();
            if (alvo.tipo !== 'tabela' || alvo.tabela.versao !== 1) throw invalido();
            texto = csvDaTabela(alvo.tabela);
            tipo = 'text/csv'; nome = 'tabela.csv';
          } else {
            texto = markdownDocumento(resultado);
            tipo = 'text/markdown'; nome = 'documento.md';
          }
          req.resume();
          res.writeHead(200, { ...cabecalhos, 'content-type': tipo + '; charset=utf-8',
            'content-disposition': 'attachment; filename="' + nome + '"', 'cache-control': 'no-store',
            'x-content-type-options': 'nosniff' });
          return res.end(texto);
        }
      } else if (rota === 'comentarios' || rota === 'comentar') { // N9: comentários na linha da tabela, fora das revisões
        const pasta = abrirPasta(cofre, false);
        if (!pasta) throw ausente();
        const com = criarComentariosLinha({ pasta, lerDoc: (d) => usar(pasta, true, repo => repo.ler({ docId: d })) });
        if (rota === 'comentarios') { const args = parametros(url, ['id', 'linha']); resultado = com.listar({ docId: args.get('id'), linhaId: args.get('linha') }); }
        else {
          parametros(url, []);
          if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw invalido();
          resultado = com.comentar(await corpoJson(req)); status = 201;
        }
      } else if (rota === 'referencia') { // N8
        const args = parametros(url, ['id', 'bloco']);
        if (!validarUuid(args.get('id')) || !validarUuid(args.get('bloco'))) throw invalido();
        const pasta = abrirPasta(cofre, false);
        if (!pasta) throw ausente();
        resultado = usar(pasta, true, repo => resolverReferencia(docId => repo.ler({ docId }), { docId: args.get('id'), blockId: args.get('bloco') }));
      } else if (rota === 'modelos' || rota === 'modelo') { // N6: galeria local de modelos
        const args = parametros(url, rota === 'modelos' ? ['q'] : ['id']);
        resultado = rota === 'modelos' ? buscarModelos(args.get('q') ?? '') : verModelo(args.get('id'));
      } else if (rota === 'pagina' || rota === 'blocos') { // N5: metadados separados do conteúdo; filhos paginados
        const args = parametros(url, rota === 'pagina' ? ['id', 'rev'] : ['id', 'rev', 'bloco', 'cursor', 'limite']);
        const docId = args.get('id');
        if (!validarUuid(docId) || (args.has('bloco') && !/^[0-9a-f-]{36}$/.test(args.get('bloco'))) || (args.has('cursor') && args.get('cursor').length > 200)) throw invalido();
        const rev = args.has('rev') ? inteiro(args.get('rev')) : undefined;
        const pasta = abrirPasta(cofre, false);
        if (!pasta) throw ausente();
        const doc = usar(pasta, true, repo => repo.ler({ docId, rev }));
        resultado = rota === 'pagina' ? paginaMeta(doc)
          : filhos(doc, { bloco: args.get('bloco') || '', cursor: args.get('cursor'), limite: args.has('limite') ? inteiro(args.get('limite')) : 50 });
      } else if (rota === 'ia') {
        parametros(url, []);
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw invalido();
        const pedido = await corpoJson(req);
        if (!pedido || !validarUuid(pedido.docId) || !Number.isSafeInteger(pedido.rev) || pedido.rev < 1) throw invalido();
        resultado = await gerarIa(pedido, { motor: ia?.motor?.() ?? null, lerReuniao: async (p) => (ia?.lerReuniao ? ia.lerReuniao(p) : null),
          lerDoc: async ({ docId, rev }) => { const pasta = abrirPasta(cofre, false); if (!pasta) throw ausente(); return usar(pasta, true, (repo) => comRefs(d => repo.ler({ docId: d }), repo.ler({ docId, rev }))); } });
      } else if (rota === 'buscar-origem') {
        parametros(url, []);
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw invalido();
        const pedido = await corpoJson(req);
        resultado = await buscarOrigem(pedido, { carregar: carregarPagina, lerDocumento({ id, rev }) {
          if (!validarUuid(id) || (rev !== undefined && (!Number.isSafeInteger(rev) || rev < 1))) throw invalido();
          const pasta = abrirPasta(cofre, false);
          if (!pasta) throw ausente();
          return usar(pasta, true, repo => repo.ler({ docId: id, rev }));
        } });
      } else {
        parametros(url, []);
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw invalido();
        cofre.perfil();
        const corpo = await corpoJson(req);
        const params = rota === 'criar-de-modelo' ? paginaDoModelo(corpo) : corpo; // N6: vira um criar comum
        prepararMutacao(rota === 'criar-de-modelo' ? 'criar' : rota, params);
        const criar = rota === 'criar' || rota === 'criar-de-modelo';
        const pasta = abrirPasta(cofre, criar);
        if (!pasta) throw ausente();
        resultado = usar(pasta, false, repo => criar ? repo.criar(params) : rota === 'restaurar' ? repo.restaurar(params) : repo.salvar(params));
        status = criar ? 201 : 200;
      }
    } catch (erro) {
      // Nunca responder com mensagens internas, corpo, identidade nem caminho.
      if (rota === 'buscar-origem' && ['origem_url_invalida', 'origem_indisponivel'].includes(erro?.codigo)) {
        if (!res.destroyed) return responder(erro.codigo === 'origem_url_invalida' ? 400 : 502, { erro: erro.codigo });
        return;
      }
      // CSV só devolve classificação e posição ordinal. Nunca volta o campo que foi recusado.
      if (rota === 'exportar' && url.searchParams.get('formato') === 'csv' &&
          ['csv_formato', 'csv_formula', 'csv_limite'].includes(erro?.codigo)) {
        if (!res.destroyed) return responder(erro.status, { erro: erro.codigo, linha: erro.linha, coluna: erro.coluna });
        return;
      }
      const codigo = codigos.get(erro?.codigo) === erro?.status && codigos.has(erro?.codigo)
        ? erro.codigo : 'documentos_indisponiveis';
      if (!res.destroyed) return responder(codigos.get(codigo), { erro: codigo });
      return;
    }
    if (!res.destroyed) return responder(status, resultado);
  }
  return Object.assign(atende, { fechar: cofre.fechar });
}
