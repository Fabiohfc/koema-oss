// r24 (B) · aperto de mão entre o app/tela e o servidor local: versão do app + identificador da instância (sorteado a cada partida).
// Função pura. Serve a electron/main.ts (antes de abrir a janela) e à tela (antes de falar com o servidor que a serviu).
export const ROTA_IDENTIDADE = '/identidade-koema';
export const FRASE_OUTRO_KOEMA = 'Há outro Koema aberto neste computador; feche-o e abra de novo.';
export const ehInstancia = (s) => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
/** O corpo que o servidor devolve em ROTA_IDENTIDADE. Nada além de versão e id (nenhum caminho, usuário ou token). */
export const identidadeDoServidor = ({ versao, instancia }) => ({ app: 'koema', versao_app: typeof versao === 'string' && /^[\w.+-]{1,40}$/.test(versao) ? versao : null, instancia });
/** O que fazer com o que respondeu na porta?
 *  `resposta` = corpo de ROTA_IDENTIDADE (ou null: ninguém / outro programa / servidor antigo sem a rota).
 *  → 'usar_este' (mesma versão: é o serviço do próprio computador), 'outra_porta' (há um Koema de OUTRA versão, ou antigo, ocupando a porta: não falar com ele),
 *    'livre' (ninguém), e 'nosso' quando a instância é a que este app subiu. */
export function decideConvivencia({ quemResponde, resposta, versaoApp, instanciaNossa = null }) {
  if (quemResponde === 'nada') return 'livre';
  if (quemResponde === 'outro') return 'outra_porta'; // outro programa qualquer na porta
  if (ehInstancia(instanciaNossa) && resposta?.instancia === instanciaNossa) return 'nosso';
  if (resposta?.app === 'koema' && versaoApp && resposta.versao_app === versaoApp && ehInstancia(resposta.instancia)) return 'usar_este';
  return 'outra_porta'; // Koema sem identidade (antigo) ou de outra versão
}
/** A tela: o servidor que ela está falando é o que a serviu? `versaoDaPagina` vem do HTML servido; `agora` é a resposta de ROTA_IDENTIDADE.
 *  Só recusa quando as DUAS versões são conhecidas e diferem (servidor trocado por outra versão sob a janela aberta). */
export const servidorCerto = ({ versaoDaPagina, agora }) => !(versaoDaPagina && agora?.versao_app && versaoDaPagina !== agora.versao_app);
