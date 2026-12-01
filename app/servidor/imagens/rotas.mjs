// Imagens · rotas sobre o `criarRoteador` da D484 (onda2/comum.mjs): leitura = GET; escrita = POST com Host, Origin, token e
// fora do modo só leitura. O roteador casa caminho exato e só devolve JSON, então:
//   - `trabalho/:id` é `trabalho?id=`;
//   - os BYTES da imagem saem por `atendeArquivo` (GET /api/k/imagens/arquivo/<id>), que a ponte chama antes do roteador.
import fs from 'node:fs';

export const P = '/api/k/imagens';
export function registrar(roteador, imagens, { cabecalhos = {} } = {}) {
  roteador.leitura(`${P}/estado`, () => imagens.estado());
  roteador.leitura(`${P}/trabalho`, (q) => imagens.trabalho(q.get('id')));
  roteador.leitura(`${P}/trabalhos`, () => ({ trabalhos: imagens.trabalhos() }));
  roteador.leitura(`${P}/biblioteca`, (q) => imagens.biblioteca({ pagina: q.get('pagina'), por: q.get('por'), busca: q.get('busca') }));
  roteador.leitura(`${P}/imagem`, (q) => imagens.arquivo(q.get('id')).ficha ?? { id: q.get('id'), origem: 'origem desconhecida (imagem sem registro ao lado)' });
  roteador.escrita(`${P}/gerar`, async (c) => { const r = await imagens.gerar(c); return { ...r, ler: { rota: `${P}/trabalho`, id: r.trabalho } }; });
  roteador.escrita(`${P}/cancelar`, (c) => imagens.cancelar(c));
  const json = (res, status, dado) => { res.writeHead(status, { ...cabecalhos, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(dado)); return true; };
  // Devolve false quando a rota não é daqui. Mesma trava de leitura do roteador: só o Host da lista.
  const atendeArquivo = async (req, res) => {
    const m = new RegExp(`^${P}/arquivo/([^/]+)$`).exec(new URL(req.url, 'http://local').pathname);
    if (!m) return false;
    if (!roteador.hosts.has(req.headers.host || '')) return json(res, 403, { erro: 'host não permitido' });
    if (req.method !== 'GET') return json(res, 405, { erro: 'método não permitido' });
    let a;
    try { a = imagens.arquivo(decodeURIComponent(m[1])); } catch (e) { return json(res, e.status || 500, { erro: e.status ? e.message : 'falha interna' }); }
    // a imagem de um id nunca muda: pode ficar no cache da janela
    res.writeHead(200, { ...cabecalhos, 'content-type': a.tipo, 'content-length': a.bytes, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
    fs.createReadStream(a.caminho).pipe(res);
    return true;
  };
  return { imagens, atendeArquivo };
}
