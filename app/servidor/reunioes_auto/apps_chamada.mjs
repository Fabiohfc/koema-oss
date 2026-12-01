// Onda 33r (item 2b) · lista única de programas de chamada conhecidos, por nome de janela/processo. Usada pelos
// dois lados (Electron, via desktopCapturer.getSources — funciona em qualquer plataforma que o Electron suporte,
// X11 e Wayland via xdg-desktop-portal; e um teste de unidade com nomes sintéticos). Não é detecção de ÁUDIO: é só
// "existe uma janela com esse nome agora", um sinal a mais ao lado do microfone em uso.
export const PROGRAMAS_CHAMADA = Object.freeze([
  { id: 'teams', nome: 'Microsoft Teams', re: /\bteams\b/i },
  { id: 'meet', nome: 'Google Meet', re: /meet\.google\.com|google meet/i },
  { id: 'zoom', nome: 'Zoom', re: /\bzoom\b/i },
  { id: 'webex', nome: 'Webex', re: /\bwebex\b/i },
  { id: 'whatsapp', nome: 'WhatsApp', re: /\bwhatsapp\b/i },
  { id: 'slack', nome: 'Slack (huddle)', re: /\bslack\b/i },
]);

/** `nomes`: lista de títulos/nomes de janela abertas agora (ex.: desktopCapturer.getSources().map(s=>s.name)).
 *  Devolve o primeiro programa conhecido encontrado, ou null. `ignorar`: ids fora da lista de nunca-gravar (item 3). */
export function janelaConhecida(nomes = [], { catalogo = PROGRAMAS_CHAMADA, ignorar = [] } = {}) {
  const lista = Array.isArray(nomes) ? nomes : [];
  for (const p of catalogo) {
    if (ignorar.includes(p.id)) continue;
    if (lista.some((n) => typeof n === 'string' && p.re.test(n))) return p;
  }
  return null;
}
