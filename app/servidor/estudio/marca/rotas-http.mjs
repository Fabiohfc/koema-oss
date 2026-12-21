// Tradução da infraestrutura do OD067: o OD registra as rotas de marca num `express.Application` (req/res, `:id`,
// `express.json`, `res.sendFile`). A Koema não tem express (sem dependência nova): este é o mínimo de app HTTP que
// as rotas usam — get/post/delete com `:param`, corpo JSON com teto por rota, `res.status().json()` e `sendFile`.
// `comTravasKoema` põe na frente as mesmas travas do roteador da ponte (host, origem, token, só leitura).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MIME = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
};
const LIMITE_PADRAO = 4 * 1024 * 1024;

function rotaParaRegex(rota) {
  const nomes = [];
  const fonte = rota.split('/').map(parte => {
    if (!parte.startsWith(':')) return parte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    nomes.push(parte.slice(1));
    return '([^/]+)';
  }).join('/');
  return { regex: new RegExp(`^${fonte}/?$`), nomes };
}

// Os auxiliares de resposta que as rotas do OD usam do express.
function vestirResposta(res) {
  res.status = codigo => {
    res.statusCode = codigo;
    return res;
  };
  res.json = dado => {
    if (!res.getHeader('content-type')) res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(dado));
    return res;
  };
  // Como `res.sendFile(path, { dotfiles: 'allow' }, cb)`: erro de leitura vai para o callback, sem resposta parcial.
  res.sendFile = (arquivo, _opcoes, callback = () => {}) => {
    fs.stat(arquivo, (erro, stat) => {
      if (erro || !stat.isFile()) {
        callback(erro || Object.assign(new Error('not a file'), { code: 'EISDIR' }));
        return;
      }
      const tipo = MIME[path.extname(arquivo).toLowerCase()] || 'application/octet-stream';
      res.setHeader('content-type', tipo);
      res.setHeader('content-length', stat.size);
      fs.createReadStream(arquivo).on('error', callback).pipe(res);
    });
  };
  return res;
}

async function lerCorpoJson(req, limite) {
  const tipo = String(req.headers['content-type'] || '');
  if (!/^application\/json/i.test(tipo)) return { corpo: undefined };
  const partes = [];
  let bytes = 0;
  for await (const parte of req) {
    bytes += parte.length;
    if (bytes > limite) return { status: 413, erro: 'request entity too large' };
    partes.push(parte);
  }
  const bruto = Buffer.concat(partes).toString('utf8');
  if (!bruto) return { corpo: {} };
  try {
    return { corpo: JSON.parse(bruto) };
  } catch {
    return { status: 400, erro: 'invalid JSON body' };
  }
}

export function criarAppHttp() {
  const rotas = [];
  const registrar = metodo => (rota, handler, { limiteCorpo = LIMITE_PADRAO } = {}) => {
    rotas.push({ metodo, ...rotaParaRegex(rota), handler, limiteCorpo });
  };
  const achar = req => {
    const caminho = new URL(req.url, 'http://local').pathname;
    return rotas.find(r => r.metodo === req.method && r.regex.test(caminho));
  };
  return {
    get: registrar('GET'),
    post: registrar('POST'),
    patch: registrar('PATCH'),
    delete: registrar('DELETE'),
    casa: req => Boolean(achar(req)),
    // Devolve false quando nenhuma rota casa (quem chama segue o próprio fluxo).
    async atende(req, res) {
      const url = new URL(req.url, 'http://local');
      const rota = achar(req);
      if (!rota) return false;
      const valores = rota.regex.exec(url.pathname).slice(1);
      req.params = Object.fromEntries(rota.nomes.map((nome, i) => [nome, decodeURIComponent(valores[i])]));
      req.query = Object.fromEntries(url.searchParams);
      req.get = nome => req.headers[String(nome).toLowerCase()];
      vestirResposta(res);
      const lido = await lerCorpoJson(req, rota.limiteCorpo);
      if (lido.status) {
        res.status(lido.status).json({ error: lido.erro });
        return true;
      }
      req.body = lido.corpo;
      await rota.handler(req, res);
      return true;
    },
  };
}

// Mesmas travas de `criarRoteador` (onda2/comum.mjs): host aceito, sem origem estrangeira, token da sessão
// (na leitura também por `kt` na URL, para <img src> do logo); escrita exige Origin local e respeita o só leitura.
export function comTravasKoema(app, { hosts, token, soLeitura = false }) {
  const json = (res, status, dado) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(dado));
    return true;
  };
  const local = v => typeof v === 'string' && hosts.has(v.replace(/^http:\/\//, ''));
  const igual = (a, b) => {
    const x = Buffer.from(String(a || ''));
    const y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };
  return async function atende(req, res) {
    const url = new URL(req.url, 'http://local');
    if (!app.casa(req)) return false;
    if (!hosts.has(req.headers.host || '')) return json(res, 403, { erro: 'host não permitido' });
    const origem = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    if ((origem && !local(origem)) || (site && site !== 'same-origin' && site !== 'none')) {
      return json(res, 403, { erro: 'origem não permitida' });
    }
    const leitura = req.method === 'GET';
    if (!igual(req.headers['x-koema-token'] || (leitura ? url.searchParams.get('kt') : ''), token)) {
      return json(res, 403, { erro: 'token ausente ou inválido' });
    }
    if (!leitura && !local(origem)) return json(res, 403, { erro: 'origem não permitida' });
    if (!leitura && soLeitura) return json(res, 403, { erro: 'modo só leitura: escrita desligada nesta instância' });
    return app.atende(req, res);
  };
}

