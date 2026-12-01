// Escolha por conversa no servidor: recarregar ou abrir outro aparelho usa a
// mesma conta. Guarda só o ID e a ficha pública; credenciais nunca entram no log.
import { recusa } from '../onda2/comum.mjs';
import { ID_SESSAO, origemDeEscolhaLegada } from '../harness/log.mjs';

export function criarEscolhaAssinatura({ logDe, catalogo }) {
  const log = id => { if (!ID_SESSAO.test(String(id))) recusa(400, 'identificador de conversa inválido'); return logDe(id); };
  const ficha = async (id, sessao) => {
    const a = (await catalogo({ conversa: sessao })).assinaturas.find(a => a.id === id);
    if (!a) recusa(404, 'a assinatura escolhida não está disponível; escolha outra no seletor');
    if (a.bloqueada) recusa(403, a.bloqueio || 'assinatura bloqueada para esta conversa');
    return { id: a.id, nome: a.nome, nuvem: a.nuvem };
  };
  return {
    async ler(sessao) {
      const eventos = log(sessao).eventos();
      const e = eventos.findLast(e => e.type === 'ui.escolha_assinatura') ??
        eventos.findLast(e => ['ui.motor_assinatura', 'ui.assinatura'].includes(e.type));
      if (!e || !e.payload?.id) return { escolha: null };
      return { escolha: await ficha(e.payload.id, sessao) };
    },
    async definir({ sessao, assinatura }, origem) {
      const l = log(sessao);
      if (assinatura !== null && typeof assinatura !== 'string') recusa(400, 'assinatura inválida');
      const escolha = assinatura === null ? null : await ficha(assinatura, sessao);
      // O rótulo do cliente não é identidade e não precisa ir para o log.
      const origemLog = origemDeEscolhaLegada(origem) ? 'cliente' : origem || 'tela';
      l.acrescenta('ui.escolha_assinatura', escolha || { id: null }, { origem: origemLog });
      return { escolha };
    },
  };
}
