// WebSocket para a ponte falar com o Chrome (CDP). No app instalado não há pasta de pacotes ao lado da ponte, então o pacote `ws`
// não existe lá: usa-se o WebSocket que já vem no Node (22+, o do Electron 40). Com `ws` instalado (desenvolvimento), usa ele.
// Devolve uma classe com a forma que o código já usa: on('open' | 'message' | 'error' | 'close'), send, close. null = nenhum dos dois.
export async function classeWebSocket({ importar = (n) => import(n), nativo = globalThis.WebSocket } = {}) {
  try { const { WebSocket } = await importar('ws'); if (WebSocket) return WebSocket; } catch { /* sem o pacote: segue para o embutido */ }
  if (typeof nativo !== 'function') return null;
  return class {
    constructor(url) { this.s = new nativo(url); }
    on(evento, fn) {
      this.s.addEventListener(evento, (e) => fn(evento === 'message' ? e.data : evento === 'error' ? (e.error ?? new Error(e.message || 'WS: erro')) : e));
      return this;
    }
    send(dado) { this.s.send(dado); }
    close() { this.s.close(); }
  };
}
