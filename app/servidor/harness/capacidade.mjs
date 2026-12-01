// TIME-PORTATIL 1.1.4 (7.1; regras R3-C, R6-5, R7-4; F4): falta de capacidade do motor nunca termina o turno do portátil em erro.
// Classificação por frases conhecidas do seletor, do transporte e da rota privada; o que vai ao log e à tela é um motivo PÚBLICO fixo
// por categoria (nunca a mensagem bruta do provedor, que pode trazer endereço, token ou conteúdo). Outros erros seguem como erro.
const CATEGORIAS = [
  ['R1', /Rota privada revogada|Configure novamente o motor local/i, 'a leitura privada da pasta precisa que o motor local seja configurado de novo'],
  ['R1', /nenhum modelo local atende|vis[ãa]o (provada|confirmada)|n[ãa]o est[áa] no cat[áa]logo local/i, 'nenhum modelo local carregado atende este pedido'],
  ['R2', /ECONNREFUSED|ECONNRESET|fetch failed|socket hang up|erro do lado dela \(5\d\d\)|o motor (local )?n[ãa]o respondeu|motor est[áa] ocupado|respondendo outro pedido|resposta vazia/i, 'o motor local não respondeu'],
];
export function classificarCapacidade(msg) {
  const c = CATEGORIAS.find(([, re]) => re.test(String(msg ?? '')));
  return c ? { tipo: c[0], publico: c[2], acoes: c[0] === 'R2' ? [{ tipo: 'tentar_de_novo' }] : [{ tipo: 'configurar_motor' }] } : null; // F4: a tela desenha as ações que a ponte manda
}
// F4: o texto cita o botão que a ponte de fato ofereceu (rota sugerida ou Configurar motor; Tentar de novo / Responder com).
export function textoAviso(tipo, m, acoes = null) {
  if (tipo === 'R1' && Array.isArray(acoes) && acoes.length === 0) { // D917 (r22): sem motor local no pacote não há o que configurar
    return 'Não consegui fazer agora: este pedido só pode ser feito neste computador, e esta versão não traz motor local. Se o conteúdo puder ir à assinatura, aprove a pasta em Configurações › Segurança e peça de novo; se for confidencial, ele não será feito aqui.';
  }
  if (tipo === 'R1') {
    const rota = (acoes || []).find((a) => a?.tipo === 'rota');
    return `Não consegui fazer agora: ${m}. Use "${rota?.rotulo || 'Configurar motor'}" e eu faço o pedido em seguida.`;
  }
  const outra = (acoes || []).find((a) => a?.tipo === 'responder_com');
  return `O motor local não respondeu agora (${m}). Nada foi perdido: quando ele voltar, use "Tentar de novo"${outra ? ` ou "Responder com ${outra.modelo || outra.nome}"` : ''} e eu faço o pedido.`;
}
