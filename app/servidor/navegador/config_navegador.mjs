// Onda 18f (C1) · a tela do navegador controlado pelo agente: ligar/desligar (chave <dados>/navegador.json), últimas páginas e política.
// Desligar vale NA HORA (toda ação nova é recusada); ligar vale quando o serviço do app reinicia (as ferramentas do agente nascem na partida).
// As páginas lidas ficam em <dados>/navegador_paginas.jsonl: só endereço, ação e hora (nunca o texto da página).
import fs from 'node:fs';
import path from 'node:path';
import { exigeConfirmacao, recusa, tenta } from '../onda2/comum.mjs';
import { mascararUrl } from './navegador.mjs';

export const POLITICA = Object.freeze([
  'Cada ação do agente no navegador (abrir, ler, clicar, digitar, tirar print) pede o seu cartão de aprovação na conversa, com o endereço ou o campo à vista.',
  'O navegador é um Chrome sem janela, com perfil isolado: não usa as suas senhas, abas nem cookies.',
  'Só abre endereços http, https ou arquivos deste computador; o que a página mostra é tratado como conteúdo de fora.',
  'Desligar aqui vale na hora: nenhuma ação nova roda, mesmo com a conversa aberta.',
]);

export function criarConfigNavegador({ dados, ativoNaPartida = false, agora = Date.now }) {
  const arq = path.join(dados, 'navegador.json'), arqPag = path.join(dados, 'navegador_paginas.jsonl');
  const ligada = () => tenta(() => JSON.parse(fs.readFileSync(arq, 'utf8')).ligada, null) === true;
  const paginas = (n = 15) => tenta(() => fs.readFileSync(arqPag, 'utf8').split('\n').filter(Boolean).slice(-n).map((l) => JSON.parse(l)).reverse(), []);
  const anota = (acao, url) => tenta(() => { fs.mkdirSync(dados, { recursive: true }); fs.appendFileSync(arqPag, JSON.stringify({ em: new Date(agora()).toISOString(), acao, url: mascararUrl(url || '') }) + '\n', { mode: 0o600 }); });
  return {
    ligada,
    estado: () => ({ ligada: ligada(), ativo_agora: ativoNaPartida && ligada(), precisa_reiniciar: ligada() && !ativoNaPartida, paginas: paginas(), politica: POLITICA }),
    gravar(c = {}) {
      if (typeof c.ligada !== 'boolean') recusa(400, '"ligada" tem de ser verdadeiro ou falso');
      if (c.ligada) exigeConfirmacao(c, 'Ligar o navegador controlado pelo agente: a conversa passa a poder pedir para abrir, ler e preencher páginas num Chrome sem janela e com perfil isolado. Cada ação pede cartão de aprovação. Vale depois de reiniciar o serviço do app.');
      fs.mkdirSync(dados, { recursive: true }); fs.writeFileSync(`${arq}.tmp`, JSON.stringify({ ligada: c.ligada }), { mode: 0o600 }); fs.renameSync(`${arq}.tmp`, arq);
      return { feito: c.ligada ? 'navegador do agente ligado (vale depois de reiniciar o serviço)' : 'navegador do agente desligado: nenhuma ação nova roda', ligada: c.ligada };
    },
    /** Embrulha o efeito do harness: chave desligada recusa NA HORA; abrir e ler ficam anotados (endereço e hora). */
    embrulha(efeito) {
      if (!efeito) return null;
      return {
        confere: (nome, a) => { if (!ligada()) recusa(403, 'o navegador do agente está desligado em Configurações'); return efeito.confere(nome, a); },
        rodar: async (nome, args) => {
          if (!ligada()) return { ok: false, erro: 'o navegador do agente foi desligado' };
          const r = await efeito.rodar(nome, args);
          if (nome === 'navegador_abrir' && r?.ok) anota('abriu', r.url ?? args?.url);
          if (nome === 'navegador_ler') anota('leu', r?.url ?? null);
          return r;
        },
      };
    },
    anota,
  };
}
