// Assinaturas (D503) · extensão PROPOSTA do Automático. Função pura: sem arquivo, sem rede, sem processo.
// Não está ligada: o patch que a chama em modelos/escolher.mjs está em patch_automatico.diff, não aplicado.
// A tabela classe → assinatura é dado da política (`politica.assinaturas`); vazia, o Automático nunca sai do modelo local.
export const PREFIXO = 'assinatura:'; // modo fixado numa assinatura: "assinatura:<id>"

// entrada = { classe, nomeClasse, classeFixa, privacidade: { confidencial, tipos }, modo, tabela: { classe: id }, catalogo: [{ id, nome, nuvem, estado }] }
// saída  = { id: <assinatura> | null, motivo?, recusa?: true (modo fixado que não pode ser atendido), aviso? (tabela ignorada) }
export function proporAssinatura({ classe, nomeClasse = classe, classeFixa = false, privacidade = {}, modo = 'auto', tabela = {}, catalogo = [] } = {}) {
  const fixada = typeof modo === 'string' && modo.startsWith(PREFIXO) ? modo.slice(PREFIXO.length) : null;
  if (modo !== 'auto' && !fixada) return { id: null }; // modelo local fixado: não é assunto daqui
  const id = fixada ?? tabela?.[classe];
  if (!id) return { id: null };
  const nao = (motivo) => (fixada ? { id: null, recusa: true, motivo } : { id: null, aviso: `a tabela aponta ${nomeClasse} para a assinatura ${id}, mas ${motivo}: fica no modelo local` });
  const a = catalogo.find((x) => x?.id === id);
  if (!a) return nao('ela não está instalada ou ainda não é suportada');
  // R0 passa a valer: confidencial nunca sai para a nuvem, nem por modo fixado.
  if (a.nuvem !== false && privacidade.confidencial) return nao(`a conversa é confidencial (${(privacidade.tipos || []).join(', ') || 'marcada'}) e ${a.nome} é nuvem`);
  if (!fixada && classeFixa) return nao('essa classe não troca de motor');
  if (a.estado === 'precisa_entrar') return nao(`${a.nome} precisa de login`);
  return { id, motivo: fixada ? `assinatura fixada nesta conversa: ${a.nome}` : `${nomeClasse}: ${a.nome} pela tabela de assinaturas` };
}
