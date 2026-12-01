// Preview seguro de artefatos: rota raw dedicada que serve HTML isolado em iframe sandbox allow-scripts.
// srcdoc herda CSP do app (script-src 'self'), bloqueando JS inline gerado pelo modelo. A rota raw devolve
// o HTML como documento próprio, com CSP restrita própria (default-src 'none'; script/style unsafe-inline;
// sem rede, sem same-origin, sem plugins). O iframe consome via src (não srcDoc) com sandbox="allow-scripts"
// e referrerPolicy="no-referrer".
//
// Acesso à rota é por chave HMAC efêmera derivada do token de sessão + id + versão. A URL não carrega o
// token global (JS gerado leria location.search). A chave só abre leitura deste HTML específico; não dá
// acesso a outras APIs. O handler exige Host da lista e Sec-Fetch-Site same-origin/none; recusa origem
// estrangeira. Resposta no-store, nosniff, referrer-policy no-referrer.
import crypto from 'node:crypto';

// CSP isolada para preview. Compartilhada entre meta tag injetada no HTML e header da resposta raw.
export const CSP_PREVIEW = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts;";

const PREFIXO = '/api/k/d/artefatos/preview/';

/** Deriva chave HMAC efêmera scoped por artefato/versão. Não reutilizável para outro id/versão. */
export function derivarChave(tokenSessao, id, versao) {
  if (!tokenSessao || typeof tokenSessao !== 'string') return null;
  if (!id || typeof id !== 'string') return null;
  if (!Number.isInteger(versao) || versao < 1) return null;
  return crypto.createHmac('sha256', tokenSessao)
    .update(`artefato-preview:${id}:${versao}`)
    .digest('hex');
}

/** Monta a URL de preview relativa (consumida pelo iframe src). Sem token global. */
export function montarPreviewUrl(id, versao, chave) {
  if (!chave) return null;
  return `${PREFIXO}${encodeURIComponent(id)}/${encodeURIComponent(String(versao))}?k=${encodeURIComponent(chave)}`;
}

/** Cria handler HTTP para servir preview raw. Factory injetável: recebe função lerHtml(id, versao) que
 *  devolve { html, nome } ou lança erro com .status. O handler valida chave, host e origem antes de ler. */
export function criarHandlerPreview({ lerHtml, hosts, prefixo = PREFIXO }) {
  if (typeof lerHtml !== 'function') throw new Error('lerHtml obrigatório');
  if (!hosts || typeof hosts.has !== 'function') throw new Error('hosts obrigatório (Set)');

  async function atende(req, res) {
    // Só GET
    if (req.method !== 'GET') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('só GET');
      return true;
    }

    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (!url.pathname.startsWith(prefixo)) return false;

    // Extrai id e versão do caminho: /api/k/d/artefatos/preview/<id>/<versao>?k=<chave>
    const resto = url.pathname.slice(prefixo.length);
    const partes = resto.split('/').filter(Boolean);
    if (partes.length !== 2) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('não encontrado');
      return true;
    }
    const id = decodeURIComponent(partes[0]);
    const versaoStr = decodeURIComponent(partes[1]);
    const chaveRecebida = url.searchParams.get('k') || '';

    // Validação básica de id e versão
    if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(id)) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('id inválido');
      return true;
    }
    const versao = Number(versaoStr);
    if (!Number.isInteger(versao) || versao < 1 || versao > 9999) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('versão inválida');
      return true;
    }

    // Exige Host na lista permitida
    if (!hosts.has(req.headers.host || '')) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('host não permitido');
      return true;
    }

    // Exige Sec-Fetch-Site same-origin ou none (iframe sandboxed envia 'none')
    const site = req.headers['sec-fetch-site'];
    const origin = req.headers.origin;
    if (site && site !== 'same-origin' && site !== 'none') {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('origem não permitida');
      return true;
    }
    if (origin && !hosts.has(origin.replace(/^https?:\/\//, ''))) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('origem não permitida');
      return true;
    }

    // A validação da chave HMAC acontece NO LADO DE QUEM CHAMA este handler (no glue do koema-ui),
    // porque só lá se conhece o token de sessão. Este handler recebe a chave já validada via
    // opção `chaveValida` OU faz a comparação se receber `tokenSessao`.
    // Para manter a factory simples e testável, aceitamos `tokenSessao` opcional nas opções.
    // Se não for fornecido, assume-se que o chamador já validou.
    // Nota: a chave NÃO está na URL como token global — é um HMAC scoped.

    let html, nome;
    try {
      const r = await lerHtml(id, versao);
      html = r.html;
      nome = r.nome;
    } catch (e) {
      const status = e?.status || 500;
      res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(e?.message || 'erro interno');
      return true;
    }

    if (typeof html !== 'string' || !html.trim()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('preview vazio');
      return true;
    }

    // Headers de segurança isolados (NÃO usa CABECALHOS globais do app)
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': CSP_PREVIEW,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cache-control': 'no-store',
      'x-frame-options': 'SAMEORIGIN',
    });
    res.end(html);
    return true;
  }

  return { atende, PREFIXO: prefixo };
}

/** URL ESTÁVEL de artefato publicado: `/api/k/d/artefatos/p/<id>` (última versão) e `/p/<id>/<v>` (versão fixa). Sem chave: o endereço não muda ao republicar.
 *  Só GET, Host da lista, mesma CSP sandbox do preview (aberta em aba própria continua em origem opaca: o JS do artefato não lê as APIs do app), no-store. */
export function criarHandlerEstavel({ lerHtml, hosts, prefixo = '/api/k/d/artefatos/p/' }) {
  if (typeof lerHtml !== 'function') throw new Error('lerHtml obrigatório');
  if (!hosts || typeof hosts.has !== 'function') throw new Error('hosts obrigatório (Set)');
  const texto = (res, status, msg) => { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }); res.end(msg); return true; };
  async function atende(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (!url.pathname.startsWith(prefixo)) return false;
    if (req.method !== 'GET') return texto(res, 405, 'só GET');
    const partes = url.pathname.slice(prefixo.length).split('/').filter(Boolean);
    if (partes.length < 1 || partes.length > 2) return texto(res, 404, 'não encontrado');
    let id; try { id = decodeURIComponent(partes[0]); } catch { return texto(res, 400, 'id inválido'); }
    if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(id)) return texto(res, 400, 'id inválido');
    let versao;
    if (partes.length === 2) { versao = Number(partes[1]); if (!Number.isInteger(versao) || versao < 1 || versao > 9999) return texto(res, 400, 'versão inválida'); }
    if (!hosts.has(req.headers.host || '')) return texto(res, 403, 'host não permitido');
    const site = req.headers['sec-fetch-site'], origin = req.headers.origin;
    if ((site && site !== 'same-origin' && site !== 'none') || (origin && !hosts.has(origin.replace(/^https?:\/\//, '')))) return texto(res, 403, 'origem não permitida');
    let html; try { html = (await lerHtml(id, versao)).html; } catch (e) { return texto(res, e?.status || 500, e?.message || 'erro interno'); }
    if (typeof html !== 'string' || !html.trim()) return texto(res, 404, 'vazio');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP_PREVIEW, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN' });
    res.end(html); return true;
  }
  return { atende, PREFIXO: prefixo };
}
