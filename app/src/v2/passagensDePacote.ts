// Passagem efêmera entre telas; nenhuma configuração é guardada ou ativada por aqui.
let mcp: string | null = null;
let colega: { nome: string; papel: string } | null = null;
export const prepararMcpDePacote = (bloco: unknown) => { mcp = JSON.stringify(bloco, null, 2); };
// Onda 24: ler não apaga. A tela de destino pode ser montada mais de uma vez antes de aparecer (carregamento preguiçoso); quem apaga é o efeito depois de montada.
export const lerMcpDePacote = () => mcp;
export const consumirMcpDePacote = () => { const r = mcp; mcp = null; return r; };
export const prepararColegaDePacote = (nome: string, papel: string) => { colega = { nome, papel }; };
export const consumirColegaDePacote = () => { const r = colega; colega = null; return r; };
