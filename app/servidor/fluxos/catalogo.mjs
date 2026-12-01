// Automações F1 (D493) · implementações do catálogo fechado de "ler fonte viva", montadas sobre as leituras da onda 1.
// Só leitura. `quadro` e `decisoes` moram na ponte (função `hoje()`), por isso chegam por parâmetro.
// As chaves daqui têm de existir em CATALOGO (modelo.mjs): fonte fora de lá não passa na validação.
import * as servicos from '../onda1/servicos.mjs';
import * as motorLocal from '../onda1/motor.mjs';
import * as memoria from '../onda1/memoria.mjs';
import * as arquivos from '../onda1/arquivos.mjs';
import * as logs from '../onda1/logs.mjs';
import { Recusa } from '../onda1/comum.mjs';

// Log de serviço de mensagens pode trazer texto de terceiros: fora, como na ponte (FORA_DOS_LOGS).
const FORA_DOS_LOGS = /whatsapp|telegram|gateway|baileys/i;

export function catalogoPadrao({ hub, raizes = {}, llm, exec, fetchFn, limpa, quadro, decisoes, foraDosLogs = FORA_DOS_LOGS } = {}) {
  return {
    ...(quadro ? { quadro: () => quadro() } : {}),
    ...(decisoes ? { decisoes: () => decisoes() } : {}),
    servicos: () => servicos.servicos({ exec }),
    timers: () => servicos.timers({ exec }),
    ...(llm ? { motor: () => motorLocal.modelos(llm, { fetchFn }) } : {}),
    ...(hub ? { recall: ({ q, limite }) => memoria.recall(hub, String(q ?? ''), { limite, limpa }) } : {}),
    arquivo: ({ raiz, caminho }) => arquivos.ler(raizes, raiz, String(caminho ?? ''), { limite: 64 * 1024, limpa }),
    logs: async ({ servico, linhas }) => {
      if (foraDosLogs.test(String(servico))) throw new Recusa(403, 'log de serviço de mensagens fica fora dos fluxos');
      return logs.cauda({ servico, linhas }, { permitidos: await servicos.permitidos({ exec }), exec, limpa });
    },
  };
}
