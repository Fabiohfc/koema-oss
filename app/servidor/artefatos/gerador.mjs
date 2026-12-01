export function criarGeradorArtefatos(gerador) {
  async function gerar({ prompt, htmlAnterior, destino }) {
    const escolhido = await gerador.resolver(destino && typeof destino === 'object' ? destino : undefined);
    const esquema = {
      type: 'object', properties: { html: { type: 'string', minLength: 1 } },
      required: ['html'], additionalProperties: false,
    };
    const instrucao = 'Produza um artefato interativo HTML/CSS/JS em um único arquivo offline. ' +
      'Use somente recursos embutidos, sem rede. Responda exclusivamente JSON com o campo html. ' +
      'O código roda em iframe isolado e não tem acesso ao computador ou aos dados do aplicativo.';
    const resposta = await gerador.gerarTexto({
      prompt: instrucao + '\n\nPedido\n' + prompt +
        (htmlAnterior ? '\n\nArtefato atual para revisão\n' + htmlAnterior : ''),
      destino: escolhido, esquema, sistemaTexto: instrucao,
    });
    const objeto = JSON.parse(resposta.texto);
    if (typeof objeto?.html !== 'string' || !objeto.html.trim()) throw new Error('resposta vazia de HTML');
    return { html: objeto.html, destino: resposta.destino };
  }
  return gerar;
}
