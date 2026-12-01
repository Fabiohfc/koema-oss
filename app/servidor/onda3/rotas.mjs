// Onda 3 (D484) · só os sentidos têm rota. Calendário: ver CALENDARIO_BLOQUEIO.md. Celular: ver CELULAR_DESENHO.md (só desenho).
import { criarSentidos } from './sentidos.mjs';

export function registrar(roteador, efeitos = {}) {
  const sentidos = efeitos.sentidos || criarSentidos({ agora: roteador.agora });
  roteador.leitura('/api/k/o3/sentidos', () => sentidos.estado());
  roteador.escrita('/api/k/o3/sentidos/ligar', (c) => sentidos.ligar(c));
  roteador.escrita('/api/k/o3/sentidos/desligar', (c) => sentidos.desligar(c));
  return { sentidos };
}
