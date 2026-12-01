/** A conta padrão também é saída do computador. Fonte explicitamente escolhida na conversa tem precedência. Função pura. */
export const conversaFalaComFora = (fonte, motorPadrao) => fonte ? fonte.local !== true : Boolean(motorPadrao && motorPadrao.local !== true);
