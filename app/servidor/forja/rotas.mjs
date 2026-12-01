// D490 (segunda metade) · rotas da Forja para ligar na ponte (ver INTEGRACAO.md). Como em modulos/rotas.mjs: este arquivo não
// confere Host, Origin nem token. A ponte chama `get` depois da trava de Host e põe `escrita` na tabela ESCRITA dela.
// Tudo em `escrita` é AÇÃO DA TELA: é a única porta por onde um pedido nasce, um plano é decidido e um módulo é instalado.
import { RE_ARQUIVO } from '../modulos/manifesto.mjs';
import { cabecalhosModulo, AVISO_NAVEGADOR } from '../modulos/rotas.mjs';

const RE_PREVIA = /^\/m\/~([0-9a-f]{16})\/p\/(.{1,120})$/;
const SO = (corpo, chaves) => corpo && typeof corpo === 'object' && !Array.isArray(corpo) && Object.keys(corpo).every((k) => chaves.includes(k));

export function criarRotasForja({ forja, cabecalhos, autoriza = () => false }) {
  const json = (res, status, dado) => { res.writeHead(status, { ...cabecalhos, 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(dado)); return true; };
  const erro = (res, e) => { if (!Number.isInteger(e?.status)) { console.error(e); return json(res, 500, { erro: 'falha interna' }); } return json(res, e.status, { erro: e.message, ...e.extra }); };
  // chave fora da lista = 400 (não existe campo "aprovado", "auditor" ou "alvo" vindo da tela). `anda`: dispara o que é automático, sem esperar.
  const escreve = (chaves, fn, anda = false) => async (_req, res, corpo) => {
    if (!SO(corpo, chaves)) return json(res, 400, { erro: 'pedido inválido' });
    try {
      const r = await fn(corpo);
      if (anda) forja.avancar(r.id).catch(() => {}); // a falha fica na linha do tempo do pedido (evento `erro`); "Retomar" tenta de novo
      return json(res, 200, { ok: true, ...r });
    } catch (e) { return erro(res, e); }
  };
  return {
    escrita: {
      '/api/k/forja/criar': escreve(['pedido'], (c) => forja.criar({ pedido: c.pedido }), true),
      '/api/k/forja/retomar': escreve(['id'], (c) => ({ id: forja.pedido(c.id).id }), true),
      '/api/k/forja/plano': escreve(['id', 'decisao', 'texto', 'confirmacao', 'nota', 'arquivos'], (c) => forja.decidirPlano(c.id, { ...c, texto: c.confirmacao ?? c.texto }), true),
      '/api/k/forja/previa/abrir': escreve(['id'], (c) => forja.abrirPrevia(c.id)),
      '/api/k/forja/previa/fechar': escreve(['id'], (c) => forja.fecharPrevia(c.id)),
      '/api/k/forja/aprovar': escreve(['id', 'confirmacao', 'sha'], (c) => forja.aprovar(c.id, c)),
      '/api/k/forja/desfazer': escreve(['id'], (c) => forja.desfazer(c.id)),
      '/api/k/forja/cancelar': escreve(['id'], (c) => forja.cancelar(c.id)),
    },
    // Devolve false quando o pedido não é daqui. Chamar para GET já passado pela trava de Host e ANTES de ROTAS_MODULOS.get
    // (que responde 404 a todo /m/ que não conhece).
    async get(req, res) {
      const bruto = String(req.url || '');
      if (bruto === '/api/k/forja') { try { return json(res, 200, forja.listar()); } catch (e) { return erro(res, e); } }
      if (bruto === '/api/k/forja/pedido' || bruto.startsWith('/api/k/forja/pedido?')) {
        const id = new URLSearchParams(bruto.includes('?') ? bruto.slice(bruto.indexOf('?') + 1) : '').get('id');
        if (!id) return json(res, 400, { erro: 'Informe o pedido que deseja consultar.' });
        try { return json(res, 200, forja.pedido(id)); } catch (e) { return erro(res, e); }
      }
      if (bruto.startsWith('/api/k/forja')) return json(res, 404, { erro: 'não encontrado' });
      if (!bruto.startsWith('/m/~')) return false;
      const m = RE_PREVIA.exec(bruto); // caminho CRU: `..`, `%2e` e interrogação não casam
      if (!autoriza(req, m ? `/m/~${m[1]}/p/` : '')) return json(res, 403, { erro: AVISO_NAVEGADOR, exige_app: true });
      const a = m && RE_ARQUIVO.test(m[2]) ? forja.arquivoPrevia(m[1], m[2]) : null;
      if (!a) return json(res, 404, { erro: 'não encontrado' });
      // os MESMOS cabeçalhos do quadro de módulo instalado (origem opaca, sem rede, só o próprio prefixo), presos a /m/~<ident>/p/
      res.writeHead(200, { ...cabecalhosModulo(req.headers.host, `~${m[1]}`, 'p'), 'content-type': a.tipo, 'content-length': a.dado.length });
      res.end(a.dado);
      return true;
    },
  };
}
