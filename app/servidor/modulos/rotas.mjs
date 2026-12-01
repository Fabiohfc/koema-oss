// D490 · rotas dos módulos para ligar na ponte (ver INTEGRACAO.md). Este arquivo não abre porta nem confere Host, Origin ou token:
// isso continua sendo da ponte, que chama `get` depois da trava de Host e põe `escrita` na tabela ESCRITA dela (Origin + JSON + token).

// Código só é servido à sessão criada pelo processo principal, que injeta a
// chave recebida pelo canal privado pai/filho. CSP é uma defesa adicional.
import crypto from 'node:crypto';
import { RE_ARQUIVO } from './manifesto.mjs';
export const AVISO_NAVEGADOR = 'Módulos com código só abrem no app Koema, que isola cada um da internet.';
export function autorizaVista(chave) {
  return (req, prefixo) => {
    const recebida = req.headers?.['x-koema-app'];
    return typeof chave === 'string' && /^[a-f0-9]{64}$/.test(chave) && typeof recebida === 'string' && /^[a-f0-9]{64}$/.test(recebida)
      && crypto.timingSafeEqual(Buffer.from(chave), Buffer.from(recebida)) && req.headers['x-koema-modulo'] === prefixo;
  };
}
export function cabecalhosModulo(host, nome, versao, rede = []) {
  const p = `http://${host}/m/${nome}/${versao}/`;
  return {
    'content-security-policy': `sandbox allow-scripts; default-src 'none'; script-src ${p}; style-src ${p}; img-src ${p}${rede.map((h) => ` https://${h}`).join('')}; font-src ${p}; connect-src ${rede.length ? rede.map((h) => `https://${h}`).join(' ') : "'none'"}; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), fullscreen=(), payment=(), usb=(), serial=(), hid=(), clipboard-read=(), clipboard-write=()',
    'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store',
  };
}

const SO = (corpo, chaves) => corpo && typeof corpo === 'object' && !Array.isArray(corpo) && Object.keys(corpo).every((k) => chaves.includes(k));

// modulos: o que criarModulos devolve · cabecalhos: os CABECALHOS da ponte (vão em toda resposta JSON e em todo 404 daqui)
export function criarRotasModulos({ modulos, cabecalhos, autoriza = () => false }) {
  const json = (res, status, dado) => { res.writeHead(status, { ...cabecalhos, 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(dado)); return true; };
  const erro = (res, e) => { if (!Number.isInteger(e?.status)) { console.error(e); return json(res, 500, { erro: 'falha interna' }); } return json(res, e.status, { erro: e.message, ...e.extra }); };
  // chave fora da lista no pedido = pedido inválido (nenhum campo "aprovado", "auditor" ou parecido tem efeito: nem é lido)
  const escreve = (chaves, fn) => async (_req, res, corpo) => {
    if (!SO(corpo, chaves)) return json(res, 400, { erro: 'pedido inválido' });
    try { return json(res, 200, { ok: true, ...(await fn(corpo)) }); } catch (e) { return erro(res, e); }
  };
  return {
    escrita: {
      '/api/k/modulos/ligar': escreve(['nome'], (c) => modulos.ligar(c.nome)),
      '/api/k/modulos/desligar': escreve(['nome'], (c) => modulos.desligar(c.nome)),
      '/api/k/modulos/instalar': escreve(['candidata', 'confirmacao'], (c) => modulos.instalar(c)),
      '/api/k/modulos/remover': escreve(['nome', 'confirmacao'], (c) => modulos.remover(c)),
      '/api/k/modulos/desfazer': escreve([], () => modulos.desfazer()),
      '/api/k/modulos/rede': escreve(['nome', 'host', 'permitir', 'confirmacao'], (c) => modulos.rede(c)),
    },
    // Devolve false quando o pedido não é daqui. Chamar só para GET já passado pela trava de Host.
    async get(req, res) {
      const bruto = String(req.url || ''); // caminho CRU: `..`, `%2e`, barra invertida e interrogação não casam com nada abaixo
      if (bruto === '/api/k/modulos') { try {
        return json(res, 200, modulos.listar());
      } catch (e) { return erro(res, e); } }
      if (bruto.startsWith('/api/k/modulos/leitura?')) {
        const q = new URLSearchParams(bruto.slice(bruto.indexOf('?') + 1));
        try { return json(res, 200, await modulos.ler(q.get('nome'), q.get('leitura'))); } catch (e) { return erro(res, e); }
      }
      if (bruto.startsWith('/api/k/modulos')) return json(res, 404, { erro: 'não encontrado' });
      if (bruto !== '/m' && !bruto.startsWith('/m/')) return false;
      const leitura = /^\/m\/([a-z][a-z0-9-]{1,30}[a-z0-9])\/(\d{1,4}\.\d{1,4}\.\d{1,4})\/@ler\/([a-z.]{1,80})$/.exec(bruto);
      if (leitura) {
        if (!autoriza(req, `/m/${leitura[1]}/${leitura[2]}/`)) return json(res, 403, { erro: AVISO_NAVEGADOR });
        try {
          if (!modulos.listar().modulos.some((m) => m.nome === leitura[1] && m.versao === leitura[2] && m.ligado)) return json(res, 403, { erro: 'Módulo desligado.' });
          return json(res, 200, await modulos.ler(leitura[1], leitura[3]));
        } catch (e) { return erro(res, e); }
      }
      const rede = /^\/m\/([a-z][a-z0-9-]{1,30}[a-z0-9])\/(\d{1,4}\.\d{1,4}\.\d{1,4})\/@rede$/.exec(bruto);
      if (rede) {
        if (!autoriza(req, `/m/${rede[1]}/${rede[2]}/`)) return json(res, 403, { erro: AVISO_NAVEGADOR });
        const m = modulos.listar().modulos.find((m) => m.nome === rede[1] && m.versao === rede[2] && m.ligado);
        return m ? json(res, 200, { hosts: m.rede_aprovada ?? [] }) : json(res, 403, { erro: 'Módulo desligado.' });
      }
      const m = /^\/m\/([a-z][a-z0-9-]{1,30}[a-z0-9])\/(\d{1,4}\.\d{1,4}\.\d{1,4})\/(.{1,120})$/.exec(bruto);
      if (!autoriza(req, m ? `/m/${m[1]}/${m[2]}/` : '')) return json(res, 403, { erro: AVISO_NAVEGADOR, exige_app: true });
      const a = m && RE_ARQUIVO.test(m[3]) ? modulos.arquivo(m[1], m[2], m[3]) : null;
      if (!a) return json(res, 404, { erro: 'não encontrado' });
      const hosts = modulos.listar().modulos.find((v) => v.nome === m[1] && v.versao === m[2])?.rede_aprovada ?? [];
      res.writeHead(200, { ...cabecalhosModulo(req.headers.host, m[1], m[2], hosts), 'content-type': a.tipo, 'content-length': a.dado.length });
      res.end(a.dado); return true;
    },
  };
}
