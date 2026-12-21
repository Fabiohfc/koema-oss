export function classificarFalha(erro) {
  const mensagem = String(erro?.message ?? erro ?? '');
  const status = Number(erro?.status || erro?.statusCode || erro?.cause?.status);
  const codigo = String(erro?.code || erro?.cause?.code || '');
  const falha = (tipo, titulo, orientacao, acao, podeRepetir = false) => ({ tipo, titulo, orientacao, acao, podeRepetir });
  if (codigo === 'MODELO_FIXADO_INELEGIVEL') return falha('modelo_inelegivel', 'O modelo fixado não pode responder a este pedido', 'Confira a disponibilidade e as permissões do modelo. Os passos já realizados continuam no histórico.', 'modelo');
  if (/confidencial|conte[uú]do reservado|nada foi enviado.*assinatura/i.test(mensagem)) return falha('privacidade', 'Este contexto precisa ficar neste computador', 'O histórico foi preservado e o conteúdo reservado fica nesta conversa. Para seguir, escolha um modelo local ou abra uma conversa nova (o reservado não vai para ela); não houve troca automática para outra conta.', 'modelo');
  if (/confirmação inválida|confirmacao invalida|aprovação.*venceu|pedido.*expir/i.test(mensagem)) return falha('aprovacao', 'A autorização não pôde ser usada', 'A ação não deve ser repetida automaticamente. Confira o resultado e solicite uma nova autorização apenas se ela ainda for necessária.', 'conferir');
  if (/nenhum modelo carregado|modelo.*não carregado|motor local não respondeu|sem modelo.*pronto/i.test(mensagem)) return falha('modelo_indisponivel', 'O modelo não está pronto', 'Escolha ou carregue um modelo no seletor. A conversa e os resultados anteriores continuam guardados.', 'modelo');
  if (status === 413 || /conversa grande demais|context.{0,35}(?:exceed|limit|length)|maximum.*tokens|contexto:|contexto.*(?:limiar|janela|limite)|too many tokens|prompt is too long|input.{0,20}too (?:long|large)/i.test(mensagem)) return falha('contexto', 'O contexto excedeu a capacidade do modelo', 'Compacte o contexto ou escolha um modelo com uma janela maior. O histórico original não foi apagado.', 'contexto');
  if (/teto de \d+ passos|teto de tempo por turno|teto de tokens da sessão/i.test(mensagem)) return falha('limite_execucao', 'O turno chegou ao limite de execução', 'Os passos concluídos continuam registrados. Confira-os antes de continuar, sem repetir ações já realizadas.', 'conferir');
  if (/repetição interrompida: três leituras consecutivas/i.test(mensagem)) return falha('repeticao', 'Interrompi uma leitura repetida sem progresso', 'Três leituras consecutivas devolveram o mesmo resultado. Os resultados estão preservados; confira-os antes de continuar.', 'conferir');
  if (/repetição interrompida/i.test(mensagem)) return falha('repeticao', 'Interrompi uma repetição que não estava avançando', 'A mesma operação falhou duas vezes sem um resultado novo. Confira a causa antes de pedir outra tentativa; as etapas anteriores continuam guardadas.', 'conferir');
  if (status === 401 || status === 403 || /precisa.*login|falta login|not logged in|invalid api key|recusou a chave|credencial.*(?:expir|inválid)/i.test(mensagem)) return falha('autenticacao', 'A conta ou permissão precisa de atenção', 'Reconecte a conta ou selecione outra fonte autorizada. Nenhum provedor foi trocado automaticamente.', 'modelo');
  if ([429, 500, 502, 503, 504].includes(status) || /ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN/.test(codigo)
    || /(?:HTTP|devolveu|status).{0,18}(?:429|500|502|503|504)\b|erro do lado dela \((?:429|50[0234])\)|fonte limitou o uso|fetch failed|socket hang up/i.test(mensagem)) return falha('temporaria', 'O serviço do modelo falhou temporariamente', 'Uma nova tentativa só é automática antes de chegar qualquer resposta ou pedido de ferramenta. Ações já executadas não são reenviadas.', 'tentar', true);
  if (/JSON|passo inválido|passo válido|fora da oferta|não planejou um avanço|ferramenta.*fora.*catálogo/i.test(mensagem)) return falha('protocolo', 'O modelo não respeitou o formato do executor', 'A saída inválida não foi executada. O histórico está preservado; escolha outro modelo compatível ou tente novamente após conferir o ponto de parada.', 'modelo');
  return falha('desconhecida', 'O turno parou e precisa de atenção', 'O histórico e os resultados concluídos foram preservados. Confira o detalhe antes de repetir qualquer ação.', 'conferir');
}

export async function* fluxoResiliente(motor, pedido, { aoRepetir = () => {}, esperar = async (ms, sinal) => {
  await new Promise((resolve, reject) => {
    if (sinal?.aborted) return reject(sinal.reason || new Error('Interrompido'));
    const terminar = () => { sinal?.removeEventListener('abort', cancelar); resolve(); };
    const timer = setTimeout(terminar, ms);
    const cancelar = () => { clearTimeout(timer); sinal?.removeEventListener('abort', cancelar); reject(sinal.reason || new Error('Interrompido')); };
    sinal?.addEventListener('abort', cancelar, { once: true });
  });
} } = {}) {
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    let recebeu = false;
    try {
      const pedidoDaTentativa = pedido.turnoAtivo ? { ...pedido, turnoAtivo: { ...pedido.turnoAtivo, tentativa } } : pedido;
      for await (const parte of motor(pedidoDaTentativa)) {
        if (!['oferta', 'retencao'].includes(parte.tipo)) recebeu = true;
        yield parte;
      }
      return;
    } catch (erro) {
      const falha = classificarFalha(erro);
      if (pedido.sinal?.aborted || recebeu || tentativa === 2 || !falha.podeRepetir) throw erro;
      aoRepetir({ tentativa: tentativa + 1, tipo: falha.tipo });
      await esperar(1000, pedido.sinal);
    }
  }
}
