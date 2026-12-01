// Onda 19e · o que o app (processo principal do Electron) entrega à ponte que ele sobe como processo utilitário. Processo utilitário não
// herda descritor extra (o fd 3 da onda 18h só existe quando a ponte é lançada com `spawn`), então a chave de confirmação chega pelo canal
// privado entre pai e filho (`process.parentPort`), que nenhum outro processo consegue abrir. `entrada_app.mjs` guarda aqui; a ponte lê
// UMA vez na partida (a chave some deste módulo depois de lida).
let chave = null, doApp = false;
export const entregarChave = (c) => { doApp = true; chave = typeof c === 'string' && /^[0-9a-f]{64}$/.test(c) ? c : null; };
export const chaveDoApp = () => { const c = chave; chave = null; return c; };
export const veioDoApp = () => doApp;
