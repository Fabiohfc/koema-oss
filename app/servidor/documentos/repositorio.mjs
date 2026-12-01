import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_TITULO_BYTES = 200;
const MAX_BLOCOS = 256;
const MAX_BLOCO_BYTES = 16384;
const MAX_DOCUMENTO_BYTES = 131072;

export function validarUuid(valor) {
  return typeof valor === 'string' && valor.length === 36 && UUID_REGEX.test(valor);
}

function validarRev(valor) {
  return Number.isSafeInteger(valor) && valor > 0;
}

function normalizarTexto(texto) {
  return texto.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function erroDominio(status, codigo, mensagem) {
  const err = new Error(mensagem || codigo);
  err.status = status;
  err.codigo = codigo;
  return err;
}

function calcularBytesUtf8(objeto) {
  return Buffer.byteLength(JSON.stringify(objeto), 'utf8');
}

function validarEnvelopeCriar(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw erroDominio(400, 'entrada_invalida', 'Envelope inválido');
  }

  if (!validarUuid(params.opId)) {
    throw erroDominio(400, 'entrada_invalida', 'opId inválido');
  }

  const camposValidos = ['opId', 'titulo', 'blocos'];
  for (const chave of Object.keys(params)) {
    if (!camposValidos.includes(chave)) {
      throw erroDominio(400, 'entrada_invalida', 'Campo desconhecido');
    }
  }
}

function validarEnvelopeSalvar(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw erroDominio(400, 'entrada_invalida', 'Envelope inválido');
  }

  if (!validarUuid(params.opId)) {
    throw erroDominio(400, 'entrada_invalida', 'opId inválido');
  }

  if (!validarUuid(params.docId)) {
    throw erroDominio(400, 'entrada_invalida', 'docId inválido');
  }

  if (!validarRev(params.baseRev)) {
    throw erroDominio(400, 'entrada_invalida', 'baseRev inválido');
  }

  if (!Array.isArray(params.blocos)) {
    throw erroDominio(400, 'entrada_invalida', 'blocos deve ser array');
  }

  const camposValidos = ['opId', 'docId', 'baseRev', 'titulo', 'blocos'];
  for (const chave of Object.keys(params)) {
    if (!camposValidos.includes(chave)) {
      throw erroDominio(400, 'entrada_invalida', 'Campo desconhecido');
    }
  }
}

function validarTitulo(titulo) {
  if (titulo === null || titulo === undefined) {
    throw erroDominio(400, 'entrada_invalida', 'Título não pode ser nulo');
  }

  if (typeof titulo !== 'string') {
    throw erroDominio(400, 'entrada_invalida', 'Título deve ser string');
  }

  if (titulo.includes('\x00')) {
    throw erroDominio(400, 'entrada_invalida', 'Título contém NUL');
  }

  const aparado = normalizarTexto(titulo).trim();

  if (/[\n\u2028\u2029]/.test(aparado)) {
    throw erroDominio(400, 'entrada_invalida', 'Título contém quebra de linha');
  }

  if (aparado.length === 0) {
    throw erroDominio(400, 'entrada_invalida', 'Título vazio após aparar');
  }

  const bytes = Buffer.byteLength(aparado, 'utf8');
  if (bytes > MAX_TITULO_BYTES) {
    throw erroDominio(413, 'limite_documento', 'Título acima de 200 bytes');
  }

  return aparado;
}

const camposExatos = (obj, nomes) => !!obj && Object.getPrototypeOf(obj) === Object.prototype &&
  Object.keys(obj).length === nomes.length && nomes.every(k => Object.hasOwn(obj, k));
const linhaTabela = (v, max, permitirVazio = false) => typeof v === 'string' &&
  (permitirVazio || v.trim().length > 0) && Buffer.byteLength(v, 'utf8') <= max && !/[\p{Cc}\u2028\u2029]/u.test(v);
function dataCivil(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith('0000')) return false;
  const d = new Date(v + 'T00:00:00.000Z');
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0, 10) === v;
}

const ESTADOS_TABELA = ['a_fazer', 'em_curso', 'concluido'];

function validarTabela(raw) {
  const invalida = () => { throw erroDominio(400, 'entrada_invalida', 'Propriedade ou linha de tabela inválida'); };
  const quadro = raw?.versao === 2;
  if ((raw?.versao !== 1 && !quadro) || !camposExatos(raw, ['versao', 'data', 'linhas', ...(quadro ? ['quadro'] : [])]) ||
      !Array.isArray(raw.linhas)) invalida();
  if (quadro && (!camposExatos(raw.quadro, ['campoId']) || !validarUuid(raw.quadro.campoId) ||
      raw.quadro.campoId === raw.data?.campoId)) invalida();
  if (raw.linhas.length > 64) throw erroDominio(413, 'limite_documento', 'Mais de 64 linhas numa tabela');
  if (raw.data !== null && (!camposExatos(raw.data, ['campoId', 'rotulo']) || !validarUuid(raw.data.campoId)
      || !linhaTabela(raw.data.rotulo, 64))) invalida();
  const ids = new Set();
  const linhas = [];
  for (const item of raw.linhas) {
    if (!camposExatos(item, ['linhaId', 'titulo', 'data', ...(quadro ? ['estado'] : [])]) || !validarUuid(item.linhaId) ||
        ids.has(item.linhaId) || !linhaTabela(item.titulo, 160, true) ||
        (item.data !== null && (!raw.data || !dataCivil(item.data))) ||
        (quadro && !ESTADOS_TABELA.includes(item.estado))) invalida();
    ids.add(item.linhaId);
    linhas.push({ linhaId: item.linhaId, titulo: item.titulo, data: item.data, ...(quadro ? { estado: item.estado } : {}) });
  }
  const tabela = { versao: raw.versao, data: raw.data && { campoId: raw.data.campoId, rotulo: raw.data.rotulo },
    ...(quadro ? { quadro: { campoId: raw.quadro.campoId } } : {}), linhas };
  if (Buffer.byteLength(JSON.stringify(tabela), 'utf8') > MAX_BLOCO_BYTES) throw erroDominio(413, 'limite_documento', 'Tabela acima de 16 KiB');
  return tabela;
}

// N2 · bloco de IA: pedido, instrução, contexto (página ou reunião) e quando foi gerado. O texto do bloco é a saída gerada.
const CAMPOS_IA = ['pedido', 'instrucao', 'contexto', 'reuniao', 'geradoEm'];
function validarIa(ia) {
  const ruim = () => erroDominio(400, 'entrada_invalida', 'Configuração de bloco de IA inválida');
  if (!ia || typeof ia !== 'object' || Array.isArray(ia) || !camposExatos(ia, CAMPOS_IA)) throw ruim();
  if (!['resumo', 'pontos', 'livre'].includes(ia.pedido) || typeof ia.instrucao !== 'string' || ia.instrucao.length > 500 || /[\p{Cc}]/u.test(ia.instrucao.replace(/\n/g, ''))) throw ruim();
  if (ia.pedido === 'livre' && !ia.instrucao.trim()) throw ruim();
  if (ia.contexto === 'pagina' ? ia.reuniao !== null : ia.contexto !== 'reuniao' || typeof ia.reuniao !== 'string' || !ia.reuniao || ia.reuniao.length > 200 || /[\p{Cc}]/u.test(ia.reuniao)) throw ruim();
  if (ia.geradoEm !== null && !(Number.isSafeInteger(ia.geradoEm) && ia.geradoEm > 0)) throw ruim();
  return { pedido: ia.pedido, instrucao: ia.instrucao, contexto: ia.contexto, reuniao: ia.reuniao, geradoEm: ia.geradoEm };
}

function validarBloco(bloco, indice, idsVistos) {
  if (!bloco || typeof bloco !== 'object' || Array.isArray(bloco)) {
    throw erroDominio(400, 'entrada_invalida', 'Bloco ' + indice + ' inválido');
  }

  const camposValidos = ['blockId', 'tipo', 'texto', ...(bloco.tipo === 'tabela' ? ['tabela'] : bloco.tipo === 'ia' ? ['ia'] : bloco.tipo === 'tarefa' ? ['feita'] : bloco.tipo === 'dobra' ? ['corpo'] : bloco.tipo === 'marcador' || bloco.tipo === 'numerado' ? ['nivel'] : bloco.tipo === 'codigo' ? ['linguagem'] : bloco.tipo === 'referencia' ? ['ref'] : [])]; // N7: listas e código // N3: tarefa marcável; N4: dobra
  for (const chave of Object.keys(bloco)) {
    if (!camposValidos.includes(chave)) {
      throw erroDominio(400, 'entrada_invalida', 'Campo desconhecido no bloco ' + indice);
    }
  }

  if (!validarUuid(bloco.blockId)) {
    throw erroDominio(400, 'entrada_invalida', 'blockId inválido no bloco ' + indice);
  }
  if (idsVistos.has(bloco.blockId)) {
    throw erroDominio(400, 'entrada_invalida', 'Duplicata de blockId');
  }

  if (bloco.tipo === 'referencia') { // N8: só o endereço da tabela de outra página
    const r = bloco.ref;
    if (!camposExatos(bloco, camposValidos) || bloco.texto !== '' || !r || typeof r !== 'object' || Array.isArray(r) ||
        !camposExatos(r, ['docId', 'blockId']) || !validarUuid(r.docId) || !validarUuid(r.blockId)) throw erroDominio(400, 'entrada_invalida', 'Formato de referência inválido no bloco ' + indice);
    return { blockId: bloco.blockId, tipo: 'referencia', texto: '', ref: { docId: r.docId, blockId: r.blockId } };
  }

  if (bloco.tipo === 'tabela') {
    if (!camposExatos(bloco, camposValidos) || bloco.texto !== '') throw erroDominio(400, 'entrada_invalida', 'Formato de tabela inválido');
    return { blockId: bloco.blockId, tipo: 'tabela', texto: '', tabela: validarTabela(bloco.tabela) };
  }

  if (bloco.tipo === 'ia') {
    if (!camposExatos(bloco, camposValidos) || typeof bloco.texto !== 'string' || bloco.texto.includes('\x00')) throw erroDominio(400, 'entrada_invalida', 'Formato de bloco de IA inválido');
    const texto = normalizarTexto(bloco.texto);
    if (Buffer.byteLength(texto, 'utf8') > MAX_BLOCO_BYTES) throw erroDominio(413, 'limite_documento', 'Bloco ' + indice + ' acima de 16 KiB');
    return { blockId: bloco.blockId, tipo: 'ia', texto, ia: validarIa(bloco.ia) };
  }

  if (bloco.tipo === 'dobra') {
    if (!camposExatos(bloco, camposValidos) || typeof bloco.texto !== 'string' || typeof bloco.corpo !== 'string' ||
        bloco.texto.includes('\x00') || bloco.corpo.includes('\x00')) throw erroDominio(400, 'entrada_invalida', 'Formato de dobra inválido no bloco ' + indice);
    const texto = normalizarTexto(bloco.texto), corpo = normalizarTexto(bloco.corpo);
    if (texto.includes('\n')) throw erroDominio(400, 'entrada_invalida', 'Título de dobra com quebra de linha no bloco ' + indice);
    if (Buffer.byteLength(texto + corpo, 'utf8') > MAX_BLOCO_BYTES) throw erroDominio(413, 'limite_documento', 'Bloco ' + indice + ' acima de 16 KiB');
    return { blockId: bloco.blockId, tipo: 'dobra', texto, corpo };
  }

  if (bloco.tipo === 'codigo') {
    if (!camposExatos(bloco, camposValidos) || typeof bloco.texto !== 'string' || bloco.texto.includes('\x00') ||
        typeof bloco.linguagem !== 'string' || !/^[a-z0-9+#-]{0,20}$/.test(bloco.linguagem)) throw erroDominio(400, 'entrada_invalida', 'Formato de código inválido no bloco ' + indice);
    const texto = normalizarTexto(bloco.texto);
    if (Buffer.byteLength(texto, 'utf8') > MAX_BLOCO_BYTES) throw erroDominio(413, 'limite_documento', 'Bloco ' + indice + ' acima de 16 KiB');
    return { blockId: bloco.blockId, tipo: 'codigo', texto, linguagem: bloco.linguagem };
  }

  if (!['paragrafo', 'subtitulo', 'citacao', 'tarefa', 'marcador', 'numerado'].includes(bloco.tipo)) {
    throw erroDominio(400, 'entrada_invalida', 'Tipo inválido no bloco ' + indice);
  }

  if (typeof bloco.texto !== 'string') {
    throw erroDominio(400, 'entrada_invalida', 'Texto inválido no bloco ' + indice);
  }

  if (bloco.texto.includes('\x00')) {
    throw erroDominio(400, 'entrada_invalida', 'Texto contém NUL no bloco ' + indice);
  }

  const textoNormalizado = normalizarTexto(bloco.texto);

  const bytes = Buffer.byteLength(textoNormalizado, 'utf8');
  if (bytes > MAX_BLOCO_BYTES) {
    throw erroDominio(413, 'limite_documento', 'Bloco ' + indice + ' acima de 16 KiB');
  }

  if (bloco.tipo === 'tarefa') {
    if (typeof bloco.feita !== 'boolean' || textoNormalizado.includes('\n')) throw erroDominio(400, 'entrada_invalida', 'Formato de tarefa inválido no bloco ' + indice);
    return { blockId: bloco.blockId, tipo: 'tarefa', texto: textoNormalizado, feita: bloco.feita };
  }

  if (bloco.tipo === 'marcador' || bloco.tipo === 'numerado') {
    if (!Number.isInteger(bloco.nivel) || bloco.nivel < 0 || bloco.nivel > 3 || textoNormalizado.includes('\n')) throw erroDominio(400, 'entrada_invalida', 'Formato de item de lista inválido no bloco ' + indice);
    return { blockId: bloco.blockId, tipo: bloco.tipo, texto: textoNormalizado, nivel: bloco.nivel };
  }

  return {
    blockId: bloco.blockId,
    tipo: bloco.tipo,
    texto: textoNormalizado
  };
}

function validarBlocos(blocos) {
  if (blocos.length === 0) throw erroDominio(400, 'entrada_invalida');
  if (blocos.length > MAX_BLOCOS) {
    throw erroDominio(413, 'limite_documento', 'Mais de 256 blocos');
  }

  const validados = [];
  const idsVistos = new Set();

  for (let i = 0; i < blocos.length; i++) {
    const bloco = validarBloco(blocos[i], i, idsVistos);
    idsVistos.add(bloco.blockId);

    validados.push(bloco);
  }

  return validados;
}

function construirIdentidadeCriar(titulo, blocos) {
  return {
    operacao: 'criar',
    titulo: titulo,
    frenteId: null,
    ...(blocos && { blocos }),
  };
}

function construirIdentidadeSalvar(docId, baseRev, titulo, blocos) {
  return {
    operacao: 'salvar',
    docId: docId,
    baseRev: baseRev,
    titulo: titulo,
    blocos: blocos
  };
}


// Também chamada pela ponte antes de abrir a pasta. O repositório continua
// sendo a autoridade sobre a identidade que participa da transação.
export function prepararMutacao(operacao, params) {
  if (operacao === 'criar') {
    validarEnvelopeCriar(params);
    const titulo = params.titulo === undefined ? 'Sem título' : validarTitulo(params.titulo);
    if (!Object.hasOwn(params, 'blocos')) return construirIdentidadeCriar(titulo);
    if (!Array.isArray(params.blocos)) throw erroDominio(400, 'entrada_invalida');
    const blocos = validarBlocos(params.blocos);
    if (blocos.some(b => b.tipo === 'tabela' || b.tipo === 'ia' || b.tipo === 'dobra' || b.tipo === 'referencia' || /[\p{Cc}\u2028\u2029]/u.test(b.texto.replace(/[\n\t]/g, ''))) ||
        !blocos.some(b => b.texto.trim())) throw erroDominio(400, 'entrada_invalida');
    return construirIdentidadeCriar(titulo, blocos);
  }
  if (operacao === 'restaurar') {
    if (!params || typeof params !== 'object' || Array.isArray(params) ||
        Object.keys(params).some(k => !['opId', 'docId', 'baseRev', 'alvoRev'].includes(k)) ||
        !validarUuid(params.opId) || !validarUuid(params.docId) ||
        !validarRev(params.baseRev) || !validarRev(params.alvoRev) || params.alvoRev >= params.baseRev)
      throw erroDominio(400, 'entrada_invalida');
    return { operacao, docId: params.docId, baseRev: params.baseRev, alvoRev: params.alvoRev };
  }
  if (operacao !== 'salvar') throw erroDominio(400, 'entrada_invalida');
  validarEnvelopeSalvar(params);
  return construirIdentidadeSalvar(params.docId, params.baseRev, validarTitulo(params.titulo), validarBlocos(params.blocos));
}

function traduzirSqlite(erro) {
  // Node 22 expõe o código SQLite numérico em errcode.
  if (erro?.code === 'ERR_SQLITE_ERROR' && (erro.errcode & 0xff) === 5) {
    return erroDominio(503, 'documentos_ocupados');
  }
  return erro;
}

export function criarRepositorioDocumentos({
  diretorio, relogio = Date.now, limiteBytes = 268435456, pontoFalha = () => {}, somenteLeitura = false, diretorioPreparado = false,
}) {
  // Um runtime sem SQLite deixa a ponte disponível; só Documentos falha.
  const DatabaseSync = process.getBuiltinModule?.('node:sqlite')?.DatabaseSync;
  if (!DatabaseSync) throw erroDominio(503, 'documentos_indisponiveis');
  if (!somenteLeitura && !diretorioPreparado) fs.mkdirSync(diretorio, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(diretorio, 'documentos.db'), { readOnly: somenteLeitura });
  let fechado = false;
  let stmt;
  try {
    db.exec('PRAGMA busy_timeout = 1000;');
    if (!somenteLeitura) db.exec(`
      PRAGMA synchronous = FULL;
      PRAGMA foreign_keys = ON;
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS revisoes (
        doc_id TEXT NOT NULL,
        rev INTEGER NOT NULL,
        corpo TEXT NOT NULL,
        PRIMARY KEY (doc_id, rev)
      );
      CREATE TABLE IF NOT EXISTS cabecalhos (
        doc_id TEXT NOT NULL PRIMARY KEY,
        rev INTEGER NOT NULL,
        FOREIGN KEY (doc_id, rev) REFERENCES revisoes (doc_id, rev)
      );
      CREATE TABLE IF NOT EXISTS recibos (
        op_id TEXT NOT NULL PRIMARY KEY,
        identidade TEXT NOT NULL,
        doc_id TEXT NOT NULL,
        rev INTEGER NOT NULL,
        FOREIGN KEY (doc_id, rev) REFERENCES revisoes (doc_id, rev)
      );
      CREATE TABLE IF NOT EXISTS quota (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        bytes INTEGER NOT NULL CHECK (bytes >= 0)
      );
      INSERT OR IGNORE INTO quota (id, bytes) VALUES (1, 0);
      COMMIT;
    `);
    stmt = {
      atual: db.prepare(`
        SELECT r.corpo FROM cabecalhos c
        JOIN revisoes r ON r.doc_id = c.doc_id AND r.rev = c.rev
        WHERE c.doc_id = ?
      `),
      revisao: db.prepare('SELECT corpo FROM revisoes WHERE doc_id = ? AND rev = ?'),
      existe: db.prepare('SELECT 1 FROM cabecalhos WHERE doc_id = ?'),
      historico: db.prepare(`
        SELECT rev, json_extract(corpo, '$.titulo') AS titulo,
          json_extract(corpo, '$.atualizadoEm') AS atualizadoEm
        FROM revisoes WHERE doc_id = ? AND rev < COALESCE(?, 9007199254740992)
        ORDER BY rev DESC LIMIT 21
      `),
      listar: db.prepare(`
        WITH metadados AS (
          SELECT c.doc_id AS docId, r.rev AS rev,
            json_extract(r.corpo, '$.titulo') AS titulo,
            json_extract(r.corpo, '$.atualizadoEm') AS atualizadoEm
          FROM cabecalhos c JOIN revisoes r ON r.doc_id = c.doc_id AND r.rev = c.rev
        )
        SELECT docId, titulo, rev, atualizadoEm FROM metadados
        WHERE ? IS NULL OR atualizadoEm < ? OR (atualizadoEm = ? AND docId > ?)
        ORDER BY atualizadoEm DESC, docId ASC
        LIMIT ?
      `),
      ...(!somenteLeitura && {
        recibo: db.prepare('SELECT identidade, doc_id, rev FROM recibos WHERE op_id = ?'),
        cursor: db.prepare('SELECT rev FROM cabecalhos WHERE doc_id = ?'),
        quota: db.prepare('SELECT bytes FROM quota WHERE id = 1'),
        soma: db.prepare('UPDATE quota SET bytes = bytes + ? WHERE id = 1'),
        gravarRevisao: db.prepare('INSERT INTO revisoes (doc_id, rev, corpo) VALUES (?, ?, ?)'),
        gravarCursor: db.prepare(`
          INSERT INTO cabecalhos (doc_id, rev) VALUES (?, ?)
          ON CONFLICT(doc_id) DO UPDATE SET rev = excluded.rev
        `),
        gravarRecibo: db.prepare('INSERT INTO recibos (op_id, identidade, doc_id, rev) VALUES (?, ?, ?, ?)'),
      }),
    };
  } catch (erro) {
    try { db.close(); } catch {}
    throw traduzirSqlite(erro);
  }

  function verificarAberto() {
    if (fechado) throw new Error('repositorio_fechado');
  }

  function mutar(opId, identidade) {
    if (somenteLeitura) throw erroDominio(403, 'modo_somente_leitura');
    const identidadeJson = JSON.stringify(identidade);
    try {
      db.exec('BEGIN IMMEDIATE');
    } catch (erro) {
      throw traduzirSqlite(erro);
    }

    let recibo;
    try {
      const existente = stmt.recibo.get(opId);
      if (existente) {
        if (existente.identidade !== identidadeJson) throw erroDominio(409, 'op_id_reutilizado');
        db.exec('COMMIT');
        return { docId: existente.doc_id, rev: existente.rev };
      }

      const novo = identidade.operacao === 'criar';
      const docId = novo ? crypto.randomUUID() : identidade.docId;
      let rev = 1;
      if (!novo) {
        const atual = stmt.cursor.get(docId);
        if (!atual) throw erroDominio(404, 'nao_encontrado');
        if (atual.rev !== identidade.baseRev) throw erroDominio(409, 'revisao_divergente');
        rev = atual.rev + 1;
      }

      let { titulo, blocos } = identidade;
      if (novo && !blocos) blocos = [{ blockId: crypto.randomUUID(), tipo: 'paragrafo', texto: '' }];
      if (identidade.operacao === 'restaurar') {
        const row = stmt.revisao.get(docId, identidade.alvoRev);
        if (!row) throw erroDominio(404, 'nao_encontrado');
        const alvo = JSON.parse(row.corpo);
        if (alvo.schemaVersion !== 1 || alvo.docId !== docId || alvo.rev !== identidade.alvoRev)
          throw erroDominio(503, 'documentos_indisponiveis');
        titulo = validarTitulo(alvo.titulo);
        blocos = validarBlocos(alvo.blocos);
      }
      const doc = {
        schemaVersion: 1, docId, titulo, rev, blocos,
        frenteId: null, atualizadoEm: new Date(relogio()).toISOString(),
      };
      const corpo = JSON.stringify(doc);
      const tamanho = Buffer.byteLength(corpo, 'utf8');
      if (tamanho > MAX_DOCUMENTO_BYTES) throw erroDominio(413, 'limite_documento');
      const acrescentar = tamanho + calcularBytesUtf8({ opId, identidade, docId, rev });
      if (stmt.quota.get().bytes + acrescentar > limiteBytes) throw erroDominio(507, 'espaco_documentos');

      stmt.gravarRevisao.run(docId, rev, corpo);
      stmt.gravarCursor.run(docId, rev);
      stmt.gravarRecibo.run(opId, identidadeJson, docId, rev);
      stmt.soma.run(acrescentar);
      recibo = { docId, rev };
      pontoFalha('antes_commit');
      db.exec('COMMIT');
    } catch (erro) {
      try { db.exec('ROLLBACK'); } catch {}
      throw traduzirSqlite(erro);
    }

    pontoFalha('depois_commit');
    return recibo;
  }

  return {
    criar(params) {
      verificarAberto();
      const identidade = prepararMutacao('criar', params);
      return mutar(params.opId, identidade);
    },
    salvar(params) {
      verificarAberto();
      const identidade = prepararMutacao('salvar', params);
      return mutar(params.opId, identidade);
    },
    restaurar(params) {
      verificarAberto();
      const identidade = prepararMutacao('restaurar', params);
      return mutar(params.opId, identidade);
    },
    historico({ docId, antes = null }) {
      verificarAberto();
      if (!validarUuid(docId) || (antes !== null && !validarRev(antes))) throw erroDominio(400, 'entrada_invalida');
      try {
        if (!stmt.existe.get(docId)) throw erroDominio(404, 'nao_encontrado');
        const rows = stmt.historico.all(docId, antes);
        const itens = rows.slice(0, 20).map(r => ({ rev: r.rev, titulo: r.titulo, atualizadoEm: r.atualizadoEm }));
        return { itens, proximaAntes: rows.length > 20 ? itens.at(-1).rev : null };
      } catch (erro) { throw traduzirSqlite(erro); }
    },
    listar({ limite, anterior = null }) {
      verificarAberto();
      if (!Number.isSafeInteger(limite) || limite < 1 || limite > 100) throw erroDominio(400, 'entrada_invalida');
      const [data, id] = anterior || [null, null];
      let rows;
      try { rows = stmt.listar.all(data, data, data, id, limite + 1); }
      catch (erro) { throw traduzirSqlite(erro); }
      const itens = rows.slice(0, limite).map(row => ({ ...row, frenteId: null }));
      const ultima = rows.length > limite ? itens.at(-1) : null;
      return { itens, proximo: ultima ? [ultima.atualizadoEm, ultima.docId] : null };
    },
    ler(params) {
      verificarAberto();
      if (!params || typeof params !== 'object' || Array.isArray(params)
          || Object.keys(params).some(chave => chave !== 'docId' && chave !== 'rev')
          || !validarUuid(params.docId)
          || (params.rev !== undefined && !validarRev(params.rev))) {
        throw erroDominio(400, 'entrada_invalida');
      }
      let row;
      try {
        row = params.rev === undefined ? stmt.atual.get(params.docId) : stmt.revisao.get(params.docId, params.rev);
      } catch (erro) {
        throw traduzirSqlite(erro);
      }
      if (!row) throw erroDominio(404, 'nao_encontrado');
      return JSON.parse(row.corpo);
    },
    fechar() {
      if (fechado) return;
      db.close();
      fechado = true;
    },
  };
}
