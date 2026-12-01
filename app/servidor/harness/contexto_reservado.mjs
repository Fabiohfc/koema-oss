import { detectar } from '../modelos/escolher.mjs';

export const RETIDO_LOCAL = '[Leitura reservada retida somente neste computador. Seu conteúdo não foi enviado a este modelo. Não invente o que ela contém nem repita a consulta; se ela for indispensável, explique que é necessário um modelo local.]';

export function reterLeiturasReservadas(mensagens = []) {
  const retidos = [];
  const marcas = texto => [...new Set([...detectar({ fala: texto }), ...detectar({ fala: texto.toLowerCase() })])];
  const reter = (texto, indice, origem) => {
    if (typeof texto !== 'string') return texto;
    const tipos = marcas(texto);
    if (!tipos.length) return texto;
    retidos.push({ indice, origem, tipos });
    return RETIDO_LOCAL;
  };
  const resultado = mensagens.map((mensagem, indice) => {
    if (mensagem.role === 'tool') return { ...mensagem, content: reter(mensagem.content, indice, 'ferramenta') };
    if (mensagem.role === 'assistant' && Array.isArray(mensagem.tool_calls)) return {
      ...mensagem, tool_calls: mensagem.tool_calls.map(chamada => {
        const argumentos = chamada.function?.arguments;
        if (typeof argumentos !== 'string' || !marcas(argumentos).length) return chamada;
        reter(argumentos, indice, 'argumentos_de_ferramenta');
        return { ...chamada, function: { ...chamada.function, arguments: JSON.stringify({ retido_localmente: true }) } };
      }),
    };
    if (mensagem.role === 'user' && typeof mensagem.content === 'string') return {
      ...mensagem,
      content: mensagem.content.replace(/\n\n\[INVENTÁRIO LOCAL\]\n[\s\S]*?\n\[\/INVENTÁRIO LOCAL\]/g, '')
        .replace(/\[(ESTADO DA SESSÃO|RESUMOS DA SESSÃO)[\s\S]*?\[\/(?:ESTADO|RESUMOS)\]/g,
        bloco => reter(bloco, indice, 'contexto_derivado')),
    };
    return mensagem;
  });
  return { mensagens: resultado, retidos };
}
