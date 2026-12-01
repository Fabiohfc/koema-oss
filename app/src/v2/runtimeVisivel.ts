/** D917 (r22): o botão "Configurar motor local instalado" só existe quando o pacote traz motor local. Servidor antigo (sem `incluido`) = mostra, como antes. */
export const mostraBotaoMotor = (estado: { incluido?: boolean }) => estado.incluido !== false;
