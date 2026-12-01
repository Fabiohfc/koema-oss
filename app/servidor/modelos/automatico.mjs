// Onda 29c (defeito 2) · UM lugar só decide "quem responde quando não há modelo local pronto": fonte ligada (chave já
// configurada) → assinatura conectada, na ordem do catálogo → senão o erro que diz o que falta. Conversa (pessoa na
// cadeira, só precisa decidir A CADA pedido) e o montador de automações por conversa (gerarFluxo, servidor/fluxos/motor.mjs)
// usam esta mesma função: nenhum dos dois reescreve a regra. Execução AGENDADA de um fluxo (sem a pessoa olhando) NÃO entra
// aqui — ela continua "adiando" por padrão (servidor/fluxos/motor.mjs, item `comModelo`): mandar dado para fora sem a pessoa
// ter decidido isso antes é o oposto do que este arquivo resolve.
// Nada aqui chama rede nem fala com o motor: é só a escolha, pura, a partir do que a ponte já sabe (fontes e assinaturas).
export function decidirAutomatico({ fontes = [], assinaturas = [] } = {}) {
  const fonte = fontes.find((f) => f?.ligada === true);
  if (fonte) return { tipo: 'fonte', fonte };
  const assinatura = assinaturas.find((a) => a?.estado === 'conectado' && a?.bloqueada !== true);
  if (assinatura) return { tipo: 'assinatura', assinatura };
  return { tipo: 'erro', motivo: 'Sem modelo para responder: carregue um modelo, ou escolha uma assinatura ou uma fonte.' };
}
