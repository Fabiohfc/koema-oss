// R2 (adendo da gestão 26/11, item 2) · o que já funciona com o OpenBot na Koema: só as 6 funções com status NATIVO PROVADO e publicadas
// (rea/openbot/DOSSIE.md, "Inventário de funções × absorção"). O que ainda falta fica separado e nunca aparece como pronto.
export interface FuncaoOpenBot { nome: string; detalhe: string; recibo: string }
export const FUNCOES_OPENBOT: readonly FuncaoOpenBot[] = Object.freeze([
    { nome: 'Sobe a conta local e lê o próprio diretório', detalhe: 'conta local autenticada pelo desafio de desenvolvimento; replay recusado', recibo: 'D741 R1' },
    { nome: 'Roda o servidor do OpenBot isolado', detalhe: 'filho isolado, com a identidade registrada no app de mesa', recibo: 'D741 R1' },
    { nome: 'Fecha o OpenBot junto com o app', detalhe: 'encerramento coordenado do filho, distinguindo saída de fallback', recibo: 'D741 R1' },
    { nome: 'Parar e retomar na mesma conversa', detalhe: 'Parar preserva o parcial; o pedido seguinte retoma a mesma sessão', recibo: 'D762' },
    { nome: 'Retoma o histórico depois de reiniciar', detalhe: 'mesmos IDs depois de reiniciar o filho e a ponte, sem reenviar texto', recibo: 'D764' },
    { nome: 'Consulta diretório e membros', detalhe: 'membros pelo canal do app de mesa, com identidade, sucesso e negativa', recibo: 'D767' },
]);
export const FALTAM_OPENBOT: readonly string[] = Object.freeze([
    'agente próprio no OpenBot (ACP próprio) e turnos reabertos por outro cliente',
    'sinal WSS e pareamento autenticado entre dois clientes (relay; depende de emissor externo)',
    'ações do navegador lateral com recibo no turno (Dock)',
    'arquivos do turno com prévia e procedência (Files)',
]);
