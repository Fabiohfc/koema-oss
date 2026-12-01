import crypto from 'node:crypto';
import { exigeConfirmacao, recusa } from '../onda2/comum.mjs';
import { criarHandlerPreview } from '../artefatos/previa.mjs';

export const PREFIXO = '/api/k/d/projetos';
const chave = (token, id, versao) => crypto.createHmac('sha256', token).update(`projeto:${id}:${versao}`).digest('hex');

function argsHistorico(parametros, comVersao) {
  const campos = comVersao ? ['id', 'nome', 'revId'] : ['id', 'nome'];
  const nomes = [...parametros.keys()];
  if (nomes.length !== campos.length || !campos.every(c => nomes.includes(c)))
    recusa(400, 'Informe apenas o projeto, arquivo e, para fonte, o ID de revisão.');
  return Object.fromEntries(parametros);
}

export function registrarProjetos(roteador, projetos, { token, hosts }) {
  roteador.leitura(`${PREFIXO}/listar`, () => ({ projetos: projetos.listar() }));
  roteador.leitura(`${PREFIXO}/motores`, () => projetos.motores());
  roteador.leitura(`${PREFIXO}/mensagens`, parametros => projetos.mensagens(parametros.get('id')));
  roteador.leitura(`${PREFIXO}/estado`, async parametros => {
    const estado = await projetos.estado(parametros.get('id'));
    const previa = estado.projeto.previas?.at(-1);
    return { ...estado, ultima_previa: previa ? { ...previa, preview_url: `${PREFIXO}/preview/${estado.projeto.id}/${previa.versao}?k=${chave(token, estado.projeto.id, previa.versao)}` } : null };
  });
  roteador.leitura(`${PREFIXO}/arquivo`, parametros => projetos.arquivo({ id: parametros.get('id'), nome: parametros.get('nome') }));
  roteador.leitura(`${PREFIXO}/versoes`, params => projetos.listarVersoesHtml(argsHistorico(params, false)));
  roteador.leitura(`${PREFIXO}/versao`, params => projetos.lerVersaoHtml(argsHistorico(params, true)));
  roteador.escrita(`${PREFIXO}/criar`, entrada => projetos.criar(entrada));
  roteador.escrita(`${PREFIXO}/ligar`, () => projetos.ligar());
  roteador.escrita(`${PREFIXO}/fonte`, entrada => projetos.fonte(entrada), { limiteCorpo: 2 * 1024 * 1024 });
  roteador.escrita(`${PREFIXO}/executar`, entrada => {
    exigeConfirmacao(entrada, projetos.resumoExecucao(entrada));
    return projetos.executar(entrada);
  });
  roteador.escrita(`${PREFIXO}/cancelar`, entrada => projetos.cancelar(entrada));
  roteador.escrita(`${PREFIXO}/exportar`, entrada => projetos.exportarHtml(entrada), { limiteCorpo: 2048 });
  roteador.escrita(`${PREFIXO}/reconciliar`, entrada => projetos.reconciliar(entrada));
  roteador.escrita(`${PREFIXO}/criar-html`, entrada => projetos.criarHtml(entrada), { limiteCorpo: 2048 });
  roteador.escrita(`${PREFIXO}/previa`, async entrada => {
    const versao = await projetos.previa(entrada);
    return { ...versao, preview_url: `${PREFIXO}/preview/${entrada.id}/${versao.versao}?k=${chave(token, entrada.id, versao.versao)}` };
  });
  const preview = criarHandlerPreview({ hosts, prefixo: `${PREFIXO}/preview/`, lerHtml: projetos.lerPrevia });
  return {
    PREFIXO: preview.PREFIXO,
    async atende(req, res) {
      const url = new URL(req.url, 'http://localhost');
      if (!url.pathname.startsWith(preview.PREFIXO)) return false;
      const partes = url.pathname.slice(preview.PREFIXO.length).split('/');
      const recebido = url.searchParams.get('k') || '';
      const esperado = partes.length === 2 && /^kp-[0-9a-f-]{36}$/.test(partes[0]) && /^[1-9][0-9]{0,3}$/.test(partes[1])
        ? chave(token, partes[0], Number(partes[1])) : '';
      if (!esperado || !/^[0-9a-f]{64}$/.test(recebido) || !crypto.timingSafeEqual(Buffer.from(recebido), Buffer.from(esperado))) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        res.end('chave de prévia inválida');
        return true;
      }
      return preview.atende(req, res);
    },
  };
}
